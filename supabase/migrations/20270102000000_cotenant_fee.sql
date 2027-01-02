-- 共同承租人每月加價金額。房間有 2 位在租租客時，每月租金＝合約月租＋這個金額；只剩 1 位就不收。可重複執行。
alter table units add column if not exists cotenant_fee int not null default 0;
alter table units drop constraint if exists units_cotenant_fee_check;
alter table units add constraint units_cotenant_fee_check check (cotenant_fee >= 0);
comment on column units.cotenant_fee is '共同承租人每月加價（元），有 2 位在租租客時才計入';
