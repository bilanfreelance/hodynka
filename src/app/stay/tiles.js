// Запасне джерело обрисів: векторні плитки OpenFreeMap (комерційне використання дозволене, без ключів і лімітів). Беремо, коли Overpass зайнятий.
// Повертає те саме, що й Overpass: елементи з tags і geometry, тож далі їх малює той самий convert.
import { SHAPES } from '../../shared/config.js';

/** Мінімальний читач protobuf: рівно стільки, скільки треба для Mapbox Vector Tile */
function reader(b) {
  let i = 0; const v = () => { let r = 0, m = 1, c; do { c = b[i++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; };
  return { each(f) { while (i < b.length) { const k = v(), n = Math.floor(k / 8), w = k & 7; if (w === 0) f(n, v()); else if (w === 2) { const l = v(); f(n, b.subarray(i, i += l)); } else if (w === 1) { f(n, new DataView(b.buffer, b.byteOffset + i, 8).getFloat64(0, true)); i += 8; } else if (w === 5) { f(n, new DataView(b.buffer, b.byteOffset + i, 4).getFloat32(0, true)); i += 4; } else throw new Error('pbf'); } }, nums() { const o = []; while (i < b.length) o.push(v()); return o; } };
}
const zig = n => n % 2 ? -(n + 1) / 2 : n / 2;
/** Байти плитки → { назва шару: [{ type, tags, lines: [[[x, y], …], …] }] }, координати в частках плитки 0–1 */
export function decode(bytes, want) {
  const out = {}, txt = new TextDecoder();
  reader(bytes).each((n, layer) => {
    if (n !== 3) return; let name = '', ext = 4096; const keys = [], vals = [], raw = [];
    reader(layer).each((k, x) => { if (k === 1) name = txt.decode(x); else if (k === 2) raw.push(x); else if (k === 3) keys.push(txt.decode(x)); else if (k === 4) { let q = null; reader(x).each((t, y) => { q = t === 1 ? txt.decode(y) : t === 6 ? zig(y) : y; }); vals.push(q); } else if (k === 5) ext = x; });
    if (!want.includes(name)) return;
    out[name] = raw.map(f => {
      let type = 0, tg = [], g = []; reader(f).each((k, x) => { if (k === 2) tg = reader(x).nums(); else if (k === 3) type = x; else if (k === 4) g = reader(x).nums(); });
      const tags = {}, lines = []; for (let i = 0; i < tg.length; i += 2) tags[keys[tg[i]]] = vals[tg[i + 1]];
      let x = 0, y = 0, l = null; for (let i = 0; i < g.length;) { const c = g[i] & 7, m = g[i++] >> 3; if (c === 7) { if (l) l.push(l[0]); continue; } for (let j = 0; j < m; j++) { x += zig(g[i++]); y += zig(g[i++]); if (c === 1) lines.push(l = []); l.push([x / ext, y / ext]); } }
      return { type, tags, lines };
    });
  });
  return out;
}
const tx = (lon, z) => (lon + 180) / 360 * 2 ** z, ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
const turn = r => r.slice(1).reduce((s, b, i) => s + r[i][0] * b[1] - b[0] * r[i][1], 0);
/** Лінію ріжемо рівно по краю плитки: сусідні шматки тоді сходяться кінцями й зшиваються */
const cut = l => { const o = []; let c = null; for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]]; let s = 0, e = 1; for (const k of [0, 1]) { const d = b[k] - a[k]; for (const [q, r] of [[-d, a[k]], [d, 1 - a[k]]]) if (!q) { if (r < 0) e = -1; } else if (q < 0) s = Math.max(s, r / q); else e = Math.min(e, r / q); } if (s > e) { c = null; continue; } const at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; if (!c || s > 0) o.push(c = [at(s)]); c.push(at(e)); if (e < 1) c = null; } return o; };
const ROAD = { motorway: 1, trunk: 1, primary: 1, secondary: 1, tertiary: 1, minor: 'residential', service: 1, track: 1, path: 1, path_construction: 0 };
const LINES = { waterway: t => ['river', 'stream', 'canal'].includes(t.class) && { waterway: t.class }, transportation: t => ROAD[t.class] && t.subclass !== 'platform' && { highway: ROAD[t.class] === 1 ? t.class : ROAD[t.class], ...(t.brunnel === 'tunnel' && { tunnel: 'yes' }) } };
const AREAS = { water: t => t.class !== 'swimming_pool' && t.brunnel !== 'tunnel' && { natural: 'water' }, landcover: t => ({ wood: { natural: 'wood' }, sand: { natural: 'sand' } })[t.class] }, POI = t => ({ parking: { amenity: 'parking' }, playground: { leisure: 'playground' }, gate: { barrier: 'gate' } })[t.subclass] || (t.class === 'parking' && { amenity: 'parking' });
export async function loadTiles(lat, lon, r, get = fetch) {
  const info = await get(SHAPES).then(x => { if (!x.ok) throw new Error('tiles ' + x.status); return x.json(); }), url = info.tiles[0], dLat = r / 110574, dLon = r / (111320 * Math.cos(lat * Math.PI / 180)), got = new Map(), out = [];
  const box = (z, k) => [Math.floor(tx(lon - dLon * k, z)), Math.floor(tx(lon + dLon * k, z)), Math.floor(ty(lat + dLat * k, z)), Math.floor(ty(lat - dLat * k, z))];
  const tile = (z, x, y) => { const k = [z, x, y].join('/'); if (!got.has(k)) got.set(k, get(url.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then(async q => { if (q.status === 404 || q.status === 204) return {}; if (!q.ok) throw new Error('tiles ' + q.status); return decode(new Uint8Array(await q.arrayBuffer()), ['water', 'waterway', 'landcover', 'transportation', 'poi']); })); return got.get(k); };
  const put = async (z, [x0, x1, y0, y1], set, how) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const t = await tile(z, x, y), P = ([a, b]) => ({ lon: (x + a) / 2 ** z * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + b) / 2 ** z))) * 180 / Math.PI }); for (const n in set) (t[n] || []).forEach(f => { const g = set[n](f.tags); if (g) how(f, g, P); }); } };
  // Площі беремо з найдокладнішої плитки, що накриває весь видимий шматок: інакше ліс і озеро мали б шов посередині
  const z = [14, 13, 12].find(q => { const [a, b, c, d] = box(q, .65); return a === b && c === d; }) || 12;
  await put(z, box(z, .65), AREAS, (f, tags, P) => f.lines.filter(l => l.length > 3 && turn(l) > 0).forEach(l => out.push({ type: 'way', tags, geometry: l.map(P) })));
  await put(14, box(14, 1), LINES, (f, tags, P) => f.type === 2 && f.lines.flatMap(cut).forEach(l => out.push({ type: 'way', tags, geometry: l.map(P) })));
  await put(14, box(14, 1), { poi: POI }, (f, tags, P) => { const p = f.lines[0]?.[0]; if (p) out.push({ type: 'node', tags, ...P(p) }); });
  return out;
}
