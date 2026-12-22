-- 檢視者：只在自己的 LINE 收每晚 20:00 管理摘要，沒有後台帳號與任何後台權限。可重複執行。
create table if not exists digest_viewers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  line_user_id text unique,
  bind_code text unique,
  bind_expires timestamptz,
  bound_at timestamptz,
  created_at timestamptz not null default now()
);
alter table digest_viewers enable row level security;
-- 不開放任何 policy：只由伺服器端（service role）讀寫，後台頁面先檢查擁有者身分。
