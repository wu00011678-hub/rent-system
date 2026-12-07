# 租客租金與合約管理系統（LINE 版）

規格：[`SPEC.md`](SPEC.md)　進度：[`PROGRESS.md`](PROGRESS.md)

Next.js（App Router）＋ Supabase ＋ LINE Messaging API／LIFF，部署在 Vercel。

## 目錄
- `src/core/`　核心邏輯（純函式）：綁定解析、帳單計算、提醒排程、推播額度。測試 `core.test.ts`
- `src/app/(admin)/`　管理後台（PWA）：總覽、月度總表、租客、棟別、設定
- `src/app/api/export/monthly`　月度明細 .xlsx 匯出
- `src/lib/`　Supabase 連線、權限、審計、資料查詢、匯出
- `supabase/migrations/`　資料庫 schema 與 RLS
- `scripts/import_xlsx.py`　Excel →`data/seed.json`＋待補手機清單
- `scripts/seed_supabase.ts`　`data/seed.json` → Supabase（先預覽、可重複執行）

`data/` 裡的真實租客資料不進版控。

## 第一次設定
1. **Supabase**：建立專案 → SQL Editor 貼上 `supabase/migrations/20261207000000_init.sql` 執行。
2. **環境變數**：複製 `.env.example` 為 `.env.local`，填入 Supabase 的 URL、anon key、service role key（Project Settings → API）。
3. **建立擁有者帳號**：Supabase → Authentication → Add user（Email＋密碼），再到 SQL Editor 執行：
   ```sql
   insert into admins (id, email, role)
   select id, email, 'owner' from auth.users where email = '你的 Email';
   ```
4. **匯入資料**：
   ```
   npm install
   python3 scripts/import_xlsx.py data/source.xlsx   # 需要 openpyxl
   npm run db:seed                                   # 預覽
   npm run db:seed -- --apply                        # 寫入
   ```
5. **啟動**：`npm run dev`，打開 http://localhost:3000 登入。
6. 後台「棟別」填 5 棟收款帳戶，「租客」補手機後四碼，「設定」填店面水費單價與上期水表度數。

## 指令
```
npm test            # 單元測試
npm run typecheck
npm run build       # 正式版建置
```

## 金鑰
LINE channel secret、Supabase service role 只放 `.env.local`／Vercel 環境變數，不要貼進對話或程式碼庫。
