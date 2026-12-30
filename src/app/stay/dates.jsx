// Спільне для екранів оренди: місця, дані сітки, тексти, вибір дат, рядки ціни.
import { EN } from '../lang.js'; import './stay.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cached, rpc } from '../../shared/api.js'; import { addDays, addMonths, cnt, dayNum, diffDays, dm, dur, full, money, monthTitle, plural, relDay, time, wd } from '../../shared/dates.js';
import { Btn, Icon, MonthGrid, Segmented, Round, cx, toast, useLoad } from '../../shared/ui.jsx'; import { UnitPic } from './kit.jsx'; import { dayPrice, daily, hourPrice, hourly as byHour, isSole, isWhole } from '../../shared/territory-groups.js'; import { explain, packed } from '../../shared/price.js'; import { packMin } from '../../shared/pack.js'; import { useApp } from '../store.jsx'; import { linkOf, remember, say } from '../day/util.jsx';

export const unitsOf = cfg => cfg?.business.units || [];
export const nights = cfg => unitsOf(cfg).filter(u => u.by === 'night'), hourly = cfg => unitsOf(cfg).filter(u => u.by === 'hour');
/** Чи є в закладі щось, крім ночей: тоді потрібні й звичайні День / Тиждень / Місяць */
export const hasVisits = cfg => { const n = new Set(nights(cfg).map(u => u.service_id)); return hourly(cfg).length > 0 || cfg.services.some(s => !n.has(s.id)); };

/** Сітка місць за дати [from, to]. Поки їдуть нові дати, попередні лишаються на екрані */
export function useStays(from, to) {
  const { biz, cfg, rev, setOffline } = useApp(), on = unitsOf(cfg).length > 0, k = biz && `stays.${biz.id}.${from}.${to}`, last = useRef();
  const [d, e, reload] = useLoad(set => !on ? new Promise(() => {}) : cached(k, () => rpc('app_stays', { p_business_id: biz.id, p_from: from, p_to: to }).then(v => { setOffline(false); remember(k); return v; }, x => { if (x.code === 'OFFLINE') setOffline(true); throw x; }), set), [k, on, rev]);
  if (d) last.current = { b: biz.id, d }; return [d || (last.current?.b === biz?.id ? last.current.d : undefined), e, reload];
}

// ---------- тексти ----------
export const nightsText = n => cnt(n, 'ніч', 'ночі', 'ночей'), guestsText = n => cnt(n, 'гість', 'гості', 'гостей');
export const whoText = (g, k) => guestsText(g) + (k ? `, з них ${cnt(k, 'дитина', 'дитини', 'дітей')}` : '');
export const upTo = n => `До ${cnt(n, 'гостя', 'гостей', 'гостей')}`;
/** «26–28 грудня», «30 грудня – 2 січня» */
export const range = (a, b) => a.slice(0, 7) === b.slice(0, 7) ? `${dayNum(a)}–${dm(b)}` : `${dm(a)} – ${dm(b)}`;
export const near = (d, today) => Math.abs(diffDays(today, d)) < 2 ? relDay(d, today).toLowerCase() : dm(d);
export const stayOver = v => v.stay.state === 'out' || ['completed', 'no_show', 'cancelled'].includes(v.status);
const hello = b => `Вітаємо! Це ${b.name}. `, where = b => b.address ? ` Адреса: ${b.address}.` : '', stay = v => `${v.stay.unit}, ${range(v.stay.from, v.stay.to)}, ${nightsText(v.stay.nights)}`;
/** Готові SMS гостю */
export const STAY_TEXTS = {
  remind: (v, b) => `${hello(b)}Чекаємо на вас: ${stay(v)}. Заселення від ${v.stay.check_in}, виселення до ${v.stay.late_out || v.stay.check_out}.${where(b)}${linkOf(v)} До зустрічі!`,
  created: (v, b) => `${hello(b)}Ваше бронювання: ${stay(v)}. Заселення від ${v.stay.check_in}, виселення до ${v.stay.check_out}.${where(b)}${linkOf(v)} До зустрічі!`,
  moved: (v, b) => `${hello(b)}Ваше бронювання змінено: ${stay(v)}. Якщо щось не підходить, напишіть нам.`,
  cancelled: (v, b) => `${hello(b)}На жаль, ваше бронювання (${stay(v)}) скасовано. Напишіть нам, підберемо інші дати.`,
};
export const WARN = { MIN_NIGHTS: q => `Зазвичай тут від ${q.min_nights} ${plural(q.min_nights, 'ночі', 'ночей', 'ночей')}`, TOO_MANY_GUESTS: (q, u) => `Тут уміщується ${upTo(u?.guests || 1).toLowerCase()}`, PETS_NOT_ALLOWED: () => 'Тут без тварин', KIDS_NOT_ALLOWED: () => 'Тут приймають лише дорослих', PACKAGE_NIGHTS: () => 'Пакет розрахований на більше ночей', OUTSIDE_STAY: () => 'Обраний час поза датами проживання' };
/** Стан місця одним рядком під назвою */
export const UnitDot = ({ u, s = 44, i = 20 }) => <span class="av" aria-hidden="true" style={{ width: s, height: s, background: 'var(--lil)' }}><Icon n={ICON(u.kind)} s={i} /></span>;
export const ICON = k => k?.kind ? k.icon || ICON(k.kind) : k === 'other' ? 'home' : k;

// ---------- ціна ----------
/** Крок форми: номер, помітний заголовок і все, що до нього належить. Однаково для ночей і для годин */
export const Part = ({ t, sub, children }) => <section class="stp" aria-label={t}><h2 class="t1"><span>{t}</span>{sub && <small class="sm dim">{sub}</small>}</h2>{children}</section>;
const qty = l => l.kind === 'hour' ? dur(Math.round(l.n * 60)) : l.n;
/** Рядки ціни: «Проживання 2 × 2 200 ₴ … 4 400 ₴» */
export const Lines = ({ lines, total, cur, deposit, label = 'Разом' }) => <div class="sy-ln">{packed(lines).map((l, i) => { const e = explain(l, cur), sub = [...e.when.length ? e.when : l.at ? [[`${dm(l.at)} о ${time(l.at)}`, l.staff].filter(Boolean).join(', ')] : [], ...e.how, l.later && 'Час обирають окремо', l.from_later && (l.sum > 0 ? 'Доплата: цього дня година дорожча' : 'З уже взятих годин'), l.kind === 'season' && l.t].filter(Boolean); return <>
    <div key={i}><span class="grow">{l.kind === 'season' ? 'Проживання' : l.t}{!e.exact && l.x > 1 && <span class="sm dim"> {l.x} × </span>}{!e.exact && l.kind !== 'included' && (l.n !== 1 || l.kind === 'hour') && <span class="sm dim"> {l.price != null && l.kind !== 'hour' ? <span class="nw">{qty(l)} × {money(l.price, cur)}</span> : qty(l)}</span>}{sub.map(x => <span key={x} class="sm dim" style="display:block">{x}</span>)}</span><span class={cx('nw', l.kind === 'included' && 'sm dim')}>{l.kind === 'included' ? 'входить у ціну' : money(e.sum, cur)}</span></div>
    {e.fee > 0 && <div key={i + 'f'}><span class="grow">Прибирання: {l.t}</span><span class="nw">{money(e.fee, cur)}</span></div>}</>; })}
  {total != null && <div class="sum"><b class="grow t2">{label}</b><b class="t1 nw">{money(total, cur)}</b></div>}{deposit > 0 && <div class="sm dim"><span class="grow">Застава окремо, після виселення повертається</span><span class="nw">{money(deposit, cur)}</span></div>}</div>;
/** «На скільки годин?»: усі варіанти одразу на видноті, під кожним його сума */
export const Lens = ({ label = 'На скільки годин?', value, min, max, step = 60, price, cur, onChange }) => { const l = []; for (let x = min; x <= max && l.length < 48; x += step) l.push(x); const at = useRef(); useEffect(() => { const b = at.current?.querySelector('[aria-pressed=true]'); if (b) at.current.scrollLeft = b.offsetLeft - at.current.clientWidth / 2 + b.offsetWidth / 2; }, []);
  return <div class="sy-len"><h3 class="stp-h">{label}</h3><div class="scroll-x" ref={at} role="group" aria-label={label}>{l.map(x => <button type="button" key={x} class="sy-ln1" aria-pressed={x === value} onClick={() => onChange(x)}><b>{dur(x)}</b><span>{price(x) ? money(price(x), cur) : 'у ціні'}</span></button>)}</div></div>; };
/** Чиї гості того дня можуть це взяти: житло поруч або будь-яке, якщо обʼєкт спільний для всіх, хто проживає */
export const guestsOn = (u, stays, day) => (stays || []).filter(v => v.stay && ['confirmed', 'cancel_requested', 'completed'].includes(v.status) && v.stay.state !== 'out' && v.stay.from <= day && v.stay.to >= day && (!u.for_units?.length || u.for_units.includes(v.stay.unit_id)));
/** Менше або більше */
export const Count = ({ label, sub, value, min = 0, max = 99, onChange, big }) => <div class={cx('sy-c', big && 'card')}><span class="grow"><span class="t2" style="display:block">{label}</span>{sub && <span class="sm dim" style="display:block">{sub}</span>}</span><Round icon="minus" label={`${label}: менше`} disabled={value <= min} onClick={() => onChange(value - 1)} /><b aria-live="polite">{value}</b><Round icon="plus" label={`${label}: більше`} disabled={value >= max} onClick={() => onChange(value + 1)} /></div>;

// ---------- вибір дат ----------
/** Заселення і виселення на одному місяці. Зайняті ночі закреслено, під числом ціна ночі. unit: без нього просто календар.
 *  visit_id: бронювання, яке змінюють (його власні ночі вільні). lock: заселення уже був, міняємо лише виселення */
export function StayDates({ unit, visit_id, from, to, lock, min, onChange }) {
  const { biz, today, rev } = useApp(), lo = min || addDays(today, -1), [m, setM] = useState((from || today).slice(0, 7) + '-01'), [by, setBy] = useState({}), [busy, setBusy] = useState(false), [cut, setCut] = useState(false), sig = unit && `${unit}.${visit_id || ''}`, n = useRef(0);
  useEffect(() => { if (from) setM(from.slice(0, 7) + '-01'); }, [from && !to ? null : from]);
  useEffect(() => { if (!sig) return setBy({}); const k = ++n.current; setBusy(true);
    rpc('stay_days', { p_business_id: biz.id, p_unit_id: unit, p_from: addDays(m, -31), p_to: addDays(addMonths(m, 1), 62), p_visit_id: visit_id || null }).then(r => { if (k === n.current) { setBy(o => ({ ...(o.sig === sig ? o : {}), sig, ...Object.fromEntries(r.days.map(x => [x.d, x])) })); setBusy(false); } }, e => { if (k === n.current) { setBusy(false); toast(say(e)); } });
    return () => { n.current++; }; }, [sig, m, rev]);
  const free = d => !sig || by.sig !== sig || by[d]?.free !== false, open = from && !to, end = open && (() => { let d = from, i = 0; while (i++ < 370 && free(d)) d = addDays(d, 1); return d; })();
  const tap = d => { if ((open || lock) && d > from && (d <= (lock ? edge : end))) { setCut(false); return onChange({ from, to: d }); } if (!lock && free(d)) { setCut(!!open && d > end); onChange({ from: d, to: null }); } };
  const edge = lock && (() => { let d = from, i = 0; while (i++ < 370 && free(d)) d = addDays(d, 1); return d; })();
  return <div class="card sy-cal" aria-busy={busy}><div class="row" style="margin-bottom:8px"><span class="t2 grow" aria-live="polite" style="padding-left:6px">{monthTitle(m)} {m.slice(0, 4)}</span><Round icon="back" label="Попередній місяць" s={20} disabled={m <= lo} onClick={() => setM(addMonths(m, -1))} /><Round icon="next" label="Наступний місяць" s={20} onClick={() => setM(addMonths(m, 1))} /></div>
    <MonthGrid month={m} cell={(d, inside, num) => { if (!inside) return <span class="sy-d" />; const x = by.sig === sig && by[d], out = (open && d > from && d <= end) || (lock && d > from && d <= edge), off = !out && (lock || d < lo || !free(d)), on = d === from || d === to, mid = to && d > from && d < to;
      return <button type="button" class={cx('sy-d', d === today && 'now', mid && 'mid', on && to && (d === from ? 'a' : 'z'), x && !x.free && 'busy')} disabled={off} aria-pressed={on} aria-label={`${full(d)}${on ? d === from ? ', заселення' : ', виселення' : ''}${x ? x.free ? `, ${money(x.price)}` : ', зайнято' : ''}`} onClick={() => tap(d)}><b>{num}</b>{x && x.free && d >= lo && <small>{x.price >= 10000 ? `${Math.round(x.price / 100) / 10}${EN ? 'k' : 'т'}` : x.price.toLocaleString(EN ? 'en-US' : 'uk-UA')}</small>}</button>; }} />
    <p class="sm dim" style="padding:10px 6px 2px">{lock ? 'Гості вже заселилися, тож змінити можна лише день виселення.' : open ? cut ? 'Між цими датами є зайняті ночі, тому почали з нового дня. Тепер натисни день виселення.' : 'Тепер натисни день виселення.' : from ? 'Щоб змінити дати, натисни новий день заселення.' : 'Натисни день заселення.'}</p></div>;
}
/** Дві плашки «Заселення» і «Виселення», календар відкривається дотиком */
export function DatesField({ from, to, unit, times, open: on0, ...p }) {
  const [open, set] = useState(!!on0 || !to), F = (t, d, h) => <span class="sy-f"><span class="xs dim">{t}</span><b class="t1 nw">{d ? dm(d) : 'Обери день'}</b>{d && <span class="xs dim">{`${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'][wd(d) - 1]}${h ? `, ${h}` : ''}`}</span>}</span>;
  return <div><button type="button" class="sy-ft" aria-expanded={open} aria-label={from && to ? `${range(from, to)}, змінити дати` : 'Обрати дати'} onClick={() => set(!open)}>{F('Заселення', from, times?.[0] && `від ${times[0]}`)}<Icon n="next" s={16} />{F('Виселення', to, times?.[1] && `до ${times[1]}`)}<Icon n={open ? 'down' : 'calendar'} s={20} style={`flex:none;${open ? 'transform:rotate(180deg)' : ''}`} /></button>
    {open && <div style="margin-top:8px"><StayDates unit={unit} from={from} to={to} {...p} onChange={x => { p.onChange(x); if (x.to) set(false); }} /></div>}</div>;
}
export { dm, time };

// ---------- ціна наживо ----------
/** Порахувати бронювання: q = p для stay_quote або null. Повертає [відповідь, помилка, чи рахує] */
export function useQuote(q) {
  const { biz, rev } = useApp(), [s, set] = useState({}), n = useRef(0), k = q && JSON.stringify(q);
  useEffect(() => { const id = ++n.current; if (!k) return set({}); set(o => ({ ...o, busy: true })); const t = setTimeout(() => rpc('stay_quote', { p_business_id: biz.id, p: JSON.parse(k) }).then(r => id === n.current && set({ r }), e => id === n.current && set({ e })), 180); return () => clearTimeout(t); }, [k, rev]);
  return [s.r, s.e, !!s.busy];
}
/** Сауна чи чан під час проживання: день, година, тривалість. hours = [{unit_id, start, duration_min}] */
/** Що можна додати до проживання саме в цьому будиночку: безкоштовне без запису й чуже не пропонуємо */
export const addable = (cfg, unit) => hourly(cfg).filter(x => !isSole(x) && !['cabin', 'flat', 'bed', 'bunk', 'dome', 'tent'].includes(x.kind) && x.access !== 'free' && x.id !== unit && !(unit && x.for_units?.length && !x.for_units.includes(unit)));
/** Те, що стоїть біля цього будиночка й уже в його ціні */
export const Within = ({ cfg, unit }) => hourly(cfg).filter(x => isSole(x) && x.for_units[0] === unit).map(x => <div key={x.id} class="sy-u" style="margin-bottom:8px"><UnitPic u={x} s={44} /><span class="grow"><span class="t2 cut">{x.name}</span><span class="sm dim">Уже входить у ціну, бронювати не треба</span></span><Icon n="check" s={20} /></div>);
const WHAT = { tub: ['чан', 'час у чані'], sauna: ['сауну', 'час у сауні'], pool: ['басейн', 'час у басейні'], gazebo: ['альтанку', 'час в альтанці'], hall: ['зал', 'час у залі'], court: ['корт', 'час на корті'], studio: ['студію', 'час у студії'] };
/** «Додати час у чані», «Додати чан чи сауну» */
const addText = us => { const k = [...new Set(us.map(u => u.kind))]; return k.length > 3 || k.some(x => !WHAT[x]) ? us.length === 1 ? `Додати: ${us[0].name}` : 'Додати щось погодинно' : k.length === 1 ? `Додати ${WHAT[k[0]][us.every(isWhole) ? 0 : 1]}` : `Додати ${k.map(x => WHAT[x][0]).join(', ').replace(/, ([^,]*)$/, ' чи $1')}`; };
const hourText = h => h.whole ? 'На все проживання' : `${dm(h.start)} о ${time(h.start)}, ${dur(h.duration_min)}`;
export function HourAdd({ hours, from, to, pack, left, onChange, visit_id, unit, guests = 1, start, win }) {
  const { biz, cfg, today } = useApp(), us = addable(cfg, unit), pm = pack ? packMin(pack, diffDays(from, to)) : {}, freeMin = Object.entries(pm).reduce((s, [id, m]) => s + (left?.[id] ?? m), 0), [ppl, setPpl] = useState(guests), [beds, setBeds] = useState(0), [open, set] = useState(!!start), [uid, setU] = useState(start?.unit_id || Object.keys(pm).find(id => left?.[id] !== 0) || us[0]?.id), u = us.find(x => x.id === uid) || us[0], inPack = u && Math.min(left?.[u.id] ?? pm[u.id] ?? 0, pack?.parts?.hours?.find(e => e.id === u.id)?.hours * 60 || Infinity), [len, setLen] = useState(), many = u?.shared, whole = many && u.ticket === 'day', [span, setSpan] = useState(false), two = !!u && !many && byHour(u) && daily(u), stay = !!u && !many && (two ? span : isWhole(u)), mins = len || (inPack && inPack >= (u.min_hours || 1) * 60 ? inPack : (u?.min_hours || 1) * 60), [day, setDay] = useState(start?.day || from), [l, setL] = useState(), [e, setE] = useState(), n = useRef(0), first = useRef(true), [wide_, setWide] = useState(false), days = Array.from({ length: Math.min(60, diffDays(from, to) + 1) }, (_, i) => addDays(from, i));
  useEffect(() => { if (first.current) return; const id = Object.keys(pm)[0]; if (id) setU(id); setLen(null); }, [pack?.id]); useEffect(() => { if (first.current) { first.current = false; return; } setDay(from); }, [from, to]);
  useEffect(() => { if (!open || stay) return; const k = ++n.current; setL(null); setE(null); rpc('get_free_slots', { p_business_id: biz.id, p_items: [{ service_id: u.service_id, ...(!whole && { duration_min: mins }), ...(many && { people: ppl, beds }), in_stay: true }], p_from: day, p_to: day }).then(r => k === n.current && setL(r), x => k === n.current && setE(x)); }, [open, uid, mins, day, ppl, beds, stay]);
  if (!u) return null;
  const add = x => { onChange([...hours, { unit_id: u.id, start: x.local_start.slice(0, 16), duration_min: whole ? Math.round((Date.parse(x.ends_at) - Date.parse(x.starts_at)) / 6e4) : mins, ...(many && { people: ppl, beds }) }]); set(false); }, clash = x => hours.some(h => h.unit_id === u.id && !h.whole && h.start < addMin(x.local_start, mins) && addMin(h.start, h.duration_min) > x.local_start.slice(0, 16));
  const cur = cfg.business.currency, end = x => addMin(x.local_start, whole ? 0 : mins), out = x => !!win && !whole && (day === from && time(x.local_start) < win[0] || day === to && (end(x).slice(0, 10) > day || time(end(x)) > win[1])), fits = (l || []).filter(x => !clash(x)), shown = wide_ ? fits : fits.filter(x => !out(x)), hid = fits.length - shown.length;
  return <>{hours.map((h, i) => <div key={i} class="sy-u" style="margin-bottom:8px"><UnitPic s={44} u={us.find(x => x.id === h.unit_id) || u} /><span class="grow"><span class="t2 cut">{us.find(x => x.id === h.unit_id)?.name || h.unit}</span><span class="sm dim">{hourText(h)}{h.people > 0 && `, ${cnt(h.people, 'людина', 'людини', 'людей')}`}{h.beds > 0 && `, ${cnt(h.beds, 'лежак', 'лежаки', 'лежаків')}`}</span></span><Round icon="x" s={18} label="Прибрати" onClick={() => onChange(hours.filter((_, k) => k !== i))} /></div>)}
    {!open ? <button type="button" class="sy-add" onClick={() => set(true)}><Icon n="plus" s={20} />{freeMin > 0 ? `Обрати час, ${dur(freeMin)} у пакеті` : hours.length ? 'Додати ще' : addText(us)}</button> : <div class="card col g12" style="margin-top:8px">{us.length > 1 && <div class="scroll-x">{us.map(x => <button type="button" class="chip sy-chip" key={x.id} aria-pressed={x.id === u.id} onClick={() => { setU(x.id); setLen(null); }}>{x.name}{(left?.[x.id] ?? pm[x.id]) > 0 && `, ${dur(left?.[x.id] ?? pm[x.id])} у пакеті`}</button>)}</div>}
      {two && <Segmented label="На скільки" value={span} options={[[false, 'На години'], [true, 'На всі дні']]} onChange={setSpan} />}{stay ? <div class="row g12"><span class="grow"><b class="t2" style="display:block">На все проживання</b><span class="sm dim">{range(from, to)}, {u.guest_free ? 'входить у ціну' : `${money(dayPrice(u), cur)} за добу`}</span></span><Btn size="s" disabled={hours.some(h => h.unit_id === u.id)} onClick={() => { onChange([...hours, { unit_id: u.id, whole: true }]); set(false); }}>{hours.some(h => h.unit_id === u.id) ? 'Додано' : 'Додати'}</Btn></div> : <>
      <div class="scroll-x">{days.filter(d => d >= today).map(d => <button type="button" class="chip sy-chip" key={d} aria-pressed={d === day} onClick={() => setDay(d)}>{dm(d)}</button>)}</div>
      {many && <><Count label="Скільки людей" value={ppl} min={1} max={u.crowd || 500} onChange={setPpl} />{u.loungers > 0 && <Count label="Лежаки" sub={u.lounger_price ? `${money(u.lounger_price)} за кожен` : undefined} value={beds} max={u.loungers} onChange={setBeds} />}</>}{!whole && <Lens value={mins} min={(u.min_hours || 1) * 60} max={(u.max_hours || 12) * 60} price={x => u.guest_free ? 0 : hourPrice(u) * x / 60 * (many ? ppl : 1) + (many ? beds * (u.lounger_price || 0) : 0)} cur={cur} onChange={setLen} />}
      {e ? <p class="sm dim">Не вдалося отримати вільні години. {say(e)}</p> : !l ? <div class="sk" style="height:44px" /> : <div class="times">{shown.map(x => <button type="button" class="tbtn" key={x.starts_at} onClick={() => add(x)}>{whole ? 'Весь день' : time(x.local_start)}</button>)}{!shown.length && <p class="sm dim" style="grid-column:1/-1">{hid ? 'Поки гості тут, вільних годин цього дня немає.' : 'На цей день вільних годин немає.'}</p>}{hid > 0 && <button type="button" class="b-lnk" style="grid-column:1/-1;justify-self:start" onClick={() => setWide(true)}>Показати години {day === from && day !== to ? `до заселення о ${win[0]}` : `після виселення о ${win[1]}`}</button>}</div>}</>}
      <Btn kind="sec" size="s" onClick={() => set(false)}>Не додавати</Btn></div>}</>;
}
/** Додаткове, що підходить: для цього житла, для обраної сауни чи чана або для того, що тут безкоштовно. Так само рахує база */
export const goodsOf = (cfg, unit, hours, had = {}) => (cfg.business.addons || []).filter(a => (a.active || had[a.id]) && (!a.unit_ids.length || a.unit_ids.includes(unit) || unitsOf(cfg).some(h => h.by === 'hour' && a.unit_ids.includes(h.id) && (hours.some(x => x.unit_id === h.id) || (h.guest_free || h.access === 'free') && (!h.for_units?.length || h.for_units.includes(unit))))));
/** Послуги майстрів разом із проживанням: масаж, прогулянка. list = [{id, qty}] «час узгодите на місці» або [{id, start}] на обраний час */
export const svcOf = cfg => { const mine = new Set(unitsOf(cfg).map(u => u.service_id)); return cfg.services.filter(s => s.active && s.needs_staff && !mine.has(s.id) && !cfg.business.classes?.[s.id]); };
export function SvcAdd({ list, from, to, onChange }) {
  const { cfg } = useApp(), [pick, set] = useState(null), cur = cfg.business.currency, all = svcOf(cfg), had = list.filter(x => !all.some(s => s.id === x.id)), qty = s => list.find(x => x.id === s.id && !x.start)?.qty || 0;
  return <div class="card sy-cs">{all.map(s => <div key={s.id}><Count label={s.name} sub={`${s.stay_free ? 'Входить у ціну' : money(s.price, cur)}, час на місці`} value={qty(s)} max={20} onChange={n => onChange([...list.filter(x => x.id !== s.id || x.start), ...(n ? [{ id: s.id, qty: n }] : [])])} />
    {list.filter(x => x.id === s.id && x.start).map(x => <div class="row g8 sv-at" key={x.start}><Icon n="clock" s={18} /><span class="grow sm">{dm(x.start)} о {time(x.start)}</span><Round icon="x" s={18} label={`Прибрати: ${s.name}`} onClick={() => onChange(list.filter(y => y !== x))} /></div>)}
    {pick === s.id ? <SvcTime s={s} from={from} to={to} had={list} onPick={start => { onChange([...list, { id: s.id, start }]); set(null); }} onClose={() => set(null)} /> : <button type="button" class="b-lnk" style="padding:0 0 10px" onClick={() => set(s.id)}>Записати на певний час</button>}</div>)}
    {had.map(x => <p class="sm dim" key={x.id} style="padding:8px 0">{x.name || 'Послуга з архіву'}: лишається в бронюванні</p>)}</div>;
}
function SvcTime({ s, from, to, had, onPick, onClose }) {
  const { biz, today } = useApp(), days = Array.from({ length: Math.min(60, diffDays(from, to) + 1) }, (_, i) => addDays(from, i)).filter(d => d >= today), [day, setDay] = useState(days[0]), [l, setL] = useState(), [e, setE] = useState(), n = useRef(0);
  useEffect(() => { if (!day) return; const k = ++n.current; setL(null); setE(null); rpc('get_free_slots', { p_business_id: biz.id, p_items: [{ service_id: s.id, in_stay: true }], p_from: day, p_to: day }).then(r => k === n.current && setL(r), x => k === n.current && setE(x)); }, [day]);
  return <div class="col g12" style="padding:4px 0 14px"><div class="scroll-x">{days.map(d => <button type="button" class="chip sy-chip" key={d} aria-pressed={d === day} onClick={() => setDay(d)}>{dm(d)}</button>)}</div>
    {e ? <p class="sm dim">Не вдалося отримати вільний час. {say(e)}</p> : !l ? <div class="sk" style="height:44px" /> : <div class="times">{l.filter(x => !had.some(h => h.id === s.id && h.start === x.local_start.slice(0, 16))).map(x => <button type="button" class="tbtn" key={x.starts_at} onClick={() => onPick(x.local_start.slice(0, 16))}>{time(x.local_start)}</button>)}{!l.length && <p class="sm dim" style="grid-column:1/-1">На цей день вільного часу немає.</p>}</div>}
    <Btn kind="sec" size="s" onClick={onClose}>Не додавати</Btn></div>;
}
const addMin = (l, m) => new Date(Date.parse(l.slice(0, 16) + ':00Z') + m * 6e4).toISOString().slice(0, 16);
