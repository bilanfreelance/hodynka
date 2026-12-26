// Карта території: одна картинка для власника й гостя. Поле завжди 4:5, координати у відсотках, тож карта однакова на всіх екранах.
// Шари знизу вгору: земля й вода (один нерухомий SVG) → живе (дерева, хвилі, вогонь: маленькі окремі шари, рухаємо лише transform і opacity) → обʼєкти.
// Одна спокійна зелена карта цілий рік: без пір року, погоди й ночі.
import { spread } from './territory-spread.js'; import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from './ui.jsx';
import { DRAW, SIZE, Tree, r1, seeded } from './territory-art.jsx'; import { useCalm } from './territory-live.js';
import './territory.css';

const H = 1.25, OUT = 90;
const curve = (p, closed) => p.slice(closed ? 0 : 1).map((b, j) => {
  const i = closed ? j : j + 1, n = p.length, a = closed ? p[(i - 1 + n) % n] : p[i - 1], z = closed ? p[(i - 2 + n) % n] : p[i - 2] || a, c = closed ? p[(i + 1) % n] : p[i + 1] || b, k = (u, v, w, s) => r1(u + s * (w - v) / 6);
  return `C${k(a[0], z[0], b[0], 1)} ${k(a[1], z[1], b[1], 1)} ${k(b[0], a[0], c[0], -1)} ${k(b[1], a[1], c[1], -1)} ${r1(b[0])} ${r1(b[1])}`;
}).join('');
const edge = v => v <= 2 ? -1 : v >= 98 ? 1 : 0;
/** Кінець лінії на краю карти: куди вона йде далі, за край (широкий екран показує більше, ніж поле) */
const beyond = (a, b) => { if (!edge(a[0]) && !edge(a[1])) return null; let dx = a[0] - b[0], dy = (a[1] - b[1]) * H; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n; if (edge(a[0]) && dx * edge(a[0]) < .5) dx = edge(a[0]) * .8; if (edge(a[1]) && !edge(a[0]) && dy * edge(a[1]) < .5) dy = edge(a[1]) * .8; return [a[0] + dx * OUT, a[1] * H + dy * OUT]; };
/** Плавна лінія через точки [[x,y],…] (Катмулл-Ром), у координатах малюнка 100×125. far: продовжити за край */
const soft = l => l.length < 4 ? l : l.map((p, i) => i && i < l.length - 1 ? [0, 1].map(k => (l[i - 1][k] + 2 * p[k] + l[i + 1][k]) / 4) : p);
export const smooth = (pts, far) => {
  const p = soft(pts).map(([x, y]) => [x, y * H]); if (p.length < 2) return ''; const a = far && beyond(pts[0], pts[1]), z = far && beyond(pts[pts.length - 1], pts[pts.length - 2]);
  return (a ? `M${r1(a[0])} ${r1(a[1])}L` : 'M') + `${r1(p[0][0])} ${r1(p[0][1])}` + curve(p) + (z ? `L${r1(z[0])} ${r1(z[1])}` : '');
};
/** Замкнена пляма: ліс, вода, пісок. far: частина на самому краю тягнеться за край */
export const blob = (pts, far) => { const p = pts.map(([x, y]) => [far ? x + edge(x) * OUT : x, (far ? y + edge(y) * OUT : y) * H]); return p.length < 3 ? '' : `M${r1(p[p.length - 1][0])} ${r1(p[p.length - 1][1])}` + curve(p, true) + 'Z'; };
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
export const PIECES = { path: ['Доріжка', 'map'], road: ['Дорога', 'map'], river: ['Річка', 'pool'], water: ['Озеро', 'pool'], wood: ['Ліс', 'tree'], sand: ['Пляж', 'sun'], lake: ['Ставок', 'pool'], trees: ['Дерева', 'tree'], bush: ['Кущ', 'tree'], flowers: ['Квіти', 'sparkle'], rock: ['Камінь', 'map'], fire: ['Багаття', 'flame'], lamp: ['Ліхтар', 'sun'], bench: ['Лавка', 'bed'], parking: ['Паркінг', 'parking'], bridge: ['Місток', 'map'], pier: ['Пірс', 'map'], play: ['Гойдалка', 'kid'], gate: ['Вхід', 'door'] };
const LINES = ['river', 'path', 'road'], AREAS = ['wood', 'water', 'sand'];
/** Малюємо пальцем, а не ставимо */
export const isLine = k => LINES.includes(k) || AREAS.includes(k), isArea = k => AREAS.includes(k);

export const inPoly = ([x, y], l) => { let r = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < (l[j][0] - l[i][0]) * (y - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) r = !r; return r; };
/** Дерева всередині лісу: рівно розкидані, завжди ті самі, дальші вище. keep: де стоять обʼєкти, там галявина */
const grove = (pts, keep = []) => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), rnd = seeded(Math.round(xs[0] * 97 + ys[0] * 31)), r = [], step = Math.max(8, Math.sqrt((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) / 40));
  for (let y = Math.min(...ys); y <= Math.max(...ys); y += step * .85) for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) { const p = [x + rnd() * step * .5, y + rnd() * step * .35], leafy = rnd() > .8, s = .75 + rnd() * .4; if (inPoly(p, pts) && keep.every(k => Math.hypot(k[0] - p[0], (k[1] - p[1]) * H) > 11)) r.push([p[0], p[1] * H, s, leafy]); }
  return r.slice(0, 70);
};
/** Один елемент малюнка. g: додаткові властивості групи (для редактора) */
export const Piece = ({ i, g, far, keep }) => isArea(i.k) ? <g {...g}><path d={blob(i.pts, far)} class={{ wood: 'tr-grove', water: 'tr-water', sand: 'tr-sand' }[i.k]} />{i.k === 'wood' && grove(i.pts, keep).map(([x, y, s, l], n) => <Tree key={n} {...{ x, y, s }} leafy={l} tone={n % 3 === 1} />)}</g>
  : isLine(i.k) ? <g {...g}><path d={smooth(i.pts, far)} class={'tr-' + i.k} />{i.k === 'road' && <path d={smooth(i.pts, far)} class="tr-roadm" />}</g>
    : <g {...g} transform={`translate(${i.x} ${i.y * H}) rotate(${i.r || 0}) scale(${i.s || 1})`}>{DRAW[i.k]?.()}</g>;
const LAYER = { sand: 0, water: 1, lake: 1, river: 1, wood: 2, path: 1.5, road: 1.6, bridge: 1.8, pier: 1.8 };
/** Порядок малювання: вода, доріжки, містки, решта згори вниз. Повертає [елемент, його номер у списку] */
export const layers = items => items.map((i, n) => [i, n]).sort(([a, x], [b, y]) => (LAYER[a.k] ?? 3) - (LAYER[b.k] ?? 3) || ((LAYER[a.k] ?? 3) === 3 ? a.y - b.y : x - y));

const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy, t = q ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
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

/**
 * t: business.territory, photo: адреса фото тла, gProps(n): властивості елемента в редакторі, children: обʼєкти поверх (<Pin>).
 * live: легкі рухи; fill: карта займає весь блок будь-якої форми; keep: де стоять обʼєкти (у лісі там галявина).
 */
export function Territory({ t, photo, gProps, children, class: cls = '', svg, live, fill, many = 0, keep, pins, pad = 0, ...p }) {
  const el = useRef(), [f, setF] = useState(null), on = !!live && t?.live !== false, calm = useCalm(el, on), src = t?.items || [], items = useMemo(() => gProps ? src : joined(src), [src, !gProps]), move = on && !gProps && !photo;
  useLayoutEffect(() => { if (!fill) return setF(null); const e = el.current, g = () => { const w = e.clientWidth, h = e.clientHeight, a = Math.min(w, h * .8); setF({ width: a, height: a * H, left: (w - a) / 2, top: (h - a * H) / 2 }); }; g(); const o = new ResizeObserver(g); o.observe(e); return () => o.disconnect(); }, [fill]);
  const [size, setSize] = useState(null), key = pins && JSON.stringify(pins); useLayoutEffect(() => { if (!key) return; const e = el.current.querySelector('.tr-f'), g = () => setSize(s => s?.[0] === e.clientWidth && s[1] === e.clientHeight ? s : [e.clientWidth, e.clientHeight]); g(); const o = new ResizeObserver(g); o.observe(e); return () => o.disconnect(); }, [!key]);
  const tight = many > 24 ? 'm3' : many > 12 || size?.[0] < 420 && many > 7 ? 'm2' : '', at = useMemo(() => pins && size?.[0] ? spread(pins, size[0], size[1], { m3: 32, m2: 38 }[tight] || 44, 64, pad) : {}, [key, size, tight, pad]);
  const side = useMemo(() => fill && !photo && items.length ? around(items) : [], [fill, items, photo]), rip = useMemo(() => move ? ripples(items) : [], [move, items]);
  return <div class={['tr', cls, fill && 'fill', calm && 'calm', tight].filter(Boolean).join(' ')} ref={el} {...p}>
    {photo && fill && <img src={photo} alt="" class="tr-bg blur" draggable={false} />}
    {move && <i class="tr-shade" aria-hidden="true" />}
    <div class="tr-f" style={f || undefined}>
      {photo && <img src={photo} alt="" class="tr-bg" draggable={false} />}
      <svg viewBox="0 0 100 125" aria-hidden={gProps ? undefined : 'true'} {...svg}>{side.map(([x, y, s, l], n) => <Tree key={'s' + n} {...{ x, y, s }} leafy={l} tone={n % 2 === 0} />)}{layers(items).filter(([i]) => !move || !MOVE.includes(i.k)).map(([i, n]) => <Piece key={n} i={i} g={gProps?.(n)} far={!!fill} keep={keep} />)}</svg>
      {move && <div class="tr-live" aria-hidden="true">{rip.map(([x, y, s, a], n) => <span key={n} class={a ? 'tr-rip flow' : 'tr-rip'} style={{ left: x + '%', top: y + '%', width: 7 * s + '%', transform: a ? `rotate(${Math.round(a)}deg)` : undefined }}><svg viewBox="0 0 14 4" style={{ animationDelay: -n * 1.3 + 's' }}><path d="M1 2q1.500-1.500 3 0t3 0t3 0t3 0" class="tr-wave" /></svg></span>)}{items.filter(i => MOVE.includes(i.k)).sort((a, b) => a.y - b.y).map((i, n) => { const [w, h] = SIZE[i.k]; return <svg key={n} class={'tr-el ' + i.k} viewBox={`${-w} ${-h} ${w * 2} ${h * 2}`} style={{ ...box(i), animationDelay: -(n * 1.7 % 6) + 's' }}>{DRAW[i.k]()}</svg>; })}</div>}
      {typeof children === 'function' ? children(u => at[u.id] || u.map) : children}
    </div>
    {t?.osm && !photo && <small class="tr-osm" translate="no">© OpenStreetMap, OpenMapTiles</small>}
  </div>;
}

/** Що зараз з обʼєктом: слово, іконка й колір разом (колір ніколи не сам) */
export const STATES = { free: ['Вільно', 'check'], in: ['Живуть', 'user'], busy: ['Зайнято', 'clock'], today: ['Заїзд сьогодні', 'key'], out: ['Виїзд сьогодні', 'door'], booked: ['Заброньовано', 'calendar'], clean: ['Прибрати', 'broom'], closed: ['Закрито', 'lock'] };
/**
 * Обʼєкт на карті: біле коло з іконкою, під ним назва й ціна. at = unit.map {x,y}; busy сіре; sel обране; hot підсвічене з картки; label назва, sub ціна чи стан.
 * Лише для власника: st (ключ STATES), lit (хтось живе: мʼяке світло довкола), puff (steam | smoke), broom, gift.
 */
export const Pin = ({ at, icon, label, sub, name, sel, busy, hot, st, lit, puff, broom, gift, has, done, onClick, class: cls = '', ...p }) => {
  const [pop, set] = useState(0);
  return <button type="button" class={['tr-pin', sel && 'on', busy && 'busy', done && 'done', hot && 'hot', lit && 'lit', st && 's-' + st, cls].filter(Boolean).join(' ')} style={{ left: at.x + '%', top: at.y + '%' }} aria-pressed={!!sel} aria-label={[name, st && STATES[st][0], sub].filter(Boolean).join(', ')} onClick={e => { set(x => x + 1); onClick?.(e); }} {...p}>
    <span class="tr-b" key={pop} data-pop={pop > 0 || undefined}>{puff && <span class={'tr-puff ' + puff}><i /><i /><i /></span>}<span class="tr-dot"><Icon n={icon} s={22} /></span>{done ? <span class="tr-bd done"><Icon n="check" s={14} w={2.6} /></span> : broom ? <span class="tr-bd broom"><Icon n="broom" s={14} /></span> : gift ? <span class="tr-bd gift"><Icon n="gift" s={14} /></span> : st && <span class="tr-bd"><Icon n={STATES[st][1]} s={12} w={2.4} /></span>}</span>
    {label && <span class="tr-tag"><b>{label}{has?.map(i => <Icon key={i} n={i} s={14} />)}</b>{sub && <small>{sub}</small>}</span>}</button>;
};

/** Кілька територій: яку показуємо. Обрали обʼєкт з іншої, то перемикаємось самі. → [карта, її код або null, перемикач] */
export function useSheets(T, units, sel) {
  const [m, set] = useState(null), list = T?.more?.length ? [{ id: null, name: T.name || 'Головна', items: T.items, photo: T.photo }, ...T.more].filter(x => units.some(u => u.map && (u.map.m || null) === x.id)) : [], s = typeof sel === 'string' && units.find(u => u.id === sel), cur = list.find(x => x.id === m) || list[0];
  useEffect(() => { if (s?.map && list.length > 1) set(s.map.m || null); }, [sel]);
  return [cur ? { ...T, items: cur.items, photo: cur.photo } : T, cur?.id || null, list.length > 1 && <div class="tr-sh" role="group" aria-label="Територія">{list.map(x => <button type="button" key={x.id} aria-pressed={x === cur} onClick={() => set(x.id)}>{x.name}</button>)}</div>];
}
