// 自動產生，請勿手改：來源 shared/path-rules.json（執行 tools/sync_path_rules.py）
export const PATH_RULES = {
  "version": 1,
  "rootFolder": "TimeCamera",
  "categories": [
    "查驗",
    "施工"
  ],
  "defaultCategory": "查驗",
  "dateFolderFormat": "yyyyMMdd",
  "unfiledFolder": "未歸檔",
  "unnamedProject": "未命名工程",
  "uncategorized": "未分類",
  "projects": [
    {
      "name": "布袋商港聯外道路新闢工程",
      "subitems": [
        "預壘樁",
        "鋼筋模板及牆身鋼筋",
        "混凝土澆置",
        "回填夯實"
      ]
    },
    {
      "name": "義力營造",
      "subitems": [
        "預壘樁",
        "鋼筋模板及牆身鋼筋",
        "混凝土澆置"
      ]
    }
  ],
  "subitems": [
    "預壘樁",
    "鋼筋模板及牆身鋼筋",
    "混凝土澆置",
    "回填夯實",
    "材料進場",
    "缺失修繕"
  ]
} as const;
export function normSegName(s: string): string { return String(s ?? "").trim().replace(/\s+/g, " "); }
export function dateFolderOf(iso: string): string { const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(String(iso || "").trim()); if (m) return m[1] + String(m[2]).padStart(2, "0") + String(m[3]).padStart(2, "0"); const n = /^(\d{4})(\d{2})(\d{2})$/.exec(String(iso || "").trim()); return n ? n[1] + n[2] + n[3] : ""; }
export function folderComponentsOf(o: { projectName?: string; category?: string; subitem?: string; date?: string }): string[] {
  return [normSegName(o.projectName || "") || PATH_RULES.unnamedProject, normSegName(o.category || "") || PATH_RULES.uncategorized, normSegName(o.subitem || "") || PATH_RULES.uncategorized, dateFolderOf(o.date || "") || PATH_RULES.unfiledFolder];
}
