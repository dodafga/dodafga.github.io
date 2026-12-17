#!/usr/bin/env python3
"""由 shared/path-rules.json 產生前端與後端共用的路徑規則檔。
python3 tools/sync_path_rules.py [--check]
"""
import json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "shared" / "path-rules.json"
JS_OUT = ROOT / "v2" / "path-rules.js"
TS_OUT = ROOT / "supabase" / "functions" / "_shared" / "path-rules.ts"

def build():
    data = json.loads(SRC.read_text(encoding="utf-8"))
    js = ("/* 自動產生，請勿手改：來源 shared/path-rules.json（執行 tools/sync_path_rules.py） */\n"
          "(function(global){\"use strict\";\n"
          "var RULES=" + json.dumps(data, ensure_ascii=False, indent=2) + ";\n"
          "function norm(s){return String(s==null?\"\":s).trim().replace(/\\s+/g,\" \");}\n"
          "function normDate(s){s=String(s==null?\"\":s).trim();if(!s)return \"\";var m=/^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})$/.exec(s);if(m)return m[1]+(\"0\"+m[2]).slice(-2)+(\"0\"+m[3]).slice(-2);m=/^(\\d{4})(\\d{2})(\\d{2})$/.exec(s);return m?m[1]+m[2]+m[3]:\"\";}\n"
          "function folderComponents(o){o=o||{};var p=norm(o.projectName)||RULES.unnamedProject,c=norm(o.category)||RULES.uncategorized,s=norm(o.subitem)||RULES.uncategorized,d=normDate(o.date)||RULES.unfiledFolder;return [p,c,s,d];}\n"
          "function folderPathText(o){return folderComponents(o).join(\" / \");}\n"
          "function projects(){return RULES.projects.map(function(p){return p.name;});}\n"
          "function subitems(project){var hit=null;RULES.projects.forEach(function(p){if(p.name===norm(project))hit=p;});var out=(hit?hit.subitems:RULES.subitems).slice();RULES.subitems.forEach(function(s){out.indexOf(s)<0&&out.push(s);});return out;}\n"
          "function categories(){return RULES.categories.slice();}\n"
          "global.V2PATHRULES={rules:RULES,norm:norm,normDate:normDate,folderComponents:folderComponents,folderPathText:folderPathText,projects:projects,subitems:subitems,categories:categories};\n"
          "})(typeof window!==\"undefined\"?window:this);\n")
    ts = ("// 自動產生，請勿手改：來源 shared/path-rules.json（執行 tools/sync_path_rules.py）\n"
          "export const PATH_RULES = " + json.dumps(data, ensure_ascii=False, indent=2) + " as const;\n"
          "export function normSegName(s: string): string { return String(s ?? \"\").trim().replace(/\\s+/g, \" \"); }\n"
          "export function dateFolderOf(iso: string): string { const m = /^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})$/.exec(String(iso || \"\").trim()); if (m) return m[1] + String(m[2]).padStart(2, \"0\") + String(m[3]).padStart(2, \"0\"); const n = /^(\\d{4})(\\d{2})(\\d{2})$/.exec(String(iso || \"\").trim()); return n ? n[1] + n[2] + n[3] : \"\"; }\n"
          "export function folderComponentsOf(o: { projectName?: string; category?: string; subitem?: string; date?: string }): string[] {\n"
          "  return [normSegName(o.projectName || \"\") || PATH_RULES.unnamedProject, normSegName(o.category || \"\") || PATH_RULES.uncategorized, normSegName(o.subitem || \"\") || PATH_RULES.uncategorized, dateFolderOf(o.date || \"\") || PATH_RULES.unfiledFolder];\n"
          "}\n")
    return js, ts

def main():
    js, ts = build()
    if "--check" in sys.argv:
        ok = JS_OUT.exists() and JS_OUT.read_text(encoding="utf-8") == js and TS_OUT.exists() and TS_OUT.read_text(encoding="utf-8") == ts
        print("path-rules in sync" if ok else "path-rules OUT OF SYNC — run tools/sync_path_rules.py")
        sys.exit(0 if ok else 1)
    JS_OUT.write_text(js, encoding="utf-8")
    TS_OUT.write_text(ts, encoding="utf-8")
    print("wrote", JS_OUT.relative_to(ROOT), TS_OUT.relative_to(ROOT))

if __name__ == "__main__":
    main()
