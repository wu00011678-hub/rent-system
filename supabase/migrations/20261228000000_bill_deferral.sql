-- 延後繳：管理者與租客約定的繳納日。只有後台與管理摘要會用到，不顯示給租客。可重複執行。
alter table bills add column if not exists deferred_until date;
comment on column bills.deferred_until is '約定延後繳納日（內部標註，不可出現在租客端）';
create index if not exists bills_deferred_until on bills (deferred_until) where deferred_until is not null;

-- 匯款日期：租客上傳證明時填寫，管理者對存摺後可更正。空白時以上傳日為準。
alter table payments add column if not exists paid_on date;
