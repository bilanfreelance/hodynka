import { WEB } from '../shared/config.js';
/* Hodynka: кнопка й форма онлайн-запису для будь-якого сайту.
   <script src=".../widget.js" data-hodynka="адреса" async></script>
   data-mode="button" (типово) | "inline"; data-target="#id"; data-text; data-color */
(function () {
  if (window.__hodynka) { window.__hodynka.scan(); return; }                    // друга вставка на тій самій сторінці
  var D = document, W = window, FALLBACK = WEB, MARK = 'data-hodynka-ready';
  var self = D.currentScript && /widget\.js(\?|$)/.test(D.currentScript.src) ? D.currentScript : D.querySelector('script[src*="widget.js"][data-hodynka]');
  var BASE = self && self.src ? new URL('.', self.src).href : FALLBACK, ORIGIN = new URL(BASE).origin;
  var BG = '#F7F7F9', INK = '#1F1D26', VIO = '#6D50E0', FONT = 'Mulish,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  var CAL = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5.500" width="16" height="14.500" rx="3"/><path d="M4 10.500h16M8.500 3.500v4M15.500 3.500v4"/></svg>';
  var frames = [], floats = 0, first = '', done = {};

  function utm() { var o = {}; new URLSearchParams(location.search).forEach(function (v, k) { if (/^utm_[a-z]+$/.test(k)) o[k] = v.slice(0, 200); }); return o; }
  function src(slug, mode, extra) {
    var p = new URLSearchParams(extra || ''); p.set('b', slug); p.set('embed', mode); p.set('po', location.origin);
    var u = utm(); for (var k in u) if (!p.has(k)) p.set(k, u[k]);
    return BASE + '?' + p;
  }
  /* Власний Shadow DOM: стилі сайту не заходять сюди, наші не виходять назовні */
  function shadow(css, html) { var h = D.createElement('div'); h.setAttribute('data-hodynka-ui', ''); h.style.cssText = 'all:initial'; var r = h.attachShadow({ mode: 'open' }); r.innerHTML = '<style>*{box-sizing:border-box}:focus-visible{outline:3px solid ' + VIO + ';outline-offset:3px}' + css + '</style>' + html; return { host: h, root: r, $: function (s) { return r.querySelector(s); } }; }
  function track(f, onMsg) { frames.push({ f: f, on: onMsg }); }
  function booked(d) {
    if (!d || !d.visit_id || done[d.visit_id]) return; done[d.visit_id] = 1;
    var u = utm(), detail = { visit_id: String(d.visit_id), slug: String(d.slug || ''), business: String(d.business || ''), services: [].concat(d.services || []).map(String), total: Number(d.total) || 0, currency: String(d.currency || ''), starts_at: String(d.starts_at || ''), utm: u };
    W.dispatchEvent(new CustomEvent('hodynka:booked', { detail: detail }));
    var row = { event: 'hodynka_booked' }; for (var k in detail) if (k !== 'utm') row['hodynka_' + k] = detail[k]; for (k in u) row[k] = u[k];
    (W.dataLayer = W.dataLayer || []).push(row);
  }
  W.addEventListener('message', function (e) {
    if (e.origin !== ORIGIN || !e.data || e.data.hodynka !== 1) return;
    for (var i = 0; i < frames.length; i++) if (frames[i].f.contentWindow === e.source) { if (e.data.type === 'booked') booked(e.data.detail); frames[i].on(e.data); return; }
  });

  // ---------- вікно ----------
  var win = null;
  function build() {
    var s = shadow(
      'dialog{all:unset;position:fixed;inset:0;display:none;width:100%;height:100%;font:600 16px/22px ' + FONT + ';color:' + INK + ';letter-spacing:-.02em}dialog[open]{display:block}dialog::backdrop{background:rgba(31,29,38,.42)}' +
      '.w{position:absolute;right:16px;top:16px;bottom:16px;width:min(480px,calc(100vw - 32px));border-radius:32px;background:' + BG + ';overflow:hidden;display:flex;flex-direction:column;animation:in .3s cubic-bezier(.2,.7,.2,1)}' +
      '.h{flex:none;height:64px;display:flex;align-items:center;gap:8px;padding:0 12px 0 24px}.h span{flex:1;font-size:16px;font-weight:600}' +
      'button{all:unset;box-sizing:border-box;cursor:pointer;width:48px;height:48px;border-radius:99px;background:#fff;display:flex;align-items:center;justify-content:center;transition:transform .15s}button:active{transform:scale(.92)}button:focus-visible{outline:3px solid ' + VIO + ';outline-offset:-3px}' +
      '.b{flex:1;position:relative;min-height:0}iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;opacity:0;transition:opacity .2s;background:' + BG + '}.ok iframe{opacity:1}' +
      '.l{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;text-align:center;padding:24px;font-weight:500}.ok .l{display:none}.l i{width:28px;height:28px;border-radius:99px;border:3px solid ' + VIO + ';border-right-color:transparent;animation:s .8s linear infinite}.l a{display:none;color:' + INK + '}.slow .l a{display:block}' +
      '@keyframes in{from{transform:translateX(40px);opacity:0}}@keyframes s{to{transform:rotate(360deg)}}@media(max-width:640px){.w{inset:0;width:100%;border-radius:0;padding-top:env(safe-area-inset-top)}@keyframes in{from{transform:translateY(40px);opacity:0}}}@media(prefers-reduced-motion:reduce){.w,.l i{animation:none}}',
      '<dialog aria-label="Онлайн-запис"><div data-s tabindex="0"></div><div class="w"><div class="h"><span>Онлайн-запис</span><button type="button" aria-label="Закрити запис"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><div class="b"><div class="l"><i></i><a target="_blank" rel="noopener">Довго вантажиться? Відкрити в новій вкладці</a></div></div></div><div data-e tabindex="0"></div></dialog>');
    var d = s.$('dialog'), x = s.$('button'), b = s.$('.b'), cur = '', frame = null, from = null, lock = null, slow = 0, fin = false;
    function close() {
      if (!d.open) return; d.close(); var h = D.documentElement; h.style.overflow = lock[0]; h.style.paddingRight = lock[1]; clearTimeout(slow);
      if (from && from.focus) from.focus({ preventScroll: true });
      if (fin) { drop(); fin = false; }                                         // записалися: наступного разу чиста форма
    }
    function drop() { if (frame) { frames = frames.filter(function (y) { return y.f !== frame; }); frame.remove(); frame = null; cur = ''; } }
    d.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    d.addEventListener('click', function (e) { if (e.target === d) close(); });
    x.addEventListener('click', close);
    s.$('[data-e]').addEventListener('focus', function () { x.focus(); });       // коло фокуса всередині вікна
    s.$('[data-s]').addEventListener('focus', function () { frame ? frame.focus() : x.focus(); });
    return {
      host: s.host,
      open: function (slug, extra, opener) {
        var url = src(slug, 'modal', extra); from = opener || D.activeElement;
        if (!d.showModal) { W.open(BASE + '?b=' + encodeURIComponent(slug), '_blank', 'noopener'); return; }
        if (!s.host.isConnected) D.body.appendChild(s.host);
        if (cur !== url) {
          drop(); cur = url; b.classList.remove('ok', 'slow'); s.$('.l a').href = BASE + '?b=' + encodeURIComponent(slug);
          frame = D.createElement('iframe'); frame.title = 'Онлайн-запис'; frame.allow = 'clipboard-write'; frame.src = url; b.appendChild(frame);
          track(frame, function (m) { if (m.type === 'ready') { b.classList.add('ok'); clearTimeout(slow); } else if (m.type === 'close') close(); else if (m.type === 'booked') fin = true; });
          slow = setTimeout(function () { b.classList.add('slow'); }, 8000);
        }
        if (d.open) return;
        var h = D.documentElement, bar = W.innerWidth - h.clientWidth; lock = [h.style.overflow, h.style.paddingRight]; h.style.overflow = 'hidden'; if (bar > 0) h.style.paddingRight = bar + 'px';
        d.showModal(); x.focus();
      }
    };
  }
  function open(slug, extra, opener) { if (!slug) return; win = win || build(); win.open(slug, extra, opener); }

  // ---------- кнопка ----------
  function ink(c) { var x = D.createElement('canvas').getContext('2d'); if (!x) return '#fff'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); var p = x.getImageData(0, 0, 1, 1).data, l = [p[0], p[1], p[2]].map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }), y = .2126 * l[0] + .7152 * l[1] + .0722 * l[2]; return 1.05 / (y + .05) >= 4.5 ? '#fff' : INK; }
  function button(o, slot) {
    var c = o.color && W.CSS && CSS.supports('color', o.color) ? o.color : VIO, n = slot ? 0 : floats++;
    var s = shadow('button{all:unset;box-sizing:border-box;cursor:pointer;height:56px;padding:0 26px 0 22px;border-radius:99px;background:' + c + ';color:' + ink(c) + ';font:600 16px/22px ' + FONT + ';letter-spacing:-.02em;display:inline-flex;align-items:center;gap:10px;white-space:nowrap;max-width:100%;transition:transform .15s;-webkit-tap-highlight-color:transparent}button:active{transform:scale(.97)}button span{overflow:hidden;text-overflow:ellipsis}' +
      (slot ? ':host{display:inline-block!important;max-width:100%!important}' : ':host{position:fixed!important;right:20px!important;bottom:calc(' + (20 + n * 68) + 'px + env(safe-area-inset-bottom,0px))!important;z-index:2147483000!important;max-width:calc(100vw - 40px)!important}button{box-shadow:0 0 0 2px rgba(255,255,255,.9)}@media print{:host{display:none!important}}'),
      '<button type="button" aria-haspopup="dialog">' + CAL + '<span></span></button>');
    s.$('span').textContent = o.text; s.$('button').addEventListener('click', function () { open(o.slug, '', s.$('button')); });
    (slot || D.body).appendChild(s.host);
  }

  // ---------- форма на сторінці ----------
  function inline(o, slot) {
    var s = shadow(':host{display:block!important;width:100%!important}.b{position:relative;min-height:640px;border-radius:28px;background:' + BG + ';transition:min-height .2s}.ok.b{min-height:0;background:none}iframe{display:block;width:100%;border:0;height:640px;opacity:0;transition:opacity .2s;color-scheme:light}.ok iframe{opacity:1}.l{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}.ok .l{display:none}.l i{width:28px;height:28px;border-radius:99px;border:3px solid ' + VIO + ';border-right-color:transparent;animation:s .8s linear infinite}@keyframes s{to{transform:rotate(360deg)}}', '<div class="b"><div class="l"><i></i></div></div>'), b = s.$('.b');
    if (slot.tagName === 'SCRIPT') slot.parentNode.insertBefore(s.host, slot.nextSibling); else slot.appendChild(s.host);
    function start() {
      var f = D.createElement('iframe'); f.title = 'Онлайн-запис'; f.allow = 'clipboard-write'; f.src = src(o.slug, 'inline'); b.appendChild(f);
      track(f, function (m) {
        if (m.type === 'ready') b.classList.add('ok');
        else if (m.type === 'height') { var h = Math.round(Number(m.height)); if (h > 0) f.style.height = Math.min(9000, Math.max(200, h)) + 'px'; }
        else if (m.type === 'step') { var t = s.host.getBoundingClientRect().top; if (t < 0) s.host.scrollIntoView({ block: 'start' }); }
      });
    }
    if ('IntersectionObserver' in W) { var io = new IntersectionObserver(function (e) { if (e.some(function (x) { return x.isIntersecting; })) { io.disconnect(); start(); } }, { rootMargin: '300px' }); io.observe(s.host); } else start();
  }

  // ---------- вставки на сторінці ----------
  var seen = {};
  function scan() {
    if (!D.body) return;
    [].forEach.call(D.querySelectorAll('script[data-hodynka]:not([' + MARK + '])'), function (t) {
      var a = function (n) { return (t.getAttribute('data-' + n) || '').trim(); }, slug = a('hodynka'); if (!/^[a-z0-9-]{1,80}$/i.test(slug)) return;
      t.setAttribute(MARK, ''); first = first || slug;
      var o = { slug: slug, text: a('text') || 'Записатися', color: a('color') }, mode = a('mode') === 'inline' ? 'inline' : 'button', sel = a('target'), slot = null;
      if (sel) { try { slot = D.querySelector(sel); } catch (e) { /* хибний селектор */ } if (!slot) console.warn('[Hodynka] немає елемента ' + sel); }
      if (mode === 'inline' && !slot && !D.head.contains(t)) slot = t;
      if (mode === 'inline' && !slot) { console.warn('[Hodynka] data-mode="inline" потребує data-target, показуємо кнопку'); mode = 'button'; }
      var id = [mode, slug, slot === t ? '' + D.querySelectorAll('[data-hodynka-ui]').length : sel && slot ? sel : ''].join('|'); if (seen[id]) return; seen[id] = 1;
      mode === 'inline' ? inline(o, slot) : button(o, slot);
    });
    [].forEach.call(D.querySelectorAll('[data-hodynka-open]'), function (el) { if (!/^(A|BUTTON|INPUT)$/.test(el.tagName) && !el.hasAttribute('tabindex')) { el.setAttribute('tabindex', '0'); if (!el.hasAttribute('role')) el.setAttribute('role', 'button'); } });
  }
  /* Посилання сайту на ?b=адреса або елемент [data-hodynka-open] */
  function hit(e) {
    var el = e.target && e.target.closest && e.target.closest('a[href],[data-hodynka-open]'); if (!el) return;
    if (el.hasAttribute('data-hodynka-open')) return { slug: el.getAttribute('data-hodynka-open').trim() || first, extra: '', el: el };
    var u; try { u = new URL(el.href); } catch (x) { return; }
    if (u.origin === ORIGIN && u.pathname.replace(/index\.html$/, '') === new URL(BASE).pathname && u.searchParams.get('b') && !u.hash) return { slug: u.searchParams.get('b'), extra: u.search, el: el };
  }
  function go(e) { var h = hit(e); if (!h || !h.slug) return; e.preventDefault(); e.stopPropagation(); open(h.slug, h.extra, h.el); }
  D.addEventListener('click', function (e) { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; go(e); }, true);
  D.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.matches('[data-hodynka-open]:not(a):not(button):not(input)')) go(e); }, true);

  W.__hodynka = { scan: scan, open: function (slug) { open(slug || first, '', null); } };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', scan); else scan();
})();
