-- 續約契約改用 Carl 的紙本合約條文：每棟的契約地址、續約時勾選的點交物品。可重複執行。
alter table buildings add column if not exists address text;            -- 契約第一條地址，例如「台南市北區北成路73號」
alter table lease_renewals add column if not exists handover text[];    -- 點交附件勾選的物品
