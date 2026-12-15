/**
 * KOBOI TERMINAL - PREMIUM LOGIC (USER SIDE)
 * Handles cameras, WiFi verification, and attendance processing with Modern UI.
 */

// 1. CONFIGURATION
const SB_URL = "https://ulmwpmzcaiuyubgehptt.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVsbXdwbXpjYWl1eXViZ2VocHR0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE4MzI2MjUsImV4cCI6MjA4NzQwODYyNX0._Y2MkIiRDM52CVMsZEp-lSRBQ93ZYGkwkFbmxfZ5tFo";
const supabaseClient = supabase.createClient(SB_URL, SB_KEY);

// Tambahkan IP baru ke dalam daftar (Array) agar lebih fleksibel
const OFFICE_IPS = [
  "103.108.130.40",
  "103.108.130.45",
  "103.108.130.44",
  "103.108.130.43",
  "124.158.189.235",
  "114.124.238.252",
  "202.51.197.78"
];
let KARYAWAN = [];
let allLogs = [];
let bypassWiFi = false;
let isNetworkValid = false;

// --- KONFIGURASI MULTI-BRAND PERUSAHAAN (KBI / FRZ / MITRA BELANJA) ---
const BRAND_CONFIG = {
  kbi: {
    key: "kbi",
    company: "PT. Kola Borasi Indonesia",
    title: "PT. KOLA BORASI INDONESIA",
    shortName: "KOBOI",
    logo: "logokoboi.png",
    lightBg: false,
    manifest: "manifest.json",
  },
  frz: {
    key: "frz",
    company: "PT. Fortune Reef Zona",
    title: "PT. FORTUNE REEF ZONA",
    shortName: "FRZ",
    logo: "logofrz-icon.png",
    lightBg: true,
    manifest: "manifest-frz.json",
  },
  mb: {
    key: "mb",
    company: "Mitra Belanja",
    title: "MITRA BELANJA",
    shortName: "Mitra Belanja",
    logo: "logomitrabelanja-icon.png",
    lightBg: true,
    manifest: "manifest-mb.json",
  },
};

function resolveBrandKeyFromCompany(compName) {
  const c = (compName || "").toLowerCase();
  if (c.includes("fortune") || c.includes("frz")) return "frz";
  if (c.includes("mitra") || c === "mb") return "mb";
  return "kbi";
}

function getLockedBrandKey() {
  const params = new URLSearchParams(window.location.search);
  const ptParam = (params.get("pt") || "").trim().toLowerCase();
  if (ptParam && BRAND_CONFIG[ptParam]) {
    return ptParam;
  }

  const path = (window.location.pathname || "/").toLowerCase().replace(/\/+$/, "");
  if (path === "/mb" || path === "/mb.html") return "mb";
  if (path === "/frz" || path === "/frz.html") return "frz";
  if (path === "/kbi" || path === "/kbi.html") return "kbi";

  const initial = (typeof window !== "undefined" && window.__INITIAL_BRAND__) ? String(window.__INITIAL_BRAND__).toLowerCase() : "";
  if (initial && BRAND_CONFIG[initial]) {
    return initial;
  }

  return "kbi";
}

let LOCKED_BRAND_KEY = getLockedBrandKey();

function applyTerminalBrand(brandKey) {
  const cfg = BRAND_CONFIG[brandKey] || BRAND_CONFIG.kbi;
  const logoEl = document.getElementById("terminalLogo");
  if (logoEl) {
    logoEl.src = cfg.logo;
    logoEl.alt = cfg.shortName + " Logo";
    if (cfg.lightBg) {
      logoEl.style.background = "#ffffff";
      logoEl.style.padding = "6px";
      logoEl.style.borderRadius = "16px";
    } else {
      logoEl.style.background = "";
      logoEl.style.padding = "";
      logoEl.style.borderRadius = "";
    }
  }

  const titleEl = document.getElementById("companyTitle");
  if (titleEl) titleEl.innerText = cfg.title;

  document.title = `${cfg.shortName} - Terminal Absensi`;

  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon) favicon.href = cfg.logo;
  const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
  if (appleIcon) appleIcon.href = cfg.logo;
  const manifestLink = document.querySelector('link[rel="manifest"]');
  if (manifestLink) manifestLink.href = cfg.manifest;

  const portalLink = document.getElementById("portalLink");
  if (portalLink) {
    portalLink.href = LOCKED_BRAND_KEY ? `employee.html?pt=${LOCKED_BRAND_KEY}` : "employee.html";
  }
}

// --- KONFIGURASI GPS KANTOR ---
// Diperbarui dari kode Embed Google Maps (Iframe)
const OFFICE_LAT = -6.487233033247547;
const OFFICE_LNG = 106.8489703644372;
const MAX_RADIUS_METERS = 2500; // Toleransi radius diperluas (2.500 meter) untuk mengakomodasi drift GPS BTS dalam ruangan & klaster kantor/gudang

function getDistanceFromLatLonInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// --- INITIALIZATION ---
window.onload = async () => {
  // Terapkan branding perusahaan STRICT sesuai URL/halaman aktif (jangan pernah tertimpa localStorage perusahaan lain!)
  LOCKED_BRAND_KEY = getLockedBrandKey();
  applyTerminalBrand(LOCKED_BRAND_KEY);

  // LIVE CLOCK (mulai langsung tanpa menunggu DB)
  const tickClock = () => {
    const now = new Date();
    const clockEl = document.getElementById("liveClock");
    const dateEl = document.getElementById("liveDate");

    if (clockEl) clockEl.innerText = now.toLocaleTimeString("id-ID");
    if (dateEl) {
      const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
      dateEl.innerText = now.toLocaleDateString("id-ID", options);
    }
  };
  tickClock();
  setInterval(tickClock, 1000);

  if (typeof lucide !== 'undefined') lucide.createIcons();

  // Jalankan kamera/WiFi paralel dengan sync daftar karyawan
  initUser();
  await syncDataTerminal();

  // Network offline/online listeners
  window.addEventListener('online', () => {
    updateWiFiStatus();
    syncOfflineData();
  });
  window.addEventListener('offline', updateWiFiStatus);

  // Sync offline data on startup
  await syncOfflineData();
};

async function syncDataTerminal() {
  try {
    // Kiosk anonim (tanpa login) cuma boleh baca daftar nama/dept lewat view
    // publik ini - data sensitif (gaji, PIN, rekening, dst) tidak ikut terbawa.
    const { data: dataKar, error: errKar } = await supabaseClient
      .from("karyawan_public")
      .select("*")
      .order("nama", { ascending: true });
    if (errKar) throw errKar;
    KARYAWAN = dataKar || [];
    if (KARYAWAN.length > 0) {
      try {
        localStorage.setItem("koboi_karyawan", JSON.stringify(KARYAWAN));
      } catch (_) {}
    }
  } catch (e) {
    console.error("Sync Error:", e.message);
    try {
      const cachedKar = localStorage.getItem("koboi_karyawan");
      if (cachedKar) {
        KARYAWAN = JSON.parse(cachedKar);
      }
    } catch (_) {
      KARYAWAN = [];
    }
  }

  // Populate dropdown STRICT hanya karyawan milik perusahaan yang sesuai dengan link (/kbi, /frz, /mb)
  const sel = document.getElementById("namaSelect");
  if (sel) {
    const prevVal = sel.value;
    const displayList = KARYAWAN.filter((k) => resolveBrandKeyFromCompany(k.perusahaan) === LOCKED_BRAND_KEY);

    if (displayList.length === 0) {
      sel.innerHTML = '<option value="">-- Belum ada karyawan terdaftar --</option>';
    } else {
      sel.innerHTML = '<option value="">-- Pilih Nama Anda --</option>';
      displayList.forEach((k) => {
        const option = document.createElement("option");
        option.value = k.nama;
        option.textContent = k.nama;
        sel.appendChild(option);
      });
      if (prevVal && displayList.some((k) => k.nama === prevVal)) {
        sel.value = prevVal;
      }
    }
    sel.onchange = null;
  }
}

// --- USER INTERFACE LOGIC ---
async function initUser() {
  // CAMERA START (aman jika mediaDevices tidak tersedia di HTTP lokal, utamakan kamera depan)
  const video = document.getElementById("video");
  if (video && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 } } })
      .then((s) => (video.srcObject = s))
      .catch(() => showModernAlert("Kamera diperlukan untuk absensi!", "error"));
  }

  // WIFI VERIFICATION
  updateWiFiStatus();
}

async function promptAdminBypass() {
  const username = await showModernPrompt("Admin Bypass", "Masukkan Username Admin:", "text");
  if (username === null || username.trim() === "") return;
  const password = await showModernPrompt("Admin Bypass", "Masukkan Password Admin:", "password");
  if (password === null) return;

  try {
    const res = await fetch(`${SB_URL}/functions/v1/login-admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password }),
    });
    const result = await res.json();
    if (!res.ok || result.error) throw new Error(result.error || "Kredensial admin salah.");
    bypassWiFi = true;
    updateWiFiStatus();
    showModernAlert("Mode Bypass Admin diaktifkan untuk sesi ini.", "success");
  } catch (err) {
    showModernAlert("Akses Ditolak! " + (err.message || "Username/password salah."), "error");
  }
}

async function updateWiFiStatus() {
  const badge = document.getElementById("wifiStatus");
  if (!badge) return;

  if (!navigator.onLine) {
    badge.innerText = "OFFLINE MODE (WAJIB GPS KANTOR) ⚠️";
    badge.className = "wifi-badge disconnected";
    badge.onclick = null;
    isNetworkValid = false; // Saat offline, wajib lolos radius GPS kantor (tidak auto-bypass)
    return;
  }

  try {
    badge.innerText = "MEMVERIFIKASI JARINGAN...";
    badge.className = "wifi-badge checking";
    badge.onclick = null;

    const res = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined });
    const data = await res.json();
    const currentIp = data.ip ? data.ip.trim() : "";
    const isOffice = OFFICE_IPS.map(ip => ip.trim()).includes(currentIp) || bypassWiFi;

    if (isOffice) {
      badge.innerText = bypassWiFi ? "BYPASS MODE AKTIF ✅" : "WIFI KANTOR TERHUBUNG ✅";
      badge.className = "wifi-badge connected";
      badge.onclick = null;
      isNetworkValid = true;
    } else {
      badge.innerText = `Gunakan WiFi Kantor ❌ (${currentIp || "?"})`;
      badge.className = "wifi-badge disconnected";
      isNetworkValid = false;
      badge.onclick = promptAdminBypass;
    }
  } catch (e) {
    badge.innerText = "VERIFIKASI IP GAGAL (GUNAKAN GPS) ⚠️";
    badge.className = "wifi-badge disconnected";
    badge.onclick = promptAdminBypass;
    isNetworkValid = false; // Jangan auto-bypass saat ipify diblokir/gagal
  }
}

function toLocalISO(date) {
  const pad = num => (num < 10 ? '0' : '') + num;
  return date.getFullYear() +
    '-' + pad(date.getMonth() + 1) +
    '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) +
    ':' + pad(date.getMinutes()) +
    ':' + pad(date.getSeconds());
}

function getISODate(dateObj) {
  // Standar konsisten 4 jam ke belakang untuk "Hari Kerja" (sama dengan admin.js, employee.js & KPI cron)
  const d = new Date(dateObj.getTime() - 4 * 60 * 60 * 1000);
  const pad = num => (num < 10 ? '0' : '') + num;
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function getMondayISO(dateObj) {
  const d = new Date(dateObj.getTime() - 4 * 60 * 60 * 1000);
  const hari = d.getDay(); // 0=Minggu, 1=Senin, ... 6=Sabtu
  const selisihKeSenin = hari === 0 ? 6 : hari - 1;
  d.setDate(d.getDate() - selisihKeSenin);
  const pad = num => (num < 10 ? '0' : '') + num;
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function getSapaanWaktu(jam) {
  if (jam < 10) return "Selamat Pagi";
  if (jam < 15) return "Selamat Siang";
  if (jam < 18) return "Selamat Sore";
  return "Selamat Malam";
}

function capturePhoto() {
  const video = document.getElementById("video");
  const canvas = document.getElementById("canvas");
  if (!video || video.videoWidth === 0) return null;

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  // JPEG kompatibel universal di iOS Safari & Android (WebP fallback ke PNG raksasa di Safari)
  return canvas.toDataURL("image/jpeg", 0.5);
}

// --- OFFLINE STORAGE & SYNC HELPERS ---
function getOfflineLogs() {
  try {
    const raw = localStorage.getItem("koboi_offline_logs");
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOfflineLog(log) {
  try {
    const queue = getOfflineLogs();
    const item = { ...log, _clientId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, _retries: 0 };
    queue.push(item);
    localStorage.setItem("koboi_offline_logs", JSON.stringify(queue));
    return true;
  } catch (e) {
    console.error("Penyimpanan lokal penuh:", e);
    return false;
  }
}

async function insertLogWithSchemaFallback(logRow) {
  const cleanRow = { ...logRow };
  delete cleanRow._clientId;
  delete cleanRow._retries;

  let { error } = await supabaseClient.from("logs").insert([cleanRow]);
  if (error && /latitude|longitude|column|PGRST204/i.test(`${error.code || ""} ${error.message || ""}`)) {
    delete cleanRow.latitude;
    delete cleanRow.longitude;
    const retry = await supabaseClient.from("logs").insert([cleanRow]);
    error = retry.error;
  }
  return error;
}

let isSyncing = false;
async function syncOfflineData() {
  if (isSyncing) return;
  if (!navigator.onLine) return;

  const snapshot = getOfflineLogs();
  if (snapshot.length === 0) return;

  isSyncing = true;
  const badge = document.getElementById("wifiStatus");
  if (badge) {
    badge.innerText = `MENYINKRONKAN DATA OFFLINE (${snapshot.length})...`;
    badge.className = "wifi-badge checking";
  }

  const syncedIds = new Set();
  const droppedIds = new Set();
  const retryCounts = {};

  for (const log of snapshot) {
    const cid = log._clientId || `${log.nama}|${log.waktu}|${log.status}`;
    try {
      const error = await insertLogWithSchemaFallback(log);
      if (error) {
        const status = Number(error.status || 0);
        // Error 4xx permanen (kecuali 408/429) atau melewati 5x percobaan -> jangan poison-pill selamanya
        const retries = (log._retries || 0) + 1;
        if ((status >= 400 && status < 500 && status !== 408 && status !== 429) || retries >= 5) {
          console.error("Menghapus log offline yang gagal permanen:", error);
          droppedIds.add(cid);
        } else {
          retryCounts[cid] = retries;
        }
      } else {
        syncedIds.add(cid);
      }
    } catch (e) {
      console.error("Gagal sinkronisasi data offline:", e);
      retryCounts[cid] = (log._retries || 0) + 1;
    }
  }

  // Merge ulang dengan antrean terbaru agar log yang baru disimpan saat sync berjalan TIDAK terhapus!
  const currentQueue = getOfflineLogs();
  const remaining = currentQueue
    .filter(item => {
      const cid = item._clientId || `${item.nama}|${item.waktu}|${item.status}`;
      return !syncedIds.has(cid) && !droppedIds.has(cid);
    })
    .map(item => {
      const cid = item._clientId || `${item.nama}|${item.waktu}|${item.status}`;
      return retryCounts[cid] ? { ...item, _retries: retryCounts[cid] } : item;
    });

  try {
    localStorage.setItem("koboi_offline_logs", JSON.stringify(remaining));
  } catch (_) {}

  isSyncing = false;

  if (syncedIds.size > 0 && remaining.length === 0) {
    showModernAlert("Semua absensi offline berhasil disinkronkan ke server!", "success");
  } else if (remaining.length > 0) {
    showModernAlert(`Gagal menyinkronkan ${remaining.length} data absensi. Akan dicoba kembali nanti.`, "warning");
  }

  await syncDataTerminal();
  updateWiFiStatus();
}

// --- ATTENDANCE PROCESS ---
let isSubmittingAbsen = false;

async function prosesAbsen(tipe) {
  if (isSubmittingAbsen) return;
  const isDinas = (tipe === 'DINAS LUAR' || tipe === 'PULANG DINAS');
  const isPulang = (tipe === 'PULANG' || tipe === 'PULANG DINAS');
  const isWifiVerified = isNetworkValid || bypassWiFi;

  const nama = document.getElementById("namaSelect").value;
  if (!nama) return showModernAlert("Harap pilih Nama Anda terlebih dahulu!", "info");

  const allBtns = ["btnMasuk", "btnPulang", "btnDinasMasuk", "btnDinasPulang"]
    .map(id => document.getElementById(id))
    .filter(Boolean);

  let btn;
  if (tipe === 'MASUK') btn = document.getElementById("btnMasuk");
  else if (tipe === 'PULANG') btn = document.getElementById("btnPulang");
  else if (tipe === 'DINAS LUAR') btn = document.getElementById("btnDinasMasuk");
  else if (tipe === 'PULANG DINAS') btn = document.getElementById("btnDinasPulang");

  isSubmittingAbsen = true;
  const originalContent = btn ? btn.innerHTML : "";
  allBtns.forEach(b => (b.disabled = true));
  if (btn) {
    btn.innerHTML = `<span class="spinner-mini"></span> MEMPROSES...`;
  }

  let finalTipe = tipe;
  let lat = null;
  let lng = null;

  try {
    if (isDinas) {
      if (!navigator.geolocation) {
        throw new Error("Browser Anda tidak mendukung fitur GPS/Lokasi.");
      }
      try {
        const position = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0
          });
        });
        lat = position.coords.latitude;
        lng = position.coords.longitude;
      } catch (err) {
        throw new Error("Izin lokasi (GPS) wajib diaktifkan untuk absen Dinas Luar!");
      }
      const lokasi = await showModernPrompt("Dinas Luar", `Masukkan lokasi/tujuan ${tipe} Anda:`, "text");
      if (!lokasi || lokasi.trim() === "") return;
      finalTipe = `${tipe} - ${lokasi.trim().toUpperCase()} [GPS: ${lat}, ${lng}]`;
    } else {
      // --- VALIDASI LOKASI UNTUK ABSEN KANTOR (NON-DINAS) ---
      let accuracy = 0;
      let jarakMeters = null;
      let isGpsInRange = false;

      // Coba ambil koordinat GPS perangkat
      if (navigator.geolocation) {
        try {
          const position = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 6000,
              maximumAge: 30000
            });
          });
          lat = position.coords.latitude;
          lng = position.coords.longitude;
          accuracy = position.coords.accuracy || 0;

          jarakMeters = getDistanceFromLatLonInMeters(lat, lng, OFFICE_LAT, OFFICE_LNG);
          const jarakEfektif = Math.max(0, jarakMeters - Math.min(accuracy, 150));
          if (jarakEfektif <= MAX_RADIUS_METERS) {
            isGpsInRange = true;
          }
        } catch (gpsErr) {
          console.warn("GPS tidak dapat diperoleh:", gpsErr.message);
        }
      }

      // Verifikasi Saling Melengkapi (Hybrid):
      // A. ABSEN PULANG (tipe === 'PULANG'):
      //    Dibebaskan dari pembatasan jarak & WiFi (karyawan bisa absen pulang dari mana saja).
      //    Koordinat GPS tetap dicatat jika tersedia untuk audit transparansi admin.
      // B. ABSEN MASUK (tipe === 'MASUK'):
      //    Wajib terverifikasi di kantor (terhubung ke WiFi Kantor Resmi / Bypass ATAU berada dalam radius GPS Kantor 2.500m).
      if (!isPulang && !isWifiVerified && !isGpsInRange) {
        if (jarakMeters !== null) {
          throw new Error(`Anda berada di luar jangkauan kantor!\nJarak Anda: ${Math.round(jarakMeters)} meter\n(Maksimal: ${MAX_RADIUS_METERS} meter) dan tidak terhubung ke WiFi Kantor.`);
        } else {
          throw new Error("Verifikasi lokasi masuk gagal!\nHarap hubungkan ke WiFi Kantor resmi atau aktifkan izin GPS.");
        }
      }
    }

    const sekarang = new Date();
    const tglHariIni = getISODate(sekarang);
    const isAbsenMasuk = tipe === 'MASUK' || tipe === 'DINAS LUAR';

    // Fungsi helper untuk ngecek duplikasi tipe absen di hari yang sama
    const cekDuplikasi = (log) => {
      if (getISODate(new Date(log.waktu)) !== tglHariIni) return false;
      const statusUpper = (log.status || '').toUpperCase();
      const logAdalahMasuk = statusUpper.startsWith('MASUK') || statusUpper.startsWith('DINAS LUAR') || statusUpper.startsWith('BERANGKAT');
      const logAdalahPulang = statusUpper.startsWith('PULANG');

      if (isAbsenMasuk && logAdalahMasuk) return true;
      if (!isAbsenMasuk && logAdalahPulang) return true;
      return false;
    };

    // 1. Cek di antrean offline lokal dulu untuk menghindari duplikasi
    const offlineLogs = getOfflineLogs();
    const sudahAbsenOffline = offlineLogs.find(l => l.nama === nama && cekDuplikasi(l));
    if (sudahAbsenOffline) throw new Error(`Anda SUDAH absen ${isAbsenMasuk ? 'MASUK' : 'PULANG'} hari ini!`);

    // 2. Cek di database server jika online (pisahkan error duplikasi agar TIDAK ditelan catch!)
    let sudahAbsenServer = false;
    if (navigator.onLine) {
      try {
        const { data: latestLogs, error: fetchErr } = await supabaseClient
          .from("logs")
          .select("nama, waktu, status")
          .eq("nama", nama)
          .order("id", { ascending: false })
          .limit(10);

        if (!fetchErr && latestLogs) {
          sudahAbsenServer = Boolean(latestLogs.find(l => cekDuplikasi(l)));
        }
      } catch (e) {
        console.warn("Gagal menghubungi server untuk cek duplikasi, melanjutkan absen offline-first.", e);
      }
    }
    if (sudahAbsenServer) {
      throw new Error(`Anda SUDAH absen ${isAbsenMasuk ? 'MASUK' : 'PULANG'} hari ini!`);
    }

    const imageBase64 = capturePhoto();
    if (!imageBase64 && !isDinas) {
      throw new Error("Kamera belum siap atau izin kamera ditolak. Harap izinkan akses kamera!");
    }

    let telat = false;
    if (tipe === "MASUK" || tipe === "DINAS LUAR") {
      const jam = sekarang.getHours();
      const menit = sekarang.getMinutes();
      if (jam > 9 || (jam === 9 && menit > 15)) telat = true;
    }

    const info = KARYAWAN.find((k) => k.nama === nama);
    if (!info) throw new Error("Data karyawan tidak ditemukan!");
    if (resolveBrandKeyFromCompany(info.perusahaan) !== LOCKED_BRAND_KEY) {
      const targetCfg = BRAND_CONFIG[resolveBrandKeyFromCompany(info.perusahaan)] || BRAND_CONFIG.kbi;
      throw new Error(`Karyawan ini terdaftar di ${targetCfg.company}. Harap gunakan link absensi /${targetCfg.key}!`);
    }

    const newLog = {
      nama: info.nama,
      dept: info.dept,
      karyawan_id: info.id,
      waktu: toLocalISO(sekarang),
      status: finalTipe,
      foto: imageBase64,
      isLate: telat,
    };
    if (lat !== null && lng !== null) {
      newLog.latitude = lat;
      newLog.longitude = lng;
    }

    // 3. Jika offline, langsung simpan lokal
    if (!navigator.onLine) {
      saveOfflineLog(newLog);
      showModernAlert("BERHASIL (OFFLINE) ⚠️! Koneksi terputus, absen disimpan secara lokal di perangkat.", "warning");
      return;
    }

    // 4. Jika online, kirim ke server
    let dbError = null;
    try {
      dbError = await insertLogWithSchemaFallback(newLog);
    } catch (networkErr) {
      console.warn("Gagal koneksi jaringan saat kirim absen, menyimpan secara offline:", networkErr);
      const saved = saveOfflineLog(newLog);
      showModernAlert(
        saved
          ? "BERHASIL (OFFLINE) ⚠️! Koneksi bermasalah, absen disimpan secara lokal."
          : "GAGAL: Koneksi terputus dan penyimpanan lokal perangkat penuh.",
        saved ? "warning" : "error"
      );
      return;
    }

    if (dbError) {
      const httpStatus = Number(dbError.status || 0);
      // Error 4xx (validasi/RLS) jangan disembunyikan jadi "BERHASIL OFFLINE"
      if (httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408 && httpStatus !== 429) {
        throw new Error(dbError.message || "Presensi ditolak oleh server.");
      }
      saveOfflineLog(newLog);
      showModernAlert("BERHASIL (OFFLINE) ⚠️! Server sedang sibuk, absen disimpan lokal dan akan disinkronkan otomatis.", "warning");
      return;
    }

    const namaDepan = info.nama.split(' ')[0];
    const isMasukType = tipe === 'MASUK' || tipe === 'DINAS LUAR';
    let successMsg;

    if (isMasukType && telat) {
      // Hitung sudah berapa kali telat masuk dalam minggu berjalan (Senin-Minggu ini)
      let jumlahTelatMingguIni = 1;
      try {
        const mondayStr = getMondayISO(sekarang);
        const { data: telatLogs, error: telatErr } = await supabaseClient
          .from("logs")
          .select("waktu")
          .eq("nama", nama)
          .eq("isLate", true)
          .gte("waktu", mondayStr + "T04:00:00")
          .or("status.ilike.MASUK%,status.ilike.DINAS LUAR%,status.ilike.BERANGKAT%");
        if (!telatErr && telatLogs) jumlahTelatMingguIni = telatLogs.length;
      } catch (e) {
        console.warn("Gagal menghitung rekap telat mingguan:", e);
      }

      successMsg = `⚠️ Anda tercatat TERLAMBAT masuk hari ini.\nIni adalah keterlambatan ke-${jumlahTelatMingguIni} Anda minggu ini. Mohon lebih disiplin ya, ${namaDepan}!`;
    } else if (isMasukType) {
      successMsg = `${getSapaanWaktu(sekarang.getHours())}, ${namaDepan}! 👋\nAbsen masuk berhasil, selamat bekerja & semoga hari ini menyenangkan!`;
    } else {
      successMsg = `Sampai jumpa, ${namaDepan}! 🙏\nAbsen pulang berhasil, terima kasih atas kerja keras Anda hari ini.`;
    }

    showModernAlert(successMsg, telat ? "warning" : "success");
    await syncDataTerminal();

  } catch (err) {
    showModernAlert("GAGAL: " + err.message, "error");
  } finally {
    isSubmittingAbsen = false;
    allBtns.forEach(b => (b.disabled = false));
    if (btn) {
      btn.innerHTML = originalContent;
      if (typeof lucide !== 'undefined') lucide.createIcons();
    }
  }
}

// --- MODERN MODAL SYSTEM ---
let modalResolve = null;

function settlePendingModal(val = null) {
  if (modalResolve) {
    const prev = modalResolve;
    modalResolve = null;
    prev(val);
  }
}

function showModernAlert(msg, type = "info") {
  settlePendingModal(null);
  return new Promise((resolve) => {
    const overlay = document.getElementById("modalOverlay");
    const title = document.getElementById("modalTitle");
    const message = document.getElementById("modalMessage");
    const inputCont = document.getElementById("modalInputContainer");
    const cancelBtn = document.getElementById("modalCancelBtn");
    const confirmBtn = document.getElementById("modalConfirmBtn");
    const icon = document.getElementById("modalIcon");

    title.innerText = type.toUpperCase();
    message.innerText = msg;
    inputCont.style.display = "none";
    cancelBtn.style.display = "none";

    // Icon & Color (termasuk dukungan warna warning)
    if (type === "error") {
      icon.style.background = "rgba(239, 68, 68, 0.12)";
      icon.style.color = "#ef4444";
      icon.innerText = "!";
    } else if (type === "warning") {
      icon.style.background = "rgba(245, 158, 11, 0.14)";
      icon.style.color = "#f59e0b";
      icon.innerText = "⚠";
    } else if (type === "success") {
      icon.style.background = "rgba(16, 185, 129, 0.14)";
      icon.style.color = "#10b981";
      icon.innerText = "✓";
    } else {
      icon.style.background = "rgba(79, 70, 229, 0.12)";
      icon.style.color = "#4f46e5";
      icon.innerText = "i";
    }

    modalResolve = resolve;
    confirmBtn.onclick = () => {
      overlay.style.display = "none";
      settlePendingModal();
    };

    overlay.style.display = "flex";
  });
}

function showModernPrompt(ttl, msg, inputType = "text") {
  settlePendingModal(null);
  return new Promise((resolve) => {
    const overlay = document.getElementById("modalOverlay");
    const title = document.getElementById("modalTitle");
    const message = document.getElementById("modalMessage");
    const inputCont = document.getElementById("modalInputContainer");
    const input = document.getElementById("modalInput");
    const cancelBtn = document.getElementById("modalCancelBtn");
    const confirmBtn = document.getElementById("modalConfirmBtn");
    const icon = document.getElementById("modalIcon");

    title.innerText = ttl;
    message.innerText = msg;
    inputCont.style.display = "block";
    input.type = inputType;
    input.value = "";
    cancelBtn.style.display = "block";

    // Reset icon agar tidak tertinggal warna merah/hijau dari alert sebelumnya
    icon.style.background = "rgba(79, 70, 229, 0.12)";
    icon.style.color = "#4f46e5";
    icon.innerText = "?";

    const submitVal = () => {
      const val = input.value;
      overlay.style.display = "none";
      input.onkeydown = null;
      settlePendingModal(val);
    };

    confirmBtn.onclick = submitVal;
    input.onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); submitVal(); }
      else if (e.key === "Escape") { e.preventDefault(); closeModal(); }
    };

    modalResolve = resolve;
    overlay.style.display = "flex";
    setTimeout(() => input.focus(), 100);
  });
}

function closeModal() {
  document.getElementById("modalOverlay").style.display = "none";
  const input = document.getElementById("modalInput");
  if (input) input.onkeydown = null;
  settlePendingModal(null);
}

// Admin Entry (Hidden)
let loginClicks = 0;
let lastClickTime = 0;

function hiddenLogin() {
  const currentTime = Date.now();
  if (currentTime - lastClickTime < 500) {
    loginClicks++;
  } else {
    loginClicks = 1;
  }
  lastClickTime = currentTime;

  if (loginClicks >= 5) {
    loginClicks = 0;
    loginAdmin();
  }
}

async function loginAdmin() {
  const username = await showModernPrompt("Security Entry", "Masukkan Username Admin:", "text");
  if (username === null || username.trim() === "") return;

  const password = await showModernPrompt("Security Entry", "Masukkan Password Admin:", "password");
  if (password === null) return;

  try {
    const res = await fetch(`${SB_URL}/functions/v1/login-admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password }),
    });
    const result = await res.json();
    if (!res.ok || result.error) throw new Error(result.error || "Login gagal");

    localStorage.setItem("hris_token", result.token);
    localStorage.setItem("hris_admin_user", JSON.stringify({ ...result.user, username: username.trim() }));
    const role = result.user?.role;
    const access = (result.user?.company_access || "ALL").toLowerCase();
    if (role === "super_admin" || access === "all") {
      window.location.href = "/admin";
    } else if (access.includes("fortune") || access.includes("frz")) {
      window.location.href = "/admin-frz";
    } else if (access.includes("mitra") || access === "mb") {
      window.location.href = "/admin-mb";
    } else {
      window.location.href = "/admin-kbi";
    }
  } catch (err) {
    showModernAlert(err.message, "error");
  }
}
