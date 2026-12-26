// Крок «Ваше проживання»: про місце, пакети, додаткові послуги, сауна чи чан на годину. Ціну щоразу рахує база
import { useMemo, useState } from 'preact/hooks';
import { ICONS } from '../../shared/icons.js'; import { Btn, Icon, Round, Segmented, Sheet, Skeleton, cx } from '../../shared/ui.jsx'; import { addDays, cnt, diffDays, dayNum, dur as len, full, money, wd, WD } from '../../shared/dates.js';
import { errVy, nb, range, useSlots } from '../lib.js'; import { Count, AMEN, Crowd, freeFor, isDay, nameIn, rateIn, room, Fields, Near, Photos, Pic, arriveText, at, cancelText, fits, plus, rulesOf, why } from './kit.jsx'; import { HourRows, Services, split } from './extras.jsx';

import { HowLong } from '../parts.jsx'; import { daily, dayPrice, hourPrice, hourly } from '../../shared/territory-groups.js'; import { perPiece, pieces } from '../../shared/piece.js'; import { MEALS, MealDays, chosen, mealDays, portions } from '../../shared/meals.jsx';
const PER = { once: '', night: ' за добу', guest: ' з гостя', guest_night: ' з гостя за добу' };
export const packFits = (k, u, n) => (!k.unit_ids.length || k.unit_ids.includes(u.id)) && n >= k.min_nights;
/** Чи час у межах проживання */
export const inside = (h, w) => h.whole || h.start >= `${w.from}T${w.ci}` && plus(h.start, h.duration_min) <= `${w.to}T${w.co}`;
const ico = n => ICONS[n] ? n : 'sparkle';

export const Rules = ({ u }) => <ul class="su-r">{rulesOf(u).map(([i, t, ok]) => <li key={i} class={ok ? '' : 'no'}><Icon n={i} s={20} />{t}</li>)}</ul>;
/** Умови одним списком: у картці місця й у шторці «правила проживання» */
export const Terms = ({ u, q, now, cur }) => <dl class="su-d"><div><Icon n="key" /><dt>Заїзд</dt><dd>{q?.from === now.slice(0, 10) ? arriveText(now.slice(0, 10), q.check_in, now, q.ready).replace('Заїзд с', 'С') : <>з {q?.check_in || u.check_in}</>}</dd></div><div><Icon n="door" /><dt>Виїзд</dt><dd>до {q?.check_out || u.check_out}</dd></div>
  <div><Icon n="repeat" /><dt>Змінити чи скасувати</dt><dd>{q ? cancelText(q.cancel_until, now) : 'за правилами закладу'}</dd></div>{(q?.deposit ?? u.deposit) > 0 && <div><Icon n="lock" /><dt>Застава</dt><dd>{money(q?.deposit ?? u.deposit, cur)}<small>Не входить у суму. Повертають після виїзду, якщо все ціле</small></dd></div>}</dl>;
/** all: [{u, q}], у кожного будиночка свої правила */
export const RulesSheet = ({ all, now, cur, biz, onClose }) => <Sheet title="Правила проживання" sub={all.length === 1 ? all[0].u.name : null} onClose={onClose}>{all.map(({ u, q }) => <section key={u.id} style={all.length > 1 ? 'margin-bottom:20px' : null}>{all.length > 1 && <h3 class="t1" style="margin:0 4px 8px">{u.name}</h3>}<Terms u={u} q={q} now={now} cur={cur} /><Rules u={u} /></section>)}{all.some(x => x.q?.prepay) && <p class="p dim" style="margin-top:16px">Щоб підтвердити бронювання, треба сплатити {money(all.reduce((s, x) => s + (x.q?.prepay?.amount || 0), 0), cur)} онлайн.</p>}{biz.phone && <p class="p dim" style="margin-top:12px">Маєте питання? Зателефонуйте в заклад: <a class="lnk" href={'tel:' + biz.phone}>{nb(biz.phone)}</a></p>}</Sheet>;

function Packs({ list, addons, u, n, cur, value, set, units, left, hoursOf }) {
  return <section aria-label="Пакети"><h3 class="t1 su-e">Пакети</h3><div class="col g8" role="group" aria-label="Пакет">{list.map(k => {
    const ok = n >= k.min_nights, on = value === k.id, h = k.hour_unit_id && units.find(x => x.id === k.hour_unit_id);
    return <div key={k.id} class={cx('su-pk', on && 'on', !ok && 'off')}><button type="button" aria-pressed={on} disabled={!ok} onClick={() => set(on ? null : k.id)}><span class="su-ci" style="background:var(--lem);color:var(--ti)"><Icon n="gift" s={20} /></span><span class="grow"><span class="t2" style="display:block">{k.name}</span>{k.text && <span class="sm dim" style="display:block" translate="no">{k.text}</span>}<span class="sm dim" style="display:block">{'Входить: ' + [...addons.filter(a => k.addon_ids.includes(a.id)).map(a => a.name), h && `${h.name} ${nb(len(k.hours * 60))}`].filter(Boolean).join(', ')}</span><span class="t2" style="display:block;margin-top:4px">+{money(k.price, cur)}{!ok && <span class="sm dim">, від {k.min_nights} ночей</span>}</span></span><span class="su-o"><Icon n="check" s={16} w={2.2} /></span></button>
      {on && h && left > 0 && <div class="su-pl"><p class="sm">{h.name}, {nb(len(left))} з пакета: час ще не обрано.</p><Btn class="dark s" onClick={() => hoursOf(h)}>Обрати час</Btn></div>}</div>;
  })}</div></section>;
}
function Adds({ list, cur, adds, set, inPack }) {
  return <section aria-label="Додатково"><h3 class="t1 su-e">Додаткові послуги</h3><div class="su-as">{list.map(a => {
    const v = adds[a.id] || 0, free = inPack.includes(a.id), txt = <span class="grow"><span class="t2" style="display:block">{a.name}</span><span class="sm dim">{free ? 'Уже входить у пакет' : money(a.price, cur) + (a.piece ? ' ' + perPiece(a.piece) : PER[a.per])}</span>{a.piece && v > 0 && !free && <span class="sm su-n">{`${pieces(v, a.piece)}, ${money(a.price * v, cur)}`}</span>}</span>, i = <span class="su-ci"><Icon n={ico(a.icon)} s={20} /></span>;
    if (free) return <div class="su-c" key={a.id}>{i}{txt}<Icon n="check" /></div>;
    return a.max_qty > 1 || a.piece ? <div class="su-c" key={a.id}>{i}{txt}<Round icon="minus" label={a.name + ': менше'} disabled={!v} onClick={() => set({ ...adds, [a.id]: v - 1 })} /><span class="t1" aria-live="polite">{v}</span><Round icon="plus" label={a.name + ': більше'} disabled={v >= a.max_qty} onClick={() => set({ ...adds, [a.id]: v + 1 })} /></div>
      : <button type="button" class={cx('su-c', v && 'on')} key={a.id} aria-pressed={!!v} onClick={() => set({ ...adds, [a.id]: v ? 0 : 1 })}>{i}{txt}<span class="su-o"><Icon n="check" s={16} w={2.2} /></span></button>;
  })}</div></section>;
}
/** Їжа: дотик додає на всіх і на всі дні, далі можна зменшити людей чи зняти день. adds[id] = {n, on}: порожнє = усі */
function Meals({ list, cur, adds, set, inPack, guests, from, to }) {
  return <section aria-label="Харчування"><h3 class="t1 su-e">Харчування</h3><div class="su-as">{list.map(a => {
    const free = inPack.includes(a.id), v = !free && adds[a.id], days = mealDays(a.meal, from, to), n = Math.min(v?.n ?? guests, guests), k = n * chosen(days, v?.on).length, put = x => set({ ...adds, [a.id]: x && { ...v, ...x } });
    return <div key={a.id}><button type="button" class={cx('su-c', v && 'on')} aria-pressed={!!v} disabled={free} onClick={() => put(v ? 0 : {})}><span class="su-ci"><Icon n={ico(a.icon || MEALS[a.meal][1])} s={20} /></span><span class="grow"><span class="t2" style="display:block">{a.name}</span><span class="sm dim">{free ? 'Уже входить у пакет' : `${money(a.price, cur)} за порцію, о ${a.serve}`}</span></span>{free ? <Icon n="check" /> : <span class="su-o"><Icon n="check" s={16} w={2.2} /></span>}</button>
      {v && <div class="ml-b"><Count label="На скількох" value={n} min={1} max={guests} set={x => put({ n: x === guests ? null : x })} /><MealDays name={a.name} days={days} on={v.on} set={on => put({ on })} /><p class="sm su-n ml-s">{`${portions(k)}, ${money(a.price * k, cur)}`}</p></div>}</div>;
  })}</div></section>;
}
/** Час сауни, чана чи послуги в межах проживання. svc: послуга замість обʼєкта. Живуть довше: той самий час можна одразу взяти й в інші дні */
export function HourSheet({ biz, h: unit, svc, w, picks, taken = [], left = 0, add, onClose, guests = 1, stay }) {
  const h = svc ? { id: svc.id, service_id: svc.id, gap_min: 0, cleaning: 0 } : unit, both = !svc && hourly(h) && daily(h), [way, setWay] = useState('hour'), cur = biz.currency, today = w.today, nightsN = diffDays(w.from, w.to), name = svc ? svc.name : nameIn(h, stay, biz.units);
  const whole = !svc && isDay(h), free = svc ? svc.stay_free : stay && freeFor(h, stay), [mob, setMob] = useState({ p: Math.min(guests, h.crowd || guests), b: free && h.loungers > 0 && h.lounger_price > 0 ? 1 : 0 }), crowd = h.shared ? { people: mob.p, beds: mob.b } : {};
  const s = !svc && biz.services.find(x => x.id === h.service_id), r = svc ? { min: svc.duration_min, max: svc.duration_min, step: 60 } : s && range(s) || { min: h.min_hours * 60, max: h.max_hours * 60, step: 60 };
  const [m, setM] = useState(Math.min(r.max, Math.max(r.min, left || r.min))), ds = useMemo(() => Array.from({ length: Math.min(60, nightsN + 1) }, (_, i) => addDays(w.from, i)), [w.from, w.to]);
  const [day, setDay] = useState(null), [slot, setSlot] = useState(null), [more, setMore] = useState([]), sl = useSlots({ p_business_id: biz.id, p_items: [{ service_id: h.service_id, in_stay: true, ...(whole || svc ? {} : { duration_min: m }), ...crowd }] }, today, w.to);
  const lenOf = t => whole || svc ? (Date.parse(t.end) - Date.parse(t.at)) / 60000 : m, mine = [...picks, ...(h.shared ? [] : taken)].filter(p => p.unit_id === h.id && !p.whole), of = d => { const x = sl.day(d); return { ...x, list: x.list.filter(t => inside({ start: t.local, duration_min: lenOf(t) }, w) && !mine.some(p => p.start < plus(t.local, lenOf(t) + h.gap_min) && plus(p.start, p.duration_min + h.gap_min) > t.local)) }; };
  const auto = day || ds.find(d => of(d).list.length) || ds[0], x = of(auto), wait = !day && ds.some(d => of(d).busy) && !x.list.length, on = slot && x.list.find(t => t.at === slot.at), paid = Math.max(0, m - left), cost = t => free ? mob.b * (h.lounger_price || 0) : t.total;
  // Ціна кожної тривалості: з вільного часу цього дня (там уже вихідні й сезон), а поки його немає, зі звичайної ціни
  const fix = (h.cleaning || 0) + mob.b * (h.lounger_price || 0), t0 = x.list[0], rate = t0 && !svc ? (t0.total - fix) / m : hourPrice(h) * (h.shared ? mob.p : 1) / 60, priceOf = z => Math.round(rate * z) + fix, till = t => plus(t.local, lenOf(t)).slice(11, 16), spanOf = t => `${t.local.slice(11, 16)}–${till(t)}`;
  // Той самий час в інші дні проживання
  const same = d => on && of(d).list.find(t => t.local.slice(11) === on.local.slice(11)), others = on && !left ? ds.filter(d => d !== auto && same(d)) : [], room_ = 40 - picks.length, got = on ? [on, ...others.filter(d => more.includes(d)).map(same)].slice(0, room_).sort((a, b) => a.local < b.local ? -1 : 1) : [], sum = got.reduce((a, t) => a + cost(t), 0), pick = t => { setSlot(t); };
  const day1 = both && way === 'day', price = dayPrice(h) * nightsN, was = both && picks.some(p => p.unit_id === h.id && p.whole);
  return <Sheet title={name} sub={svc ? [nb(len(svc.duration_min)), free ? 'входить у ціну' : null].filter(Boolean).join(', ') : [room(h), rateIn(h, stay, cur), h.cleaning > 0 && 'прибирання ' + nb(money(h.cleaning, cur))].filter(Boolean).join(', ')} onClose={onClose} footer={day1 ? <><div class="grow" style="padding-left:4px"><div class="t1">{was ? 'Уже додано' : '+' + money(price, cur)}</div><div class="sm dim">{cnt(nightsN, 'доба', 'доби', 'діб')}</div></div><Btn disabled={was} onClick={() => { add([{ unit_id: h.id, whole: true }]); onClose(); }}>Додати</Btn></>
    : <><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1">{(p => !on ? 'Оберіть час' : got.length > 1 ? p : `${spanOf(on)}, ${p[0] === '+' ? p.slice(1) : p.toLowerCase()}`)(!on ? '' : left >= m ? 'У пакеті' : !sum ? free ? 'Без доплати' : 'Безкоштовно' : '+' + (left > 0 ? nb(money(Math.round(sum * paid / m), cur)) : money(sum, cur)))}</div><div class="sm dim">{on ? got.length > 1 ? `${cnt(got.length, 'день', 'дні', 'днів')}, ${spanOf(on)}` : full(on.local) : whole ? 'На весь день' : nb(len(m))}</div></div><Btn disabled={!on || room_ < 1} onClick={() => { add(got.map(t => ({ unit_id: h.id, start: t.local, duration_min: lenOf(t), ...crowd }))); onClose(); }}>Додати</Btn></>}>
    {both && <div style="margin-bottom:14px"><Segmented label="Як берете" value={way} options={[['hour', 'На години'], ['day', 'На всі дні']]} onChange={setWay} /></div>}
    {day1 ? <p class="p" style="padding:4px 4px 12px">{`Лише ваш на весь час проживання: ${cnt(nightsN, 'доба', 'доби', 'діб')} по ${nb(money(dayPrice(h), cur))}. Час обирати не треба.`}</p> : <>
    {left > 0 && <p class="note warn" style="margin-bottom:12px"><Icon n="gift" s={20} /><span>У ваш пакет уже входить {nb(len(left))}. Довше можна з доплатою.</span></p>}
    {h.shared && <Crowd u={h} v={mob} set={x => { setMob(x); setSlot(null); }} cur={cur} max={guests} />}
    {!whole && r.max > r.min && <HowLong r={r} value={m} set={x => { setM(x); setSlot(null); }} price={x => left > 0 ? null : free ? nb(money(mob.b * (h?.lounger_price || 0), cur)) : nb(money(priceOf(x), cur))} />}
    <div class="su-days" role="group" aria-label="День">{ds.map(d => { const q = of(d); return <button type="button" key={d} class={cx(!q.busy && !q.e && !q.list.length && 'none')} aria-label={full(d)} aria-pressed={d === auto} onClick={() => { setDay(d); setSlot(null); setMore([]); }}><small>{WD[wd(d) - 1]}</small><b>{dayNum(d)}</b></button>; })}</div>
    <h3 class="t2" style="margin:16px 4px 10px">{full(auto)}</h3>
    {x.e ? <p class="err" role="alert">{errVy(x.e)}. <button type="button" class="lnk" onClick={sl.retry}>Спробувати ще</button></p> : x.busy || wait ? <Skeleton h={48} n={2} /> : x.list.length ? <div class={cx('times', whole && 'whole')}>{x.list.map(t => <button type="button" key={t.at} aria-pressed={slot?.at === t.at} onClick={() => pick(t)}>{whole ? `${t.local.slice(11, 16)} – ${plus(t.local, lenOf(t)).slice(11, 16)}` : t.local.slice(11, 16)}</button>)}</div>
      : <p class="p dim" style="padding:4px 4px 12px">{auto === w.from ? `Цього дня після заїзду о ${w.ci} вільного часу немає. Оберіть інший день.` : auto === w.to ? `Цього дня до виїзду о ${w.co} вільного часу немає. Оберіть інший день.` : 'Цього дня вільного часу немає. Оберіть інший.'}</p>}
    {others.length > 0 && <section class="su-rep" aria-label="Інші дні"><div class="row g8"><h3 class="t2 grow">{`Ще й в інші дні о ${on.local.slice(11, 16)}?`}</h3><button type="button" class="chip" aria-pressed={others.every(d => more.includes(d))} onClick={() => setMore(others.every(d => more.includes(d)) ? [] : others)}>Усі дні</button></div><div class="su-days">{ds.filter(d => d !== auto).map(d => <button type="button" key={d} disabled={!same(d)} class={cx(!same(d) && 'none')} aria-label={full(d)} aria-pressed={more.includes(d) && !!same(d)} onClick={() => setMore(l => l.includes(d) ? l.filter(y => y !== d) : [...l, d])}><small>{WD[wd(d) - 1]}</small><b>{dayNum(d)}</b></button>)}</div></section>}</>}
  </Sheet>;
}

export function Place({ biz, u, st, q, now, note, fields, near, set, setPets, openHour, openSvc, svc, all, tell, tabs, more }) {
  const cur = biz.currency, r = q.d, n = diffDays(st.from, st.to), packs = (biz.packages || []).filter(k => !k.unit_ids.length || k.unit_ids.includes(u.id)), goods = (biz.addons || []).filter(a => !a.unit_ids.length || a.unit_ids.includes(u.id)), adds = goods.filter(a => !a.meal), meals = goods.filter(a => a.meal && mealDays(a.meal, st.from, st.to).length).sort((a, b) => a.serve < b.serve ? -1 : 1), [own, inc, hours] = split(biz, u), rows = { biz, u, all: st.hrs, add: openHour, drop: l => set({ hrs: st.all.filter(y => !l.includes(y)) }) }, open = biz.units.filter(x => x.access === 'free' && x.kind !== 'spot');
  const pack = st.pack, bad = r?.why === 'SLOT_TAKEN' || r?.why === 'OUTSIDE_HOURS', left = r?.package_min_left || 0, no = x => bad && (x.whole ? r.hint?.slice(0, 10) === st.from : r.hint?.slice(0, 16) === x.start) && why(r);
  return <>{tabs}{note && <p class="note warn" role="alert" style="margin-bottom:12px"><Icon n="bell" s={20} /><span>{note}</span></p>}
    <div class="su-top"><Pic u={u} s={88} off={r && !r.ok && r.why === 'DATES_TAKEN'} /><div class="grow"><p class="t2">{fits(u.guests)}</p>{u.note && <p class="p dim" style="margin-top:2px;overflow-wrap:anywhere" translate="no">{u.note}</p>}</div></div>
    <Photos u={u} />
    <Fields {...fields} />
    {u.rules?.pets && <div class="card su-box su-pet"><Count icon="paw" label="Їдете з твариною?" sub={u.pet_fee > 0 ? `${money(u.pet_fee, cur)} за тварину${u.pet_per === 'night' ? ' за ніч' : ''}` : 'Без доплати'} value={st.pets} max={5} set={setPets} /></div>}
    {q.e && !r && <p class="note warn" role="alert"><Icon n="wifi" s={20} /><span>{errVy(q.e)}. <button type="button" class="lnk" onClick={q.again}>Спробувати ще</button></span></p>}
    {r?.why && !bad && <div class="su-bad" role="alert"><p class="t2">{why(r, u)}</p><Near list={r.near} cur={cur} pick={near} />{!r.near?.length && r.why === 'DATES_TAKEN' && <p class="sm">Найближчим часом вільних дат немає</p>}{r.why === 'DATES_TAKEN' && tell?.(u)}{all && <Btn kind="sec" class="s" style="margin-top:10px" onClick={all}>Подивитися інші варіанти</Btn>}</div>}
    {own.length + inc.length > 0 && <div style="margin-top:12px"><HourRows list={[...own, ...inc]} {...rows} bad={no} /></div>}
    {st.lost > 0 && <p class="sm dim" style="margin:8px 4px 0">{cnt(st.lost, 'обраний час не потрапляє', 'обрані години не потрапляють', 'обраних годин не потрапляють')} в нові дати, тому в суму не входить.</p>}
    {(packs.length > 0 || goods.length > 0 || hours.length > 0) && <div class="su-ex"><div class="sech"><h2 class="h2">{tabs ? `Що додати до «${u.name}»?` : 'Що додати?'}</h2></div><p class="sm dim" style="margin:-6px 4px 0">Необовʼязково, можна пропустити.</p>
    {packs.length > 0 && <Packs list={packs} addons={biz.addons || []} u={u} n={n} cur={cur} value={pack?.id} set={x => set({ pkg: x })} units={biz.units} left={left} hoursOf={openHour} />}
    {hours.length > 0 && <section aria-label="На території"><h3 class="t1 su-e">На території</h3><HourRows list={hours} {...rows} bad={no} /></section>}
    {meals.length > 0 && <Meals list={meals} cur={cur} adds={st.adds} set={x => set({ adds: x })} inPack={pack?.addon_ids || []} guests={st.guests} from={st.from} to={st.to} />}
    {adds.length > 0 && <Adds list={adds} cur={cur} adds={st.adds} set={x => set({ adds: x })} inPack={pack?.addon_ids || []} />}
    </div>}
    {svc?.length > 0 && <Services biz={biz} list={svc} adds={st.adds} set={x => set({ adds: x })} time={openSvc} bad={no} />}
    {more}
    <section aria-label="Умови" class="card su-box"><Terms u={u} q={r} now={now} cur={cur} /></section>
    {u.amenities.length > 0 && <section aria-label="Зручності"><div class="sech"><h2 class="h2">Зручності</h2></div><ul class="su-r">{u.amenities.map(a => <li key={a}><Icon n={a} s={20} />{AMEN[a] || a}</li>)}</ul></section>}
    <section aria-label="Правила"><div class="sech"><h2 class="h2">Правила</h2></div><Rules u={u} /></section>
    {open.length > 0 && <section aria-label="Для всіх гостей"><div class="sech"><h2 class="h2">Для всіх гостей</h2></div><div class="su-as">{open.map(h => <div class="su-c" key={h.id}><Pic u={h} s={44} /><span class="grow"><span class="t2" style="display:block">{h.name}</span><span class="sm dim">Безкоштовно, без запису</span></span></div>)}</div></section>}
  </>;
}
