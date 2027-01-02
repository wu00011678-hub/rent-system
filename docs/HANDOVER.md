# 租屋管理系統 交接手冊

> 給接手的人：照這份文件一步一步做，就能把整套系統接過去、每天正常使用、遇到問題自己排除。
> 本文件**不含任何密碼、金鑰或租客個資**。這些請由交接人當面或用安全的方式提供（見第 3 節）。

最後更新：2026-12-08

---

## 目錄

1. 系統一覽：由哪些服務組成
2. 交接前準備（交接人做）
3. 帳號與服務移轉步驟（逐一服務）
4. 環境變數清單（Vercel）
5. 日常使用：每天、每月要做什麼
6. 常用後台操作
7. 新增／移除管理員
8. 更換金鑰（離職或外洩時）
9. 備份
10. 常見問題與排除
11. 交接檢查清單（打勾用）

---

## 1. 系統一覽：由哪些服務組成

| 服務 | 用途 | 目前名稱／位置 |
|---|---|---|
| **GitHub** | 存放程式碼。程式改了推上去，網站就自動更新 | 私人 repo：`wu00011678-hub/rent-system` |
| **Vercel** | 網站主機（後台 + 租客 LINE 表單），每天自動排程 | 專案 `rent-system`，網址 https://rent-system-vert.vercel.app |
| **Supabase** | 資料庫、登入帳號、照片儲存 | 專案 `rent-sys`（東京區，ref：`cobjmpgmuzxbdwvyxofx`） |
| **LINE 官方帳號** | 租客加好友、收通知、用圖文選單 | 「租屋管理小幫手」 |
| **LINE Developers** | 官方帳號背後的技術設定 | 同一個 Provider 底下有兩個 channel：Messaging API（官方帳號）＋ LINE Login（Channel ID `2013066064`，LIFF ID `2013066064-8P9gMKSb`） |

**資料怎麼流動（簡單版）**

- 租客在 LINE 點圖文選單 → 打開 Vercel 上的表單（LIFF）→ 資料存進 Supabase。
- 管理員用瀏覽器開後台 → 讀寫 Supabase。
- 每天 Vercel 自動排程兩次：
  - **台北 10:00**（實際在 10:00–10:59 之間）：建立當月帳單、發送繳費／合約／水表提醒，以及管理員自己的提醒事項。
  - **台北 20:00**（實際在 20:00–20:59 之間）：發送管理員摘要（沒事項就不發）。

**費用**：以上全部使用免費方案。LINE 免費方案每月推播上限 200 則（回覆訊息不算），系統會自動控管。

---

## 2. 交接前準備（交接人做）

1. **建立一個專用 Email**（例如 `rent.xxx@gmail.com`），所有服務都用它當管理帳號，不要用私人信箱。以後再交接，只要交出這個信箱就好。
2. 接手人先自己註冊好：GitHub、Vercel、Supabase、LINE（個人 LINE 帳號即可）帳號，把各自的登入 Email／GitHub 帳號名稱告訴交接人。
3. 交接人先到後台「月度總表」把最近幾個月的 .xlsx 匯出存一份（見第 9 節），以防萬一。
4. 約一個時間，兩人一起照第 3 節操作，大約 1～2 小時。

---

## 3. 帳號與服務移轉步驟

> 原則：**先把接手人加進來、確認他能操作，再把自己移除**。不要先刪自己。

### 3.1 GitHub（程式碼）

1. 交接人登入 https://github.com ，打開 `rent-system` repo。
2. 上方「Settings」→ 拉到最下面「Danger Zone」→「Transfer ownership」。
3. 「New owner」輸入接手人的 GitHub 帳號名稱 → 輸入 repo 名稱確認 → 按「I understand, transfer this repository」。
4. 接手人會收到 Email，按連結接受。
5. 移轉後 repo 網址會變成 `接手人帳號/rent-system`。**接著一定要做 3.2**，因為 Vercel 綁的是舊網址。

### 3.2 Vercel（網站主機）

最穩的做法是：**接手人用自己的 Vercel 重新匯入一次**，網址會換成新的。

1. 接手人登入 https://vercel.com（用 GitHub 登入最方便）→「Add New…」→「Project」。
2. 找到 `rent-system` → 按「Import」。若看不到，按「Adjust GitHub App Permissions」，允許 Vercel 讀取這個 repo。
3. 匯入畫面先**不要按 Deploy**，展開「Environment Variables」，依第 4 節把 8 個變數全部填好 → 再按「Deploy」。
4. 部署完成後記下新網址（例如 `https://rent-system-xxxx.vercel.app`）。
5. **改 LINE 的三個網址**（否則 LINE 還是連到舊網站）：
   - LINE Developers → Messaging API channel →「Messaging API」分頁 →「Webhook URL」→ 改成 `新網址/api/line/webhook` → Update → 按「Verify」應顯示 Success。
   - LINE Developers → LINE Login channel →「LIFF」分頁 → 點 LIFF app →「Endpoint URL」改成 `新網址/liff` → Update。
   - 圖文選單網址**不用改**（它用的是 `liff.line.me/...`，不含網站網址）。
6. **改 Supabase 的網址設定**（否則「忘記密碼」信件會連到舊網站）：Supabase →「Authentication」→「URL Configuration」→「Site URL」改成新網址，「Redirect URLs」加上 `新網址/**` → Save。
7. 確認新網站一切正常後，交接人到舊的 Vercel 專案 →「Settings」→「General」→ 最下面「Delete Project」。
   - 不刪也可以，但兩邊都會跑每日排程，租客可能收到**重複提醒**。所以一定要刪，或至少到舊專案「Settings」→「Cron Jobs」→ Disable。

> 若想保留原網址：Vercel 有「Settings → General → Transfer Project」功能，但需要雙方都在 Vercel 團隊（Pro）裡，免費方案通常做不到，所以建議用上面的重新匯入。

### 3.3 Supabase（資料庫）

1. 交接人登入 https://supabase.com/dashboard → 左上角選組織（Organization）→「Settings」→「Team」。
2. 按「Invite member」→ 輸入接手人的 Email → 角色選 **Owner** → Invite。
3. 接手人收信接受邀請，登入後應看得到 `rent-sys` 專案。
4. 接手人確認看得到資料（左邊「Table Editor」→ `tenants`）後，交接人再到「Team」把自己移除（或由接手人移除）。
5. **資料庫密碼**：接手人到專案 →「Project Settings」→「Database」→「Reset database password」設一組新的，自己保存（系統平常用不到這個密碼，只有進階維護會用到）。

> 免費方案的專案若 7 天沒有任何使用會被暫停。本系統每天排程都會讀寫資料庫，正常不會暫停；若真的暫停，到 Supabase 專案頁按「Restore」即可。

### 3.4 LINE 官方帳號「租屋管理小幫手」

1. 交接人用電腦打開 https://manager.line.biz → 選「租屋管理小幫手」。
2. 右上「設定」→ 左邊「權限管理」→「新增成員」→ 權限選「管理員」→ 會產生一個邀請網址。
3. 把網址傳給接手人，接手人用自己的 LINE 帳號登入接受。
4. 確認接手人看得到後台，交接人再把自己從「權限管理」移除。

### 3.5 LINE Developers（技術設定）

1. 交接人打開 https://developers.line.biz/console/ → 點官方帳號所在的 **Provider**。
2. 上方「Roles」分頁 →「Invite by email」→ 輸入接手人 Email，角色選 **Admin** → Send。
3. 接手人收信接受後，確認在同一個 Provider 下看得到**兩個 channel**：Messaging API 和 LINE Login。
4. 交接人再把自己從 Roles 移除。

> ⚠️ 不要在別的 Provider 底下重建 LINE Login channel。兩個 channel 一定要在**同一個 Provider**，否則租客打開表單會出現「代碼 A4」（見第 10 節）。

### 3.6 後台管理員帳號

後台登入帳號存在 Supabase。接手人需要一個自己的後台帳號，見第 7 節「新增管理員」。

### 3.7 管理員 LINE 通知

接手人登入後台 →「設定」→「管理員 LINE 通知」→「產生綁定碼」→ 用自己的 LINE 到官方帳號傳「管理員綁定 ○○○○○○」。交接人在同一頁按「解除綁定」。

**檢視者（只收摘要）**：同一頁的「檢視者」可加入只在 LINE 收每晚摘要、不能登入後台的人。填稱呼 →「新增檢視者」→ 對方加官方帳號好友後傳「摘要綁定 ○○○○○○」（24 小時內有效）。檢視者不會收到匯款證明與緊急報修的即時通知；不需要時按「移除」。

**提醒事項（管理員自己要做的事，例如刷簿子）**：後台「提醒事項」填要做的事、日期、是否每週／每月重複。到日子早上 10 點多推播給所有已綁定 LINE 的管理員，附「已完成」「延後一天」按鈕；沒按的隔天會再提醒。在官方帳號聊天室傳「提醒事項」可隨時查看並按按鈕（不佔推播額度）。

---

## 4. 環境變數清單（Vercel）

位置：Vercel → 專案 →「Settings」→「Environment Variables」。改完任何一個，都要到「Deployments」→ 最上面一筆右邊「⋯」→「Redeploy」才會生效。

| 名稱 | 內容 | 去哪裡拿 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 網址 | Supabase →「Project Settings」→「API」→ Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 公開金鑰（以 `eyJ` 開頭） | 同上 →「Legacy API keys」→ `anon` `public` |
| `SUPABASE_SERVICE_ROLE_KEY` | **機密**，最高權限金鑰 | 同上 → `service_role`（按 Reveal 後用複製鍵） |
| `LINE_CHANNEL_SECRET` | **機密** | LINE Developers → Messaging API channel →「Basic settings」→ Channel secret |
| `LINE_CHANNEL_ACCESS_TOKEN` | **機密** | Messaging API channel →「Messaging API」分頁 → Channel access token (long-lived) |
| `LINE_LOGIN_CHANNEL_ID` | 數字，目前 `2013066064` | LINE Login channel →「Basic settings」→ Channel ID |
| `NEXT_PUBLIC_LIFF_ID` | 目前 `2013066064-8P9gMKSb` | LINE Login channel →「LIFF」分頁 → LIFF ID |
| `CRON_SECRET` | **機密**，自己打一串 20 字以上英數 | 自訂，不用跟任何服務對應 |

**貼金鑰的注意事項**：一定要按網頁上的「複製」按鈕，不要用滑鼠反白。曾經發生過貼到「•••••」遮罩字元，導致後台無法登入。

---

## 5. 日常使用：每天、每月要做什麼

### 每月時間表（系統自動）

| 日期 | 系統自動做的事 | 管理員要做的事 |
|---|---|---|
| 1 日 | 建立當月帳單（草稿） | — |
| 1～9 日 | 租客用 LINE「上傳電表」拍照＋填度數，系統自動算電費 | 到後台「電表」看誰還沒上傳；有「用電異常」看照片確認 |
| 10 日 | 繳費提醒（未付款者） | — |
| 15、22 日 | 再次提醒（只提醒還沒付清的） | 「收款」頁確認匯款證明 |
| 合約到期前 45、30 天 | 提醒租客續約，租客可按「續約／不續租」 | 看摘要裡的「續約回覆」 |
| 6、12 月 | 提醒店面上傳水表 | — |
| 租客上傳匯款證明 | 立即推播到管理員 LINE（金額、月份、匯款日期；金額不符會標 ⚠）。同一張帳單一天只通知一次 | 到「收款」核對 |
| 每天 20:00 | 管理員摘要推播到你的 LINE（電表上傳也列在這裡，不即時通知） | 看完照摘要處理 |

### 每天（約 5 分鐘）

1. 看 LINE 的「管理摘要」，或在官方帳號聊天室傳「**摘要**」隨時查看。
2. 有「待確認匯款」→ 後台「收款」→ 看證明 → 金額正確按「已收款」，有問題按「證明有誤，退回」。
3. 有「新報修」→ 後台「報修」→ 選狀態「處理中」或「已完成」→「更新」，租客會自動收到通知。
4. 官方帳號聊天室有租客留言 → 用 LINE Official Account Manager 的「聊天」回覆。

### 每月底（約 15 分鐘）

1. 後台「月度總表」→ 選月份 → 檢查每間金額、狀態。
2. 若整月都已收齊 →「收款」頁下方「整月標為已收款」→ 勾選確認 →「全部標為已收款」。
3. 按「匯出 ○月 .xlsx」存一份到雲端硬碟（當作備份）。

---

## 6. 常用後台操作

後台網址：Vercel 網址（目前 https://rent-system-vert.vercel.app ），用 Email＋密碼登入。上方選單：

| 頁面 | 用途 |
|---|---|
| 總覽 | 今日待辦、異常提醒（例如未綁定 LINE 的房間） |
| 月度總表 | 每間房每月帳單；可加備註、匯出 Excel |
| 電表 | 每間房的上期度數、本月上傳與照片。**上期度數可直接修改**，一棟填完按「儲存這一棟」。**紅色**＝度數空白而且那個月租金還沒收到（已繳清、已回報匯款、空房不會標） |
| 收款 | 確認／退回匯款證明；設「延後繳」約定日期；整月一鍵標成已收款 |
| 報修 | 處理租客報修 |
| 租客 | 每間房一張卡片，點進去管理該房間 |
| 通知 | 預覽今天會發哪些通知、最近 30 天發送紀錄 |
| 棟別 | 每棟的收款帳戶（擁有者才能改） |
| 設定 | 電費單價、提醒日、推播上限、店面水費、管理員 LINE 通知 |

### 租客要求延後繳

1. 「收款」或「月度總表」→ 該帳單 →「設延後繳」→ 選約定日期 →「儲存」。
2. 約定日前不催繳，帳單列在「延後繳」，和一般未繳分開；約定日當天還沒繳，上午會自動提醒租客一次，之後每晚摘要列為「約定日已到還沒繳」。
   - 當月還沒上傳電表的，10、15、22 日仍會提醒上傳（只提電表、不催繳），金額才算得出來。
   - 「月度總表」當月那一列會標紅「○月租金未繳」；之後月份的「上次未繳」欄也會以紅字列出，直到繳清。
3. 租客繳了就照平常登記；錢記在原本月份。延後繳的短繳不會併入下個月帳單。
4. 標註只在後台與每晚摘要（管理員、檢視者）出現，租客看不到。

**給房東的報表**：每月 5 日到「月度總表」切到上個月 →「匯出 .xlsx」→ 列印。每間房有「繳納狀態」「未收金額」；表格下方列出「本月補繳前月租金」與「前月尚未繳清」，各自小計。補繳的錢列在實際匯款那個月的報表。房東設為檢視者的話，您按「已收款」後，當晚摘要會寫「補繳完成」（8 點摘要發出後才按的，隔天晚上發）。

**經常遲繳**：近 6 個月有 3 次以上超過 15 日才匯款（或還沒匯），總覽、租客、收款、月度總表會標「經常遲繳」，並在每月 1 日、16 日的管理員摘要提醒。檢視者與租客看不到。日期以匯款日期為準（租客上傳時填寫，管理員按「已收款」前可更正）；沒有證明、也沒填匯款日期的，只有設過延後繳才會計入。從 116 年 1 月開始累計，換租客後重新計算。

### 新租客入住

1. 「租客」→ 點房間 →新增租客 → 填姓名、**手機後四碼**（綁定 LINE 要用）。一間房最多 2 位在租租客。
2. 同一頁合約區 → 填起訖日、租金 →「建立合約」。
3. 請租客加官方帳號好友 → 傳「**地址關鍵字＋房號＋手機後四碼**」，例如 `仁和路3A5011`；店面用「店面」代替房號。收到「綁定成功」就完成。

### 共同承租人加價

「租客」→ 點房間 →「加入共同承租人」，有「每月加價金額」可填：一般套房預填 1,000，北成路預填 0，都可以改。已經有兩位租客的房間，在共同承租人那格修改。有兩位在租時，每月租金＝合約月租＋加價；共同承租人退出後自動停收。合約區的「月租金」請填不含加價的金額。「從幾月開始收」預設下個月；本月帳單還沒繳時可以選本月。

### 租客退租

「租客」→ 點房間 → 該租客退租 → 按「確認退租」（可選擇同時清除 LINE 綁定）。合約會一起結束，不會再收到提醒。

### 租客換手機／換 LINE

房間頁 → 該租客「解除 LINE 綁定」→ 請租客用新 LINE 重新傳綁定文字。

### 綁定被鎖

租客 15 分鐘內輸錯 5 次會被暫時鎖住，等 15 分鐘再試即可。常見原因：後台沒填手機後四碼、房號寫法不同（例如 3A vs 3a 沒關係，但 3A vs 3-A 要一致）。

---

## 7. 新增／移除管理員

目前新增管理員需要在 Supabase 操作（約 3 分鐘）：

**新增**

1. Supabase → 專案 `rent-sys` → 左邊「Authentication」→「Users」→ 右上「Add user」→「Send invitation」→ 輸入新管理員 Email → Send。
2. 對方收信 → 設定自己的密碼（不要由別人代設）。
3. 回 Supabase → 左邊「SQL Editor」→「New query」，貼上下面這段（把 Email 換掉），按「Run」：

```sql
insert into admins (id, email, role)
select id, email, 'admin' from auth.users where email = 'new.person@example.com';
```

   - 要給「擁有者」權限（可改銀行帳戶、營運參數）就把 `'admin'` 改成 `'owner'`。
4. 新管理員登入後台 →「設定」→ 綁定 LINE 通知。

**移除**

1. SQL Editor 執行：

```sql
delete from admins where email = 'old.person@example.com';
```

2. 「Authentication」→「Users」→ 找到該 Email → 右邊「⋯」→「Delete user」。

**忘記密碼**：在後台登入頁按「忘記密碼」，收信重設。

---

## 8. 更換金鑰（人員離職或懷疑外洩時）

換完任何一個，都要更新 Vercel 環境變數並 **Redeploy**（見第 4 節）。

| 要換的 | 怎麼換 | 影響 |
|---|---|---|
| LINE Channel secret | Messaging API channel →「Basic settings」→ Channel secret 旁「Issue」 | 無，更新 Vercel 即可 |
| LINE Channel access token | 「Messaging API」分頁 → Channel access token →「Reissue」 | 舊的立即失效，請盡快更新 Vercel |
| CRON_SECRET | Vercel 直接改成新的一串 | 無 |
| Supabase 資料庫密碼 | 「Project Settings」→「Database」→ Reset password | 系統不用它，無影響 |
| Supabase service_role / anon 金鑰 | 「Project Settings」→「JWT Keys」→ 重新產生 JWT secret | ⚠️ 所有人會被登出，anon 和 service_role 兩個都要更新到 Vercel。非必要不要做 |
| 後台管理員密碼 | 每個人自己用「忘記密碼」重設 | 無 |

交接完成後**建議至少換**：LINE access token、LINE channel secret、CRON_SECRET。

---

## 9. 備份

- **每月**：後台「月度總表」→「匯出 ○月 .xlsx」，存到雲端硬碟。這是最簡單的備份。
- **完整資料庫**：Supabase 免費方案不提供自動備份下載。需要時可在 Supabase「Table Editor」逐表按「Export → CSV」。
- **照片**（電表、匯款證明、報修）：存在 Supabase「Storage」的 `meter-photos`、`payment-proofs`。
- 程式碼本身就在 GitHub，不需另外備份。
- 規格書要求的「每週自動備份」尚未完成（見 PROGRESS.md）。

---

## 10. 常見問題與排除

### 租客點圖文選單出現錯誤代碼

| 畫面代碼 | 意思 | 解法 |
|---|---|---|
| A1 | 拿不到 LINE 身分 | 請租客關掉頁面，從選單重新打開；更新 LINE App |
| A2 | Vercel 少了 `LINE_LOGIN_CHANNEL_ID` | 依第 4 節補上 → Redeploy |
| A3 | `LINE_LOGIN_CHANNEL_ID` 填錯 | 要填 **LINE Login** channel 的 Channel ID（和 LIFF ID 前面的數字一樣），不是 Messaging API 的 |
| A4 | 這個 LINE 還沒綁定 | 請租客先傳綁定文字。若租客**已經綁定**還出現 A4 → LINE Login channel 和官方帳號不在同一個 Provider（2026-12 曾發生過），要在官方帳號那個 Provider 底下重建 LINE Login + LIFF，再更新 Vercel 兩個變數與圖文選單網址 |
| A5 | 資料庫暫時有問題 | 稍後再試；檢查 Supabase 專案是否被暫停 |

### 圖文選單三個按鈕都打開同一頁

- LIFF「Endpoint URL」必須是 `網站網址/liff`（結尾不要加 /meter）。
- 圖文選單的連結應分別是：
  - 上傳電表：`https://liff.line.me/2013066064-8P9gMKSb/meter`
  - 上傳匯款證明：`https://liff.line.me/2013066064-8P9gMKSb/payment`
  - 設備報修：`https://liff.line.me/2013066064-8P9gMKSb/repair`
  - 設定位置：LINE Official Account Manager →「圖文選單」→ 點選單 →「動作」→ 各格「連結」。

### LINE Login channel 顯示 Developing

其他租客會打不開表單。到 LINE Login channel 上方把狀態按成 **Published**。

### 後台無法登入／一直跳回登入頁

1. 確認 Vercel 的 Supabase 兩個金鑰不是「•••」遮罩字元（重新用複製鍵貼一次 → Redeploy）。
2. 確認此帳號在 `admins` 表裡（第 7 節）。

### 「忘記密碼」信件點了沒反應或回到首頁

Supabase →「Authentication」→「URL Configuration」→ Site URL 要是目前的網站網址。

### 租客沒收到提醒

1. 後台「通知」頁看發送紀錄：失敗原因會寫在那裡。
2. 租客封鎖了官方帳號 → 紀錄會顯示無法推播，請租客解除封鎖。
3. 本月推播額度用完（免費 200 則）→ 系統會優先發重要提醒，其他延後。可在 LINE Official Account Manager →「設定」→「帳號設定」→「方案」查看用量。
4. 系統只推播給每間房的「主要聯絡人」（房間頁可設定）。

### 電費沒算出來／顯示「待管理員確認」

上期度數必須是**上個月**的度數。到後台「電表」頁，把上個月的度數填進框裡 →「儲存這一棟」。

### 網站整個打不開

1. Vercel → 專案 →「Deployments」看最上面一筆是不是紅色（Error）。是的話點進去看錯誤，或在前一筆綠色（Ready）的部署按「⋯」→「Promote to Production」先救回來。
2. Supabase 專案是否被暫停（第 3.3 節）。

---

## 11. 交接檢查清單

交接人與接手人一起逐項打勾：

- [ ] 專用 Email 已建立並交給接手人
- [ ] GitHub repo 已移轉，接手人可看到程式碼
- [ ] Vercel 由接手人重新匯入，8 個環境變數都已填，網站可開
- [ ] LINE Webhook URL、LIFF Endpoint URL 已改成新網址（Webhook「Verify」成功）
- [ ] Supabase Site URL／Redirect URLs 已改成新網址
- [ ] 舊 Vercel 專案已刪除（或 Cron Jobs 已停用）
- [ ] Supabase：接手人是 Owner，可看到 `rent-sys` 資料
- [ ] LINE 官方帳號：接手人是管理員
- [ ] LINE Developers：接手人是 Provider Admin，看得到兩個 channel
- [ ] 接手人已有後台帳號（owner），能登入
- [ ] 接手人已綁定管理員 LINE 通知，傳「摘要」有回應
- [ ] 用一個測試 LINE 帳號點三個圖文選單按鈕都正常
- [ ] 已更換 LINE access token、channel secret、CRON_SECRET
- [ ] 交接人已從 GitHub／Vercel／Supabase／LINE 各服務移除，後台帳號已刪除
- [ ] 最近一個月的 Excel 已匯出備份
