// Календар проживання: заселення і виселення, зайняті ночі, ціна ночі. Рядок бази = ніч, що починається цього дня; виїхати можна й у зайнятий день
import { useEffect, useRef, useState } from 'preact/hooks';
import { Btn, Icon, Round, Sheet, buzz, cx, toast } from '../../shared/ui.jsx'; import { addDays, addMonths, dayNum, daysInMonth, diffDays, dm, full, money, monthTitle, wd, WD, WDF } from '../../shared/dates.js';
import { call, span } from '../lib.js'; import { useWide } from '../parts.jsx'; import { errStay, homesOf, nights } from './kit.jsx';

const box = new Map(), FRESH = 60000, month0 = d => d.slice(0, 8) + '01';
export const dropDays = () => box.clear();
/** Ночі по місяцях. ids = [] : календар усього закладу (вільне хоч щось, найнижча ціна). Кілька обʼєктів: вільно, лише коли вільні всі, ціна спільна. visit = {id, token}: свої ночі вільні */
export function useDays(biz, ids, guests, today, visit) {
  const [, tick] = useState(0), live = useRef(true), all = ids.length ? ids : [null], keyOf = id => [biz.id, id || guests, visit?.id].join('|') + '|';
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const load = (m, unit) => {
    const k = keyOf(unit) + m, old = box.get(k); if (old?.busy) return; box.set(k, { ...old, busy: true, e: null });
    call('stay_days', { p_business_id: biz.id, p_unit_id: unit, p_from: m < today ? today : m, p_to: addDays(m, daysInMonth(m) - 1), ...(unit ? {} : { p_guests: guests }), ...(visit ? { p_visit_id: visit.id, ...(visit.token ? { p_token: visit.token } : {}) } : {}) })
      .then(r => box.set(k, { by: Object.fromEntries(r.days.map(x => [x.d, x])), t: Date.now() }), e => box.set(k, { ...old, busy: false, e, t: Date.now() })).then(() => live.current && tick(x => x + 1));
  };
  const one = (m, id) => { const c = box.get(keyOf(id) + m); if (addMonths(m, 1) <= today) return { by: {} }; if (!c || !c.busy && !c.e && Date.now() - c.t >= FRESH) queueMicrotask(() => load(m, id)); return c || { busy: true }; };
  const day = d => { const l = all.map(id => box.get(keyOf(id) + month0(d))?.by?.[d]); if (l.length < 2) return l[0]; if (l.some(x => x?.free === false)) return { free: false, who: all.filter((_, i) => l[i]?.free === false).map(id => biz.units.find(u => u.id === id)?.name).filter(Boolean) }; return l.every(Boolean) ? { free: true, min: Math.max(...l.map(x => x.min || 1)), price: l.every(x => x.price > 0) ? l.reduce((a, x) => a + x.price, 0) : 0 } : undefined; };
  const month = m => { const l = all.map(id => one(m, id)); if (l.length < 2) return l[0]; const e = l.find(c => c.e && !c.by)?.e; return l.every(c => c.by) ? { by: Object.fromEntries(Object.keys(l[0].by).map(d => [d, day(d)])) } : e ? { e } : { busy: true }; };
  return { day, month, retry: () => { [...box].forEach(([k, c]) => { if (c.e) box.delete(k); }); tick(x => x + 1); } };
}
/** Чи всі ночі [a, b) вільні. Ще не завантажене не забороняємо: остаточно перевірить база */
export const clear = (days, a, b) => { for (let d = a; d < b; d = addDays(d, 1)) if (days.day(d)?.free === false) return false; return true; };
/** Менше ніж стільки ночей тут точно не можна */
const least = (days, a, b) => { let r = Infinity; for (let d = a; d < b; d = addDays(d, 1)) r = Math.min(r, days.day(d)?.min || 1); return r; };

/** Найближчий виселення не раніше d, коли ночей уже досить. null: далі зайнято */
const endFor = (days, a, d) => { let e = d; while (diffDays(a, e) < least(days, a, e)) { if (days.day(e)?.free === false) return null; e = addDays(e, 1); } return e; };

export function RangeCal({ days, from, to, set, today, last, cur, any, many, big, one, peek }) {
  const side = useWide(big ? '(min-width:900px)' : '(min-width:1240px)'), [m, setM] = useState(month0(from || today)), [at, setAt] = useState(null), [over, setOver] = useState(null), [note, setNote] = useState(''), el = useRef(), foc = useRef(false);
  const first = month0(today), end = month0(addDays(last, 31)), open = from && !to, shown = one || m >= end ? [m] : [m, addMonths(m, 1), ...(open && !side && from >= addDays(addMonths(m, 2), -10) ? [addMonths(m, 2)] : [])].filter(x => x <= end), two = shown.length > 1;
  // Дати змінили ззовні (підказка «найближчі вільні»): показуємо той місяць
  const was = useRef(from); if (from !== was.current) { was.current = from; if (from && !shown.includes(month0(from))) setM(month0(from)); }
  useEffect(() => { if (foc.current) { foc.current = false; el.current?.querySelector(`[data-d="${at}"]`)?.focus(); } }, [at, m]);
  const busyBy = d => { const l = days.day(d)?.who || []; return l.length ? `${dm(d)} зайнято: ${l.join(', ')}. Оберіть інші дні або приберіть це житло з вибору` : ''; }, hole = d => { let x = from; while (x < d && days.day(x)?.free !== false) x = addDays(x, 1); return busyBy(x); }, out = d => open && d > from && clear(days, from, d), past = d => d < today || d > last && !out(d), ok = d => !past(d) && days.day(d)?.free !== false;
  const pick = d => {
    setAt(d); setNote('');
    if (!open || d <= from || !out(d)) { if (!ok(d)) return !past(d) && (buzz('no'), setNote(open && d > from ? hole(d) || 'Між цими датами є зайнята ніч. Оберіть раніший день виселення' : busyBy(d) || 'Ця ніч уже зайнята. Оберіть інший день')); if (side && !(open && d === from) && two && m < addMonths(end, -1) && d >= addDays(addMonths(m, 2), -10)) setM(addMonths(m, 1)); return set(open && d === from ? null : d, null); }
    const e = endFor(days, from, d), need = least(days, from, d); if (!e) { buzz('no'); return setNote(`Тут бронюють щонайменше ${nights(need)}, а далі вже зайнято. Оберіть інший день заселення`); }
    // Ночей замало: одразу беремо найближчий можливий виселення і кажемо чому, а не лишаємо людину без виселення
    if (e !== d) toast(`У ці дні бронюють щонайменше ${nights(need)}, тому виселення ${dm(e)}`);
    set(from, e);
  };
  // Обрали день, а потім інший обʼєкт, де ця ніч зайнята: просимо день наново
  const lost = open && days.day(from)?.free === false; useEffect(() => { if (lost) { set(null, null); setNote(`${dm(from)} тут уже зайнято. Оберіть інший день`); } }, [lost]);
  // На низькому екрані підказка під календарем ховається за кнопкою внизу, тож підтягуємо її
  const say = useRef(); useEffect(() => { if (note) say.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [note]);
  const move = d => { const x = d < today ? today : d > addDays(last, 31) ? addDays(last, 31) : d; foc.current = true; if (!shown.includes(month0(x))) setM(month0(x)); setAt(x); if (x === at) { foc.current = false; } };
  const keys = (e, d) => { const f = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: 1 - wd(d), End: 7 - wd(d) }[e.key], pg = { PageUp: -1, PageDown: 1 }[e.key]; if (f == null && !pg) return; e.preventDefault(); if (pg) { const k = addMonths(d, pg); move(addDays(k, Math.min(dayNum(d), daysInMonth(k)) - 1)); } else move(addDays(d, f)); };
  const vis = d => d && shown.includes(month0(d)), tab = vis(at) && at >= today ? at : vis(from) ? from : m <= today ? today : m, tail = to || open && over > from && out(over) && endFor(days, from, over);
  useEffect(() => { peek?.(open && tail ? tail : null); }, [open && tail]);
  const cell = d => {
    const n = days.day(d), p = past(d), s = d === from, e = d === to, o = out(d), taken = !p && n?.free === false, mid = from && tail && d > from && d < tail;
    return <div role="gridcell" key={d} class={cx('sc', s && tail && 's', (e || !to && d === tail) && 'e', mid && 'm', open && d === tail && 'try')} aria-selected={s || e || !!mid}><button type="button" data-d={d} tabIndex={d === tab ? 0 : -1} aria-disabled={p || taken && !o || undefined}
      class={cx((s || e) && 'on', p && 'past', taken && (o ? 'out' : 'no'), !p && !taken && 'free', wd(d) > 5 && 'we', d === today && 'now')} aria-label={[full(d), s && 'заселення', e && 'виселення', p ? 'недоступно' : taken ? o ? 'можна виїхати' : 'зайнято' : n?.price > 0 && `${any ? 'від ' : ''}${money(n.price, cur)} за ніч`, !p && !taken && n?.min > 1 && 'від ' + (n.min + ' ночей')].filter(Boolean).join(', ')}
      onClick={() => pick(d)} onKeyDown={x => keys(x, d)} onMouseEnter={() => open && setOver(d)}><b>{dayNum(d)}</b><small>{e || open && d === tail ? 'виселення' : !p && !taken && n?.price > 0 ? n.price.toLocaleString('uk-UA') : ''}</small></button></div>;
  };
  const busy = shown.some(x => { const c = days.month(x); return !c.by && !c.e; }), bad = shown.map(x => days.month(x)).find(c => c.e && !c.by);
  const need = open && days.day(from)?.min, priced = shown.some(x => Object.values(days.month(x).by || {}).some(q => q.free && q.price > 0)), sign = money(0, cur).replace(/[\d\s]/g, ''), under = !priced ? '' : many ? `Під датою ціна за ніч за ${many} разом, ${sign}` : any ? `Під датою найнижча ціна за ніч, ${sign}` : `Під датою ціна за ніч, ${sign}`, title = x => `${monthTitle(x)} ${x.slice(0, 4)}`;
  return <div class={cx('scal', big && 'scb')} ref={el} onMouseLeave={() => setOver(null)}>
    {under && <p class="sc-u">{under}</p>}
    <div class="mhd"><Round icon="back" label="Попередній місяць" disabled={m <= first} onClick={() => setM(addMonths(m, -1))} />{(two && !side ? [m] : shown).map(x => <div class="t1 grow" key={x} aria-live="polite">{title(x)}</div>)}<Round icon="next" label="Наступний місяць" disabled={shown[shown.length - 1] >= end} onClick={() => setM(addMonths(m, 1))} /></div>
    <div class={cx(two && 'sc2', two && side && 'by')} aria-busy={busy} style={{ opacity: busy ? .55 : 1 }}>{shown.map((x, i) => { const lead = wd(x) - 1, n = daysInMonth(x); return <div role="grid" key={x} aria-label={title(x)}>{i > 0 && !side && <div class="t1 sc-t">{title(x)}</div>}<div role="row" class="scr">{WD.map((w, i) => <div role="columnheader" aria-label={WDF[i]} key={w} class="xs dim">{w}</div>)}</div>
      {Array.from({ length: Math.ceil((lead + n) / 7) }, (_, r) => addDays(x, r * 7 - lead + 6) >= today && <div role="row" class="scr" key={r}>{Array.from({ length: 7 }, (_, i) => { const k = r * 7 + i - lead; return k < 0 || k >= n ? <div role="gridcell" key={i} /> : cell(addDays(x, k)); })}</div>)}</div>; })}</div>
    {bad && <p class="err" role="alert" style="padding:8px 4px 0">{errStay(bad.e)}. <button type="button" class="lnk" onClick={days.retry}>Спробувати ще</button></p>}
    <p ref={say} class={cx('sm', note ? 'su-w' : 'dim')} role="status">{note || (open && tail ? `Виселення ${dm(tail)}, ${nights(diffDays(from, tail))}` : open ? `Тепер оберіть день виселення${need > 1 ? `. Тут від ${need} ночей` : ''}` : from ? 'Щоб змінити дати, натисніть новий день заселення' : 'Натисніть день заселення, а потім день виселення')}</p>
  </div>;
}
/** Вільні дати одним дотиком: сьогодні, найближчі вихідні, а коли вони зайняті, то найближчі вільні ночі. Не більше трьох, за порядком */
export const freeDates = (days, today, last) => {
  const l = [], fri = addDays(today, (5 - wd(today) + 7) % 7), free = d => days.day(d)?.free, busy = d => !days.day(d), add = (a, b, t) => l.some(x => x[0] === a && x[1] === b) || l.push([a, b, t]);
  if (free(today) && (days.day(today).min || 1) < 2) add(today, addDays(today, 1), 'Сьогодні на ніч');
  let wait = false, near = null; for (let d = today, k = 0; k < 120 && d <= last && !near; k++, d = addDays(d, 1)) { if (busy(d)) { days.month(month0(d)); wait = true; break; } const e = free(d) && endFor(days, d, addDays(d, 1)); if (e && clear(days, d, e)) near = [d, e]; }
  let n = 0; for (let i = 0, a = fri; i < 12 && n < 2 && a <= last; i++, a = addDays(a, 7)) { const b = addDays(a, 2); if (busy(a) || busy(addDays(a, 1))) { days.month(month0(a)); days.month(month0(addDays(a, 1))); wait = true; break; } if (free(a) && free(addDays(a, 1)) && least(days, a, b) <= 2) { add(a, b, `${!i && diffDays(today, a) < 7 ? 'Найближчі' : n || i === 1 ? 'Наступні' : 'Вільні'} вихідні, ${span(a, b)}`); n++; } }
  if (near && !l.some(x => x[0] <= near[1])) add(...near, `Найближчі вільні, ${span(...near)}`);
  return { list: l.sort((x, y) => x[0] < y[0] ? -1 : 1).slice(0, 3), wait };
};

/** Заселення, виселення і календар */
export function Dates({ biz, unit, units, guests, today, last, from, to, set, visit, big }) {
  const [see, peek] = useState(null), many = units?.length > 1, days = useDays(biz, many ? units.map(x => x.id) : unit ? [unit.id] : [], guests, today, visit), B = ({ t, d, on, h }) => <div class={cx('su-io', on && 'on')}><span class="xs dim">{t}</span><span class="t2">{d ? dm(d) : 'Оберіть'}</span><span class="xs dim">{d ? full(d).split(',')[0].toLowerCase() + (h ? ', ' + h : '') : h || '\u00a0'}</span></div>;
  return <div class="card su-box"><div class="su-q2"><B t="Заселення" d={from} on={!from} h={unit && 'з ' + unit.check_in} /><Icon n="next" s={20} /><B t="Виселення" d={to} on={from && !to} h={see && !to ? nights(diffDays(from, see)) : from && !to && days.day(from)?.min > 1 ? `від ${days.day(from).min} ночей` : unit && 'до ' + unit.check_out} /></div>
    <RangeCal {...{ days, from, to, set, today, last, big, peek }} cur={biz.currency} any={!unit && !many} many={many && homesOf(units, units.length)} />
    <p class="su-lg xs"><span><i class="f" />Вільно</span><span><i class="b" />Зайнято</span><span><i class="c" />Ваші дати</span><span><i class="t" />Сьогодні</span></p></div>;
}
export function DatesSheet({ onPick, onClose, from, to, ...p }) {
  const [d, set] = useState({ from, to }), n = d.from && d.to ? diffDays(d.from, d.to) : 0;
  return <Sheet title="Дати проживання" onClose={onClose} footer={<div class="row grow g12"><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1">{n ? span(d.from, d.to) : 'Оберіть дати'}</div><div class="sm dim">{n ? nights(n) : d.from ? 'лишився день виселення' : 'заселення і виселення'}</div></div>{d.from && <button type="button" class="quiet" onClick={() => onPick(null, null)}>Скинути</button>}<Btn disabled={!n} onClick={() => onPick(d.from, d.to)}>Готово</Btn></div>}><Dates {...p} big from={d.from} to={d.to} set={(a, b) => set({ from: a, to: b })} /></Sheet>;
}
