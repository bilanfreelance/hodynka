// Що є разом із житлом: свій чан, спільний басейн і послуги закладу. Входить у ціну = просто видно; платне додається тут же, на цій сторінці
import { useState } from 'preact/hooks';
import { Icon, Round, cx, toast } from '../../shared/ui.jsx'; import { daily, hourly, isOwn } from '../../shared/territory-groups.js'; import { cnt, dur as len, money } from '../../shared/dates.js';
import { AddSheet, Tile } from './add.jsx'; import { ICONS } from '../../shared/icons.js'; import { explain } from '../../shared/price.js'; import { fromPrice, nb, varies, weekRows } from '../lib.js'; import { at, crowdText, doubled, forStay, freeFor, orderText, inPrice, kindIcon, nameIn, rateIn, whose } from './kit.jsx';

/** Погодинне для цього житла: [своє поруч, спільне й безкоштовне, решта платного] */
export const split = (biz, u) => { const l = biz.units.filter(x => x.by === 'hour' && forStay(x, u)), own = l.filter(x => isOwn(x, u)), rest = l.filter(x => !own.includes(x)); return [own, rest.filter(x => inPrice(x, u)), rest.filter(x => !inPrice(x, u))]; };
/** Привʼязане до цього житла (чан, сауна, колись джакузі): видно в самій його картці, хоч би де воно стояло на карті */
export const bound = (h, u) => h.by === 'hour' && h.kind !== 'spot' && forStay(h, u) && (isOwn(h, u) || !!h.for_units?.includes(u.id));
/** Додаткове для цього житла: загальне, привʼязане до нього або до безкоштовного для нього (басейн). Привʼязане до платного чану стоїть у рядку чана */
export const gives = (h, u) => h.by === 'hour' && (h.access === 'free' && h.kind !== 'spot' && (!h.for_units?.length || h.for_units.includes(u.id)) || h.shared && forStay(h, u) && inPrice(h, u));
export const goodsOf = (biz, u) => (biz.addons || []).filter(a => (!a.unit_ids.length || a.unit_ids.includes(u.id) || biz.units.some(h => a.unit_ids.includes(h.id) && gives(h, u))) && !doubled(a, u));
/** Чи лишається додаткове в бронюванні: привʼязане до чана діє, поки є сам чан */
export const goodFit = (biz, a, u, hrs) => goodsOf(biz, u).some(x => x.id === a.id) || biz.units.some(h => a.unit_ids.includes(h.id) && (hrs.some(x => x.unit_id === h.id) || isOwn(h, u) && inPrice(h, u)));
/** Лише за добу: вікна з часом не треба, вистачить «Додати» */
export const onlyDay = h => daily(h) && !hourly(h);
export const weekText = (h, biz) => (weekRows(h.week || biz.hours) || []).map(r => `${r.d} ${r.t}`).join(', ');
/** Рядок підсумку про цей час: звідси сума й пояснення, чому вона більша */
const lineOf = (x, lines) => lines?.find(l => l.unit === x.unit_id && (x.later ? l.later : x.whole ? l.whole : !l.later && l.at?.slice(0, 16) === x.start)), whyOf = (l, cur) => { const e = l && !l.whole && explain({ ...l, x: 1, ats: [] }, cur); return e ? [...(e.fee > 0 ? [] : e.how), l.from_later && (l.sum > 0 ? 'Доплата: цього дня година дорожча' : 'З годин, які ви вже взяли')].filter(Boolean).join('. ') : ''; };
/** Той самий чан кілька вечорів поспіль: дати разом, час один раз */
const Times = ({ list, drop, name, bad, lines, cur }) => list.map(x => { const no = bad?.(x), l = lineOf(x, lines), y = !no && whyOf(l, cur); return <div class={cx('su-x', no && 'bad')} key={x.start || (x.later ? 'later' : 'all')}><Icon n={no ? 'bell' : x.later ? 'hourglass' : x.whole ? 'check' : 'clock'} s={18} /><span class="grow">{x.whole ? no ? 'На ці дати вже зайнято. Приберіть, будь ласка' : 'На всі дні проживання' : x.later ? `${nb(len(x.duration_min))}, час оберете пізніше` : `${at(x.start)}, ${nb(len(x.duration_min))}${x.people > 0 ? ', ' + crowdText(x.people, x.beds) : ''}`}{y && <small>{y}</small>}{no && !x.whole && <b>{no}</b>}</span>{l && !no && <span class="su-xs">{l.sum > 0 ? money(l.sum, cur) : l.from_later ? 'враховано' : 'у ціні'}</span>}<Round icon="x" s={18} label={`Прибрати: ${name}${x.start ? ', ' + at(x.start) : ''}`} onClick={() => drop([x])} /></div>; });
export function Chosen({ list, ...p }) {
  const [all, more] = useState(false); if (!list.length) return null; const l = all || list.length < 5 ? list : list.slice(0, 3);
  return <div class="ex-t"><Times list={l} {...p} />{l.length < list.length && <button type="button" class="lnk sm" onClick={() => more(true)}>{`Показати ще ${list.length - l.length}`}</button>}{list.length > 1 && <button type="button" class="lnk sm" onClick={() => p.drop(list)}>Прибрати всі</button>}</div>;
}
/** Додаткове, привʼязане до цього чана чи сауни (віник, рушники): пропонуємо поруч, щойно є час */
export const tiedTo = (biz, h) => (biz.addons || []).filter(a => a.unit_ids.includes(h.id));
export const Tied = ({ biz, h, adds, flip, l = tiedTo(biz, h) }) => l.length > 0 && <div class="ex-a" role="group" aria-label={`${h.name}: що ще додати`}>{l.map(a => <button type="button" class="chip" key={a.id} aria-pressed={!!adds[a.id]} onClick={() => flip(a)}><Icon n={adds[a.id] ? 'check' : ICONS[a.icon] ? a.icon : 'plus'} s={18} /><span>{a.name}</span><small>{adds[a.id] > 1 ? `${adds[a.id]} × ` : ''}{nb(money(a.price, biz.currency))}</small></button>)}</div>;
/** Один погодинний обʼєкт у картці житла: назва, ціна, одна кнопка й обраний час. bad(x): чому цей час не підходить; lines: рядки підсумку */
export function HourRow({ biz, h, u, mine, add, drop, bad, lines, adds, flip }) {
  const cur = biz.currency, inc = inPrice(h, u), name = nameIn(h, u, biz.units), day = onlyDay(h), wk = inc && h.shared && weekText(h, biz), beds = inc && h.loungers > 0 && h.lounger_price > 0, free = !inc && freeFor(h, u), wait = mine.some(x => x.later), done = day && mine.length > 0;
  return <div class={cx('ex-h', inc ? 'gift' : mine.length > 0 && 'got')}><div class="ex-r"><span class="su-ci"><Icon n={kindIcon(h)} s={20} /></span><span class="grow"><b class="t2">{name}</b><span class="sm dim">{inc ? h.shared ? 'Входить у проживання' : 'Входить у ціну' : free ? 'Для вас безкоштовно, лише оберіть час' : `За доплату, ${rateIn(h, u, cur)}`}</span>{!(inc && h.shared) && whose(h) && <span class="sm dim">{whose(h)}</span>}{wk && <span class="sm dim">{wk}</span>}{inc && h.loungers > 0 && <span class="sm dim">{h.lounger_price > 0 ? `Лежаки: ${nb(money(h.lounger_price, cur))} за кожен` : 'Лежаки безкоштовно'}</span>}</span>
    {beds ? <button type="button" class="chip" aria-label={`${name}: обрати лежаки`} onClick={() => add(h)}><Icon n="plus" s={18} />{mine.length ? 'Ще лежаки' : 'Взяти лежаки'}</button> : inc ? <Icon n="check" s={20} class="ex-ok" /> : <button type="button" class="chip" aria-label={`${name}: ${done ? 'замовлено, прибрати' : 'замовити'}`} aria-pressed={day ? done : undefined} onClick={() => add(h)}><Icon n={done ? 'check' : 'plus'} s={18} w={2} />{done ? 'Замовлено' : wait ? 'Обрати час' : orderText(h, mine.length > 0)}</button>}</div>
    <Chosen list={mine} name={name} drop={drop} bad={bad} lines={lines} cur={cur} />{flip && (inc && !h.shared || mine.some(x => !x.later)) && <Tied {...{ biz, h, adds, flip }} />}</div>;
}
/** Спільне й безкоштовне без лежаків за гроші: це просто слово в переліку зручностей, а не окремий рядок */
export const asWord = h => h.shared && !(h.loungers > 0 && h.lounger_price > 0);
/** Свій чан першим, далі спільне, що входить у проживання */
export const HourRows = ({ list, all, ...p }) => list.length > 0 && <div class="ex">{list.map(h => <HourRow key={h.id} h={h} mine={all.filter(x => x.unit_id === h.id)} {...p} />)}</div>;

/** Послуги (масаж, екскурсія): додаються до того самого проживання. adds['s:' + id] = {q: скільки} або {t: [час]} */
export const svcKey = s => 's:' + s.id;
export const svcAsk = (biz, adds, ok) => biz.services.flatMap(s => { const v = adds[svcKey(s)]; return !v || s.is_class ? [] : s.stay_time ? (v.t || []).filter(ok).map(x => ({ id: s.id, start: x.start })) : v.q > 0 && !s.stay_free ? [{ id: s.id, qty: v.q }] : []; });
export function SvcTiles({ biz, list, adds, set, time, bad }) {
  const [open, setOpen] = useState(null), cur = biz.currency; if (!list.length) return null;
  return <section class="adt-s" aria-label="Послуги"><h4 class="t2 adt-h">Послуги</h4><div class="adt-g">{list.map(s => { const v = adds[svcKey(s)] || {}, inc = s.stay_free && !s.stay_time, t = s.stay_time ? v.t || [] : [], q = s.stay_time ? 0 : v.q || 0;
    return <Tile key={s.id} icon="sparkle" name={s.name} price={[nb(len(s.duration_min)), s.stay_free ? 'безкоштовно' : (varies(biz, s) ? 'від ' : '') + nb(money(fromPrice(biz, s), cur))].join(', ')} off={inc} on={!inc && (q > 0 || t.length > 0)} more={t.length > 0} note={inc ? 'Входить у ціну' : t.length ? cnt(t.length, 'раз', 'рази', 'разів') : q > 1 ? `${q} шт.` : ''} onClick={() => s.stay_time ? time(s) : setOpen(s)} />; })}</div>
    {list.map(s => { const k = svcKey(s), t = s.stay_time && adds[k]?.t || []; return t.length > 0 && <div key={s.id}><b class="t2">{s.name}</b><Chosen list={t} name={s.name} drop={l => set({ ...adds, [k]: { t: t.filter(x => !l.includes(x)) } })} bad={bad} /></div>; })}
    {open && <AddSheet a={{ name: open.name, note: 'Час узгодите на місці.', price: fromPrice(biz, open), max_qty: 20, per: 'once' }} v={adds[svcKey(open)]?.q || 0} ask={v => set({ ...adds, [svcKey(open)]: { q: v || 0 } })} close={() => setOpen(null)} cur={cur} guests={1} w={{ nights: 1 }} />}</section>;
}
