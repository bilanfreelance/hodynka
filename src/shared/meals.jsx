// Харчування: сніданок, обід, вечеря. Ціна за порцію, гість каже, на скількох людей і в які дні. День рахуємо від заїзду (0), так само як база.
import './meals.css';
import { addDays, cnt, dayNum, diffDays, dm, full } from './dates.js';
export const MEALS = { breakfast: ['Сніданок', 'sun', '09:00', 'Зранку після кожної ночі, разом із днем виїзду'], lunch: ['Обід', 'pot', '13:00', 'У дні між заїздом і виїздом, тож для однієї ночі обіду немає'], dinner: ['Вечеря', 'moon', '19:00', 'Щовечора, крім дня виїзду'] };
const WD = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
/** Дні, коли цю їжу подають: [{i, d}] */
export const mealDays = (meal, from, to) => { const n = diffDays(from, to), a = meal === 'dinner' ? 0 : 1, b = meal === 'breakfast' ? n : n - 1; return Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => ({ i: a + k, d: addDays(from, a + k) })); };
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
