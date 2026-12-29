import { coverClass, isPhoto, photoUrl } from '../shared/photo.jsx';
import { useEffect, useState } from 'preact/hooks';
import { rpc, getSession, store } from '../shared/api.js';
import { Btn, Empty, Icon, Lily, Round, Skeleton, cx, toast } from '../shared/ui.jsx';
import { addDays, cnt, dm, full, mins, money, dur as len, nowIn, time } from '../shared/dates.js';
import { nb, AFTER, BASE, bookUrl, call, copy, EMBED, endLocal, errVy, FRAMED, gcal, go, href, levelName, mapUrl, onDay, outside, range, span, remember, forget, saved, saveIcs, useBiz, useData, useSlots, visitUrl } from './lib.js';
import { Clock, Fail, Head, Hero, TimePick, countdown, useNow, Who } from './parts.jsx';
import { seo } from './seo.js'; import { Row, Total } from './lines.jsx'; import { CardDue } from './extra/carddue.jsx'; import { OwnContacts } from './contacts.jsx'; import { Field2 } from './parts.jsx'; import { mailErr } from './lib.js'; import { ICONS } from '../shared/icons.js'; import { pieces } from '../shared/piece.js'; import { Cheer } from './cheer.jsx'; import { cheerDone } from './show.jsx'; import { kindIcon } from '../shared/kinds.js';
import { Split, splitText } from './extra/split.jsx'; import { PayGate, PayGone, payLine, usePay } from './extra/pay.jsx'; import { ReviewCard } from './extra/review.jsx'; import { Again } from './extra/again.jsx'; import { StayMore } from './qr/more.jsx'; import { VisitPlus } from './extra/plus.jsx'; import { routeUrl } from '../shared/map.jsx'; import { useStay } from './stay/load.jsx'; import { ClassMove, seatsT } from './classes.jsx';

let moveTo = null, fresh = null; export const setFresh = v => { fresh = v; };
export const rows = (v, biz) => { const m = new Map(); v.items.forEach(i => { const st = i.resources.filter(r => r.kind === 'staff'), rm = i.resources.filter(r => r.kind === 'room').map(r => r.name).join(', '); (st.length ? st : [{ id: rm || 'x', name: rm || v.business, room: true }]).forEach(s => { const x = m.get(s.id) || { ...s, rooms: new Set(), what: [] }; if (rm && !s.room) x.rooms.add(rm); x.what.push(i.service); m.set(s.id, x); }); }); return [...m.values()].map(x => { const k = biz?.staff?.findIndex(y => y.id === x.id) ?? -1; return { ...x, i: Math.max(0, k), photo: biz?.staff?.[k]?.photo, sub: [levelName(biz?.staff?.[k]), [...x.rooms].join(', ').replace(/^./, c => c.toLowerCase())].filter(Boolean).join(', ') || (m.size > 1 ? x.what.join(', ') : '') }; }); };
/** Ті самі послуги для «Записатися знову» */
export const againUrl = (v, biz) => v.class_session_id ? bookUrl(v.slug) + '&c=1' : v.stay ? bookUrl(v.slug) + '&u=' + v.stay.unit_id : bookUrl(v.slug, v.items.map(i => { const s = biz?.services?.find(x => x.id === i.service_id); return { id: i.service_id, min: s && range(s) ? Math.round((Date.parse(i.ends_at) - Date.parse(i.starts_at)) / 60000) : 0 }; }), (() => { const st = [...new Set(v.items.flatMap(i => i.resources).filter(r => r.kind === 'staff').map(r => r.id))]; return st.length === 1 ? st[0] : null; })());

/** Знижка, абонемент, передоплата і скільки лишилося. Звичайний запис цього не показує */
export function Pay({ v, token }) {
  const [m, set] = useState(), c = v.covered || 0, d = v.discount || 0, p = v.prepaid || 0, k = v.settled ? v.total - p : v.taken || 0, due = Math.max(0, v.total - p - k), s = x => money(x, v.currency);
  useEffect(() => { if (!c) return set(null); let on = true; call('get_visit_money', { p_visit_id: v.visit_id, ...(token ? { p_token: token } : {}) }).then(r => on && set(r), () => {}); return () => { on = false; }; }, [v.visit_id, c, token]);
  if (!(c || d || p || k)) return null;
  const uses = m?.covered === c ? m.uses : [], has = k => uses.some(u => u.kind === k), by = has('visits') && has('money') ? 'абонементом і сертифікатом' : has('visits') ? 'абонементом' : has('money') ? 'сертифікатом' : '';
  const ln = (t, sub, x, k) => <div key={k} style="display:flex;justify-content:space-between;gap:14px;padding-top:8px"><span>{t}{sub && <span class="sm dim" style="display:block">{sub}</span>}</span><span style="white-space:nowrap">−{s(x)}</span></div>;
  return <div class="r" style="display:block;padding-top:6px">{d > 0 && ln('Знижка', null, d, 'd')}{c > 0 && (uses.length ? uses.map((u, i) => ln(u.kind === 'visits' ? 'Абонемент' : 'Сертифікат', u.kind === 'visits' ? `${u.name}, лишилося ${u.left}` : `лишилося ${s(u.left)}`, u.amount, i)) : ln('Уже сплачено', null, c, 'c'))}{p > 0 && ln('Сплачено онлайн', null, p, 'p')}{k > 0 && ln('Сплачено на місці', null, k, 'k')}
    <div class="t2" style="display:flex;justify-content:space-between;gap:14px;padding-top:12px">{due > 0 ? <><span>{v.pay_until ? 'Разом до сплати' : Date.parse(v.ends_at) < Date.now() ? 'Решта на місці' : 'До сплати на місці'}</span><span style="white-space:nowrap">{s(due)}</span></> : <span class="row g8"><Icon n="check" s={18} />{c > 0 ? `Оплачено ${p > 0 ? '' : by}`.trim() : k > 0 ? 'Усе сплачено' : p > 0 ? 'Оплачено онлайн' : 'Платити не потрібно'}</span>}</div></div>;
}
export function Details({ v, biz, token }) {
  const unit = i => biz?.units?.find(u => u.service_id === i.service_id), all = v.total + (v.discount || 0) + (v.covered || 0), fees = v.place?.fees || {}, clean = v.place?.cleaning || 0, many = v.items.length > 1 || clean > 0 || v.items.some(i => i.extras?.length), sub = !(v.discount || v.covered || v.prepaid || v.taken) && payLine(v);
  const exact = many && v.items.reduce((a, i) => a + (i.price ?? NaN), 0) === all, hm = t => nowIn(biz?.tz, new Date(t)).slice(11);   // ціни рядків лише тоді, коли вони сходяться із сумою
  const who = rows(v, biz).filter(w => !(w.room && (w.name === v.business || v.place || v.items.length === 1 && v.items[0].service === w.name)));   // будиночок чи чан уже є в переліку нижче
  const ppl = v.client_comment?.match(/^Прийдуть \d+: [^.]*\.? ?/), said = ppl ? v.client_comment.slice(ppl[0].length) : v.client_comment, adds = v.items.flatMap(i => i.extras || []), addSum = i => (i.extras || []).reduce((a, x) => a + (x.sum || 0), 0);
  const own = i => i.price - (fees[i.item_id] || 0) - addSum(i), inPk = i => own(i) === 0 && adds.some(x => x.kind === 'package');
  const line = i => <Row key={i.item_id} soft={inPk(i)} icon={unit(i) ? kindIcon(unit(i)) : v.place ? kindIcon(v.place.kind) : v.class_session_id ? 'users' : 'sparkle'} name={v.course?.name || i.service} price={exact ? inPk(i) ? 'у пакеті' : money(own(i), v.currency) : ''}
    sub={[many && i.ends_at && `${hm(i.starts_at)}–${hm(i.ends_at)}, ${len(Math.round((Date.parse(i.ends_at) - Date.parse(i.starts_at)) / 60000))}`, i.people > 0 && cnt(i.people, 'людина', 'людини', 'людей'), i.beds > 0 && cnt(i.beds, 'лежак', 'лежаки', 'лежаків'), v.seats > 1 && seatsT(v.seats)].filter(Boolean).join(', ')} />;
  // У занятті майстер належить заняттю, а не запису: беремо його з розкладу закладу
  const lead = v.class_session_id && (v.course ? biz?.classes?.courses?.find(c => c.name === v.course.name) : biz?.classes?.sessions?.find(s => s.id === v.class_session_id))?.staff, at = lead ? biz.staff.findIndex(m => m.name === lead) : -1;
  return <section class="det" aria-label="Деталі запису"><p class="sm dim">{full(v.local_start)}</p><p class="hr">{time(v.local_start)}–{endLocal(v)}</p>
    {lead && <div class="r"><Who name={lead} photo={biz.staff[at]?.photo} sub={biz.staff[at]?.title || 'Веде заняття'} i={Math.max(at, 0)} /></div>}
    {who.map(w => <div class="r" key={w.id}>{w.room ? <><Icon n="door" style="color:var(--ink2);flex:none" /><span>{w.name}</span></> : <Who name={w.name} photo={w.photo} sub={w.sub} i={w.i} />}</div>)}
    <div class="r ils"><ul>{v.items.map(line)}{adds.map((x, k) => <Row key={'x' + k} icon={x.kind === 'package' ? 'gift' : ICONS[x.icon] ? x.icon : x.kind === 'included' ? 'check' : 'plus'} name={x.t} sub={x.kind === 'package' ? null : x.piece ? pieces(x.n, x.piece) : x.n > 1 ? `× ${x.n}` : null} soft={x.kind === 'included'} price={x.kind === 'included' ? 'у пакеті' : money(x.sum, v.currency)} />)}{clean > 0 && <Row icon="broom" name="Прибирання" price={exact ? money(clean, v.currency) : ''} />}</ul><Total sub={sub}>{money(all, v.currency)}</Total></div>
    {v.course && <div class="r" style="display:block"><div class="t2" style="margin-bottom:4px">Заняття курсу</div><ol class="cl-ds" style="padding:0">{v.course.lessons.map(l => <li key={l.local_start} class={l.status === 'cancelled' ? 'off' : undefined}><span>{full(l.local_start)}</span><b class="t2">{time(l.local_start)}</b></li>)}</ol></div>}
    <Pay v={v} token={token} />
    {v.place && v.items.length > 1 && exact && <Split text={splitText({ title: `${v.business}, ${full(v.local_start)}`, rows: [...v.items.map(i => [`${i.service}, ${hm(i.starts_at)}`, own(i)]), ...adds.filter(x => x.sum > 0).map(x => [x.t, x.sum]), ...(clean > 0 ? [['Прибирання', clean]] : [])], all, got: v.total, cur: v.currency })} />}
    {v.address && <a class="r" href={biz?.extra?.point ? routeUrl(biz.extra.point) : mapUrl(v.business, v.address)} target="_blank" rel="noopener"><Icon n="pin" style="color:var(--ink2);flex:none" /><span class="grow"><span class="t2" style="display:block">{v.business}</span><span class="dim">{v.address}</span></span><Icon n="arrow" s={18} /></a>}
    {ppl && <div class="r"><Icon n="users" style="color:var(--ink2);flex:none" /><span style="overflow-wrap:anywhere">{ppl[0].replace(/\. ?$/, '')}</span></div>}
    {said && <div class="r"><Icon n="chat" style="color:var(--ink2);flex:none" /><span style="overflow-wrap:anywhere">{said}</span></div>}
    <Own v={v} />
    {biz?.tz && <div style="padding-bottom:14px"><Clock tz={biz.tz} at={v.starts_at} /></div>}
  </section>;
}
const skin = biz => biz ? coverClass(biz.cover) : '', shot = biz => biz && isPhoto(biz.cover) && photoUrl(biz.cover);
const Cal = ({ v, url }) => <Btn class="full" icon="calendar" onClick={() => { saveIcs(v, url); toast('Відкрийте збережений файл, щоб додати візит'); }}>Додати в календар</Btn>;
/** Черга на заняття: чим повідомити, коли зʼявиться місце. Без пошти зателефонує заклад */
function Queue({ v, token, set }) {
  const [m, setM] = useState(''), [bad, setBad] = useState(''), [busy, wait] = useState(false), save = async () => { const e = mailErr(m); if (e) return setBad(e); wait(true); try { set(await call('visit_mail', { p_visit_id: v.visit_id, p_token: token, p_email: m.trim() })); toast('Напишемо, щойно зʼявиться місце'); } catch (x) { setBad(errVy(x)); } wait(false); };
  return <section class="q-n" aria-label="Черга"><h2 class="t1">Поки що місць немає</h2><p class="p">{v.mail ? 'Щойно хтось відмовиться, ми запишемо вас і надішлемо листа. Робити нічого не треба.' : 'Щойно хтось відмовиться, ми запишемо вас, а заклад зателефонує.'}</p>
    {!v.mail && token && <form onSubmit={e => { e.preventDefault(); save(); }} noValidate><Field2 id="qmail" label="Або залиште пошту, і ми напишемо" type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" value={m} onInput={x => { setBad(''); setM(x); }} error={bad} /><Btn class="m full" busy={busy} onClick={save}>Повідомити листом</Btn></form>}</section>;
}
/** Свої контакти закладу лише для тих, хто забронював: охорона вночі, адміністратор */
const Own = ({ v }) => v.contacts?.length > 0 && <div class="r own" style="display:block"><p class="sm dim">Контакти для вас</p><OwnContacts list={v.contacts} /></div>;
/** Передоплата на картку для послуг: в оренді її показує памʼятка про заїзд */
function CardNote({ v, token, tz }) { const [c, set] = useState(null); useEffect(() => { let on = true; const f = () => call('stay_info', { p_visit_id: v.visit_id, ...(token ? { p_token: token } : {}) }).then(d => on && set(d.card), () => {}); f(); return () => { on = false; }; }, [v.visit_id, v.version, v.status]); return c ? <CardDue c={c} cur={v.currency} v={v} token={token} tz={tz} /> : null; }
const Links = ({ v, url }) => <div style="display:flex;justify-content:center;flex-wrap:wrap;margin-top:8px"><a class="quiet" href={gcal(v)} target="_blank" rel="noopener">У Google Календар</a>{url && <button type="button" class="quiet" onClick={async () => toast(await copy(url) ? 'Посилання на запис скопійовано' : 'Не вдалося скопіювати')}><Icon n="link" s={18} />Копіювати посилання</button>}</div>;

/** «2–7 січня» або «4 січня о 10:00» */
const whenText = v => v.stay ? span(v.stay.from, v.stay.to) : `${dm(v.local_start)} о ${time(v.local_start)}`;
export const waitText = v => v.status === 'waitlisted' ? 'Ви в черзі' : `Вас чекають ${whenText(v)}`;
/** «Вас чекають 2–7 січня»: дата одразу в заголовку */
const waitTitle = v => <>Вас чекають<br />{whenText(v)}</>;
/** Що саме заброньовано, під назвою закладу */
const what = v => v.stay ? [v.stay.unit, ...(v.stay.party || []).filter(x => x.status !== 'cancelled').map(x => x.unit)].map(nb).join(', ') : v.course?.name || v.items.map(i => i.service).join(', ');
/** На чужому сайті великої анімації немає: лише сповіщення згори */
const Yay = ({ v }) => EMBED === 'inline' && v.status !== 'waitlisted' && <Cheer title="Заброньовано" text={waitText(v)} />;
const holdTitle = pay => pay.s?.state === 'pending' ? <>Чекаємо<br />на банк</> : <>Лишилося<br />сплатити</>;
/** Успіх усередині віджета: керування лише в новій вкладці, щоб чужий сайт не міг підсунути кнопку «Скасувати» */
export function Done({ visit, token, biz, again }) {
  const [v, setV] = useState(visit), url = token && visitUrl(v.visit_id, token), pay = usePay(v, token, async () => { try { setV(await call('get_booking', { p_visit_id: v.visit_id, p_token: token })); } catch { /* спитаємо ще раз за мить */ } });
  const { K, Arrival, Spot } = useKit(v, biz), Det = K?.Details || Details;
  if (v.status === 'cancelled') return <div class={cx('lay s4', skin(biz))}><div class="main"><div class="body"><PayGone s={pay.s} phone={biz?.phone} /></div><div class="bar"><Btn class="full" onClick={again}>Записатися знову</Btn></div></div></div>;
  if (v.pay_until) return <div class={cx('lay s4', skin(biz))}><div class="side"><Hero class="done" live photo={shot(biz)} title={holdTitle(pay)} lily={{ turn: 0 }} sub={null} /></div><div class="main"><div class="body"><PayGate v={v} token={token} pay={pay} /><Det v={v} biz={biz} /></div></div></div>;
  return <div class={cx('lay s4', skin(biz))}><Yay v={v} /><div class="side"><Hero class="done" live photo={shot(biz)} title={v.status === 'waitlisted' ? <>Ви<br />в черзі</> : waitTitle(v)} lily={v.status === 'waitlisted' ? { open: 4 } : { check: true }} sub={null} foot={<p translate="no">{v.business}<br />{what(v)}</p>} /></div><div class="main"><div class="body"><VisitPlus v={v} biz={biz} token={token} only head={<Det v={v} biz={biz} />} />{Arrival && <Arrival v={v} biz={biz} token={token} />}{v.status === 'waitlisted' ? <Queue v={v} token={token} set={r => setV({ ...v, ...r })} /> : <Links v={v} url={url} />}<div style="display:flex;justify-content:center"><button type="button" class="quiet" onClick={again}><Icon n="plus" s={18} />{K || v.place ? 'Забронювати ще' : 'Записатися ще'}</button></div></div>
    <div class="bar">{v.status !== 'waitlisted' && <Cal v={v} url={url} />}{url && <a class="btn sec m full" style="margin-top:8px" href={url} {...outside}>{K ? 'Змінити' : 'Перенести'} чи скасувати<Icon n="arrow" s={18} /></a>}</div></div></div>;
}

const NotFound = ({ text }) => <div class="lay" style="justify-content:center"><Empty icon="calendar" title="Запис не знайдено" text={text || 'Перевірте, чи посилання скопійоване повністю.'}><a class="btn sec" {...href(BASE + '#me')}>Мої записи</a></Empty></div>;
export const BadLink = () => { useEffect(() => seo({ title: 'Запис не знайдено' }), []); return <NotFound />; };

/** Проживання: деталі, памʼятку й зміну дат малює частина оренди. K = null: звичайний запис; wait: ще вантажиться. Окремому запису в сауну потрібна лише памʼятка */
function useKit(v, biz) { const hour = !v?.stay && !!v && biz?.units?.some(u => v.items.some(i => i.service_id === u.service_id)), m = useStay(!!v?.stay || !!hour); return { K: v?.stay && m?.StayVisit || null, wait: !!v?.stay && m === undefined, Arrival: m?.StayVisit?.Arrival, Spot: m?.StayVisit?.Spot, Goods: m?.StayVisit?.Goods }; }

/** Керування записом: за посиланням (token) або через кабінет (token = null) */
export function Visit({ id, token, move, yes }) {
  const mine = token || null, key = 'v.' + id, home = token ? null : BASE + '#me';
  const [flash] = useState(() => { const f = fresh && fresh.visit_id === id ? fresh : null; fresh = null; return f; });
  const { d: v0, e, off, reload, set } = useData(key, () => call('get_booking', { p_visit_id: id, ...(mine ? { p_token: mine } : {}) })), v = v0 || flash;
  const { d: biz } = useBiz(v?.slug), [mode, setMode] = useState(() => { const m = move || moveTo === id; moveTo = null; return m ? 'move' : ''; }), [who, setWho] = useState(null), [bloom, setBloom] = useState(flash ? 'new' : ''), [claimed, setClaimed] = useState(() => !!saved().find(x => x.v === id)?.claimed), now = useNow(biz?.tz);
  useEffect(() => { seo({ title: v ? `Ваш запис: ${v.business}` : 'Ваш запис' }); }, [v?.business]);
  // «Так, буду» з листа-нагадування: заклад одразу бачить позначку біля запису
  useEffect(() => { if (!yes) return; history.replaceState(null, '', visitUrl(id, token)); call('visit_yes', { p_visit_id: id, p_token: token }).then(r => { set({ ...r, yes: true }); reload(); toast('Дякуємо! Заклад знає, що ви будете'); }, x => { if (x.code !== 'WRONG_STATUS') toast(errVy(x)); }); }, []);
  useEffect(() => { if (v0 && token) remember(v0, token); }, [v0?.version, v0?.status, token]);
  const pay = usePay(v, mine, x => { if (x.status !== 'cancelled') { setBloom('new'); cheerDone('Заброньовано!', waitText({ ...v, ...x }), biz?.cover); } reload(); });
  const { K, wait, Arrival, Spot, Goods } = useKit(v, biz), Det = K?.Details || Details, Mov = K?.Change || (v?.class_session_id ? ClassMove : Move), course = !!v?.course, queue = v?.status === 'waitlisted', when = v && (K ? K.when(v) : `${full(v.local_start)}, ${time(v.local_start)}`);
  if (e && !v) return e.code === 'NOT_FOUND' ? <NotFound text={token ? undefined : 'Можливо, ви увійшли з іншою поштою.'} /> : e.code === 'LOGIN_REQUIRED' ? <NotFound text="Увійдіть у кабінет, щоб побачити цей запис." /> : <div class="lay" style="justify-content:center"><Fail e={e} retry={reload} /></div>;
  if (!v || wait) return <div class="lay s4" aria-busy="true"><div class="side"><div class="sk hero done" style="background:var(--mut)" /></div><div class="main"><div class="body" style="padding-top:8px"><Skeleton h={320} n={1} /></div></div></div>;

  const services = v.slug ? bookUrl(v.slug) : BASE, back = home ? ['До моїх записів', () => go(home)] : ['До послуг закладу', () => go(services)], phone = biz?.phone;
  const past = Date.parse(v.ends_at) < Date.now() || ['completed', 'no_show'].includes(v.status), started = Date.parse(v.starts_at) <= Date.now(), asked = v.status === 'cancel_requested', late = Date.now() > Date.parse(v.change_until || v.starts_at) || asked;
  const after = r => { set({ ...v, ...r }); if (token) remember({ ...v, ...r }, token); };
  const cancel = async () => {
    try { const r = await call('cancel_booking', { p_visit_id: id, ...(mine ? { p_token: mine } : {}) }); setMode(''); after({ status: r.status }); setBloom(''); window.scrollTo(0, 0); }
    catch (x) { toast(errVy(x)); if (['WRONG_STATUS', 'VERSION_CONFLICT', 'TOO_LATE'].includes(x.code)) { setMode(''); reload(); } }
  };
  // Кілька обʼєктів одним бронюванням: можна скасувати цей або всі одразу
  const mates = K && v.stay.party?.filter(x => ['confirmed', 'cancel_requested'].includes(x.status)) || [], cancelAll = async () => {
    try { for (const x of mates) await call('cancel_booking', { p_visit_id: x.visit_id, ...(mine ? { p_token: mine } : {}) }); } catch (x) { toast(errVy(x)); setMode(''); return reload(); } await cancel(); };
  const dropItem = async i => { try { const r = await call('visit_drop_item', { p_visit_id: id, p_item_id: i.item_id, p_token: mine }); setMode(''); set({ ...v, ...r }); reload(); toast(`«${i.service}» прибрано`); window.scrollTo(0, 0); } catch (x) { toast(errVy(x)); setMode(''); reload(); } };
  const claim = async () => {
    const enter = () => { remember(v, token); store.set(AFTER, { v: id, t: Date.now() }); go(BASE + '#me'); };
    if (!getSession()) return enter();
    try { await rpc('claim_booking', { p_manage_token: token }); remember(v, token, { claimed: true }); setClaimed(true); toast('Запис уже у вашому кабінеті'); }
    catch (x) { if (x.code === 'LOGIN_REQUIRED') return enter(); toast(errVy(x)); }
  };

  if (v.status === 'cancelled') return <div class="lay s5"><div class="side"><Hero class="gone" live title={pay.s?.state === 'expired' ? <>Час на оплату<br />минув</> : K ? K.title.gone : v.place ? <>Бронювання<br />скасовано</> : <>Запис<br />скасовано</>} sub={null} back={back} lily={{ core: 'var(--blu)' }} foot={<p style="font-size:17px;line-height:25px">{when}.{pay.s?.state !== 'gone_paid' && <><br />{K ? 'Ці дати знову вільні.' : v.class_session_id ? 'Ваше місце знову вільне.' : 'Цей час знову вільний.'}</>}</p>} /></div>
    <div class="main"><div class="body"><Top back={back} /><PayGone s={pay.s} phone={phone} /><div class="only-d"><Det v={v} biz={biz} /></div></div><div class="bar"><a class="btn pri full" {...href(againUrl(v, biz))}>{K || v.place ? 'Забронювати знову' : 'Записатися знову'}</a></div></div></div>;
  if (mode === 'move' && !late && !past) return <Mov v={v} biz={biz} token={mine} now={now} close={() => setMode('')} moved={r => { set({ ...v, ...r, change_until: null }); reload(); setMode(''); setBloom('moved'); window.scrollTo(0, 0); }} stale={reload} />;

  const hold = !!v.pay_until && !past, drop = async () => { try { await call('prepay_drop', { p_visit_id: id, ...(mine ? { p_token: mine } : {}) }); after({ status: 'cancelled', pay_until: null }); window.scrollTo(0, 0); } catch (x) { toast(errVy(x)); reload(); } };
  const soon = !past && countdown(v.stay ? `${v.stay.from}T${v.stay.check_in}` : v.local_start, now, !!v.stay);
  const title = hold && !asked ? holdTitle(pay) : bloom === 'moved' ? K ? K.title.moved : v.place ? <>Бронювання<br />перенесено</> : <>Запис<br />перенесено</> : past ? K ? K.title.past : <>Візит<br />завершено</> : asked ? <>Запит<br />надіслано</> : v.status === 'waitlisted' ? <>Ви<br />в черзі</> : waitTitle(v);
  return <div class={cx('lay s4', !past && skin(biz))}>{bloom === 'new' && !past && !asked && !hold && <Yay v={v} />}<div class="side"><Hero key={bloom} photo={!past && shot(biz)} class={cx('done', past && 'pass')} live={!!bloom} title={title} back={back} pill={off ? 'Немає інтернету, показуємо збережене' : soon && !asked && !hold && v.status === 'confirmed' ? soon.text : null} lily={past ? { front: 'var(--line)', core: 'var(--line)' } : soon && !bloom && !asked ? { open: soon.open } : queue ? { open: 4 } : { check: !asked && !hold, bloom: bloom === 'moved' }} foot={<p translate="no">{v.business}<br />{what(v)}</p>} /></div>
    <div class="main"><div class="body"><Top back={back} />
      <PayGate v={v} token={mine} pay={pay} drop={drop} />{past && <><ReviewCard v={v} biz={biz} token={mine} reload={reload} />{K ? !biz?.missing && <section class="ag" aria-label="Забронювати знову"><h2 class="h2">Забронювати знову</h2><p class="sm dim" style="margin:4px 0 14px">Те саме, лишиться обрати дати</p><a class="btn pri full" {...href(againUrl(v, biz))}>Обрати дати</a></section> : v.class_session_id ? <a class="btn pri full" style="margin-top:16px" {...href(againUrl(v, biz))}>Обрати наступне заняття</a> : <Again v={v} biz={biz} />}</>}
      {queue && !past && <Queue v={v} token={mine} set={r => { set({ ...v, ...r }); }} />}
      {K && !past && !asked && !hold && v.stay.state === 'booked' && v.stay.from <= now.slice(0, 10) && <div class="q-n here"><h2 class="t1">Уже на місці?</h2><p class="p">Торкніться, і заклад одразу побачить, що ви приїхали.</p><Btn class="m dark full" onClick={async () => { try { const r = await call('guest_here', { p_visit_id: id, ...(mine ? { p_token: mine } : {}) }); for (const x of mates.filter(m => m.from === v.stay.from)) await call('guest_here', { p_visit_id: x.visit_id, ...(mine ? { p_token: mine } : {}) }).catch(() => {}); set({ ...v, ...r }); reload(); toast('Вітаємо! Заклад уже знає'); } catch (x) { toast(errVy(x)); reload(); } }}><Icon n="check" s={20} />Ми приїхали</Btn></div>}
      {v.yes && !past && !asked && !hold && !queue && <p class="note" style="margin-bottom:12px;background:var(--lem);color:var(--ti)"><Icon n="check" s={20} /><span>Ви підтвердили, що будете. Заклад це бачить.</span></p>}
      <VisitPlus v={v} biz={biz} token={mine} only={hold || asked} head={<><Det v={v} biz={biz} token={mine} />{!past && !asked && !hold && !queue && <Links v={v} url={token && visitUrl(id, token)} />}</>}>
        {!v.stay && !queue && !past && !asked && !hold && biz?.more?.card && !biz.units?.some(u => v.items.some(i => i.service_id === u.service_id)) && <CardNote v={v} token={mine} tz={biz.tz} />}
        {Arrival && !asked && !hold && <Arrival v={v} biz={biz} token={mine} over={past} />}
        {K && !past && !hold && !asked && <>{mates.length > 0 && <div class="st-w"><p class="t2">Замовити для</p><div class="st-wc">{[{ visit_id: id, unit: v.stay.unit }, ...mates].map(x => <button type="button" class="chip" key={x.visit_id} aria-pressed={(who || id) === x.visit_id} onClick={() => setWho(x.visit_id)}>{x.unit}</button>)}</div></div>}<StayMore key={who || id} id={who || id} token={mine} changed={() => { reload(); window.dispatchEvent(new Event('hdk:party')); }} biz={biz} Goods={Goods} /></>}
        {Spot && !past && !hold && !asked && <Spot v={v} biz={biz} />}</VisitPlus>
      {token && !past && !hold && (claimed ? getSession() && <a class="row-b" style="margin-top:8px;background:var(--blu2);color:var(--ink)" {...href(BASE + '#me')}><Icon n="check" /><span class="grow t2">Запис у вашому кабінеті</span><Icon n="next" s={20} /></a> : <Btn kind="card" class="full" style="margin-top:8px;justify-content:flex-start;height:64px;border-radius:20px;padding:0 16px" onClick={claim}><Icon n="user" /><span class="grow">Зберегти в мій кабінет</span><Icon n="next" s={20} /></Btn>)}
      {!past && <div style="display:flex;justify-content:center;margin-top:8px"><a class="quiet" {...href(services)}><Icon n="plus" s={18} />{K || v.place ? 'Забронювати ще' : 'Записатися ще'}</a></div>}
      {!past && !hold && mode !== 'ask' && <div class="vt">{late ? <><p class="sm dim" role={asked ? 'status' : undefined} style="margin:12px auto;text-align:center;max-width:340px">{asked ? 'Запит надіслано. Заклад підтвердить скасування' : started ? K ? 'Проживання вже почалося' : 'Візит уже почався' : `Онлайн змінити ${K || v.place ? 'бронювання вже' : 'запис уже'} не можна, тому скасування підтверджує заклад`}</p><div class={phone && !asked && !started ? 'two w' : ''}>{phone && <a class="btn sec m" href={'tel:' + phone}><Icon n="phone" s={20} />Подзвонити</a>}{!asked && !started && <Btn kind="sec" class="m red full" style="padding:0 8px" onClick={cancel}>Попросити скасувати</Btn>}</div></>
        : <>{!queue && v.change_until && <p class="sm dim" style="margin:10px auto 0;text-align:center">{until(v, biz, course)}</p>}<div class={course || queue ? '' : 'two'} style="margin-top:8px">{!course && !queue && <Btn kind="sec" class="m" disabled={off} onClick={() => { if (mates.length && mode !== 'which') return setMode('which'); setMode('move'); window.scrollTo(0, 0); }}>{K ? mates.length ? 'Змінити…' : 'Змінити' : v.class_session_id ? 'Інша дата' : 'Перенести'}</Btn>}<Btn kind="sec" class="m red full" disabled={off} onClick={() => setMode('ask')}>{queue ? 'Вийти з черги' : K || v.place ? 'Скасувати' : course ? 'Скасувати курс' : 'Скасувати запис'}</Btn></div></>}</div>}
    </div>
    {!past && !hold && (mode === 'ask' || !queue) && <div class="bar">{mode === 'which' ? <div role="dialog" aria-label="Що змінити?" class="in"><h2 class="t1" style="margin:2px 4px 12px">Що змінити?</h2><div class="col g8" style="max-height:46vh;overflow:auto">{[{ visit_id: id, unit: v.stay.unit }, ...mates].map(x => <Btn key={x.visit_id} kind="sec" class="m full" onClick={() => { if (x.visit_id === id) { setMode('move'); window.scrollTo(0, 0); } else { moveTo = x.visit_id; go(mine ? visitUrl(x.visit_id, mine) : BASE + '#me/' + x.visit_id); } }}>{x.unit}</Btn>)}</div><Btn class="m full" style="margin-top:8px" onClick={() => setMode('')}>Залишити як є</Btn></div> : mode === 'ask' ? <div role="alertdialog" aria-label={K || v.place ? 'Скасувати бронювання?' : 'Скасувати запис?'} class="in"><h2 class="t1" style="margin:2px 4px 0">{K || v.place ? 'Скасувати бронювання?' : 'Скасувати запис?'}</h2><p class="p dim" style="margin:4px 4px 16px">{when}. {K ? 'Ці дати одразу стануть вільними для інших.' : v.class_session_id ? queue ? '' : 'Ваше місце одразу стане вільним для інших.' : 'Цей час одразу стане вільним для інших.'}{course && ' Скасуються всі заняття курсу.'}{v.prepaid > 0 && ` Ви сплатили ${money(v.prepaid, v.currency)} онлайн: про повернення домовтеся із закладом.`}</p>{v.items.length > 1 && <div class="col g8" style="margin-bottom:12px"><p class="sm dim" style="padding:0 4px">Або прибрати лише одне, решта лишиться:</p>{v.items.map(i => <Btn key={i.item_id} kind="sec" class="m full" icon="x" onClick={() => dropItem(i)}>{i.service}</Btn>)}</div>}{mates.length > 0 && <p class="sm dim" style="margin:-8px 4px 14px">Разом заброньовано ще: {mates.map(x => x.unit).join(', ')}.</p>}<div class="two"><Btn kind="sec" class="m" onClick={() => setMode('')}>Залишити</Btn><Btn class="m kill" onClick={cancel}>{mates.length ? `Лише ${v.stay.unit}` : 'Так, скасувати'}</Btn></div>{mates.length > 0 && <Btn kind="sec" class="m red full" style="margin-top:8px" onClick={cancelAll}>Скасувати все бронювання</Btn>}</div>
      : <Cal v={v} url={token && visitUrl(id, token)} />}</div>}</div></div>;
}
/** «Змінити чи скасувати самостійно можна до 27 грудня, 14:00» */
const until = (v, biz, course) => { const l = nowIn(biz?.tz, new Date(v.change_until)); return `${course ? 'Скасувати' : 'Змінити чи скасувати'} самостійно можна до ${dm(l)}, ${l.slice(11, 16)}`; };
const Top = ({ back }) => <div class="only-d" style="margin-bottom:12px"><button type="button" class="quiet" style="padding-left:0" onClick={back[1]}><Icon n="back" s={18} />{back[0]}</button></div>;

function Move({ v, biz, token, now, close, moved, stale }) {
  const today = now.slice(0, 10), last = addDays(today, biz?.max_advance_days || 90), [day, setDay] = useState(v.local_start.slice(0, 10) >= today ? v.local_start.slice(0, 10) : null), [slot, setSlot] = useState(null), [note, setNote] = useState('');
  const sl = useSlots(biz ? { p_business_id: biz.id, p_items: [], p_visit_id: v.visit_id, ...(token ? { p_token: token } : {}) } : null, today, last), same = slot && Date.parse(slot.at) === Date.parse(v.starts_at), who = rows(v, biz).filter(w => !w.room);
  const save = async () => {
    if (same) return close();
    try { moved(await call('reschedule_booking', { p_visit_id: v.visit_id, p_new_start: slot.at, p_expected_version: v.version, ...(token ? { p_token: token } : {}) })); sl.dropAll(); }
    catch (e) { if (['WRONG_STATUS', 'TOO_LATE'].includes(e.code)) { toast(errVy(e)); close(); return stale(); } if (e.code === 'VERSION_CONFLICT') stale(); else if (e.code !== 'OFFLINE') { setSlot(null); sl.dropAll(); } setNote(errVy(e) + (e.code === 'OFFLINE' || e.code === 'VERSION_CONFLICT' ? '.' : '. Оберіть, будь ласка, інший. Ваш запис лишається на місці.')); window.scrollTo(0, 0); }
  };
  return <div class="lay s2"><div class="side"><Hero title={v.business} sub={v.address} foot={<div style="border-top:1px solid var(--card);padding-top:16px;font-size:15px;line-height:22px" class="w5"><div class="sm" style="color:var(--ti2);margin-bottom:6px">Зараз ви записані</div>{full(v.local_start)}, {time(v.local_start)}<br />{v.items.map(i => i.service).join(', ')}</div>} /></div>
    <div class="main"><Head back={close} title="Новий час" focus /><div class="body go">
      {note ? <p class="note warn" role="alert" style="margin-bottom:16px"><Icon n="clock" s={20} /><span>{note}</span></p> : <p class="note" style="margin-bottom:16px"><span>Зараз ви записані на {onDay(v.local_start)}, {time(v.local_start)}. Цей час звільниться, щойно ви підтвердите новий.</span></p>}
    {who.map(w => <div class="card" key={w.id} style="border-radius:20px;padding:12px 14px;margin-bottom:8px"><Who name={w.name} photo={w.photo} sub={w.sub || 'Ваш майстер'} i={w.i} /></div>)}
      {biz ? <TimePick biz={biz} sl={sl} today={today} last={last} day={day} setDay={setDay} slot={slot} setSlot={setSlot} need={len(Math.round((Date.parse(v.ends_at) - Date.parse(v.starts_at)) / 60000))} /> : <Skeleton h={76} n={3} />}
    </div>
    <div class="bar"><div class="line"><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1 cut">{slot ? `${slot.local.slice(11)}, ${money(v.total, v.currency)}` : 'Оберіть час'}</div><div class="sm dim cut" style="margin-top:2px">{slot ? same ? 'це ваш теперішній час' : full(slot.local) : v.items.map(i => i.service).join(', ')}</div></div><Btn disabled={!slot} onClick={save}>{same ? 'Залишити' : 'Перенести'}</Btn></div></div></div></div>;
}
