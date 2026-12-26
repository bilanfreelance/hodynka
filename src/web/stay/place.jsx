// Крок «Ваше проживання»: про місце, пакети, додаткові послуги, сауна чи чан на годину. Ціну щоразу рахує база
import { useMemo, useState } from 'preact/hooks';
import { ICONS } from '../../shared/icons.js'; import { Btn, Icon, Round, Sheet, Skeleton, cx } from '../../shared/ui.jsx'; import { addDays, cnt, diffDays, dayNum, dur as len, full, money, wd, WD } from '../../shared/dates.js';
import { errVy, nb, range, useSlots } from '../lib.js'; import { Count, AMEN, Crowd, crowdText, forStay, freeFor, isDay, rate, room, Fields, Near, Photos, Pic, at, kindIcon, cancelText, fits, plus, rulesOf, why } from './kit.jsx';

import { isSole, isWhole } from '../../shared/territory-groups.js'; import { perPiece, pieces } from '../../shared/piece.js'; import { MEALS, MealDays, chosen, mealDays, portions } from '../../shared/meals.jsx';
const PER = { once: '', night: ' за добу', guest: ' з гостя', guest_night: ' з гостя за добу' };
export const packFits = (k, u, n) => (!k.unit_ids.length || k.unit_ids.includes(u.id)) && n >= k.min_nights;
/** Чи час у межах проживання */
export const inside = (h, w) => h.whole || h.start >= `${w.from}T${w.ci}` && plus(h.start, h.duration_min) <= `${w.to}T${w.co}`;
const ico = n => ICONS[n] ? n : 'sparkle';

export const Rules = ({ u }) => <ul class="su-r">{rulesOf(u).map(([i, t, ok]) => <li key={i} class={ok ? '' : 'no'}><Icon n={i} s={20} />{t}</li>)}</ul>;
/** Умови одним списком: у картці місця й у шторці «правила проживання» */
export const Terms = ({ u, q, now, cur }) => <dl class="su-d"><div><Icon n="key" /><dt>Заїзд</dt><dd>з {q?.check_in || u.check_in}</dd></div><div><Icon n="door" /><dt>Виїзд</dt><dd>до {q?.check_out || u.check_out}</dd></div>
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
/** Година сауни чи чана в межах проживання */
export function HourSheet({ biz, h, w, picks, taken = [], left, add, onClose, guests = 1, stay }) {
  const whole = isDay(h), free = stay && freeFor(h, stay), [mob, setMob] = useState({ p: Math.min(guests, h.crowd || guests), b: 0 }), crowd = h.shared ? { people: mob.p, beds: mob.b } : {};
  const s = biz.services.find(x => x.id === h.service_id), r = s && range(s) || { min: h.min_hours * 60, max: h.max_hours * 60, step: 60 }, cur = biz.currency, today = w.today;
  const [m, setM] = useState(Math.min(r.max, Math.max(r.min, left || r.min))), ds = useMemo(() => Array.from({ length: Math.min(60, diffDays(w.from, w.to) + 1) }, (_, i) => addDays(w.from, i)), [w.from, w.to]);
  const [day, setDay] = useState(null), [slot, setSlot] = useState(null), sl = useSlots({ p_business_id: biz.id, p_items: [{ service_id: h.service_id, in_stay: true, ...(whole ? {} : { duration_min: m }), ...crowd }] }, today, w.to);
  const lenOf = t => whole ? (Date.parse(t.end) - Date.parse(t.at)) / 60000 : m, mine = [...picks, ...(h.shared ? [] : taken)].filter(p => p.unit_id === h.id), of = d => { const x = sl.day(d); return { ...x, list: x.list.filter(t => inside({ start: t.local, duration_min: lenOf(t) }, w) && !mine.some(p => p.start < plus(t.local, lenOf(t) + h.gap_min) && plus(p.start, p.duration_min + h.gap_min) > t.local)) }; };
  const auto = day || ds.find(d => of(d).list.length) || ds[0], x = of(auto), wait = !day && ds.some(d => of(d).busy) && !x.list.length, on = slot && x.list.find(t => t.at === slot.at), paid = Math.max(0, m - left), sum = on && (free ? mob.b * h.lounger_price : on.total);
  return <Sheet title={h.name} sub={[room(h), free ? 'для вас безкоштовно' : rate(h, cur), h.cleaning > 0 && 'прибирання ' + nb(money(h.cleaning, cur))].filter(Boolean).join(', ')} onClose={onClose} footer={<><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1">{on ? left >= m ? 'У пакеті' : !sum ? 'Безкоштовно' : '+' + (left > 0 ? nb(money(Math.round(sum * paid / m), cur)) : money(sum, cur)) : 'Оберіть час'}</div><div class="sm dim">{on ? whole ? full(on.local) : at(on.local) : whole ? 'На весь день' : len(m)}</div></div><Btn disabled={!on} onClick={() => { add({ unit_id: h.id, start: on.local, duration_min: lenOf(on), ...crowd }); onClose(); }}>Додати</Btn></>}>
    {left > 0 && <p class="note warn" style="margin-bottom:12px"><Icon n="gift" s={20} /><span>У ваш пакет уже входить {nb(len(left))}. Довше можна з доплатою.</span></p>}
    {h.shared && <Crowd u={h} v={mob} set={x => { setMob(x); setSlot(null); }} cur={cur} max={guests} />}
    {!whole && r.max > r.min && <div class="su-c"><span class="grow t2">Скільки часу</span><Round icon="minus" label="Менше часу" disabled={m <= r.min} onClick={() => { setM(m - r.step); setSlot(null); }} style="background:var(--mut)" /><span class="t2" aria-live="polite" style="min-width:52px;text-align:center">{len(m)}</span><Round icon="plus" label="Більше часу" disabled={m + r.step > r.max} onClick={() => { setM(m + r.step); setSlot(null); }} style="background:var(--mut)" /></div>}
    <div class="su-days" role="group" aria-label="День">{ds.map(d => { const q = of(d); return <button type="button" key={d} class={cx(!q.busy && !q.e && !q.list.length && 'none')} aria-label={full(d)} aria-pressed={d === auto} onClick={() => { setDay(d); setSlot(null); }}><small>{WD[wd(d) - 1]}</small><b>{dayNum(d)}</b></button>; })}</div>
    <h3 class="t2" style="margin:16px 4px 10px">{full(auto)}</h3>
    {x.e ? <p class="err" role="alert">{errVy(x.e)}. <button type="button" class="lnk" onClick={sl.retry}>Спробувати ще</button></p> : x.busy || wait ? <Skeleton h={48} n={2} /> : x.list.length ? <div class={cx('times', whole && 'whole')}>{x.list.map(t => <button type="button" key={t.at} aria-pressed={slot?.at === t.at} onClick={() => setSlot(t)}>{whole ? `${t.local.slice(11, 16)} – ${plus(t.local, lenOf(t)).slice(11, 16)}` : t.local.slice(11, 16)}</button>)}</div>
      : <p class="p dim" style="padding:4px 4px 12px">{auto === w.from ? `Цього дня після заїзду о ${w.ci} вільного часу немає. Оберіть інший день.` : auto === w.to ? `Цього дня до виїзду о ${w.co} вільного часу немає. Оберіть інший день.` : 'Цього дня вільного часу немає. Оберіть інший.'}</p>}
  </Sheet>;
}

export function Place({ biz, u, st, q, now, note, fields, near, set, setPets, openHour, all, tell, tabs, more }) {
  const cur = biz.currency, r = q.d, n = diffDays(st.from, st.to), packs = (biz.packages || []).filter(k => !k.unit_ids.length || k.unit_ids.includes(u.id)), goods = (biz.addons || []).filter(a => !a.unit_ids.length || a.unit_ids.includes(u.id)), adds = goods.filter(a => !a.meal), meals = goods.filter(a => a.meal && mealDays(a.meal, st.from, st.to).length).sort((a, b) => a.serve < b.serve ? -1 : 1), tied = biz.units.filter(x => x.by === 'hour' && forStay(x, u)), inc = tied.filter(isSole), hours = tied.filter(x => !isSole(x)), open = biz.units.filter(x => x.access === 'free' && x.kind !== 'spot');
  const pack = st.pack, bad = r?.why === 'SLOT_TAKEN' || r?.why === 'OUTSIDE_HOURS', left = r?.package_min_left || 0;
  return <>{tabs}{note && <p class="note warn" role="alert" style="margin-bottom:12px"><Icon n="bell" s={20} /><span>{note}</span></p>}
    <div class="su-top"><Pic u={u} s={88} off={r && !r.ok && r.why === 'DATES_TAKEN'} /><div class="grow"><p class="t2">{fits(u.guests)}</p>{u.note && <p class="p dim" style="margin-top:2px;overflow-wrap:anywhere" translate="no">{u.note}</p>}</div></div>
    <Photos u={u} />
    <Fields {...fields} />
    {u.rules?.pets && <div class="card su-box su-pet"><Count icon="paw" label="Їдете з твариною?" sub={u.pet_fee > 0 ? `${money(u.pet_fee, cur)} за тварину${u.pet_per === 'night' ? ' за ніч' : ''}` : 'Без доплати'} value={st.pets} max={5} set={setPets} /></div>}
    {q.e && !r && <p class="note warn" role="alert"><Icon n="wifi" s={20} /><span>{errVy(q.e)}. <button type="button" class="lnk" onClick={q.again}>Спробувати ще</button></span></p>}
    {r?.why && !bad && <div class="su-bad" role="alert"><p class="t2">{why(r, u)}</p><Near list={r.near} cur={cur} pick={near} />{!r.near?.length && r.why === 'DATES_TAKEN' && <p class="sm">Найближчим часом вільних дат немає</p>}{r.why === 'DATES_TAKEN' && tell?.(u)}{all && <Btn kind="sec" class="s" style="margin-top:10px" onClick={all}>Подивитися інші варіанти</Btn>}</div>}
    {inc.length > 0 && <div class="tm-in" style="margin-top:12px">{inc.map(h => <div key={h.id} class="gift"><Icon n={kindIcon(h)} s={20} /><span class="grow"><b translate="no">{h.name}</b> <span>уже входить у ціну</span></span><Icon n="check" s={18} /></div>)}</div>}
    {(packs.length > 0 || goods.length > 0 || hours.length > 0) && <div class="su-ex"><div class="sech"><h2 class="h2">{tabs ? `Що додати до «${u.name}»?` : 'Що додати?'}</h2></div><p class="sm dim" style="margin:-6px 4px 0">Необовʼязково, можна пропустити.</p>
    {packs.length > 0 && <Packs list={packs} addons={biz.addons || []} u={u} n={n} cur={cur} value={pack?.id} set={x => set({ pkg: x })} units={biz.units} left={left} hoursOf={openHour} />}
    {hours.length > 0 && <section aria-label="Погодинна оренда"><h3 class="t1 su-e">{hours.length === 1 ? hours[0].name : 'Погодинна оренда'}</h3><div class="su-as">{hours.map(h => { const mine = st.hrs.filter(x => x.unit_id === h.id); return <div key={h.id} class="su-hr"><div class="su-c"><Pic u={h} s={44} /><span class="grow"><span class="t2" style="display:block">{h.name}</span><span class="sm dim">{freeFor(h, u) ? 'Для вас безкоштовно' : rate(h, cur)}{!isDay(h) && h.min_hours > 1 && `, від ${nb(h.min_hours + " год")}`}</span></span>{isWhole(h) ? <button type="button" class="chip" aria-pressed={mine.length > 0} onClick={() => set({ hrs: mine.length ? st.all.filter(y => y.unit_id !== h.id) : [...st.all, { unit_id: h.id, whole: true }] })}><Icon n={mine.length ? 'check' : 'plus'} s={18} />{mine.length ? 'Додано' : 'Додати'}</button> : <button type="button" class="chip" aria-label={h.name + ': обрати час'} onClick={() => openHour(h)}><Icon n="plus" s={18} />Обрати час</button>}</div>
      {isWhole(h) && mine.length > 0 && <p class="sm dim" style="padding:0 16px 12px">{bad ? 'На ці дати вже зайнято. Приберіть, будь ласка' : 'На всі дні проживання'}</p>}{mine.filter(x => !x.whole).map(x => { const no = bad && r.hint?.slice(0, 16) === x.start; return <div class={cx('su-x', no && 'bad')} key={x.start}><Icon n={no ? 'bell' : 'clock'} s={18} /><span class="grow">{at(x.start)}, {len(x.duration_min)}{x.people > 0 && `, ${crowdText(x.people, x.beds)}`}{no && <b>{why(r)}</b>}</span><Round icon="x" s={18} label={`Прибрати: ${h.name}, ${at(x.start)}`} onClick={() => set({ hrs: st.all.filter(y => y !== x) })} /></div>; })}</div>; })}</div>
      {st.lost > 0 && <p class="sm dim" style="margin:8px 4px 0">{cnt(st.lost, 'обраний час не потрапляє', 'обрані години не потрапляють', 'обраних годин не потрапляють')} в нові дати, тому в суму не входить.</p>}</section>}
    {meals.length > 0 && <Meals list={meals} cur={cur} adds={st.adds} set={x => set({ adds: x })} inPack={pack?.addon_ids || []} guests={st.guests} from={st.from} to={st.to} />}
    {adds.length > 0 && <Adds list={adds} cur={cur} adds={st.adds} set={x => set({ adds: x })} inPack={pack?.addon_ids || []} />}
    </div>}
    {more}
    <section aria-label="Умови" class="card su-box"><Terms u={u} q={r} now={now} cur={cur} /></section>
    {u.amenities.length > 0 && <section aria-label="Зручності"><div class="sech"><h2 class="h2">Зручності</h2></div><ul class="su-r">{u.amenities.map(a => <li key={a}><Icon n={a} s={20} />{AMEN[a] || a}</li>)}</ul></section>}
    <section aria-label="Правила"><div class="sech"><h2 class="h2">Правила</h2></div><Rules u={u} /></section>
    {open.length > 0 && <section aria-label="Для всіх гостей"><div class="sech"><h2 class="h2">Для всіх гостей</h2></div><div class="su-as">{open.map(h => <div class="su-c" key={h.id}><Pic u={h} s={44} /><span class="grow"><span class="t2" style="display:block">{h.name}</span><span class="sm dim">Безкоштовно, без запису</span></span></div>)}</div></section>}
  </>;
}
