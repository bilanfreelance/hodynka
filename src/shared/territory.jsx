// Карта території: одна картинка для власника й гостя. Поле завжди 4:5, координати у відсотках, тож карта однакова на всіх екранах.
// Шари знизу вгору: земля й вода (один нерухомий SVG) → живе (дерева, хвилі, вогонь: маленькі окремі шари, рухаємо лише transform і opacity) → обʼєкти.
// Одна спокійна зелена карта цілий рік: без пір року, погоди й ночі.
import { Fragment } from 'preact'; import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon, calm } from './ui.jsx'; import { cnt } from './dates.js'; import { bigIfNot, photoUrl, thumbUrl } from './config.js'; import { SAT, arrange, lines } from './territory-spread.js'; import { nodeOf } from './territory-groups.js'; import { MAX, useView } from './territory-view.js';
import { DRAW, SIZE, Tree, r1, seeded } from './territory-art.jsx'; import { H, OUT, beyond, blob, edge, inPoly, segD, smooth, soft } from './territory-geo.js'; import { STYLE, STYLES, artOf, context, over, rings, sideTree, under } from './territory-styles.js'; export { STYLES }; export { blob, inPoly, smooth, square } from './territory-geo.js'; import { useCalm } from './territory-live.js'; import { realOf } from './territory-real.js'; import { Live } from './live/layer.jsx'; import { plain } from './live/scene.js'; import { isNight, seasonOf } from './live/kit.js';
import './territory.css';

/** Лінії одного виду, чиї кінці майже торкаються, це одна лінія: малюємо без стику */
export const joined = items => {
  const l = items.map((i, n) => ({ i, n })), D = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * H);
  for (let go = true; go;) { go = false; out: for (const a of l) for (const b of l) { if (a === b || a.i.k !== b.i.k || !LINES.includes(a.i.k)) continue; const P = a.i.pts, Q = b.i.pts; for (const [x, y] of [[P, Q], [P, [...Q].reverse()], [[...P].reverse(), Q]]) { const e = x[x.length - 1], f = y[0]; if (D(e, f) < 6) { a.i = { ...a.i, pts: [...x.slice(0, -1), [(e[0] + f[0]) / 2, (e[1] + f[1]) / 2], ...y.slice(1)] }; l.splice(l.indexOf(b), 1); go = true; break out; } } } }
  return l.map(x => x.i);
};
/** Намальоване пальцем → найменше точок із тією самою формою (Дуглас-Пекер), не більше 60 */
export const thin = pts => {
  const cut = (l, e) => {
    if (l.length < 3) return l; const [a, b] = [l[0], l[l.length - 1]], dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy); let m = 0, at = 0;
    for (let i = 1; i < l.length - 1; i++) { const q = l[i], d = n ? Math.abs(dy * (q[0] - a[0]) - dx * (q[1] - a[1])) / n : Math.hypot(q[0] - a[0], q[1] - a[1]); if (d > m) { m = d; at = i; } }
    return m <= e ? [a, b] : [...cut(l.slice(0, at + 1), e).slice(0, -1), ...cut(l.slice(at), e)];
  };
  let e = 1.2, r = cut(pts, e); while (r.length > 60) r = cut(pts, e *= 1.5); return r.map(q => q.map(v => r1(Math.min(100, Math.max(0, v)))));
};
/** Що можна поставити: назва й іконка для палітри */
export const PIECES = { path: ['Доріжка', 'map'], road: ['Дорога', 'map'], river: ['Річка', 'pool'], water: ['Озеро', 'pool'], wood: ['Ліс', 'tree'], sand: ['Пляж', 'sun'], hill: ['Пагорб', 'view'], lake: ['Ставок', 'pool'], trees: ['Дерева', 'tree'], bush: ['Кущ', 'tree'], flowers: ['Квіти', 'sparkle'], rock: ['Камінь', 'map'], fire: ['Багаття', 'flame'], lamp: ['Ліхтар', 'sun'], bench: ['Лавка', 'bed'], parking: ['Паркінг', 'parking'], bridge: ['Місток', 'map'], pier: ['Пірс', 'map'], play: ['Гойдалка', 'kid'], gate: ['Вхід', 'door'],
  // лише для живої карти
  pine: ['Сосни', 'tree'], leaf: ['Гай', 'tree'], beach: ['Пляж', 'sun'], reed: ['Очерет', 'tree'], stones: ['Каміння', 'map'], lamps: ['Ряд ліхтарів', 'sun'], mount: ['Гори', 'view'], peak: ['Гора', 'view'], basin: ['Басейн', 'pool'], yard: ['Бруківка', 'map'], pool: ['Басейн', 'pool'], round: ['Круглий басейн', 'pool'], tree: ['Дерево', 'tree'], fir: ['Ялинка', 'tree'] };
const LINES = ['river', 'path', 'road', 'beach', 'reed', 'stones', 'lamps'], AREAS = ['wood', 'water', 'sand', 'hill', 'pine', 'leaf', 'basin', 'yard', 'mount'];
/** Малюємо пальцем, а не ставимо */
export const isLine = k => LINES.includes(k) || AREAS.includes(k), isArea = k => AREAS.includes(k);

/** Дерева всередині лісу: рівно розкидані, завжди ті самі, дальші вище. keep: де стоять обʼєкти, там галявина */
const grove = (pts, keep = []) => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), rnd = seeded(Math.round(xs[0] * 97 + ys[0] * 31)), r = [], step = Math.max(8, Math.sqrt((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) / 40));
  for (let y = Math.min(...ys); y <= Math.max(...ys); y += step * .85) for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) { const p = [x + rnd() * step * .5, y + rnd() * step * .35], leafy = rnd() > .8, s = .75 + rnd() * .4; if (inPoly(p, pts) && keep.every(k => Math.hypot(k[0] - p[0], (k[1] - p[1]) * H) > 11)) r.push([p[0], p[1] * H, s, leafy]); }
  return r.slice(0, 70);
};
/** Один елемент у вибраному стилі карти: готовий рядок SVG */
const Art = ({ S, i, ctx, g, far }) => { const html = useMemo(() => artOf(S, i, ctx, far), [S, i, ctx, far]); return <g {...g} transform={i.pts || i.d ? undefined : `translate(${i.x} ${i.y * H}) rotate(${i.r || 0}) scale(${i.s || 1})`} dangerouslySetInnerHTML={{ __html: html }} />; };
/** Один елемент малюнка. g: додаткові властивості групи (для редактора) */
export const Piece = ({ i, g, far, keep, S, ctx, hide }) => hide ? <g {...g} opacity="0">{isLine(i.k) && <path d={isArea(i.k) ? blob(i.pts, far) : smooth(i.pts, far)} />}</g> : S ? <Art {...{ S, i, g, far, ctx }} /> : i.k === 'hill' ? <g {...g}><path d={blob(i.pts, far)} class="tr-hill" />{rings(i.pts, far).map((d, n) => <path key={n} d={d} class="tr-hill2" />)}</g> : isArea(i.k) ? <g {...g}><path d={blob(i.pts, far)} class={{ wood: 'tr-grove', water: 'tr-water', sand: 'tr-sand' }[i.k]} />{i.k === 'wood' && grove(i.pts, keep).map(([x, y, s, l], n) => <Tree key={n} {...{ x, y, s }} leafy={l} tone={n % 3 === 1} />)}</g>
  : isLine(i.k) ? <g {...g}><path d={smooth(i.pts, far)} class={'tr-' + i.k} />{i.k === 'road' && <path d={smooth(i.pts, far)} class="tr-roadm" />}</g>
    : <g {...g} transform={`translate(${i.x} ${i.y * H}) rotate(${i.r || 0}) scale(${i.s || 1})`}>{DRAW[i.k]?.()}</g>;
const LAYER = { hill: -1, sand: 0, water: 1, lake: 1, river: 1, wood: 2, path: 1.5, road: 1.6, bridge: 1.8, pier: 1.8 };
/** Порядок малювання: вода, доріжки, містки, решта згори вниз. Повертає [елемент, його номер у списку] */
export const layers = items => items.map((i, n) => [plain(i), n]).filter(([i]) => i).sort(([a, x], [b, y]) => (LAYER[a.k] ?? 3) - (LAYER[b.k] ?? 3) || ((LAYER[a.k] ?? 3) === 3 ? a.y - b.y : x - y));

/** Однакові лінії малюємо разом: тоді на перехрестях немає швів */
const runs = (items, far) => [...items.filter(i => !LINES.includes(i.k)), ...LINES.map(k => [k, items.filter(i => i.k === k)]).filter(([, l]) => l.length).map(([k, l]) => ({ k, d: l.map(i => smooth(i.pts, far)).join('') }))];
/** Малі значки стоять збоку від житла: біля великого фото трохи далі */
const satAt = (i, d) => ({ '--sx': Math.round(SAT[i % 4][0] * (d > 50 ? d / 44 * .92 : 1)) + 'px', '--sy': Math.round(SAT[i % 4][1] * (d > 50 ? d / 44 * .92 : 1)) + 'px' });
/** Обабіч поля на широкому екрані: рідкі дерева, але не на дорозі й не у воді, що виходять за край */
const around = items => {
  const rnd = seeded(23), segs = [], polys = [], r = [];
  items.forEach(i => { if (!i.pts) return; if (isArea(i.k)) return polys.push(i.pts.map(([x, y]) => [x + edge(x) * OUT, (y + edge(y) * OUT) * H])); [[0, 1], [i.pts.length - 1, i.pts.length - 2]].forEach(([a, b]) => { const z = beyond(i.pts[a], i.pts[b]); if (z) segs.push([[i.pts[a][0], i.pts[a][1] * H], z]); }); });
  for (let k = 0; k < 120; k++) { const right = rnd() > .5, x = right ? 104 + rnd() * 80 : -4 - rnd() * 80, y = -10 + rnd() * 145, l = rnd() > .7, s = .8 + rnd() * .5, p = [x, y]; if (segs.every(([a, b]) => segD(p, a, b) > 9) && !polys.some(q => inPoly(p, q)) && r.every(q => Math.hypot(q[0] - x, q[1] - y) > 9)) r.push([x, y, s, l]); }
  return r.sort((a, b) => a[1] - b[1]);
};
const MOVE = ['trees', 'fire', 'bush', 'flowers'], box = ({ k, x, y, s = 1 }) => { const [w, h] = SIZE[k]; return { left: x - w * s + '%', top: y - h * s / H + '%', width: w * s * 2 + '%', height: h * s * 2 / H + '%' }; };
/** Брижі на воді: [x, y, розмір, кут]. На річці пливуть за течією, на озері ледь гойдаються. Найбільше дванадцять */
const ripples = items => {
  const r = [];
  items.forEach(i => {
    if (i.k === 'lake') r.push([i.x - 4 * i.s, i.y - 2 * i.s, i.s, 0], [i.x + 5 * i.s, i.y + 2.5 * i.s, i.s, 0]);
    if (i.k === 'river') { const p = soft(i.pts); let was = 0; p.forEach((q, n) => { if (!n) return; const a = p[n - 1], d = Math.hypot(q[0] - a[0], (q[1] - a[1]) * H); was += d; if (was < 9 && p.length > 3) return; was = 0; r.push([(q[0] + a[0]) / 2, (q[1] + a[1]) / 2, .7, Math.atan2((q[1] - a[1]) * H, q[0] - a[0]) * 180 / Math.PI]); }); }
    if (i.k === 'water') { const xs = i.pts.map(p => p[0]), ys = i.pts.map(p => p[1]), f = (a, b) => [Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) * a, Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * b]; [[.35, .4], [.6, .6], [.55, .28], [.3, .7]].map(q => f(...q)).filter(q => inPoly(q, i.pts)).forEach(q => r.push([...q, 1.1, 0])); }
  }); return r.slice(0, 12);
};

/** Що підписуємо гостю: [слово, радіус дотику]. Дерева, кущі й доріжки зрозумілі й так */
const HINTS = { fire: ['Багаття', 20], bench: ['Лавка', 20], parking: ['Паркінг', 20], gate: ['Вхід', 20], play: ['Гойдалка', 20], pier: ['Пірс', 20], bridge: ['Місток', 20], lamp: ['Ліхтар', 16], flowers: ['Квітник', 18], lake: ['Ставок', 28], water: ['Озеро', 28], sand: ['Пляж', 24], hill: ['Пагорб', 24] };
/** Підказки назв: наводимо мишу або торкаємось; закривається саме за три секунди чи дотиком деінде. at(x, y): місце на екрані; busy: де вже стоять обʼєкти */
function Hints({ items, at, busy, w }) {
  const [on, set] = useState(null), t = useRef(), hide = () => { clearTimeout(t.current); set(null); };
  useEffect(() => { if (on == null) return; const f = e => { if (!e.target.closest?.('.tr-hint')) hide(); }; document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f); }, [on]);
  useEffect(() => () => clearTimeout(t.current), []);
  const l = items.map((i, n) => { const h = HINTS[i.k]; if (!h) return null; let c = [i.x, i.y]; if (i.pts) { c = [0, 1].map(k => i.pts.reduce((a, p) => a + p[k], 0) / i.pts.length); if (!inPoly(c, i.pts)) return null; } if (c.some(v => v < 1 || v > 99)) return null; const [x, y] = at(...c), road = i.k === 'gate' && items.some(q => q.k === 'road' && q.pts.some(p => Math.hypot(p[0] - i.x, (p[1] - i.y) * H) < 14)); return busy.some(p => Math.hypot(p.x - x, p.y - y) < 26) ? null : { n, x, y, r: h[1], name: road ? 'Вʼїзд' : h[0] }; }).filter(Boolean);
  return l.map(h => <button type="button" key={h.n} tabIndex={-1} class={'tr-hint' + (on === h.n ? ' on' : '') + (h.x < 60 ? ' l' : h.x > w - 60 ? ' r' : '') + (h.y < 60 ? ' b' : '')} style={{ '--x': h.x, '--y': h.y, '--hr': h.r + 'px' }} aria-label={h.name} onPointerEnter={e => { if (e.pointerType === 'mouse') { clearTimeout(t.current); set(h.n); } }} onPointerLeave={e => e.pointerType === 'mouse' && hide()}
    onClick={() => { clearTimeout(t.current); set(h.n); t.current = setTimeout(() => set(null), 3000); }}>{on === h.n && <span aria-hidden="true">{h.name}</span>}</button>);
}

/**
 * t: business.territory, photo: адреса фото тла, gProps(n): властивості елемента в редакторі, art: що намалювати поверх землі в тих самих 100×125 (шлях, рамка).
 * live: легкі рухи; fill: карта займає весь блок будь-якої форми; keep: де стоять обʼєкти (у лісі там галявина); zoom: масштаб пальцями, коліщатком і кнопками.
 * hints: назви багаття, лавки, паркінгу для гостя.
 * pins: [{id, x, y (%), label, sub, extra, keep: не ховати в кружечок, p: властивості Pin, sats: [{id, p, tip: {name, text, tone, go}}] малі значки поруч}]. exact: стоять рівно там, де поставлено (редактор).
 */
export function Territory({ t, photo, gProps, art, children, class: cls = '', svg, live, fill, keep, pins, pad = 0, zoom, exact, own, onPinch, viewRef, hints, day, ...p }) {
  const el = useRef(), LV0 = !photo && t?.style === 'live', [lok, setLok] = useState(''), [flip, setFlip] = useState(null), [lbad, setLbad] = useState(false), LV = LV0 && !lbad, [size, setSize] = useState(null), on = !!live && t?.live !== false, quiet = useCalm(el, on), src = t?.items || [], items = useMemo(() => gProps ? src : joined(src), [src, !gProps]), S = !photo && STYLE[t?.style] || null, [bad, setBad] = useState(null), R0 = useMemo(() => photo ? null : realOf(src, t?.style), [src, t?.style, photo]), R1 = R0 && R0.src !== bad ? R0 : null, WR = size || [0, 0], cover = useMemo(() => fill && R1 && WR[0] ? spread(R1, WR, pins || []) : null, [fill, R1, WR[0], WR[1], JSON.stringify((pins || []).map(n => [n.x, n.y]))]), R = fill && size && !cover ? null : R1, sp = n => { if (!R) return n; const [x, y] = R.to(n.x, n.y); return { x: Math.min(97, Math.max(3, x)), y: Math.min(98, Math.max(3, y)) }; }, move = on && !gProps && !photo && !S && !R, V = useView(el, { on: !!zoom, own, onPinch }), { k, big } = V; if (viewRef) viewRef.current = V.api;
  const want = fill || !!pins || LV, dayNow = new Date().toLocaleDateString('sv'), season = LV && (t.season || seasonOf(day || dayNow)), dark0 = LV && (t.hour ? t.hour === 'night' : !(day && day > dayNow) && isNight()), dark = LV && (flip ?? dark0); useLayoutEffect(() => { if (!want) return; const e = el.current, g = () => setSize(s => s?.[0] === e.clientWidth && s[1] === e.clientHeight ? s : [e.clientWidth, e.clientHeight]); g(); const o = new ResizeObserver(g); o.observe(e); return () => o.disconnect(); }, [want]);
  const [W, HH] = size || [0, 0], fw = R && cover ? cover.w : fill ? Math.min(W, HH * .8) : W, fh = fill ? fw * H : HH, fx = R && cover ? cover.x : (W - fw) / 2, fy = R && cover ? cover.y : (HH - fh) / 2, f = fill && size ? { width: fw, height: fh, left: fx, top: fy } : undefined;
  const tight = pins && (pins.length > 12 || W < 420 && pins.length > 7), D = tight ? 38 : 44, big1 = tight ? 52 : 64, P = (pins || []).map(n => [n, sp(n)]).map(([n, c]) => ({ id: n.id, ...(n.p?.pic && { d: big1 }), x: fx + c.x * fw / 100, y: fy + c.y * fh / 100, label: n.label, sub: n.sub, extra: n.extra, sats: n.sats?.length || 0, keep: n.keep, rank: n.rank })), key = JSON.stringify(P);
  const put = useMemo(() => W ? arrange(P, { k, w: W, h: HH, D, top: pad, exact, group: !exact && k < MAX * .98, far: k < MAX * .98 ? 26 : 44, ui: zoom && k < 1.02 ? [W - 58, HH - (LV && !own ? 147 : 104), W, HH] : null }) : [], [key, k, W, HH, D, pad, exact, LV]); const by = id => pins.find(n => n.id === id), xy = q => ({ '--x': q.x, '--y': q.y, '--dx': q.dx + 'px', '--dy': q.dy + 'px' });
  const side = useMemo(() => fill && !photo && !R && items.length ? around(items) : [], [fill, items, photo, R]), ctx = useMemo(() => S && context(items, keep), [S, items, JSON.stringify(keep)]), drawn = useMemo(() => S && !gProps ? runs(items, !!fill) : items, [S, items, !gProps, fill]), [over1, setOver] = useState(null), rip = useMemo(() => move ? ripples(items) : [], [move, items]);
  // Малий значок (чан, сауна): наводимо мишу, і видно, що це й скільки коштує. На телефоні перший дотик показує те саме з кнопкою
  const [tip, setTip] = useState(null), how = useRef('mouse'), tipAt = (s, e, held) => { const a = el.current.getBoundingClientRect(), q = e.querySelector('.tr-dot').getBoundingClientRect(), top = q.top - a.top, up = top > 130, x = q.left + q.width / 2 - a.left; setOver(null); setTip({ s, held, up, x: Math.min(W - 118, Math.max(118, x)), y: up ? top - 8 : q.bottom - a.top + 8 }); };
  useEffect(() => { if (!tip?.held) return; const f = e => { if (!e.target.closest?.('.tr-tip,.sat')) setTip(null); }; document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f); }, [tip]); useEffect(() => setTip(null), [k, t]);
  const tips = s => s.tip ? { onPointerDown: e => { how.current = e.pointerType; }, onPointerEnter: e => e.pointerType === 'mouse' && tipAt(s, e.currentTarget), onPointerLeave: e => e.pointerType === 'mouse' && setTip(null), onFocus: e => e.currentTarget.matches(':focus-visible') && tipAt(s, e.currentTarget), onBlur: () => setTip(x => x?.held ? x : null), onClick: e => { if (how.current === 'touch' && tip?.s.id !== s.id) return tipAt(s, e.currentTarget, true); setTip(null); s.p.onClick?.(e); } } : {};
  const near = l => { const q = P.filter(n => l.includes(n.id)); V.api.box([Math.min(...q.map(n => n.x)), Math.min(...q.map(n => n.y)), Math.max(...q.map(n => n.x)), Math.max(...q.map(n => n.y))]); };
  // Наводимо мишу на фото: поруч зʼявляється велике фото з назвою. На телефоні те саме показує картка під картою
  const show = (n, e) => { const a = el.current.getBoundingClientRect(), r = e.querySelector('.tr-dot').getBoundingClientRect(), x = r.left + r.width / 2 - a.left, top = r.top - a.top, up = top > 262 || top > a.height - (r.bottom - a.top); setOver({ id: n.id, up, x: Math.min(W - 104, Math.max(104, x)), y: up ? top - 12 : r.bottom - a.top + 12 }); };
  return <div class={['tr', cls, fill && 'fill', quiet && 'calm', D < 44 && 'm2', S && `st st-${S.id}`, (S?.dark || R?.dark || dark && lok) && 'night', (R || LV && lok) && 'real', zoom && 'z', big && 'zoomed'].filter(Boolean).join(' ')} ref={el} {...p}>
    <div class="tr-a" style={S ? { '--sbg': S.bg } : undefined} ref={V.art}>
      {photo && fill && <img src={photo} alt="" class="tr-bg blur" draggable={false} />}
      {LV && W > 0 && <Live {...{ items: src, pins: pins || [], season, size }} night={dark} edit={!!own} still={quiet} onOk={() => setLok('1')} onBad={() => { setLbad(true); setLok(''); }} />}
      {move && !(LV && lok) && <i class="tr-shade" aria-hidden="true" />}
      <div class="tr-f" style={f}>
        {R && <><img src={R.mini} alt="" class="tr-bg" draggable={false} /><Real key={R.src} src={R.src} onBad={() => setBad(R.src)} /></>}
        {photo && <img src={photo} alt="" class="tr-bg" draggable={false} />}
        {!R && !(LV && lok && !gProps) && <svg viewBox="0 0 100 125" aria-hidden={gProps ? undefined : 'true'} {...svg}>{S && <g dangerouslySetInnerHTML={{ __html: `<rect x="-400" y="-400" width="900" height="925" fill="${S.bg}"/>${under(S)}${side.map(([x, y, s, l], n) => sideTree(S, x, y, s, l ? .9 : n % 3 / 4)).join('')}` }} />}{!S && side.map(([x, y, s, l], n) => <Tree key={'s' + n} {...{ x, y, s }} leafy={l} tone={n % 2 === 0} />)}{layers(drawn).filter(([i]) => !move || !MOVE.includes(i.k)).map(([i, n]) => <Piece key={n} i={i} hide={LV && !!lok} g={gProps?.(n)} far={!!fill} keep={keep} S={S} ctx={ctx} />)}{S && over(S) && <g dangerouslySetInnerHTML={{ __html: over(S) }} pointer-events="none" />}</svg>}
        {move && !(LV && lok) && <div class="tr-live" aria-hidden="true">{rip.map(([x, y, s, a], n) => <span key={n} class={a ? 'tr-rip flow' : 'tr-rip'} style={{ left: x + '%', top: y + '%', width: 7 * s + '%', transform: a ? `rotate(${Math.round(a)}deg)` : undefined }}><svg viewBox="0 0 14 4" style={{ animationDelay: -n * 1.3 + 's' }}><path d="M1 2q1.500-1.500 3 0t3 0t3 0t3 0" class="tr-wave" /></svg></span>)}{items.filter(i => MOVE.includes(i.k)).sort((a, b) => a.y - b.y).map((i, n) => { const [w, h] = SIZE[i.k]; return <svg key={n} class={'tr-el ' + i.k} viewBox={`${-w} ${-h} ${w * 2} ${h * 2}`} style={{ ...box(i), animationDelay: -(n * 1.7 % 6) + 's' }}>{DRAW[i.k]()}</svg>; })}</div>}
        {typeof art === 'function' ? art(k, R) : art}
      </div>
    </div>
    <div class="tr-p" ref={V.pins}>
      {hints && W > 0 && <Hints items={items} at={(x, y) => { const c = sp({ x, y }); return [fx + c.x * fw / 100, fy + c.y * fh / 100]; }} busy={P} w={W} />}
      {put.map(q => { if (q.ids) { const l = q.ids.map(by); return <button type="button" key={'g' + q.ids[0]} class={['tr-pin', 'group', l.every(n => n.p?.busy) && 'busy'].filter(Boolean).join(' ')} style={xy(q)} aria-label={`${cnt(l.length, 'обʼєкт', 'обʼєкти', 'обʼєктів')} поруч: ${l.map(n => n.label).join(', ')}. Наблизити`} onClick={() => near(q.ids)}><span class="tr-b"><span class="tr-dot">{l.length}</span></span></button>; }
        const n = by(q.id); return n && <Fragment key={n.id}><Pin {...n.p} style={xy(q)} name={n.p?.name || n.label} label={n.label} rows={lines(n)} tag={q.tag} lx={q.lx} up={q.up} low={n.sats?.length > 0} {...(n.p?.pic && { px: big1, onPointerEnter: e => e.pointerType === 'mouse' && show(n, e.currentTarget), onPointerLeave: () => setOver(null) })} />{n.sats?.map((s, i) => <Sat key={s.id} {...s.p} {...tips(s)} style={{ ...xy(q), ...satAt(i, n.p?.pic ? big1 : 44) }} />)}</Fragment>; })}
    </div>
    {over1 && by(over1.id) && <span class={'tr-look' + (over1.up ? ' up' : '')} style={{ left: over1.x, top: over1.y }} aria-hidden="true"><img src={photoUrl(by(over1.id).p.pic)} alt="" decoding="async" /><b>{by(over1.id).label}</b>{[by(over1.id).more, [by(over1.id).sub, by(over1.id).extra].filter(Boolean).join(' · ')].filter(Boolean).map(x => <small key={x}>{x}</small>)}</span>}
    {tip && <span class={'tr-tip' + (tip.up ? ' up' : '') + (tip.held ? ' held' : '')} style={{ left: tip.x, top: tip.y }} role="status"><b>{tip.s.tip.name}</b><small class={tip.s.tip.tone}>{tip.s.tip.tone === 'ok' && <Icon n="check" s={14} w={2.6} />}{tip.s.tip.text}</small>{tip.held && tip.s.tip.go && <button type="button" onClick={e => { setTip(null); tip.s.p.onClick?.(e); }}>{tip.s.tip.go}</button>}</span>}
    {children}
    {zoom && <div class="tr-ui"><span class="tr-z">{LV && lok && !own && <button type="button" aria-label={dark ? 'Показати вдень' : 'Показати ввечері'} onClick={() => setFlip(!dark)}><Icon n={dark ? 'sun' : 'moon'} s={20} /></button>}<button type="button" aria-label="Наблизити карту" disabled={k >= MAX * .98} onClick={() => V.api.by(1.7)}><Icon n="plus" s={20} /></button><button type="button" aria-label="Віддалити карту" disabled={!big} onClick={() => V.api.by(1 / 1.7)}><Icon n="minus" s={20} /></button></span></div>}
    {zoom && big && <button type="button" class="tr-ui tr-all" onClick={V.api.home}>Уся територія</button>}
    {t?.osm && !photo && <small class={zoom ? 'tr-osm l' : 'tr-osm'} translate="no">© OpenStreetMap, OpenMapTiles</small>}
  </div>;
}

/** Блок іншої форми, ніж картинка: збільшуємо її, щоб заповнила все. Якщо тоді зникла б хоч одна позначка, повертаємо null: лишається мальована карта, вона сягає будь-якого краю */
const spread = (R, [W, h], pins) => { const w = Math.max(W, h * .8), q = pins.map(n => R.to(n.x, n.y)), one = (size, box, at, a, b) => { const lo = box - size; if (lo > -1) return 0; const l = at.map(v => v / 100 * size); if (!l.length) return lo / 2; const x = Math.min(0, Math.max(lo, box / 2 - (Math.min(...l) + Math.max(...l)) / 2)); return Math.min(...l) + x < a || Math.max(...l) + x > box - b ? null : x; }, x = one(w, W, q.map(p => p[0]), 26, 26), y = one(w * H, h, q.map(p => p[1]), 28, 44); return x == null || y == null ? null : { w, x, y }; };
/** Велика картинка місцевості: поки вантажиться, видно малу. Не завантажилася: лишається мальована карта */
function Real({ src, onBad }) { const [on, set] = useState(false); return <img src={src} alt="" class={'tr-bg tr-real' + (on ? ' on' : '')} draggable={false} decoding="async" onLoad={() => set(true)} onError={onBad} />; }

/** Що зараз з обʼєктом: слово, іконка й колір разом (колір ніколи не сам) */
export const STATES = { free: ['Вільно', 'check'], in: ['Живуть', 'user'], busy: ['Зайнято', 'clock'], today: ['Заїзд сьогодні', 'key'], out: ['Виїзд сьогодні', 'door'], booked: ['Заброньовано', 'calendar'], clean: ['Прибрати', 'broom'], closed: ['Закрито', 'lock'] };
/**
 * Обʼєкт на карті: біле коло з іконкою, під ним назва й ціна. at = unit.map {x,y}; busy сіре; sel обране; hot підсвічене з картки; label назва, rows рядки під нею, tag: що вміщується ('full' | 'name' | null).
 * Лише для власника: st (ключ STATES), lit (хтось живе: мʼяке світло довкола), puff (steam | smoke), broom, gift.
 */
/** Скільки часу лишилося: кільце довкола зайнятого, з кожною хвилиною коротшає */
const Ring = ({ v }) => <svg class="tr-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" /><circle cx="50" cy="50" r="46" pathLength="100" stroke-dasharray={`${Math.max(3, Math.round(v * 100))} 100`} /></svg>;
/** Фото в позначці. Не завантажилося: лишається іконка */
const Shot = ({ p, icon, s }) => { const [bad, set] = useState(false); return bad ? <Icon n={icon} s={s} /> : <img src={thumbUrl(p)} alt="" draggable={false} decoding="async" onError={e => bigIfNot(p)(e) || set(true)} />; };
/** Дотик: позначка мʼяко пружинить. Рухаємо той самий елемент, а не малюємо наново: інакше фото на мить стає білим */
const spring = e => { if (!calm()) e.currentTarget.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(.9)', offset: .22 }, { transform: 'scale(1.09)', offset: .55 }, { transform: 'scale(.985)', offset: .8 }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' }); };
const Bub = ({ icon, pic, st, done, broom, gift, puff, ring, sel, s = 22 }) => { return <span class="tr-b" onClick={spring}>{sel && <svg class="tr-sel" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="47" pathLength="100" /></svg>}{puff && <span class={'tr-puff ' + puff}><i /><i /><i /></span>}{ring != null && <Ring v={ring} />}<span class="tr-dot">{pic ? <Shot key={pic} p={pic} icon={icon} s={s} /> : <Icon n={icon} s={s} />}</span>{done ? <span class="tr-bd done"><Icon n="check" s={14} w={2.6} /></span> : broom ? <span class="tr-bd broom"><Icon n="broom" s={14} /></span> : gift ? <span class="tr-bd gift"><Icon n="gift" s={14} /></span> : st && <span class="tr-bd"><Icon n={STATES[st][1]} s={12} w={2.4} /></span>}</span>; };
const cls = (...l) => l.filter(Boolean).join(' '), said = (name, st, rows) => [...new Set([name, st && STATES[st][0], ...rows || []].filter(Boolean))].join(', ');
export const Pin = ({ at, style, pic, px, icon, label, rows = [], tag = 'full', lx = 0, low, up, name, sel, busy, hot, st, lit, puff, broom, gift, done, ring, class: c = '', ...p }) => <button type="button" class={cls('tr-pin', sel && 'on', busy && 'busy', done && 'done', hot && 'hot', lit && 'lit', st && 's-' + st, pic && 'pic', c)} style={pic && px ? { ...style, '--r': px / 2 + 'px' } : style} aria-pressed={!!sel} aria-label={said(name, st, rows)} {...p}>
  <Bub {...{ icon, pic, st, done, broom, gift, puff, ring, sel }} />{label && <span class={cls('tr-tag', !tag && 'no', tag === 'name' && 'nm', low && 'low', up && 'up')} style={lx ? { '--lx': lx + 'px' } : undefined}><b>{label}</b>{rows.map((r, i) => <small key={i}>{r}</small>)}</span>}</button>;
/** Малий значок поруч із житлом: чан, сауна */
const Sat = ({ style, icon, pic: _p, name, sel, busy, st, puff: _, done, ring, class: c = '', ...p }) => <button type="button" class={cls('tr-pin sat', sel && 'on', busy && 'busy', done && 'done', st && 's-' + st, c)} style={style} aria-pressed={!!sel} aria-label={said(name, st)} {...p}><Bub icon={icon} done={done} ring={ring} sel={sel} s={16} /></button>;

/** Кілька територій: яку показуємо. nodes із layout(). Обрали обʼєкт з іншої, то перемикаємось самі. → [карта, її код або null, перемикач] */
/** count(вузли території): { free, on } скільки там вільного й скільки вже обрав гість (обране вільним не рахуємо), words: як це назвати. Де вільне є, а на відкритій немає, та кнопка помітна. ctl: [код, set] ззовні, коли карту перемикає сторінка */
export function useSheets(T, nodes, sel, count, ctl, one = 'вільний') {
  const own = useState(null), [m, set] = ctl || own, list = T?.more?.length ? [{ id: null, name: T.name || 'Головна', items: T.items, photo: T.photo }, ...T.more].filter(x => nodes.some(u => u.map && (u.map.m || null) === x.id)) : [], s = typeof sel === 'string' && nodeOf(nodes, sel), cur = list.find(x => x.id === m) || list[0], num = x => count?.(nodes.filter(u => u.map && (u.map.m || null) === x.id)) ?? null, say = c => [c.on > 0 && `${c.on} обрано`, c.free > 0 && cnt(c.free, one, 'вільні', 'вільних')].filter(Boolean).join(', ') || 'усе зайнято';
  useEffect(() => { if (s?.map && list.length > 1) set(s.map.m || null); }, [sel]);
  return [cur ? { ...T, items: cur.items, photo: cur.photo } : T, cur?.id || null, list.length > 1 && <div class="tr-sh" role="group" aria-label="Територія">{list.map(x => <button type="button" key={x.id} class={x !== cur && num(x)?.free > 0 && num(cur)?.free === 0 ? 'has' : undefined} aria-pressed={x === cur} onClick={() => set(x.id)}>{x.name}{(c => c != null && <small>{say(c)}</small>)(num(x))}</button>)}</div>];
}
