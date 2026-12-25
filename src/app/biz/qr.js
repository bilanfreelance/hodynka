// QR-код: байтовий режим, корекція M, версії 1–10 (до 213 байтів). Повертає матрицю true/false.
const B = [, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
const AL = [, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; }
const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;
function ecc(data, n) {
  let g = [1]; for (let i = 0; i < n; i++) { const h = [...g, 0]; g.forEach((c, j) => { h[j + 1] ^= mul(c, EXP[i]); }); g = h; }
  const r = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = r[i]; if (f) g.forEach((c, j) => { r[i + j] ^= mul(c, f); }); }
  return r.slice(data.length);
}
const bch = (v, poly, n) => { const top = 31 - Math.clz32(poly); let d = v << top; while (d && 31 - Math.clz32(d) >= top) d ^= poly << (31 - Math.clz32(d) - top); return v << n | d; };
const MASK = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2];

function penalty(m) {
  const n = m.length; let p = 0, dark = 0;
  for (const at of [(i, j) => m[i][j], (i, j) => m[j][i]]) for (let i = 0; i < n; i++) {
    let run = 1, bits = '';
    for (let j = 0; j < n; j++) { bits += +at(i, j); if (j && at(i, j) === at(i, j - 1)) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; }
    for (const pat of ['10111010000', '00001011101']) for (let k = bits.indexOf(pat); k >= 0; k = bits.indexOf(pat, k + 1)) p += 40;
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { dark += +m[i][j]; if (i && j && m[i][j] === m[i - 1][j] && m[i][j] === m[i][j - 1] && m[i][j] === m[i - 1][j - 1]) p += 3; }
  return p + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
}

export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const cap = v => { const [, a, x, b = 0, y = 0] = B[v]; return a * x + b * y; };
  let v = 1; while (v <= 10 && bytes.length + (v > 9 ? 3 : 2) > cap(v)) v++;
  if (v > 10) throw new Error('QR: задовгий текст');
  let bits = '0100' + bytes.length.toString(2).padStart(v > 9 ? 16 : 8, '0') + bytes.map(b => b.toString(2).padStart(8, '0')).join('');
  bits += '0'.repeat(Math.min(4, cap(v) * 8 - bits.length)); bits += '0'.repeat((8 - bits.length % 8) % 8);
  const data = bits.match(/.{8}/g).map(x => parseInt(x, 2)); for (let i = 0; data.length < cap(v); i++) data.push(i % 2 ? 17 : 236);
  const [en, a, x, b = 0, y = 0] = B[v], blocks = []; let o = 0;
  for (const [cnt, len] of [[a, x], [b, y]]) for (let i = 0; i < cnt; i++) { blocks.push(data.slice(o, o + len)); o += len; }
  const ec = blocks.map(d => ecc(d, en)), out = [];
  for (let i = 0; i < Math.max(x, y); i++) blocks.forEach(d => { if (i < d.length) out.push(d[i]); });
  for (let i = 0; i < en; i++) ec.forEach(d => out.push(d[i]));

  const n = v * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(null)), set = (r, c, z) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = !!z; };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) { const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); set(r0 + r, c0 + c, d < 4 && d !== 2); }
  for (const r of AL[v]) for (const c of AL[v]) if (m[r][c] === null) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) set(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) !== 1);
  for (let i = 8; i < n - 8; i++) { if (m[6][i] === null) m[6][i] = i % 2 === 0; if (m[i][6] === null) m[i][6] = i % 2 === 0; }
  const info = (g, f, w) => { for (let i = 0; i < 15; i++) { const z = f >> i & 1; w(g, i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, z); w(g, 8, i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i, z); } w(g, n - 8, 8, 1); };
  const put = (g, r, c, z) => { g[r][c] = !!z; };
  info(m, 0, put);
  if (v > 6) { const f = bch(v, 0x1F25, 12); for (let i = 0; i < 18; i++) { const z = f >> i & 1, p = Math.floor(i / 3), q = n - 11 + i % 3; put(m, p, q, z); put(m, q, p, z); } }
  const free = m.map(r => r.map(c => c === null)); let k = 0;
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const q of [c, c - 1]) if (free[r][q]) { m[r][q] = !!(out[k >> 3] >> (7 - (k & 7)) & 1); k++; } } }
  let best, low = Infinity;
  MASK.forEach((f, i) => { const g = m.map((r, y1) => r.map((z, x1) => free[y1][x1] && !f(y1, x1) ? !z : z)); info(g, bch(i, 0x537, 10) ^ 0x5412, put); const p = penalty(g); if (p < low) { low = p; best = g; } });
  return best;
}
/** Один SVG-шлях для всієї матриці */
export const qrPath = m => m.map((r, y) => r.map((z, x) => z ? `M${x} ${y}h1v1h-1z` : '').join('')).join('');
