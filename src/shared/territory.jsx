// Карта території: одна картинка для власника й гостя. Поле завжди 4:5, координати у відсотках, тож карта однакова на всіх екранах.
import { Icon } from './ui.jsx';
import './territory.css';

const H = 1.25, r1 = n => Math.round(n * 10) / 10;
/** Плавна лінія через точки [[x,y],…] (Катмулл-Ром), у координатах малюнка 100×125 */
export const smooth = pts => {
  const p = pts.map(([x, y]) => [x, y * H]); if (p.length < 2) return '';
  return `M${r1(p[0][0])} ${r1(p[0][1])}` + p.slice(1).map((b, i) => {
    const a = p[i], z = p[i - 1] || a, c = p[i + 2] || b, k = (u, v, w, s) => r1(u + s * (w - v) / 6);
    return `C${k(a[0], z[0], b[0], 1)} ${k(a[1], z[1], b[1], 1)} ${k(b[0], a[0], c[0], -1)} ${k(b[1], a[1], c[1], -1)} ${r1(b[0])} ${r1(b[1])}`;
  }).join('');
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
export const PIECES = { lake: ['Озеро', 'pool'], river: ['Річка', 'pool'], path: ['Доріжка', 'map'], trees: ['Дерева', 'tree'], parking: ['Паркінг', 'parking'], bridge: ['Місток', 'map'], fire: ['Багаття', 'flame'], gate: ['Вхід', 'door'] };
export const isLine = k => k === 'river' || k === 'path';

const tree = (x, y, s) => <g key={x} transform={`translate(${x} ${y}) scale(${s})`}><rect x="-.45" y="2" width=".9" height="2.4" rx=".45" class="tr-trunk" /><path d="M0-4.2 2.8 2.2a.6.6 0 0 1-.5.8h-4.6a.6.6 0 0 1-.5-.8z" class="tr-leaf" /></g>;
const DRAW = {
  lake: () => <><path d="M-15-3C-14-11-4-12 3-11S16-6 15 2 6 11-3 10-16 5-15-3z" class="tr-water" /><path d="M-7-3q1.5-1.5 3 0M3-5q1.5-1.5 3 0M2 3q1.5-1.5 3 0" class="tr-wave" /></>,
  trees: () => <>{tree(-4.5, 1, .9)}{tree(4.2, 1.5, .8)}{tree(0, -1, 1.15)}</>,
  parking: () => <><rect x="-4" y="-4" width="8" height="8" rx="2.2" class="tr-card" /><path d="M-1.3 2.3V-2.3H.5a1.5 1.5 0 0 1 0 3h-1.8" class="tr-ink" /></>,
  bridge: () => <><rect x="-6" y="-2.6" width="12" height="5.2" rx="1" class="tr-wood" /><path d="M-4-2.6v5.2M-2-2.6v5.2M0-2.6v5.2M2-2.6v5.2M4-2.6v5.2" class="tr-plank" /></>,
  fire: () => <><circle r="4" class="tr-card" /><path d="M0-2.6c.4 1.3 1.9 1.7 1.9 3.3A1.9 1.9 0 0 1-1.9.7c0-.8.5-1.2.8-1.7.3.5.6.6.8.6C-.7-1 -.3-1.9 0-2.6z" class="tr-fire" /></>,
  gate: () => <><rect x="-4" y="-4" width="8" height="8" rx="2.2" class="tr-card" /><path d="M-2.2 2.6V-.2A2.2 2.2 0 0 1 2.2-.2v2.8zM.9 .5v.5" class="tr-ink" /></>,
};
/** Один елемент малюнка. g: додаткові властивості групи (для редактора) */
export const Piece = ({ i, g }) => isLine(i.k) ? <g {...g}><path d={smooth(i.pts)} class={i.k === 'river' ? 'tr-river' : 'tr-path'} /></g>
  : <g {...g} transform={`translate(${i.x} ${i.y * H}) rotate(${i.r || 0}) scale(${i.s || 1})`}>{DRAW[i.k]?.()}</g>;
const LAYER = { lake: 0, river: 0, path: 1, bridge: 2 };
/** Порядок малювання: вода, доріжки, містки, решта згори вниз. Повертає [елемент, його номер у списку] */
export const layers = items => items.map((i, n) => [i, n]).sort(([a, x], [b, y]) => (LAYER[a.k] ?? 3) - (LAYER[b.k] ?? 3) || ((LAYER[a.k] ?? 3) === 3 ? a.y - b.y : x - y));

/** t: business.territory, photo: адреса фото тла, gProps(n): властивості елемента в редакторі, children: позначки місць поверх (<Pin>) */
export const Territory = ({ t, photo, gProps, children, class: cls = '', svg, ...p }) => <div class={'tr ' + cls} {...p}>
  {photo && <img src={photo} alt="" class="tr-bg" draggable={false} />}
  <svg viewBox="0 0 100 125" aria-hidden={gProps ? undefined : 'true'} {...svg}>{layers(t?.items || []).map(([i, n]) => <Piece key={n} i={i} g={gProps?.(n)} />)}</svg>
  {children}
</div>;
/** Обʼєкт на карті: at = unit.map {x,y}; busy сіре; sel обране; hot підсвічене з картки; label назва, sub ціна */
export const Pin = ({ at, icon, label, sub, name, sel, busy, hot, onClick, ...p }) => <button type="button" class={`tr-pin${sel ? ' on' : ''}${busy ? ' busy' : ''}${hot ? ' hot' : ''}`} style={{ left: at.x + '%', top: at.y + '%' }} aria-pressed={!!sel} aria-label={[name, sub].filter(Boolean).join(', ')} onClick={onClick} {...p}><span class="tr-dot"><Icon n={icon} s={22} /></span>{label && <span class="tr-tag">{label}{sub && <small>{sub}</small>}</span>}</button>;
