-- ============================================================================
-- Migration 0021: Batasi Edit Penuh & Hapus Pengajuan Cuti Khusus Super Admin
-- - super_admin: boleh SELECT, INSERT, UPDATE, DELETE seluruh leave_requests
-- - admin biasa: hanya boleh SELECT & UPDATE (Setujui/Tolak) sesuai company_access,
--   TIDAK boleh menghapus (DELETE) data pengajuan cuti.
-- ============================================================================

drop policy if exists "admin manages leave requests" on public.leave_requests;
drop policy if exists "super_admin manages all leave requests" on public.leave_requests;
drop policy if exists "admin reads and processes leave requests" on public.leave_requests;
drop policy if exists "admin updates leave requests" on public.leave_requests;

-- 1. Super Admin memiliki kontrol penuh (SELECT, INSERT, UPDATE, DELETE)
create policy "super_admin manages all leave requests"
on public.leave_requests for all
using ( public.is_active_super_admin() )
with check ( public.is_active_super_admin() );

-- 2. Admin biasa hanya boleh membaca (SELECT) sesuai company_access & modul cuti aktif
create policy "admin reads leave requests"
on public.leave_requests for select
using (
  public.is_active_admin()
  and public.admin_module_enabled('leave_management')
  and public.admin_can_access_employee(employee_id)
);

-- 3. Admin biasa hanya boleh memproses (UPDATE) pengajuan yang masih PENDING sesuai company_access
create policy "admin updates pending leave requests"
on public.leave_requests for update
using (
  public.is_active_admin()
  and public.admin_module_enabled('leave_management')
  and public.admin_can_access_employee(employee_id)
  and status = 'PENDING'
)
with check (
  public.is_active_admin()
  and public.admin_module_enabled('leave_management')
  and public.admin_can_access_employee(employee_id)
  and status in ('APPROVED', 'REJECTED')
);
