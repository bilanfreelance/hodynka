// Реалістичний вигляд карти: готова картинка місцевості, знята з того самого малюнка (map3d/). Картинку шукаємо за відбитком малюнка:
// змінили доріжку чи озеро, то відбиток інший, старої картинки не показуємо й малюємо карту, як завжди. Позначки на відбиток не впливають.
import { WEB } from './config.js'; import { SHOTS } from './territory-shots.js';
/** Вигляди: [код стилю, назва, темний] */
export const REAL = [['r-summer', 'Літо згори'], ['r-autumn', 'Осінь'], ['r-winter', 'Зима'], ['r-sunset', 'Захід сонця'], ['r-evening', 'Вечір'], ['r-mist', 'Ранковий туман']];
export const isReal = style => /^r-/.test(style || ''), realName = style => REAL.find(r => r[0] === style)?.[1];
/** Відбиток малюнка: те саме місце, той самий рядок, хоч у якому порядку база віддала поля */
export const keyOf = items => { const s = JSON.stringify((items || []).map(i => i.pts ? [i.k, i.pts] : [i.k, i.x, i.y, i.s ?? 1, i.r || 0])); let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909); return (b >>> 0).toString(36) + (a >>> 0).toString(36); };
/** Площина, знята під кутом: чотири кути поля на картинці → куди потрапляє будь-яка точка поля, і назад */
const plane = ([[x0, y0], [x1, y1], [x3, y3], [x2, y2]]) => {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, q = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / q, h = (dx1 * sy - sx * dy1) / q;
  const [a, b, c, d, e, f] = [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0], A = e - f * h, B = c * h - b, C = b * f - c * e, D = f * g - d, E = a - c * g, F = c * d - a * f, G = d * h - e * g, I = b * g - a * h, J = a * e - b * d;
  const run = (m, u, v) => { const w = m[6] * u + m[7] * v + m[8]; return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w]; };
  return { to: (x, y) => run([a, b, c, d, e, f, g, h, 1], x / 100, y / 100), from: (x, y) => run([A, B, C, D, E, F, G, I, J], x, y).map(v => v * 100) };
};
const memo = new WeakMap();
/** Картинка для цього малюнка в цьому вигляді або null. to(x, y): точка поля → місце на картинці, у відсотках */
export function realOf(items, style) {
  if (!isReal(style) || !items?.length) return null; let k = memo.get(items); if (!k) memo.set(items, k = keyOf(items)); const c = SHOTS[k]?.[style.slice(2)]; if (!c) return null;
  const u = `${WEB}real/${k}/${style.slice(2)}`; return { id: style.slice(2), src: u + '.webp', mini: u + '-s.webp', dark: style === 'r-evening', ...plane(c) };
}
export const hasReal = items => !!realOf(items, 'r-summer');
