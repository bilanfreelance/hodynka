// Нове бронювання прямо в сітці: натиснути день, далі потягнути за край смуги (або одразу тягнути з Shift: без нього мишка гортає календар). Далі зайнятого дня не тягнеться.
import { useEffect, useRef } from 'preact/hooks';
import { addDays, diffDays } from '../../shared/dates.js'; import { toast } from '../../shared/ui.jsx';

/** o: { box, from, cw, nm, today, may, units, busy(id, день), sel: {unit_id, date, to}, put(вибір, закінчили), home: чи відкрита панель }
 *  Повертає обробники для всієї сітки. Тягнуть лише за край смуги, щоб гортання не заважало */
export function useStretch(o) {
  const L = useRef(); L.current = o; const g = useRef(null), hot = useRef(null);
  const row = (ev, r = ev.target.closest?.('.sy-t[data-u]')) => r, day = (el, x) => addDays(L.current.from, Math.floor((x - el.getBoundingClientRect().left) / L.current.cw));
  /** Перша ніч, яку можна взяти з цієї клітинки: у день заселення інших гостей вільна ще попередня */
  const night = (id, d) => { const { busy, today } = L.current, y = busy(id, d) && !busy(id, addDays(d, -1)) ? addDays(d, -1) : d; return y < addDays(today, -1) ? 'past' : busy(id, y) ? null : y; };
  const right = (id, a) => { let d = a, i = 0; while (i++ < 200 && !L.current.busy(id, d)) d = addDays(d, 1); return d; }, left = (id, b) => { const low = addDays(L.current.today, -1); let d = b, i = 0; while (i++ < 200 && d > low && !L.current.busy(id, addDays(d, -1))) d = addDays(d, -1); return d; };
  const min = (a, b) => a < b ? a : b, max = (a, b) => a > b ? a : b;
  const least = (id, a) => { const u = L.current.units.find(x => x.id === id), z = addDays(a, u?.min_nights || 1); return z <= right(id, a) ? z : addDays(a, 1); };
  const aim = () => { const s = g.current, { from, cw } = L.current, el = s.box.querySelector(`.sy-t[data-u="${s.id}"]`); if (!el) return; const at = (s.x - el.getBoundingClientRect().left) / cw, edge = addDays(from, Math.round(at - .5)); let a = s.a, b = s.b;
    if (s.how === 'b') b = max(addDays(a, 1), min(edge, right(s.id, a))); else if (s.how === 'a') a = min(addDays(b, -1), max(edge, left(s.id, b)));
    else { const d = addDays(from, Math.floor(at)); if (d === s.day) { a = s.day; b = least(s.id, a); } else if (d > s.day) { a = s.day; b = min(d, right(s.id, a)); } else { a = max(d, left(s.id, s.day)); b = s.day; } }
    if (a !== s.la || b !== s.lb) { s.la = a; s.lb = b; L.current.put({ unit_id: s.id, date: a, to: b }, false); } };
  useEffect(() => {
    const stop = () => { clearInterval(g.current?.t); g.current = null; document.body.classList.remove('dragging'); };
    const move = ev => { const s = g.current; if (!s || ev.pointerId !== s.p) return; s.x = ev.clientX; if (!s.on) { if (Math.abs(ev.clientX - s.x0) < 6) return; s.on = true; document.body.classList.add('dragging'); s.t = setInterval(() => { const b = s.box, r = b.getBoundingClientRect(), l = r.left + L.current.nm, v = s.x > r.right - 36 ? 9 : s.x < l + 24 ? -9 : 0; if (v) { b.scrollLeft += v; aim(); } }, 16); } ev.preventDefault(); aim(); };
    const up = ev => { const s = g.current; if (!s || ev.pointerId !== s.p) return; const { on, la, lb, id } = s; stop(); if (!on) return; const no = e => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, true), 60); if (la) L.current.put({ unit_id: id, date: la, to: lb }, true); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); return () => { stop(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  }, []);
  const cool = () => { if (hot.current) { hot.current.classList.remove('hot'); hot.current = null; } };
  return {
    onPointerDown: ev => { const { may, sel, box } = L.current, h = ev.target.closest('[data-end]'), r = row(ev); if (!may || !r || ev.button || g.current) return; const base = { p: ev.pointerId, x: ev.clientX, x0: ev.clientX, id: r.dataset.u, box: box.current };
      if (h) { ev.preventDefault(); ev.target.releasePointerCapture?.(ev.pointerId); g.current = { ...base, how: h.dataset.end, a: sel.date, b: sel.to || addDays(sel.date, 1) }; } else if (ev.pointerType === 'mouse' && ev.shiftKey && ev.target === r) { const d = night(base.id, day(r, ev.clientX)); if (d && d !== 'past') g.current = { ...base, how: 'new', day: d }; } },
    onClick: ev => { const { may, put } = L.current, r = row(ev); if (!may || !r || ev.target !== r) return; const id = r.dataset.u, d = night(id, day(r, ev.clientX)); if (d === 'past') return toast('Цей день уже минув'); if (d) put({ unit_id: id, date: d, to: least(id, d) }, true); },
    // Підсвітка клітинки під мишкою і її дати вгорі: без перемальовування сітки
    onPointerMove: ev => { if (ev.pointerType !== 'mouse' || g.current?.on || document.body.classList.contains('panning')) return cool(); const r = row(ev), { from, cw, may } = L.current, G = ev.currentTarget; if (!r) return cool(); const x = day(r, ev.clientX), d = may && ev.target === r && night(r.dataset.u, x), i = diffDays(from, x); if (!d || d === 'past') return cool(); if (hot.current !== G) { cool(); G.classList.add('hot'); hot.current = G; } G.style.setProperty('--hx', i * cw + 'px'); G.style.setProperty('--hl', Math.max(0, L.current.box.current.scrollLeft - i * cw) + 'px'); G.style.setProperty('--hy', r.parentNode.offsetTop + 'px'); G.style.setProperty('--hd', d !== x ? -cw / 4 + 'px' : L.current.busy(r.dataset.u, addDays(x, -1)) ? cw / 4 + 'px' : '0px'); },
    onPointerLeave: cool,
  };
}
