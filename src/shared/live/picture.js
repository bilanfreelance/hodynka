// Готова картинка карти: складаємо раз, коли власник зберігає, а гість бачить уже звичайне зображення.
import { floor, frame, lights, plan, shine, things, windowOf } from './compose.js'; import { kit } from './kit.js'; import { KITS } from './kits.js'; import { sceneOf } from './scene.js';
/** Дві форми: висока для телефона й вузького блока, широка для великого екрана. [відношення сторін, ширина в точках] */
export const FORMS = [[2 / 3, 1080], [1.7, 1700]];
/** Яка з двох картинок закриє блок такої форми без порожніх країв; -1: жодна */
export const formFor = r => r >= .667 && r <= .803 ? 0 : r > .803 && r <= 1.7 ? 1 : -1;
/** Де стоїть картинка в блоці w × h */
export const boxFor = (n, w, h) => { const V = windowOf(w / h), P = windowOf(FORMS[n][0]), s = w / V.w; return { left: (P.x - V.x) * s, top: (P.y - V.y) * s, width: P.w * s, height: P.h * s }; };
const LOOK = 1; // змінився вигляд самої карти: старі картинки оновляться з наступним збереженням
/** Відбиток малюнка: інший малюнок чи пора року, то картинка вже не про нього */
export const markOf = (items, season) => { const s = JSON.stringify([LOOK, KITS, season || 'summer', (items || []).map(i => i.pts ? [i.k, i.pts, !!i.q] : [i.k, +i.x, +i.y, +(i.s ?? 1), +(i.r || 0)])]); let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909); return (b >>> 0).toString(36) + (a >>> 0).toString(36); };
/** Які картинки потрібні за вибраного світла */
export const wants = hour => hour === 'day' ? ['d'] : hour === 'night' ? ['n'] : ['d', 'n'];
const jpeg = async (c, most = 370e3) => { let b; for (let q = .8; q > .35; q -= .09) { b = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (!b) throw Error('jpeg'); if (b.size <= most) break; } return b; }, rest = () => new Promise(r => setTimeout(r, 30));
/** Повертає {d: [висока, широка], n: [...]}: самі файли */
export async function picture(items, pins, season, hour) {
  const K = await kit(season || 'summer'), D = sceneOf(items, pins), need = wants(hour), out = {};
  for (const [n, [ratio, W]] of FORMS.entries()) {
    await rest(); const V = frame(ratio, W), c = document.createElement('canvas'), g = c.getContext('2d'), P = plan(D, K), L = need.includes('n') && lights(D, K); c.width = W; c.height = V.H; floor(g, P, K, W); things(g, P.L, K, V.sc);
    const day = need.includes('d') && L ? (o => { o.width = W; o.height = V.H; o.getContext('2d').drawImage(c, 0, 0); return o; })(document.createElement('canvas')) : c; if (L) shine(g, L, K);
    if (L) (out.n ||= [])[n] = await jpeg(c); if (need.includes('d')) (out.d ||= [])[n] = await jpeg(day); c.width = day.width = 1;
  }
  return out;
}
