// Бронювання вдалося: згори на кілька секунд випливає сповіщення й тихо звучать три дерев’яні ноти, ті самі, що в застосунку (android/sound.py)
import { createPortal } from 'preact/compat'; import { useEffect, useState } from 'preact/hooks';
import { Lily } from '../shared/ui.jsx';

let ctx = null;
/** Від дотику до «Забронювати»: без нього браузер звук не дозволить */
export function wake() { try { const A = window.AudioContext || window.webkitAudioContext; ctx = ctx || (A && new A()); ctx?.resume?.().catch?.(() => {}); } catch { ctx = null; } }
/** Тон, гучність і згасання, як у WOOD зі sound.py */
const WOOD = [[1, 1, 9], [3.93, .28, 26], [9.2, .08, 60]], NOTES = [587.33, 783.99, 1174.66];
export function chime() {
  if (ctx?.state !== 'running') return;                 // не було дотику чи звук вимкнено: мовчимо
  try {
    const out = ctx.createGain(), t0 = ctx.currentTime + .25; out.gain.value = .09; out.connect(ctx.destination);
    NOTES.forEach((f, i) => WOOD.forEach(([k, a, q]) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + i * .11; o.frequency.value = f * k; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .003); g.gain.setTargetAtTime(0, t + .003, 1 / q); o.connect(g).connect(out); o.start(t); o.stop(t + .8); }));
    const c = ctx; ctx = null; setTimeout(() => c.close().catch(() => {}), 2000);
  } catch { /* без звуку теж добре */ }
}

/** Сповіщення саме зникає. Читач екрана чує заголовок сторінки, тому тут aria-hidden */
export function Cheer({ title, text }) {
  const [s, set] = useState('in');
  useEffect(() => { chime(); const a = setTimeout(() => set('out'), 4600), b = setTimeout(() => set(null), 5000); return () => { clearTimeout(a); clearTimeout(b); }; }, []);
  return s && createPortal(<div class={'cheer ' + s} aria-hidden="true"><div><span class="ch-f"><i /><i /><Lily size={52} back="var(--vio)" front="#fff" fold="var(--lil2)" stamen={null} check bloom /></span><span class="ch-t"><b>{title}</b><span>{text}</span></span></div></div>, document.body);
}
