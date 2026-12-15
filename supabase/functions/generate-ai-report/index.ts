// Edge Function: generate-ai-report
// Proxy ke Gemini API supaya API key TIDAK pernah ada di kode client (dulu
// hardcoded langsung di admin.js, siapa saja yang view-source bisa mencurinya
// dan memakai/menghabiskan kuota atas nama pemilik akun).
//
// Deploy: supabase functions deploy generate-ai-report --no-verify-jwt
//   (--no-verify-jwt WAJIB - gateway Supabase menolak token custom RS256
//    kita dengan error UNAUTHORIZED_ASYMMETRIC_JWT kalau verifikasi bawaan
//    dinyalakan, karena gateway cuma paham token native Supabase. Karena
//    gatewaynya jadi tidak mengecek apapun, function ini verifikasi sendiri
//    lewat requireAdmin() - kalau dihapus, endpoint ini bisa dipanggil siapa
//    saja tanpa login sama sekali.)
// Secret : supabase secrets set GEMINI_API_KEY=xxxxxxxxxxxx

import { requireAdmin } from "../_shared/verifyAdmin.ts";

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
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
    const { prompt } = await req.json();
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return new Response(JSON.stringify({ error: "prompt wajib diisi" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (prompt.length > 24000) {
      return new Response(JSON.stringify({ error: "prompt terlalu panjang (maksimal 24.000 karakter)" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY,
        },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(30000),
      }
    );

    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return new Response(JSON.stringify({ error: `Google API non-JSON response (HTTP ${response.status})` }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!response.ok) {
      const errObj = parsed?.error as { message?: string } | undefined;
      const detail = errObj?.message || `HTTP ${response.status}`;
      return new Response(JSON.stringify({ error: `Google API Error: ${detail}` }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const candidates = parsed?.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
    const text = candidates?.[0]?.content?.parts?.[0]?.text || "";

    return new Response(JSON.stringify({ text }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
