// Edge Function: send-checkout-reminder
// Dipanggil pg_cron tiap hari jam 23:00 WIB (lihat
// supabase/migrations/0011_checkout_reminder.sql). Mengecek siapa saja
// karyawan yang sudah presensi MASUK/DINAS LUAR hari ini tapi BELUM presensi
// PULANG, lalu kirim reminder formal via wa-gateway - supaya jam kerja tidak
// gagal terhitung ke payroll gara-gara lupa presensi pulang.
//
// FERZA FARIZ dikecualikan dari reminder ini (shift-nya memang wajar masih
// berjalan lewat jam segitu, atas permintaan eksplisit user - lihat riwayat
// percakapan, bukan bug kalau namanya tidak pernah dapat reminder ini).
//
// Deploy: supabase functions deploy send-checkout-reminder --no-verify-jwt
//   (sama seperti send-attendance-reminder - dipicu pg_cron, bukan user
//    login, jadi otorisasinya lewat x-cron-secret, BUKAN Supabase JWT.)
// Secret : pakai CRON_SECRET yang sama dengan send-attendance-reminder
//          (WA_GATEWAY_URL/WA_GATEWAY_SECRET juga sudah ada dari situ)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { normalisasiNama } from "../_shared/normalize.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WA_GATEWAY_URL = Deno.env.get("WA_GATEWAY_URL")!;
const WA_GATEWAY_SECRET = Deno.env.get("WA_GATEWAY_SECRET")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET")!;

const DIKECUALIKAN = ["ferza fariz"];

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

  const { data: karyawan, error: errKar } = await supabase
    .from("karyawan")
    .select("id, nama, nomor_wa")
    .not("nomor_wa", "is", null)
    .neq("nomor_wa", "");
  if (errKar) {
    return new Response(JSON.stringify({ error: errKar.message }), { status: 500 });
  }

  // PENTING: kolom logs.waktu disimpan sebagai teks LOKAL WIB tanpa offset
  // zona waktu - batas filter harus format naive yang sama (tanpa "Z"), lihat
  // catatan lengkap penyebabnya di send-attendance-reminder/index.ts.
  const startUtc = `${tanggal}T00:00:00`;
  const endUtc = `${tanggal}T23:59:59`;

  const { data: logsHariIni, error: errLog } = await supabase
    .from("logs")
    .select("karyawan_id, nama, status, waktu")
    .gte("waktu", startUtc)
    .lte("waktu", endUtc)
    .order("waktu", { ascending: true });
  if (errLog) {
    return new Response(JSON.stringify({ error: errLog.message }), { status: 500 });
  }

  // Urutkan log tiap karyawan secara kronologis, lalu telusuri: status
  // "masih di dalam" (belum pulang) jadi true setelah MASUK/DINAS LUAR, dan
  // kembali false setelah PULANG - menangani kasus dinas luar berkali-kali
  // dalam sehari (mis. dinas ke Solo lalu pulang dinas, dinas lagi ke
  // Bandung, dst), bukan cuma sepasang masuk-pulang tunggal.
  //
  // Dilacak lewat DUA kunci - karyawan_id (FK stabil, sama seperti
  // compute-kpi-snapshots) dan nama dinormalisasi sebagai fallback untuk
  // baris logs lama sebelum kolom karyawan_id dibackfill - supaya dua
  // karyawan dengan nama sama persis tidak ikut tertukar status-nya.
  const statusById = new Map<number, boolean>();
  const statusByNama = new Map<string, boolean>();
  for (const l of logsHariIni || []) {
    const s = (l.status || "").toUpperCase();
    const sedangMasuk = s.startsWith("MASUK") || s.startsWith("BERANGKAT") || s.startsWith("DINAS LUAR");
    const sedangPulang = s.startsWith("PULANG");
    if (!sedangMasuk && !sedangPulang) continue;
    if (l.karyawan_id != null) statusById.set(l.karyawan_id, sedangMasuk);
    else statusByNama.set(normalisasiNama(l.nama), sedangMasuk);
  }

  const belumPulang = (karyawan || []).filter((k) => {
    if (!k.nomor_wa) return false;
    if (DIKECUALIKAN.includes(normalisasiNama(k.nama))) return false;
    if (statusById.has(k.id)) return statusById.get(k.id) === true;
    return statusByNama.get(normalisasiNama(k.nama)) === true;
  });

  const hasil: Array<{ nama: string; status: string; detail?: unknown }> = [];

  for (const k of belumPulang) {
    // Dedup: kalau reminder pulang hari ini sudah pernah tercatat, skip.
    // jenis='pulang' supaya tidak bentrok dengan dedup reminder MASUK.
    const { error: dupErr } = await supabase
      .from("reminder_log")
      .insert({ nama: k.nama, tanggal, jenis: "pulang" });
    if (dupErr) {
      hasil.push({ nama: k.nama, status: "skip-sudah-dikirim" });
      continue;
    }

    const pesan =
      `Yth. Bapak/Ibu *${k.nama}*,\n\n` +
      `Kami informasikan bahwa hingga pukul 23:00 WIB hari ini, sistem mencatat Anda *belum melakukan presensi pulang*.\n\n` +
      `Mohon segera melakukan presensi pulang melalui aplikasi. Perlu kami sampaikan bahwa *perhitungan gaji/jam kerja tidak akan tercatat* apabila presensi pulang tidak dilakukan.\n\n` +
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
        await supabase.from("reminder_log").delete().eq("nama", k.nama).eq("tanggal", tanggal).eq("jenis", "pulang");
        hasil.push({ nama: k.nama, status: "gagal", detail: waJson });
      } else {
        hasil.push({ nama: k.nama, status: "terkirim", detail: waJson });
      }
    } catch (e) {
      await supabase.from("reminder_log").delete().eq("nama", k.nama).eq("tanggal", tanggal).eq("jenis", "pulang");
      hasil.push({ nama: k.nama, status: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  }

  return new Response(
    JSON.stringify({ tanggal, totalKaryawan: karyawan?.length || 0, totalBelumPulang: belumPulang.length, hasil }),
    { headers: { "Content-Type": "application/json" } }
  );
});
