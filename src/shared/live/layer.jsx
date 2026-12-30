// Жива карта одним шаром. Збережена карта: готова картинка й легкі рухи зверху. У редакторі складаємо її просто тут; поки складається або не вийшло, під нею видно звичайну мальовану карту.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'; import { calm } from '../ui.jsx'; import { photoUrl } from '../config.js'; import { fallOf, useWeather } from '../weather.js';
import { floor, frame, lights, plan, shine, things, wetOf, windowOf } from './compose.js'; import { isNight, kit } from './kit.js'; import { moving } from './move.js'; import { boxFor, formFor, markOf } from './picture.js'; import { sceneOf } from './scene.js';
const wait = (f, ms) => { const i = setTimeout(f, ms); return () => clearTimeout(i); };
/** Темно чи світло: як вибрав власник, а без вибору за заходом і сходом сонця в цьому місці. Перевіряємо раз на хвилину */
export function useDark(on, hour, at) { const [lat, lng] = at || [], see = () => hour ? hour === 'night' : isNight(Date.now(), lat, lng), [, tick] = useState(0); useEffect(() => { if (!on || hour) return; const i = setInterval(() => tick(n => n + 1), 60e3); return () => clearInterval(i); }, [on, hour]); return on && see(); }

/** Рухи поверх карти: відблиски, багаття, сніг чи дощ */
function Moves({ scene, size, still }) { const c = useRef(); useEffect(() => { const e = c.current; if (!scene || still || !e) return; e.width = Math.round(size[0] * 1.25); e.height = Math.round(size[1] * 1.25); return moving(e, scene); }, [scene, still]); return <canvas ref={c} />; }

/** size: [ширина, висота] блока; edit: редактор; still: рухів немає; pic: готові картинки; fall: опади, які вибрав власник (без вибору за погодою) */
export function Live(p) {
  const { items, season, night, size, edit, pic, fall } = p, f = formFor(size[0] / size[1]), [bad, setBad] = useState(null), src = !edit && f >= 0 && pic && pic.k === markOf(items, season) ? pic[night ? 'n' : 'd']?.[f] : null, auto = !edit && !fall && p.live && src, w = useWeather(auto ? src.split('/')[0] : null), sky = auto ? fallOf(w?.s) : null, rain = fall === 'none' ? null : fall || sky;
  return <div class="tr-lv" aria-hidden="true">{src && src !== bad ? <Ready {...p} src={src} box={boxFor(f, ...size)} fall={rain} onBad={() => setBad(src)} /> : <Fresh {...p} fall={rain} />}{sky && <small class="tr-osm l" translate="no">Погода: MET Norway</small>}</div>;
}
function Ready({ items, pins, season, night, size, src, box, fall, still, onOk, onBad }) {
  const [on, set] = useState(null), scene = useMemo(() => { const D = sceneOf(items, pins); return { ...D, V: windowOf(size[0] / size[1]), wet: wetOf(items), night, L: night ? lights(D, { season }) : [], frozen: season === 'winter', fall }; }, [items, season, night, size, fall]);
  return <>{on && on !== src && <img src={photoUrl(on)} alt="" style={box} draggable={false} />}<img key={src} src={photoUrl(src)} alt="" style={{ ...box, opacity: on === src ? 1 : 0 }} draggable={false} decoding="async" onLoad={() => { set(src); onOk?.(); }} onError={onBad} /><Moves scene={on === src && scene} size={size} still={still} /></>;
}
/** Складаємо тут і зараз. Нове дерево чи доріжка мʼяко проступає */
function Fresh({ items, pins, season, night, size, edit, still, fall, onOk, onBad }) {
  const cv = useRef(), old = useRef(), was = useRef(null), last = useRef(0), [scene, setScene] = useState(null), key = JSON.stringify([items, pins.map(p => [p.x, p.y, !!p.pool]), season, night, size]), data = useMemo(() => sceneOf(items, pins), [key]);
  useEffect(() => {
    let off = false, stop = () => {};
    // У редакторі: поки палець тягне, не перемальовуємо, а повільному телефону даємо перепочити довше
    kit(season).then(K => { if (off) return; stop = wait(() => { if (off) return; try { const t = performance.now(); draw(K); last.current = performance.now() - t; } catch (e) { console.error(e); onBad?.(); } }, was.current ? Math.min(600, Math.max(120, last.current * .6)) : 40); }).catch(() => !off && onBad?.());
    const draw = K => {
      const [w, h] = size, W = Math.round(Math.min(w / h > 1.05 ? 1400 : 1000, Math.max(600, w * Math.min(edit ? 2 : 2.5, Math.max(1.25, devicePixelRatio || 1))))), V = frame(w / h, W), P = plan(data, K), c = cv.current, o = old.current, prev = was.current;
      if (prev) { o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); if (!calm()) o.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'cubic-bezier(.4,0,.2,1)' }).finished.then(() => { o.width = 1; }, () => {}); }
      c.width = W; c.height = V.H; const g = c.getContext('2d'), L = night ? lights(data, K) : []; floor(g, P, K, W); things(g, P.L, K, V.sc); if (L.length || night) shine(g, L, K); was.current = 1; setScene({ wet: P.wet, V, ...data, night, L, frozen: season === 'winter' }); onOk?.();
    };
    return () => { off = true; stop(); };
  }, [key]);
  const all = useMemo(() => scene && { ...scene, fall }, [scene, fall]);
  return <><canvas ref={cv} /><canvas ref={old} class="old" /><Moves scene={all} size={size} still={still} /></>;
}
