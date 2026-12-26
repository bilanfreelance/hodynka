// Жести на телефоні. Кожен має звичайну кнопку: жест лише коротший шлях.
import './gesture.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { store } from './api.js'; import { Icon, toast } from './ui.jsx';

const HINT = 'hdk.hint.swipe', finger = () => matchMedia('(hover:none)').matches, calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
let told = false;
/** Рядок списку, з-під якого пальцем ліворуч виїжджають швидкі дії; мишею вони зʼявляються, коли наводиш. Рухає сам браузер (scroll-snap), тож плавно й без коду.
 *  acts: [{ icon, label, tone: 'sw-x' | 'sw-y', run | href }], порожні пропускаємо. Уперше за весь час перший рядок сам трохи відсувається й каже, що так можна */
export function Swipe({ acts, children }) {
  const el = useRef(), l = acts.filter(Boolean);
  useEffect(() => { if (told || !l.length || !finger() || store.get(HINT)) return; told = true; const t = setTimeout(() => { const b = el.current; if (!b) { told = false; return; } store.set(HINT, 1); toast('Проведи рядок ліворуч: там швидкі дії'); if (calm()) return; b.scrollTo({ left: 56, behavior: 'smooth' }); setTimeout(() => b.scrollTo({ left: 0, behavior: 'smooth' }), 900); }, 900); return () => { clearTimeout(t); if (!store.get(HINT)) told = false; }; }, [l.length > 0]);
  if (!l.length) return children;
  const shut = () => el.current?.scrollTo({ left: 0, behavior: 'smooth' });
  return <div class="sw" ref={el}><div class="sw-r">{children}</div><div class="sw-a">{l.map(x => { const T = x.href ? 'a' : 'button'; return <T key={x.label} {...(x.href ? { href: x.href } : { type: 'button' })} class={x.tone} onClick={ev => { ev.stopPropagation(); shut(); x.run?.(); }}><Icon n={x.icon} s={20} /><span>{x.label}</span></T>; })}</div></div>;
}
/** Довге натискання пальцем. Дотик після нього вже не спрацює як звичайний */
export function useHold(fn) {
  const s = useRef({}), end = () => clearTimeout(s.current.t); useEffect(() => end, []);
  return { onPointerDown: e => { s.current = {}; if (e.pointerType === 'mouse') return; s.current = { x: e.clientX, y: e.clientY, t: setTimeout(() => { s.current.done = true; navigator.vibrate?.(12); fn(); }, 480) }; }, onPointerMove: e => { if (Math.hypot(e.clientX - s.current.x, e.clientY - s.current.y) > 8) end(); }, onPointerUp: end, onPointerCancel: end, onContextMenu: e => e.preventDefault(), onClickCapture: e => { if (s.current.done) { s.current = {}; e.preventDefault(); e.stopPropagation(); } } };
}
const FAR = 72;
/** Потягнути екран униз, щоб оновити. run повертає обіцянку або нічого */
export function usePull(run) {
  const s = useRef(null), el = useRef(), [spin, set] = useState(false), put = (y, on) => { const e = el.current; if (!e) return; e.style.transition = on ? 'none' : ''; e.style.transform = `translate(-50%,${y}px) rotate(${y * 3}deg)`; e.style.opacity = Math.min(1, y / 40); };
  const mark = <span class={spin ? 'pull go' : 'pull'} ref={el} role={spin ? 'status' : undefined} aria-label={spin ? 'Оновлюю' : undefined}><Icon n="repeat" s={20} /></span>;
  if (!run) return [{}, null];
  return [{
    onTouchStart: e => { s.current = !spin && e.touches.length === 1 && e.currentTarget.scrollTop <= 0 && !e.target.closest('.sw-a,.scroll-x,input,textarea,[role=application]') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; },
    onTouchMove: e => { const o = s.current; if (!o) return; const dx = e.touches[0].clientX - o.x, dy = e.touches[0].clientY - o.y; if (!o.on) { if (dy < -4 || Math.abs(dx) > Math.max(10, dy)) { s.current = null; return; } if (dy < 12) return; o.on = true; } if (e.currentTarget.scrollTop > 0) { s.current = null; put(0); return; } put(o.d = Math.min(96, Math.max(0, dy - 12) * .5), true); },
    onTouchEnd: async () => { const o = s.current; s.current = null; if (!o?.on) return; if (o.d < FAR * .8) return put(0); put(56); set(true); try { await Promise.all([run(), new Promise(r => setTimeout(r, 700))]); } catch { /* екран сам скаже, що немає звʼязку */ } set(false); put(0); },
    onTouchCancel: () => { if (s.current?.on) put(0); s.current = null; },
  }, mark];
}
