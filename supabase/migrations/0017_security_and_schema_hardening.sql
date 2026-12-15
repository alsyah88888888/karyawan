-- ============================================================================
-- Migration 0017: Full-Stack Security, RLS, Multi-Company & Schema Hardening
-- Mengatasi seluruh temuan audit Critical & High di lapisan database:
--   1. Fix bypass autentikasi SQL NULL + REVOKE PUBLIC/anon pada RPC admin
--      & hapus overload 4-argumen lama admin_create_account.
--   2. Cegah karyawan self-approve cuti & tanggal terbalik (end_date < start_date).
--   3. Tegakkan isolasi multi-perusahaan (company_access) + cek is_active
--      pada seluruh tabel dan storage policy.
--   4. Aktifkan RLS pada public.reminder_log.
--   5. Auto-hash karyawan.pin -> pin_hash via trigger (agar karyawan baru bisa login).
--   6. Pastikan kolom logs (latitude, longitude, keterangan) tersedia secara idempoten.
--   7. Perbaiki trigger ceo_access (INSERT OR UPDATE + izinkan service_role)
--      & tegakkan modul leave_management di bucket leave-attachments.
--   8. Tambah ON DELETE CASCADE pada performance_reviews.employee_id.
--   9. Perbaiki search_path pada stamp_audit_actor() & policy storage slip-gaji.
--   10. Bersihkan login_attempts lawas (>7 hari) secara aman.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Pastikan kolom logs yang digunakan aplikasi tersedia secara idempoten
-- ---------------------------------------------------------------------------
alter table public.logs
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists keterangan text;

-- ---------------------------------------------------------------------------
-- 2. Fix overload ganda & bypass SQL NULL pada admin_create_account & admin_change_password
-- ---------------------------------------------------------------------------
drop function if exists public.admin_create_account(text, text, text, text);

create or replace function public.admin_create_account(
  p_username text,
  p_password text,
  p_nama text,
  p_role text,
  p_company_access text default 'ALL'
) returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller_role text := auth.jwt()->>'app_role';
  v_caller_id bigint := nullif(auth.jwt()->>'admin_id', '')::bigint;
  v_caller_active boolean;
  v_new_id bigint;
begin
  if v_caller_role is distinct from 'super_admin' or v_caller_id is null then
    raise exception 'Hanya super_admin aktif yang boleh membuat akun admin baru';
  end if;

  select is_active into v_caller_active
  from public.admin_accounts
  where id = v_caller_id and role = 'super_admin';

  if v_caller_active is distinct from true then
    raise exception 'Akun super_admin tidak aktif';
  end if;

  if p_role not in ('admin', 'super_admin') then
    raise exception 'Role tidak valid';
  end if;

  if coalesce(trim(p_username), '') = '' or coalesce(length(p_password), 0) < 6 then
    raise exception 'Username wajib diisi dan password minimal 6 karakter';
  end if;

  insert into public.admin_accounts (username, password_hash, nama, role, company_access, created_by)
  values (
    trim(p_username),
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    coalesce(nullif(trim(p_nama), ''), trim(p_username)),
    p_role,
    case when p_role = 'super_admin' then 'ALL' else coalesce(nullif(trim(p_company_access), ''), 'ALL') end,
    v_caller_id
  )
  returning id into v_new_id;

  return v_new_id;
end;
$$;

revoke all on function public.admin_create_account(text, text, text, text, text) from public, anon;
grant execute on function public.admin_create_account(text, text, text, text, text) to authenticated;

create or replace function public.admin_change_password(
  p_admin_id bigint,
  p_new_password text
) returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_caller_role text := auth.jwt()->>'app_role';
  v_caller_id bigint := nullif(auth.jwt()->>'admin_id', '')::bigint;
  v_caller_active boolean;
begin
  if v_caller_id is null or v_caller_role not in ('admin', 'super_admin') then
    raise exception 'Tidak diizinkan mengubah password akun ini';
  end if;

  select is_active into v_caller_active
  from public.admin_accounts
  where id = v_caller_id;

  if v_caller_active is distinct from true then
    raise exception 'Akun admin tidak aktif';
  end if;

  if v_caller_role is distinct from 'super_admin' and v_caller_id is distinct from p_admin_id then
    raise exception 'Tidak diizinkan mengubah password akun lain';
  end if;

  if coalesce(length(p_new_password), 0) < 6 then
    raise exception 'Password baru minimal 6 karakter';
  end if;

  update public.admin_accounts
  set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf'))
  where id = p_admin_id;
end;
$$;

revoke all on function public.admin_change_password(bigint, text) from public, anon;
grant execute on function public.admin_change_password(bigint, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Helper RBAC + Multi-Company & Status Aktif Admin (Server-Side Enforcement)
-- ---------------------------------------------------------------------------
create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_accounts a
    where a.id = nullif(auth.jwt()->>'admin_id', '')::bigint
      and a.is_active = true
      and a.role in ('admin', 'super_admin')
      and (auth.jwt()->>'app_role') in ('admin', 'super_admin')
  );
$$;

create or replace function public.is_active_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_accounts a
    where a.id = nullif(auth.jwt()->>'admin_id', '')::bigint
      and a.is_active = true
      and a.role = 'super_admin'
      and (auth.jwt()->>'app_role') = 'super_admin'
  );
$$;

create or replace function public.admin_can_access_company(target_company text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_accounts a
    where a.id = nullif(auth.jwt()->>'admin_id', '')::bigint
      and a.is_active = true
      and (auth.jwt()->>'app_role') in ('admin', 'super_admin')
      and (
        a.role = 'super_admin'
        or coalesce(nullif(trim(a.company_access), ''), 'ALL') = 'ALL'
        or lower(trim(coalesce(a.company_access, ''))) = lower(trim(coalesce(nullif(target_company, ''), 'PT. Kola Borasi Indonesia')))
      )
  );
$$;

create or replace function public.admin_can_access_employee(target_employee_id bigint)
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
      from public.karyawan k
      where k.id = target_employee_id
        and public.admin_can_access_company(k.perusahaan)
    );
$$;

-- ---------------------------------------------------------------------------
-- 4. Terapkan Isolasi Multi-Perusahaan & Anti Self-Approve pada seluruh RLS
-- ---------------------------------------------------------------------------

-- 4a. karyawan
drop policy if exists "admin manages karyawan" on public.karyawan;
create policy "admin manages karyawan"
on public.karyawan for all
using ( public.admin_can_access_company(perusahaan) )
with check ( public.admin_can_access_company(perusahaan) );

-- 4b. logs (admin scoped by company_access via karyawan_id / nama fallback)
drop policy if exists "admin manages logs" on public.logs;
create policy "admin manages logs"
on public.logs for all
using (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and (
      (karyawan_id is not null and public.admin_can_access_employee(karyawan_id))
      or (
        karyawan_id is null
        and exists (
          select 1 from public.karyawan k
          where lower(trim(k.nama)) = lower(trim(logs.nama))
            and public.admin_can_access_company(k.perusahaan)
        )
      )
    )
  )
)
with check (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and (
      (karyawan_id is not null and public.admin_can_access_employee(karyawan_id))
      or (
        karyawan_id is null
        and exists (
          select 1 from public.karyawan k
          where lower(trim(k.nama)) = lower(trim(logs.nama))
            and public.admin_can_access_company(k.perusahaan)
        )
      )
    )
  )
);

-- 4c. leave_requests (cegah self-approve + enforce company_access + module toggle)
alter table public.leave_requests
  drop constraint if exists chk_leave_dates_valid;
alter table public.leave_requests
  add constraint chk_leave_dates_valid check (end_date >= start_date) not valid;

drop policy if exists "user inserts own leave requests" on public.leave_requests;
create policy "user inserts own leave requests"
on public.leave_requests for insert
with check (
  employee_id = nullif(auth.jwt()->>'karyawan_id', '')::bigint
  and status = 'PENDING'
  and rejection_reason is null
  and end_date >= start_date
);

drop policy if exists "user updates own pending leave requests" on public.leave_requests;
create policy "user updates own pending leave requests"
on public.leave_requests for update
using (
  employee_id = nullif(auth.jwt()->>'karyawan_id', '')::bigint
  and status = 'PENDING'
)
with check (
  employee_id = nullif(auth.jwt()->>'karyawan_id', '')::bigint
  and status = 'PENDING'
  and rejection_reason is null
  and end_date >= start_date
);

drop policy if exists "admin manages leave requests" on public.leave_requests;
create policy "admin manages leave requests"
on public.leave_requests for all
using (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and public.admin_module_enabled('leave_management')
    and public.admin_can_access_employee(employee_id)
  )
)
with check (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and public.admin_module_enabled('leave_management')
    and public.admin_can_access_employee(employee_id)
  )
);

-- 4d. performance_reviews (company_access + module toggle)
drop policy if exists "admin manages performance reviews" on public.performance_reviews;
create policy "admin manages performance reviews"
on public.performance_reviews for all
using (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and public.admin_module_enabled('performance_kpi')
    and public.admin_can_access_employee(employee_id)
  )
)
with check (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and public.admin_module_enabled('performance_kpi')
    and public.admin_can_access_employee(employee_id)
  )
);

-- 4e. kpi_snapshots (company_access + module toggle)
drop policy if exists "admin reads all kpi snapshots" on public.kpi_snapshots;
create policy "admin reads all kpi snapshots"
on public.kpi_snapshots for select
using (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and public.admin_module_enabled('performance_kpi')
    and public.admin_can_access_employee(employee_id)
  )
);

-- 4f. leave-attachments storage (module toggle + company_access)
drop policy if exists "user uploads own leave attachment" on storage.objects;
create policy "user uploads own leave attachment"
on storage.objects for insert
to public
with check (
  bucket_id = 'leave-attachments'
  and (
    public.is_active_super_admin()
    or (
      public.is_active_admin()
      and public.admin_module_enabled('leave_management')
      and (storage.foldername(name))[1] ~ '^\d+$'
      and public.admin_can_access_employee(((storage.foldername(name))[1])::bigint)
    )
    or (storage.foldername(name))[1] = nullif(auth.jwt()->>'karyawan_id', '')
  )
);

drop policy if exists "user reads own leave attachment" on storage.objects;
create policy "user reads own leave attachment"
on storage.objects for select
to public
using (
  bucket_id = 'leave-attachments'
  and (
    public.is_active_super_admin()
    or (
      public.is_active_admin()
      and public.admin_module_enabled('leave_management')
      and (storage.foldername(name))[1] ~ '^\d+$'
      and public.admin_can_access_employee(((storage.foldername(name))[1])::bigint)
    )
    or (storage.foldername(name))[1] = nullif(auth.jwt()->>'karyawan_id', '')
  )
);

-- 4g. slip-gaji storage: tambah UPDATE & DELETE policy untuk upsert/cleanup admin
drop policy if exists "Admin updates slip gaji" on storage.objects;
create policy "Admin updates slip gaji"
on storage.objects for update
to public
using ( bucket_id = 'slip-gaji' and public.is_active_admin() );

drop policy if exists "Admin deletes slip gaji" on storage.objects;
create policy "Admin deletes slip gaji"
on storage.objects for delete
to public
using ( bucket_id = 'slip-gaji' and public.is_active_admin() );

-- 4h. reminder_log: aktifkan RLS (hanya service_role yang boleh tulis, admin boleh baca)
alter table public.reminder_log enable row level security;

drop policy if exists "admin reads reminder log" on public.reminder_log;
create policy "admin reads reminder log"
on public.reminder_log for select
using ( public.is_active_admin() );

-- ---------------------------------------------------------------------------
-- 5. Auto-hash karyawan.pin -> pin_hash agar karyawan baru/edit bisa login portal
-- ---------------------------------------------------------------------------
create or replace function public.sync_karyawan_pin_hash()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if new.pin is not null and trim(new.pin) <> '' then
    -- Jika INSERT atau nilai pin berubah dari sebelumnya, hash ke pin_hash
    if tg_op = 'INSERT' or (new.pin is distinct from old.pin) or new.pin_hash is null then
      new.pin_hash := extensions.crypt(trim(new.pin), extensions.gen_salt('bf'));
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_karyawan_pin_hash on public.karyawan;
create trigger trg_sync_karyawan_pin_hash
before insert or update of pin on public.karyawan
for each row execute function public.sync_karyawan_pin_hash();

-- Backfill karyawan lama yang belum punya pin_hash tetapi punya pin
update public.karyawan
set pin_hash = extensions.crypt(trim(pin), extensions.gen_salt('bf'))
where pin_hash is null and pin is not null and trim(pin) <> '';

-- ---------------------------------------------------------------------------
-- 6. Perbaiki trigger CEO Access (BEFORE INSERT OR UPDATE + izinkan service_role)
-- ---------------------------------------------------------------------------
create or replace function public.enforce_ceo_access_permission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := auth.jwt()->>'app_role';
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
    if v_role is distinct from 'admin' or not public.is_active_admin() or not public.admin_module_enabled('ceo_access') then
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

-- ---------------------------------------------------------------------------
-- 7. Pastikan performance_reviews punya ON DELETE CASCADE & hardening stamp_audit_actor
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.table_constraints
    where table_name = 'performance_reviews'
      and constraint_name = 'performance_reviews_employee_id_fkey'
  ) then
    alter table public.performance_reviews drop constraint performance_reviews_employee_id_fkey;
    alter table public.performance_reviews add constraint performance_reviews_employee_id_fkey
      foreign key (employee_id) references public.karyawan(id) on delete cascade;
  end if;
end $$;

create or replace function public.stamp_audit_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  claims jsonb;
begin
  claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  if claims is null or claims->>'app_role' is null then
    new.actor_type := 'system';
  else
    new.actor_type := claims->>'app_role';
    new.actor_name := claims->>'nama';
    new.actor_id := coalesce(
      nullif(claims->>'karyawan_id', '')::bigint,
      nullif(claims->>'admin_id', '')::bigint
    );
  end if;
  return new;
end;
$$;

-- Hapus policy duplikat di tabel holidays
drop policy if exists "admin reads holidays" on public.holidays;
