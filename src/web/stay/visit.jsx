// Сторінка бронювання гостя: дати, сума, памʼятка про заїзд, зміна дат і гостей. Скасування, оплата, Telegram і друзі спільні з записом (src/web/visit.jsx)
import { Total } from '../lines.jsx'; import { CardDue } from '../extra/carddue.jsx'; import { MEALS } from '../../shared/meals.jsx'; import { useEffect, useRef, useState } from 'preact/hooks';
import { store } from '../../shared/api.js'; import { Btn, Icon, Skeleton, toast } from '../../shared/ui.jsx'; import { addDays, diffDays, dm, dur as len, full, money, plural } from '../../shared/dates.js'; import { routeUrl } from '../../shared/map.jsx';
import { BASE, bookUrl, href, visitUrl, call, copy, mapUrl, nb, outside, span, useData } from '../lib.js'; import { Head, Hero } from '../parts.jsx'; import { Pay } from '../visit.jsx'; import { payLine } from '../extra/pay.jsx';
import { Guests, Lines, crowdText, Near, at, errStay, kindIcon, nameIn, nights, people, useAsk, why } from './kit.jsx'; import { Dates, dropDays } from './calendar.jsx'; import { inside } from './place.jsx'; import { Here } from './here.jsx'; import { Goods } from './more.jsx';

const route = (v, biz) => biz?.extra?.point ? routeUrl(biz.extra.point) : v.address ? mapUrl(v.business, v.address) : null;

/** Решта того самого бронювання: одне посилання й один ключ на всіх */
export function Party({ v, token }) {
  const l = v.stay.party; if (!l?.length) return null; const live = l.filter(x => x.status !== 'cancelled'), sum = live.reduce((s, x) => s + x.total, v.status === 'cancelled' ? 0 : v.total);
  return <section aria-label="Разом заброньовано"><div class="sech"><h2 class="h2">Разом заброньовано</h2>{live.length > 0 && <span class="t2">{money(sum, v.currency)}</span>}</div><div class="pt">{l.map(x => <a key={x.visit_id} {...href(token ? visitUrl(x.visit_id, token) : BASE + '#me/' + x.visit_id)}><Icon n={kindIcon(x.kind)} s={24} /><span class="grow"><span class="t2" style="display:block">{x.unit}</span><span class="sm dim">{x.status === 'cancelled' ? 'Скасовано' : `${span(x.from, x.to)}, ${people(x.guests, x.kids)}, ${money(x.total, v.currency)}`}</span></span><Icon n="next" s={20} /></a>)}</div></section>;
}
/** Чи чекає заклад на переказ: питаємо щоразу, бо оплату позначає власник */
function useDue(v, token) {
  const [c, set] = useState(null), t = token || v.manage_token;
  useEffect(() => { let on = true; if (v.status === 'cancelled') { set(null); return; } call('stay_info', { p_visit_id: v.visit_id, ...(t ? { p_token: t } : {}) }).then(d => on && set(d?.card || null), () => {}); return () => { on = false; }; }, [v.visit_id, v.version, v.status]); return c;
}
function Details({ v, biz, token }) {
  const due = useDue(v, token);
  const s = v.stay, all = v.total + (v.discount || 0) + (v.covered || 0), go = route(v, biz), nameOf = h => (x => x ? nameIn(x, { id: s.unit_id, kind: s.kind }, biz.units) : h.unit)(biz?.units?.find(x => x.id === h.unit_id));
  return <><section class="det" aria-label="Деталі бронювання"><p class="sm dim">{nights(s.nights)}, {people(s.guests, s.kids)}{s.pets > 0 && ', з твариною'}</p><p class="hr">{span(s.from, s.to)}</p>
    <div class="r"><Icon n={kindIcon(s.kind)} style="color:var(--ink2);flex:none" /><span class="t2">{s.unit}</span></div>
    <div class="r su-in"><div><span class="xs dim">Заїзд</span><span class="t2">{dm(s.from)}</span><span class="xs dim">{full(s.from).split(',')[0].toLowerCase()}, з {s.check_in}</span>{s.arrive && s.state === 'booked' && <span class="xs">чекаємо вас близько {s.arrive}</span>}</div><div><span class="xs dim">Виїзд</span><span class="t2">{dm(s.to)}</span><span class="xs dim">{full(s.to).split(',')[0].toLowerCase()}, до {s.late_out || s.check_out}</span></div></div>
    {s.hours.filter(h => !s.lines.some(l => l.unit === h.unit_id && (h.whole ? l.whole : Math.round(l.n * 60) === h.duration_min))).map(h => <div class="r" key={h.unit_id + h.start}><Icon n="clock" style="color:var(--ink2);flex:none" /><span><span class="t2" style="display:block">{nameOf(h)}</span>{h.whole ? 'На всі дні проживання' : <>{at(h.local_start)}, {len(h.duration_min)}</>}{h.people > 0 && `, ${crowdText(h.people, h.beds)}`}</span></div>)}
    {[...new Set((s.meals || []).map(m => m.name))].map(x => { const l = s.meals.filter(m => m.name === x); return <div class="r" key={x}><Icon n={MEALS[l[0].meal][1]} style="color:var(--ink2);flex:none" /><span><span class="t2" style="display:block">{`${x}, о ${l[0].serve}`}</span>{l.map(m => `${dm(m.d)}: ${m.n}`).join(', ')}</span></div>; })}
    {s.pack_left && s.state !== 'out' && v.status === 'confirmed' && <div class="r"><Icon n="gift" style="color:var(--ink2);flex:none" /><span class="grow"><span class="t2" style="display:block">{(s.pack_left.all || [s.pack_left]).map(x => `${x.unit}, ${nb(len(x.min))}${x.later ? '' : ' з пакета'}`).join('; ')}</span>Час ще не обрано. Оберіть, поки є вільний</span><Btn class="dark s" onClick={() => { const b = document.getElementById('qm-left'); b ? b.click() : toast('Щоб обрати час, зателефонуйте в заклад'); }}>Обрати</Btn></div>}
    <div class="r ils"><Lines lines={s.lines} cur={v.currency} all={biz?.units} goods={biz?.addons} stay={{ id: s.unit_id, kind: s.kind }} hours={s.hours} /><Total sub={due ? due.rest > 0 ? `${money(due.sum, v.currency)} переказом зараз, решта на місці` : 'переказом на картку' : !(v.discount || v.covered || v.prepaid) && payLine(v)}>{money(all, v.currency)}</Total></div>
    <Pay v={v} token={token} />
    {s.deposit > 0 && s.deposit_state !== 'returned' && <div class="r"><Icon n="lock" style="color:var(--ink2);flex:none" /><span>Застава {money(s.deposit, v.currency)} окремо від суми. {s.deposit_state === 'held' ? 'Заклад її отримав і поверне після виїзду' : 'Повертають після виїзду, якщо все ціле'}</span></div>}
    {v.address && <a class="r" href={go} {...outside}><Icon n="pin" style="color:var(--ink2);flex:none" /><span class="grow"><span class="t2" style="display:block">{v.business}</span><span class="dim">{v.address}</span></span><Icon n="arrow" s={18} /></a>}
    {v.client_comment && <div class="r"><Icon n="chat" style="color:var(--ink2);flex:none" /><span style="overflow-wrap:anywhere">{v.client_comment}</span></div>}
  </section>{due && <CardDue c={due} cur={v.currency} v={v} token={token || v.manage_token} tz={biz?.tz} />}<Party v={v} token={token || v.manage_token} /></>;
}

/** Карта: де саме ваше місце. Також для окремого запису в сауну чи басейн */
const Spot = ({ v, biz }) => { const us = biz?.units || [], ids = v.stay ? [v.stay.unit_id, ...v.stay.hours.map(h => h.unit_id)] : us.filter(u => v.items?.some(i => i.service_id === u.service_id)).map(u => u.id); return biz && <Here biz={biz} ids={ids} title={v.stay ? 'Ваше місце тут' : 'Вам сюди'} />; };
/** Памʼятка про заїзд. Також для окремого запису в сауну чи чан. Зберігається на пристрої: біля дверей інтернету може не бути */
function Arrival({ v, biz, token, over }) {
  const key = 'info.' + v.visit_id, { d, reload } = useData(over ? null : key, () => call('stay_info', { p_visit_id: v.visit_id, ...(token ? { p_token: token } : {}) })), go = route(v, biz), was = useRef(v.version);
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
