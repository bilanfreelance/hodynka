// Дві позначки на кожному записі й бронюванні, однакові всюди: де людина і що з грошима. Слова й кольори живуть лише тут.
import { diffDays, mins, money } from '../../shared/dates.js'; import { cx } from '../../shared/ui.jsx'; import { got, toPay } from './util.jsx';

const endOf = v => v.stay ? `${v.stay.to}T${v.stay.late_out || v.stay.check_out}` : v.local_end;
/** Гроші: {k, t: коротко для рядка, full: повністю, due}. Наперед спокійно, поки гості живуть чи людина в кріслі жовтим, після виселення борг. Без ціни null */
export function moneyOf(v, now) {
  const m = n => money(n, v.currency), due = v.paid ? 0 : toPay(v), have = got(v);
  if (v.cls) return !v.total ? null : have >= v.total ? { k: 'ok', t: 'Оплачено' } : { k: 'no', t: `Ще ${m(v.total - have)}`, due: v.total - have };
  if (['cancelled', 'no_show', 'waitlisted'].includes(v.status)) return v.status === 'cancelled' && v.in_hand > 0 && !v.back ? { k: 'now', t: `Повернути ${m(v.in_hand)}`, due: 0 } : null;
  if (!(v.total > 0)) return v.covered > 0 ? { k: 'ok', t: 'Абонемент' } : null;
  if (due <= 0) return { k: 'ok', t: 'Оплачено' };
  const over = v.stay ? v.stay.state === 'out' || endOf(v) < now && v.stay.state !== 'in' : v.status === 'completed' || endOf(v) <= now, part = have > 0 && `${v.prepaid > 0 && !v.taken ? 'Передоплата' : 'Внесли'} ${m(have)}, ще ${m(due)}`;
  if (over) return { k: 'debt', t: `Борг ${m(due)}`, full: `Борг ${m(due)}`, due };
  return { k: (v.stay ? v.stay.state !== 'booked' : v.local_start <= now) ? 'now' : 'no', t: part ? `Ще ${m(due)}` : 'Не оплачено', full: part || `Не оплачено, ${m(due)}`, due };
}
export const MoneyChip = ({ v, now, full }) => { const x = moneyOf(v, now); return x && <span class={cx('mk', 'm-' + x.k)}>{full && x.full || x.t}</span>; };
/** Гості мали вже бути, а позначки немає. Сказали годину: чекаємо ще пів години; не сказали: до вечора це не запізнення */
export function lateIn(v, now) { const s = v.stay, d = now.slice(0, 10); if (!s || s.state !== 'booked' || v.pay_until || !['confirmed', 'cancel_requested'].includes(v.status)) return false; return s.from < d || s.from === d && mins(now) >= mins(s.arrive || s.check_in) + (s.arrive ? 30 : 240); }
export const lateOut = (v, now) => { const s = v.stay, d = now.slice(0, 10); return !!s && s.state === 'in' && (s.to < d || s.to === d && mins(now) > mins(s.late_out || s.check_out)); };
/** Де гості: Очікуємо, Живуть, Виїхали, Не приїхали */
export function whereOf(v, today, now) {
  const s = v.stay, n = diffDays(today, s.from);
  if (v.status === 'cancelled') return 'Скасовано'; if (v.status === 'no_show') return 'Не приїхали'; if (v.status === 'cancel_requested') return 'Просить скасувати'; if (v.pay_until) return 'Чекає на оплату';
  if (s.state === 'out' || v.status === 'completed') return 'Виїхали'; if (s.state === 'in') return s.to <= today ? 'Живуть, виселення сьогодні' : 'Живуть';
  return now && lateIn(v, now) ? 'Запізнюються' : n === 0 ? 'Очікуємо сьогодні' : n === 1 ? 'Очікуємо завтра' : 'Очікуємо';
}
export const AUTO = 'позначено автоматично';
