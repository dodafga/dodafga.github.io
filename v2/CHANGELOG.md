# 查驗助手 V2 — 版本備忘錄（CHANGELOG）

> 依 [GOVERNANCE.md](GOVERNANCE.md) 第 5 步：每次更新測通後，用 3 行字總結「這次改了什麼、動了哪支檔案」。
> 版號規則：`YYYYMMDD` + 小寫字母序（同日多版遞增）。版號同時寫在 `index.html` 的 `<span id="verTag">` 與各檔案的 `?v=` 查詢字串。

---

## 20261218c — 版面打掉重練：全新 CSS 設計＋零抖動版面引擎

- **改了什麼**：不再沿用舊版面樣式，新增 `v2/layout.css` 全新設計系統（中性灰底＋白卡＋單一橘色主色、16px 圓角、大觸控目標）；版面切換改由 CSS `body[data-v2-stage]`＋`order` 控制，JS 只標記 `data-v2-stage`／`data-v2-ord`，**不搬動 DOM**；`modTabs.js` 重寫為 3 階段（報驗／查驗／打包）＋頁首 ⚙ 底部設定面板；`modA.js`／`modDim.js`／`modTabs.js` 加入內容簽章（sig）比對，內容未變不重繪，消除畫面抖動（實測 2 秒內 mutation 由 330 次降為 0）；頁面 chips 改為可橫向滑動、header 不再 sticky（改由階段列 sticky），修正 390px 裁切與雙層 sticky 疊影。
- **動了哪些檔案**：新增 `v2/layout.css`；重寫 `v2/modTabs.js`、`v2/modtabs.css`；修改 `v2/modA.js`（modaCard 簽章快取）、`v2/modDim.js`（區塊簽章快取、版號）、`v2/index.html`（版號 20261218c、載入 layout.css）、`v2/CHANGELOG.md`。
- **風險點**：版面顯示完全依賴 `data-v2-stage` 屬性與 `layout.css` 的 `order` 規則，若日後新增區塊未歸類會落在 `order:50` 且不顯示；`modTabs.js` 以 MutationObserver（60ms debounce）補套，需維持在 modA／modC 之前載入。

---

## 20261218b — 版面重做：依流程圖改為 3 階段分頁（報驗／查驗／打包）

- **改了什麼**：取消 5 分頁，改為對應流程圖三階段的 3 分頁（① 報驗＝前一天、② 查驗＝當日、③ 打包＝查驗後），每頁上方加「階段提示條」說明此刻要做什麼；設定（表頭欄位、檢驗項目範本、表識別、資料表結構）移出分頁，改由頁首 ⚙ 開啟，並附「← 返回工作流程」。主要功能（打卡、實測尺寸紅綠燈、一鍵 PNG、匯出 ZIP、鎖定歸檔、抓圖）一律不變。
- **動了哪些檔案**：修改 `v2/modTabs.js`（3 分頁＋⚙ 設定模式＋區塊歸類與排序）、`v2/modDim.js`（區塊標記改 `t2`、版號）、`v2/modtabs.css`（分頁副標、⚙、階段提示條樣式）、`v2/index.html`（版號 20261218b）、`v2/CHANGELOG.md`。
- **風險點**：分頁歸類依 DOM 特徵（id／subcard 標題）判定，若日後新增區塊標題含「表頭／請驗／第二層」等字樣會被歸到對應分頁；`modTabs.js` 以 600ms 週期補套一次，避免 modA／modC 重插區塊後漏套。

---

## 20261218a — 分頁架構、區塊順序調整與四項防呆升級（SPEC-20261218a）

- **改了什麼**：新增 5 分頁（P1 記錄表／P2 請驗／P3 查驗／P4 打包／P5 設定）與區塊重排；資料結構擴充 `header.status/formCode/officialNo/scheduledTime`、`record.dimensions[]/inspectors[]/overallResult`、`photo.takenDate`（只補不刪）；新增 03 自主檢查表、ZIP 內含請驗單 PNG；新增一鍵轉 PNG／分享、實測尺寸範本與紅綠燈、佇列 taskId 去重與退避、AbortController 取消前次查詢、打包壓縮與 revokeObjectURL。
- **動了哪些檔案**：新增 `v2/modTabs.js`、`v2/modDim.js`、`v2/modPng.js`、`v2/tpl-config.js`、`v2/modtabs.css`、`v2/assets/html2canvas.min.js`；修改 `v2/robust.js`、`v2/modC.js`、`v2/index.html`（版本字串）。
- **風險點**：`inspectors` 由字串改陣列，所有讀取點改走 `V2DATA.inspectors()`；舊資料由 `normDB` 逐筆 try/catch 補值，不寫回 localStorage。
- **上線（2026-12-18）**：已部署至 GitHub Pages `main`；390px 寬度分頁列第 5 顆（設定）已確認不再裁切（`@media (max-width:420px)` 將 `.v2-tab-tx` 縮為 10px，320～414px 實測皆完整顯示）。

---

## 20261210a — 六項漏洞修補 + 三個模組優化

- **改了什麼**：修補競態與切表污染、Object URL 記憶體洩漏、離線佇列冪等與指數退避、範本表頭／單列分層、切表未同步提示、Drive 自檢殘留清理；新增模組 A（預排編號＋一鍵打卡＋連拍雙按鈕＋快捷 caption）、模組 B（抓圖隔離與防重複徽章）、模組 C（三合一表單套版）。
- **動了哪支檔案**：新增 `v2/fix6.js`、`v2/modA.js`、`v2/modC.js`、`v2/modui.css`；修改 `v2/index.html`（載入新檔與版號）。
- **風險點**：`fix6.js` 以 overlay 攔截 `V2ROBUST.enqueue`／`updateSyncBadge`／`compressDataUrl`，若主檔簽名不同會靜默不生效（有 try/catch 保護，不會弄壞網站）。

---

## 20261209d — 雲端抓圖「已用於第 N 列」防重複徽章

- **改了什麼**：`cloudpick.js` 候選縮圖上顯示「已用於第 N 列（PLAT-X）· 槽位 M」徽章，避免同一張照片重複貼到多列；抓圖面板預設鎖定當前 `sheetId`，不跨表。
- **動了哪支檔案**：`v2/cloudpick.js`、`v2/cloudpick.css`、`v2/index.html`（版號）。
- **風險點**：徽章依賴 `v2-sheets-v1` 內既有 `photos[]` 的 `inspectNo` 比對，若舊資料缺 `inspectNo` 則不顯示徽章（不影響抓圖）。

---

## 早期版號（僅記錄，內容待補）

以下版號由 `v2/index.html` 的 `?v=` 查詢字串與 `verTag` 反推，**尚未逐版補上 3 行摘要**，待後續回填：

| 版號 | 出現於 |
|---|---|
| 20261208h | `../assets/gdrive.js` |
| 20261208g | `../assets/gdrive-token.js` |
| 20261208j | `v2/drivecheck.js` |
| 20261208e | `v2/tplgen.js` |
| 20261208d | `v2/sync.js` |
| 20261208c | `v2/cloud.js`、`../assets/gdrive-photo.js` |
| 20261205j | `v2/zoomlock.js`、`v2/camfs.css` |
| 20261204n | `v2/tpl.js`、`v2/zip.js` |
| 20261010a | `v2/cloudpick.css` |

---

## 撰寫格式（下次照這個寫）

```
## YYYYMMDDx — 一句話標題

- **改了什麼**：……
- **動了哪支檔案**：……
- **風險點**：……
```
