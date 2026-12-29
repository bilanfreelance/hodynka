// «Погодинно»: пакети на години й додаткове (віник, дрова, кошик фруктів) до обраної сауни чи альтанки
import { useState } from 'preact/hooks';
import { Btn, Icon, cx } from '../../shared/ui.jsx'; import { dur as len, mins, money } from '../../shared/dates.js'; import { packIn, packMin, packPrice, packWorth } from '../../shared/pack.js';
import { kindIcon } from '../../shared/kinds.js'; import { cutText, mealOpen, portions } from '../../shared/meals.jsx'; import { doubled } from '../../shared/double.js'; import { nb } from '../lib.js'; import { hourAt, isDay } from './kit.jsx'; import { AddSheet, Tile, asks, goodIcon, goodNote, goodPrice } from './add.jsx';

/** Їжа на один день: лише кількість порцій, без вибору днів */
const asGood = a => ({ ...a, name: `${a.name}, о ${a.serve}`, meal: null, piece: 'порція', max_qty: 30 }), noteOf = (a, q) => a.meal ? `${portions(q)}, о ${a.serve}` : goodNote(a, q, 1);
/** Усе, що сторінка бронювання (Flow) має знати про додаткове й пакети. units: що беруть на години без проживання */
export function hourPlus(biz, units) {
  const of = s => units.find(u => u.service_id === s.id), goods = (biz.addons || []).filter(a => ['once', 'guest', 'meal'].includes(a.per)), fit = (a, u) => (!a.unit_ids.length || a.unit_ids.includes(u.id) || u.pair && a.unit_ids.includes(u.pair)) && !doubled(a, u);
  // Їжу пропонуємо, коли обрано час і її подають, поки гість тут, а кухня ще приймає замовлення
  let at = { day: null, l: [], now: '' }; const served = a => !a.meal || at.day && mealOpen(a, at.day, at.now) && at.l.some(x => { if (x.whole) return true; if (!x.start) return false; const s = mins(x.start.slice(11, 16)), m = mins(a.serve); return m >= s && m <= s + x.min; });
  const packs = (biz.packages || []).filter(k => k.kind === 'hour' && Object.keys(packMin(k)).every(id => units.some(u => u.id === id && !isDay(u))));
  const packOf = (st, list) => { const k = packs.find(x => x.id === st.pkg?.id), s = k && list.find(x => x.id === st.pkg.main); return s ? { k, s, u: of(s), min: { [of(s).id]: k.main_hours * 60, ...packMin(k) } } : null; };
  const inOf = (k, m) => packIn(k, { units, addons: biz.addons || [], n: 1, g: m || 1, rate: h => hourAt(h).lo });
  const ads = (st, list) => { const p = packOf(st, list); return goods.filter(a => st.adds[a.id] && served(a) && !(p && p.k.parts.addons.some(x => x.id === a.id))).flatMap(a => { const s = list.find(x => of(x) && fit(a, of(x))); return s ? [{ a, s, q: st.adds[a.id] }] : []; }); };
  const times = (a, m) => a.per === 'guest' ? Math.max(1, m || 1) : 1;
  return {
    /** Коли саме приходять: [{id, start, min, whole}] */
    when: (day, l, now) => { at = { day, l, now }; },
    /** Скільки хвилин цього обʼєкта вже оплачує пакет */
    cover: (st, list, s) => { const p = packOf(st, list); return p && of(s) && p.min[of(s).id] || 0; },
    wrap: (items, st, list) => { const p = packOf(st, list), l = ads(st, list); return items.map(x => { const e = l.filter(y => y.s.id === x.service_id).map(y => ({ id: y.a.id, qty: y.q })); return { ...x, ...(e.length && { extras: e }), ...(p && p.s.id === x.service_id && { package_id: p.k.id }) }; }); },
    /** Рядки підсумку: пакет, що в ньому, додаткове. price: число, null = входить */
    rows: (st, list, mob) => { const p = packOf(st, list), m = s => of(s)?.shared ? mob(s).p : 1, r = []; if (p) { const l = inOf(p.k, m(p.s)), w = p.k.main_hours * hourAt(p.u).lo * m(p.s) + packWorth(l); r.push({ icon: 'gift', name: p.k.name, price: packPrice(p.k, w), sub: `${p.u.name}, ${nb(len(p.k.main_hours * 60))}` }, ...l.map(x => ({ icon: x.h ? kindIcon(x.h) : goodIcon(x.a), name: x.name, sub: x.note, price: null }))); }
      return [...r, ...ads(st, list).map(({ a, s, q }) => ({ icon: goodIcon(a), name: a.name, sub: noteOf(a, q), price: a.price * q * times(a, m(s)) }))]; },
    View: p => <HourPlus {...p} {...{ biz, units, of, goods: goods.filter(served), fit, packs, packOf, inOf }} />
  };
}
function HourPlus({ biz, of, goods, fit, packs, packOf, inOf, units, list, st, set, pick, mob }) {
  const [open, setOpen] = useState(null), cur = biz.currency, us = list.map(of).filter(Boolean); if (!us.length) return null;
  const p = packOf(st, list), offers = us.flatMap((u, i) => packs.filter(k => !k.unit_ids.length || k.unit_ids.includes(u.id)).map(k => ({ k, u, s: list.filter(of)[i] }))).filter((x, i, l) => l.findIndex(y => y.k.id === x.k.id) === i && !isDay(x.u)), l = goods.filter(a => us.some(u => fit(a, u))), into = p ? p.k.parts.addons.map(x => x.id) : [];
  const put = (a, v) => set({ ...st, adds: { ...st.adds, [a.id]: v || 0 } });
  if (!offers.length && !l.length) return null;
  return <section class="hp" aria-label="Додайте до бронювання">
    {offers.length > 0 && <><h3 class="t1">Пакети</h3><div class="col g8" role="group" aria-label="Пакет">{offers.map(({ k, u, s }) => { const m = u.shared ? mob(s).p : 1, x = inOf(k, m), worth = k.main_hours * hourAt(u).lo * m + packWorth(x), price = packPrice(k, worth), on = p?.k.id === k.id;
      return <div key={k.id} class={cx('su-pk pk', on && 'on')}><button type="button" aria-pressed={on} onClick={() => { if (on) return set({ ...st, pkg: null }); set({ ...st, pkg: { id: k.id, main: s.id } }); pick({ [s.id]: k.main_hours * 60, ...Object.fromEntries(Object.entries(packMin(k)).map(([id, n]) => [units.find(y => y.id === id).service_id, n])) }); }}><span class="su-ci" style="background:var(--lem);color:var(--ti)"><Icon n="gift" s={20} /></span><span class="grow"><span class="t2" style="display:block">{k.name}</span>{k.text && <span class="sm dim" style="display:block" translate="no">{k.text}</span>}</span><span class="su-o"><Icon n="check" s={16} w={2.2} /></span>
        <ul class="pk-l"><li><Icon n={kindIcon(u)} s={18} /><span>{u.name}</span><small>{len(k.main_hours * 60)}</small></li>{x.map(y => <li key={y.id}><Icon n={y.h ? kindIcon(y.h) : goodIcon(y.a)} s={18} /><span>{y.name}</span>{y.note && <small>{y.note}</small>}</li>)}</ul>
        <span class="pk-p"><b class="t1">{k.percent != null && hourAt(u).lo < hourAt(u).hi && 'від '}{money(price, cur)}</b>{worth > price && <><s>{money(worth, cur)}</s><em>{`Економія ${nb(money(worth - price, cur))}`}</em></>}</span></button></div>; })}</div></>}
    {l.length > 0 && <><h3 class="t1">Можна додати за доплату</h3><div class="adt-g">{l.map(a => into.includes(a.id) ? <Tile key={a.id} icon={goodIcon(a)} name={a.name} off note="Уже входить у пакет" /> : <Tile key={a.id} icon={goodIcon(a)} name={a.name} price={goodPrice(a, cur)} on={!!st.adds[a.id]} note={st.adds[a.id] ? noteOf(a, st.adds[a.id]) : ''} onClick={() => asks(a) ? setOpen(a) : put(a, st.adds[a.id] ? 0 : 1)} />)}</div></>}
    {open && <AddSheet a={open.meal ? asGood(open) : open} info={open.meal && <p class="sm dim" style="margin-bottom:12px">{cutText(open)}.</p>} v={st.adds[open.id]} ask={v => put(open, v)} close={() => setOpen(null)} cur={cur} guests={1} w={{ nights: 1 }} />}</section>;
}
