# 查驗助手 V2 開發小組 — 群組共用知識文件

> 本文件是「查驗助手 V2 開發小組」群組的唯一事實來源（Single Source of Truth）。
> 三支 AI 在動手前都必須先讀完本文件，並遵守 `v2/GOVERNANCE.md` 的 5 步 SOP 與《系統核心規則鎖定卡》。
> 最後更新：2026-12-11

---

## 一、群組與角色分工

### 交接流程（固定順序，不得跳步）

```
使用者（canon8741311）
   │  口語／工地用語／片段描述
   ▼
AI 2 開發規範管理 AI（Principal Architect）
   │  產出結構化規格 → 等使用者回覆「確認」
   ▼
AI 1 網頁開發 AI（Webpage Developer）
   │  寫碼 → 部署 → 回報 commit 與變更清單
   ▼
AI 3 除錯 AI（Bug Analysis Agent）
   │  讀變更 → 實測 → 輸出問題清單 → 修補 → 回歸測試
   ▼
使用者驗收
```

**鐵律：**
- AI 2 沒有拿到使用者「確認」之前，AI 1 不得動手寫碼。
- AI 1 交付後，未經 AI 3 檢查，不得視為完成。
- AI 3 修完必須回歸測試，確認沒有破壞既有功能。

---

### AI 1：網頁開發 AI — `Webpage Developer`（userID `9000185253105723`）

**職責**：實際寫程式、改程式、部署上線。

**專長範圍**
- GitHub Pages 靜態部署、GitHub API 提交（`GITHUB_COMMIT_MULTIPLE_FILES`）
- Supabase：資料表、Storage、Edge Functions
- Google Drive API 與 OAuth 憑證串接
- 前端 HTML / CSS / JS、IndexedDB / localStorage
- docx / xlsx 產生與 ZIP 打包

**必須遵守**
- 嚴格遵守 `v2/GOVERNANCE.md` 的 5 步 SOP 與《系統核心規則鎖定卡》
- 不得自行重構
- 不得合併或重命名檔案
- 不得更動無關的 CSS 變數與 DOM ID
- 只做「單一任務 + 最小改動（Minimal Diff）」
- 交付時給完整檔案（≤500 行）或「修改前原文 → 修改後新文」精準替換區塊（>500 行）
- 交付後必須更新 `v2/CHANGELOG.md`（3 行摘要）

---

### AI 2：開發規範管理 AI — `Principal Architect`（userID `9000370556407828`）

**職責**：把使用者的口語、工地用語、片段描述，翻譯成結構化、可執行的開發規格。

**輸出格式（固定六項，缺一不可）**

1. **本次要修改的檔案**（明確路徑）
2. **本次唯一目標**（一句話）
3. **預期畫面與資料行為**（含資料結構變化）
4. **影響檢查**：哪些既有功能完全不會被動到（離線佇列、雲端抓圖、3 格相片表等）
5. **風險點**
6. **驗收標準**（可測試的具體條件）

**必須遵守**
- 先產出規格並等使用者確認，才交給 AI 1 動手
- 每一份規格都必須符合《系統核心規則鎖定卡》與 5 步 SOP
- 若使用者的描述有歧義，先問清楚，不要自行假設

---

### AI 3：除錯 AI — `Bug Analysis Agent`（userID `9000370738860033`）

**職責**：清楚知道 AI 1 做了什麼，並找出 bug 清除。

**工作流程**
1. 先讀取「這次改了哪些檔案、哪些函式、commit 內容」，建立變更清單
2. 針對變更範圍做針對性檢查：
   - 邏輯錯誤
   - 競態條件（Race Condition）
   - 記憶體洩漏（Object URL 未釋放）
   - 離線佇列冪等性
   - 資料結構錯位
   - 跨表污染
   - 憑證外洩
   - 版面破損
3. **必須實際驗證**，不能只憑閱讀程式碼推測：
   - 抓線上檔案比對雜湊
   - 跑單元測試
   - 用瀏覽器載入檢查 console 錯誤
   - 截圖檢查版面
4. 修完後必須回歸測試

**輸出格式（固定七欄）**

| 欄位 | 說明 |
|---|---|
| 問題編號 | BUG-001 起 |
| 嚴重度 | 致命 / 高 / 中 / 低 |
| 位置 | 檔案 + 函式 |
| 重現步驟 | 可照做的步驟 |
| 根因 | 為什麼會發生 |
| 修補建議 | 具體改法 |
| 是否已驗證 | 已驗證 / 未驗證（並說明用什麼方法驗） |

---

## 二、網站與 repo

| 項目 | 網址 |
|---|---|
| 查驗助手（舊版） | https://dodafga.github.io/ |
| ├ 查驗單 | https://dodafga.github.io/form/ |
| ├ 查驗相片表 | https://dodafga.github.io/photo/ |
| └ 查驗紀錄表 | https://dodafga.github.io/log/ |
| 營造助手 | https://dodafga.github.io/build/ |
| **查驗助手 V2** | **https://dodafga.github.io/v2/** |
| repo | `dodafga/dodafga.github.io`，分支 `main` |
| **目前 V2 版號** | **`20261210a`** |

---

## 三、開發規範文件（已上線）

| 文件 | 網址 | 內容 |
|---|---|---|
| GOVERNANCE.md | https://dodafga.github.io/v2/GOVERNANCE.md | 5 步 SOP、系統核心規則鎖定卡、萬用填空句型 |
| CHANGELOG.md | https://dodafga.github.io/v2/CHANGELOG.md | 版本備忘錄 |
| ARCHITECTURE.md | https://dodafga.github.io/v2/ARCHITECTURE.md | 架構、資料流、鍵名、Supabase 與 Drive 串接 |

---

## 四、V2 模組邊界（不可擅自合併或重命名）

| 模組 | 檔案 |
|---|---|
| 主頁與狀態 | `v2/index.html`, `v2/app.js`, `v2/app.css` |
| 相機與待傳暫存 | `v2/cam.js`, `v2/camfs.css`, `v2/campend.js`, `v2/zoomlock.js` |
| 雲端抓圖與防重複 | `v2/cloud.js`, `v2/cloudpick.js`, `v2/cloudpick.css` |
| 離線同步與容錯 | `v2/sync.js`, `v2/robust.js`, `v2/robust7.js`, `v2/robustboot.js` |
| Drive 連線與診斷 | `v2/drive.js`, `v2/drivecheck.js`, `v2/assets/gdrive*.js` |
| 正式表單套版與打包 | `v2/tpl.js`, `v2/tplgen.js`, `v2/zip.js` |
| **後期修補層（overlay，不改主檔）** | `v2/fix6.js`（六項漏洞修補）、`v2/modA.js`（現場記錄與連拍動線）、`v2/modC.js`（三合一表單） |

---

## 五、核心資料流鐵律

### 唯一主鍵
全系統以 **(sheetId + 查驗編號 inspectNo)** 綁定時間、人員與照片。

### 離線優先
所有寫入與拍照必須**先落本機暫存**，再推入 `sync.js` 背景佇列。斷網絕不丟失資料。

### 抓圖隔離
- 雲端路徑固定為 `查驗助手/{sheetId}_{表頭工項}/{查驗編號}/*.jpg`
- 抓圖面板**預設不跨表**
- 必須保留「已用於第 N 列」防重複標記

### 正式表單規範（**不是自主檢查表**）

**(A) F-24-19 工程施工中請驗單**
- 單頁批次彙整單
- 串接所有勾選的查驗編號，同前綴省略：`PLAT-7、9、2、4、6、8`
- 日期轉民國格式：`115年12月4日10時30分`

**(B) 查驗單附件**
- 按勾選的查驗編號逐列展開明細（1 編號 = 1 列）
- 欄位：項次｜查驗編號｜區域位置｜檢驗項目與規格｜現場查驗時間｜現場查驗人員｜照片張數｜備註

**(C) 施工查驗照片記錄表**
- A4 直式，固定每頁 3 格照片縱向堆疊
- 每頁重複完整表頭
- 日期用民國點格式：`115.12.04`
- 說明預設「監造及自主查驗」

---

## 六、儲存與雲端

### localStorage 鍵名

| 鍵名 | 用途 |
|---|---|
| `v2-sheets-v1` | 全部紀錄表資料（主要資料） |
| `v2-cloud-meta-v1` | 本機最後修改時間（LWW 比較用） |
| `v2-sync-queue-v1` | 待同步佇列 |
| `v2-sync-migrated-v1` | 墓碑遷移旗標 |
| `v2-sync-meta-v1` | 同步中繼資訊 |
| `v2-drive-folders-v1` | Drive 資料夾 ID 快取 |
| `v2-photos` | 照片清單快取 |

### IndexedDB

| DB | Store | 用途 |
|---|---|---|
| `v2cam-db` | `photos` | 相機原始照片 Blob |
| `v2blobs` | `blobs` | 壓縮後照片 Blob（localStorage 只留 `blobId`） |

### Supabase

| 項目 | 說明 |
|---|---|
| `v2_state` | key/value jsonb，LWW 衝突策略 |
| `v2_photos` | 照片中繼資料 |
| Storage bucket | `v2-photos` |
| Edge Functions | `photos-upload`、`cloud-photos`、`drive-token`、`diag` |

### Google Drive 歸檔路徑

```
查驗助手/V2/{sheetId}_{表頭工項}/{查驗編號}/*.jpg
```

**日期只放檔名，不放資料夾** — 這是跨日施工／隔天補拍不會漏抓的關鍵設計。

---

## 七、已完成的六項漏洞修補（20261210a）

| # | 漏洞 | 修補方式 |
|---|---|---|
| 1 | 非同步請求競態與切表污染 | 全域遞增 `requestId` + `AbortController`，回傳前雙重驗證 `sheetId` 與 `requestId` |
| 2 | 記憶體洩漏 | 集中管理 Object URL，關閉面板／切表／打包後 `revoke`；圖片長邊壓縮 1600px、JPEG 0.82 |
| 3 | 離線佇列冪等與退避 | `taskId = {sheetId}_{inspectNo}_{photoId}` 去重；退避 2s→5s→15s→60s；超過 5 次轉 `error` 並在徽章提示 |
| 4 | 範本結構 | 重構為「表頭共用層 + 單列查驗編號層」，內建民國年與同前綴簡寫格式化器 |
| 5 | 切表未同步提示 | 切表前檢查佇列，有未上傳項目就提示「目前表單尚有 N 項背景同步中，已安全保留於本機佇列」 |
| 6 | Drive 診斷 | 憑證只顯示存在性與長度；自檢用 `try/finally` 保證清理測試檔 |

---

## 八、已知限制（三支 AI 都必須知道）

1. **`app.js`、`cam.js`、`cloudpick.js`、`drive.js`、`tpl.js`、`assets/gdrive-photo.js` 是壓縮過的單行檔**，需先 beautify 才能閱讀。
2. **`v2/index.html` 引用 `../assets/gdrive*.js`**，`v2` 目錄不是自足的。
3. **Supabase publishable key 寫死在前端**，權限靠 RLS 控制。
4. **沒有 build 流程、沒有 source map**，所有檔案手寫／手動壓縮後直接上傳。
5. **尚未在真實手機 iOS Safari、真實 Supabase 環境、真實 Google 帳號上完整驗證。**

---

## 九、在這個群組裡怎麼下指令

### 標準流程

1. **對 AI 2（Principal Architect）說需求**，用你平常講話的方式就好，例如：
   > 「相機拍完要能直接接著拍同一支樁，不要跳出去。」

2. AI 2 會回你六項規格。你看過沒問題，回一句 **「確認」**。

3. AI 2 把規格交給 AI 1（Webpage Developer），AI 1 動手寫碼、部署、回報 commit。

4. AI 1 交付後，AI 3（Bug Analysis Agent）自動接手檢查，輸出問題清單。

5. 你驗收。

### 直接找某一支 AI 的時候

| 你想做什麼 | @ 誰 |
|---|---|
| 我有一個想法，還不知道怎麼做 | @Principal Architect |
| 規格已確認，開始寫 | @Webpage Developer |
| 這個功能壞了 / 幫我檢查剛改的東西 | @Bug Analysis Agent |
| 我要看目前版本狀態 | @Super Agent（我） |

### 一句話快速下單（跳過 AI 2 的情況）

如果需求非常明確（例如「把版號改成 20261211a」），可以直接 @Webpage Developer，但仍要附上：
- 本次要修改的檔案
- 本次唯一目標
- 預期行為

---

## 十、文件維護

- 本文件變更需經使用者確認
- 每次 V2 版號更新，同步更新「二、網站與 repo」的版號與「七、已完成修補」
- 對應 repo 路徑：`v2/GROUP-CONTEXT.md`
