// Жива карта одним шаром: ґрунт, дерева й дахи складаються просто тут. Поки складається або не вийшло, під ним видно звичайну мальовану карту.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'; import { calm } from '../ui.jsx';
import { dusk, floor, frame, lights, plan, shine, things } from './compose.js'; import { kit } from './kit.js'; import { moving } from './move.js'; import { sceneOf } from './scene.js';
const id = q => q[0] + '|' + q[1].toFixed(2) + '|' + q[2].toFixed(2), idle = f => { const n = self.requestIdleCallback; if (n) { const i = n(f, { timeout: 400 }); return () => cancelIdleCallback(i); } const i = setTimeout(f, 60); return () => clearTimeout(i); };
const wait = f => { const i = setTimeout(f, 110); return () => clearTimeout(i); }; // у редакторі: поки палець тягне, не перемальовуємо
/** size: [ширина, висота] блока; edit: редактор (нове виростає, перемальовуємо одразу); still: рухів немає */
export function Live({ items, pins, season, night, size, edit, still, onOk, onBad }) {
  const cv = useRef(), old = useRef(), mv = useRef(), was = useRef(null), grow = useRef(0), [scene, setScene] = useState(null), key = JSON.stringify([items, pins.map(p => [p.x, p.y, !!p.pool]), season, night, size]), data = useMemo(() => sceneOf(items, pins), [key]);
  useEffect(() => {
    let off = false, stop = () => {};
    kit(season).then(K => { if (off) return; stop = (edit && was.current ? wait : idle)(() => { if (off) return; try { draw(K); } catch (e) { console.error(e); onBad?.(); } }); }).catch(() => !off && onBad?.());
    const draw = K => {
      const [w, h] = size, wide = w / h > 1.05, W = Math.round(Math.min(wide ? 1500 : 1125, Math.max(720, w * Math.min(2.5, Math.max(1.25, devicePixelRatio || 1))))), V = frame(w / h, W), P = plan(data, K), c = cv.current, prev = was.current, look = season + night + size, fresh = edit && !calm() && prev?.look === look ? P.L.map(q => !prev.set.has(id(q))) : null, some = fresh?.some(Boolean);
      const o = old.current; if (prev) { o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); if (!calm()) o.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: prev.look === look ? 420 : 1100, easing: 'cubic-bezier(.4,0,.2,1)' }).finished.then(() => { o.width = 1; }, () => {}); }
      cancelAnimationFrame(grow.current); c.width = W; c.height = V.H; const g = c.getContext('2d'), T = night ? lights(data, K) : null; floor(g, P, K, W);
      if (!some) {
        things(g, P.L, K, V.sc);
        if (T && T.length && prev && !prev.night && !calm()) { // настав вечір: ліхтарі запалюються один за одним
          const D = document.createElement('canvas'); D.width = W; D.height = V.H; D.getContext('2d').drawImage(c, 0, 0); const [on, ms] = dusk(T.length), t1 = performance.now(); let was0 = 0; const step = t => { const e = t - t1, end = e > ms; if (!end) grow.current = requestAnimationFrame(step); if (!end && t - was0 < 32) return; was0 = t; frame(w / h, W); g.drawImage(D, 0, 0); shine(g, T, K, end ? null : on(e)); }; step(t1);
        } else if (T) shine(g, T, K);
      }
      else { // що було, малюємо раз, а нове росте поверх
        const G = document.createElement('canvas'), B = document.createElement('canvas'); G.width = B.width = W; G.height = B.height = V.H; G.getContext('2d').drawImage(c, 0, 0); const b = B.getContext('2d'); b.drawImage(G, 0, 0); things(b, P.L.filter((_, i) => !fresh[i]), K, V.sc); const N = P.L.filter((_, i) => fresh[i]), f0 = [N[0][1], N[0][2]], at = N.map(q => Math.min(700, Math.hypot(q[1] - f0[0], q[2] - f0[1]) * 14)), t1 = performance.now(), ease = p => p >= 1 ? 1 : p <= 0 ? 0 : 1 + 2.2 * (p - 1) ** 3 + 1.2 * (p - 1) ** 2;
        const step = t => { const e = t - t1, end = e > 1300; frame(w / h, W); g.drawImage(end ? G : B, 0, 0); things(g, end ? P.L : N, K, V.sc, end ? null : i => ease((e - at[i]) / 560)); if (T) shine(g, T, K); if (!end) grow.current = requestAnimationFrame(step); }; step(t1); }
      was.current = { look, night, set: new Set(P.L.map(id)) }; setScene({ P, V, ...data, night, L: T || [], frozen: season === 'winter' }); onOk?.();
    };
    return () => { off = true; stop(); cancelAnimationFrame(grow.current); };
  }, [key]);
  useEffect(() => { const c = mv.current; if (!scene || still || !c) return; c.width = Math.round(size[0] * 1.25); c.height = Math.round(size[1] * 1.25); return moving(c, scene); }, [scene, still]);
  return <div class="tr-lv" aria-hidden="true"><canvas ref={cv} /><canvas ref={old} class="old" /><canvas ref={mv} /></div>;
}
