# 租客租金與合約管理系統（核心程式庫 v0.1）

依《專案需求規格書》第一期實作的**可測試核心**：綁定解析、帳單計算、10／15／22 日提醒、
合約 45／30 天提醒、推播額度控管、Excel 匯入。

## 目錄
- `src/core/`　核心邏輯（純函式，無外部依賴）與測試 `core.test.ts`
- `db/schema.sql`　Supabase 資料庫與 RLS
- `scripts/import_xlsx.py`　把「租金明細」Excel 轉成 `data/seed.json`，並產出 `data/pending_phone.csv`
- `data/`　匯入結果與待補手機清單

## 指令
```
npm install
npm test                       # 34 項測試
npm run typecheck
python3 scripts/import_xlsx.py data/source.xlsx
```

## 還沒做（需要你的帳號與金鑰，不能在對話環境完成）
LINE Messaging API webhook、LIFF 表單、Supabase 專案建立、Vercel 部署、管理後台畫面、.xlsx 匯出。
金鑰（LINE channel secret、Supabase service role）只放 `.env`，不要貼進對話或程式碼庫。
