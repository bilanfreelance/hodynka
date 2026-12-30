// Малюнок власника → сцена для живої карти, і навпаки: як показати нові частини на простій мальованій карті.
import { square } from '../territory-geo.js';
const H = 1.25;
/** pins: [{x, y, pool}]. Під позначками нічого не будуємо: там чиста місцина. Лише басейн без свого малюнка малюємо на місцевості */
export function sceneOf(items, pins) {
  const out = items.map(i => i.k === 'pool' ? { ...i, w: 11 * i.s, h: 6.5 * i.s } : i.k === 'round' ? { ...i, k: 'pool', round: 1, w: 8 * i.s } : i.k === 'basin' ? { ...i, k: 'pool' } : i.k === 'yard' ? { ...i, hard: 1 } : i.k === 'fir' ? { ...i, k: 'tree', fir: 1 } : i), objs = [];
  for (const p of pins) { if (!p.pool) { objs.push({ k: 'pin', x: p.x, y: p.y }); continue; } if (!items.some(i => ['pool', 'round'].includes(i.k) && Math.hypot(i.x - p.x, (i.y - p.y) * H) < 9 || i.k === 'basin' && i.pts.some(q => Math.hypot(q[0] - p.x, (q[1] - p.y) * H) < 12))) out.push({ k: 'pool', x: p.x, y: p.y, w: 13, h: 7.5, r: 0 }); }
  return { items: out, objs };
}
const ring = (i, w, h, n = 14) => Array.from({ length: n }, (_, j) => { const a = j / n * Math.PI * 2, t = (i.r || 0) * Math.PI / 180, x = Math.cos(a) * w * i.s, y = Math.sin(a) * h * i.s; return [Math.min(100, Math.max(0, i.x + x * Math.cos(t) - y * Math.sin(t))), Math.min(100, Math.max(0, i.y + (x * Math.sin(t) + y * Math.cos(t)) / H))]; });
/** Прості карти не знають порід лісу, басейну, плитки й берега: показуємо найближче, що в них є. Місце в списку те саме; null: на простій карті цього не видно */
const AS = { mount: 'hill', pine: 'wood', leaf: 'wood', basin: 'water', yard: 'sand' };
export const plain = i => AS[i.k] || i.q ? { k: AS[i.k] || i.k, pts: i.q ? square(i.pts) : i.pts } : i.k === 'pool' ? { k: 'water', pts: ring(i, 6, 3.6) } : i.k === 'peak' ? { k: 'hill', pts: ring(i, 15, 10.5) } : i.k === 'round' ? { k: 'water', pts: ring(i, 4, 4) } : i.k === 'tree' || i.k === 'fir' ? { ...i, k: 'trees', s: Math.max(.5, i.s * .6) } : ['beach', 'reed', 'stones', 'lamps'].includes(i.k) ? null : i;
