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

## 下一步（第一期）
1. 建立 Next.js 專案骨架、Supabase migration、Excel 匯入寫入資料庫（先預覽、可重複執行）
2. 管理後台：總覽、月度總表、租客與合約、棟別設定（手機後四碼輸入）
3. LINE webhook 綁定
4. LIFF 上傳度數與照片
5. .xlsx 匯出

## 已確認（Carl，2026-12-07）
- 同房多位承租人：推播只發給主要聯絡人（後台可逐房調整）
- 管理員通知：每日 20:00 彙整一則，緊急報修即時推播
- 店面水費單價與上期水表度數：Carl 之後自己填。後台「設定」要能編輯 water_rate，
  店面房間要能輸入上期水表度數；water_rate 未填時不計算水費，後台待辦顯示提醒
