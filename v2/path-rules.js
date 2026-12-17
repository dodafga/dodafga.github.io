/* 自動產生，請勿手改：來源 shared/path-rules.json（執行 tools/sync_path_rules.py） */
(function(global){"use strict";
var RULES={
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
};
function norm(s){return String(s==null?"":s).trim().replace(/\s+/g," ");}
function normDate(s){s=String(s==null?"":s).trim();if(!s)return "";var m=/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);if(m)return m[1]+("0"+m[2]).slice(-2)+("0"+m[3]).slice(-2);m=/^(\d{4})(\d{2})(\d{2})$/.exec(s);return m?m[1]+m[2]+m[3]:"";}
function folderComponents(o){o=o||{};var p=norm(o.projectName)||RULES.unnamedProject,c=norm(o.category)||RULES.uncategorized,s=norm(o.subitem)||RULES.uncategorized,d=normDate(o.date)||RULES.unfiledFolder;return [p,c,s,d];}
function folderPathText(o){return folderComponents(o).join(" / ");}
function projects(){return RULES.projects.map(function(p){return p.name;});}
function subitems(project){var hit=null;RULES.projects.forEach(function(p){if(p.name===norm(project))hit=p;});var out=(hit?hit.subitems:RULES.subitems).slice();RULES.subitems.forEach(function(s){out.indexOf(s)<0&&out.push(s);});return out;}
function categories(){return RULES.categories.slice();}
global.V2PATHRULES={rules:RULES,norm:norm,normDate:normDate,folderComponents:folderComponents,folderPathText:folderPathText,projects:projects,subitems:subitems,categories:categories};
})(typeof window!=="undefined"?window:this);
