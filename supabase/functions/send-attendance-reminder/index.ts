// Edge Function: send-attendance-reminder
// Dipanggil oleh pg_cron tiap hari jam 09:30 WIB (lihat supabase/migrations/0009_reminder_0930.sql).
// Mengecek siapa saja karyawan yang belum presensi MASUK / DINAS LUAR hari ini,
// lalu mengirim pesan pengingat via wa-gateway self-hosted (Baileys, lihat
// folder wa-gateway/) ke nomor WA masing-masing.
//
// Deploy: supabase functions deploy send-attendance-reminder --no-verify-jwt
//   (--no-verify-jwt supaya bisa dipanggil pg_cron. Karena itu function ini
//    TIDAK memakai Supabase JWT sama sekali untuk otorisasi - sebagai gantinya
//    setiap request wajib membawa header x-cron-secret yang cocok dengan
//    secret CRON_SECRET, supaya endpoint publiknya tidak bisa dipicu sembarang
//    orang. Jauh lebih aman daripada menaruh service_role key di cron job.)
// Secret : supabase secrets set WA_GATEWAY_URL=https://wa.domainanda.com
//          supabase secrets set WA_GATEWAY_SECRET=xxxxxxxxxxxx
//          supabase secrets set CRON_SECRET=xxxxxxxxxxxx
//          (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY otomatis tersedia di Edge Functions)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { normalisasiNama } from "../_shared/normalize.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WA_GATEWAY_URL = Deno.env.get("WA_GATEWAY_URL")!;
const WA_GATEWAY_SECRET = Deno.env.get("WA_GATEWAY_SECRET")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET")!;

// Tanggal "hari ini" menurut WIB (UTC+7), dalam format YYYY-MM-DD
function tanggalHariIniWIB(): string {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const tanggal = tanggalHariIniWIB();

  // Hari Minggu / hari libur (lihat tabel holidays, migration 0013) - jangan
  // kirim reminder sama sekali, konsisten dengan hitungHariKerjaEfektif() di
  // admin.js yang juga menganggap kedua hari itu bukan hari kerja.
  const hariWIB = new Date(`${tanggal}T00:00:00Z`).getUTCDay();
  if (hariWIB === 0) {
    return new Response(JSON.stringify({ tanggal, skip: true, alasan: "Hari Minggu" }), {
      headers: { "Content-Type": "application/json" },
    });
  }
  const { data: liburHariIni } = await supabase.from("holidays").select("nama").eq("tgl", tanggal).maybeSingle();
  if (liburHariIni) {
    return new Response(JSON.stringify({ tanggal, skip: true, alasan: `Hari libur: ${liburHariIni.nama}` }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Ambil karyawan yang sedang cuti/izin APPROVED hari ini agar tidak dikirimi peringatan alpha
  const { data: cutiHariIni } = await supabase
    .from("leave_requests")
    .select("employee_id")
    .eq("status", "APPROVED")
    .lte("start_date", tanggal)
    .gte("end_date", tanggal);
  const sedangCutiIds = new Set<number>((cutiHariIni || []).map((c) => Number(c.employee_id)));

  const { data: karyawan, error: errKar } = await supabase
    .from("karyawan")
    .select("id, nama, nomor_wa")
    .not("nomor_wa", "is", null)
    .neq("nomor_wa", "");
  if (errKar) {
    return new Response(JSON.stringify({ error: errKar.message }), { status: 500 });
  }

  const startUtc = `${tanggal}T00:00:00`;
  const endUtc = `${tanggal}T23:59:59`;

  const { data: logsHariIni, error: errLog } = await supabase
    .from("logs")
    .select("karyawan_id, nama, status, waktu")
    .gte("waktu", startUtc)
    .lte("waktu", endUtc)
    .or("status.ilike.MASUK%,status.ilike.DINAS LUAR%,status.ilike.BERANGKAT%");
  if (errLog) {
    return new Response(JSON.stringify({ error: errLog.message }), { status: 500 });
  }

  const sudahMasukId = new Set((logsHariIni || []).map((l) => l.karyawan_id).filter((id) => id != null));
  // Fallback nama HANYA untuk log historis yang belum memiliki karyawan_id (cegah tabrakan nama kembar)
  const sudahMasukNama = new Set(
    (logsHariIni || []).filter((l) => l.karyawan_id == null).map((l) => normalisasiNama(l.nama))
  );
  const belumMasuk = (karyawan || []).filter((k) => {
    if (!k.nomor_wa) return false;
    if (sedangCutiIds.has(Number(k.id))) return false;
    if (sudahMasukId.has(k.id)) return false;
    return !sudahMasukNama.has(normalisasiNama(k.nama));
  });

  const hasil: Array<{ nama: string; status: string; detail?: unknown }> = [];

  for (const k of belumMasuk) {
    // Dedup: kalau sudah pernah tercatat terkirim hari ini, skip.
    const { error: dupErr } = await supabase
      .from("reminder_log")
      .insert({ nama: k.nama, tanggal, jenis: "masuk" });
    if (dupErr) {
      hasil.push({ nama: k.nama, status: "skip-sudah-dikirim" });
      continue;
    }

    const pesan =
      `Yth. Bapak/Ibu *${k.nama}*,\n\n` +
      `Kami informasikan bahwa hingga pukul 09:30 WIB hari ini, sistem mencatat Anda *belum melakukan presensi masuk*.\n\n` +
      `Mohon segera melakukan presensi masuk melalui aplikasi. Perlu kami sampaikan bahwa *kehadiran Anda tidak akan tercatat* apabila presensi masuk tidak dilakukan.\n\n` +
      `Atas perhatian dan kerja sama Bapak/Ibu, kami ucapkan terima kasih.\n\n` +
      `Hormat kami,\n_HRIS KOBOI_`;

    try {
      const waRes = await fetch(`${WA_GATEWAY_URL}/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-gateway-secret": WA_GATEWAY_SECRET,
        },
        body: JSON.stringify({ target: k.nomor_wa, message: pesan }),
        signal: AbortSignal.timeout(10000),
      });
      const rawText = await waRes.text();
      let waJson: Record<string, unknown> = {};
      try {
        waJson = JSON.parse(rawText);
      } catch {
        waJson = { error: `Non-JSON HTTP ${waRes.status}`, raw: rawText.slice(0, 150) };
      }

      if (!waRes.ok || waJson?.error) {
        // Rollback dedup agar bisa di-retry bila wa-gateway sementara gangguan
        await supabase.from("reminder_log").delete().eq("nama", k.nama).eq("tanggal", tanggal).eq("jenis", "masuk");
        hasil.push({ nama: k.nama, status: "gagal", detail: waJson });
      } else {
        hasil.push({ nama: k.nama, status: "terkirim", detail: waJson });
      }
    } catch (e) {
      await supabase.from("reminder_log").delete().eq("nama", k.nama).eq("tanggal", tanggal).eq("jenis", "masuk");
      hasil.push({ nama: k.nama, status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  }

  return new Response(
    JSON.stringify({ tanggal, totalKaryawan: karyawan?.length || 0, totalBelumMasuk: belumMasuk.length, hasil }),
    { headers: { "Content-Type": "application/json" } }
  );
});
