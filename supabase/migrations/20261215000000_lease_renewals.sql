-- 線上續約簽名：管理員在後台建立續約書並簽名 → LINE 傳給租客 → 審閱期滿後租客在 LIFF 簽名
-- → 全員簽完自動產生 PDF、建立新合約、LINE 傳下載連結給雙方。
-- 可重複執行（if not exists / on conflict）。

-- 新合約若在未來才開始，先標為 upcoming，開始日由每日排程自動轉為 active
alter table leases drop constraint if exists leases_status_check;
alter table leases add constraint leases_status_check check (status in ('active','upcoming','ended','terminated'));

create table if not exists lease_renewals (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id),
  old_lease_id uuid references leases(id),
  new_lease_id uuid references leases(id),
  start_date date not null, end_date date not null,
  rent int not null, deposit int,
  extra_terms text,
  landlord_name text not null,
  body text not null,                       -- 續約書全文快照（送出後不再變動）
  body_sha256 text not null,                -- 全文指紋：租客簽名時比對，確保簽的是同一份內容
  landlord_sig_path text not null,
  landlord_signed_at timestamptz not null,
  review_until date not null,               -- 審閱期（至少 3 日）屆滿日，當天起可簽
  status text not null default 'sent' check (status in ('sent','signed','cancelled')),
  sent_at timestamptz not null default now(),
  completed_at timestamptz,
  pdf_path text, pdf_sha256 text,
  access_token text not null unique,        -- PDF 下載連結用（隨機 32 字元）
  created_by uuid references admins(id)
);
create unique index if not exists lease_renewals_one_open on lease_renewals (unit_id) where status = 'sent';

create table if not exists lease_renewal_signers (
  id uuid primary key default gen_random_uuid(),
  renewal_id uuid not null references lease_renewals(id) on delete cascade,
  tenant_id uuid not null references tenants(id),
  name text not null,
  signed_at timestamptz, sig_path text,
  line_user_id text, ip text, user_agent text,
  failed_attempts int not null default 0,   -- 手機後四碼輸入錯誤次數，5 次鎖定
  unique (renewal_id, tenant_id)
);

alter table lease_renewals enable row level security;
alter table lease_renewal_signers enable row level security;
drop policy if exists admin_read on lease_renewals;
drop policy if exists admin_read on lease_renewal_signers;
create policy admin_read on lease_renewals for select using (is_admin());
create policy admin_read on lease_renewal_signers for select using (is_admin());
-- 寫入一律由伺服器端（service role）處理

-- 簽名圖與合約 PDF：私有 bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contracts', 'contracts', false, 10485760, array['image/png', 'application/pdf'])
on conflict (id) do nothing;
