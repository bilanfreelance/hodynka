// Сторінка бронювання гостя: дати, сума, памʼятка про заїзд, зміна дат і гостей. Скасування, оплата, Telegram і друзі спільні з записом (src/web/visit.jsx)
import { Total } from '../lines.jsx'; import { isOwn } from '../../shared/territory-groups.js'; import { Split, splitText } from '../extra/split.jsx'; import { CardDue } from '../extra/carddue.jsx'; import { MEALS } from '../../shared/meals.jsx'; import { useEffect, useRef, useState } from 'preact/hooks';
import { store } from '../../shared/api.js'; import { Btn, Icon, Skeleton, cx, toast } from '../../shared/ui.jsx'; import { addDays, diffDays, dm, dur as len, full, money, plural } from '../../shared/dates.js'; import { routeUrl } from '../../shared/map.jsx';
import { BASE, bookUrl, href, visitUrl, call, copy, mapUrl, nb, outside, span, useData } from '../lib.js'; import { Head, Hero } from '../parts.jsx'; import { Pay } from '../visit.jsx'; import { payLine } from '../extra/pay.jsx';
import { Guests, Lines, Pic, crowdText, Near, at, errStay, kindIcon, nameIn, nights, people, useAsk, why } from './kit.jsx'; import { Dates, dropDays } from './calendar.jsx'; import { inside } from './place.jsx'; import { Here } from './here.jsx'; import { Goods } from './more.jsx';

const route = (v, biz) => biz?.extra?.point ? routeUrl(biz.extra.point) : v.address ? mapUrl(v.business, v.address) : null;

const TAKEN = ['cancelled'], live = x => !TAKEN.includes(x.status), keyOf = (v, token) => token || v.manage_token || null, sumOf = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0), before = v => v.total + (v.discount || 0) + (v.covered || 0);
/** Кілька житл одним бронюванням: усі разом, у тому порядку, що й на карті. l: null, поки вантажиться; bad: не вийшло */
function useParty(v, token, biz) {
  const [m, set] = useState({}), p = v.stay.party || [], ids = p.map(x => x.visit_id + x.status + x.total).join(), t = keyOf(v, token);
  useEffect(() => { if (!p.length) return; let on = true; const load = () => Promise.all(p.filter(live).map(x => call('get_booking', { p_visit_id: x.visit_id, ...(t ? { p_token: t } : {}) }))).then(l => on && set({ l }), () => on && set(o => ({ ...o, bad: true }))); load(); window.addEventListener('hdk:party', load); return () => { on = false; window.removeEventListener('hdk:party', load); }; }, [ids, t, v.version]);
  const at = x => (i => i < 0 ? 99 : i)((biz?.units || []).findIndex(u => u.id === x.stay.unit_id));
  return { many: p.some(live), bad: m.bad && !m.l, l: m.l && [v, ...m.l].filter(live).sort((a, b) => at(a) - at(b)), off: p.filter(x => !live(x)) };
}
/** Чи чекає заклад на переказ: питаємо щоразу, бо оплату позначає власник. Кілька житл: один переказ за все */
function useDue(v, token) {
  const [c, set] = useState(null), t = keyOf(v, token), ids = [v, ...(v.stay.party || [])].filter(live).map(x => x.visit_id), k = ids.join();
  useEffect(() => { let on = true; if (!live(v)) { set(null); return; } Promise.all(ids.map(id => call('stay_info', { p_visit_id: id, ...(t ? { p_token: t } : {}) }))).then(l => { const a = l.map(d => d?.card).filter(Boolean); if (on) set(a.length ? { ...a[0], sum: sumOf(a, x => x.sum), rest: sumOf(a, x => x.rest) } : null); }, () => {}); return () => { on = false; }; }, [k, v.version, v.status]); return c;
}
/** Час і порції, яких не видно з рядків ціни, та години з пакета, для яких час ще не обрано */
const Bits = ({ v, biz, open }) => { const s = v.stay, nameOf = h => (x => x ? nameIn(x, { id: s.unit_id, kind: s.kind }, biz.units) : h.unit)(biz?.units?.find(x => x.id === h.unit_id)); return <>
    {s.hours.filter(h => !s.lines.some(l => l.unit === h.unit_id && (h.whole ? l.whole : Math.round(l.n * 60) === h.duration_min))).map(h => <div class="r" key={h.unit_id + h.start}><Icon n="clock" style="color:var(--ink2);flex:none" /><span><span class="t2" style="display:block">{nameOf(h)}</span>{h.whole ? 'На всі дні проживання' : <>{at(h.local_start)}, {len(h.duration_min)}</>}{h.people > 0 && `, ${crowdText(h.people, h.beds)}`}</span></div>)}
    {[...new Set((s.meals || []).map(m => m.name))].map(x => { const l = s.meals.filter(m => m.name === x); return <div class="r" key={x}><Icon n={MEALS[l[0].meal][1]} style="color:var(--ink2);flex:none" /><span><span class="t2" style="display:block">{`${x}, о ${l[0].serve}`}</span>{l.map(m => `${dm(m.d)}: ${m.n}`).join(', ')}</span></div>; })}
    {s.pack_left && s.state !== 'out' && v.status === 'confirmed' && <div class="r"><Icon n="gift" style="color:var(--ink2);flex:none" /><span class="grow"><span class="t2" style="display:block">{(s.pack_left.all || [s.pack_left]).map(x => `${x.unit}, ${nb(len(x.min))}${x.later ? '' : ' з пакета'}`).join('; ')}</span>Час ще не обрано. Оберіть, поки є вільний</span>{open ? <a class="btn dark s" {...href(open)}>Обрати</a> : <Btn class="dark s" onClick={() => { const b = document.getElementById('qm-left'); b ? b.click() : toast('Щоб обрати час, зателефонуйте в заклад'); }}>Обрати</Btn>}</div>}</>; };
const InOut = ({ s }) => <div class="r su-in"><div><span class="xs dim">Заїзд</span><span class="t2">{dm(s.from)}</span><span class="xs dim">{full(s.from).split(',')[0].toLowerCase()}, з {s.check_in}</span>{s.arrive && s.state === 'booked' && <span class="xs">чекаємо вас близько {s.arrive}</span>}</div><div><span class="xs dim">Виїзд</span><span class="t2">{dm(s.to)}</span><span class="xs dim">{full(s.to).split(',')[0].toLowerCase()}, до {s.late_out || s.check_out}</span></div></div>;
/** Спільне для всієї компанії: сауна чи альтанка, що не належить жодному з будиночків */
const isCom = (l, l0, units) => { const h = l.kind !== 'included' && l.unit && units?.find(u => u.id === l.unit); return !!h && h.by === 'hour' && !l0.some(v => isOwn(h, { id: v.stay.unit_id })); };

/** Одне бронювання на кілька житл: рівні між собою рядки, спільне окремо, одна сума на всіх */
function Together({ v, biz, token, p, due }) {
  const l = p.l, cur = v.currency, m = x => money(x, cur), units = biz?.units, t = keyOf(v, token), [see, set] = useState(null);
  const com = l.flatMap(x => x.stay.lines.filter(y => isCom(y, l, units))), comSum = sumOf(com, y => y.sum), own = x => before(x) - sumOf(x.stay.lines.filter(y => isCom(y, l, units)), y => y.sum), all = sumOf(l, before), ppl = sumOf(l, x => x.stay.guests), kids = sumOf(l, x => x.stay.kids);
  const one = l.every(x => x.stay.from === l[0].stay.from && x.stay.to === l[0].stay.to), same = one && l.every(x => x.stay.check_in === l[0].stay.check_in && (x.stay.late_out || x.stay.check_out) === (l[0].stay.late_out || l[0].stay.check_out)), a = l.map(x => x.stay.from).sort()[0], b = l.map(x => x.stay.to).sort().pop();
  const got = { ...v, total: sumOf(l, x => x.total), discount: sumOf(l, x => x.discount), covered: sumOf(l, x => x.covered), prepaid: sumOf(l, x => x.prepaid), taken: sumOf(l, x => x.settled ? x.total - (x.prepaid || 0) : x.taken), settled: l.every(x => x.settled) }, dep = sumOf(l, x => x.stay.deposit_state !== 'returned' && x.stay.deposit), nameOf = x => units?.find(u => u.id === x.stay.unit_id) || { kind: x.stay.kind }, url = x => t ? visitUrl(x.visit_id, t) : BASE + '#me/' + x.visit_id;
  const text = splitText({ title: `${v.business}, ${span(a, b)}`, rows: [...l.map(x => [`${x.stay.unit}, ${people(x.stay.guests, x.stay.kids)}`, own(x)]), ...com.map(y => [`${units.find(u => u.id === y.unit).name}, для всіх`, y.sum])], all, got: got.total, ppl, cur });
  return <section class="det pv" aria-label="Деталі бронювання"><p class="sm dim">{[one && nights(l[0].stay.nights), people(ppl, kids), l.some(x => x.stay.pets > 0) && 'з твариною'].filter(Boolean).join(', ')}</p><p class="hr">{span(a, b)}</p>
    {same && <InOut s={(l.find(x => x.stay.arrive) || l[0]).stay} />}
    <h2 class="t1 pv-h">Що заброньовано</h2>
    {l.map(x => { const s = x.stay, on = see === x.visit_id, i = 'pv-' + x.visit_id; return <div class={cx('pv-u', on && 'on')} key={x.visit_id}><button type="button" aria-expanded={on} aria-controls={i} onClick={() => set(on ? null : x.visit_id)}><Pic u={nameOf(x)} s={52} /><span class="grow"><b>{s.unit}</b><small>{people(s.guests, s.kids)}</small>{!one && <small>{span(s.from, s.to)}</small>}{x.status === 'cancel_requested' && <small>Чекає на скасування</small>}</span><b class="pv-s">{m(own(x))}</b><Icon n="down" s={18} /></button>
      {on && <div class="pv-in ils" id={i}>{!same && <InOut s={s} />}<Lines lines={s.lines.filter(y => !isCom(y, l, units))} cur={cur} all={units} goods={biz?.addons} stay={{ id: s.unit_id, kind: s.kind }} hours={s.hours} /><Bits v={x} biz={biz} open={x.visit_id === v.visit_id ? null : url(x)} />{x.visit_id !== v.visit_id && <a class="quiet" {...href(url(x))}>Змінити чи скасувати лише це<Icon n="next" s={18} /></a>}</div>}</div>; })}
    {com.length > 0 && <><h2 class="t1 pv-h">Для всієї компанії</h2><div class="ils pv-c"><Lines lines={com} cur={cur} all={units} goods={biz?.addons} hours={l.flatMap(x => x.stay.hours)} /></div></>}
    {p.off.map(x => <p class="sm dim pv-x" key={x.visit_id}>{`${x.unit}: скасовано`}</p>)}
    <div class="ils"><Total sub={due ? due.rest > 0 ? `${m(due.sum)} переказом зараз, решта на місці` : 'переказом на картку' : !(got.discount || got.covered || got.prepaid || got.taken) && payLine(got)}>{m(all)}</Total></div>
    <Pay v={got} token={token} />
    <Split text={text} each={ppl > 1 ? m(Math.ceil(got.total / ppl)) : ''} />
    {dep > 0 && <div class="r"><Icon n="lock" style="color:var(--ink2);flex:none" /><span>{`Застава ${m(dep)} окремо від суми. Повертають після виїзду, якщо все ціле`}</span></div>}
    <Place v={v} biz={biz} />
  </section>;
}
const Place = ({ v, biz }) => <>{v.address && <a class="r" href={route(v, biz)} {...outside}><Icon n="pin" style="color:var(--ink2);flex:none" /><span class="grow"><span class="t2" style="display:block">{v.business}</span><span class="dim">{v.address}</span></span><Icon n="arrow" s={18} /></a>}
    {v.client_comment && <div class="r"><Icon n="chat" style="color:var(--ink2);flex:none" /><span style="overflow-wrap:anywhere">{v.client_comment}</span></div>}</>;
function Details({ v, biz, token }) {
  const due = useDue(v, token), p = useParty(v, token, biz), s = v.stay, pay = due && <CardDue c={due} cur={v.currency} v={v} token={keyOf(v, token)} tz={biz?.tz} />;
  if (p.many && !p.bad && live(v)) return <>{p.l && biz ? <Together {...{ v, biz, token, p, due }} /> : <Skeleton h={360} n={1} />}{pay}</>;
  return <><section class="det" aria-label="Деталі бронювання"><p class="sm dim">{nights(s.nights)}, {people(s.guests, s.kids)}{s.pets > 0 && ', з твариною'}</p><p class="hr">{span(s.from, s.to)}</p>
    <div class="r"><Icon n={kindIcon(s.kind)} style="color:var(--ink2);flex:none" /><span class="t2">{s.unit}</span></div>
    <InOut s={s} /><Bits v={v} biz={biz} />
    <div class="r ils"><Lines lines={s.lines} cur={v.currency} all={biz?.units} goods={biz?.addons} stay={{ id: s.unit_id, kind: s.kind }} hours={s.hours} /><Total sub={due ? due.rest > 0 ? `${money(due.sum, v.currency)} переказом зараз, решта на місці` : 'переказом на картку' : !(v.discount || v.covered || v.prepaid) && payLine(v)}>{money(before(v), v.currency)}</Total></div>
    <Pay v={v} token={token} />
    {s.deposit > 0 && s.deposit_state !== 'returned' && <div class="r"><Icon n="lock" style="color:var(--ink2);flex:none" /><span>Застава {money(s.deposit, v.currency)} окремо від суми. {s.deposit_state === 'held' ? 'Заклад її отримав і поверне після виїзду' : 'Повертають після виїзду, якщо все ціле'}</span></div>}
    <Place v={v} biz={biz} />
  </section>{pay}{p.bad && <div class="prt">{s.party.map(x => <a key={x.visit_id} {...href(keyOf(v, token) ? visitUrl(x.visit_id, keyOf(v, token)) : BASE + '#me/' + x.visit_id)}><Icon n={kindIcon(x.kind)} s={24} /><span class="grow"><span class="t2" style="display:block">{x.unit}</span><span class="sm dim">{live(x) ? `${span(x.from, x.to)}, ${people(x.guests, x.kids)}, ${money(x.total, v.currency)}` : 'Скасовано'}</span></span><Icon n="next" s={20} /></a>)}</div>}</>;
}

/** Карта: де саме ваше місце. Також для окремого запису в сауну чи басейн */
const Spot = ({ v, biz }) => { const us = biz?.units || [], ids = v.stay ? [v.stay.unit_id, ...(v.stay.party || []).filter(live).map(x => x.unit_id), ...v.stay.hours.map(h => h.unit_id)] : us.filter(u => v.items?.some(i => i.service_id === u.service_id)).map(u => u.id); return biz && <Here biz={biz} ids={ids} title={v.stay ? v.stay.party?.some(live) ? 'Ваші місця тут' : 'Ваше місце тут' : 'Вам сюди'} />; };
/** Памʼятка про заїзд. Також для окремого запису в сауну чи чан. Зберігається на пристрої: біля дверей інтернету може не бути */
function Arrival({ v, biz, token, over }) {
  const key = 'info.' + v.visit_id, { d, reload } = useData(over ? null : key, () => Promise.all([v.visit_id, ...(v.stay?.party || []).filter(live).map(x => x.visit_id)].map(id => call('stay_info', { p_visit_id: id, ...(token ? { p_token: token } : {}) }))).then(l => ({ ...l[0], places: l.flatMap(d => d?.places || []).filter((x, i, a) => a.findIndex(y => y.unit_id === x.unit_id) === i) }))), go = route(v, biz), was = useRef(v.version);
  useEffect(() => { if (over) store.set('hdk.c.' + key, null); }, [over]);
  useEffect(() => { if (was.current !== v.version) { was.current = v.version; reload(); } const f = () => { if (document.visibilityState === 'visible') reload(); }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); });
  if (over || !d?.valid) return null; const ps = d.places.filter(p => p.arrival || p.codes); if (!ps.length && !go) return null;
  const Code = ({ t, x }) => <div class="su-code"><span class="grow"><span class="xs">{t}</span><b>{x}</b></span><Btn class="s" style="background:var(--card);color:var(--ink)" onClick={async () => { toast(await copy(x) ? 'Скопійовано' : 'Не вдалося скопіювати'); }} aria-label={'Скопіювати: ' + t}><Icon n="copy" s={18} />Копія</Btn></div>;
  return <section class="su-arr" aria-label="Памʼятка про заїзд"><h2 class="h2">Як заїхати</h2>
    {ps.map(p => <div key={p.unit_id} class="su-ap">{d.places.length > 1 && <h3 class="t2 row g8"><Icon n={kindIcon(p.kind)} s={20} />{p.unit}</h3>}
      {p.arrival && <p class="p" style="white-space:pre-line;overflow-wrap:anywhere">{p.arrival}</p>}
      {p.open ? <>{p.door_code && <Code t="Код дверей" x={p.door_code} />}{p.wifi_name && <Code t="Мережа Wi-Fi" x={p.wifi_name} />}{p.wifi_pass && <Code t="Пароль Wi-Fi" x={p.wifi_pass} />}</>
        : p.codes && <p class="su-wait"><Icon n="lock" s={20} /><span>Код дверей і Wi-Fi зʼявляться тут {nb(at(p.codes_from))}, за добу до початку</span></p>}</div>)}
    {go && <a class="btn dark full" style="margin-top:16px" href={go} {...outside}><Icon n="pin" s={20} />Маршрут</a>}</section>;
}

/** Інші дати чи гості: нова ціна до підтвердження, старе бронювання лишається, поки не підтвердили */
function Change({ v, biz, token, now, close, moved, stale }) {
  const s = v.stay, u = biz?.units?.find(x => x.id === s.unit_id), today = now.slice(0, 10), last = addDays(today, biz?.max_advance_days || 90), [d, setD] = useState({ from: s.from, to: s.to }), [g, setG] = useState({ a: s.guests - s.kids, k: s.kids }), [drop, setDrop] = useState({}), [note, setNote] = useState('');
  const n = d.from && d.to ? diffDays(d.from, d.to) : 0, w = { ...d, ci: s.check_in, co: s.check_out }, hrs = s.hours.map(h => h.whole ? { unit_id: h.unit_id, unit: h.unit, whole: true } : ({ unit_id: h.unit_id, unit: h.unit, start: h.local_start, duration_min: h.duration_min })), fit = n ? hrs.filter(h => inside(h, w)) : hrs, lost = hrs.filter(h => !fit.includes(h)), svs = s.lines.filter(l => l.svc).map(l => ({ id: l.svc, unit: l.t, ...(l.at ? { start: l.at, duration_min: biz?.services?.find(x => x.id === l.svc)?.duration_min || 60 } : { qty: l.n }) })), gone = n ? svs.filter(x => x.start && !inside(x, w)) : [];
  const p = { ...(d.from !== s.from || d.to !== s.to ? d : {}), ...(g.a + g.k !== s.guests || g.k !== s.kids ? { guests: g.a + g.k, kids: g.k } : {}), ...(lost.length ? { hours: fit.map(({ unit, ...h }) => h) } : {}), ...(gone.length ? { services: svs.filter(x => !gone.includes(x)).map(x => x.start ? { id: x.id, start: x.start } : { id: x.id, qty: x.qty }) } : {}), ...(drop.pack ? { package_id: null } : {}) }, same = !Object.keys(p).length;
  const q = useAsk('stay_quote', biz && n && !same ? { p_business_id: biz.id, p: { visit_id: v.visit_id, ...(token ? { token } : {}), ...p } } : null, 150), r = !same && n ? q.d : null, old = v.total + (v.discount || 0) + (v.covered || 0), diff = r ? r.total - old : 0, visit = { id: v.visit_id, token }, max = u?.guests || Math.max(s.guests, 1);
  const save = async () => {
    try { const x = await call('stay_change', { p_visit_id: v.visit_id, p, p_expected_version: v.version, p_expected_total: r.total, ...(token ? { p_token: token } : {}) }); dropDays(); moved(x); }
    catch (e) {
      if (['WRONG_STATUS', 'TOO_LATE'].includes(e.code)) { toast(errStay(e)); close(); return stale(); }
      dropDays(); if (e.code === 'VERSION_CONFLICT') stale(); if (e.code !== 'OFFLINE') q.again(); setNote((e.code === 'DATES_TAKEN' ? 'Ці дати щойно забронював хтось інший. Оберіть інші: ваше бронювання лишається на місці' : e.code === 'PRICE_CHANGED' ? 'Ціна щойно змінилася. Перевірте нову суму внизу' : errStay(e)) + '.'); window.scrollTo(0, 0);
    }
  };
  const bad = r?.why || (q.e && !q.busy ? 'x' : '');
  return <div class="lay stay s2"><div class="side"><Hero title={v.business} sub={v.address} foot={<div style="border-top:1px solid var(--card);padding-top:16px;font-size:15px;line-height:22px" class="w5"><div class="sm" style="color:var(--ti2);margin-bottom:6px">Зараз заброньовано</div>{s.unit}<br />{span(s.from, s.to)}, {nights(s.nights)}</div>} /></div>
    <div class="main"><Head back={close} title="Змінити бронювання" focus /><div class="body go">
      {note ? <p class="note warn" role="alert" style="margin-bottom:12px"><Icon n="bell" s={20} /><span>{note}</span></p> : <p class="note" style="margin-bottom:12px"><span>Зараз: {s.unit}, {span(s.from, s.to)}, {people(s.guests, s.kids)}. Нічого не зміниться, поки ви не підтвердите.</span></p>}
      {biz ? <><Dates {...{ biz, today, last, visit }} unit={{ ...u, id: s.unit_id, check_in: s.check_in, check_out: s.check_out }} guests={1} from={d.from} to={d.to} set={(from, to) => { setNote(''); setD({ from, to }); }} />
        <div class="card su-box" style="margin-top:8px"><Guests g={g} set={x => { setNote(''); setG(x); }} max={max} noKids={u?.rules?.kids === false && !s.kids} /></div>
        {r?.why && <div class="su-bad" role="alert" style="margin-top:8px"><p class="t2">{why(r, u)}</p>{r.why === 'PACKAGE_NIGHTS' ? <Btn class="dark s" style="margin-top:10px" onClick={() => setDrop({ pack: true })}>Прибрати пакет</Btn> : <Near list={r.near} cur={v.currency} pick={x => setD({ from: x.from, to: x.to })} />}</div>}
        {q.e && !q.busy && !same && <p class="note warn" role="alert" style="margin-top:8px"><Icon n="bell" s={20} /><span>{errStay(q.e)}. <button type="button" class="lnk" onClick={q.again}>Спробувати ще</button></span></p>}
        {r?.lost && !r.why && <p class="note warn" style="margin-top:8px"><Icon n="clock" s={20} /><span>У нові дати не потрапляє, тож із бронювання зникне: {[r.lost, ...gone.filter(h => !r.lost.includes(h.unit)).map(h => `${h.unit}, ${at(h.start)}`)].join('; ')}.</span></p>}{!r?.lost && lost.length + gone.length > 0 && !r?.why && <p class="note warn" style="margin-top:8px"><Icon n="clock" s={20} /><span>{[...lost, ...gone].map(h => `${(x => x ? nameIn(x, { id: s.unit_id, kind: s.kind }, biz.units) : h.unit)(biz?.units?.find(x => x.id === h.unit_id))}, ${at(h.start)}`).join('; ')}: {plural(lost.length + gone.length, 'цей час не потрапляє', 'ці години не потрапляють', 'ці години не потрапляють')} в нові дати, тож із бронювання {plural(lost.length + gone.length, 'зникне', 'зникнуть', 'зникнуть')}.</span></p>}
        {r && !r.why && <section class="card su-box su-ls ils" style="margin-top:8px" aria-label="Нова ціна"><h2 class="t1" style="margin-bottom:4px">Нова ціна</h2><Lines lines={r.lines} cur={v.currency} all={biz?.units} goods={biz?.addons} stay={{ id: s.unit_id, kind: s.kind }} hours={fit.map(h => ({ ...h, local_start: h.start }))} /><Total sub={`було ${money(old, v.currency)}`}>{money(r.total, v.currency)}</Total>{(v.discount > 0 || v.covered > 0) && <p class="sm dim" style="padding-top:8px">Знижку й сертифікат врахуємо після зміни, як і зараз.</p>}{v.prepaid > 0 && diff > 0 && <p class="sm dim" style="padding-top:8px">Онлайн ви вже сплатили {nb(money(v.prepaid, v.currency))}, різницю доплатите на місці.</p>}</section>}</> : <Skeleton h={320} n={2} />}
    </div>
    <div class="bar"><div class="line"><div class="grow" aria-live="polite" style="padding-left:4px"><div class="su-t">{!n ? 'Оберіть дати' : same ? money(old, v.currency) : r ? money(r.total, v.currency) : q.e ? 'Немає ціни' : 'Рахуємо'}</div><div class="xs dim">{!n ? 'приїзд і виїзд' : same ? 'поки без змін' : r && !r.why ? diff === 0 ? 'ціна та сама' : diff > 0 ? `на ${nb(money(diff, v.currency))} більше` : `на ${nb(money(-diff, v.currency))} менше` : nights(n)}</div></div><Btn disabled={!n || same || !r || !!bad || !q.fresh} onClick={save}>Змінити</Btn></div></div></div></div>;
}

/** Усе, чим сторінка бронювання відрізняється від сторінки запису */
export const StayVisit = {
  Details, Change, Arrival, Here, Spot, Goods,
  when: v => span(v.stay.from, v.stay.to), again: v => bookUrl(v.slug) + '&u=' + v.stay.unit_id,
  title: { moved: <>Бронювання<br />змінено</>, past: <>Дякуємо,<br />що були</>, gone: <>Бронювання<br />скасовано</> },
};
