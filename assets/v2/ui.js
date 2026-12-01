/* 查驗助手 v2 · UI 小工具 */
(function (global) {
  'use strict';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'html') n.innerHTML = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else if (k === 'dataset') Object.keys(v).forEach(function (d) { n.dataset[d] = v[d]; });
        else n.setAttribute(k, v);
      });
    }
    (kids || []).forEach(function (c) {
      if (c == null) return;
      n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }

  var toastBox = null;
  function toast(msg, kind, ms) {
    if (!toastBox) {
      toastBox = el('div', { id: 'toasts' });
      document.body.appendChild(toastBox);
    }
    var ic = kind === 'bad' ? '⚠' : kind === 'warn' ? '!' : kind === 'ok' ? '✓' : 'i';
    var t = el('div', { class: 'toast ' + (kind || '') }, [
      el('span', { class: 't-ic', text: ic }),
      el('span', { text: String(msg == null ? '' : msg) })
    ]);
    toastBox.appendChild(t);
    setTimeout(function () {
      t.style.transition = 'opacity .25s';
      t.style.opacity = '0';
      setTimeout(function () { t.remove(); }, 260);
    }, ms || (kind === 'bad' ? 5200 : 3000));
  }

  function confirmBox(opts) {
    return new Promise(function (resolve) {
      var bg = el('div', { class: 'modal-bg' });
      var close = function (v) { bg.remove(); resolve(v); };
      var m = el('div', { class: 'modal' }, [
        el('h3', { text: opts.title || '確認' }),
        el('div', { class: 'mb' }, [el('div', { text: opts.body || '' })]),
        el('div', { class: 'mf' }, [
          el('button', { class: 'btn ghost sm', text: opts.cancelText || '取消', onclick: function () { close(false); } }),
          el('button', { class: 'btn sm' + (opts.danger ? ' danger' : ''), text: opts.okText || '確定', onclick: function () { close(true); } })
        ])
      ]);
      bg.appendChild(m);
      bg.addEventListener('click', function (e) { if (e.target === bg) close(false); });
      document.body.appendChild(bg);
    });
  }

  function modal(opts) {
    var bg = el('div', { class: 'modal-bg' });
    var close = function () { bg.remove(); if (opts.onClose) opts.onClose(); };
    var body = el('div', { class: 'mb' });
    if (opts.content) body.appendChild(opts.content);
    var m = el('div', { class: 'modal' }, [
      el('h3', { text: opts.title || '' }),
      body,
      el('div', { class: 'mf' }, (opts.buttons || [{ text: '關閉' }]).map(function (b) {
        return el('button', {
          class: 'btn ' + (b.kind === 'primary' ? '' : 'ghost') + ' sm',
          text: b.text,
          onclick: function () { if (!b.onClick || b.onClick(body) !== false) close(); }
        });
      }))
    ]);
    bg.appendChild(m);
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    document.body.appendChild(bg);
    return { close: close, body: body, root: bg };
  }

  function today() {
    var d = new Date();
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function roc(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    if (p.length !== 3) return String(iso);
    return (parseInt(p[0], 10) - 1911) + '/' + String(parseInt(p[1], 10)).padStart(2, '0') + '/' + String(parseInt(p[2], 10)).padStart(2, '0');
  }
  function fmtSize(n) {
    if (!n) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function splitCodes(v) {
    return String(v == null ? '' : v).split(/[,，、\s]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function csvEscape(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }

  function download(filename, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = el('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000);
  }

  function debounce(fn, ms) {
    var t;
    return function () {
      var self = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms || 300);
    };
  }

  global.V2UI = {
    $: $, $$: $$, el: el, toast: toast, confirm: confirmBox, modal: modal,
    today: today, roc: roc, fmtSize: fmtSize, esc: esc, splitCodes: splitCodes,
    csvEscape: csvEscape, download: download, debounce: debounce
  };
})(window);
