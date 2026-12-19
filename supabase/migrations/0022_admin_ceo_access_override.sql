-- ============================================================================
-- Migration 0022: Per-Account CEO Access Permission (khusus kbiadmin, dll.)
-- Memberikan hak akses modul CEO Access (Approval Insentif) secara spesifik
-- per akun admin tanpa membuka akses ke admin perusahaan lain (frzadmin/mbadmin).
-- ============================================================================

-- 1. Tambah kolom can_ceo_access pada admin_accounts
alter table public.admin_accounts
  add column if not exists can_ceo_access boolean not null default false;

-- 2. Aktifkan CEO Access khusus untuk user 'kbiadmin'
update public.admin_accounts
set can_ceo_access = true
where lower(trim(username)) = 'kbiadmin';

-- 3. Helper: cek apakah admin yang sedang login punya izin CEO Access
--    (berlaku untuk super_admin, atau admin dengan can_ceo_access = true,
--     atau jika toggle global admin_module_settings.ceo_access = true)
create or replace function public.admin_has_ceo_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_active_super_admin()
    or exists (
      select 1
      from public.admin_accounts a
      where a.id = nullif(auth.jwt()->>'admin_id', '')::bigint
        and a.is_active = true
        and (auth.jwt()->>'app_role') = 'admin'
        and (
          a.can_ceo_access = true
          or public.admin_module_enabled('ceo_access')
        )
    );
$$;

-- 4. Perbarui trigger CEO Access di tabel karyawan agar menghormati can_ceo_access per akun
create or replace function public.enforce_ceo_access_permission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed boolean := false;
begin
  -- Izinkan maintenance backend / service_role / super_admin aktif
  if auth.role() = 'service_role' or current_user = 'postgres' or public.is_active_super_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_changed := (coalesce(new.is_incentive_approved, false) = true)
              or (coalesce(new.incentive_approved_val, 0) <> 0);
  else
    v_changed := (new.is_incentive_approved is distinct from old.is_incentive_approved)
              or (new.incentive_approved_val is distinct from old.incentive_approved_val);
  end if;

  if v_changed then
    if not public.admin_has_ceo_access() then
      raise exception 'Modul CEO Access dinonaktifkan untuk akun ini';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_ceo_access on public.karyawan;
create trigger trg_enforce_ceo_access
before insert or update on public.karyawan
for each row execute function public.enforce_ceo_access_permission();

-- 5. RPC ringan agar frontend admin bisa membaca izin efektif akunnya sendiri secara real-time
create or replace function public.get_my_admin_permissions()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'ceo_access', public.admin_has_ceo_access(),
    'leave_management', (public.is_active_super_admin() or (public.is_active_admin() and public.admin_module_enabled('leave_management'))),
    'performance_kpi', (public.is_active_super_admin() or (public.is_active_admin() and public.admin_module_enabled('performance_kpi')))
  );
$$;

grant execute on function public.get_my_admin_permissions() to anon, authenticated;

notify pgrst, 'reload schema';
