// Edge Function: send-salary-report
// Dipanggil dari admin.js (kirimSlipOtomatis) setelah gambar slip diupload ke
// storage bucket "slip-gaji". Function ini yang punya akses ke kredensial WA
// gateway (rahasia), supaya tidak pernah dikirim ke browser admin.
//
// Mengirim lewat wa-gateway self-hosted (Baileys, lihat folder wa-gateway/)
// yang jalan di VPS sendiri - gratis selamanya, mendukung kirim gambar penuh
// tanpa batasan paket/watermark seperti gateway pihak ketiga.
//
// Deploy: supabase functions deploy send-salary-report --no-verify-jwt
//   (--no-verify-jwt WAJIB - gateway Supabase menolak token custom RS256 kita
//    dengan UNAUTHORIZED_ASYMMETRIC_JWT kalau verifikasi bawaan dinyalakan.
//    Karena gateway jadi tidak mengecek apapun, function ini verifikasi
//    sendiri lewat requireAdmin() - kalau dihapus, siapa saja yang tahu URL
//    ini bisa memicu kirim WA ke nomor manapun tanpa login.)
// Secret : supabase secrets set WA_GATEWAY_URL=https://wa.domainanda.com
//          supabase secrets set WA_GATEWAY_SECRET=xxxxxxxxxxxx

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAdmin } from "../_shared/verifyAdmin.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WA_GATEWAY_URL = Deno.env.get("WA_GATEWAY_URL")!;
const WA_GATEWAY_SECRET = Deno.env.get("WA_GATEWAY_SECRET")!;

// Dipanggil langsung dari browser (admin.html di-hosting di domain lain, mis.
// Vercel), jadi wajib kirim header CORS - tanpa ini browser menolak membaca
// respons dan supabase-js melempar "Failed to send a request to the Edge Function".
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function isAllowedStorageImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const expected = new URL(SUPABASE_URL);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === expected.hostname &&
      parsed.pathname.startsWith("/storage/v1/object/")
    );
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const auth = await requireAdmin(req);
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { employeeId, nama, nomor_wa, imageUrl, periode, totalThp } = await req.json();

    if (!imageUrl || typeof imageUrl !== "string" || !isAllowedStorageImageUrl(imageUrl)) {
      return new Response(
        JSON.stringify({ error: "imageUrl tidak valid atau bukan berasal dari Supabase Storage resmi" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let targetNama = String(nama || "");
    let targetWa = String(nomor_wa || "");

    // Validasi lintas perusahaan & ambil nomor WA dari database bila employeeId tersedia
    const companyAccess = String(auth.claims.company_access || "ALL");
    const isSuperAdmin = auth.claims.app_role === "super_admin";

    if (employeeId != null) {
      const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
      const { data: emp, error: empErr } = await supabase
        .from("karyawan")
        .select("id, nama, nomor_wa, perusahaan")
        .eq("id", employeeId)
        .maybeSingle();

      if (empErr || !emp) {
        return new Response(
          JSON.stringify({ error: "Karyawan tidak ditemukan" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const empComp = (emp.perusahaan || "PT. Kola Borasi Indonesia").trim().toLowerCase();
      if (!isSuperAdmin && companyAccess !== "ALL" && empComp !== companyAccess.trim().toLowerCase()) {
        return new Response(
          JSON.stringify({ error: "Anda tidak memiliki akses ke perusahaan karyawan ini" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      targetNama = emp.nama || targetNama;
      targetWa = emp.nomor_wa || targetWa;
    }

    if (!targetWa) {
      return new Response(
        JSON.stringify({ error: "nomor_wa dan imageUrl wajib diisi" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const pesan =
      `Halo *${targetNama}*,\n\n` +
      `Berikut *Slip Gaji Digital* Anda untuk periode *${periode || "-"}*.\n` +
      `Total Gaji Bersih (THP): *Rp ${Number(totalThp || 0).toLocaleString("id-ID")}*\n\n` +
      `Slip ini bersifat rahasia, mohon tidak disebarluaskan.\n` +
      `_Pesan otomatis - HRIS KOBOI_`;

    const waRes = await fetch(`${WA_GATEWAY_URL}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gateway-secret": WA_GATEWAY_SECRET,
      },
      body: JSON.stringify({ target: targetWa, message: pesan, imageUrl }),
      signal: AbortSignal.timeout(15000),
    });

    const rawText = await waRes.text();
    let waJson: Record<string, unknown> = {};
    try {
      waJson = JSON.parse(rawText);
    } catch {
      waJson = { error: `Respons non-JSON dari wa-gateway (HTTP ${waRes.status})`, raw: rawText.slice(0, 200) };
    }

    if (!waRes.ok || waJson?.error) {
      return new Response(
        JSON.stringify({ error: waJson.error || "Gagal mengirim via wa-gateway", detail: waJson }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ ok: true, detail: waJson }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
