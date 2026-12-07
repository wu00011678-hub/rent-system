-- 電表照與匯款證明：私有 Storage，只以短效簽章網址讀取（規格 6）。
-- 只由伺服器端（service role）上傳與產生簽章網址，不開放任何 RLS policy。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meter-photos', 'meter-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
       ('payment-proofs', 'payment-proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
