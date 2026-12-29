// Що є разом із житлом: свій чан, спільний басейн і послуги закладу. Входить у ціну = просто видно; платне додається тут же, на цій сторінці
import { useState } from 'preact/hooks';
import { Icon, Round, cx, toast } from '../../shared/ui.jsx'; import { daily, hourly, isOwn } from '../../shared/territory-groups.js'; import { dur as len, money } from '../../shared/dates.js';
import { ICONS } from '../../shared/icons.js'; import { explain } from '../../shared/price.js'; import { fromPrice, nb, varies, weekRows } from '../lib.js'; import { at, crowdText, doubled, forStay, freeFor, orderText, inPrice, kindIcon, nameIn, rateIn, cleanText, whose } from './kit.jsx';

/** Погодинне для цього житла: [своє поруч, спільне й безкоштовне, решта платного] */
export const split = (biz, u) => { const l = biz.units.filter(x => x.by === 'hour' && forStay(x, u)), own = l.filter(x => isOwn(x, u)), rest = l.filter(x => !own.includes(x)); return [own, rest.filter(x => inPrice(x, u)), rest.filter(x => !inPrice(x, u))]; };
/** Додаткове для цього житла: загальне, привʼязане до нього або до безкоштовного для нього (басейн). Привʼязане до платного чану стоїть у рядку чана */
export const gives = (h, u) => h.by === 'hour' && (h.access === 'free' && h.kind !== 'spot' && (!h.for_units?.length || h.for_units.includes(u.id)) || h.shared && forStay(h, u) && inPrice(h, u));
export const goodsOf = (biz, u) => (biz.addons || []).filter(a => (!a.unit_ids.length || a.unit_ids.includes(u.id) || biz.units.some(h => a.unit_ids.includes(h.id) && gives(h, u))) && !doubled(a, u));
/** Чи лишається додаткове в бронюванні: привʼязане до чана діє, поки є сам чан */
export const goodFit = (biz, a, u, hrs) => goodsOf(biz, u).some(x => x.id === a.id) || biz.units.some(h => a.unit_ids.includes(h.id) && (hrs.some(x => x.unit_id === h.id) || isOwn(h, u) && inPrice(h, u)));
/** Лише за добу: вікна з часом не треба, вистачить «Додати» */
export const onlyDay = h => daily(h) && !hourly(h);
export const weekText = (h, biz) => (weekRows(h.week || biz.hours) || []).map(r => `${r.d} ${r.t}`).join(', ');
/** Рядок підсумку про цей час: звідси сума й пояснення, чому вона більша */
const lineOf = (x, lines) => lines?.find(l => l.unit === x.unit_id && (x.later ? l.later : x.whole ? l.whole : !l.later && l.at?.slice(0, 16) === x.start)), whyOf = (l, cur) => { const e = l && !l.whole && explain({ ...l, x: 1, ats: [] }, cur); return e ? [...e.how, e.fee > 0 && `Прибирання ${nb(money(e.fee, cur))}`, l.from_later && (l.sum > 0 ? 'Доплата: цього дня година дорожча' : 'З годин, які ви вже взяли')].filter(Boolean).join('. ') : ''; };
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
  return <div class={cx('ex-h', inc ? 'gift' : mine.length > 0 && 'got')}><div class="ex-r"><span class="su-ci"><Icon n={kindIcon(h)} s={20} /></span><span class="grow"><b class="t2">{name}</b><span class="sm dim">{inc ? h.shared ? 'Входить у проживання' : 'Входить у ціну' : free ? 'Для вас безкоштовно, лише оберіть час' : `За доплату, ${[rateIn(h, u, cur), cleanText(h, cur)].filter(Boolean).join(', ')}`}</span>{!(inc && h.shared) && whose(h, u) && <span class="sm dim">{whose(h, u)}</span>}{wk && <span class="sm dim">{wk}</span>}{inc && h.loungers > 0 && <span class="sm dim">{h.lounger_price > 0 ? `Лежаки: ${nb(money(h.lounger_price, cur))} за кожен` : 'Лежаки безкоштовно'}</span>}</span>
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
export function Services({ biz, list, classes, go, adds, set, time, bad }) {
  const [all, more] = useState(false), cur = biz.currency; if (!list.length && !classes) return null; const shown = all || list.length < 7 ? list : list.slice(0, 5), alone = go && list.some(s => s.stay_alone);
  return <section aria-label="Послуги"><div class="sech"><h2 class="h2">{list.length ? 'Послуги' : 'Групові заняття'}</h2></div>{list.length > 0 && <div class="ex sv">{shown.map(s => {
    const k = svcKey(s), v = adds[k] || {}, q = v.q || 0, t = s.stay_time ? v.t || [] : [], inc = s.stay_free && !s.stay_time, put = x => set({ ...adds, [k]: x });
    return <div key={s.id} class={cx('ex-h', inc && 'gift', (q > 0 && !inc && !s.stay_time || t.length > 0) && 'on')}><div class="ex-r"><span class="grow"><b class="t2">{s.name}</b><span class="sm dim">{[nb(len(s.duration_min)), s.stay_free ? 'входить у ціну' : (varies(biz, s) ? 'від ' : '') + nb(money(fromPrice(biz, s), cur))].join(', ')}</span><span class="sm dim">{s.stay_time ? 'Час обираєте ви' : 'Час узгодите на місці'}</span></span>
      {inc ? <Icon n="check" s={20} class="ex-ok" /> : s.stay_time ? <button type="button" class="chip" aria-label={`${s.name}: обрати час`} onClick={() => time(s)}><Icon n="plus" s={18} />{t.length ? 'Замовити ще' : 'Обрати час'}</button>
        : q ? <span class="row g8"><Round icon="minus" label={s.name + ': менше'} onClick={() => put({ q: q - 1 })} /><span class="t1" aria-live="polite">{q}</span><Round icon="plus" label={s.name + ': більше'} disabled={q >= 20} onClick={() => put({ q: q + 1 })} /></span>
          : <button type="button" class="chip" aria-label={`${s.name}: додати`} onClick={() => { put({ q: 1 }); toast('Додано до проживання'); }}><Icon n="plus" s={18} />Додати</button>}</div>
      <Chosen list={t} name={s.name} drop={l => put({ t: t.filter(x => !l.includes(x)) })} bad={bad} /></div>; })}
    {shown.length < list.length && <button type="button" class="lnk ex-m" onClick={() => more(true)}>{`Усі послуги: ${list.length}`}</button>}</div>}
    {alone && <p class="sm dim" style="margin:10px 4px 0">Не плануєте ночувати? <button type="button" class="lnk" onClick={() => go('svc')}>Записатися лише на послугу</button></p>}
    {classes && go && <div class="sv-l" style="margin-top:8px"><button type="button" onClick={() => go('cls')}><Icon n="users" s={22} /><span class="grow"><b class="t2">Групові заняття</b><small class="sm dim clamp2">{classes}</small></span><Icon n="next" s={18} /></button></div>}</section>;
}
