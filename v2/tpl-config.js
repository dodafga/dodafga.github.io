/* v2/tpl-config.js — 常用檢驗項目範本（純資料檔，無副作用）
 * 規格：SPEC-20261218a 附錄 C4.1
 * 新增工項只需在 templates 加一組，不改程式碼。
 */
window.V2_TPL_CONFIG = {
  version: "20261218a",
  templates: {
    "預壘樁": [
      { item: "樁徑", spec: "60cm(±2cm)", rule: { target: 60, tol: 2, unit: "cm", mode: "range" } },
      { item: "鋼筋籠搭接長度", spec: ">=64cm", rule: { target: 64, tol: 0, unit: "cm", mode: "min" } },
      { item: "樁頂高程", spec: "EL +2.50m(±3cm)", rule: { target: 2.50, tol: 0.03, unit: "m", mode: "range" } }
    ],
    "鋼筋模板及牆身鋼筋": [
      { item: "鋼筋間距", spec: "15cm(±1cm)", rule: { target: 15, tol: 1, unit: "cm", mode: "range" } },
      { item: "保護層厚度", spec: ">=5cm", rule: { target: 5, tol: 0, unit: "cm", mode: "min" } },
      { item: "模板垂直度", spec: "<=0.5cm", rule: { target: 0.5, tol: 0, unit: "cm", mode: "max" } }
    ],
    "混凝土澆置": [
      { item: "坍度", spec: "12cm(±2cm)", rule: { target: 12, tol: 2, unit: "cm", mode: "range" } },
      { item: "混凝土溫度", spec: "<=32°C", rule: { target: 32, tol: 0, unit: "°C", mode: "max" } },
      { item: "澆置厚度", spec: ">=20cm", rule: { target: 20, tol: 0, unit: "cm", mode: "min" } }
    ],
    "回填夯實": [
      { item: "夯實度", spec: ">=95%", rule: { target: 95, tol: 0, unit: "%", mode: "min" } },
      { item: "分層厚度", spec: "<=30cm", rule: { target: 30, tol: 0, unit: "cm", mode: "max" } }
    ]
  }
};
