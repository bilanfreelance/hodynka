// Список очікування: хто чекає на вільний час і кого вже можна записати.
import './wait.css';
import { useRef, useState } from 'preact/hooks';
import { rpc } from '../../shared/api.js'; import { bookingUrl } from '../../shared/config.js';
import { addDays, cnt, diffDays, dm, full, relDay, time } from '../../shared/dates.js'; import { PhoneField, phoneHint, phoneNorm } from '../../shared/phone.jsx';
import { Btn, Empty, Field, Icon, Round, Segmented, Sheet, Skeleton, cx, tint, toast, useLoad } from '../../shared/ui.jsx';
import { Screen } from '../frame.jsx'; import { useApp } from '../store.jsx';
import { AddBtn, DatePick, Fail, Sec, Switch, attempt, days, withCfg } from '../biz/lib.jsx'; import { Ava, SmsSheet, flexible, tel } from '../day/util.jsx';

const PART = { any: 'будь-коли', morning: 'ранок', day: 'день', evening: 'вечір' }, hours = l => l.map(time).join(', ');
const near = (d, today) => Math.abs(diffDays(today, d)) <= 1 ? relDay(d, today).toLowerCase() : dm(d);
/** Найближчий день із вільним часом і його години */
const firstDay = w => { const d = w.free[0]?.slice(0, 10); return d ? { d, l: w.free.filter(x => x.startsWith(d)) } : null; };

function Waitlist({ a }) {
  const b = a.cfg.business, [d, e, reload, setD] = useLoad(() => rpc('app_waitlist', { p_business_id: b.id }), [b.id, a.rev]), [add, setAdd] = useState(false), [sms, setSms] = useState(), [on, flip] = useState(b.waitlist_on), busy = useRef(false);
  const toggle = async v => { flip(v); if (!await attempt(async () => { await rpc('save_business', { p_business_id: b.id, p: { waitlist_on: v } }); await a.reload(); }, v ? 'Список очікування увімкнено' : 'Список очікування вимкнено')) flip(!v); };
  const book = async w => {
    if (busy.current) return; busy.current = true;
    try {
      // Нова людина: спершу картка клієнта, щоб запис одразу мав її контакти
      const id = w.client_id || (await attempt(() => rpc('save_client', { p_business_id: b.id, p_client: { name: w.name, phone: w.phone || null, email: w.email || null } }))).id; if (!id) return;
      const f = firstDay(w), len = Object.fromEntries(w.items.filter(i => i.duration_min).map(i => [i.service_id, i.duration_min]));
      a.go('new', { client: { id, name: w.name, phone: w.phone }, serviceIds: w.items.map(i => i.service_id), staffId: w.staff_id, date: f?.d || (w.from > a.today ? w.from : a.today), time: f?.l.length === 1 ? time(f.l[0]) : undefined, len });
    } finally { busy.current = false; }
  };
  const remove = async w => { if (!await attempt(() => rpc('remove_wait', { p_id: w.id }))) return; setD({ ...d, total: d.total - 1, items: d.items.filter(x => x.id !== w.id) }); toast('Прибрано з листа', ['Повернути', async () => { await attempt(() => rpc('remove_wait', { p_id: w.id, p_back: true })); reload(); }]); };
  const text = w => { const f = firstDay(w); return `Вітаємо! Це ${b.name}. ${f ? `Звільнився час на «${w.services}»: ${near(f.d, a.today)}${/\d/.test(near(f.d, a.today)) ? '' : `, ${dm(f.d)}`}, ${hours(f.l.slice(0, 4))}. Записати вас?` : `Ви чекаєте на «${w.services}». Напишіть, будь ласка, коли вам зручно.`}${f && b.online_enabled ? ` Можна й самостійно: ${bookingUrl(b.slug)}` : ''}`; };
  const now = d?.items.filter(w => w.free_n > 0) || [], later = d?.items.filter(w => !w.free_n) || [], plus = <AddBtn soft aria-label="Додати в чергу" onClick={() => setAdd(true)} />, card = w => <Wait key={w.id} {...{ w, a, book, remove }} sms={() => setSms(w)} />;
  return <Screen back title="Список очікування" class="ln">
    <div class="card" style="padding:4px 16px">{a.isAdmin ? <Switch label="Клієнти стають у чергу самі" sub={on ? 'Хто лишив пошту, отримає лист, коли звільниться час. Решті зателефонуєш ти, ми підкажемо' : 'Кому не підійшов час, той залишить контакт на сторінці запису'} checked={on} onChange={toggle} /> : <p class="b-line sm">{on ? 'Клієнти можуть самі стати в чергу на сторінці запису' : 'Черга на сторінці запису вимкнена. Увімкнути її може власник'}</p>}</div>
    {on && !b.online_enabled && <p class="b-note" style="margin-top:8px">Онлайн-запис вимкнено, тому клієнти сюди самі не потраплять. Вільний час теж доведеться шукати вручну.</p>}
    {!d ? <div style="margin-top:20px">{e ? <Fail e={e} retry={reload} /> : <Skeleton h={148} n={3} />}</div> : <>
      {!d.items.length ? <><Empty icon="hourglass" title="Ніхто не чекає" text={on ? 'Щойно хтось стане в чергу, ти побачиш його тут.' : 'Увімкни чергу для клієнтів або додай того, хто зателефонував.'}><Btn kind="card" size="s" icon="plus" onClick={() => setAdd(true)}>Додати людину</Btn></Empty></> : <>
        {now.length > 0 && <><Sec right={plus}>Є вільний час</Sec><div class="wl">{now.map(card)}</div></>}
        {later.length > 0 && <><Sec right={!now.length && plus}>{now.length ? 'Ще чекають' : `${cnt(later.length, 'людина чекає', 'людини чекають', 'людей чекає')}`}</Sec><div class="wl">{later.map(card)}</div></>}</>}</>}
    {add && <AddWait a={a} onClose={() => setAdd(false)} onDone={m => { setAdd(false); toast(m ? 'Ця людина вже чекала, дні обʼєднано' : 'Додано до листа'); reload(); }} />}
    {sms && <SmsSheet phone={sms.phone} name={sms.name} text={text(sms)} onClose={() => setSms(null)} />}
  </Screen>;
}

function Wait({ w, a, book, remove, sms }) {
  const f = firstDay(w), st = a.cfg.staff.find(s => s.id === w.staff_id), more = f ? w.free_n - f.l.length : 0, i = parseInt(w.id.slice(0, 2), 16) % 3;
  return <article class="wl-c" aria-label={w.name}>
    <div class="row g12" style="align-items:flex-start"><Ava name={w.name} t={tint(i)} /><div class="grow"><h3 class="t2" style="overflow-wrap:anywhere">{w.name}</h3><p class="sm dim" style="overflow-wrap:anywhere;margin-top:2px">{w.services}{st && `, ${st.name}`}</p></div><Round icon="x" s={18} label={`Прибрати: ${w.name}`} onClick={() => remove(w)} style="background:none;margin:-6px -8px 0 0" /></div>
    <p class="wl-w"><Icon n="calendar" s={18} />{days(w.from, w.to)}, {PART[w.part]}</p>
    {f && <div class="wl-f"><span class="xs">Є вільний час</span><span class="t2">{full(f.d)}: {hours(f.l.slice(0, 4))}{more > 0 || f.l.length > 4 ? ' та інші' : ''}</span></div>}
    {!w.watched && <p class="xs dim">Для цієї послуги немає онлайн-запису, тому перевіряй календар вручну</p>}
    {w.told && <p class="xs dim">{w.via === 'mail' ? 'Лист надіслано' : 'Тобі підказали'} {near(w.told.slice(0, 10), a.today)} о {time(w.told)}</p>}
    <div class="row g8"><Btn size="s" kind={f ? 'pri' : 'sec'} class="grow" onClick={() => book(w)}>Записати</Btn>{w.phone ? <><Round icon="phone" label="Подзвонити" href={tel(w.phone)} style="background:var(--mut)" /><Round icon="chat" label="Написати SMS" onClick={sms} style="background:var(--mut)" /></> : <Round icon="mail" label="Написати на пошту" href={'mailto:' + encodeURIComponent(w.email)} style="background:var(--mut)" />}</div>
  </article>;
}

/** Додати того, хто зателефонував */
function AddWait({ a, onClose, onDone }) {
  const { cfg, today } = a, live = cfg.services.filter(s => s.active), [name, sN] = useState(''), [phone, sP] = useState(''), [email, sE] = useState(''), [svc, setSvc] = useState(live.length === 1 ? [live[0].id] : []), [staff, setStaff] = useState(''), [from, setFrom] = useState(today), [to, setTo] = useState(addDays(today, 6)), [cal, setCal] = useState(false), [half, setHalf] = useState(false), [part, setPart] = useState('any'), [all, setAll] = useState(false), [bad, setBad] = useState({}), busy = useRef(false);
  const picked = svc.map(id => live.find(s => s.id === id)), ppl = picked.filter(s => s.needs_staff), can = ppl.length ? cfg.staff.filter(x => x.active && ppl.every(s => (x.service_ids || []).includes(s.id))) : [], who = can.some(x => x.id === staff) ? staff : '', shown = all || live.length <= 8 ? live : live.filter((s, i) => i < 8 || svc.includes(s.id));
  const pick = d => { if (!half || d < from) { setFrom(d); setTo(d); setHalf(true); } else { setTo(d > addDays(from, 13) ? addDays(from, 13) : d); setHalf(false); setCal(false); } };
  const save = async () => {
    const ph = phone.trim() ? phoneNorm(phone) : null, b = { svc: !svc.length && 'Обери хоча б одну послугу', name: !name.trim() && 'Впиши імʼя', phone: phone.trim() && !ph ? phoneHint(phone) : !phone.trim() && !email.trim() && 'Потрібен телефон або пошта', email: email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) && 'Перевір адресу' };
    setBad(b); if (b.svc || b.name || b.phone || b.email) { setTimeout(() => document.querySelector('.sheet .bad, .sheet .bad-t')?.scrollIntoView({ block: 'center' }), 0); return; } if (busy.current) return; busy.current = true;
    const r = await attempt(() => rpc('save_wait', { p_business_id: cfg.business.id, p: { name: name.trim(), phone: ph, email: email.trim() || null, from, to, part, items: picked.map(s => ({ service_id: s.id, ...(who && s.needs_staff ? { staff_ids: [who] } : {}), ...(flexible(s) ? { duration_min: s.min_duration_min } : {}) })) } })); busy.current = false; if (r) onDone(r.merged);
  };
  return <Sheet title="Додати в чергу" sub="Наприклад, людина зателефонувала, а часу немає" onClose={onClose} footer={<Btn class="grow" onClick={save}>Додати</Btn>}><div class="col g8">
    <Field label="Імʼя" value={name} onInput={sN} error={bad.name} maxLength={120} autocomplete="off" />
    <PhoneField value={phone} onInput={sP} error={bad.phone} auto="off" />
    <Field label="Пошта, туди прийде лист про вільний час" type="email" inputmode="email" value={email} onInput={sE} error={bad.email} autocomplete="off" />
    <h3 class="t2" style="margin:12px 4px 0">На яку послугу</h3>
    <div class="b-chips">{shown.map(s => <button type="button" key={s.id} class="chip wl-s" aria-pressed={svc.includes(s.id)} onClick={() => { setBad({ ...bad, svc: null }); setSvc(x => x.includes(s.id) ? x.filter(y => y !== s.id) : [...x, s.id]); }}>{svc.includes(s.id) && <Icon n="check" s={16} w={2.2} />}<span class="cut">{s.name}</span></button>)}{shown.length < live.length && <button type="button" class="chip" onClick={() => setAll(true)}>Ще {live.length - shown.length}<Icon n="down" s={16} /></button>}</div>
    {bad.svc && <p class="bad-t" role="alert">{bad.svc}</p>}
    {can.length > 1 && <Field label="Майстер" as="select" value={who} onInput={setStaff}><option value="">Будь-хто</option>{can.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</Field>}
    <h3 class="t2" style="margin:12px 4px 0">Коли зручно</h3>
    <button type="button" class="wl-d" aria-expanded={cal} onClick={() => { setCal(!cal); setHalf(false); }}><Icon n="calendar" /><span class="grow t2">{days(from, to)}</span><Icon n="down" s={18} class="b-chev" /></button>
    {cal && <><DatePick from={from} to={to} today={today} min={today} max={addDays(today, cfg.business.max_advance_days || 90)} onPick={pick} /><p class="sm dim" style="padding:0 4px">{half ? 'Тепер обери останній день, не більше двох тижнів' : 'Обери перший день'}</p></>}
    <Segmented label="Частина дня" value={part} options={[['any', 'Будь-коли'], ['morning', 'Ранок'], ['day', 'День'], ['evening', 'Вечір']]} onChange={setPart} />
  </div></Sheet>;
}
export const SCREENS = { waitlist: withCfg('Список очікування', Waitlist, { can: a => a.isDesk }) };

/** На екрані «Сьогодні»: є вільний час для когось із черги */
export const WaitHint = () => { const a = useApp(); return a.isDesk && a.cfg?.business.waitlist_on ? <Hint a={a} /> : null; };
function Hint({ a }) {
  const [d] = useLoad(() => rpc('wait_hint', { p_business_id: a.cfg.business.id }).catch(() => null), [a.cfg.business.id, a.rev]);
  if (!d?.n || !d.first) return null;
  const x = d.first;
  return <button type="button" class="wl-h" onClick={() => a.go('waitlist')}><span class="av"><Icon n="hourglass" s={20} /></span><span class="grow"><span class="t2" style="display:block">{d.n === 1 ? 'Звільнився час для клієнта' : `Є час для ${d.n} клієнтів із черги`}</span><span class="sm cut" style="display:block;margin-top:2px">{((s => s[0].toUpperCase() + s.slice(1))(near(x.local.slice(0, 10), a.today)))} о {time(x.local)}, {x.name}</span></span><Icon n="next" s={18} /></button>;
}
