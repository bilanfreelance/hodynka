// Невидима перевірка: браузер за мить знаходить число, хеш якого починається з потрібної кількості нулів. Людина цього не бачить, а масовий запис стає боту дорогим.
// Перші 64 байти завдання не міняються, тож рахуємо їх раз, а на кожну спробу йде лише другий блок SHA-256.
import { call } from './lib.js';
const K = [], H0 = []; { const f = x => (x - Math.floor(x)) * 4294967296 | 0; let n = 2; while (K.length < 64) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) { if (H0.length < 8) H0.push(f(Math.sqrt(n))); K.push(f(Math.cbrt(n))); } n++; } }
const W = new Int32Array(64);
function block(h, b, o) {
  for (let i = 0; i < 16; i++) W[i] = b[o + i * 4] << 24 | b[o + i * 4 + 1] << 16 | b[o + i * 4 + 2] << 8 | b[o + i * 4 + 3];
  for (let i = 16; i < 64; i++) { const x = W[i - 15], y = W[i - 2]; W[i] = W[i - 16] + W[i - 7] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ x >>> 3) + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ y >>> 10) | 0; }
  let [a, c, d, e, f, g, i, j] = h;
  for (let k = 0; k < 64; k++) { const t = j + ((f >>> 6 | f << 26) ^ (f >>> 11 | f << 21) ^ (f >>> 25 | f << 7)) + (f & g ^ ~f & i) + K[k] + W[k] | 0, u = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & c ^ a & d ^ c & d) | 0; j = i; i = g; g = f; f = e + t | 0; e = d; d = c; c = a; a = t + u | 0; }
  return [h[0] + a | 0, h[1] + c | 0, h[2] + d | 0, h[3] + e | 0, h[4] + f | 0, h[5] + g | 0, h[6] + i | 0, h[7] + j | 0];
}
/** Перші 32 біти хеша рядка (рядок 64–110 знаків, лише латиниця й цифри) */
export function solver(t) {
  const enc = s => [...s].map(c => c.charCodeAt(0)), head = enc(t + '.'), mid = block(H0, head, 0), rest = head.slice(64);
  return n => { const b = new Uint8Array(64), s = rest.concat(enc(String(n))), bits = (64 + s.length) * 8; b.set(s); b[s.length] = 128; b[62] = bits >> 8; b[63] = bits & 255; return block(mid, b, 0)[0]; };
}
let ready = null;
async function solve(id) { const { t, bits } = await call('human_task', { p_business_id: id }), h = solver(t); for (let n = 0; ; n++) { if (h(n) >>> (32 - bits) === 0) return t + '.' + n; if (n % 4000 === 3999) await new Promise(r => setTimeout(r)); } }
/** Почати рахувати заздалегідь, поки людина пише імʼя */
export const warm = id => { if (ready?.id === id && Date.now() - ready.at < 9e6) return ready.p; ready = { id, at: Date.now(), p: solve(id) }; ready.p.catch(() => { ready = null; }); return ready.p; };
/** Розвʼязок годиться на один запис: після використання наступний рахуємо наново */
export const spent = () => { ready = null; };
