// Поки дат немає: усе житло списком, у кожного найближчі вільні дати. Відкрили картку: ті самі дати стоять у ній
import { useState } from 'preact/hooks';
import { Icon } from '../../shared/ui.jsx'; import { diffDays, money } from '../../shared/dates.js'; import { nb, span } from '../lib.js'; import { Pic, fits } from './kit.jsx'; import { freeDates, useDays } from './calendar.jsx'; import { sheetOf } from './places.jsx';

/** Найближчі вільні дати кнопками. Кілька ids: коли вільне все разом. pick(a, b) */
export function FreeDates({ biz, ids, guests, today, last, pick, max = 3 }) {
  const { list, wait } = freeDates(useDays(biz, ids, guests, today), today, last), l = list.slice(0, max), name = ([a, b, t]) => a !== today || diffDays(a, b) > 1 ? span(a, b) : t;
  if (!l.length) return <p class="sm dim su-fd" aria-busy={wait}>{wait ? 'Шукаємо вільні дати…' : ids.length > 1 ? 'Найближчим часом спільних вільних дат немає' : 'Найближчим часом вільних дат немає'}</p>;
  return <div class="su-fd" role="group" aria-label="Найближчі вільні дати"><span class="sm">{ids.length > 1 ? 'Коли вільне все обране' : 'Найближчі вільні дати'}</span><div class="su-w2">{l.map(x => <button type="button" class="chip" key={x[0] + x[1]} onClick={() => pick(x[0], x[1])}>{name(x)}</button>)}</div></div>;
}
/** Список житла, поки дат немає. Дотик до рядка відкриває картку, дотик до дат одразу бере й дати */
export function AllHomes({ biz, homes, title, sub, open, pick, hov, also = [], ...p }) {
  const [all, more] = useState(false), cur = biz.currency, l = all || homes.length < 11 ? homes : homes.slice(0, 8);
  return <section class="card su-box st-s" aria-label={title}><h2 class="t1">{title}</h2>{sub && <p class="sm dim">{sub}</p>}
    <div class="col g8">{l.map(u => <div class="su-hf" key={u.id} onMouseEnter={() => hov(u.id)} onMouseLeave={() => hov(null)}><button type="button" class="su-nb" onClick={() => open(u.id)}><Pic u={u} s={56} /><span class="grow"><b class="t2">{u.name}</b><small class="sm dim">{`від ${nb(money(u.price, cur))} за ніч, ${fits(u.guests).toLowerCase()}`}</small>{sheetOf(biz, u) && <small class="sm at-sh"><Icon n="map" s={16} />{sheetOf(biz, u).name}</small>}</span><Icon n="next" s={20} /></button>
      <FreeDates {...{ biz, ...p }} ids={[...also, u.id]} max={2} pick={(a, b) => pick(u.id, a, b)} /></div>)}</div>
    {l.length < homes.length && <button type="button" class="quiet" onClick={() => more(true)}>{`Показати ще ${homes.length - l.length}`}</button>}</section>;
}
