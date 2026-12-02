/* 查驗助手 v2 · 相片表「暫存區」
 *
 * 需求：選照片／拍照 → 先進暫存區（可檢視、可刪除、可確認）→ 按「送到相片表」才進相片表清單。
 *
 * 做法（完全不改原版 make/ 任何一行）：
 *   1. 在 document 的 capture 階段攔截 #fileInput 的 change 與 #drop 的 drop，
 *      阻止原版 make.js 的 addFiles() 直接吃檔。
 *   2. 把檔案收進自建的暫存區（縮圖、張數、單張移除、清空）。
 *   3. 使用者按「送到相片表」時，用 DataTransfer 把確認過的檔案塞回 #fileInput，
 *      再以 bypass 旗標放行一次 change 事件 —— 於是原版 addFiles() 照原樣執行，
 *      照片進到相片表清單、張數更新、可刪除、可下載，行為與原版完全一致。
 *
 * 因此「相片表」本身仍是原版那一份，只是前面多了一道暫存區關卡。
 */
(function (global) {
  'use strict';

  var CSS = [
    '.v2stage{margin:14px 0 4px;border:1px solid #d8d2c8;border-radius:10px;background:#fbf9f6;padding:12px 12px 10px;}',
    '.v2stage .v2s-h{display:flex;align-items:center;gap:8px;margin-bottom:8px;}',
    '.v2stage .v2s-h b{font-size:14px;color:#3d3a35;}',
    '.v2stage .v2s-n{font-size:12px;color:#8a8378;background:#efeae2;border-radius:20px;padding:2px 9px;}',
    '.v2stage .v2s-tip{font-size:12px;color:#8a8378;margin-left:auto;}',
    '.v2stage .v2s-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;}',
    '.v2stage .v2s-item{position:relative;border:1px solid #ddd6cb;border-radius:8px;overflow:hidden;background:#fff;aspect-ratio:1/1;}',
    '.v2stage .v2s-item img{width:100%;height:100%;object-fit:cover;display:block;}',
    '.v2stage .v2s-item .v2s-x{position:absolute;top:3px;right:3px;width:22px;height:22px;border:0;border-radius:50%;background:rgba(0,0,0,.62);color:#fff;font-size:14px;line-height:22px;text-align:center;cursor:pointer;padding:0;}',
    '.v2stage .v2s-item .v2s-nm{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.55);color:#fff;font-size:10px;padding:2px 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.v2stage .v2s-empty{font-size:12px;color:#9a938a;padding:10px 2px;}',
    '.v2stage .v2s-act{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;}',
    '.v2stage .v2s-act button{border:1px solid #c9c1b4;background:#fff;color:#3d3a35;border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer;}',
    '.v2stage .v2s-act button.v2s-send{background:#7A848D;border-color:#7A848D;color:#fff;font-weight:600;}',
    '.v2stage .v2s-act button:disabled{opacity:.45;cursor:not-allowed;}'
  ].join('');

  function install(win) {
    if (!win || win.__v2Stage) return;
    var doc;
    try { doc = win.document; } catch (e) { return; }
    if (!doc) return;

    var input = doc.getElementById('fileInput');
    var drop = doc.getElementById('drop');
    var plist = doc.getElementById('plist');
    if (!input || !drop || !plist) return;
    win.__v2Stage = 1;

    var staged = [];      /* [{file, url}] */
    var bypass = false;

    /* ---- 樣式 ---- */
    var st = doc.createElement('style');
    st.textContent = CSS;
    doc.head.appendChild(st);

    /* ---- 暫存區 UI ---- */
    var box = doc.createElement('div');
    box.className = 'v2stage';
    box.innerHTML =
      '<div class="v2s-h"><b>暫存區</b><span class="v2s-n">0 張</span>' +
      '<span class="v2s-tip">確認後再送到相片表</span></div>' +
      '<div class="v2s-list"></div>' +
      '<div class="v2s-empty">尚未選擇照片。選照片或拍照後會先放在這裡，可先檢視、移除不要的，確認後再送到相片表。</div>' +
      '<div class="v2s-act">' +
      '<button type="button" class="v2s-send" disabled>→ 送到相片表（0）</button>' +
      '<button type="button" class="v2s-clear" disabled>清空暫存</button>' +
      '</div>';
    plist.parentNode.insertBefore(box, plist);

    var listEl = box.querySelector('.v2s-list');
    var cntEl = box.querySelector('.v2s-n');
    var emptyEl = box.querySelector('.v2s-empty');
    var sendBtn = box.querySelector('.v2s-send');
    var clearBtn = box.querySelector('.v2s-clear');

    function render() {
      listEl.innerHTML = '';
      staged.forEach(function (s, i) {
        var d = doc.createElement('div');
        d.className = 'v2s-item';
        var im = doc.createElement('img');
        im.src = s.url;
        im.alt = '';
        var x = doc.createElement('button');
        x.type = 'button';
        x.className = 'v2s-x';
        x.textContent = '×';
        x.title = '從暫存區移除';
        x.addEventListener('click', function () { removeAt(i); });
        var nm = doc.createElement('div');
        nm.className = 'v2s-nm';
        nm.textContent = s.file.name || '照片';
        d.appendChild(im); d.appendChild(x); d.appendChild(nm);
        listEl.appendChild(d);
      });
      var n = staged.length;
      cntEl.textContent = n + ' 張';
      emptyEl.style.display = n ? 'none' : '';
      sendBtn.disabled = !n;
      clearBtn.disabled = !n;
      sendBtn.textContent = '→ 送到相片表（' + n + '）';
    }

    function removeAt(i) {
      var s = staged[i];
      if (!s) return;
      try { win.URL.revokeObjectURL(s.url); } catch (e) { }
      staged.splice(i, 1);
      render();
    }

    function clearAll() {
      staged.forEach(function (s) { try { win.URL.revokeObjectURL(s.url); } catch (e) { } });
      staged = [];
      render();
    }

    function addFiles(files) {
      var arr = Array.prototype.slice.call(files || []).filter(function (f) {
        return /^image\//.test(f.type);
      });
      if (!arr.length) return;
      arr.forEach(function (f) {
        var url;
        try { url = win.URL.createObjectURL(f); } catch (e) { url = ''; }
        staged.push({ file: f, url: url });
      });
      render();
      try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { }
    }

    /* ---- 攔截：檔案選擇 ---- */
    doc.addEventListener('change', function (e) {
      if (bypass) return;
      if (e.target !== input) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      /* 注意：input.files 是 live FileList，清空 value 會一併清掉它，
         因此必須先複製成陣列再清空。 */
      var files = Array.prototype.slice.call(input.files || []);
      input.value = '';
      addFiles(files);
    }, true);

    /* ---- 攔截：拖曳放入 ---- */
    doc.addEventListener('drop', function (e) {
      if (bypass) return;
      var t = e.target;
      if (!t || !(t === drop || (drop.contains && drop.contains(t)))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    }, true);

    /* ---- 送到相片表：把確認過的檔案交回原版 addFiles() ---- */
    sendBtn.addEventListener('click', function () {
      if (!staged.length) return;
      var dt;
      try { dt = new win.DataTransfer(); } catch (e) { dt = null; }
      if (!dt) { alert('此瀏覽器不支援暫存區送出，請直接使用原版上傳'); return; }
      staged.forEach(function (s) { dt.items.add(s.file); });

      bypass = true;
      try {
        input.files = dt.files;
        input.dispatchEvent(new win.Event('change', { bubbles: true }));
      } finally {
        bypass = false;
      }
      clearAll();
    });

    clearBtn.addEventListener('click', function () {
      if (!staged.length) return;
      if (win.confirm('確定要清空暫存區的 ' + staged.length + ' 張照片嗎？')) clearAll();
    });

    render();
  }

  global.V2PhotoStage = { install: install };

  /* 自動掛載：本檔由 make/index.html 直接載入，載入後自行安裝。
     若 DOM 尚未就緒則等 DOMContentLoaded。 */
  function auto() {
    try { install(global); } catch (e) { console.error(e); }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', auto);
  } else {
    auto();
  }
})(window);
