-- 續約契約改用 Carl 的紙本合約條文：每棟的契約地址、續約時勾選的點交物品。可重複執行。
alter table buildings add column if not exists address text;            -- 契約第一條地址，例如「台南市北區北成路73號」
alter table lease_renewals add column if not exists handover text[];    -- 點交附件勾選的物品
-- 立契約人資料（照紙本保留：身分證號碼、電話、住址；承租人另有緊急聯絡人）
alter table lease_renewals add column if not exists landlord_info jsonb;          -- {id_number, phone, address}
alter table lease_renewal_signers add column if not exists id_number text;
alter table lease_renewal_signers add column if not exists phone text;
alter table lease_renewal_signers add column if not exists address text;
alter table lease_renewal_signers add column if not exists emergency_name text;
alter table lease_renewal_signers add column if not exists emergency_phone text;
