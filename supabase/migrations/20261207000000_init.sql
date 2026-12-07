-- 租客租金與合約管理系統 v1.0 資料庫（Supabase / Postgres）
-- 金額一律為整數（新台幣元）；日期為西元；時區 Asia/Taipei。

create table buildings (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  address_keyword text not null unique,          -- 綁定用，例如「仁和路」
  bank_name text, bank_code text, bank_account text, bank_account_holder text
);

create table units (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references buildings(id),
  room_no text not null,                         -- 3A、3F、店面
  type text not null default 'room' check (type in ('room','shop')),
  base_rent int not null default 0,
  status text not null default 'occupied' check (status in ('occupied','vacant')),
  unique (building_id, room_no)
);

create table tenants (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id),
  name text not null,
  phone_last4 text check (phone_last4 ~ '^[0-9]{4}$'),  -- 管理員手動輸入；退租時清除（設為 null）
  line_user_id text unique,
  line_status text not null default 'active' check (line_status in ('active','blocked')),
  is_primary_contact boolean not null default false,
  is_manager_resident boolean not null default false,
  has_subsidy boolean not null default false,
  bound_at timestamptz,
  is_active boolean not null default true
);

create table leases (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id),
  start_date date, end_date date, rent int not null default 0, deposit int,
  renewal_status text not null default 'pending' check (renewal_status in ('pending','renewing','not_renewing')),
  status text not null default 'active' check (status in ('active','ended','terminated')),
  note text
);

create table meter_readings (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id),
  period text not null,                          -- YYYY-MM
  meter_type text not null default 'electric' check (meter_type in ('electric','water')),
  reading numeric not null, photo_path text,
  submitted_by uuid references tenants(id), submitted_at timestamptz not null default now(),
  flag text not null default 'normal' check (flag in ('normal','abnormal')),
  confirmed boolean not null default false
);
create index on meter_readings (unit_id, period, meter_type, submitted_at desc);

create table bills (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id),
  period text not null,
  rent int not null, prev_reading numeric, curr_reading numeric, kwh numeric, rate numeric,
  electricity int not null default 0, water_fee int not null default 0,
  carry_over int not null default 0,             -- 正=補收、負=折抵
  adjustment int not null default 0, adjustment_note text,
  total int not null default 0, paid_amount int not null default 0,
  status text not null default 'draft' check (status in ('draft','issued','submitted','partial','paid')),
  due_date date, reminders_paused boolean not null default false,
  note text,                                     -- 月度總表「備註」欄
  unique (unit_id, period)
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references bills(id),
  amount int not null, proof_path text, proof_text text,
  submitted_at timestamptz not null default now(),
  confirmed_by uuid, confirmed_at timestamptz
);

create table repairs (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id),
  category text not null, description text, photo_paths text[], urgent boolean not null default false,
  status text not null default 'new' check (status in ('new','in_progress','done')),
  admin_note text, created_at timestamptz not null default now(), closed_at timestamptz
);

create table notifications_log (
  id uuid primary key default gen_random_uuid(),
  kind text not null, target text not null, bill_id uuid, lease_id uuid,
  scheduled_for date not null, priority text not null,
  sent_at timestamptz, status text not null default 'pending' check (status in ('pending','sent','failed','deferred')),
  error text,
  attempts int not null default 0,              -- 推播失敗最多重試 3 次（規格 4.4）
  -- 冪等：排程重跑不重複發送。bill_id／lease_id 可能為空，Postgres 預設把 NULL 視為不同值，
  -- 必須用 NULLS NOT DISTINCT（Postgres 15+，Supabase 已支援），否則合約提醒會重複發送。
  unique nulls not distinct (kind, target, bill_id, lease_id, scheduled_for)
);

-- 綁定失敗紀錄：同一 LINE 帳號 15 分鐘內失敗 5 次即鎖定（規格 4.1）
create table binding_attempts (
  id bigserial primary key,
  line_user_id text not null,
  success boolean not null,
  at timestamptz not null default now()
);
create index on binding_attempts (line_user_id, at desc);

create table admins (
  id uuid primary key references auth.users(id),
  email text not null unique,
  role text not null check (role in ('owner','admin')),
  created_at timestamptz not null default now()
);

create table settings (key text primary key, value jsonb not null);
insert into settings (key, value) values
  ('electric_rate', '5'), ('water_rate', 'null'),
  ('reminder_days', '[10,15,22]'), ('reminder_time', '"10:00"'),
  ('upload_window', '{"from":1,"to":9}'), ('due_day', '10'),
  ('lease_alert_days', '[45,30]'), ('water_reading_months', '[6,12]'),
  ('line_push_monthly_cap', '200'), ('low_priority_cap', '100');

create table audit_log (
  id bigserial primary key, actor uuid, action text not null, target text,
  before jsonb, after jsonb, at timestamptz not null default now()
);

-- ── RLS：預設全部拒絕，再逐表開放 ──
-- Postgres 的 ALTER TABLE 一次只能指定一張表
alter table buildings enable row level security;
alter table units enable row level security;
alter table tenants enable row level security;
alter table leases enable row level security;
alter table meter_readings enable row level security;
alter table bills enable row level security;
alter table payments enable row level security;
alter table repairs enable row level security;
alter table notifications_log enable row level security;
alter table admins enable row level security;
alter table settings enable row level security;
alter table audit_log enable row level security;
alter table binding_attempts enable row level security;

create function is_admin() returns boolean language sql stable security definer as
  $$ select exists (select 1 from admins where id = auth.uid()) $$;
create function is_owner() returns boolean language sql stable security definer as
  $$ select exists (select 1 from admins where id = auth.uid() and role = 'owner') $$;

-- 管理員：可讀寫營運資料；設定與帳號、收款帳戶只有 owner 可改
create policy admin_all on units for all using (is_admin()) with check (is_admin());
create policy admin_all on tenants for all using (is_admin()) with check (is_admin());
create policy admin_all on leases for all using (is_admin()) with check (is_admin());
create policy admin_all on meter_readings for all using (is_admin()) with check (is_admin());
create policy admin_all on bills for all using (is_admin()) with check (is_admin());
create policy admin_all on payments for all using (is_admin()) with check (is_admin());
create policy admin_all on repairs for all using (is_admin()) with check (is_admin());
create policy admin_read on notifications_log for select using (is_admin());
create policy admin_read on audit_log for select using (is_admin());
create policy admin_read on binding_attempts for select using (is_admin());
create policy admin_read on buildings for select using (is_admin());
create policy owner_write on buildings for all using (is_owner()) with check (is_owner());
create policy owner_all on admins for all using (is_owner()) with check (is_owner());
create policy self_read on admins for select using (id = auth.uid());   -- 管理員可讀自己的角色
create policy admin_read on settings for select using (is_admin());
create policy owner_write on settings for all using (is_owner()) with check (is_owner());

-- 租客不直接連資料庫：LIFF 與 webhook 一律經伺服器端 API（驗證 LINE ID Token 後，
-- 以 service role 只查詢該租客自己的房間與所屬棟別的收款帳戶）。
