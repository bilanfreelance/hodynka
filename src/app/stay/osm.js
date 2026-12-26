// Обриси місцевості з OpenStreetMap → частини нашої карти. Лише рахує, нічого не малює: перевіряється без браузера.
import { OVERPASS } from '../../shared/config.js'; import { loadTiles } from './tiles.js'; import { blob, thin } from '../../shared/territory.jsx';

const RAD = Math.PI / 180, H = 1.25;
/** Запит на все потрібне навколо точки. r: метри */
export const query = (lat, lon, r) => { const q = `(around:${Math.round(r)},${lat.toFixed(5)},${lon.toFixed(5)})`; return `[out:json][timeout:20];(way${q}[highway];way${q}[waterway~"^(river|stream|canal)$"];way${q}[natural~"^(water|wood|sand|beach)$"];way${q}[landuse~"^(forest|reservoir|basin)$"];relation${q}[type=multipolygon][natural~"^(water|wood)$"];relation${q}[type=multipolygon][landuse=forest];way${q}[amenity=parking];node${q}[natural=tree];node${q}[barrier=gate];node${q}[amenity~"^(parking|bench)$"];way${q}[leisure=playground];node${q}[leisure~"^(playground|firepit)$"];);out geom qt 4000;`; };
/** Спершу Overpass: у нього озера й ліси цілі. Зайнятий чи мовчить (безкоштовний сервер, таке буває) = беремо плитки */
export const load = (lat, lon, r) => overpass(lat, lon, r).catch(() => loadTiles(lat, lon, r));
async function overpass(lat, lon, r) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 9000);
  try { const x = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: query(lat, lon, r) }), signal: c.signal }); if (!x.ok) throw new Error('osm ' + x.status); const j = await x.json(); if (j.remark && !j.elements?.length) throw new Error('osm busy'); return j.elements || []; } finally { clearTimeout(t); }
}
/** Кільця з уривків: зовнішня межа великого лісу чи озера часто складається з кількох ліній */
const rings = ways => {
  const l = ways.filter(w => w.length > 1).map(w => [...w]), out = [], same = (a, b) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7;
  while (l.length) { const r = l.shift(); for (let go = true; go && !same(r[0], r[r.length - 1]);) { go = false; for (let i = 0; i < l.length; i++) { const w = l[i], z = r[r.length - 1]; if (same(w[0], z)) r.push(...w.slice(1)); else if (same(w[w.length - 1], z)) r.push(...w.reverse().slice(1)); else continue; l.splice(i, 1); go = true; break; } } out.push(r); }
  return out;
};
/** Многокутник усередині поля 0–100 (Сазерленд і Ходжмен) */
const clipArea = p => { for (const [k, v, s] of [[0, 0, 1], [0, 100, -1], [1, 0, 1], [1, 100, -1]]) { const o = []; p.forEach((b, i) => { const a = p[(i + p.length - 1) % p.length], ia = (a[k] - v) * s >= 0, ib = (b[k] - v) * s >= 0, x = () => { const t = (v - a[k]) / (b[k] - a[k]); return [0, 1].map(c => c === k ? v : a[c] + t * (b[c] - a[c])); }; if (ib) { if (!ia) o.push(x()); o.push(b); } else if (ia) o.push(x()); }); p = o; if (!p.length) break; } return p; };
/** Лінія всередині поля: може розпастися на кілька */
const clipLine = p => { const out = []; let cur = null; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], d = [b[0] - a[0], b[1] - a[1]]; let t0 = 0, t1 = 1, ok = true; for (const [q, r] of [[-d[0], a[0]], [d[0], 100 - a[0]], [-d[1], a[1]], [d[1], 100 - a[1]]]) { if (!q) { if (r < 0) ok = false; } else { const t = r / q; if (q < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); } } if (!ok || t0 > t1) { cur = null; continue; } const at = t => [a[0] + d[0] * t, a[1] + d[1] * t]; if (!cur || t0 > 0) out.push(cur = [at(t0)]); cur.push(at(t1)); if (t1 < 1) cur = null; } return out; };
const area = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2), long = p => p.slice(1).reduce((s, b, i) => s + Math.hypot(b[0] - p[i][0], (b[1] - p[i][1]) * H), 0);
const ROAD = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(_link)?$/, PATH = /^(track|path|footway|cycleway|bridleway|pedestrian|steps)$/;
/** elements: відповідь Overpass; half: скільки метрів від середини до краю поля. → елементи карти, найбільше 120 */
export function convert(elements, lat, lon, half) {
  const kx = 50 / half * 111320 * Math.cos(lat * RAD), ky = 50 / half / H * 110574, P = g => [50 + (g.lon - lon) * kx, 50 - (g.lat - lat) * ky], inside = ([x, y]) => x > 3 && x < 97 && y > 3 && y < 97, by = { sand: [], water: [], wood: [], river: [], road: [], path: [], dots: [] }, mid = g => P({ lat: g.reduce((s, q) => s + q.lat, 0) / g.length, lon: g.reduce((s, q) => s + q.lon, 0) / g.length });
  const poly = (k, g, min) => { const p = clipArea(g.map(P)); if (p.length > 2 && area(p) > min) by[k].push(p); }, dot = (k, p, s) => inside(p) && by.dots.push({ k, x: p[0], y: p[1], s });
  for (const e of elements) {
    const t = e.tags || {}, g = (e.geometry || []).filter(Boolean), k = t.natural === 'water' || /^(reservoir|basin)$/.test(t.landuse) ? 'water' : t.natural === 'wood' || t.landuse === 'forest' ? 'wood' : /^(sand|beach)$/.test(t.natural) ? 'sand' : null;
    if (e.type === 'node') { const p = P(e); if (t.natural === 'tree') dot('trees', p, .8); else if (t.barrier === 'gate') dot('gate', p, 1.3); else if (t.amenity === 'parking') dot('parking', p, 1.4); else if (t.amenity === 'bench') dot('bench', p, 1); else if (t.leisure === 'playground') dot('play', p, 1.3); else if (t.leisure === 'firepit') dot('fire', p, 1.3); continue; }
    if (k) { (e.type === 'relation' ? rings((e.members || []).filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry.filter(Boolean))) : [g]).forEach(r => poly(k, r, k === 'wood' ? 40 : 8)); continue; }
    if (g.length < 2) continue; if (t.amenity === 'parking') { dot('parking', mid(g), 1.4); continue; } if (t.leisure === 'playground') { dot('play', mid(g), 1.3); continue; }
    const l = t.waterway ? 'river' : ROAD.test(t.highway) ? 'road' : PATH.test(t.highway) ? 'path' : null; if (l && t.tunnel !== 'yes' && !(l === 'path' && t.footway)) clipLine(g.map(P)).forEach(p => by[l].push(p));
  }
  const big = (l, f, n) => l.map(p => [f(p), p]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]), tidy = p => { const r = thin(p); return r.filter((q, i) => !i || q[0] !== r[i - 1][0] || q[1] !== r[i - 1][1]); }, ring = p => { const n = Math.floor(p.length / 2), a = tidy(p.slice(0, n + 1)), b = tidy([...p.slice(n), p[0]]), r = [...a, ...b.slice(1, -1)]; return r.length > 60 ? r.filter((_, i) => i % 2 === 0) : r; };
  /** Уривки однієї дороги зшиваємо, щоб не було стиків */
  const sew = l => { l = l.map(p => [...p]); for (let go = true; go;) { go = false; out: for (const a of l) for (const b of l) { if (a === b) continue; const D = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]) < .4, z = a[a.length - 1]; if (D(z, b[0])) a.push(...b.slice(1)); else if (D(z, b[b.length - 1])) a.push(...[...b].reverse().slice(1)); else continue; l.splice(l.indexOf(b), 1); go = true; break out; } } return l; };
  const lines = (k, min, n) => big(sew(by[k]).filter(p => long(p) > min), long, n).map(p => ({ k, pts: tidy(p) })).filter(i => i.pts.length > 1), areas = (k, n) => big(by[k], area, n).map(p => ({ k, pts: ring(p) })).filter(i => i.pts.length > 2 && blob(i.pts));
  const far = [], dots = by.dots.filter(d => { const lim = d.k === 'trees' ? 7 : 12; if (far.some(q => q.k === d.k && Math.hypot(q.x - d.x, (q.y - d.y) * H) < lim)) return false; far.push(d); return true; }).slice(0, 24).map(d => ({ ...d, x: Math.round(d.x * 10) / 10, y: Math.round(d.y * 10) / 10, r: 0 }));
  return [...areas('sand', 6), ...areas('water', 12), ...areas('wood', 14), ...lines('river', 12, 8), ...lines('road', 14, 18), ...lines('path', 14, 24), ...dots];
}
