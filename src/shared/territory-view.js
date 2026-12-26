// Масштаб карти: два пальці, коліщатко, кнопки, подвійний дотик. Малюнок збільшує відеочип, а позначки лишаються свого розміру.
// k = 1: уся територія, менше не буває. Поки карта не збільшена, один палець гортає сторінку, а збільшену пересуває.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
export const MAX = 5; const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), step = k => k < 1.02 ? 1 : Math.round(Math.pow(2, Math.floor(Math.log2(k) * 6) / 6) * 1000) / 1000;
/** on: чи є масштаб; own: один палець і мишу веде сам редактор; onPinch: другий палець перервав його рух */
export function useView(root, { on, own, onPinch }) {
  const v = useRef({ k: 1, x: 0, y: 0 }), art = useRef(), pins = useRef(), raf = useRef(0), rest = useRef(0), pinch = useRef(), [k, setK] = useState(1), [big, setBig] = useState(false); pinch.current = onPinch;
  const api = useMemo(() => {
    const size = () => [root.current.clientWidth, root.current.clientHeight], fit = q => { const [w, h] = size(), kk = clamp(q.k, 1, MAX); return { k: kk, x: clamp(q.x, w - w * kk, 0), y: clamp(q.y, h - h * kk, 0) }; };
    const draw = () => { const { k: kk, x, y } = v.current; if (art.current) art.current.style.transform = kk === 1 ? '' : `translate3d(${x}px,${y}px,0) scale(${kk})`; if (pins.current) { pins.current.style.setProperty('--k', kk); pins.current.style.transform = kk === 1 ? '' : `translate3d(${x}px,${y}px,0)`; } setK(step(kk)); setBig(kk > 1.01); clearTimeout(rest.current); rest.current = setTimeout(() => root.current && setK(Math.round(v.current.k * 1000) / 1000), 130); };
    const set = q => { cancelAnimationFrame(raf.current); v.current = fit(q); draw(); }, at = (px, py, kk, q = v.current) => { kk = clamp(kk, 1, MAX); return fit({ k: kk, x: px - (px - q.x) / q.k * kk, y: py - (py - q.y) / q.k * kk }); };
    const go = to => {
      cancelAnimationFrame(raf.current); const a = { ...v.current }, b = fit(to); if (matchMedia('(prefers-reduced-motion:reduce)').matches) return set(b); let t0;
      const f = t => { t0 ??= t; const p = Math.min(1, (t - t0) / 280), e = 1 - Math.pow(1 - p, 3), kk = a.k * Math.pow(b.k / a.k, e), m = Math.abs(b.k - a.k) > .001 ? (kk - a.k) / (b.k - a.k) : e; v.current = p === 1 ? b : { k: kk, x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m }; draw(); if (p < 1) raf.current = requestAnimationFrame(f); }; raf.current = requestAnimationFrame(f);
    };
    return { get now() { return v.current; }, set, at, go, draw, by: f => { const [w, h] = size(); go(at(w / 2, h / 2, v.current.k * f)); }, home: () => go({ k: 1, x: 0, y: 0 }), pan: (dx, dy) => { const q = v.current; set({ ...q, x: q.x + dx, y: q.y + dy }); },
      /** Показати ділянку [x1, y1, x2, y2] у пікселях незбільшеної карти: принаймні в 1,6 раза ближче */
      box: ([x1, y1, x2, y2]) => { const [w, h] = size(), kk = clamp(Math.min((w - 130) / Math.max(1, x2 - x1), (h - 150) / Math.max(1, y2 - y1)), v.current.k * 1.6, MAX), cx = (x1 + x2) / 2, cy = (y1 + y2) / 2; go({ k: kk, x: w / 2 - cx * kk, y: h / 2 - cy * kk }); },
      /** Точка екрана → пікселі незбільшеної карти */
      world: (px, py) => [(px - v.current.x) / v.current.k, (py - v.current.y) / v.current.k] };
  }, []);
  useEffect(() => {
    const e = root.current; if (!e || !on) return; let g = null, tap = 0, tx = 0, ty = 0, quiet = 0, zoomed = 0; const pt = t => { const r = e.getBoundingClientRect(); return [t.clientX - r.left, t.clientY - r.top]; }, two = l => { const a = pt(l[0]), b = pt(l[1]); return { d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
    const ui = t => t.closest?.('.tr-ui'), mute = () => { const f = ev => { ev.stopPropagation(); ev.preventDefault(); }; e.addEventListener('click', f, true); setTimeout(() => e.removeEventListener('click', f, true), 60); };
    const ts = ev => {
      if (ui(ev.target)) return; const n = ev.touches.length;
      if (n === 2) { ev.preventDefault(); ev.stopPropagation(); pinch.current?.(); g = { two: two(ev.touches), from: { ...v.current }, moved: 1 }; }
      else if (n === 1 && !own) { const [x, y] = pt(ev.touches[0]); g = { x, y, moved: 0 }; if (v.current.k > 1.01) ev.stopPropagation(); }
    };
    const tm = ev => {
      if (!g) return; if (g.two && ev.touches.length >= 2) { ev.preventDefault(); ev.stopPropagation(); const q = two(ev.touches), kk = g.from.k * q.d / g.two.d, z = api.at(g.two.x, g.two.y, kk, g.from); api.set({ ...z, x: z.x + q.x - g.two.x, y: z.y + q.y - g.two.y }); return; }
      if (g.two || own) return; const [x, y] = pt(ev.touches[0]); if (!g.moved && Math.hypot(x - g.x, y - g.y) < 7) return; const was = g.moved; g.moved = 1; if (v.current.k <= 1.01) return; if (ev.cancelable) ev.preventDefault(); ev.stopPropagation(); if (was) api.pan(x - g.x, y - g.y); g.x = x; g.y = y;
    };
    const te = ev => {
      if (!g) return; if (g.two) { ev.preventDefault(); if (ev.touches.length === 1) { const [x, y] = pt(ev.touches[0]); g = own ? null : { x, y, moved: 1 }; } else g = null; return; }
      if (g.moved && v.current.k > 1.01) { ev.preventDefault(); } else if (!g.moved && !ev.target.closest('button')) { const t = Date.now(); if (t - tap < 320 && Math.hypot(g.x - tx, g.y - ty) < 30) { ev.preventDefault(); api.go(api.at(g.x, g.y, v.current.k * 2)); tap = 0; } else { tap = t; tx = g.x; ty = g.y; } } g = null;
    };
    const wheel = ev => {
      if (ui(ev.target)) return; const q = v.current, d = ev.deltaY * (ev.deltaMode ? 24 : 1), t = Date.now();
      // Незбільшена карта не заважає гортати сторінку: наближаємо, лише коли сторінка вже вгорі або затиснуто Ctrl
      if (!ev.ctrlKey && q.k <= 1.01 && !own && d > 0 && t - zoomed < 350) { zoomed = t; ev.preventDefault(); return; }
      if (!ev.ctrlKey && q.k <= 1.01) { let p = e.parentElement, top = window.scrollY > 1; while (p && !top) { if (p.scrollTop > 1) top = true; p = p.parentElement; } if (d > 0 || top || t - quiet < 300) { quiet = t; return; } }
      ev.preventDefault(); zoomed = t; const [x, y] = pt(ev); api.set(api.at(x, y, q.k * Math.exp(-clamp(d, -90, 90) * (ev.ctrlKey ? .012 : .0035)))); };
    let m = null; const md = ev => { if (own || ev.button || ui(ev.target) || v.current.k <= 1.01) return; m = { x: ev.clientX, y: ev.clientY, moved: 0 }; }, mm = ev => { if (!m) return; const dx = ev.clientX - m.x, dy = ev.clientY - m.y; if (!m.moved && Math.hypot(dx, dy) < 5) return; m.moved = 1; e.style.cursor = 'grabbing'; api.pan(dx, dy); m.x = ev.clientX; m.y = ev.clientY; }, mu = () => { if (m?.moved) mute(); m = null; e.style.cursor = ''; }, dbl = ev => { if (own || ui(ev.target) || ev.target.closest('button')) return; const [x, y] = pt(ev); api.go(api.at(x, y, v.current.k * 2)); };
    const O = { passive: false }; e.addEventListener('touchstart', ts, O); e.addEventListener('touchmove', tm, O); e.addEventListener('touchend', te, O); e.addEventListener('touchcancel', te, O); e.addEventListener('wheel', wheel, O); e.addEventListener('mousedown', md); addEventListener('mousemove', mm); addEventListener('mouseup', mu); e.addEventListener('dblclick', dbl);
    const o = new ResizeObserver(() => api.set(v.current)); o.observe(e);
    return () => { cancelAnimationFrame(raf.current); clearTimeout(rest.current); o.disconnect(); e.removeEventListener('touchstart', ts, O); e.removeEventListener('touchmove', tm, O); e.removeEventListener('touchend', te, O); e.removeEventListener('touchcancel', te, O); e.removeEventListener('wheel', wheel, O); e.removeEventListener('mousedown', md); removeEventListener('mousemove', mm); removeEventListener('mouseup', mu); e.removeEventListener('dblclick', dbl); };
  }, [on, own]);
  return { api, art, pins, k, big };
}
