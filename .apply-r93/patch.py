#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""r93 patch: pile/check-input overwrite protection (v2)"""
import io, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
changed = []

def patch(rel, pairs):
    p = os.path.join(ROOT, rel)
    t = io.open(p, encoding='utf-8').read()
    orig = t
    for old, new in pairs:
        if old not in t:
            print('MISS', rel, '|', old[:70].replace('\n', ' '))
            continue
        if t.count(old) != 1:
            print('AMBIG', rel, t.count(old), '|', old[:60])
            continue
        t = t.replace(old, new)
        print('OK  ', rel, '|', old[:60].replace('\n', ' '))
    if t != orig:
        io.open(p, 'w', encoding='utf-8', newline='').write(t)
        changed.append(rel)

# ---------- 1. supabase-sync.js ----------
patch('assets/supabase-sync.js', [
    ('"inspection-pile-rename-snapshot","build-snapshot-local"',
     '"inspection-pile-rename-snapshot","inspection-pile-measure-v1.bak","inspection-pile-measure-v1.corrupt","build-snapshot-local"'),
    ('function _isPM(k){return /pile-measure/i.test(String(k||""))}',
     'function _isPM(k){return /pile-measure/i.test(String(k||""))}function _isCI(k){return /check-input/i.test(String(k||""))}'),
    ('else if(_isPM(o.key)){var la=_arr(s),ra=_arr(u);if(la&&ra&&ra.length<la.length){var mg=_mergePM(la,ra);if(mg.length>ra.length){try{m(o.key,JSON.stringify(mg))}catch(e){}r.push(o.key)}else if(m(o.key,u))n.push(o.key)}else if(m(o.key,u))n.push(o.key)}else if(m(o.key,u))n.push(o.key)',
     'else if(_isPM(o.key)||_isCI(o.key)){var la=_arr(s),ra=_arr(u);if(la&&ra&&ra.length<la.length){var mg=_mergePM(la,ra);if(mg.length>ra.length){try{m(o.key,JSON.stringify(mg))}catch(e){}r.push(o.key)}else if(m(o.key,u))n.push(o.key)}else if(m(o.key,u))n.push(o.key)}else if(m(o.key,u))n.push(o.key)'),
    ('if(null!=a&&_isPM(e[n])){try{var la=_arr(a);if(la){var ca=x["__cloud_"+e[n]];if(ca&&ca.length>la.length){var mg=_mergePM(ca,la);if(mg.length>la.length){a=JSON.stringify(mg);m(e[n],a)}}}}catch(err){}}',
     'if(null!=a&&(_isPM(e[n])||_isCI(e[n]))){try{var la=_arr(a);if(la){var ca=x["__cloud_"+e[n]];if(ca&&ca.length>la.length){var mg=_mergePM(ca,la);if(mg.length>la.length){a=JSON.stringify(mg);m(e[n],a)}}}}catch(err){}}'),
])

# ---------- 2. records-merge.js ----------
patch('assets/records-merge.js', [
    ('function readPM(){try{var raw=localStorage.getItem(PM_KEY);if(!raw)return[];var a=JSON.parse(raw);return Array.isArray(a)?a:[]}catch(e){return[]}}',
     'function readPM(){var main=null;try{var raw=localStorage.getItem(PM_KEY)||"";if(raw){var a=JSON.parse(raw);main=Array.isArray(a)?a:null}}catch(e){}var cands=[PM_KEY+".bak",PM_KEY+".corrupt"];try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&k!==PM_KEY&&k!==PM_KEY+".bak"&&k!==PM_KEY+".corrupt"&&/pile/i.test(k))cands.push(k)}}catch(e){}function fl(m){var n=0;if(m&&typeof m==="object")for(var q in m)if(m.hasOwnProperty(q)&&m[q]!=null&&String(m[q])!=="")n++;return n}var idx={},order=[];function add(list){if(!Array.isArray(list))return;for(var j=0;j<list.length;j++){var r=list[j];if(!r||!r.pile)continue;var kk=String(r.date||"")+"|"+String(r.pile||"");if(!idx[kk]){idx[kk]=r;order.push(kk)}else if(fl(r.m)>fl(idx[kk].m)){idx[kk]=r}}}add(main);for(var c=0;c<cands.length;c++){try{var rr=localStorage.getItem(cands[c])||"";if(rr)add(JSON.parse(rr))}catch(e){}}var merged=order.map(function(kk){return idx[kk]});if(!merged.length)return main||[];if(!main||merged.length>main.length){try{localStorage.setItem(PM_KEY,JSON.stringify(merged))}catch(e){}}return merged}'),
])

# ---------- 3. daily-flow.js ----------
patch('assets/daily-flow.js', [
    ('if(touched.measure)try{localStorage.setItem(PM.KEY,JSON.stringify(keep))}catch(e){}',
     'if(touched.measure)try{if(PM.save)PM.save(keep);else localStorage.setItem(PM.KEY,JSON.stringify(keep))}catch(e){}'),
])

# ---------- 4. cloud-db.js ----------
patch('assets/cloud-db.js', [
    ("if (Array.isArray(d.pile) && write(K.pile, d.pile)) { out.pile = d.pile.length; wrote = true; }",
     "if (Array.isArray(d.pile)) {\n      var curPile = arr(readJSON(K.pile, []));\n      if (curPile.length > d.pile.length) {\n        var idxP = {}, ordP = [];\n        function addP(list) { (list || []).forEach(function (r) { if (!r || !r.pile) return; var kk = String(r.date || '') + '|' + String(r.pile || ''); if (!idxP[kk]) { idxP[kk] = r; ordP.push(kk); } }); }\n        addP(curPile); addP(d.pile);\n        var mergedP = ordP.map(function (kk) { return idxP[kk]; });\n        if (write(K.pile, mergedP)) { out.pile = mergedP.length; wrote = true; }\n      } else if (write(K.pile, d.pile)) { out.pile = d.pile.length; wrote = true; }\n    }"),
])

# ---------- 5. check-input.js ----------
patch('assets/check-input.js', [
    ("""      inp.addEventListener('change', function () {
        var list = rows();
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === r.id) {
            list[i][field] = num(this.value);
            break;
          }
        }
        if (saveRows(list)) toast('\u5df2\u66f4\u65b0 ' + r.pile + ' \u7684 ' + (field === 'el' ? 'EL \u503c' : '\u5b54\u5f91'));
      });""",
     """      var commit = function () {
        var list = rows();
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === r.id) {
            list[i][field] = num(this.value);
            break;
          }
        }
        if (saveRows(list)) toast('\u5df2\u66f4\u65b0 ' + r.pile + ' \u7684 ' + (field === 'el' ? 'EL \u503c' : '\u5b54\u5f91'));
      };
      inp.addEventListener('input', function () {
        clearTimeout(inp.__ciT);
        var self = this;
        inp.__ciT = setTimeout(function () { commit.call(self); }, 500);
      });
      inp.addEventListener('change', commit);"""),
    ("""    dateEl.addEventListener('change', function () {
      autoReconcile();
      fillFromPile();
    });""",
     """    dateEl.addEventListener('change', function () {
      autoReconcile();
      if (!elEl.dataset.manual && !diaEl.dataset.manual) fillFromPile();
    });"""),
    ("""    pierEl.addEventListener('change', function () {
      pileEl.value = '';
      refreshPile();
      fillFromPile();
    });""",
     """    pierEl.addEventListener('change', function () {
      pileEl.value = '';
      refreshPile();
      if (!elEl.dataset.manual && !diaEl.dataset.manual) fillFromPile();
    });"""),
])

# ---------- 6. version bump ----------
patch('drive/index.html', [
    ('supabase-sync.js?v=20261127c', 'supabase-sync.js?v=20261201i'),
    ('daily-flow.js?v=20261129c', 'daily-flow.js?v=20261201i'),
    ('<script src="../assets/cloud-db.js"></script>', '<script src="../assets/cloud-db.js?v=20261201i"></script>'),
])
patch('assets/drive-layout.js', [
    ('check-input.js?v=20261201h', 'check-input.js?v=20261201i'),
])

print('\nCHANGED:', changed)
if not changed:
    print('nothing to do')
    sys.exit(0)
