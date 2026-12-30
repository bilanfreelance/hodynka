// Поки дат немає: усе житло списком, у кожного найближчі вільні дати. Відкрили картку: ті самі дати стоять у ній
import { useState } from 'preact/hooks';
import { Icon } from '../../shared/ui.jsx'; import { diffDays, money } from '../../shared/dates.js'; import { nb, span } from '../lib.js'; import { Pic, fits } from './kit.jsx'; import { freeDates, useDays } from './calendar.jsx'; import { sheetOf } from './places.jsx';

/** Найближчі вільні дати кнопками. Кілька ids: коли вільне все разом. pick(a, b) */
export function FreeDates({ biz, ids, guests, today, last, pick, max = 3, row }) { // row: дати текстом, щоб рядок списку лишався низьким
  const { list, wait } = freeDates(useDays(biz, ids, guests, today), today, last), l = list.slice(0, max), name = ([a, b, t]) => a !== today || diffDays(a, b) > 1 ? span(a, b) : t;
  if (!l.length) return <p class="sm dim su-fd" aria-busy={wait}>{wait ? 'Шукаємо вільні дати…' : ids.length > 1 ? 'Найближчим часом спільних вільних дат немає' : 'Найближчим часом вільних дат немає'}</p>;
  if (!row) return <div class="su-fc" role="group" aria-label="Найближчі вільні дати"><span class="sm">{ids.length > 1 ? 'Коли вільне все обране' : 'Найближчі вільні дати'}</span><div class="su-w2">{l.map(x => <button type="button" class="chip" key={x[0] + x[1]} onClick={() => pick(x[0], x[1])}>{name(x)}</button>)}</div></div>;
  return <div class="su-fd" role="group" aria-label="Найближчі вільні дати"><span class="sm dim">{ids.length > 1 ? 'Разом вільно' : 'Вільно'}</span>{l.map(x => <button type="button" key={x[0] + x[1]} onClick={() => pick(x[0], x[1])}>{name(x)}</button>)}</div>;
}
/** Довгий список: спершу 5, решта за кнопкою. row(x) малює рядок */
export function Few({ l, row, g = 'g8', max = 5 }) {
  const [all, more] = useState(false), s = all ? l : l.slice(0, max);
  return <><div class={'col ' + g}>{s.map(row)}</div>{s.length < l.length && <button type="button" class="quiet su-more" onClick={() => more(true)}>{`Показати ще ${l.length - s.length}`}<Icon n="down" s={18} /></button>}</>;
}
/** Хто вміщує гостей і звільниться раніше, той вище; решта порядку, як у власника. soon: відповідь stay_now, де {id: коли вільно} */
const early = (homes, guests, soon) => [...homes].sort((a, b) => (a.guests < guests) - (b.guests < guests) || (soon?.[a.id] || '').localeCompare(soon?.[b.id] || ''));
/** Список житла, поки дат немає. Дотик до рядка відкриває картку, дотик до дат одразу бере й дати */
export function AllHomes({ biz, homes, title, open, pick, hov, also = [], soon, ...p }) {
  const cur = biz.currency;
  return <section class="card su-box st-s" aria-label={title}><h2 class="t1">{title}</h2>
    <Few g="g6" l={early(homes, p.guests, soon)} row={u => <div class="su-hf" key={u.id} onMouseEnter={() => hov(u.id)} onMouseLeave={() => hov(null)}><Pic u={u} s={56} /><div class="grow"><button type="button" class="su-ho" onClick={() => open(u.id)}><span class="cut"><b class="t2">{u.name}</b>{sheetOf(biz, u) && <small class="sm dim">{sheetOf(biz, u).name}</small>}</span><small class="sm dim cut">{`від ${nb(money(u.price, cur))} за ніч, ${fits(u.guests).toLowerCase()}`}</small></button>
      <FreeDates row {...{ biz, ...p }} ids={[...also, u.id]} max={2} pick={(a, b) => pick(u.id, a, b)} /></div><Icon n="next" s={20} /></div>} /></section>;
}
