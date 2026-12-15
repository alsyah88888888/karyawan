// Edge Function: send-leave-notification
// Kirim WA otomatis di dua momen alur pengajuan cuti:
//   - event "new_request": karyawan baru saja mengajukan cuti -> WA ke admin
//   - event "approved"/"rejected": admin baru saja memutuskan -> WA ke karyawan
// Data (nama, nomor WA, tanggal, dst) selalu diambil ulang dari database
// pakai service_role, TIDAK dipercaya dari payload client - supaya tidak bisa
// dipakai mengirim pesan palsu ke nomor sembarangan.
//
// Deploy: supabase functions deploy send-leave-notification --no-verify-jwt
// Secret : supabase secrets set ADMIN_NOTIFY_PHONE=628xxxxxxxxxx
//          (WA_GATEWAY_URL, WA_GATEWAY_SECRET, JWT_ISSUER sudah ada dari fitur lain)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { verifyAnyUser } from "../_shared/verifyAdmin.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WA_GATEWAY_URL = Deno.env.get("WA_GATEWAY_URL") || "";
const WA_GATEWAY_SECRET = Deno.env.get("WA_GATEWAY_SECRET") || "";
const FONNTE_TOKEN = Deno.env.get("FONNTE_TOKEN") || "";
const ADMIN_NOTIFY_PHONE =
  Deno.env.get("ADMIN_NOTIFY_PHONE") || "6281386175161,6285774444805,6285881803941";

function parseRecipientList(raw: string): string[] {
  const unique = new Set<string>();
  for (const part of String(raw || "").split(/[,;\n]+/)) {
    const digits = part.replace(/\D/g, "");
    if (!digits) continue;
    const normalized = digits.startsWith("0")
      ? "62" + digits.slice(1)
      : digits.startsWith("62")
        ? digits
        : "62" + digits;
    if (normalized.length >= 10 && normalized.length <= 15) unique.add(normalized);
  }
  return Array.from(unique);
}

function isImagePath(path?: string | null): boolean {
  if (!path) return false;
  return /\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(path.trim());
}

function getAdminLinkForCompany(perusahaan?: string | null) {
  const lower = (perusahaan || "").toLowerCase();
  if (lower.includes("fortune") || lower.includes("frz")) return "https://karyawan-rosy.vercel.app/admin-frz";
  if (lower.includes("mitra") || lower === "mb") return "https://karyawan-rosy.vercel.app/admin-mb";
  return "https://karyawan-rosy.vercel.app/admin-kbi";
}

function calcCalendarDays(startIso: string, endIso: string) {
  const s = new Date(`${startIso}T00:00:00+07:00`);
  const e = new Date(`${endIso}T00:00:00+07:00`);
  if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return 1;
  return Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

type MediaAttachment = {
  imageUrl?: string;
  documentUrl?: string;
  fileName?: string;
  mimetype?: string;
};

async function kirimViaGateway(target: string, message: string, media?: MediaAttachment) {
  if (!WA_GATEWAY_URL || !WA_GATEWAY_SECRET) {
    throw new Error("WA_GATEWAY_URL / WA_GATEWAY_SECRET belum dikonfigurasi");
  }
  const payload: Record<string, string> = { target, message };
  if (media?.imageUrl) payload.imageUrl = media.imageUrl;
  if (media?.documentUrl) {
    payload.documentUrl = media.documentUrl;
    if (media.fileName) payload.fileName = media.fileName;
    if (media.mimetype) payload.mimetype = media.mimetype;
  }

  const res = await fetch(`${WA_GATEWAY_URL}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-gateway-secret": WA_GATEWAY_SECRET },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  const raw = await res.text();
  let j: Record<string, unknown> = {};
  try {
    j = JSON.parse(raw);
  } catch {
    throw new Error(`Respons non-JSON dari wa-gateway (HTTP ${res.status})`);
  }
  if (!res.ok || j?.error) throw new Error(String(j?.error || `HTTP ${res.status}`));
}

async function kirimViaFonnte(target: string, message: string, media?: MediaAttachment) {
  if (!FONNTE_TOKEN) {
    throw new Error("FONNTE_TOKEN tidak tersedia");
  }
  const normalized = String(target).replace(/\D/g, "").replace(/^0/, "62");
  const form = new URLSearchParams();
  form.set("target", normalized);
  form.set("message", message);
  form.set("countryCode", "62");
  if (media?.imageUrl) form.set("url", media.imageUrl);
  else if (media?.documentUrl) {
    form.set("url", media.documentUrl);
    if (media.fileName) form.set("filename", media.fileName);
  }

  const res = await fetch("https://api.fonnte.com/send", {
    method: "POST",
    headers: { Authorization: FONNTE_TOKEN },
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  const raw = await res.text();
  let j: Record<string, unknown> = {};
  try {
    j = JSON.parse(raw);
  } catch {
    throw new Error(`Respons non-JSON dari Fonnte (HTTP ${res.status})`);
  }
  if (!res.ok || j?.status === false) {
    throw new Error(String(j?.reason || j?.detail || j?.error || `Fonnte HTTP ${res.status}`));
  }
}

async function kirimWA(target: string, message: string, media?: MediaAttachment): Promise<"wa-gateway" | "fonnte"> {
  let gwErrMsg = "";
  try {
    await kirimViaGateway(target, message, media);
    return "wa-gateway";
  } catch (err) {
    gwErrMsg = err instanceof Error ? err.message : String(err);
    // Jika kirim beserta media gagal di wa-gateway, coba kirim teks saja sebelum fallback ke Fonnte
    if (media?.imageUrl || media?.documentUrl) {
      try {
        console.warn("[send-leave-notification] Kirim dengan media gagal, retry teks via wa-gateway:", gwErrMsg);
        await kirimViaGateway(target, message);
        return "wa-gateway";
      } catch (err2) {
        gwErrMsg = err2 instanceof Error ? err2.message : String(err2);
      }
    }
    console.warn("[send-leave-notification] wa-gateway gagal, mencoba fallback Fonnte:", gwErrMsg);
  }

  try {
    await kirimViaFonnte(target, message, media);
    return "fonnte";
  } catch (fonnteErr) {
    const fMsg = fonnteErr instanceof Error ? fonnteErr.message : String(fonnteErr);
    throw new Error(`wa-gateway: ${gwErrMsg} | fonnte: ${fMsg}`);
  }
}

function fmtTgl(iso: string) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00+07:00`) : new Date(iso);
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const auth = await verifyAnyUser(req);
  if (!auth.ok) return json({ error: auth.error }, 401);

  try {
    const { leaveRequestId, event } = await req.json();
    if (!leaveRequestId || !["new_request", "resend_admin", "approved", "rejected"].includes(event)) {
      return json({ error: "leaveRequestId dan event (new_request/resend_admin/approved/rejected) wajib diisi" }, 400);
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: lv, error: lvErr } = await supabase
      .from("leave_requests")
      .select("id, employee_id, status, type, start_date, end_date, reason, rejection_reason, attachment_url, karyawan(nama, nik, dept, jabatan, nomor_wa, sisa_cuti, perusahaan)")
      .eq("id", leaveRequestId)
      .single();

    if (lvErr || !lv) return json({ error: "Pengajuan cuti tidak ditemukan" }, 404);
    const karyawan = Array.isArray(lv.karyawan) ? lv.karyawan[0] : lv.karyawan;

    // Pastikan status di DB cocok dengan event notifikasi (cegah pemalsuan WA approval/rejection)
    const expectedStatus: Record<string, string> = {
      new_request: "PENDING",
      approved: "APPROVED",
      rejected: "REJECTED",
    };
    if (expectedStatus[event] && String(lv.status || "").toUpperCase() !== expectedStatus[event]) {
      return json({ error: `Status cuti saat ini (${lv.status}) tidak sesuai dengan event ${event}` }, 409);
    }

    const isRoleAdmin = auth.claims.app_role === "admin" || auth.claims.app_role === "super_admin";
    const isOwner = auth.claims.app_role === "user" && Number(auth.claims.karyawan_id) === lv.employee_id;

    let isAuthorizedAdmin = false;
    if (isRoleAdmin) {
      const adminId = Number(auth.claims.admin_id);
      const { data: acc } = await supabase
        .from("admin_accounts")
        .select("id, role, company_access, is_active")
        .eq("id", adminId)
        .maybeSingle();

      if (acc && acc.is_active === true) {
        const isSuper = acc.role === "super_admin";
        let moduleAllowed = true;
        if (!isSuper) {
          const { data: mod } = await supabase
            .from("admin_module_settings")
            .select("enabled_for_admin")
            .eq("module_key", "leave_management")
            .maybeSingle();
          moduleAllowed = mod?.enabled_for_admin !== false;
        }
        const empComp = (karyawan?.perusahaan || "PT. Kola Borasi Indonesia").trim().toLowerCase();
        const accessComp = (acc.company_access || "ALL").trim().toLowerCase();
        const companyAllowed = isSuper || accessComp === "all" || accessComp === empComp;
        isAuthorizedAdmin = moduleAllowed && companyAllowed;
      }
    }

    if (event === "new_request" || event === "resend_admin") {
      if (event === "new_request" && !isAuthorizedAdmin && !isOwner) return json({ error: "Tidak diizinkan" }, 403);
      if (event === "resend_admin" && !isAuthorizedAdmin) return json({ error: "Hanya admin berwenang yang boleh mengirim ulang pengajuan cuti" }, 403);

      const recipients = parseRecipientList(ADMIN_NOTIFY_PHONE);
      if (recipients.length === 0) return json({ error: "ADMIN_NOTIFY_PHONE belum di-set" }, 500);

      let attachmentMedia: MediaAttachment | undefined = undefined;
      let attachmentNote = "-";
      if (lv.attachment_url) {
        const { data: signed } = await supabase.storage
          .from("leave-attachments")
          .createSignedUrl(lv.attachment_url, 3600);
        if (signed?.signedUrl) {
          const baseName = String(lv.attachment_url).split("/").pop() || "Lampiran_Cuti";
          if (isImagePath(lv.attachment_url)) {
            attachmentMedia = { imageUrl: signed.signedUrl };
            attachmentNote = "Gambar terlampir pada pesan ini";
          } else {
            const isPdf = /\.pdf(\?.*)?$/i.test(lv.attachment_url);
            attachmentMedia = {
              documentUrl: signed.signedUrl,
              fileName: baseName,
              mimetype: isPdf ? "application/pdf" : "application/octet-stream",
            };
            attachmentNote = `Dokumen terlampir (${baseName})`;
          }
        } else {
          attachmentNote = "Terlampir (lihat di Dashboard Admin)";
        }
      }

      const durasi = calcCalendarDays(lv.start_date, lv.end_date);
      const perusahaan = karyawan?.perusahaan || "PT. Kola Borasi Indonesia";
      const adminLink = getAdminLinkForCompany(perusahaan).replace(/^https?:\/\//, "");
      const statusUpper = String(lv.status || "PENDING").toUpperCase();
      const statusLabel = statusUpper === "APPROVED"
        ? "DISETUJUI (APPROVED)"
        : statusUpper === "REJECTED"
          ? "DITOLAK (REJECTED)"
          : "MENUNGGU PERSETUJUAN (PENDING)";

      const isSakit = String(lv.type || "").toUpperCase().includes("SAKIT");
      const sisaSekarang = Number(karyawan?.sisa_cuti ?? 0);
      const estimasiSisa = Math.max(0, sisaSekarang - durasi);
      const sisaCutiLine = (statusUpper === "PENDING" && !isSakit)
        ? `${sisaSekarang} hari (sisa ${estimasiSisa} hari setelah disetujui)`
        : `${sisaSekarang} hari`;

      const pesan =
        `*SURAT PERMOHONAN CUTI / IZIN*\n` +
        `*${perusahaan.toUpperCase()}*\n` +
        `================================\n\n` +
        `Yth. Pimpinan / HRD ${perusahaan}\n` +
        `Di tempat\n\n` +
        `Dengan hormat,\n\n` +
        `Saya yang bertanda tangan di bawah ini:\n` +
        `- Nama Lengkap : ${karyawan?.nama || "-"}\n` +
        `- NIK          : ${karyawan?.nik || "-"}\n` +
        `- Jabatan      : ${karyawan?.jabatan || "-"}\n` +
        `- Divisi       : ${karyawan?.dept || "-"}\n` +
        `- Sisa Cuti    : ${sisaCutiLine}\n\n` +
        `Dengan ini bermaksud mengajukan permohonan cuti/izin dengan rincian sebagai berikut:\n` +
        `- Jenis Cuti   : ${lv.type}\n` +
        `- Tanggal      : ${fmtTgl(lv.start_date)} s/d ${fmtTgl(lv.end_date)} (${durasi} hari)\n` +
        `- Keperluan    : ${lv.reason || "-"}\n` +
        `- Lampiran     : ${attachmentNote}\n` +
        `- Status       : ${statusLabel}\n\n` +
        `Demikian surat permohonan ini saya sampaikan. Atas perhatian dan persetujuan Bapak/Ibu, saya ucapkan terima kasih.\n\n` +
        `Hormat saya,\n` +
        `*${karyawan?.nama || "-"}*\n\n` +
        `--------------------------------\n` +
        `Dashboard HRIS: ${adminLink}`;

      const results: Array<{ target: string; ok: boolean; provider?: string; error?: string }> = [];
      for (const target of recipients) {
        try {
          const provider = await kirimWA(target, pesan, attachmentMedia);
          results.push({ target, ok: true, provider });
        } catch (err) {
          results.push({ target, ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }

      const sent = results.filter((r) => r.ok);
      if (sent.length === 0) {
        return json({ error: results.map((r) => `${r.target}: ${r.error}`).join(" ; ") }, 500);
      }
      return json({
        ok: true,
        sentCount: sent.length,
        totalTargets: recipients.length,
        withImage: Boolean(attachmentMedia?.imageUrl || attachmentMedia?.documentUrl),
        results,
      });
    } else {
      if (!isAuthorizedAdmin) return json({ error: "Hanya admin berwenang yang boleh mengirim notifikasi keputusan" }, 403);
      if (!karyawan?.nomor_wa) return json({ error: "Karyawan tidak punya nomor WA" }, 400);

      const perusahaan = karyawan?.perusahaan || "PT. Kola Borasi Indonesia";
      const pesan =
        event === "approved"
          ? `*PEMBERITAHUAN PERSETUJUAN CUTI / IZIN*\n*${perusahaan.toUpperCase()}*\n\nYth. Sdr/i ${karyawan?.nama || "-"},\n\nPengajuan *${lv.type}* Anda untuk periode ${fmtTgl(lv.start_date)} s/d ${fmtTgl(lv.end_date)} telah *DISETUJUI*.\nSisa kuota cuti tahunan Anda saat ini: *${karyawan.sisa_cuti ?? 0} hari*.\n\nHormat kami,\nHRD ${perusahaan}`
          : `*PEMBERITAHUAN PENOLAKAN CUTI / IZIN*\n*${perusahaan.toUpperCase()}*\n\nYth. Sdr/i ${karyawan?.nama || "-"},\n\nMohon maaf, pengajuan *${lv.type}* Anda untuk periode ${fmtTgl(lv.start_date)} s/d ${fmtTgl(lv.end_date)} *BELUM DAPAT DISETUJUI (DITOLAK)*.${lv.rejection_reason ? `\nAlasan: ${lv.rejection_reason}` : ""}\nSilakan berkoordinasi lebih lanjut dengan atasan langsung atau HRD.\n\nHormat kami,\nHRD ${perusahaan}`;
      const provider = await kirimWA(karyawan.nomor_wa, pesan);
      return json({ ok: true, target: karyawan.nomor_wa, provider });
    }
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
