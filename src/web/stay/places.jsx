// Крок «Оберіть місце»: карта території або список, ціна за весь час одразу
import { useEffect, useRef } from 'preact/hooks';
import { Territory, Pin } from '../../shared/territory.jsx';
import { photoUrl } from '../../shared/photo.jsx'; import { Btn, Icon, Segmented, Skeleton, cx } from '../../shared/ui.jsx'; import { diffDays, money } from '../../shared/dates.js';
import { nb } from '../lib.js'; import { Fail } from '../parts.jsx'; import { Feats, Near, Pic, brief, fits, kidsNo, kindIcon, why } from './kit.jsx';

/** Те саме, що відповіла база, плюс діти: пошук за датами про них не знає */
export const look = (u, r, g) => { const kid = kidsNo(u, g); return { ...r, free: r.free && !kid, why: kid ? 'KIDS_NOT_ALLOWED' : r.why, near: kid || g.a + g.k > u.guests ? [] : r.near }; };
const short = r => r.free ? '' : { DATES_TAKEN: 'Зайнято', MIN_NIGHTS: 'Від ' + r.min_nights + ' ночей', TOO_MANY_GUESTS: 'Замале', KIDS_NOT_ALLOWED: 'Без дітей' }[r.why] || 'Недоступно';

export const hasMap = (biz, list) => !!biz.territory && list.some(u => u.map);
export function MapView({ biz, list, hours, sel, pick, cur }) {
  return <Territory t={biz.territory} photo={biz.territory.photo && photoUrl(biz.territory.photo)} role="group" aria-label="Карта території. Натисніть місце, щоб побачити ціну">
    {[...list, ...hours].filter(({ u }) => u.map).map(({ u, r }) => <Pin key={u.id} at={u.map} icon={kindIcon(u.kind)} name={u.name} label={r ? r.free ? nb(money(r.total, cur)) : short(r) : nb(money(u.price, cur)) + '/год'} sel={sel === u.id} busy={r && !r.free} onClick={() => pick(u.id)} />)}
  </Territory>;
}
const Price = ({ r, n, cur }) => <div class="grow"><div class="su-t">{money(r.total, cur)}</div><div class="xs dim">{brief(r, n, cur)}{r.deposit > 0 && `. Застава ${nb(money(r.deposit, cur))} окремо`}</div></div>;
/** Картка місця. big: у нижній панелі карти, з ціною й кнопкою */
function Card({ u, r, n, cur, on, big, open, near }) {
  const what = <><Pic u={u} s={big ? 64 : 72} off={!r.free} /><span class="grow"><span class="t1" style="display:block;overflow-wrap:anywhere">{u.name}</span><span class="sm dim su-s">{[fits(u.guests), u.note].filter(Boolean).join('. ')}</span><Feats u={u} few={big ? 4 : 5} line={big} /></span></>;
  if (!r.free) return <article class={cx('su-k off', on && 'on', big && 'pk')} id={'u-' + u.id}><div class="su-h">{what}</div><p class="su-y"><Icon n="calendar" s={18} />{why(r, u)}</p><Near list={r.near} cur={cur} pick={x => near(u, x)} />{!r.near?.length && ['DATES_TAKEN', 'MIN_NIGHTS'].includes(r.why) && <p class="sm dim">Найближчим часом вільних дат немає</p>}</article>;
  if (big) return <article class="su-k pk"><div class="su-h">{what}</div><div class="su-b"><Price r={r} n={n} cur={cur} /><Btn style="padding:0 20px 0 26px" onClick={() => open(u)}>Обрати<Icon n="next" s={20} /></Btn></div></article>;
  return <button type="button" class={cx('su-k', on && 'on')} id={'u-' + u.id} onClick={() => open(u)}><span class="su-h">{what}</span><span class="su-b"><Price r={r} n={n} cur={cur} /><span class="su-go">Обрати<Icon n="next" s={20} /></span></span></button>;
}

/** s = відповідь stay_search. wide: карта стоїть збоку, тут лише список */
export function Places({ biz, s, nightsN, units, hours, g, wide, view, setView, sel, setSel, open, near, toHour }) {
  const cur = biz.currency, map = hasMap(biz, units), list = listOf(s, units, g);
  const free = list.filter(x => x.r.free), gap = x => Math.min(...(x.r.near || []).map(q => Math.abs(diffDays(s.d.from, q.from))), 999), order = [...free, ...list.filter(x => !x.r.free).sort((a, b) => gap(a) - gap(b))];
  const asMap = map && !wide && view !== 'list', off = order.filter(x => !x.u.map), wait = !s.d || s.busy;
  const first = useRef(null); useEffect(() => { if (wide && sel && first.current !== sel) document.getElementById('u-' + sel)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); first.current = sel; }, [sel]);
  if (s.e && !s.d) return <Fail e={s.e} retry={s.again} />;
  return <>{map && !wide && <div style="margin-bottom:12px"><Segmented label="Як показати місця" value={asMap ? 'map' : 'list'} options={[['map', 'Карта'], ['list', 'Список']]} onChange={setView} /></div>}
    {!s.d ? <Skeleton h={148} n={3} /> : <div style={{ opacity: wait ? .55 : 1, transition: 'opacity .2s' }} aria-busy={wait}>
      <p class="sr" role="status">{free.length ? `Вільних місць: ${free.length}` : 'На ці дати вільних місць немає'}</p>
      {!free.length && <p class="note warn" style="margin-bottom:12px"><Icon n="calendar" s={20} /><span>{list.some(x => x.r.near?.length) ? 'На ці дати все зайнято. Нижче найближчі вільні: натисніть, і дати зміняться.' : list.every(x => ['TOO_MANY_GUESTS', 'KIDS_NOT_ALLOWED'].includes(x.r.why)) ? 'Одного місця на таку компанію немає. Змініть кількість гостей або забронюйте кілька місць.' : 'На ці дати вільних місць немає. Спробуйте інші.'}</span></p>}
      {asMap ? <><div class="su-m"><MapView biz={biz} list={list} hours={hours.map(u => ({ u }))} sel={sel} pick={setSel} cur={cur} /></div>{off.length > 0 && <><h2 class="t1" style="margin:20px 4px 12px">Ще місця, яких немає на карті</h2><div class="su-ks">{off.map(x => <Card key={x.u.id} {...x} n={nightsN} cur={cur} open={open} near={near} />)}</div></>}</>
        : <div class="su-ks">{order.map(x => <Card key={x.u.id} {...x} n={nightsN} cur={cur} on={wide && sel === x.u.id} open={open} near={near} />)}</div>}
      {hours.length > 0 && (!asMap || wide) && <p class="sm dim" style="margin:16px 4px 0">{hours.map(u => u.name).join(', ')}: час можна додати на наступному кроці. <button type="button" class="lnk" onClick={() => toHour()}>Лише на годину, без проживання</button></p>}
    </div>}</>;
}
/** Нижня панель карти: обране місце */
export function Picked({ list, hours, sel, n, cur, open, near, toHour }) {
  const x = list.find(q => q.u.id === sel), h = hours.find(u => u.id === sel);
  if (x) return <Card key={sel} {...x} big n={n} cur={cur} open={open} near={near} />;
  if (h) return <article class="su-k pk" key={sel}><div class="su-h"><Pic u={h} s={64} /><span class="grow"><span class="t1" style="display:block">{h.name}</span><span class="sm dim su-s">{[fits(h.guests), h.note].filter(Boolean).join('. ')}</span><span class="t2">{money(h.price, cur)} за годину</span></span></div><p class="sm dim" style="margin:10px 0 12px">Оберіть місце для ночівлі, і час тут додасте на наступному кроці.</p><Btn kind="sec" class="m full" onClick={() => toHour(h)}>Забронювати без проживання</Btn></article>;
  return <p class="p dim" style="text-align:center;padding:14px 0">Натисніть місце на карті, щоб побачити подробиці</p>;
}
/** Дані для карти збоку (компʼютер) */
export const listOf = (s, units, g) => s.d ? s.d.units.map(r => ({ u: units.find(x => x.id === r.unit_id), r })).filter(x => x.u).map(x => ({ u: x.u, r: look(x.u, x.r, g) })) : [];
