-- 租客合約歷史：記錄每份合約是哪幾位租客簽的（同一份合約可有共同承租人）。可重複執行。
create table if not exists lease_tenants (
  lease_id uuid not null references leases(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  primary key (lease_id, tenant_id)
);
create index if not exists lease_tenants_tenant on lease_tenants (tenant_id);
alter table lease_tenants enable row level security;
drop policy if exists admin_all on lease_tenants;
create policy admin_all on lease_tenants for all using (is_admin()) with check (is_admin());

-- 既有資料：生效中／已簽未開始的合約 → 目前在租的租客；
-- 已結束的合約 → 只有在這間房的租客都是同一批人（全部在租或全部已退租）時才自動對上，其餘請在租客合約歷史頁補登。
insert into lease_tenants (lease_id, tenant_id)
select l.id, t.id
from leases l join tenants t on t.unit_id = l.unit_id
where (l.status in ('active', 'upcoming') and t.is_active)
   or (l.status in ('ended', 'terminated')
       and not exists (select 1 from tenants x where x.unit_id = l.unit_id and x.is_active <> t.is_active))
on conflict do nothing;
