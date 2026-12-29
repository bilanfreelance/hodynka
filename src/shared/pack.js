// Пакет: що всередині, скільки це коштує окремо і яка вигода. Однаково для гостя й власника, так само рахує база (internal.pk_worth)
import { cnt, dur } from './dates.js'; import { pieces } from './piece.js'; import { portions } from './meals.jsx';
const parts = k => ({ hours: k.parts?.hours || (k.hour_unit_id ? [{ id: k.hour_unit_id, hours: k.hours, per: 'stay' }] : []), addons: k.parts?.addons || (k.addon_ids || []).map(id => ({ id })) });
/** Хвилини кожного погодинного обʼєкта за все проживання: {id: хв} */
export const packMin = (k, n = 1) => Object.fromEntries(parts(k).hours.map(e => [e.id, e.hours * 60 * (e.per === 'night' ? n : 1)]));
/** o: {units, addons, n: ночей, g: гостей, rate(h): ціна години, meals(a): скільки днів подають}. Повертає [{id, h | a, name, note, n, sum}] */
export function packIn(k, o) {
  const { units, addons, n = 1, g = 1 } = o, p = parts(k), stay = k.kind !== 'hour';
  return [...p.hours.flatMap(e => { const h = units.find(u => u.id === e.id); if (!h) return []; const t = e.hours * (e.per === 'night' ? n : 1); return [{ id: e.id, h, name: h.name, n: t, note: dur(e.hours * 60) + (e.per === 'night' ? ' щодня' : ''), sum: t * (o.rate ? o.rate(h) : h.stay_price ?? h.price) }]; }),
    ...p.addons.flatMap(e => { const a = addons.find(x => x.id === e.id); if (!a) return []; const q = e.qty || (a.meal ? g : 1), t = a.meal ? q * (o.meals ? o.meals(a) : n) : q * ({ night: n, guest: g, guest_night: g * n }[a.per] || 1);
      return [{ id: e.id, a, name: a.name, n: t, note: a.meal ? o.n ? portions(t) : e.qty ? `${portions(e.qty)} щодня` : 'на всіх гостей щодня' : a.per === 'night' && stay ? o.n ? cnt(t, 'доба', 'доби', 'діб') : 'щодня' : a.per === 'guest' || a.per === 'guest_night' ? o.g ? `× ${t}` : 'на кожного гостя' : t > 1 || a.piece ? pieces(t, a.piece) : '', sum: t * a.price }]; })];
}
export const packWorth = l => l.reduce((s, x) => s + x.sum, 0);
export const packPrice = (k, worth) => k.percent != null ? Math.round(worth * (100 - k.percent) / 100) : k.price;
export const packText = l => l.map(x => x.name + (x.note ? `, ${x.note}` : '')).join('; ');
