// Наступний візит: дата «за N тижнів» у той самий день тижня, що й цей візит
import { addDays, wd } from './dates.js';
/** isOpen(date): якщо день вихідний, беремо найближчий робочий; немає жодного поруч, лишаємо як є */
export function nextDate(today, visitDay, weeks, isOpen) {
  let d = addDays(today, weeks * 7), k = wd(visitDay) - wd(d); if (k > 3) k -= 7; if (k < -3) k += 7; d = addDays(d, k);
  if (isOpen) for (const x of [0, 1, -1, 2, -2, 3, -3]) if (isOpen(addDays(d, x))) return addDays(d, x);
  return d;
}
export const weeksText = n => `за ${n} ${n < 5 ? 'тижні' : 'тижнів'}`;
