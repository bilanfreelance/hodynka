// «Сьогодні» для бізнесу з орендою: заїзди, виїзди, прибирання й скільки місць зайнято цієї ночі.
import { MealsHint } from './kitchen.jsx'; import { useState } from 'preact/hooks';
import { addDays, cnt } from '../../shared/dates.js'; import { Btn, Icon, Skeleton } from '../../shared/ui.jsx'; import { useApp } from '../store.jsx'; import { Retry, mem } from '../day/util.jsx';
import { DayTiles, StayGo, StayRow, dayOf } from './grid.jsx'; import { CleanRow } from './clean.jsx'; import { near, nights, unitsOf, useStays } from './dates.jsx';

/** Проживання на сьогодні й два тижні вперед. on: чи є місця за ніч */
export const useStayDay = () => { const { cfg, today } = useApp(), [d, e, reload] = useStays(today, addDays(today, 14)); return { on: nights(cfg).length > 0, d, e, reload, x: dayOf(d) }; };
export function StayToday({ st }) {
  const { go, today, cfg, isDesk } = useApp(), { d, e, reload, x } = st, n = nights(cfg).length, sec = (t, note, l) => <section class="sy-td"><div class="row" style="justify-content:space-between;align-items:baseline"><h2 class="t1">{t}</h2>{note && <span class="sm dim">{note}</span>}</div><div class="col g8" style="margin-top:8px">{l}</div></section>;
  const [all, more] = useState(false); if (!d) return <div style="margin-top:16px">{e ? <Retry e={e} onClick={reload} /> : <Skeleton h={76} n={2} />}</div>;
  const inn = d.stays.filter(v => v.stay && !['cancelled', 'no_show', 'waitlisted'].includes(v.status) && v.stay.from <= today && v.stay.to > today).length, next = d.stays.filter(v => v.stay?.from > today && ['confirmed', 'cancel_requested'].includes(v.status)), c = x.clean, show = l => all ? l : l.slice(0, 6), rest = Math.max(x.in.length, x.out.length, c.length) > 6 && !all;
  const open = o => o.list === 'in' ? document.getElementById('sy-in')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) : document.getElementById('sy-out')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return <div class="sy-today"><DayTiles d={d} open={open} />{n > 0 && <button type="button" class="sy-occ" onClick={() => { mem.cal = { view: 'places', date: today }; go('calendar'); }}><span class="grow"><b class="t2">Цієї ночі зайнято {inn} з {n}</b><span class="sy-m" aria-hidden="true"><i style={{ width: `${Math.min(100, inn / n * 100)}%` }} /></span></span><Icon n="next" s={18} /></button>}
    {x.in.length > 0 && <div id="sy-in">{sec('Заїзди', cnt(x.in.length, 'бронювання', 'бронювання', 'бронювань'), show(x.in).map(v => <StayRow key={v.visit_id} v={v} kind="in" act={<StayGo v={v} kind="in" />} />))}</div>}
    {x.out.length > 0 && <div id="sy-out">{sec('Виїзди', cnt(x.out.length, 'бронювання', 'бронювання', 'бронювань'), show(x.out).map(v => <StayRow key={v.visit_id} v={v} kind="out" act={<StayGo v={v} kind="out" />} />))}</div>}
    {c.length > 0 && sec('Прибирання', null, show(c).map(y => <CleanRow key={y.unit_id} c={y} />))}{rest && <Btn kind="card" size="s" style="width:100%;margin-top:8px" onClick={() => more(true)}>Показати все</Btn>}<MealsHint />
    {!x.in.length && !x.out.length && <p class="sm dim" style="padding:14px 4px 0">Сьогодні без заїздів і виїздів.{next[0] && ` Наступний заїзд ${near(next[0].stay.from, today)}: ${[next[0].stay.unit, next[0].client_name].filter(Boolean).join(', ')}.`}</p>}</div>;
}
