-- ============================================================================
-- Migration 0020: Fix EXECUTE Grants untuk Custom RS256 JWT (PostgREST role anon)
-- Catatan: Token RS256 dari Edge Function login-employee & login-admin tidak
-- memakai klaim Postgres "role", sehingga PostgREST menjalankan request sebagai
-- role "anon" sambil tetap memverifikasi tanda tangan JWT (auth.jwt()).
-- Keamanan penuh ditegakkan di dalam masing-masing fungsi SECURITY DEFINER
-- melalui pengecekan auth.jwt()->>'app_role', karyawan_id, dan admin_id.
-- ============================================================================

grant execute on function public.employee_sign_pkwt(
  text, text, text, text, text, text, text, text, text, text
) to anon, authenticated;

grant execute on function public.admin_create_account(
  text, text, text, text, text
) to anon, authenticated;

grant execute on function public.admin_change_password(
  bigint, text
) to anon, authenticated;

-- Pastikan schema cache PostgREST langsung memuat ulang izin fungsi terbaru
notify pgrst, 'reload schema';
