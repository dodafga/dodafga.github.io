# 查驗助手 V2 — 系統架構（ARCHITECTURE）

> 本文件描述 `v2/` 目錄的模組邊界、資料流、本機儲存鍵名，以及 Supabase 與 Google Drive 的串接方式。
> 修改程式碼前請先讀本文件與 [GOVERNANCE.md](GOVERNANCE.md)。

---

## 一、整體架構：三層 + 兩個外部服務

```
┌─────────────────────────────────────────────────────────────┐
│ 第 1 層  UI 與應用邏輯                                        │
│   index.html / app.js / app.css                              │
│   cam.js / camfs.css / campend.js / zoomlock.js              │
│   cloudpick.js / cloudpick.css / drivecheck.js               │
│   modA.js / modC.js / modui.css                              │
├─────────────────────────────────────────────────────────────┤
│ 第 2 層  本機儲存（離線完全可用）                              │
│   localStorage（7 個鍵） + IndexedDB（2 個 DB）               │
├─────────────────────────────────────────────────────────────┤
│ 第 3 層  同步與穩健層（overlay 攔截）                          │
│   sync.js / cloud.js / robust.js / robust7.js / robustboot.js │
│   fix6.js                                                    │
└───────────────┬─────────────────────────┬───────────────────┘
                │                         │
        ┌───────▼────────┐        ┌───────▼────────┐
        │   Supabase     │        │  Google Drive  │
        │  (資料 + 照片)  │        │  (照片歸檔)     │
        └────────────────┘        └────────────────┘
```

### 核心設計：本機優先（local-first）

所有操作**先寫本機、畫面立刻更新**，雲端是非同步補推。斷網時功能完全可用，恢復連線後由佇列補送。

---

## 二、模組邊界（禁止擅自合併或重命名）

| 模組 | 檔案 | 職責 |
|---|---|---|
| **主頁與狀態** | `index.html`、`app.js`、`app.css` | 唯一入口；資料模型、渲染、事件、計算式引擎、範本套用 |
| **相機與待傳暫存** | `cam.js`、`camfs.css`、`campend.js`、`zoomlock.js` | App 內建全螢幕相機、拍照後上傳狀態補丁、縮放鎖定 |
| **雲端抓圖與防重複** | `cloud.js`、`cloudpick.js`、`cloudpick.css` | Supabase 後端、候選照片面板、「已用於第 N 列」徽章 |
| **離線同步與容錯** | `sync.js`、`robust.js`、`robust7.js`、`robustboot.js` | 墓碑 + LWW 同步、正規化與全域錯誤、七項穩健性補強、佇列接 Drive 與退避重試 |
| **Drive 連線與診斷** | `drive.js`、`drivecheck.js`、`assets/gdrive*.js` | Drive 上傳層、連線自檢面板、OAuth token 與照片 API |
| **正式表單套版與打包** | `tpl.js`、`tplgen.js`、`zip.js` | 三份範本（gzip+base64 內嵌）、表單生成、ZIP 打包 |
| **漏洞修補層** | `fix6.js` | 競態守衛、Object URL 集中管理、佇列冪等與退避、切表提示、憑證遮蔽 |
| **模組 A／C** | `modA.js`、`modC.js`、`modui.css` | 現場記錄動線（預排編號／一鍵打卡／連拍）、三合一表單套版 |

### 為什麼用 overlay 而不是改主檔

`app.js`（66 KB）與 `cam.js`（52 KB）都是**已壓縮的單行檔**，直接改風險高。所以後期強化全部採「執行期攔截」：

| 檔案 | 攔截什麼 |
|---|---|
| `sync.js` | `Storage.prototype.getItem/setItem` → 墓碑過濾、差異比對 |
| `cloud.js` | `Storage.prototype.setItem` → 500ms debounce 推雲端 |
| `robust.js` | `Storage.prototype` + `window.onerror` → 正規化、全域錯誤 |
| `campend.js` | `CAM` 渲染結果 → `MutationObserver` 補上傳狀態 |
| `robust7.js` | `V2CLOUDPICK.closePanel` + 切表事件 → 清理與確認 |
| `fix6.js` | `fetch`（cloud-photos）、`URL.createObjectURL`、`V2ROBUST.enqueue`、`V2ROBUSTBOOT` |

**好處**：主檔完全不用動，任何一層出問題都可以單獨移除。

---

## 三、載入順序（index.html）

順序有依賴關係，**不可任意調換**：

```
zoomlock.js → robust.js
  ↓
../assets/gdrive.js → gdrive-token.js → gdrive-photo.js
  ↓
drive.js → drivecheck.js → cloud.js → cloudpick.js
  ↓
zip.js → tpl.js → tplgen.js → sync.js
  ↓
app.js → cam.js → campend.js
  ↓
robustboot.js → robust7.js → fix6.js → modA.js → modC.js
```

- `robust.js` 必須最先（其他層都依賴它的正規化）
- `app.js` 必須在 `sync.js` 之後（sync 要攔截 app 的寫入）
- `fix6.js`／`modA.js`／`modC.js` 必須最後（要攔截前面所有層）

---

## 四、資料流

### 4.1 寫入（打卡／填值）

```
使用者操作
  → app.js 更新記憶體中的 sheet 物件
  → localStorage.setItem('v2-sheets-v1', JSON)
      ├─ sync.js 攔截：比對差異、寫墓碑、更新 v2-cloud-meta-v1
      └─ cloud.js 攔截：500ms debounce → 推 Supabase v2_state
  → 畫面立即更新（不等雲端）
```

### 4.2 拍照

```
cam.js 開鏡頭 → 拍照
  → 壓縮至長邊 1600px / JPEG 0.82
  → Blob 寫入 IndexedDB（v2cam-db / v2blobs）
  → localStorage 只留 blobId 與中繼資料
  → 推入 sync 佇列（v2-sync-queue-v1）
      → 上傳 Supabase Storage（bucket v2-photos）
      → 上傳 Google Drive（查驗助手/V2/...）
```

### 4.3 讀取（換裝置）

```
開頁 → cloud.js 從 Supabase v2_state 取回
  → LWW 比較（v2-cloud-meta-v1 vs 雲端 updated_at）
  → 較新者勝出 → 寫回 localStorage → app.js 重繪
```

---

## 五、本機儲存鍵名

### localStorage（7 個）

| 鍵名 | 用途 |
|---|---|
| `v2-sheets-v1` | **全部紀錄表資料**（主要資料，含 `header`／`records`／`photos`） |
| `v2-cloud-meta-v1` | 本機最後修改時間（LWW 比較用） |
| `v2-sync-queue-v1` | 待同步佇列（每筆含 `taskId`） |
| `v2-sync-migrated-v1` | 墓碑遷移旗標 |
| `v2-sync-meta-v1` | 同步中繼資訊 |
| `v2-drive-folders-v1` | Drive 資料夾 ID 快取 |
| `v2-photos` | 照片清單快取 |

### IndexedDB（2 個）

| DB | Store | 用途 |
|---|---|---|
| `v2cam-db` | `photos` | 相機原始照片 Blob |
| `v2blobs` | `blobs` | 壓縮後照片 Blob（localStorage 只留 `blobId`） |

> **為什麼照片不放 localStorage**：localStorage 上限約 5 MB，且同步 API 會阻塞主執行緒。照片一律走 IndexedDB。

---

## 六、Supabase 串接

### 資料表

| 表 | 型別 | 用途 |
|---|---|---|
| `v2_state` | key/value `jsonb` | 紀錄表資料，LWW 衝突策略 |
| `v2_photos` | 中繼資料 | 照片索引（`sheetId`、`inspectNo`、`photoId`、`path`） |

### Storage

- Bucket：`v2-photos`
- 路徑：`{sheetId}/{inspectNo}/{photoId}.jpg`

### Edge Functions

| Function | 用途 |
|---|---|
| `photos-upload` | 照片上傳（含壓縮後寫入） |
| `cloud-photos` | 候選照片清單查詢（**競態守衛的重點**） |
| `drive-token` | 取得 Drive OAuth token |
| `diag` | 診斷 |

> ⚠️ **publishable key 寫死在前端**（`cloud.js`、`drive.js`、`cloudpick.js` 各一份）。這是設計取捨——publishable key 本就可公開，但細部權限必須在 Supabase 端用 **RLS** 控制。

---

## 七、Google Drive 串接

### 歸檔路徑

```
查驗助手/V2/{sheetId}_{表頭工項}/{查驗編號}/{查驗編號}_{序號}.jpg
```

**日期只放在檔名，不放在資料夾**——這是跨日施工／隔天補拍不會漏抓的關鍵設計。

### 認證

- `assets/gdrive-token.js` 向 Edge Function `drive-token` 取得 access token
- `assets/gdrive.js` 封裝 Drive REST API（建立資料夾、上傳、列出、刪除）
- `assets/gdrive-photo.js` 照片專用 API
- `drivecheck.js` 提供自檢面板：**只顯示憑證存在性與字元長度**，不印出 token

### 自檢清理

含上傳的完整自檢必須包在 `try...finally`，確保無論成功或失敗都呼叫刪除 API 清理測試檔（`fix6.js` 的 `uploadOne(…, {diag:true})`）。

---

## 八、正式表單（三份文件）

| 文件 | 格式 | 結構 |
|---|---|---|
| F-24-19 工程施工中請驗單 | .docx | 單頁批次彙整，串接所有勾選編號（同前綴簡寫 `PLAT-7、9、2、4、6、8`），日期民國格式 `115年12月4日10時30分` |
| 查驗單附件 | .xlsx | 按勾選編號逐列展開（1 編號 = 1 列），8 欄位 |
| 施工查驗照片記錄表 | .docx | A4 直式，每頁固定 3 格，每頁重複完整表頭，日期民國點格式 `115.12.04` |

三份由 `modC.js` 生成、`zip.js` 打包成一個 ZIP 下載。

### 資料模型分層（不可破壞）

```
header（表頭共用層）      工程名稱、工項、承包商、監造單位…
  └─ records[]（單列層）  查驗編號、時間、人員、照片、selected
```

匯出時表頭只印一次，`records[]` 逐列展開。**若把兩層混在一起，匯出會無法正確串接編號與民國年格式。**

---

## 九、穩健性機制（七項）

| # | 機制 | 檔案 |
|---|---|---|
| 1 | 儲存正規化（舊資料相容） | `robust.js` |
| 2 | 全域錯誤攔截 | `robust.js` |
| 3 | 墓碑 + LWW 同步 | `sync.js` |
| 4 | 佇列接 Drive、退避重試 | `robustboot.js` |
| 5 | 相機面板清理與確認 | `robust7.js` |
| 6 | 競態守衛（requestId + AbortController） | `fix6.js` |
| 7 | Object URL 集中管理與釋放 | `fix6.js` |

---

## 十、已知限制

1. **`app.js`、`cam.js`、`cloudpick.js`、`drive.js`、`tpl.js`、`assets/gdrive-photo.js` 是壓縮過的單行檔**，無法直接閱讀，需先 beautify。
2. **`v2/` 不是自足的**：`index.html` 引用 `../assets/gdrive*.js`。若要獨立執行，需把那三行改成 `assets/gdrive*.js`。
3. **沒有 build 流程**：所有檔案都是手寫／手動壓縮後直接上傳，沒有 bundler、沒有 source map。
4. **版號靠 `?v=` 手動更新**：改檔後必須同步改 `index.html` 的 `?v=` 與 `verTag`，否則瀏覽器會用快取。
