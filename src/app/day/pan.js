// Керування календарем: тягнути мишкою, колесо, рух убік на тачпаді, стрілки на клавіатурі. Дотик пальцем гортає сам браузер.
import { useEffect, useRef } from 'preact/hooks';

const SKIP = '.cbl.grab,[data-end],input,textarea,.lv', BOX = '.sy-box,.cday-g,.scr-b', calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
/** el: будь-що всередині екрана календаря. o: { on(±1): сусідній період, home(): до сьогодні, keys(±1): крок стрілками, only: el і є тим, що гортається, без клавіш (смужка днів: usePan(ref, { only: true, dates: true })), dates: сітка сама гортається по датах, off: карта, має власне керування }
 *  dates: колесо гортає дати; якщо рядки не вміщаються, над ними воно гортає рядки, а над днями вгорі дати */
export function usePan(el, o) {
  const L = useRef(); L.current = o;
  useEffect(() => {
    const scr = L.current.only ? el.current : el.current?.closest('.scr'), b = L.current.only ? scr : scr?.querySelector(BOX); if (!b) return; let g = null, goal = 0, seen = 0, sum = 0, lock = false, turned = 0, raf = 0;
    const tall = () => b.scrollHeight > b.clientHeight + 2, broad = () => b.scrollWidth > b.clientWidth + 2;
    const glide = d => { const t = Date.now(), l = b.scrollLeft; if (Math.abs(d) < 40) { b.scrollLeft = l + d; goal = b.scrollLeft; } else { goal = Math.max(0, Math.min(b.scrollWidth - b.clientWidth, (t - seen > 250 || Math.abs(goal - l) > 1400 ? l : goal) + d)); b.scrollTo({ left: goal, behavior: calm() ? 'auto' : 'smooth' }); } seen = t; };
    // Один рух тачпада має перегорнути один раз, хоч би скільки він ще котився
    const flip = d => { const t = Date.now(), notch = Math.abs(d) >= 80; if (t - seen > 160) { sum = 0; lock = false; } seen = t; if (lock && !notch) return; sum += d; if (Math.abs(sum) < 80 || t - turned < 380) return; L.current.on(Math.sign(sum)); turned = t; sum = 0; lock = true; };
    const wheel = ev => { const { off, dates } = L.current; if (off || ev.ctrlKey || ev.metaKey || !b.contains(ev.target)) return; const k = ev.deltaMode ? 40 : 1; let x = ev.deltaX * k, y = ev.deltaY * k; if (ev.shiftKey && !x) { x = y; y = 0; } const side = Math.abs(x) > Math.abs(y); cancelAnimationFrame(raf);
      if (dates) { if (side && !ev.shiftKey || !side && tall() && !ev.target.closest('.sy-h')) return; ev.preventDefault(); glide(side ? x : y); }
      else if (side ? !broad() : !tall()) { ev.preventDefault(); flip(side ? x : y); } };
    const down = ev => { cancelAnimationFrame(raf); if (L.current.off || ev.pointerType !== 'mouse' || ev.button || ev.shiftKey || !b.contains(ev.target) || !L.current.only && ev.target.closest(SKIP)) return; const r = b.getBoundingClientRect(); if (ev.clientX > r.left + b.clientWidth || ev.clientY > r.top + b.clientHeight) return; g = { x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY, t: performance.now(), v: 0 }; };
    const end = () => { document.body.classList.remove('panning'); g = null; };
    const move = ev => { if (!g) return; if (!ev.buttons) return end(); if (!g.on) { if (Math.hypot(ev.clientX - g.x0, ev.clientY - g.y0) < 6) return; g.on = true; document.body.classList.add('panning'); } ev.preventDefault(); const n = performance.now(), dx = ev.clientX - g.x, dy = ev.clientY - g.y; b.scrollLeft -= dx; b.scrollTop -= dy; g.v = .7 * dx / Math.max(1, n - g.t) + .3 * g.v; g.x = ev.clientX; g.y = ev.clientY; g.t = n; };
    const up = ev => { if (!g) return; const { on, x0, y0, t } = g, dx = ev.clientX - x0, still = performance.now() - t > 60; let v = still ? 0 : g.v; end(); if (!on) return;
      // Потягнули, а не натиснули: відпускання нічого не відкриває й не бронює
      const no = e => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, true), 60);
      if (!broad()) { if (L.current.on && Math.abs(dx) > 90 && Math.abs(dx) > 1.6 * Math.abs(ev.clientY - y0)) L.current.on(dx < 0 ? 1 : -1); return; }
      if (calm() || Math.abs(v) < .25) return; let p = performance.now(); const roll = n => { const dt = Math.min(40, n - p); p = n; b.scrollLeft -= v * dt; v *= Math.exp(-dt / 260); if (Math.abs(v) > .03) raf = requestAnimationFrame(roll); }; raf = requestAnimationFrame(roll); };
    const key = ev => { const { on, keys, home, off } = L.current, t = ev.target; if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || document.querySelector('.sheet') || t.closest?.('input,textarea,select,[contenteditable]') || !scr.offsetParent) return; if (L.current.only) return; const n = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
      if (n) { ev.preventDefault(); (ev.shiftKey || !keys ? on : keys)(n, ev.repeat); } else if (ev.key === 'Home' && home) { ev.preventDefault(); home(); } else if (!off && !t.closest?.('.pane.side') && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && tall()) { ev.preventDefault(); b.scrollTop += ev.key === 'ArrowUp' ? -58 : 58; } };
    scr.addEventListener('wheel', wheel, { passive: false }); scr.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', end); addEventListener('keydown', key);
    return () => { cancelAnimationFrame(raf); end(); scr.removeEventListener('wheel', wheel); scr.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', end); removeEventListener('keydown', key); };
  }, []);
}
/** Коліщатко крок за кроком: fn(1 | -1). Один поворот, один крок, навіть коли миша чи тачпад шле багато подій */
export function useWheelStep(ref, fn) { const f = useRef(); f.current = fn; useEffect(() => { const e = ref.current; if (!e) return; let sum = 0, at = 0, seen = 0; const h = ev => { if (ev.ctrlKey) return; ev.preventDefault(); const v = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY; if (ev.timeStamp - seen > 200) sum = 0; seen = ev.timeStamp; sum += ev.deltaMode ? v * 32 : v; if (Math.abs(sum) < 40 || ev.timeStamp - at < 260) return; at = ev.timeStamp; const n = Math.sign(sum); sum = 0; f.current(n); }; e.addEventListener('wheel', h, { passive: false }); return () => e.removeEventListener('wheel', h); }, []); }
