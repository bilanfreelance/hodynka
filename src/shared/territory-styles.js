// Шість стилів карти поверх тих самих ліній, плям і предметів: власник обирає вигляд, малювати наново нічого не треба.
// Кожен стиль: bg тло, area/line/thing(k) малюють один елемент рядком SVG, tree(x, y, розмір, випадковість) дерево. Темна тема притлумлює картинку сама (territory.css)
import { H, OUT, edge, curve, inPoly, segD, smooth } from './territory-geo.js'; import { seeded } from './territory-art.jsx';
const r1 = n => Math.round(n * 10) / 10, isLine = k => ['path', 'road', 'river'].includes(k), isArea = k => ['wood', 'water', 'sand', 'hill'].includes(k);
let ext = 14;                                                                    // на скільки краї плями виходять за поле: на широкому екрані далі
const loop = p => p.length < 3 ? '' : `M${r1(p[p.length - 1][0])} ${r1(p[p.length - 1][1])}` + curve(p, true) + 'Z';
const reach = (pts, e) => pts.map(([x, y]) => [x + edge(x) * e, (y + edge(y) * e) * H]), spread = pts => reach(pts, ext), near = pts => reach(pts, 14), blob = pts => loop(spread(pts));
/** Та сама пляма, менша: горизонталі пагорба, глибина води. Центр рахуємо з видимої частини, інакше край карти його відтягне */
const shrink = (pts, k, dx = 0, dy = 0) => { const n = near(pts), p = spread(pts), c = [0, 1].map(j => n.reduce((s, q) => s + q[j], 0) / n.length); return loop(p.map((q, i) => { const far = [0, 1].map(j => q[j] - n[i][j]); return [0, 1].map(j => c[j] + (n[i][j] - c[j]) * k + [dx, dy][j] * (1 - k) + far[j]); })); };
/** Рівномірно розкидані місця в плямі: не на доріжці, не у воді, не під обʼєктом */
const scatter = (pts, step, ctx, gap = 4) => {
  const poly = spread(pts), xs = poly.map(p => p[0]), ys = poly.map(p => p[1]), rnd = seeded(Math.round(Math.abs(pts[0][0] * 97 + pts[1][1] * 31)) + 7), r = [];
  const lim = ext > 20 ? 60 : 2, [x0, x1, y0, y1] = [Math.max(-lim, Math.min(...xs)), Math.min(100 + lim, Math.max(...xs)), Math.max(-lim, Math.min(...ys)), Math.min(125 + lim, Math.max(...ys))];
  let row = 0;
  for (let y = y0; y <= y1; y += step * .8, row++) for (let x = x0 + (row % 2) * step / 2; x <= x1; x += step) { const p = [x + (rnd() - .5) * step * .55, y + (rnd() - .5) * step * .45], v = rnd(); if (inPoly(p, poly) && ctx.free(p, gap)) r.push([r1(p[0]), r1(p[1]), v]); }
  return r.slice(0, 700).sort((a, b) => a[1] - b[1]);
};
/** Де вже щось є: доріжки, вода, обʼєкти keep [[x, y], …] */
export const context = (items, keep = []) => {
  const segs = [], wet = [];
  items.forEach(i => { if (isLine(i.k)) { const p = i.pts.map(([x, y]) => [x, y * H]); p.slice(1).forEach((q, n) => segs.push([p[n], q])); } if (i.k === 'water') wet.push(reach(i.pts, OUT)); });
  return { free: (p, gap) => segs.every(([a, b]) => segD(p, a, b) > gap) && !wet.some(w => inPoly(p, w)) && keep.every(q => Math.hypot(q[0] - p[0], q[1] * H - p[1]) > 9) };
};

// Спільні знаки: лише контур, колір і підкладку дає стиль
const GLYPH = {
  parking: 'M-1.3 2.3V-2.3H.5a1.5 1.5 0 0 1 0 3h-1.8', gate: 'M-2.2 2.6V-.2A2.2 2.2 0 0 1 2.2-.2v2.8zM.9 .5v.5',
  bench: 'M-2.5-.2h5M-2.5 1.3h5M-2-1.7h4M-1.8 1.3v1.2M1.8 1.3v1.2', play: 'M-2.7 2.5-1.5-2.3h3L2.7 2.5M-.7-2.3v3.2M.7-2.3v3.2M-.9.9H.9',
  fish: 'M-2.7 0C-1.6-1.7.4-1.9 1.6 0L2.9-1.3v2.6L1.6 0C.4 1.9-1.6 1.7-2.7 0zM-1.4-.2h.01', rods: 'M-2.4 2.7 .4-2.7M-.6 2.7 2.2-2.7M-2.7 1.2H0M2.2-2.7C2.8-1.7 2.8-.7 2.7.6', scales: 'M0-2.8v1M-1.8-1.8h3.6v1.600h-3.600zM0-.2v1M0 .8A1 1 0 1 1-1 1.8',
};
const FLAME = 'M0-2.6c.4 1.3 1.9 1.7 1.9 3.3A1.9 1.9 0 0 1-1.9.7c0-.8.5-1.2.8-1.7.3.5.6.6.8.6C-.7-1-.3-1.9 0-2.6z';
const badge = (bg, ink, { rx = 3.1, line = 'none', flame = ink } = {}) => k => `<rect x="-3.1" y="-3.1" width="6.2" height="6.2" rx="${rx}" fill="${bg}" stroke="${line}" stroke-width=".4"/>` +
  (k === 'fire' ? `<path d="${FLAME}" fill="${flame}" transform="translate(0 .4) scale(.95)"/>` : `<path d="${GLYPH[k]}" fill="none" stroke="${ink}" stroke-width=".65" stroke-linecap="round" stroke-linejoin="round" transform="scale(.72)"/>`);
const put = (x, y, s, d) => `<g transform="translate(${x} ${y}) scale(${r1(s * 100) / 100})">${d}</g>`;
const P = (d, fill, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`;
const L = (d, stroke, w, more = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const deck = (wood, plank, leaf = '#6E9A5A') => k => k === 'reeds' ? L('M-3.4 3.6C-3.6.6-3.2-1.6-2.4-3.6M-1 3.8C-1.2 0-1-2.8-.4-5M1.4 3.8C1.4.8 1.8-1.4 2.6-3.6M3.6 3.4C3.6 1.6 4-.2 4.8-1.6', leaf, .6) + L('M-2.4-3.6l.5-1.6M-.4-5l.4-1.8M2.6-3.6l.6-1.6', plank === '#fff' ? '#6D50E0' : plank, 1)
  : k === 'boat' ? P('M0-6C2.4-3.6 2.8-.6 2.4 4.4q-2.4 1-4.8 0C-2.8-.6-2.4-3.6 0-6z', wood, `stroke="${plank}" stroke-width=".35"`) + L('M-2.1-.8h4.2M-2.3 2h4.6', plank, .6)
  : k === 'umbrella' ? `<circle r="3.6" fill="${wood}" stroke="${plank}" stroke-width=".4"/>` + P('M0 0V-3.6A3.6 3.6 0 0 1 3.100-1.800zM0 0 3.1 1.8A3.6 3.6 0 0 1 0 3.6zM0 0-3.1 1.8A3.6 3.6 0 0 1-3.1-1.8z', plank, 'opacity=".55"')
  : k === 'bridge' ? `<rect x="-6" y="-2.6" width="12" height="5.2" rx=".6" fill="${wood}"/>${L('M-4-2.6v5.2M-2-2.6v5.2M0-2.6v5.2M2-2.6v5.2M4-2.6v5.2', plank, .35)}` : `<rect x="-1.8" y="-6" width="3.6" height="12" rx=".6" fill="${wood}"/>${L('M-1.8-4h3.6M-1.8-2h3.6M-1.8 0h3.6M-1.8 2h3.6M-1.8 4h3.6', plank, .35)}`;
const clump = f => f(-4.2, 1.2, .85, 0) + f(4, 1.6, .8, 1) + f(0, -1.2, 1.1, 0);
const waves = (i, c, w = .5) => { const p = near(i.pts), xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(100, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(125, Math.max(...ys)); return [[.4, .3], [.65, .5], [.35, .66], [.7, .8]].map(([a, b]) => [x0 + (x1 - x0) * a, y0 + (y1 - y0) * b]).filter(q => inPoly(q, p)).map(([x, y]) => L(`M${r1(x - 3)} ${r1(y)}q1.5-1.5 3 0t3 0`, c, w)).join(''); };

/** Стиль: ground тло, area/line/thing(k) малюють один елемент, tree(x,y,s,v) дерево */
const ALL = [
  (() => { // 1. Міська карта
    const tree = (x, y, s, v) => put(x, y, s, v < .55 ? L('M0 2V-.2M-1.5-.3a1.5 1.7 0 1 1 3 0a1.5 1.1 0 0 1-3 0z', '#5E9C5C', .42) : L('M0 2.100V1M0-2.5-1.6 1H1.600z', '#5E9C5C', .42)), b = badge('#fff', '#7A5230', { rx: 1.4, line: '#C9B8A4', flame: '#D9622B' });
    return { id: 'city', name: 'Міська карта', bg: '#DCEFC8', tree,
      tone: ['#A9D59F', '#A8D3E0', '#F6B79C', '#F4E6BE'],
      area: (i, c) => ({ hill: () => P(blob(i.pts), '#CFE7B8') + P(shrink(i.pts, .6), '#C5E0AC'), sand: () => P(blob(i.pts), '#F4E6BE'), water: () => P(blob(i.pts), '#A8D3E0', 'stroke="#7FB9CB" stroke-width=".5"'), wood: () => P(blob(i.pts), '#A9D59F', 'stroke="#93C48A" stroke-width=".4"') + scatter(i.pts, 7.5, c, 4).map(([x, y, v]) => tree(x, y, .95, v)).join('') })[i.k](),
      line: i => { const d = i.d; return { river: () => L(d, '#7FB9CB', 7) + L(d, '#A8D3E0', 6), road: () => L(d, '#CF7F62', 6.8) + L(d, '#F6B79C', 5.6), path: () => L(d, '#fff', 2.6, 'opacity=".85"') + L(d, '#C8674A', 1, 'stroke-dasharray="2.2 2"') }[i.k](); },
      thing: k => ({ trees: () => clump((x, y, s, v) => tree(x, y, s * 1.2, v)), bush: () => L('M-3 1.500a1.5 1.5 0 1 1 1.5-2a1.7 1.7 0 0 1 3 0A1.5 1.5 0 1 1 3 1.500z', '#5E9C5C', .5), flowers: () => [[-2, .8], [0, -1], [2, .9]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".9" fill="#D977A3"/>`).join(''), rock: () => P('M-3 2 -1.5-1.5 1-2 3 2z', '#B9B3A8', 'stroke="#8E887C" stroke-width=".4"'), lamp: () => `<circle r="1.1" fill="#fff" stroke="#7A5230" stroke-width=".5"/>` })[k]?.() ?? (/bridge|pier|reeds|boat|umbrella/.test(k) ? deck('#EFE8DC', '#A9977E', '#5E9C5C')(k) : k === 'parking' ? badge('#3F7FBF', '#fff', { rx: 1.4 })(k) : b(k)) };
  })(),
  (() => { // 2. Топографічна
    const tree = (x, y, s, v) => put(x, y, s, `<circle r="1.3" fill="${v < .5 ? '#B7CF97' : '#C6DAA9'}" stroke="#6F8F4C" stroke-width=".32"/><path d="M0 1.300h1.7" stroke="#6F8F4C" stroke-width=".32"/>`), b = badge('#FBF7EA', '#3D342B', { rx: .6, line: '#3D342B' });
    return { id: 'topo', name: 'Топографічна', bg: '#FAF5E4', tree,
      over: 'M25 0V125M50 0V125M75 0V125M0 25H100M0 50H100M0 75H100M0 100H100',
      tone: ['#D7E4BC', '#BEDFE8', '#C68B55', '#F0B368'],
      area: (i, c) => ({ hill: () => [1, .84, .68, .52, .37, .23, .11].map((k, n) => L(shrink(i.pts, k, 5, -4), '#C68B55', n % 4 ? .28 : .55, 'opacity=".85"')).join(''), sand: () => P(blob(i.pts), '#F5E3B3') + scatter(i.pts, 2.6, c, 0).map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".28" fill="#B98F4E"/>`).join(''), water: () => P(blob(i.pts), '#BEDFE8', 'stroke="#3E86A6" stroke-width=".6"') + [.82, .62, .4].map(k => L(shrink(i.pts, k), '#3E86A6', .26, 'opacity=".7"')).join(''), wood: () => P(blob(i.pts), '#D7E4BC', 'fill-opacity=".85" stroke="#8FAB6B" stroke-width=".4" stroke-dasharray=".4 1.2" stroke-linecap="round"') + scatter(i.pts, 6.5, c, 3.4).map(([x, y, v]) => tree(x, y, .8, v)).join('') })[i.k](),
      line: i => { const d = i.d; return { river: () => L(d, '#3E86A6', 5) + L(d, '#BEDFE8', 4), road: () => L(d, '#4B3D30', 5.2) + L(d, '#F0B368', 4.2), path: () => L(d, '#FAF5E4', 2.2) + L(d, '#3D342B', .75, 'stroke-dasharray="2.6 1.7"') }[i.k](); },
      thing: k => ({ trees: () => clump((x, y, s, v) => tree(x, y, s * 1.3, v)), bush: () => [[-2, .4], [0, -.9], [2, .5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".8" fill="#8FAB6B"/>`).join(''), flowers: () => L('M-2.5 1.500v-2M-3.2-.2l.7.9.7-.9M0 .7v-2M-.7-1l.7.9.7-.9M2.5 1.500v-2M1.8-.2l.7.9.7-.9', '#6F8F4C', .4), rock: () => L('M-3 1.5-1.5-1.5 0 .8 1.3-1.3 3 1.500M-2 1.500l.4-1.200M1.3 1.500l.2-1.2', '#6B4A2E', .5), lamp: () => L('M-1.2 0h2.400M0-1.200v2.4', '#3D342B', .5) })[k]?.() ?? (/bridge|pier|reeds|boat|umbrella/.test(k) ? deck('#FBF7EA', '#3D342B', '#6F8F4C')(k) : b(k)) };
  })(),
  (() => { // 3. Кольори Hodynka
    const PET = 'M0 3C3-.4 3.3-2.9 0-6C-3.3-2.9-3-.4 0 3Z';
    const tree = (x, y, s, v) => put(x, y, s, P(PET, v < .34 ? '#A99CEE' : v < .7 ? '#BDB3F3' : '#CDC6F7') + L('M0 4V-1.5', '#8F7FE6', .4)), b = badge('#fff', '#6D50E0');
    const lily = (r, a, n = 12) => Array.from({ length: n }, (_, i) => `<path transform="rotate(${i * 360 / n}) translate(0 ${-r * .35}) scale(${r / 80})" d="M0 0C12.650-8 23-26 0-50C-23-26-12.650-8 0 0Z" fill="${i === 2 ? '#FBFC7C' : a}"/>`).join('');
    return { id: 'hodynka', name: 'Кольори Hodynka', bg: '#F0EEFC', tree,
      tone: ['#DAD8F6', '#C5DADE', '#6D50E0', '#FBFC7C'],
      area: (i, c) => ({ hill: () => P(blob(i.pts), '#E9E6FA') + P(shrink(i.pts, .6), '#E3DFF8'), sand: () => P(blob(i.pts), '#FAF9BE'), water: () => P(blob(i.pts), '#C5DADE') + P(shrink(i.pts, .7), '#B7D1D6') + waves(i, '#fff', .7), wood: () => P(blob(i.pts), '#DAD8F6') + scatter(i.pts, 8, c, 4.6).map(([x, y, v]) => tree(x, y, .78 + v * .2, v)).join('') })[i.k](),
      line: i => { const d = i.d; return { river: () => L(d, '#C5DADE', 7), road: () => L(d, '#C4BFE8', 7) + L(d, '#fff', .6, 'stroke-dasharray="2.4 2.8"'), path: () => L(d, '#fff', 4) }[i.k](); },
      thing: k => ({ trees: () => clump((x, y, s, v) => tree(x, y, s, v ? .5 : .1)), bush: () => [[-2, .4, 1.9, '#CDC6F7'], [2, .5, 1.8, '#CDC6F7'], [0, -.7, 2.2, '#BDB3F3']].map(([x, y, r, f]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`).join(''), flowers: () => put(-3, 1, .7, lily(3, '#8F7FE6')) + put(3, .5, .8, lily(3, '#6D50E0')) + put(0, -3, .6, lily(3, '#A99CEE')), rock: () => P('M-4 2.200c-.6-2.4 1-4.7 3-4.7 1.6 0 2.2 1.1 3 2 1.7.2 2.8 1.3 2.5 2.700z', '#CFCBE6'), lamp: () => '<circle r="3" fill="#FBFC7C" opacity=".55"/><circle r="1.3" fill="#F0F03C"/>', fire: () => badge('#FBFC7C', '#6D50E0')('fire') })[k]?.() ?? (/bridge|pier|reeds|boat|umbrella/.test(k) ? deck('#A99CEE', '#fff', '#8F7FE6')(k) : b(k)) };
  })(),
  (() => { // 4. Паперова
    const sh = (d, o = .9) => P(d, '#4A2F1B', `opacity=".2" transform="translate(${o * .7} ${o})"`);
    const tree = (x, y, s, v) => put(x, y, s, v < .6 ? sh('M0-4.5 3 2.600H-3z', .6) + P('M0-4.5 3 2.600H-3z', v < .3 ? '#3F6B58' : '#57836A') + P('M0-4.5 3 2.600H0z', '#2F5546', 'opacity=".45"') : '<circle cx=".5" cy=".3" r="2.7" fill="#4A2F1B" opacity=".2"/><circle cy="-.4" r="2.7" fill="#D9A441"/><path d="M0-3.100a2.7 2.7 0 0 1 0 5.400z" fill="#B98227" opacity=".6"/>'), b = badge('#FFF6E4', '#7A3E2A', { rx: 1.6, flame: '#D4552F' });
    return { id: 'paper', name: 'Паперова', bg: '#F1DDBB', tree,
      tone: ['#8FAE86', '#4E9AA0', '#CC6B49', '#D9A441'],
      area: (i, c) => ({ hill: () => sh(blob(i.pts), .6) + P(blob(i.pts), '#EBD2A8') + sh(shrink(i.pts, .6), .6) + P(shrink(i.pts, .6), '#E4C795'), sand: () => sh(blob(i.pts)) + P(blob(i.pts), '#FBEBC8'), water: () => sh(blob(i.pts)) + P(blob(i.pts), '#A9D0CB') + P(shrink(i.pts, .86), '#7CB6B5') + P(shrink(i.pts, .64), '#4E9AA0') + waves(i, '#DDF0EA', .6), wood: () => sh(blob(i.pts), 1.2) + P(blob(i.pts), '#A9C29B') + P(shrink(i.pts, .86), '#8FAE86') + scatter(i.pts, 8.6, c, 4.6).map(([x, y, v]) => tree(x, y, .85 + v * .2, v)).join('') })[i.k](),
      line: i => { const d = i.d, s = w => L(d, '#4A2F1B', w, 'opacity=".18" transform="translate(.6 .9)"'); return { river: () => s(7) + L(d, '#A9D0CB', 7) + L(d, '#7CB6B5', 4), road: () => s(7) + L(d, '#CC6B49', 7) + L(d, '#FBEBC8', .6, 'stroke-dasharray="2.4 2.8"'), path: () => s(4) + L(d, '#FFF6E4', 4) }[i.k](); },
      thing: k => ({ trees: () => clump((x, y, s, v) => tree(x, y, s, v ? .8 : .1)), bush: () => [[-2, .6, 2, '#8FAE86'], [2, .7, 1.9, '#8FAE86'], [0, -.5, 2.4, '#57836A']].map(([x, y, r, f]) => `<circle cx="${x + .4}" cy="${y + .6}" r="${r}" fill="#4A2F1B" opacity=".16"/><circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`).join(''), flowers: () => [[-2.6, .8, '#CC6B49'], [0, -1.2, '#D9A441'], [2.6, .8, '#B8536B']].map(([x, y, f]) => put(x, y, 1, [0, 72, 144, 216, 288].map(a => `<circle cx="0" cy="-1.1" r=".8" fill="${f}" transform="rotate(${a})"/>`).join('') + '<circle r=".6" fill="#FFF6E4"/>')).join(''), rock: () => sh('M-4 2.2-2.5-2 .5-2.6 4 2.200z', .5) + P('M-4 2.2-2.5-2 .5-2.6 4 2.200z', '#BFB2A3') + P('M.5-2.6 4 2.200H1z', '#A39584'), lamp: () => '<circle r="2.6" fill="#F6CF6B" opacity=".5"/><circle r="1.2" fill="#D9A441"/>' })[k]?.() ?? (/bridge|pier|reeds|boat|umbrella/.test(k) ? (/bridge|pier/.test(k) ? sh('M-1.8-6h3.600v12h-3.600z', k === 'pier' ? .6 : 0) : '') + deck('#C08A5B', '#8A5A35', '#57836A')(k) : b(k)) };
  })(),
  (() => { // 5. Вигляд згори
    const tree = (x, y, s, v) => { const [a, b, c] = v < .4 ? ['#4C7A3F', '#5F9150', '#7BAA66'] : v < .75 ? ['#5B8A45', '#73A35A', '#93BD75'] : ['#3F6B45', '#4F8056', '#6B9A6C']; return put(x, y, s, `<ellipse cx="1.1" cy="1.3" rx="3.3" ry="3.1" fill="#1E3A1C" opacity=".28"/>` + P('M0-3.300C1.2-3.8 2.4-2.9 2.5-1.9 3.7-1.5 3.9 0 3.1.8 3.4 2 2.2 3.1 1.1 2.8.3 3.7-1.3 3.5-1.8 2.5-3.1 2.5-3.7 1.1-3 .1-3.7-1-2.8-2.5-1.7-2.4-1.4-3.2-.6-3.5 0-3.300z', a) + `<circle cx="-.4" cy="-.5" r="2.1" fill="${b}"/><circle cx="-.9" cy="-1.1" r="1" fill="${c}"/>`); }, b = badge('#FFFDF5', '#4A4335', { flame: '#D9622B' });
    return { id: 'above', name: 'Вигляд згори', bg: '#B4CF8B', tree,
      tone: ['#5F9150', '#5FB0BE', '#EADBB0', '#8E9297'],
      under: '<ellipse cx="60" cy="50" rx="26" ry="16" fill="#C0D898" opacity=".7"/><ellipse cx="22" cy="86" rx="22" ry="13" fill="#A7C57E" opacity=".7"/><ellipse cx="86" cy="62" rx="16" ry="12" fill="#A7C57E" opacity=".6"/><ellipse cx="54" cy="104" rx="18" ry="9" fill="#C0D898" opacity=".6"/>',
      area: (i, c) => ({ hill: () => P(blob(i.pts), '#7E9F59', 'opacity=".25" transform="translate(1.2 1.5)"') + P(blob(i.pts), '#BDD693') + P(shrink(i.pts, .6, -3, -3), '#CBE0A4'), sand: () => P(blob(i.pts), '#EADBB0', 'stroke="#D6C390" stroke-width=".5"') + scatter(i.pts, 2.4, c, 0).map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".22" fill="#C4AE78"/>`).join(''), water: () => P(blob(i.pts), '#CDE6DC') + P(shrink(i.pts, .95), '#93CDD0') + P(shrink(i.pts, .82), '#76BFC8') + P(shrink(i.pts, .64), '#5FB0BE') + P(shrink(i.pts, .42), '#4A9DB0') + waves(i, '#D9F1F0', .4), wood: () => P(blob(i.pts), '#7FA85F') + scatter(i.pts, 6, c, 5).map(([x, y, v]) => tree(x, y, .85 + v * .35, (v * 7) % 1)).join('') })[i.k](),
      line: i => { const d = i.d; return { river: () => L(d, '#CDE6DC', 8) + L(d, '#76BFC8', 6.6) + L(d, '#5FB0BE', 3.4), road: () => L(d, '#C9C4AE', 8) + L(d, '#8E9297', 6.8) + L(d, '#F4F3EC', .55, 'stroke-dasharray="2.4 2.8"'), path: () => L(d, '#93AC68', 4.6) + L(d, '#E8D9B2', 3.6) + L(d, '#F2E8CB', 1.6) }[i.k](); },
      thing: k => ({ trees: () => clump((x, y, s, v) => tree(x, y, s * 1.1, v ? .9 : .5)), bush: () => clump((x, y, s) => tree(x * .5, y * .5, s * .55, .6)), flowers: () => '<ellipse rx="4.2" ry="2.8" fill="#6F9A4F"/>' + [[-2.4, .4, '#E27FA0'], [-1, -1.2, '#F5D657'], [.4, .9, '#fff'], [1.4, -.9, '#A889D8'], [2.6, .5, '#E27FA0'], [-.6, 1.6, '#F5D657']].map(([x, y, f]) => `<circle cx="${x}" cy="${y}" r=".75" fill="${f}"/>`).join(''), rock: () => '<ellipse cx=".7" cy=".9" rx="3.6" ry="2.3" fill="#1E3A1C" opacity=".25"/>' + P('M-3.5.8-2.4-1.9.4-2.5 3.2-.8 3 1.5-.6 2.300z', '#B4B5AF') + P('M-2.4-1.9.4-2.5 1-.6-1.6 0z', '#D2D3CC'), lamp: () => '<circle r="2.8" fill="#FFF3A6" opacity=".5"/><circle r="1" fill="#FFFDF0" stroke="#4A4335" stroke-width=".4"/>' })[k]?.() ?? (/bridge|pier|reeds|boat|umbrella/.test(k) ? (/bridge|pier/.test(k) ? '<rect x="-1.2" y="-5.4" width="3.6" height="12" rx=".6" fill="#1E3A1C" opacity=".2"/>' : '') + deck('#C99F6E', '#94703F', '#4F7A3A')(k) : b(k)) };
  })(),
  (() => { // 6. Вечірня
    const glow = (r, c) => [[1, .1], [.7, .14], [.42, .24]].map(([k, o]) => `<circle r="${r1(r * k)}" fill="${c}" opacity="${o}"/>`).join('');
    const tree = (x, y, s, v) => put(x, y, s, v < .7 ? P('M0-5 2.9 2.800H-2.900z', v < .35 ? '#3A5A66' : '#446975') + P('M0-5 0 2.800H-2.900z', '#2E4954', 'opacity=".6"') : '<circle r="2.8" fill="#4C7280"/><path d="M0-2.800a2.8 2.8 0 0 0 0 5.600z" fill="#2E4954" opacity=".5"/>'), b = badge('#2A2838', '#E9E6F7');
    return { id: 'evening', name: 'Вечірня', bg: '#263A43', tree, dark: true,
      tone: ['#3A5A66', '#4F7F9B', '#F3D98B', '#E8874A'],
      area: (i, c) => ({ hill: () => P(blob(i.pts), '#2B414B') + P(shrink(i.pts, .6), '#304853'), sand: () => P(blob(i.pts), '#6B6757'), water: () => P(blob(i.pts), '#3F6B86') + P(shrink(i.pts, .76), '#376079') + waves(i, '#A9CBDC', .55), wood: () => P(blob(i.pts), '#1F3039') + scatter(i.pts, 7.6, c, 4.4).map(([x, y, v]) => tree(x, y, .8 + v * .25, v)).join('') })[i.k](),
      line: i => { const d = i.d; return { river: () => L(d, '#3F6B86', 7), road: () => L(d, '#4A5560', 7) + L(d, '#F3D98B', .5, 'stroke-dasharray="2.4 2.8"'), path: () => L(d, '#6F7467', 3.8) + L(d, '#8B8D79', 2) }[i.k](); },
      thing: k => ({ trees: () => clump((x, y, s, v) => tree(x, y, s, v ? .8 : .1)), bush: () => [[-2, .4, 1.9], [2, .5, 1.8], [0, -.7, 2.3]].map(([x, y, r], n) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${n > 1 ? '#4C7280' : '#3A5A66'}"/>`).join(''), flowers: () => [[-2.6, .8, '#C58FA6'], [0, -1, '#F3D98B'], [2.6, .8, '#A79AE6']].map(([x, y, f]) => `<circle cx="${x}" cy="${y}" r="1.150" fill="${f}"/>`).join(''), rock: () => P('M-4 2.200c-.6-2.4 1-4.7 3-4.7 1.6 0 2.2 1.1 3 2 1.7.2 2.8 1.3 2.5 2.700z', '#566670'), lamp: () => glow(12, '#F8DC86') + '<circle r="1.2" fill="#FFF4C4"/>', fire: () => glow(13, '#F09A55') + badge('#2A2838', '#F4A25C')('fire') })[k]?.() ?? (/bridge|pier|reeds|boat|umbrella/.test(k) ? deck('#8C7558', '#5C4B38', '#6FA08F')(k) : b(k)) };
  })(),
];


/** Горизонталі пагорба у звичайному стилі */
export const rings = (pts, far) => { ext = far ? OUT : 14; return [.72, .46, .22].map(k => shrink(pts, k, 3, -3)); };
const GRID = Array.from({ length: 15 }, (_, n) => `M${n * 25 - 125} -80V205M-125 ${n * 25 - 75}H225`).join('');
export const STYLE = Object.fromEntries(ALL.map(s => [s.id, s]));
/** Для вибору: код, назва, чотири кольори */
export const STYLES = [[null, 'Звичайна', ['#E4F0E6', '#A9CDB9', '#C5DADE', '#F6F3E4']], ...ALL.map(s => [s.id, s.name, [s.bg, ...s.tone.slice(0, 3)]])];
/** Один елемент у стилі S рядком SVG. d: готова лінія (кілька однакових ліній разом, щоб на перехрестях не було швів) */
const POND = [[-15, 0], [-11, -7.2], [-1, -8.8], [10, -6.6], [15, .4], [11, 7], [0, 9], [-10, 6.8]];
export const artOf = (S, i, ctx, far) => { ext = far ? OUT : 14; return i.k === 'lake' ? S.area({ k: 'water', pts: POND }, { free: () => false }) : isArea(i.k) ? S.area(i, ctx) : isLine(i.k) ? S.line({ ...i, d: i.d || smooth(i.pts, far) }) : S.thing(i.k); };
export const sideTree = (S, x, y, s, v) => S.tree(r1(x), r1(y), s, v);
/** Те, що лежить під усім і над усім: відтінки галявин, сітка топографічної карти */
export const under = S => S.under || '', over = S => S.over ? L(GRID, '#3E86A6', .18, 'opacity=".45"') : '';
