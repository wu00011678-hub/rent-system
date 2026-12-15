-- 入住按日計租＋押金、退租押金結算（規格 4.9）。可重複執行。

-- 帳單種類：regular＝一般月帳單、move_in＝入住首期（按日租金＋押金）、final＝退租結算後結清的當月帳單
alter table bills add column if not exists kind text not null default 'regular';
alter table bills drop constraint if exists bills_kind_check;
alter table bills add constraint bills_kind_check check (kind in ('regular','move_in','final'));
alter table bills add column if not exists deposit int not null default 0;     -- 入住首期的押金
alter table bills add column if not exists prorate_note text;                   -- 例：12/10–12/31 共 22 天

-- 同一個月可能舊租客退租（final）、新租客入住（move_in）各一張
alter table bills drop constraint if exists bills_unit_id_period_key;
alter table bills drop constraint if exists bills_unit_period_kind_key;
alter table bills add constraint bills_unit_period_kind_key unique (unit_id, period, kind);
-- 一般帳單與入住首期同月只能有一張
create unique index if not exists bills_one_open_per_month on bills (unit_id, period) where kind <> 'final';

create table if not exists move_outs (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id),
  lease_id uuid references leases(id),
  move_out_date date not null,
  deposit int not null,
  refund int not null,                       -- 負數＝租客要補繳
  final_reading numeric,
  detail jsonb not null,                     -- 結算明細快照（每一行金額與說明）
  tenant_names text,
  created_by uuid references admins(id),
  created_at timestamptz not null default now()
);
create index if not exists move_outs_unit on move_outs (unit_id, move_out_date desc);
alter table move_outs enable row level security;
drop policy if exists admin_all on move_outs;
create policy admin_all on move_outs for all using (is_admin()) with check (is_admin());
