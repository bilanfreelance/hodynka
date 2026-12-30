// Після візиту: записатися на те саме через 2, 3 або 4 тижні. Один блок замість окремої кнопки внизу
import { addDays, dayNum, MONS, nowIn, wd, WD, dm } from '../../shared/dates.js'; import { nextDate, weeksText } from '../../shared/again.js'; import { Icon } from '../../shared/ui.jsx';
import { bookUrl, href } from '../lib.js'; import { againUrl } from '../visit.jsx';
export function Again({ v, biz }) {
  if (biz && !biz.missing && !biz.accepts_online) return biz.phone ? <section class="ag" aria-label="Записатися знову"><h2 class="h2">Записатися знову</h2><p class="sm dim" style="margin:4px 0 14px">Онлайн-запис зараз вимкнено. Зателефонуйте, і вас запишуть.</p><a class="btn sec full" href={'tel:' + biz.phone}><Icon n="phone" s={20} />Зателефонувати</a></section> : null;
  if (biz?.missing) return null;
  // Послуги могли прибрати: тоді ведемо до переліку, а не на порожній крок
  const same = !biz || v.items.some(i => biz.services.some(s => s.id === i.service_id)), url = same ? againUrl(v, biz) : bookUrl(v.slug), today = biz && nowIn(biz.tz).slice(0, 10), last = biz && addDays(today, biz.max_advance_days || 90);
  const open = d => !biz.hours || !Object.values(biz.hours).some(x => x?.length) || (biz.hours[wd(d)] || []).length > 0;
  const days = biz && same ? [2, 3, 4].map(w => [w, nextDate(today, v.local_start.slice(0, 10), w, open)]).filter(x => x[1] <= last) : [];
  return <section class="ag" aria-label="Записатися знову"><h2 class="h2">Записатися знову</h2><p class="sm dim" style="margin-top:4px">{same ? 'Ті самі послуги, лишиться обрати час' : 'Перелік послуг змінився, оберіть із нового'}</p>
    {days.length > 0 && <div class="ag-d">{days.map(([w, d]) => <a key={w} {...href(url + '&d=' + d)} aria-label={`Записатися ${weeksText(w)}, ${dm(d)}`}><span class="xs dim">{weeksText(w)}</span><span class="t1">{dayNum(d)} {MONS[+d.slice(5, 7) - 1]}</span><span class="xs dim">{WD[wd(d) - 1]}</span></a>)}</div>}
    <a class={'btn full ' + (days.length ? 'sec' : 'pri')} style={days.length ? undefined : 'margin-top:14px'} {...href(url)}>{days.length ? 'Обрати інший день' : 'Записатися'}</a></section>;
}
