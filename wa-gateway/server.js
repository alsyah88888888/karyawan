// Gateway WhatsApp self-hosted (Baileys) untuk HRIS KOBOI.
// Hardened: timing-safe auth, validasi URL media anti-SSRF, validasi nomor WA,
// anti-race reconnect mutex dengan exponential backoff, antrean kirim serial,
// dan bind default ke 127.0.0.1.

require("dotenv").config();

const crypto = require("crypto");
const express = require("express");
const pino = require("pino");
const qrcodeTerminal = require("qrcode-terminal");

// Baileys v7+ menggunakan ESM, sehingga dimuat dinamis lewat import() agar
// kompatibel 100% dengan ekosistem CommonJS / PM2 yang sudah ada di VPS.
let baileysModulePromise = null;
function loadBaileys() {
  if (!baileysModulePromise) {
    baileysModulePromise = import("@whiskeysockets/baileys");
  }
  return baileysModulePromise;
}

const PORT = Number(process.env.PORT || 5501);
const HOST = process.env.HOST || "127.0.0.1";
const GATEWAY_SECRET = process.env.GATEWAY_SECRET;
const ALLOWED_MEDIA_PREFIX =
  process.env.ALLOWED_MEDIA_PREFIX ||
  "https://ulmwpmzcaiuyubgehptt.supabase.co/storage/v1/object/";

if (!GATEWAY_SECRET) {
  console.error(
    "GATEWAY_SECRET belum diisi di .env. Isi dengan string acak (mis. hasil `openssl rand -hex 24`)."
  );
  process.exit(1);
}

const logger = pino({ level: "warn" });

let sock = null;
let isReady = false;
let isStarting = false;
let reconnectTimer = null;
let reconnectAttempt = 0;

function timingSafeEquals(a, b) {
  const hashA = crypto.createHash("sha256").update(String(a || "")).digest();
  const hashB = crypto.createHash("sha256").update(String(b || "")).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function isAllowedMediaUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== "https:") return false;
    return parsed.href.startsWith(ALLOWED_MEDIA_PREFIX);
  } catch {
    return false;
  }
}

function normalizePhoneToJid(target) {
  let digits = String(target || "").replace(/\D/g, "");
  if (!digits) return null;

  // Perbaiki salah ketik umum Indonesia: "6208..." -> "628..."
  if (digits.startsWith("620")) {
    digits = "62" + digits.slice(3);
  } else if (digits.startsWith("0")) {
    digits = "62" + digits.slice(1);
  } else if (!digits.startsWith("62") && digits.length >= 9 && digits.length <= 13 && digits.startsWith("8")) {
    digits = "62" + digits;
  }

  // Panjang nomor internasional E.164 valid: 10–15 digit
  if (digits.length < 10 || digits.length > 15) return null;
  return { normalized: digits, jid: `${digits}@s.whatsapp.net` };
}

function scheduleReconnect(reason) {
  if (reconnectTimer) return;
  reconnectAttempt++;
  const baseDelay = Math.min(60000, 3000 * Math.pow(2, Math.min(reconnectAttempt - 1, 4)));
  const jitter = Math.floor(Math.random() * 1500);
  const delayMs = baseDelay + jitter;
  console.warn(`[wa-gateway] Reconnect dijadwalkan dalam ${delayMs}ms (attempt #${reconnectAttempt}, reason: ${reason})`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startSock().catch((err) => {
      console.error("[wa-gateway] Gagal reconnect Baileys:", err);
      scheduleReconnect("start_error");
    });
  }, delayMs);
}

async function startSock() {
  if (isStarting) return;
  isStarting = true;

  try {
    // Bersihkan listener soket lama sebelum membuka soket baru (cegah korupsi auth_session)
    if (sock) {
      try {
        sock.ev.removeAllListeners("creds.update");
        sock.ev.removeAllListeners("connection.update");
        sock.end(new Error("Reconnecting socket"));
      } catch (_) {}
      sock = null;
    }

    const baileys = await loadBaileys();
    const makeWASocket = baileys.default || baileys.makeWASocket;
    const {
      useMultiFileAuthState,
      DisconnectReason,
      fetchLatestWaWebVersion,
      fetchLatestBaileysVersion,
    } = baileys;

    const { state, saveCreds } = await useMultiFileAuthState("./auth_session");
    let version;
    try {
      const vInfo = typeof fetchLatestWaWebVersion === "function"
        ? await fetchLatestWaWebVersion({})
        : await fetchLatestBaileysVersion();
      version = vInfo?.version;
    } catch (vErr) {
      console.warn("[wa-gateway] Gagal mengambil versi WA Web terbaru, memakai default Baileys:", vErr?.message || vErr);
    }

    const currentSock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger,
      defaultQueryTimeoutMs: 60000,
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    sock = currentSock;

    currentSock.ev.on("creds.update", saveCreds);

    currentSock.ev.on("connection.update", (update) => {
      // Abaikan event dari soket lama yang sudah diganti
      if (sock !== currentSock) return;

      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log("\n=== SCAN QR INI DENGAN WHATSAPP DI HP (Linked Devices) ===\n");
        qrcodeTerminal.generate(qr, { small: true });
      }

      if (connection === "open") {
        isReady = true;
        reconnectAttempt = 0;
        console.log("[wa-gateway] Terhubung ke WhatsApp. Siap menerima request /send.");
      }

      if (connection === "close") {
        isReady = false;
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;
        const isReplaced = statusCode === DisconnectReason.connectionReplaced;
        console.warn("[wa-gateway] Koneksi terputus.", { statusCode, isLoggedOut, isReplaced });

        if (isLoggedOut) {
          console.error("[wa-gateway] Logged out. Hapus folder auth_session/ lalu restart & scan QR ulang.");
        } else if (isReplaced) {
          console.error("[wa-gateway] Sesi digantikan oleh proses lain (440). Hentikan proses duplikat lalu restart.");
        } else {
          scheduleReconnect(String(statusCode || "unknown"));
        }
      }
    });
  } finally {
    isStarting = false;
  }
}

startSock().catch((err) => {
  console.error("[wa-gateway] Gagal start koneksi WhatsApp:", err);
  scheduleReconnect("initial_start_error");
});

// Antrean kirim serial dengan jeda kecil anti-spam / anti-ban WhatsApp
let sendChain = Promise.resolve();
function enqueueSend(taskFn) {
  const next = sendChain.then(async () => {
    const result = await taskFn();
    await new Promise((r) => setTimeout(r, 700 + Math.floor(Math.random() * 500)));
    return result;
  });
  sendChain = next.catch(() => {});
  return next;
}

// --- HTTP API ---

const app = express();
app.use(express.json({ limit: "2mb" }));

function checkAuth(req, res, next) {
  const provided = req.header("x-gateway-secret");
  if (!provided || !timingSafeEquals(provided, GATEWAY_SECRET)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

app.get("/health", (req, res) => {
  res.json({ ready: isReady });
});

// Body: { target: "6281234567890", message: "teks", imageUrl?: "https://...", documentUrl?: "https://...", fileName?: "lampiran.pdf", mimetype?: "application/pdf" }
app.post("/send", checkAuth, async (req, res) => {
  if (!isReady || !sock) {
    return res.status(503).json({ error: "WhatsApp belum terhubung, coba lagi sebentar." });
  }

  const { target, message, imageUrl, documentUrl, fileName, mimetype } = req.body || {};
  if (!target || !message || typeof message !== "string") {
    return res.status(400).json({ error: "target dan message wajib diisi" });
  }

  const parsedTarget = normalizePhoneToJid(target);
  if (!parsedTarget) {
    return res.status(400).json({ error: "Format nomor WhatsApp target tidak valid" });
  }

  if (imageUrl !== undefined && imageUrl !== null && imageUrl !== "") {
    if (typeof imageUrl !== "string" || !isAllowedMediaUrl(imageUrl)) {
      return res.status(400).json({ error: "imageUrl ditolak: wajib HTTPS dari storage resmi" });
    }
  }

  if (documentUrl !== undefined && documentUrl !== null && documentUrl !== "") {
    if (typeof documentUrl !== "string" || !isAllowedMediaUrl(documentUrl)) {
      return res.status(400).json({ error: "documentUrl ditolak: wajib HTTPS dari storage resmi" });
    }
  }

  try {
    await enqueueSend(async () => {
      if (!isReady || !sock) {
        throw new Error("WhatsApp terputus saat pesan dalam antrean");
      }
      // Resolve JID resmi dari WhatsApp untuk mencegah error Baileys "bad-request"
      let finalJid = parsedTarget.jid;
      try {
        const [check] = await sock.onWhatsApp(parsedTarget.normalized);
        if (check?.exists && check?.jid) {
          finalJid = check.jid;
        }
      } catch (_) {}

      if (imageUrl) {
        await sock.sendMessage(finalJid, { image: { url: imageUrl }, caption: message });
      } else if (documentUrl) {
        await sock.sendMessage(finalJid, {
          document: { url: documentUrl },
          mimetype: mimetype || "application/pdf",
          fileName: fileName || "Lampiran_Cuti.pdf",
          caption: message,
        });
      } else {
        await sock.sendMessage(finalJid, { text: message });
      }
    });
    res.json({ ok: true, target: parsedTarget.normalized });
  } catch (err) {
    console.error("[wa-gateway] Gagal kirim:", err);
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

const server = app.listen(PORT, HOST, () => {
  console.log(`[wa-gateway] HTTP server jalan di http://${HOST}:${PORT}`);
});

function gracefulShutdown(signal) {
  console.log(`[wa-gateway] Menerima ${signal}, menutup server...`);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  server.close(() => {
    try {
      if (sock) sock.end(new Error("Server shutdown"));
    } catch (_) {}
    process.exit(0);
  });
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
