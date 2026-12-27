-- 管理員自己的提醒事項（例如刷簿子）：到期日早上推播到管理員 LINE，附「已完成／延後一天」按鈕。可重複執行。
create table if not exists admin_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  repeat_rule text not null default 'none' check (repeat_rule in ('none','weekly','monthly')),
  month_day int not null check (month_day between 1 and 31),  -- 每月重複的日子；該月沒有這天就用月底
  due_on date not null,                                        -- 這一次的日期
  remind_on date not null,                                     -- 下次提醒日（延後時往後移，due_on 不變）
  done_at timestamptz,                                         -- 只有不重複的事項完成後才填
  created_at timestamptz not null default now()
);
alter table admin_tasks enable row level security;
-- 不開放任何 policy：只由伺服器端（service role）讀寫，後台頁面與 LINE 按鈕都先檢查管理員身分。
