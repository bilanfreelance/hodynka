// «Сьогодні» для бізнесу з орендою: скільки місць зайнято вночі, завдання обраного дня, зроблене й підказки.
import { addDays, dm, mins, plural } from '../../shared/dates.js'; import { Icon, Skeleton } from '../../shared/ui.jsx'; import { useApp } from '../store.jsx'; import { Retry, mem } from '../day/util.jsx'; import { lateIn, lateOut } from '../day/marks.jsx'; import { Tasks, rentTasks } from '../day/tasks.jsx';
import { dayOf } from './grid.jsx'; import { near, nights, useStays } from './dates.jsx';

const alive = v => v.stay && !['cancelled', 'no_show', 'waitlisted'].includes(v.status);
/** Проживання від сьогодні на два тижні. Далекий день, обраний на карті, довантажуємо окремо */
export const useStayDay = day => { const { cfg, today } = useApp(), [d, e, reload] = useStays(today, addDays(today, 14)), far = day < today || day > addDays(today, 13), [w] = useStays(far ? day : today, addDays(far ? day : today, 14)); return { on: nights(cfg).length > 0, d, e, reload, x: dayOf(d), dd: far ? w : d }; };
/** Три комірки шапки. Приїзд і виїзд рахують і тих, хто мав бути раніше, а позначки досі немає */
export function rentFacts({ now, today }, d, go) {
  const l = d.stays.filter(alive), to = id => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), x = dayOf(d), wait = l.filter(v => v.stay.state === 'booked' && v.stay.from <= today && v.stay.to >= today && !v.pay_until), late = wait.filter(v => lateIn(v, now)), here = l.filter(v => v.stay.state === 'in' && v.stay.to <= today), over = here.filter(v => lateOut(v, now)), dirty = x.clean.filter(c => c.state === 'dirty'), hot = dirty.filter(c => c.next_at?.slice(0, 10) <= today && mins(c.next_at.slice(11, 16)) - mins(now) <= 180), later = x.clean.length - dirty.length, none = 'сьогодні немає', jump = to('tasks');
  return [late.length ? { l: 'Приїзд', n: late.length, t: plural(late.length, 'запізнюється', 'запізнюються', 'запізнюються'), k: 'y', on: jump } : wait.length ? { l: 'Приїзд', n: wait.length, t: 'чекаємо', on: jump } : x.in.length ? { l: 'Приїзд', ok: true, t: 'усі приїхали', on: jump } : { l: 'Приїзд', t: none },
    over.length ? { l: 'Виїзд', n: over.length, t: plural(over.length, 'мав виїхати', 'мали виїхати', 'мали виїхати'), k: 'y', on: jump } : here.length ? { l: 'Виїзд', n: here.length, t: 'ще тут', on: jump } : x.out.length ? { l: 'Виїзд', ok: true, t: 'усі виїхали', on: jump } : { l: 'Виїзд', t: none },
    dirty.length ? { l: 'Прибирання', n: dirty.length, t: hot.length ? 'прибрати зараз' : 'прибрати', k: hot.length ? 'r' : false, on: () => go('clean') } : later ? { l: 'Прибирання', n: later, t: 'після виїзду', on: () => go('clean') } : { l: 'Прибирання', ok: true, t: 'усе чисто', on: () => go('clean') }];
}
export function StayToday({ st, day, Q, tips, open, more, today: T, money }) {
  const app = useApp(), { go, today, cfg } = app, { d, e, reload, dd } = st, n = nights(cfg).length, live = day === today;
  if (!d || !dd) return <div style="margin-top:16px">{e ? <Retry e={e} onClick={reload} /> : <Skeleton h={76} n={2} />}</div>;
  const inn = dd.stays.filter(v => alive(v) && v.stay.state !== 'out' && v.stay.from <= day && v.stay.to > day).length, next = d.stays.filter(v => v.stay?.from > today && ['confirmed', 'cancel_requested'].includes(v.status))[0], X = live ? T : rentTasks(app, dd, Q, day, open);
  return <div class="sy-today">{n > 0 && <button type="button" class="sy-occ" onClick={() => { mem.cal = { view: 'places', date: day }; go('calendar'); }}><span class="grow"><b class="t2">{live ? 'Цієї ночі' : `У ніч на ${dm(addDays(day, 1))}`} зайнято {inn} з {n}</b><span class="sy-m" aria-hidden="true"><i style={{ width: `${Math.min(100, inn / n * 100)}%` }} /></span></span><Icon n="next" s={18} /></button>}
    <div id="tasks"><Tasks key={day} {...X} more={live && more} tips={live ? tips : []} title={live ? null : `${day < today ? 'Що було' : 'Що буде'} ${dm(day)}`} empty={live ? next && `Наступні гості ${near(next.stay.from, today)}: ${[next.stay.unit, next.client_name].filter(Boolean).join(', ')}` : 'На цей день нічого не заплановано'} /></div>{live && money}</div>;
}
