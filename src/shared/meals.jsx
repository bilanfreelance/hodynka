// Харчування: сніданок, обід, вечеря. Ціна за порцію, гість каже, на скількох людей і в які дні. День рахуємо від заселення (0), так само як база.
import './meals.css';
import { addDays, cnt, dayNum, diffDays, dm, full } from './dates.js';
export const MEALS = { breakfast: ['Сніданок', 'm-sunrise', '09:00', 'Зранку після кожної ночі, разом із днем виселення', [1, '20:00']], lunch: ['Обід', 'm-sun', '13:00', 'У дні між заселенням і виселенням, тож для однієї ночі обіду немає', [0, '09:00']], dinner: ['Вечеря', 'm-moon', '19:00', 'Щовечора, крім дня виселення', [0, '14:00']], own: ['Своє', 'm-clock', '16:00', 'У дні проживання, коли гість уже заселився і ще не виїхав', [0, '10:00']] };
/** Тарілка з виделкою й ножем, у кутку знак часу доби */
export const mealIcon = a => (MEALS[a?.meal || a] || MEALS.own)[1];
const WD = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
/** Дні, коли цю їжу подають: [{i, d}]. a: сама послуга або лише її вид; w = {ci, co}: своя їжа дивиться на час заселення й виселення */
export const mealDays = (a, from, to, w) => { const meal = a?.meal || a, n = diffDays(from, to), own = meal === 'own', x = own ? a.serve >= (w?.ci || '14:00') ? 0 : 1 : meal === 'dinner' ? 0 : 1, z = own ? a.serve <= (w?.co || '11:00') ? n : n - 1 : meal === 'breakfast' ? n : n - 1; return Array.from({ length: Math.max(0, z - x + 1) }, (_, k) => ({ i: x + k, d: addDays(from, x + k) })); };
/** До котрої приймають замовлення на день d: місцевий час «2027-01-03T20:00» */
export const mealCut = (a, d) => { const [k, t] = a.cut_time ? [a.cut_days || 0, a.cut_time] : MEALS[a.meal]?.[4] || [0, a.serve], x = `${addDays(d, -k)}T${t}`, z = `${d}T${a.serve || '23:59'}`; return x < z ? x : z; };
export const mealOpen = (a, d, now) => !now || now.slice(0, 16) < mealCut(a, d);
/** «Замовити можна до 20:00 напередодні» */
export const cutText = a => { const [k, t] = a.cut_time ? [a.cut_days || 0, a.cut_time] : MEALS[a.meal]?.[4] || [0, a.serve]; return `Замовити чи змінити можна до ${t} ${k === 0 ? 'того самого дня' : k === 1 ? 'напередодні' : `за ${k} дні`}`; };
/** Обрані дні, що справді є: усі, якщо нічого не обирали або обране вже не потрапляє в дати */
export const chosen = (days, on) => { const x = on ? days.filter(d => on.includes(d.i)) : days; return x.length ? x : days; };
/** Що піде в базу: {qty} або {qty, days}, коли обрано не всі дні */
export const mealAsk = (days, on, qty) => { const x = chosen(days, on); return { qty, ...(x.length < days.length && { days: x.map(d => d.i) }) }; };
export const portions = n => cnt(n, 'порція', 'порції', 'порцій');
/** Дні дотиком. Останній не знімаємо: щоб прибрати зовсім, вимикають саму їжу */
export function MealDays({ days, on, set, name }) {
  if (days.length < 2) return null; const x = chosen(days, on).map(d => d.i), put = i => { const y = x.includes(i) ? x.filter(k => k !== i) : [...x, i].sort((a, b) => a - b); if (y.length) set(y.length === days.length ? null : y); };
  return <div class="ml-d" role="group" aria-label={`${name}: дні`}>{days.map(({ i, d }) => <button type="button" key={i} aria-pressed={x.includes(i)} aria-label={full(d)} onClick={() => put(i)}><span><small>{WD[new Date(d + 'T00:00Z').getUTCDay()]}</small>{dayNum(d)}</span></button>)}</div>;
}
/** «26, 27, 28 грудня по 2»: дні з однаковою кількістю разом. l: [{d, n}] за датою */
export const mealText = l => [...new Set(l.map(m => m.n))].map(n => { const ds = l.filter(m => m.n === n).map(m => m.d); return ds.map((d, i) => ds[i + 1]?.slice(0, 7) === d.slice(0, 7) ? dayNum(d) : dm(d)).join(', ') + ` по ${n}`; }).join('; ');
