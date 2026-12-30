// Календар на один день: години оренди, запис до майстра. Вигляд той самий, що й у дат проживання
import { useRef, useState } from 'preact/hooks'; import './daycal.css';
import { Round, buzz, cx, toast } from '../shared/ui.jsx'; import { addDays, addMonths, dayNum, daysInMonth, full, money, monthTitle, wd, WD, WDF } from '../shared/dates.js'; import { useWide } from './parts.jsx';

const month0 = d => d.slice(0, 8) + '01';
/** Один день на два місяці (one: на один, коли поруч стоять години). at(d) → 'free' | 'full' | 'wait'; price(d): найнижча ціна години */
export function DayCal({ today, last, day, at, price, set, cur, one }) {
  const side = useWide('(min-width:1240px)'), first = month0(today), end = month0(last), [m, setM] = useState(month0(day || today)), shown = one || m >= end ? [m] : [m, addMonths(m, 1)], two = shown.length > 1, was = useRef(day), title = x => `${monthTitle(x)} ${x.slice(0, 4)}`, busy = shown.some(x => at(x < today ? today : x) === 'wait');
  // День обрали деінде («найближчий вільний»): показуємо його місяць
  if (day && day !== was.current) { was.current = day; if (!shown.includes(month0(day))) setM(month0(day)); }
  const cell = d => { const no = d < today || d > last, k = no ? 'past' : at(d), p = k === 'free' && price?.(d); return <div role="gridcell" class={cx('sc', d === day && 's e')} key={d} aria-selected={d === day}><button type="button" data-d={d} aria-disabled={k !== 'free' || undefined} class={cx(d === day && 'on', (k === 'past' || k === 'off') && 'past', k === 'full' && 'no', k === 'free' && 'free', wd(d) > 5 && 'we', d === today && 'now')} aria-label={`${full(d)}, ${k === 'free' ? p ? `вільно, від ${money(p, cur)} за годину` : 'вільно' : k === 'full' ? 'немає вільного часу' : k === 'wait' ? 'завантажуємо' : 'недоступно'}`} onClick={() => k === 'free' ? set(d) : k === 'full' && (buzz('no'), toast('Цього дня вільного часу немає'))}><b>{dayNum(d)}</b><small>{p ? p.toLocaleString('uk-UA') : ''}</small></button></div>; };
  return <div class="scal">{price && <p class="sc-u">{`Під датою найнижча ціна за годину, ${money(0, cur).replace(/[\d\s]/g, '')}`}</p>}
    <div class="mhd"><Round icon="back" label="Попередній місяць" disabled={m <= first} onClick={() => setM(addMonths(m, -1))} />{(two && !side ? [m] : shown).map(x => <div class="t1 grow" key={x} aria-live="polite">{title(x)}</div>)}<Round icon="next" label="Наступний місяць" disabled={shown[shown.length - 1] >= end} onClick={() => setM(addMonths(m, 1))} /></div>
    <div class={cx(two && 'sc2', two && side && 'by')} aria-busy={busy} style={{ opacity: busy ? .55 : 1 }}>{shown.map((x, i) => { const lead = wd(x) - 1, n = daysInMonth(x); return <div role="grid" key={x} aria-label={title(x)}>{i > 0 && !side && <div class="t1 sc-t">{title(x)}</div>}<div role="row" class="scr">{WD.map((w, j) => <div role="columnheader" aria-label={WDF[j]} key={w} class="xs dim">{w}</div>)}</div>
      {Array.from({ length: Math.ceil((lead + n) / 7) }, (_, r) => addDays(x, r * 7 - lead + 6) >= today && <div role="row" class="scr" key={r}>{Array.from({ length: 7 }, (_, j) => { const k = r * 7 + j - lead; return k < 0 || k >= n ? <div role="gridcell" key={j} /> : cell(addDays(x, k)); })}</div>)}</div>; })}</div>
    <p class="su-lg xs"><span><i class="f" />Вільно</span><span><i class="b" />Зайнято</span><span><i class="t" />Сьогодні</span></p></div>;
}
