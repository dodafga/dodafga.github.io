// scripts/fix-appjs-paren.js
// 一次性修補：移除 v2/app.js 中多餘的右括號（commit e21090d 造成語法錯誤、主頁空白）
// 目標： E()} + 5 個 ) + ;var e2=j();  →  E()} + 4 個 ) + ;var e2=j();
const fs = require("fs");
const p = "v2/app.js";
const s = fs.readFileSync(p, "utf8");
const BAD = /E\(\)\}\){5,};var e2=j\(\);/;
const GOOD = "E()}" + "))))" + ";var e2=j();";
if (!BAD.test(s)) {
  console.log("NO_CHANGE_NEEDED");
  process.exit(0);
}
const out = s.replace(BAD, GOOD);
fs.writeFileSync(p, out);
console.log("bytes: " + s.length + " -> " + out.length);
