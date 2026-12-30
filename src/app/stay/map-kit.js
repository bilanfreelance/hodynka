// Дрібне для редактора карти: розміри частин, готові заготовки, де поставити новий обʼєкт.
import { inPoly, isArea, isLine } from '../../shared/territory.jsx';
export const H = 1.25, clamp = (v, a = 0, b = 100) => Math.min(b, Math.max(a, v)), r1 = n => Math.round(n * 10) / 10;
/** Половина ширини й висоти малюнка при масштабі 1, в одиницях поля 100×125 */
export const SIZE = { lake: [16, 12.5], trees: [8, 6.5], parking: [4.5, 4.5], bridge: [6.5, 3.5], pier: [6, 3.5], fire: [4.5, 4.5], gate: [4.5, 4.5], bush: [5, 4], flowers: [5, 4.5], rock: [5, 4], lamp: [3, 5.5], bench: [4.5, 4.5], play: [5, 5], peak: [14, 10], pool: [6, 3.8], round: [4.3, 4.3], tree: [3.6, 3.6], fir: [3.6, 3.6] };
export const BORN = { lake: 1.2, trees: 1.2, parking: 1.4, bridge: 1.3, pier: 1.3, fire: 1.4, gate: 1.4, tree: 1, fir: 1, peak: 1 }, TURN = ['peak', 'lake', 'bridge', 'pier', 'pool'];
/** Що ставимо одним дотиком і що малюємо пальцем: два ряди палітри */
export const PUT = ['trees', 'lake', 'parking', 'gate', 'fire', 'bench', 'lamp', 'flowers', 'bush', 'bridge', 'pier', 'play', 'rock'], INK = ['path', 'road', 'river', 'water', 'wood', 'sand', 'hill'];
/** Те, що вміє лише жива карта */
export const PUT2 = ['peak', 'pool', 'round', 'tree', 'fir', 'trees', 'lake', 'parking', 'gate', 'fire', 'bench', 'lamp', 'flowers', 'bush', 'bridge', 'pier', 'play', 'rock'], INK2 = ['mount', 'wood', 'pine', 'leaf', 'water', 'path', 'road', 'river', 'beach', 'reed', 'stones', 'lamps', 'basin', 'yard', 'hill'];
export const INKTEXT = { mount: 'Обведи, де гори', pine: 'Обведи сосновий ліс', leaf: 'Обведи листяний гай', beach: 'Веди вздовж берега, де пляж', reed: 'Веди вздовж берега, де очерет', stones: 'Веди вздовж берега, де каміння', lamps: 'Веди вздовж доріжки, де ліхтарі', basin: 'Обведи басейн', yard: 'Обведи бруківку', path: 'Малюй доріжку', road: 'Малюй дорогу', river: 'Малюй річку', water: 'Обведи озеро', wood: 'Обведи ліс', sand: 'Обведи пляж', hill: 'Обведи пагорб' };

const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy, t = q ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q, 0, 1) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
export const U = ([x, y]) => [x, y * H];
const back = ([x, y]) => [r1(x), r1(y / H)];
/** Прямокутник з кутка a в куток b. Майже квадрат стає квадратом */
export const boxOf = (a, b) => { let w = b[0] - a[0], h = (b[1] - a[1]) * H; if (Math.abs(Math.abs(w) - Math.abs(h)) < Math.max(Math.abs(w), Math.abs(h)) * .1) { const m = Math.min(Math.abs(w), Math.abs(h)); w = Math.sign(w) * m; h = Math.sign(h) * m; } const x = r1(a[0] + w), y = r1(a[1] + h / H), [p, q] = a.map(r1); return [[p, q], [x, q], [x, y], [p, y]]; };
/** Пряма: майже рівна стає рівною */
export const lineOf = (a, b) => { const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]) * H; return [a.map(r1), [r1(dx < dy * .09 ? a[0] : b[0]), r1(dy < dx * .09 ? a[1] : b[1])]]; };
const inside = l => l.every(q => q[0] >= 0 && q[0] <= 100 && q[1] >= 0 && q[1] <= 100);
/** Потягли куток j до точки p: протилежний стоїть, кути лишаються прямими. null: не вміщується на карті */
export const cornerTo = (pts, j, p) => { const l = pts.map(U), o = l[(j + 2) % 4], n1 = (j + 1) % 4, n2 = (j + 3) % 4, ax = q => { const d = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1; return [(q[0] - o[0]) / d, (q[1] - o[1]) / d]; }, a = ax(l[n1]), b = ax(l[n2]), c = U(p), m = v => Math.max(3, (c[0] - o[0]) * v[0] + (c[1] - o[1]) * v[1]), s = m(a), t = m(b), r = []; r[(j + 2) % 4] = o; r[n1] = [o[0] + a[0] * s, o[1] + a[1] * s]; r[n2] = [o[0] + b[0] * t, o[1] + b[1] * t]; r[j] = [r[n1][0] + b[0] * t, r[n1][1] + b[1] * t]; const f = r.map(back); return inside(f) ? f : null; };
/** Повернути (градуси) і змінити розмір (рази) навколо середини; якщо виходить за край, підсуваємо */
export const spin = (pts, deg, f = 1) => { const l = pts.map(U), c = [0, 1].map(k => l.reduce((s, q) => s + q[k], 0) / l.length), t = deg * Math.PI / 180, r = l.map(([x, y]) => { const u = (x - c[0]) * f, v = (y - c[1]) * f; return back([c[0] + u * Math.cos(t) - v * Math.sin(t), c[1] + u * Math.sin(t) + v * Math.cos(t)]); }), by = [0, 1].map(k => { const v = r.map(q => q[k]), a = Math.min(...v), b = Math.max(...v); return a < 0 ? -a : b > 100 ? 100 - b : 0; }), z = r.map(q => [r1(q[0] + by[0]), r1(q[1] + by[1])]); return inside(z) ? z : null; };
/** Відстань від точки до лінії чи краю плями */
export const toLine = (p, i) => { const l = i.pts.map(U); if (isArea(i.k)) l.push(l[0]); let d = Infinity; for (let k = 1; k < l.length; k++) d = Math.min(d, seg(U(p), l[k - 1], l[k])); return d; };
/** Гарне місце для нового: не у воді, не на дорозі, не впритул до сусідів, біля доріжки. near: ближче до цієї точки */
export function spotFor(items, pins, near = [50, 48]) {
  const paths = items.filter(i => i.k === 'path'), dots = items.filter(i => !isLine(i.k)); let best = null;
  // Спершу шукаємо ідеальне місце; якщо тісно, миримося з доріжкою чи кущем поруч, а потім і з меншою відстанню. Один на одного не ставимо
  for (const [soft, apart] of [[0, 1], [1, 1], [1, .8], [2, .62]]) { if (best) break; for (let y = 8; y <= 88; y += 4) for (let x = 13; x <= 87; x += soft ? 2 : 4) { const p = [x, y]; if (soft < 2 && items.some(i => isLine(i.k) && (i.k === 'water' && inPoly(p, i.pts) || !['wood', 'sand', 'hill'].includes(i.k) && toLine(p, i) < (soft ? 3 : i.k === 'path' ? 7 : 9)))) continue;
    if (!soft && dots.some(i => { const [w, h] = SIZE[i.k], q = i.s || 1; return Math.abs(i.x - x) < w * q + 7 && Math.abs(i.y - y) * H < h * q + 9; })) continue;
    const gap = pins.length ? Math.min(...pins.map(q => Math.max(Math.abs(q.x - x) / 23, Math.abs(q.y - y) / 17))) : 9; if (gap < apart) continue;
    const c = (paths.length ? Math.abs(Math.min(...paths.map(i => toLine(p, i))) - 11) * 1.2 : 0) + Math.hypot(x - near[0], y - near[1]) * .35 + (items.some(i => i.k === 'wood' && inPoly(p, i.pts)) ? 6 : 0); if (!best || c < best.c) best = { c, x, y }; } }
  if (best) return { x: best.x, y: best.y };
  for (let k = 0; k < 400; k++) { const t = k * 2.4, r = 3 * Math.sqrt(k), x = 50 + r * Math.cos(t), y = 48 + r * Math.sin(t) * .8; if (x > 8 && x < 92 && y > 8 && y < 88 && pins.every(q => Math.hypot(q.x - x, (q.y - y) * H) > Math.max(6, 15 - k / 40))) return { x: r1(x), y: r1(y) }; }
  return { x: 50, y: 50 };
}

const T = (k, x, y, s = 1.2, r = 0) => ({ k, x, y, s, r });
/** Заготовки: від них легше почати, ніж від порожнього поля. Усе в них можна пересунути й прибрати */
export const READY = [
  ['lake', 'Біля озера', [{ k: 'water', pts: [[56, 0], [100, 0], [100, 34], [88, 41], [72, 38], [60, 28], [54, 14]] }, { k: 'wood', pts: [[0, 0], [30, 0], [26, 12], [14, 20], [0, 24]] }, { k: 'path', pts: [[38, 100], [40, 82], [34, 66], [40, 50], [56, 46], [66, 42]] }, { k: 'path', pts: [[34, 66], [54, 70], [76, 66], [100, 70]] }, T('pier', 70, 34, 1.3, 60), T('parking', 24, 90, 1.4), T('gate', 48, 95, 1.4), T('fire', 56, 58, 1.3), T('trees', 90, 86, 1.2), T('trees', 10, 48, 1.1), T('bench', 82, 48, 1.2), T('bush', 66, 86, 1.1)]],
  ['wood', 'У лісі', [{ k: 'wood', pts: [[0, 0], [100, 0], [100, 16], [78, 22], [58, 14], [34, 20], [18, 34], [14, 58], [0, 64]] }, { k: 'wood', pts: [[86, 62], [100, 56], [100, 100], [80, 100], [78, 80]] }, { k: 'path', pts: [[44, 100], [46, 80], [40, 60], [46, 42], [66, 34], [84, 38]] }, { k: 'path', pts: [[40, 60], [58, 64], [72, 58]] }, T('parking', 26, 88, 1.4), T('gate', 56, 94, 1.4), T('fire', 58, 50, 1.4), T('bench', 28, 66, 1.2), T('rock', 88, 48, 1.1), T('lamp', 52, 76, 1)]],
  ['river', 'Біля річки', [{ k: 'river', pts: [[100, 20], [82, 24], [66, 18], [48, 22], [30, 14], [12, 20], [0, 14]] }, { k: 'sand', pts: [[52, 27], [66, 25], [76, 31], [68, 37], [54, 35]] }, { k: 'path', pts: [[24, 100], [28, 80], [38, 64], [36, 48], [32, 30], [30, 0]] }, { k: 'path', pts: [[38, 64], [58, 60], [80, 66], [100, 62]] }, T('bridge', 30.5, 14, 1.4, 90), T('parking', 12, 88, 1.4), T('gate', 36, 94, 1.4), T('trees', 88, 44, 1.2), T('trees', 12, 40, 1.2), T('trees', 88, 88, 1.3), T('fire', 54, 48, 1.3), T('bush', 60, 82, 1.1)]],
  ['hills', 'У горах', [{ k: 'hill', pts: [[0, 0], [58, 0], [62, 14], [48, 26], [28, 30], [0, 34]] }, { k: 'hill', pts: [[66, 0], [100, 0], [100, 30], [82, 28], [68, 14]] }, { k: 'wood', pts: [[0, 38], [16, 36], [22, 50], [14, 66], [0, 70]] }, { k: 'river', pts: [[64, 0], [66, 18], [78, 36], [84, 56], [100, 66]] }, { k: 'road', pts: [[0, 94], [34, 90], [70, 94], [100, 88]] }, { k: 'path', pts: [[46, 92], [44, 74], [36, 58], [42, 42], [58, 34]] }, T('parking', 24, 80, 1.4), T('gate', 58, 84, 1.4), T('fire', 58, 62, 1.4), T('bench', 28, 44, 1.2), T('trees', 90, 44, 1.2), T('trees', 88, 78, 1.2), T('rock', 72, 76, 1.2)]],
  ['sea', 'Біля моря', [{ k: 'water', pts: [[0, 0], [100, 0], [100, 22], [78, 27], [52, 22], [26, 28], [0, 24]] }, { k: 'sand', pts: [[0, 24], [26, 28], [52, 22], [78, 27], [100, 22], [100, 38], [70, 42], [36, 40], [0, 42]] }, { k: 'path', pts: [[0, 50], [30, 48], [64, 51], [100, 47]] }, { k: 'path', pts: [[48, 100], [50, 80], [46, 64], [50, 49], [50, 34]] }, T('pier', 82, 24, 1.5), T('parking', 26, 90, 1.4), T('gate', 60, 92, 1.4), T('trees', 10, 66, 1.2), T('trees', 90, 64, 1.2), T('trees', 88, 90, 1.2), T('bench', 24, 42, 1.2), T('play', 72, 82, 1.3), T('flowers', 34, 74, 1.1), T('lamp', 58, 60, 1)]],
  ['yard', 'Двір у селі чи місті', [{ k: 'road', pts: [[0, 92], [30, 90], [66, 92], [100, 88]] }, { k: 'path', pts: [[50, 90], [50, 70], [48, 50], [52, 24]] }, { k: 'path', pts: [[20, 54], [48, 50], [80, 54]] }, T('parking', 72, 80, 1.4), T('gate', 38, 82, 1.4), T('trees', 14, 16, 1.2), T('trees', 86, 14, 1.2), T('trees', 10, 74, 1.1), T('flowers', 60, 66, 1.2), T('play', 84, 34, 1.3), T('bench', 34, 62, 1.2), T('lamp', 58, 42, 1)]],
];

/** Середина плями: там стане позначка озера */
export const middle = p => [0, 1].map(j => r1(p.reduce((s, q) => s + q[j], 0) / p.length));
