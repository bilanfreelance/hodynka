// З чого склалася ціна одного рядка. Спільне для гостя й власника: день і години, «2 год × 800 ₴», свята, лежаки, прибирання окремо.
import { cnt, dm, money } from './dates.js';
const n1 = n => String(n).replace('.', ',');
/** Кілька однакових годин у різні дні = один рядок з усіма днями. x = скільки разів, ats = [[початок, кінець]] */
export const packed = lines => (lines || []).reduce((r, l) => {
  const same = y => y.unit === l.unit && y.kind === l.kind && y.n === l.n && y.price === l.price && y.sum / y.x === l.sum && y.people === l.people && !y.later && !l.later && y.from_later === l.from_later && JSON.stringify(y.note || 0) === JSON.stringify(l.note || 0), x = l.unit && !l.whole && r.find(same), at = l.at && l.till ? [[l.at, l.till]] : [];
  if (x) { x.x++; x.sum += l.sum; x.ats.push(...at); } else r.push({ ...l, x: 1, ats: at }); return r; }, []);
/** l: рядок після packed. → { when: [рядки про час], how: [рядки про розрахунок], sum, fee: прибирання, яке показуємо окремим рядком } */
export function explain(l, cur) {
  const o = l.note || {}, m = v => money(v, cur), ppl = l.people > 1 ? l.people : 1, hours = l.min ? l.min / 60 : l.n, beds = (o.beds || 0) * (o.bed || 0), when = (l.ats || []).map(([a, z]) => `${dm(a)}, ${a.slice(11, 16)}–${z.slice(11, 16)}`);
  const own = o.base ? Math.round(o.base * hours * ppl * (100 + (o.pct || 0)) / 100) : null, exact = own != null && Math.abs((own + beds + (o.fee || 0)) * l.x - l.sum) <= l.x, how = [];
  if (exact) how.push(`${n1(hours)} год × ${m(o.base)}${ppl > 1 ? ` × ${cnt(ppl, 'людина', 'людини', 'людей')}` : ''}${l.x > 1 ? `, ${cnt(l.x, 'раз', 'рази', 'разів')}` : ''}`);
  if (exact && o.we) how.push('Ціна вихідного дня');
  if (exact && o.pct) how.push(`${o.season}: ${o.pct > 0 ? '+' : '−'}${Math.abs(o.pct)}\u00a0%`);
  if (beds) how.push(`Лежаки: ${o.beds} × ${m(o.bed)}`);
  const fee = exact ? (o.fee || 0) * l.x : 0; return { when, how, exact, sum: l.sum - fee, fee };
}
