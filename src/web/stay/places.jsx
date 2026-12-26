// Крок «Що вам підходить?»: карта території й список, ціна за весь час одразу
import { useEffect, useRef } from 'preact/hooks';
import { Territory, Pin, useSheets } from '../../shared/territory.jsx';
import { photoUrl } from '../../shared/photo.jsx'; import { Btn, Icon, Segmented, Skeleton, cx } from '../../shared/ui.jsx'; import { cnt, diffDays, dm, money } from '../../shared/dates.js';
import { nb } from '../lib.js'; import { Fail } from '../parts.jsx'; import { Feats, KINDS, rate, Near, Pic, brief, fits, kidsNo, kindIcon, samePets, why } from './kit.jsx';

/** Те саме, що відповіла база, плюс діти: пошук за датами про них не знає */
export const look = (u, r, g) => { const kid = kidsNo(u, g); return { ...r, free: r.free && !kid, why: kid ? 'KIDS_NOT_ALLOWED' : r.why, near: kid || g.a + g.k > u.guests ? [] : r.near }; };
const short = r => r.free ? '' : { DATES_TAKEN: 'Зайнято', MIN_NIGHTS: 'Від ' + r.min_nights + ' ночей', TOO_MANY_GUESTS: 'Мало місця', KIDS_NOT_ALLOWED: 'Без дітей' }[r.why] || 'Недоступно';

export const hasMap = (biz, list) => !!biz.territory && list.some(u => u.map);
/** «Вільний з 28 грудня» для тих, де зараз живуть; дат ще не обрано, тож сірим не робимо */
const later = (x, today, u) => x && (x.slice(0, 10) === today ? u.by === 'hour' && `вільно з ${x.slice(11, 16)}` : `вільно з ${dm(x)}`);
/** Чан, сауна чи баня, закріплені за цим будиночком: малий значок біля назви */
export const ownOf = (hours, u) => u.by === 'night' ? [...new Set(hours.filter(h => h.access !== 'free' && h.for_units?.includes(u.id)).map(h => kindIcon(h)))] : [];
export function MapView({ biz, list, hours, sel, pick, cur, hot, hov, soon, today, fit = () => true, fill, cart }) {
  const full = [...list, ...hours.filter(({ u }) => !list.some(x => x.u.id === u.pair))].filter(({ u }) => u.map), [T, m, tabs] = useSheets(biz.territory, full.map(x => x.u), sel), all = full.filter(({ u }) => (u.map.m || null) === m);
  const hs = hours.map(x => x.u), sub = ({ u, r }) => cart?.has(u.id) ? 'Обрано' : u.kind === 'spot' ? '' : r ? r.free ? nb(money(r.total, cur)) : short(r) : u.access === 'free' ? 'Безкоштовно' : later(soon?.[u.id], today, u) || nb(money(u.price, cur)) + (u.by === 'hour' ? u.ticket === 'day' && u.shared ? '/день' : '/год' : '');
  return <>{tabs}<Territory key={m} t={T} live fill={fill} many={all.length} pad={tabs ? 52 : 0} keep={all.map(({ u }) => [u.map.x, u.map.y])} pins={all.map(x => ({ id: x.u.id, x: x.u.map.x, y: x.u.map.y, text: x.u.name, sub: sub(x) }))} photo={T.photo && photoUrl(T.photo)} role="group" aria-label="Карта території. Натисніть обʼєкт, щоб обрати його">
    {at => all.map(x => { const { u, r } = x; return <Pin key={u.id} at={at(u)} icon={kindIcon(u)} name={u.name} label={u.name} class={fit(u) ? '' : 'dimmed'} sub={sub(x)} sel={typeof sel === 'function' ? sel(u) : sel === u.id} hot={hot === u.id} busy={r && !r.free} has={ownOf(hs, u)} done={cart?.has(u.id)} puff={!(r && !r.free) && { tub: 'steam', sauna: 'smoke' }[u.kind]} onMouseEnter={() => hov?.(u.id)} onMouseLeave={() => hov?.(null)} onClick={() => typeof sel === 'function' ? pick(u) : pick(sel === u.id ? null : u.id)} />; })}
  </Territory></>;
}
const Price = ({ r, n, cur }) => <span class="grow"><span class="su-t" style="display:block">{money(r.total, cur)}</span><span class="xs dim" style="display:block">{brief(r, n, cur)}{r.deposit > 0 && `. Застава ${nb(money(r.deposit, cur))} окремо`}</span></span>;
export const Tick = () => <span class="su-o" aria-hidden="true"><Icon n="check" s={18} w={2.2} /></span>;
/** Картка обʼєкта: натискаємо всю, обрана лілова з жовтою галочкою. hov(id|null): наведення підсвічує позначку на карті */
function Card({ u, r, n, cur, on, hot, pick, near, pets, hov, tell, own }) {
  const what = <><Pic u={u} s={64} off={!r.free} /><span class="grow"><span class="t1" style="display:block;overflow-wrap:anywhere">{u.name}</span><span class="sm dim su-s">{[fits(u.guests), u.note].filter(Boolean).join('. ')}</span>{own?.length > 0 && <span class="su-own">{own.map(h => <span key={h.id}><Icon n={kindIcon(h)} s={16} />{h.name}</span>)}</span>}</span></>, h = { onMouseEnter: () => hov?.(u.id), onMouseLeave: () => hov?.(null) };
  if (!r.free) return <article class={cx('su-k off', hot && 'hot')} id={'u-' + u.id} {...h}><div class="su-h">{what}</div><p class="su-y"><Icon n="calendar" s={18} />{why(r, u)}</p><Near list={r.near} cur={cur} pick={x => near(u, x)} />{!r.near?.length && ['DATES_TAKEN', 'MIN_NIGHTS'].includes(r.why) && <p class="sm dim">Найближчим часом вільних дат немає</p>}{r.why === 'DATES_TAKEN' && tell?.(u)}</article>;
  return <button type="button" class={cx('su-k', on && 'on', hot && 'hot')} id={'u-' + u.id} aria-pressed={on} onClick={() => pick(on ? null : u.id)} {...h}><span class="su-h">{what}<Tick /></span><span class="su-b"><Price r={r} n={n} cur={cur} /><Feats u={u} few={4} pets={pets} /></span></button>;
}
/** Обʼєкти за видами: «Будиночки», «Квартири». Один вид = без заголовка */
const Groups = ({ list, card }) => { const by = []; list.forEach(x => { const k = x.u.kind, g = by.find(q => q[0] === k); g ? g[1].push(x) : by.push([k, [x]]); }); return by.map(([k, l]) => <section key={k} class="su-gr">{by.length > 1 && <h2 class="t1">{KINDS[k]}</h2>}<div class="su-ks">{l.map(card)}</div></section>); };

/** s = відповідь stay_search. wide: карта стоїть збоку, тут лише список */
export function Places({ biz, s, nightsN, units, hours, g, wide, view, setView, sel, setSel, near, toHour, hov, hot, good = () => true, mapNode, tell, cart }) {
  const cur = biz.currency, map = hasMap(biz, [...units, ...hours]), list = listOf(s, units, g).filter(x => good(x.u));
  const free = list.filter(x => x.r.free), gap = x => Math.min(...(x.r.near || []).map(q => Math.abs(diffDays(s.d.from, q.from))), 999), busy = list.filter(x => !x.r.free).sort((a, b) => gap(a) - gap(b));
  const asMap = map && !wide && view !== 'list', off = list.filter(x => !x.u.map), wait = !s.d || s.busy, pets = samePets(units);
  const first = useRef(null); useEffect(() => { if (wide && sel && first.current !== sel) document.getElementById('u-' + sel)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); first.current = sel; }, [sel]);
  if (s.e && !s.d) return <Fail e={s.e} retry={s.again} />;
  const card = x => <Card key={x.u.id} {...x} n={nightsN} cur={cur} on={sel === x.u.id || cart?.has(x.u.id)} own={hours.filter(h => h.access !== 'free' && h.for_units?.includes(x.u.id))} hot={hot === x.u.id} pick={setSel} near={near} pets={pets == null} hov={hov} tell={tell} />;
  return <>{map && !wide && <div style="margin-bottom:12px"><Segmented label="Як показати" value={asMap ? 'map' : 'list'} options={[['map', 'Карта'], ['list', 'Список']]} onChange={setView} /></div>}
    {!s.d ? <Skeleton h={148} n={3} /> : <div style={{ opacity: wait ? .55 : 1, transition: 'opacity .2s' }} aria-busy={wait}>
      <p class="sr" role="status">{free.length ? `Вільно: ${free.length}` : 'На ці дати вільного немає'}</p>
      {!free.length && <p class="note warn" style="margin-bottom:12px"><Icon n="calendar" s={20} /><span>{list.some(x => x.r.near?.length) ? 'На ці дати все зайнято. Нижче найближчі вільні: натисніть, і дати зміняться.' : list.every(x => ['TOO_MANY_GUESTS', 'KIDS_NOT_ALLOWED'].includes(x.r.why)) ? 'Одного обʼєкта на таку компанію немає. Поставте менше гостей, оберіть один, а потім додайте ще: забронюєте разом.' : 'На ці дати вільного немає. Спробуйте інші.'}</span></p>}{!free.length && list.some(x => x.r.why === 'DATES_TAKEN') && tell?.(null)}
      {asMap ? <><div class="su-m">{mapNode}</div>{off.length > 0 && <div style="margin-top:20px"><h2 class="t1" style="margin:0 4px 12px">Ще є, але не на карті</h2><div class="su-ks">{off.map(card)}</div></div>}</>
        : <><Groups list={free} card={card} />{busy.length > 0 && <section class="su-gr">{free.length > 0 && <h2 class="t1">Зайняті на ці дати</h2>}<div class="su-ks">{busy.map(card)}</div></section>}</>}
      {pets != null && <p class="su-all-p"><Icon n="paw" s={20} />{pets ? 'Можна з тваринами в усіх обʼєктах' : 'З тваринами не приймають'}</p>}
      {hours.some(u => u.access !== 'free') && (!asMap || wide) && <p class="sm dim" style="margin:12px 4px 0">{hours.filter(u => u.access !== 'free').map(u => u.name).join(', ')}: час можна додати на наступному кроці. <button type="button" class="lnk" onClick={() => toHour()}>Лише на години, без ночівлі</button></p>}
    </div>}</>;
}
/** Нижня панель: що обрано й скільки це коштує */
export function Picked({ list, hours, sel, n, cur, next, near, toHour, map, tell, cart, add, drop, all }) {
  const x = list.find(q => q.u.id === sel), h = hours.find(u => u.id === sel);
  if (h && h.access !== 'free') return <article class="su-k pk" key={sel}><div class="su-h"><Pic u={h} s={56} /><span class="grow"><span class="t1 cut" style="display:block">{h.name}</span><span class="sm dim">{rate(h, cur)}</span></span>{h.access === 'all' && <Btn style="padding:0 20px 0 24px" onClick={() => toHour(h)}>Обрати час<Icon n="next" s={20} /></Btn>}</div></article>;
  if (x && !x.r.free) return <article class="su-k pk off" key={sel}><div class="su-h"><Pic u={x.u} s={56} off /><span class="grow"><span class="t1 cut" style="display:block">{x.u.name}</span><span class="sm dim">{why(x.r, x.u)}</span></span></div><Near list={x.r.near} cur={cur} pick={d => near(x.u, d)} />{x.r.why === 'DATES_TAKEN' && tell?.(x.u)}</article>;
  // Уже щось обрали: видно, скільки й на яку суму, а ще один будиночок додається одним натиском
  if (cart?.size && (!x || cart.has(x.u.id))) return <div class="line" aria-live="polite"><div class="grow" style="padding-left:4px"><div class="t1 cut">{all.total == null ? 'Рахуємо' : money(all.total, cur)}</div><div class="sm dim cut" style="margin-top:2px">{x ? `${x.u.name}: уже обрано` : `${cnt(cart.size, 'обʼєкт обрано', 'обʼєкти обрано', 'обʼєктів обрано')}. Можна ще`}</div></div>{x && <button type="button" class="quiet red" onClick={() => drop(x.u)}>Прибрати</button>}<Btn style="padding:0 20px 0 28px" onClick={() => next(x?.u)}>Далі<Icon n="next" s={20} /></Btn></div>;
  if (x && add) return <div class="pk2" aria-live="polite"><div class="line"><Pic u={x.u} s={48} /><div class="grow"><div class="t1 cut">{x.u.name}</div><div class="sm dim cut" style="margin-top:2px">{money(x.r.total, cur)}, {brief(x.r, n, cur)}</div></div></div><div class="two"><Btn kind="sec" class="m" onClick={() => add(x.u)}><Icon n="plus" s={18} />{cart?.size ? 'Додати' : 'Додати ще один'}</Btn><Btn class="m" onClick={() => next(x.u)}>Далі<Icon n="next" s={18} /></Btn></div></div>;
  return <div class="line" aria-live="polite">{x && <Pic u={x.u} s={56} />}<div class="grow" style={x ? null : 'padding-left:4px'}><div class="t1 cut">{x ? money(x.r.total, cur) : 'Нічого не обрано'}</div><div class="sm dim cut" style="margin-top:2px">{x ? `${x.u.name}, ${brief(x.r, n, cur)}` : map ? 'Натисніть на карті' : 'Натисніть картку, що сподобалася'}</div></div><Btn disabled={!x} style="padding:0 20px 0 28px" onClick={() => next(x.u)}>Далі<Icon n="next" s={20} /></Btn></div>;
}
/** Дані для карти збоку (компʼютер) */
export const listOf = (s, units, g) => s.d ? s.d.units.map(r => ({ u: units.find(x => x.id === r.unit_id), r })).filter(x => x.u).map(x => ({ u: x.u, r: look(x.u, x.r, g) })) : [];
