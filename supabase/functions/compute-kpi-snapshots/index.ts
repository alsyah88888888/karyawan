// Edge Function: compute-kpi-snapshots
// Dipanggil pg_cron 3x (harian/mingguan/bulanan, lihat migration
// 0005_kpi_cron.sql) - menghitung skor KPI otomatis tiap karyawan untuk
// periode yang baru saja selesai, disimpan ke tabel kpi_snapshots supaya
// dashboard tidak perlu hitung ulang dari tabel logs tiap kali dibuka.
//
// Catatan penting: logika hadir/telat di sini adalah PORTING dari
// hitungDetailGaji() di admin.js (~admin.js:679-726) - hanya bagian
// murni hadir/telat/hari-kerja-nya saja (bukan lembur/gaji), karena
// hitungDetailGaji aslinya bergantung pada DOM/variabel global browser
// dan tidak bisa dipanggil langsung dari sini (Deno, server-side).
// KALAU formula hadir/telat di admin.js berubah, mirror perubahannya
// ke sini juga supaya skor KPI tidak melenceng dari angka payroll.
//
// Deploy: supabase functions deploy compute-kpi-snapshots --no-verify-jwt
// Secret : supabase secrets set KPI_CRON_SECRET=xxxxxxxxxxxx

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { normalisasiNama } from "../_shared/normalize.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KPI_CRON_SECRET = Deno.env.get("KPI_CRON_SECRET")!;

type PeriodType = "daily" | "weekly" | "monthly";

function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// Tanggal "hari ini" versi WIB (UTC+7), dipakai sebagai titik acuan semua
// perhitungan periode di bawah - konsisten dengan getISODate() di script.js.
function todayWIB(): Date {
  return new Date(Date.now() + 7 * 60 * 60 * 1000);
}

// Konversi teks waktu log (baik WIB naive "2026-07-23T09:15:00" maupun legacy UTC "...Z")
// menjadi Date beracuan UTC-mirror WIB (sehingga .getUTCDay() dan .toISOString().slice(0,10) akurat WIB).
function parseLogWaktuAsWIB(raw: string): Date {
  const str = String(raw || "").trim();
  if (str.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(str)) {
    return new Date(new Date(str).getTime() + 7 * 60 * 60 * 1000);
  }
  return new Date(`${str}Z`);
}

function getPeriodRange(periodType: PeriodType): { start: string; end: string } {
  const now = todayWIB();

  if (periodType === "daily") {
    const d = toISODate(now);
    return { start: d, end: d };
  }

  if (periodType === "weekly") {
    // Dipanggil Senin dini hari untuk minggu yang BARU SAJA selesai (Senin-Minggu lalu)
    const hari = now.getUTCDay(); // 0=Minggu..6=Sabtu (now sudah digeser ke WIB)
    const selisihKeSeninIni = hari === 0 ? 6 : hari - 1;
    const seninIni = new Date(now);
    seninIni.setUTCDate(now.getUTCDate() - selisihKeSeninIni);
    const seninLalu = new Date(seninIni);
    seninLalu.setUTCDate(seninIni.getUTCDate() - 7);
    const mingguLalu = new Date(seninLalu);
    mingguLalu.setUTCDate(seninLalu.getUTCDate() + 6);
    return { start: toISODate(seninLalu), end: toISODate(mingguLalu) };
  }

  // monthly: dipanggil tanggal 1 untuk bulan yang baru saja selesai
  const bulanIni = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const bulanLaluAkhir = new Date(bulanIni);
  bulanLaluAkhir.setUTCDate(bulanLaluAkhir.getUTCDate() - 1);
  const bulanLaluAwal = new Date(Date.UTC(bulanLaluAkhir.getUTCFullYear(), bulanLaluAkhir.getUTCMonth(), 1));
  return { start: toISODate(bulanLaluAwal), end: toISODate(bulanLaluAkhir) };
}

// Jumlah hari kerja efektif (Senin-Sabtu dikurangi hari libur nasional di tabel holidays)
function hitungHariKerjaEfektif(startStr: string, endStr: string, holidaySet: Set<string>): number {
  const start = new Date(startStr + "T00:00:00Z");
  const end = new Date(endStr + "T23:59:59Z");
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const dStr = toISODate(cur);
    if (cur.getUTCDay() !== 0 && !holidaySet.has(dStr)) count++;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== KPI_CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  let periodType: PeriodType = "daily";
  let overrideStart: string | undefined;
  let overrideEnd: string | undefined;
  try {
    const body = await req.json();
    if (body?.periodType) periodType = body.periodType;
    if (body?.periodStart) overrideStart = body.periodStart;
    if (body?.periodEnd) overrideEnd = body.periodEnd;
  } catch {
    // body kosong -> default 'daily', periode berjalan
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { start, end } = overrideStart && overrideEnd
    ? { start: overrideStart, end: overrideEnd }
    : getPeriodRange(periodType);

  // Ambil daftar hari libur nasional dalam rentang periode
  const { data: holidayRows } = await supabase
    .from("holidays")
    .select("tgl")
    .gte("tgl", start)
    .lte("tgl", end);
  const holidaySet = new Set<string>((holidayRows || []).map((h) => String(h.tgl)));

  const totalHariKerja = hitungHariKerjaEfektif(start, end, holidaySet);

  // Jangan timpa KPI harian dengan 0.0 / Grade C pada hari Minggu atau Libur Nasional
  if (periodType === "daily" && totalHariKerja === 0) {
    return new Response(
      JSON.stringify({ periodType, start, end, skipped: true, reason: "Hari Minggu atau Libur Nasional" }),
      { headers: { "Content-Type": "application/json" } }
    );
  }

  const { data: karyawan, error: errKar } = await supabase
    .from("karyawan")
    .select("id, nama, dept, jabatan");
  if (errKar) return new Response(JSON.stringify({ error: errKar.message }), { status: 500 });

  // Ambil seluruh log dalam periode dengan paginasi 1.000 baris agar tidak terpotong batas PostgREST
  const startWib = `${start}T00:00:00`;
  const endWib = `${end}T23:59:59`;
  const logsPeriode: Array<{ id: number; karyawan_id: number | null; nama: string | null; status: string | null; waktu: string; isLate: boolean | null }> = [];
  let from = 0;
  const batchSize = 1000;
  while (true) {
    const { data: batch, error: errLog } = await supabase
      .from("logs")
      .select("id, karyawan_id, nama, status, waktu, isLate")
      .gte("waktu", startWib)
      .lte("waktu", endWib)
      .order("id", { ascending: true })
      .range(from, from + batchSize - 1);
    if (errLog) return new Response(JSON.stringify({ error: errLog.message }), { status: 500 });
    if (!batch || batch.length === 0) break;
    logsPeriode.push(...batch);
    if (batch.length < batchSize) break;
    from += batchSize;
  }

  // Ambil review manual dalam rentang tanggal dibuat (karena kolom period berformat teks seperti "April 2026")
  const { data: allReviews } = await supabase
    .from("performance_reviews")
    .select("id, employee_id, kpi_score, period, created_at")
    .gte("created_at", `${start}T00:00:00+07:00`)
    .lte("created_at", `${end}T23:59:59+07:00`)
    .order("id", { ascending: false });

  const latestReviewByEmp = new Map<number, number>();
  for (const r of allReviews || []) {
    if (r.employee_id != null && !latestReviewByEmp.has(r.employee_id) && r.kpi_score != null) {
      latestReviewByEmp.set(r.employee_id, Number(r.kpi_score));
    }
  }

  const results: Array<{ employee_id: number; status: string }> = [];

  for (const k of karyawan || []) {
    const normNama = normalisasiNama(k.nama);
    const logsKaryawan = logsPeriode.filter((l) =>
      l.karyawan_id != null ? l.karyawan_id === k.id : normalisasiNama(l.nama) === normNama
    );

    // hadir: hari unik (buffer shift malam 4 jam) dengan status MASUK/BERANGKAT/DINAS LUAR
    const hariHadirSet = new Set<string>();
    for (const l of logsKaryawan) {
      const s = (l.status || "").toUpperCase();
      if (s.startsWith("MASUK") || s.startsWith("BERANGKAT") || s.startsWith("DINAS LUAR")) {
        const wibDate = parseLogWaktuAsWIB(l.waktu);
        const shifted = new Date(wibDate.getTime() - 4 * 3600000);
        const dStr = toISODate(shifted);
        if (shifted.getUTCDay() !== 0 && !holidaySet.has(dStr)) hariHadirSet.add(dStr);
      }
    }
    const hadir = hariHadirSet.size;

    const telat = logsKaryawan.filter((l) => {
      const s = (l.status || "").toUpperCase();
      return (s.startsWith("MASUK") || s.startsWith("BERANGKAT") || s.startsWith("DINAS LUAR")) && l.isLate;
    }).length;

    const attendanceScore = totalHariKerja > 0 ? Math.min(100, (hadir / totalHariKerja) * 100) : 0;
    const punctualityScore = hadir > 0 ? Math.max(0, Math.min(100, ((hadir - telat) / hadir) * 100)) : 0;

    const manualScore = latestReviewByEmp.has(k.id) ? latestReviewByEmp.get(k.id)! : null;
    const finalScore =
      manualScore != null
        ? attendanceScore * 0.35 + punctualityScore * 0.25 + manualScore * 0.4
        : attendanceScore * 0.6 + punctualityScore * 0.4;

    const finalGrade = finalScore >= 85 ? "A" : finalScore >= 70 ? "B" : "C";

    const { error: upsertErr } = await supabase.from("kpi_snapshots").upsert(
      {
        employee_id: k.id,
        period_type: periodType,
        period_start: start,
        period_end: end,
        dept: k.dept,
        jabatan: k.jabatan,
        attendance_score: Math.round(attendanceScore * 100) / 100,
        punctuality_score: Math.round(punctualityScore * 100) / 100,
        manual_kpi_score: manualScore,
        final_score: Math.round(finalScore * 100) / 100,
        final_grade: finalGrade,
        hadir,
        telat,
        total_hari_kerja: totalHariKerja,
      },
      { onConflict: "employee_id,period_type,period_start" }
    );

    results.push({ employee_id: k.id, status: upsertErr ? `error: ${upsertErr.message}` : "ok" });
  }

  return new Response(
    JSON.stringify({ periodType, start, end, totalKaryawan: karyawan?.length || 0, results }),
    { headers: { "Content-Type": "application/json" } }
  );
});
