-- ============================================================================
-- Migration 0019: PKWT (Perjanjian Kerja Waktu Tertentu) PT. Kola Borasi Indonesia
-- Fitur:
--   1. Tabel public.pkwt_contracts (1 kontrak aktif per karyawan KBI)
--   2. RLS ketat: Admin KBI & Super Admin mengelola; Karyawan hanya baca miliknya
--   3. RPC employee_sign_pkwt() SECURITY DEFINER agar karyawan hanya bisa
--      mengisi biodata pribadi & menandatangani (tidak bisa ubah upah/masa kontrak)
-- ============================================================================

create table if not exists public.pkwt_contracts (
  id bigint generated always as identity primary key,
  employee_id bigint not null unique references public.karyawan(id) on delete cascade,
  nomor_pkwt text not null default '',
  tanggal_surat date not null default current_date,
  pihak_pertama_nama text not null default '',
  pihak_pertama_jabatan text not null default 'Direktur / HRD',
  ktp_nik text not null default '',
  ttl text not null default '',
  umur text not null default '',
  jenis_kelamin text not null default '',
  pendidikan text not null default '',
  alamat_ktp text not null default '',
  alamat_domisili text not null default '',
  atasan_langsung text not null default '',
  tempat_kerja text not null default 'Kantor & Gudang Pusat',
  dasar_pkwt text not null default 'waktu_singkat'
    check (dasar_pkwt in ('waktu_singkat', 'musiman', 'produk_baru', 'tidak_tetap')),
  dasar_pkwt_lain text not null default '',
  durasi_bulan integer not null default 12 check (durasi_bulan >= 1 and durasi_bulan <= 60),
  tanggal_mulai date,
  tanggal_selesai date,
  tunjangan_tetap numeric(14,2) not null default 0,
  tunjangan_tetap_ket text not null default '',
  tunjangan_tidak_tetap numeric(14,2) not null default 0,
  tunjangan_tidak_tetap_ket text not null default 'Uang Makan / Transport',
  tunjangan_tidak_tetap_satuan text not null default 'hari hadir',
  tanggal_bayar integer not null default 28 check (tanggal_bayar >= 1 and tanggal_bayar <= 31),
  role_erp text not null default 'Tidak ada',
  lampiran_formulir text not null default '',
  lampiran_kpi text not null default '',
  lampiran_syarat_khusus text not null default '',
  status text not null default 'SENT' check (status in ('DRAFT', 'SENT', 'SIGNED')),
  signed_at timestamptz,
  signature_data text,
  signed_name text,
  signed_user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pkwt_contracts_employee_id on public.pkwt_contracts (employee_id);
create index if not exists idx_pkwt_contracts_status on public.pkwt_contracts (status);

alter table public.pkwt_contracts enable row level security;

-- Admin KBI / Super Admin dapat mengelola PKWT karyawan sesuai company_access
drop policy if exists "admin manages pkwt_contracts" on public.pkwt_contracts;
create policy "admin manages pkwt_contracts"
on public.pkwt_contracts for all
using (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and public.admin_can_access_employee(employee_id)
  )
)
with check (
  public.is_active_super_admin()
  or (
    public.is_active_admin()
    and public.admin_can_access_employee(employee_id)
  )
);

-- Karyawan hanya dapat membaca PKWT miliknya sendiri
drop policy if exists "employee reads own pkwt" on public.pkwt_contracts;
create policy "employee reads own pkwt"
on public.pkwt_contracts for select
using (
  (auth.jwt()->>'app_role') = 'user'
  and employee_id = nullif(auth.jwt()->>'karyawan_id', '')::bigint
);

-- RPC aman bagi karyawan PT. Kola Borasi Indonesia untuk melengkapi biodata pribadi
-- dan menandatangani PKWT secara digital tanpa bisa mengubah klausul gaji/durasi dari HR.
create or replace function public.employee_sign_pkwt(
  p_signature_data text,
  p_signed_name text,
  p_ktp_nik text default null,
  p_ttl text default null,
  p_umur text default null,
  p_jenis_kelamin text default null,
  p_pendidikan text default null,
  p_alamat_ktp text default null,
  p_alamat_domisili text default null,
  p_user_agent text default null
) returns public.pkwt_contracts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp_id bigint := nullif(auth.jwt()->>'karyawan_id', '')::bigint;
  v_role text := auth.jwt()->>'app_role';
  v_perusahaan text;
  v_existing public.pkwt_contracts;
  v_result public.pkwt_contracts;
begin
  if v_role is distinct from 'user' or v_emp_id is null then
    raise exception 'Hanya karyawan yang sedang login yang dapat menandatangani PKWT';
  end if;

  select perusahaan into v_perusahaan
  from public.karyawan
  where id = v_emp_id;

  if v_perusahaan is null then
    raise exception 'Data karyawan tidak ditemukan';
  end if;

  if lower(trim(coalesce(v_perusahaan, ''))) not like '%kola borasi%'
     and lower(trim(coalesce(v_perusahaan, ''))) <> 'kbi' then
    raise exception 'Dokumen PKWT ini khusus untuk karyawan PT. Kola Borasi Indonesia';
  end if;

  if coalesce(trim(p_signature_data), '') = '' or length(p_signature_data) < 100 then
    raise exception 'Tanda tangan digital wajib digoreskan terlebih dahulu';
  end if;

  if coalesce(trim(p_signed_name), '') = '' then
    raise exception 'Nama jelas wajib diisi';
  end if;

  select * into v_existing
  from public.pkwt_contracts
  where employee_id = v_emp_id;

  if v_existing.id is not null and v_existing.status = 'SIGNED' then
    raise exception 'PKWT Anda sudah ditandatangani sebelumnya';
  end if;

  if v_existing.id is null then
    insert into public.pkwt_contracts (
      employee_id,
      ktp_nik,
      ttl,
      umur,
      jenis_kelamin,
      pendidikan,
      alamat_ktp,
      alamat_domisili,
      status,
      signed_at,
      signature_data,
      signed_name,
      signed_user_agent,
      updated_at
    )
    values (
      v_emp_id,
      coalesce(trim(p_ktp_nik), ''),
      coalesce(trim(p_ttl), ''),
      coalesce(trim(p_umur), ''),
      coalesce(trim(p_jenis_kelamin), ''),
      coalesce(trim(p_pendidikan), ''),
      coalesce(trim(p_alamat_ktp), ''),
      coalesce(trim(p_alamat_domisili), ''),
      'SIGNED',
      now(),
      p_signature_data,
      trim(p_signed_name),
      left(coalesce(p_user_agent, ''), 300),
      now()
    )
    returning * into v_result;
  else
    update public.pkwt_contracts
    set
      ktp_nik = coalesce(nullif(trim(p_ktp_nik), ''), ktp_nik),
      ttl = coalesce(nullif(trim(p_ttl), ''), ttl),
      umur = coalesce(nullif(trim(p_umur), ''), umur),
      jenis_kelamin = coalesce(nullif(trim(p_jenis_kelamin), ''), jenis_kelamin),
      pendidikan = coalesce(nullif(trim(p_pendidikan), ''), pendidikan),
      alamat_ktp = coalesce(nullif(trim(p_alamat_ktp), ''), alamat_ktp),
      alamat_domisili = coalesce(nullif(trim(p_alamat_domisili), ''), alamat_domisili),
      status = 'SIGNED',
      signed_at = now(),
      signature_data = p_signature_data,
      signed_name = trim(p_signed_name),
      signed_user_agent = left(coalesce(p_user_agent, ''), 300),
      updated_at = now()
    where id = v_existing.id
    returning * into v_result;
  end if;

  return v_result;
end;
$$;

revoke all on function public.employee_sign_pkwt(text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.employee_sign_pkwt(text, text, text, text, text, text, text, text, text, text) to authenticated;
