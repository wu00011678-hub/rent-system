# PROGRESS

規格書：`SPEC.md`（由《租客租金與合約管理系統（LINE 版）專案需求規格書 v1.0》PDF 轉出的文字版）。

## 已完成
- v0.1 核心程式庫：綁定解析、帳單計算、10／15／22 日提醒、合約 45／30 天提醒、推播額度控管、Excel 匯入
- v0.2（2026-12-07）依規格書修正：
  - 15、22 日「尚未繳納」改為只含 issued／partial（規格 4.4），draft 不催繳
  - 棟別未填收款帳戶 → 不發帳單通知，列入待處理（規格 4.10）
  - 已結束／終止的合約不發到期提醒
  - 新增店面水表提醒：6、12 月 1 日全部、8 日只提醒未上傳者（規格 4.11）
  - schema.sql：`alter table a, b ...` 在 Postgres 是語法錯誤，改成逐表啟用 RLS
  - schema.sql：notifications_log 唯一鍵加 `nulls not distinct`，否則可空欄位讓冪等失效
  - schema.sql：新增 binding_attempts（綁定失敗鎖定）、notifications_log.attempts（重試 3 次）
  - 測試 38 項通過；schema 已在 Postgres 16 實際載入驗證

- v0.3（2026-12-07）第一期前半：
  - Next.js 16 專案、Supabase 登入（proxy.ts）、管理後台 PWA（深藍＋橘、行動優先）
  - 總覽（依棟別切換、待辦清單）、月度總表（比照 Excel）、租客（手機後四碼、主要聯絡人、解除綁定）、
    棟別收款帳戶（擁有者、二次確認、審計）、設定（含水費單價、店面上期水表度數）
  - 月度明細 .xlsx 匯出（每棟一工作表、表尾公式）
  - `scripts/seed_supabase.ts`：預覽／--apply，可重複執行
  - schema：bills.note、admins 自讀權限
  - 39 項測試通過、next build 成功；--apply 尚未對真實 Supabase 執行過

- 2026-12-07 上線：Vercel rent-system-vert.vercel.app、Supabase rent-sys（已匯入 10 月資料）
- 忘記密碼／重設密碼頁；登入頁區分帳密錯誤與金鑰設定錯誤
- 房間管理頁 /units/[id]：修改租客、退租（清除後四碼與 LINE）、新租客、新合約與合約歷史

## 下一步（第一期）
1. 在真實 Supabase 專案跑 migration 與匯入（需要 Carl 建專案、填 .env.local）
2. LINE webhook 綁定（需要 LINE channel secret／access token）
3. LIFF 上傳度數與照片
4. 每月 1 日自動建立 draft 帳單

## 已確認（Carl，2026-12-07）
- 同房多位承租人：推播只發給主要聯絡人（後台可逐房調整）
- 管理員通知：每日 20:00 彙整一則，緊急報修與匯款證明即時推播（匯款證明為 2027-01-02 新增）
- 店面水費單價與上期水表度數：Carl 之後自己填。後台「設定」要能編輯 water_rate，
  店面房間要能輸入上期水表度數；water_rate 未填時不計算水費，後台待辦顯示提醒
