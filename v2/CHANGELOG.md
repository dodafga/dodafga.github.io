# 查驗助手 V2 — 版本備忘錄（CHANGELOG）

> 依 [GOVERNANCE.md](GOVERNANCE.md) 第 5 步：每次更新測通後，用 3 行字總結「這次改了什麼、動了哪支檔案」。
> 版號規則：`YYYYMMDD` + 小寫字母序（同日多版遞增）。版號同時寫在 `index.html` 的 `<span id="verTag">` 與各檔案的 `?v=` 查詢字串。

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
