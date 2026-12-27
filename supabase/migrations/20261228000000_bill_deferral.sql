-- 延後繳：管理者與租客約定的繳納日。只有後台與管理摘要會用到，不顯示給租客。可重複執行。
alter table bills add column if not exists deferred_until date;
comment on column bills.deferred_until is '約定延後繳納日（內部標註，不可出現在租客端）';
create index if not exists bills_deferred_until on bills (deferred_until) where deferred_until is not null;
