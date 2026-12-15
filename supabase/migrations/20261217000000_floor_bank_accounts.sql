-- 分樓層收款帳戶：同一棟可指定某些樓層匯入另一個帳戶（例：北成路 1–2 樓、3–4 樓分兩本）。
-- 沒指定的樓層照舊使用棟別帳戶（buildings.bank_*）。每棟最多一組；店面算 1 樓。可重複執行。
create table if not exists floor_bank_accounts (
  building_id uuid primary key references buildings(id) on delete cascade,
  floors int[] not null check (cardinality(floors) > 0),
  bank_name text, bank_code text,
  bank_account text not null check (bank_account ~ '^[0-9-]+$'),
  bank_account_holder text,
  updated_at timestamptz not null default now()
);
alter table floor_bank_accounts enable row level security;
drop policy if exists admin_read on floor_bank_accounts;
drop policy if exists owner_write on floor_bank_accounts;
create policy admin_read on floor_bank_accounts for select using (is_admin());
create policy owner_write on floor_bank_accounts for all using (is_owner()) with check (is_owner());
