// Картка житла відповідає на два запитання: що вже входить у ціну (зелене) і що можна додати за доплату. Усе платне одним списком з однакових плиток
import { useEffect, useState } from 'preact/hooks';
import { Icon, Round, cx } from '../../shared/ui.jsx'; import { dur as len, money } from '../../shared/dates.js'; import { FREE_QTY, pieces } from '../../shared/piece.js'; import { mealDays, mealOpen, portions } from '../../shared/meals.jsx'; import { fromPrice, nb, varies } from '../lib.js'; import { isOwn } from '../../shared/territory-groups.js';
import { AddSheet, goodIcon, goodPrice, mealBy, mealShort } from './add.jsx'; import { Chosen as Times, onlyDay, svcKey, weekText, whyOf } from './extras.jsx'; import { Amens, Pic, Thumb, amenIn, freeFor, inPrice, isDay, kindIcon, nameIn, rateIn, room } from './kit.jsx'; import { Btn } from '../../shared/ui.jsx';

/** Плитка: біла = можна додати, зелена = вже ваше. Дотик по всій плитці додає (act: що саме станеться); хрестик прибирає; qty: [скільки, встановити, найбільше] */
export function Pay({ u, icon, tone, name, price, unit, old, em, note, says, on, wait, lit, wide, off, act = 'Додати', tap, drop, qty, id, children }) {
  const [v, set, max] = qty || [], go = !off && (!on && !wait || !qty && tap) && tap;
  return <div class={cx('pt', on ? 'on' : wait && 'wait', wide && 'wide', off && 'off', lit && 'lit')} data-look={id}><div class="pt-r">
    <button type="button" class="pt-b" disabled={!go} aria-label={go ? `${name}: ${act}` : `${name}${on ? ': додано' : ''}`} onClick={() => go()}>{u?.photos?.length ? <Pic u={u} s={52} /> : <span class={cx('pt-i', tone)}><Icon n={icon} s={24} /></span>}
      <span class="grow"><b class="t2">{name}</b>{price && <span class="pt-p">{price}{unit && <small>{unit}</small>}{old && <s>{old}</s>}{em && <em>{em}</em>}</span>}{[note].flat().filter(Boolean).map(t => <span class="sm pt-n" key={t}>{t}</span>)}</span>{go && !on && !wait && <span class="pt-c"><Icon n="plus" s={22} /></span>}</button>
    {v > 0 && set ? <span class="pt-q"><Round icon="minus" s={18} label={`${name}: менше`} onClick={() => set(v - 1)} /><b aria-live="polite">{v}</b><Round icon="plus" s={18} label={`${name}: більше`} disabled={v >= max} onClick={() => set(v + 1)} /></span> : (on || wait) && drop && <Round icon="x" s={18} label={`Прибрати: ${name}`} onClick={drop} />}</div>
    {says && <p class="sm pt-s">{says}</p>}{children}</div>;
}
/** Погодинне з його часом. it: { h, times, sum, t, bad, b: [слово, дія], off, tied } */
const Hour = ({ it, u, biz, near, lit, no, lines, dropAt, packH }) => {
  const { h, times: l, sum } = it, cur = biz.currency, name = nameIn(h, u, biz.units), own = isOwn(h, u) || h.for_units?.includes(u.id), on = l.length > 0, wait = !on && !!it.off, inc = !on && packH?.[it.h.id], odd = l.some(x => no?.(x)), y0 = l.length === 1 && whyOf(l[0], lines, cur), y = !/^[\d,]+\s(год|хв)\s×\s[\d\s]+₴$/.test(y0 || '') && y0, many = l.length > 1 || odd, r = rateIn(h, u, cur), k = r.indexOf('₴') + 1, cut = k > 0;
  return <Pay {...{ u: h, name, wait, on }} id={near === h.id ? undefined : h.id} icon={kindIcon(h)} wide={own || many || wait && !!it.bad} lit={lit === h.id || near === h.id} off={!it.b && !on && !wait} act={it.b?.[0]} tap={it.b?.[1]} drop={it.off}
    price={on ? sum > 0 ? money(sum, cur) : 'Додано' : inc ? 'У пакеті' : cut ? r.slice(0, k) : r} unit={!on && !inc && cut && r.slice(k)} note={inc ? `${nb(len(inc))} уже входить, оберіть час` : on ? many ? null : it.t : [wait ? it.t : `${onlyDay(h) ? 'Оренда на всі дні' : isDay(h) ? 'Вхід на весь день' : h.shared ? 'Вхід на години' : 'Оренда на години'}, ${room(h).toLowerCase()}`]} says={!on && own && h.note}>
    {y && <p class="sm pt-s">{y}</p>}{it.bad && <p class="su-y" role="alert"><Icon n="clock" s={18} /><span>{it.bad}</span></p>}
    {many && <Times list={l} name={name} drop={dropAt(h)} bad={no} lines={lines} cur={cur} />}{(on || wait) && it.b && <button type="button" class="chip pt-m" aria-label={`${name}: ${it.b[0]}`} onClick={it.b[1]}><Icon n={wait ? 'clock' : 'plus'} s={18} />{it.b[0]}</button>}{on && it.tied}</Pay>;
};
const PER = (a, w, g) => a.times ?? ({ night: w.nights, guest: g, guest_night: g * w.nights }[a.per] || 1);
/** Усе, що можна додати за доплату: свій чан, сауна, пакети, дрова, їжа, масаж, тварина. hours: рядки погодинного; goods, svcs, pet приходять, щойно є дати */
export function Paid({ biz, u, w, title, sub, hours, near, lit, no, lines, dropAt, pk, goods = [], adds, set, svcs = [], time, pet, guests, from, to, inPack = [], who, busy, foot, pick, packH }) {
  const [open, setOpen] = useState(null), cur = biz.currency, M = x => nb(money(x, cur)), put = (a, v) => set({ ...adds, [a.id]: v || 0 }), own = x => isOwn(x.h, u) || x.h.for_units?.includes(u.id), P = { biz, u, near, lit, no, lines, dropAt, packH };
  useEffect(() => { if (lit) document.querySelector(`.pt[data-look="${lit}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [lit]);
  const deals = pk && <pk.Deals {...pk} />, lowOf = a => !inPack.includes(a.id) && mealShort(a, adds[a.id], guests), some = hours.length + goods.length + svcs.length > 0 || pet;
  if (!some && !who && !foot) return deals || null;
  return <>{deals}<section class="card pd" aria-label={title} aria-busy={busy}>{who}{some && <><h2 class="t1">{title}</h2>{sub && <p class="sm dim">{sub}</p>}<div class="pt-g">
    {[...hours.filter(own), ...hours.filter(x => !own(x))].map(it => <Hour key={it.h.id} it={it} {...P} />)}
    {goods.map(a => { const v = adds[a.id], x = lowOf(a), max = Math.min(a.max_qty || 1, FREE_QTY), n = a.meal ? v ? mealBy(mealDays(a, from, to, w).filter(y => mealOpen(a, y.d, w.now)), v, guests).reduce((s, y) => s + y.n, 0) : 0 : v || 0, p = goodPrice(a, cur), one = nb(money(a.price, cur));
      if (inPack.includes(a.id)) return <Pay key={a.id} icon={goodIcon(a)} name={a.name} note="Уже входить у пакет" off />;
      return <Pay key={a.id} icon={goodIcon(a)} name={a.name} on={!!v} price={v ? n ? money(a.price * n * (a.meal ? 1 : PER(a, w, guests)), cur) : 'Додано' : one} unit={!v && p.slice(one.length)} note={v ? a.meal ? n ? portions(n) : 'на всі дні' : `${a.piece ? pieces(n, a.piece) : `${n} шт.`} по ${one}` : a.note} act={a.meal && !v && !pick ? 'Обрати дні' : v ? 'Змінити' : 'Додати'}
        tap={pick ? () => pick('g', a.id) : a.meal ? () => setOpen(a) : v ? null : () => put(a, 1)} drop={() => put(a, 0)} qty={!a.meal && max > 1 ? [v || 0, q => put(a, q), max] : null}>
        {x && <div class="pt-w" role="status"><span class="grow sm">{`Вас тепер ${guests}, а порцій ${x.n}`}</span><Btn class="dark s" onClick={() => put(a, { ...v, by: x.by, g: guests })}>{`Зробити ${guests}`}</Btn><Round icon="x" s={18} label={`Лишити ${x.n}`} onClick={() => put(a, { ...v, g: guests })} /></div>}</Pay>; })}
    {svcs.map(s => { const k = svcKey(s), v = adds[k] || {}, t = s.stay_time ? v.t || [] : [], q = s.stay_time ? 0 : v.q || 0, p = fromPrice(biz, s), on = q > 0 || t.length > 0, odd = t.some(x => no?.(x)), drop = l => set({ ...adds, [k]: { t: t.filter(x => !l.includes(x)) } });
      return <Pay key={s.id} icon="sparkle" name={s.name} on={on} wide={t.length > 0} price={s.stay_free ? 'Безкоштовно' : (varies(biz, s) ? 'від ' : '') + money(p * Math.max(1, q, t.length), cur)} note={q > 0 ? `${q} × ${M(p)}, час узгодите на місці` : `${nb(len(s.duration_min))}${s.stay_time ? ', оберете час' : ', час узгодите на місці'}`} act={s.stay_time ? 'Обрати час' : 'Додати'} tap={pick ? () => pick('s', s.id) : s.stay_time ? () => time(s) : q ? null : () => set({ ...adds, [k]: { q: 1 } })} drop={() => drop(t)} qty={s.stay_time ? null : [q, x => set({ ...adds, [k]: { q: x } }), 20]}>
        {(t.length > 0 || odd) && <Times list={t} name={s.name} drop={drop} bad={no} lines={lines} cur={cur} />}</Pay>; })}
    {pet && <Pay icon="paw" name="Тварина з вами" on={pet.v > 0} price={pet.v ? money(pet.v * pet.sum, cur) : M(pet.sum)} unit={!pet.v && ' за тварину'} note={pet.v ? `${pet.v} × ${M(pet.sum)}` : pet.night ? 'За все проживання' : null} tap={pick ? () => pick('p') : pet.v ? null : () => pet.set(1)} qty={[pet.v, pet.set, 5]} />}
  </div></>}{foot}
    {open && <AddSheet key={open.id} a={open} v={adds[open.id]} ask={v => put(open, v && { ...v, g: guests })} close={() => setOpen(null)} {...{ cur, guests, from, to, w }} />}</section></>;
}

/** Зелене: усе, за що вже не треба платити. Свій чан стоїть першим, з фото; те, що безкоштовно, але на час, має кнопку */
export function Included({ biz, u, items, more, no, lines, dropAt }) {
  if (!items.length && !u.amenities.length && !more.length) return null;
  return <section class="inc" aria-label="Входить у ціну"><h3 class="t1"><span class="inc-t"><Icon n="check" s={16} w={2.6} /></span>Входить у ціну</h3>
    <Amens biz={biz} u={u} few={99} more={more} bare />
    {items.map(it => { const { h, times: l } = it, inc = inPrice(h, u), beds = inc && h.loungers > 0 && h.lounger_price > 0, name = nameIn(h, u, biz.units), can = (!inc || beds) && it.b; return <div class="inc-h" data-look={h.id} key={h.id}><div class="inc-r">{h.photos?.length > 0 ? <Thumb u={h} s={60} /> : <span class="pt-i"><Icon n={kindIcon(h)} s={26} /></span>}<span class="grow"><b class="t2">{name}</b><span class="inc-f">{inc || !freeFor(h, u) ? 'Безкоштовно' : 'Безкоштовно, лише оберіть час'}</span>
      {[beds ? `Лежаки: ${nb(money(h.lounger_price, biz.currency))} за кожен` : inc && h.loungers > 0 ? 'Лежаки безкоштовно' : '', inc && h.shared && weekText(h, biz), !h.shared && room(h)].filter(Boolean).map(t => <span class="sm" key={t}>{t}</span>)}</span>{it.off && !inc && <Round icon="x" s={18} label={`Прибрати: ${name}`} onClick={it.off} />}</div>
      {h.note && <p class="sm" translate="no">{h.note}</p>}{h.amenities?.length > 0 && <p class="sm dim">{h.amenities.map(a => amenIn(biz, a)).join(', ')}</p>}{it.bad && <p class="su-y" role="alert"><Icon n="clock" s={18} /><span>{it.bad}</span></p>}{it.t && !l.length && <p class="sm">{it.t}</p>}
      {l.length > 0 && <Times list={l} name={name} drop={dropAt(h)} bad={no} lines={lines} cur={biz.currency} />}{can && <button type="button" class="chip pt-m" aria-label={`${name}: ${it.b[0]}`} onClick={it.b[1]}><Icon n="plus" s={18} />{it.b[0]}</button>}{it.tied}</div>; })}</section>;
}
