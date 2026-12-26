// Сторінка клієнта для закладів з орендою. Кроки: дати й гості → місце → подробиці → контакти. Погодинні місця й майстри йдуть звичайним записом (Flow)
import { SumBox, Sum$ } from '../lines.jsx'; import { kindIcon } from '../../shared/kinds.js'; import { mealAsk, mealDays } from '../../shared/meals.jsx'; import './stay.css';
import { useEffect, useMemo, useState, useRef } from 'preact/hooks';
import { Btn, Icon, Roll, Segmented, Sheet, buzz, cx, fly, toast } from '../../shared/ui.jsx'; import { coverClass } from '../../shared/photo.jsx'; import { addDays, cnt, diffDays, dm, dur as len, money, toUtc } from '../../shared/dates.js';
import { EMBED, nb, remember, span, tell, weekRows } from '../lib.js'; import { BizHero, Head, Title, useNow, useWide } from '../parts.jsx'; import { About, Contacts, Flow, Mine, settle, useContacts } from '../book.jsx'; import { Done } from '../visit.jsx';
import { FriendNote, useFriend, useHints } from '../extra/plus.jsx';
import { isOwn, isSole } from '../../shared/territory-groups.js'; import { Crowd, Fields, forStay, inPrice, nameIn, Guests, crowdSum, crowdText, isDay, rate, room, Lines, Photos, Pic, ArriveAt, arriveText, errStay, fits, nights, people, rulesOf, useAsk } from './kit.jsx';
import { Dates, DatesSheet, dropDays } from './calendar.jsx'; import { MapView, Picked, Places, hasMap, listOf, notNow } from './places.jsx'; import { Services, onlyDay, svcAsk, svcKey } from './extras.jsx'; import { HourSheet, Place, RulesSheet, inside, packFits } from './place.jsx'; import { Info, RootMap, TopMap } from './front.jsx'; import { Band, Chosen, Wishes, fitsWish, wishesOf } from './home.jsx'; import { TellMe } from './notify.jsx'; import { ClassPage, hasClasses } from '../classes.jsx';
export { StayVisit } from './visit.jsx';

const names = l => l.map(x => x.name).join(', '), query = () => new URLSearchParams(location.search), DATE = /^\d{4}-\d\d-\d\d$/;

export function Stay({ biz, slug, off, reload }) {
  const big = useWide('(min-width:900px)');
  // Будиночок «і подобово, і погодинно» має два рядки умов: точка на карті й фото в них спільні
  const night = useMemo(() => biz.units.filter(u => u.by === 'night'), [biz]), hour = useMemo(() => biz.units.filter(u => u.by === 'hour').map(u => { const m = u.pair && biz.units.find(x => x.id === u.pair); return m ? { ...u, map: u.map || m.map, photos: u.photos?.length ? u.photos : m.photos } : u; }), [biz]);
  // Послуги, які створило саме місце, серед звичайних не показуємо
  const own = useMemo(() => new Set(biz.units.map(u => u.service_id)), [biz]), svc = useMemo(() => biz.services.filter(s => !own.has(s.id) && !s.is_class), [biz]);
  // Де є житло, масаж це додаток до проживання; окремо на нього записуються, лише коли власник дозволив і є до кого
  const solo = useMemo(() => night.length ? svc.filter(s => s.stay_alone && (!s.needs_staff || s.staff?.length)) : svc, [svc, night]);
  // Лише для тих, хто живе, і безкоштовне без запису окремо не бронюють
  const free = useMemo(() => hour.filter(u => u.access === 'all'), [hour]);
  const kinds = [night.length && 'stay', free.length && 'hour', solo.length && 'svc', hasClasses(biz) && 'cls'].filter(Boolean), q = query(), s0 = (q.get('s') || '').split(/[~,]/)[0];
  const deep = night.some(u => u.id === q.get('u')) ? 'stay' : free.some(u => u.service_id === s0 || u.id === q.get('u')) ? 'hour' : solo.some(s => s.id === s0) ? 'svc' : q.get('c') && kinds.includes('cls') ? 'cls' : kinds.length === 1 || kinds[0] === 'stay' ? kinds[0] : null;
  const [g, setG] = useState(() => kinds.includes(history.state?.g) && !EMBED ? history.state.g : deep), [pre, setPre] = useState(() => free.find(u => u.id === q.get('u'))?.service_id || '');
  usePop(() => { if (location.hash) return; const s = history.state; if (s?.g) setG(s.g); else if (!s?.s) setG(deep); });
  const [pin, setPin] = useState(null), [inf, setInf] = useState(null), open = (k, p = '', lock = null) => { setPre(p); setPin(lock); setG(k); if (!EMBED) history.pushState({ g: k, s: 1 }, ''); window.scrollTo(0, 0); tell('step'); };
  const back = kinds.length > 1 && !(g === 'stay' && deep === 'stay') ? () => { if (!EMBED && history.state?.g) history.back(); else { setG(deep === 'stay' ? deep : null); window.scrollTo(0, 0); tell('step'); } } : null;
  const part = useMemo(() => g === 'hour' ? { ...biz, staff: [], hours: hour.some(u => u.week) ? null : biz.hours, services: biz.services.filter(s => free.some(u => u.service_id === s.id)) } : g === 'svc' ? { ...biz, services: solo } : biz, [biz, g]);
  const of = s => hour.find(u => u.service_id === s.id), cur = biz.currency, sw = night.length > 0 && free.length > 0 && <div class="tm-sw"><Segmented label="Як бронюєте" value={g} options={[['stay', 'Подобово'], ['hour', 'Погодинно']]} onChange={k => k !== g && (k === 'stay' && deep === 'stay' && back ? back() : open(k))} /></div>;
  if (g === 'stay') return <StayFlow {...{ biz, slug, off, reload, night, hour, back, pin, sw, svc, solo }} go={open} toHour={h => open('hour', h ? h.service_id : '')} />;
  if (g === 'cls') return <ClassPage {...{ biz, slug, off, reload, back }} />;
  if (g === 'svc') return <Flow key="svc" {...{ biz: part, slug, off, reload }} kit={{ title: 'Оберіть послуги', back, pre, lead: () => null, more: () => null, fee: () => 0, plain: true }} />;
  // Погодинно на карті лишається все: чого на години не беруть, те бліде, а дотик пояснює чому
  const every = [...hour, ...night.filter(u => !u.pair)], tapH = toggle => u => { const s = u.by === 'hour' && u.access === 'all' && part.services.find(x => x.id === u.service_id); s ? toggle(s) : setInf(u); };
  if (g === 'hour') return <><Flow key="hour" {...{ biz: part, slug, off, reload }} kit={{ title: 'Що бронюєте?', sw, back: sw && deep === 'stay' ? null : back, pre, fee: s => of(s)?.cleaning || 0, icon: s => of(s) && kindIcon(of(s)), lead: s => of(s) && <Pic u={of(s)} s={52} />, hours: l => { const h = l.map(s => of(s)?.cancel_hours).filter(x => x != null); return h.length ? Math.max(...h) : null; },
    day: s => isDay(of(s) || {}), crowd: s => !!of(s)?.shared, cost: (s, min, m) => of(s)?.shared ? crowdSum(of(s), min, m) : null, rate: s => rate(of(s), cur), who: m => crowdText(m.p, m.b),
    ...(hasMap(biz, every) && (() => { const M = ({ sel, toggle }, fill) => <MapView biz={biz} mode="hour" list={every.map(u => ({ u }))} hours={[]} sel={u => u.by === 'hour' && u.service_id in sel} pick={tapH(toggle)} cur={cur} fill={fill} />; return { top: x => <TopMap biz={biz} units={free} map={M(x)} />, panel: big && (x => <><Band biz={biz} off={off} /><div class="tm-map">{M(x, true)}</div></>) }; })()),
    more: (s, on, m, setM) => { const u = of(s); return on && u && <div class="su-hm">{u.shared && <Crowd u={u} v={m} set={setM} cur={cur} />}<p class="sm">{[room(u), u.price_weekend != null && u.price_weekend !== u.price && `у вихідні ${nb(money(u.price_weekend, cur))} за годину`, u.cleaning > 0 && `прибирання ${nb(money(u.cleaning, cur))} один раз`, u.deposit > 0 && `застава ${nb(money(u.deposit, cur))} окремо`, u.guest_free && 'гостям, які тут живуть, безкоштовно', u.stay_price != null && u.stay_price !== u.price && `гостям, які тут живуть, ${nb(money(u.stay_price, cur))} за годину`, ...rulesOf(u).filter(r => !r[2] || r[0] === 'moon').map(r => r[1].toLowerCase())].filter(Boolean).join(', ')}</p>{u.week && <p class="sm">Години: {(weekRows(u.week) || []).map(r => `${r.d} ${r.t}`).join(', ')}</p>}{u.note && <p class="sm" translate="no">{u.note}</p>}<Photos u={u} /></div>; } }} />{inf && <Info biz={biz} u={inf} go={id => { setInf(null); open('stay', '', id); }} onClose={() => setInf(null)} />}</>;
  const T = ({ k, icon, tone, title, text }) => <button type="button" class="su-g" onClick={() => open(k)}><span style={{ background: `var(--${tone})` }}><Icon n={icon} s={26} /></span><span class="grow"><span class="t1" style="display:block">{title}</span><span class="sm dim clamp2">{text}</span></span><Icon n="next" s={22} /></button>;
  return <div class={cx('lay s1 st1', coverClass(biz.cover))}><div class="side"><BizHero biz={biz} off={off} /></div><div class="main"><div class="body first"><Mine slug={slug} />
    <div class="sech"><Title class="h2">Що бронюємо?</Title></div>
    {hasMap(biz, biz.units) && <RootMap {...{ biz, night, hour, open }} />}
    <div class="col g8">{night.length > 0 && <T k="stay" icon={night[0].kind === 'other' ? 'home' : night[0].kind} tone="lil" title="Оренда житла" text={names(night)} />}{hour.length > 0 && <T k="hour" icon={hour[0].kind === 'other' ? 'clock' : hour[0].kind} tone="blu" title="Погодинна оренда" text={names(hour)} />}{hasClasses(biz) && <T k="cls" icon="users" tone="lem" title="Групові заняття" text={[...new Set([...biz.classes.courses, ...biz.classes.sessions].map(x => x.name))].join(', ')} />}{solo.length > 0 && <T k="svc" icon="sparkle" tone="lem" title={biz.staff.length ? 'Послуги майстрів' : 'Послуги'} text={names(solo)} />}</div>
    <About biz={biz} /></div></div></div>;
}

/** Один слухач на весь час: якщо чіпляти його наново щоразу, «Назад» одразу після відповіді бази губиться */
function usePop(h) { const r = useRef(); r.current = h; useEffect(() => { const f = () => r.current(); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, []); }
const KEEP = 'hdk.stay.', keep = { get: id => { try { return JSON.parse(sessionStorage.getItem(KEEP + id)) || {}; } catch { return {}; } }, set: (id, v) => { try { sessionStorage.setItem(KEEP + id, JSON.stringify(v)); } catch { /* приватний режим */ } } };

function StayFlow({ biz, slug, off, reload, night, hour, back, toHour, pin, sw, svc = [], solo = [], go }) {
  const now = useNow(biz.tz), today = now.slice(0, 10), last = addDays(today, biz.max_advance_days || 90), cur = biz.currency, wide = useWide('(min-width:900px)'), big = wide, [near1, setNear1] = useState(null), [wish, setWish] = useState([]);
  const start = useMemo(() => { const q = query(), k = keep.get(biz.id), a = q.get('from') || k.from, b = q.get('to') || k.to, ok = DATE.test(a) && a >= today && a <= last, n = v => Math.min(50, Math.max(0, parseInt(v) || 0)); return { from: ok ? a : null, to: ok && DATE.test(b) && b > a && diffDays(a, b) < 91 ? b : null, g: { a: Math.max(1, n(q.get('g')) || k.g?.a || 2), k: n(q.get('k')) || k.g?.k || 0 }, uid: night.find(u => u.id === (pin || q.get('u') || k.uid))?.id, hrs: Array.isArray(k.hrs) ? k.hrs.filter(h => hour.some(x => x.id === h.unit_id)) : [], adds: k.adds || {} }; }, []);
  const [step, setStep] = useState(1), [dir, setDir] = useState('first'), [{ from, to }, setD] = useState({ from: start.from, to: start.to }), [g, setG] = useState(start.g), [uid, setUid] = useState(start.uid || (night.length === 1 ? night[0].id : null)), [lock, setLock] = useState(!!start.uid || night.length === 1);
  const [pkg, setPkg] = useState(null), [adds, setAdds] = useState(start.adds), [hrs, setHrs] = useState(start.uid || night.length === 1 ? start.hrs : []), [note, setNote] = useState(null), [done, setDone] = useState(null), [view, setView] = useState('map'), [sel, setSel] = useState(null), [hot, hov] = useState(null), [sheet, setSheet] = useState(null), [want, setWant] = useState(null), [over, setOver] = useState(null), [arrive, setArrive] = useState(null), [f, setF] = useContacts(biz), hints = useHints(biz), friend = useFriend(biz);
  const u = night.find(x => x.id === uid) || null, n = from && to ? diffDays(from, to) : 0, max = lock && u ? u.guests : Math.max(...night.map(x => x.guests)), noKids = lock && u ? u.rules?.kids === false : night.every(x => x.rules?.kids === false);
  // Кілька обʼєктів в одному бронюванні: cart = решта обраних (кожен зі своїми гостями й додатковим), а той, що на екрані, живе у звичайних станах
  const [cart, setCart] = useState([]), [jump, setJump] = useState(false), snap = () => ({ uid, g, pkg, adds, hrs }), ord = l => night.filter(x => l.some(c => c.uid === x.id)).map(x => l.find(c => c.uid === x.id)), fitG = (x, v) => { const a = Math.min(v.a, x.guests); return { a, k: x.rules?.kids === false ? 0 : Math.min(v.k, x.guests - a) }; };
  /** Чи годиться обрана година до житла x: чан сусіднього будиночка з собою не беремо */
  const fitH = (h, x) => { const y = hour.find(q => q.id === h.unit_id); return !!y && forStay(y, x); };
  /** Показати обʼєкт id; той, що був на екрані, лишається обраним (hold) */
  const load = (id, hold = !!cart.length) => { if (id === uid && !cart.some(x => x.uid === id)) return; const c = cart.find(x => x.uid === id), x = night.find(y => y.id === id), rest = cart.filter(y => y.uid !== id); if (hold && uid && uid !== id && !rest.some(y => y.uid === uid)) rest.push(snap()); setCart(rest); setUid(id); if (c || cart.length || hold) { setG(c?.g || fitG(x, g)); setPkg(c?.pkg || null); setAdds(c?.adds || {}); setHrs(c?.hrs || []); } else setHrs(l => l.filter(h => fitH(h, x))); };
  const addOne = x => { setCart(l => [...l.filter(c => c.uid !== x.id), { uid: x.id, g: fitG(x, g), pkg: null, adds: {}, hrs: [] }]); setSel(null); toast(`${x.name} додано. Оберіть ще один або натисніть «Далі»`); }, dropOne = id => { setCart(l => l.filter(c => c.uid !== id)); setSel(null); };
  // Зазирнули в «Погодинно» й повернулися: будиночок і все обране на місці
  useEffect(() => { if (!done) keep.set(biz.id, { from, to, g, ...(lock && uid && { uid, hrs, adds }) }); }, [from, to, g, uid, lock, hrs, adds, done]);
  // На карті й у списку всі обрані рівні: той, що був відкритий, теж іде до решти
  useEffect(() => { if (step < 3 && cart.length && uid && !lock) { setCart(l => l.some(c => c.uid === uid) ? l : [...l, snap()]); setUid(null); setPkg(null); setAdds({}); setHrs([]); } }, [step]);
  useEffect(() => { if (g.a + g.k > max || noKids && g.k) setG({ ...g, a: Math.min(g.a, max), k: noKids ? 0 : Math.max(0, Math.min(g.k, max - Math.min(g.a, max))) }); }, [max, noKids]);

  // Пакет, додаткове й години, що не годяться до нового місця чи дат, просто не беремо; повернуть дати, і вони повернуться
  const w = { from, to, today, ci: u?.check_in, co: u?.check_out }, pack = u && (biz.packages || []).find(k => k.id === pkg && packFits(k, u, n)) || null, live = n ? hrs.filter(h => inside(h, w)) : [];
  const askOf = c => { const x = night.find(y => y.id === c.uid), k = (biz.packages || []).find(y => y.id === c.pkg && packFits(y, x, n)) || null, z = { from, to, ci: x.check_in, co: x.check_out }; return { unit_id: x.id, from, to, guests: c.g.a + c.g.k, kids: c.g.k, addons: (biz.addons || []).filter(a => c.adds[a.id] && (!a.unit_ids.length || a.unit_ids.includes(x.id)) && !k?.addon_ids.includes(a.id)).flatMap(a => { const v = c.adds[a.id], all = c.g.a + c.g.k; if (!a.meal) return { id: a.id, qty: v }; const days = mealDays(a.meal, from, to); return days.length ? { id: a.id, ...mealAsk(days, v.on, Math.min(v.n ?? all, all)) } : []; }), services: svcAsk(biz, c.adds, t => inside(t, z)), pets: x.rules?.pets ? c.g.p || 0 : 0, package_id: k?.id || null, hours: c.hrs.filter(h => inside(h, z)) }; };
  const p = u && n ? askOf({ uid, g, pkg, adds, hrs }) : null, others = ord(cart.filter(c => c.uid !== uid)), many = others.length > 0, qs = useAsk('stay_quotes', n && many && step > 1 ? { p_business_id: biz.id, p_list: others.map(askOf) } : null, 150), qo = i => qs.d?.[i] || null, picked = new Set(others.map(c => c.uid));
  const q = useAsk('stay_quote', (step > 2 || step === 1 && lock) && p ? { p_business_id: biz.id, p } : null, 150), s = useAsk('stay_search', step < 3 && n ? { p_business_id: biz.id, p_from: from, p_to: to, p_guests: g.a + g.k } : null);
  const things = Object.values(adds).filter(Boolean).length + live.length, had = useRef(things); useEffect(() => { if (things > had.current && step !== 2) { fly(); buzz(); } had.current = things; }, [things]);
  useEffect(() => { setOver(null); }, [q.d, qs.d]);
  // Перелік щойно змінили в закладі: перечитуємо сторінку, зайве зникне саме
  useEffect(() => { if (['ADDON_UNFIT', 'PACKAGE_UNFIT', 'UNKNOWN_UNIT', 'BAD_DURATION'].includes(q.e?.code)) { reload(); setNote(errStay(q.e) + '.'); if (q.e.code === 'UNKNOWN_UNIT' && !lock) down(2); if (q.e.code === 'BAD_DURATION') setHrs([]); } }, [q.e]);
  const rest = !many ? 0 : qs.d?.length === others.length ? qs.d.reduce((s, x) => s + (x.total || 0), 0) : null, total = over ?? (q.d && rest != null ? q.d.total + rest : null), badI = many && qs.d ? qs.d.findIndex(x => !x.ok) : -1, good = q.d?.ok && q.fresh && (!many || qs.fresh && rest != null && badI < 0), all = u ? ord([...others, { uid, g }]).map(c => c.uid === uid ? { u, g, q: q.d, hrs: live } : { u: night.find(x => x.id === c.uid), g: c.g, hrs: c.hrs, q: qo(others.findIndex(o => o.uid === c.uid)) }) : [];
  // База відмовила: показуємо саме той будиночок, з яким щось не так
  useEffect(() => { if (jump && q.fresh && qs.fresh) { setJump(false); if (q.d?.ok && badI >= 0) load(others[badI].uid); } }, [jump, q.fresh, qs.fresh, q.d, qs.d]);

  const to_ = (k, b) => { setDir(b ? 'back' : 'go'); setStep(k); setSheet(null); if (!EMBED) b ? history.replaceState({ g: 'stay', s: k }, '') : history.pushState({ g: 'stay', s: k }, ''); window.scrollTo(0, 0); tell('step'); };
  const prev = step === 3 && lock ? 1 : step - 1, backTo = () => { if (!EMBED && history.state?.s === step) history.back(); else to_(prev, true); };
  /** Вниз на вже пройдений крок: саме кроком історії, щоб «Назад» потім не доводилося тиснути двічі */
  const down = k => { if (!EMBED && history.state?.s === step) history.go(k - step); else to_(k, true); };
  const limit = !n ? 1 : !u ? 2 : 4;
  usePop(() => { if (location.hash) return; const x = document.querySelector('.sheet .hd button'); if (x && step > 1) { x.click(); history.pushState({ g: 'stay', s: step }, ''); return; } const k = Math.min(history.state?.s || 1, limit), z = k === 2 && lock ? 1 : k; if (z !== step) { setDir(z < step ? 'back' : 'go'); setStep(z); setSheet(null); window.scrollTo(0, 0); } });

  const open = x => { const id = x?.id || others[0]?.uid; load(id, many); setNote(null); to_(3); }, near = (x, d) => { setD({ from: d.from, to: d.to }); setNote(null); if (x && step === 2) { load(x.id, many); to_(3); } };
  const list = listOf(s, night, g), hrsMap = hour.filter(h => h.map), map = step === 2 && hasMap(biz, biz.units);
  useEffect(() => { if (step === 2 && s.d && sel && !list.some(x => x.u.id === sel) && !hour.some(h => h.id === sel)) setSel(null); }, [s.d, step]);

  if (done) return <Done visit={done.visit} token={done.token} biz={biz} again={() => { setDone(null); setCart([]); setUid(night.length === 1 ? uid : null); setHrs([]); setAdds({}); setPkg(null); setD({ from: null, to: null }); setStep(1); }} />;
  const finish = v => { dropDays(); (v.stay?.party || []).forEach(x => remember({ ...v, visit_id: x.visit_id, status: x.status, items: [{ service: x.unit }] }, v.manage_token)); const here = settle(v, slug); setCart([]); setF(x => ({ ...x, comment: '', cert: '', agree: false })); setD({ from: null, to: null }); keep.set(biz.id, { g }); if (here) setDone({ visit: v, token: v.manage_token }); };
  /** База відмовила під час бронювання: що саме сталося, і крок, на якому це можна виправити. Контакти лишаються */
  const fail = e => {
    if (e.code === 'PRICE_CHANGED' && +e.detail > 0 || !['DATES_TAKEN', 'SLOT_TAKEN', 'MIN_NIGHTS', 'TOO_MANY_GUESTS', 'KIDS_NOT_ALLOWED', 'PETS_NOT_ALLOWED', 'TOO_SOON', 'TOO_FAR', 'PACKAGE_NIGHTS', 'OUTSIDE_STAY', 'OUTSIDE_HOURS', 'UNKNOWN_UNIT', 'ADDON_UNFIT', 'PACKAGE_UNFIT', 'BAD_DURATION'].includes(e.code)) return false;
    buzz('no'); dropDays(); q.again(); if (many) { qs.again(); setJump(true); } if (['UNKNOWN_UNIT', 'ADDON_UNFIT', 'PACKAGE_UNFIT', 'BAD_DURATION'].includes(e.code)) reload();
    setNote(e.code === 'DATES_TAKEN' ? many ? 'Поки ви заповнювали форму, один з обʼєктів забронював хтось інший. Приберіть його або оберіть інші дати: ваші контакти збережено.' : 'Поки ви заповнювали форму, ці дати забронював хтось інший. Оберіть інші: ваші контакти збережено.' : e.code === 'SLOT_TAKEN' ? 'Поки ви заповнювали форму, час на годину забронював хтось інший. Приберіть його або оберіть інший: решту збережено.' : errStay(e) + '. Виправте, будь ласка: решту збережено.');
    down(e.code === 'UNKNOWN_UNIT' && !lock ? 2 : 3); return true;
  };
  const come = from === today && arrive ? { arrive } : {}, steps = lock ? 3 : 4, num = step === 1 ? 1 : lock ? step - 1 : step, count = `${num} з ${steps}`;
  const datesSheet = sheet === 'dates' && <DatesSheet {...{ biz, unit: step === 3 ? u : null, guests: g.a + g.k, today, last, from, to }} onClose={() => setSheet(null)} onPick={(a, b) => { setD({ from: a, to: b }); setNote(null); setSheet(null); }} />;
  const guestSheet = sheet === 'guests' && <GuestSheet g={g} max={step === 3 && u ? u.guests : max} noKids={step === 3 && u ? u.rules?.kids === false : noKids} onClose={() => setSheet(null)} onPick={x => { setG(x); setNote(null); setSheet(null); }} />;
  const fields = { from, to, g, onDates: () => setSheet('dates'), onGuests: () => setSheet('guests') };
    const sum = q.d && u && total != null && all.every(x => x.q) && <Sum {...{ biz, all, uid, total, from, to, dir, now }} open={step === 4 ? 11 : 7 + Math.min(3, things)} busy={!q.fresh || many && !qs.fresh} pick={step === 3 ? id => { if (id !== uid) { setNote(null); load(id); } } : null} />;
  const tabs = many && <><p class="su-for">Обираєте для</p><div class="su-tabs" role="group" aria-label="Обрані обʼєкти">{all.map(x => <button type="button" key={x.u.id} aria-pressed={x.u.id === uid} class={x.q && !x.q.ok ? 'bad' : ''} onClick={() => { if (x.u.id !== uid) { setNote(null); load(x.u.id); } }}><Pic u={x.u} s={40} /><span><b>{x.u.name}</b><small>{!x.q ? 'Рахуємо' : x.q.ok ? money(x.q.total, cur) : 'Потрібна увага'}</small></span></button>)}</div></>;
  /** Ще один обʼєкт на ті самі дати: повертаємось до карти, обрані лишаються */
  const extra = night.length > 1 && (cart.length < 9) && <div class="su-as su-more"><button type="button" class="su-c" onClick={() => { const l = snap(); setCart(c => [...c.filter(x => x.uid !== uid), l]); setUid(null); setLock(false); setPkg(null); setAdds({}); setHrs([]); setNote(null); setSel(null); to_(2, true); }}><span class="su-ci"><Icon n="plus" s={20} /></span><span class="grow"><span class="t2" style="display:block">Додати ще один обʼєкт</span><span class="sm dim">На ті самі дати, одним бронюванням</span></span><Icon n="next" s={20} /></button></div>;
  const outOne = many && <button type="button" class="quiet red" style="display:flex;margin:12px auto 0" onClick={() => { const l = others[0], r = cart.filter(c => c.uid !== l.uid && c.uid !== uid); setCart(r); setUid(l.uid); setG(l.g); setPkg(l.pkg); setAdds(l.adds); setHrs(l.hrs); setNote(null); toast(`${u.name} прибрано з бронювання`); window.scrollTo(0, 0); }}>Прибрати «{u?.name}» з бронювання</button>;

  const mapped = hasMap(biz, biz.units), panel = big && mapped && step < 3, wishes = wishesOf(night), good1 = fitsWish(wishes, wish), hsel = hour.find(h => h.id === near1), res = lock && u ? list.find(x => x.u.id === uid)?.r : null, soon = useAsk('stay_now', mapped && !n ? { p_business_id: biz.id } : null);
  /** Торкнулися карти на першому кроці: ніч стає обраною (і календар показує її дні), погодинне відкриває картку з часом */
  const choose = x => { if (x?.id === uid && lock) return; if (uid) setCart(l => l.map(c => c.uid === uid ? snap() : c)); const c = x && cart.find(y => y.uid === x.id); if (!x) { setWant(null); setLock(night.length === 1); if (night.length > 1) setUid(null); return; } setUid(x.id); setLock(true); setPkg(c?.pkg || null); setAdds(l => c ? c.adds : l); setHrs(l => c ? c.hrs : l.filter(h => fitH(h, x))); if (c) setG(c.g); };
  const byWant = k => k && (svc.find(x => svcKey(x) === k) || hour.find(x => x.id === k)), wanted = byWant(want), host = lock ? u : null;
  const toDates = () => document.querySelector('.main .scal')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  /** Дотик на карті. Свій чан: обираємо його будиночок і одразу питаємо час, без картки посередині */
  const tap = id => {
    const x = night.find(y => y.id === id), h = hour.find(y => y.id === id); if (!id) { setWant(null); near1 ? setNear1(null) : choose(null); return; } setNote(null);
    if (x) { setNear1(null); choose(x); if (wanted && (wanted.by === 'hour' && !forStay(wanted, x))) { setWant(null); toast(`${wanted.name}: не для цього обʼєкта`); } else if (wanted && !n) { toast('Тепер оберіть дати'); toDates(); } return; }
    const own = night.find(y => isOwn(h, y)); if (!own) { setWant(null); setNear1(id); return; }
    choose(own); setNear1(null); setWant(null); if (isSole(h)) return toast(`${nameIn(h, own, hour)} входить у ціну`); if (onlyDay(h)) return;
    if (n && list.find(y => y.u.id === own.id)?.r.free) setSheet({ h }); else if (!n) { setWant(h.id); toast('Оберіть дати, і одразу зʼявиться вільний час'); toDates(); }
  };
  /** Додати чан, сауну чи послугу, лишаючись на місці: за добу одразу, з часом через віконце */
  const put = h => { if (h.by === 'hour' && onlyDay(h)) { const on = hrs.some(x => x.unit_id === h.id); setHrs(l => on ? l.filter(x => x.unit_id !== h.id) : [...l, { unit_id: h.id, whole: true }]); if (!on) toast('Додано до проживання'); setNear1(null); } else setSheet(h.by === 'hour' ? { h } : { s: h }); };
  /** Не вистачає житла чи дат: кажемо, чого саме, а щойно все є, віконце відкриється само */
  const plusH = h => {
    const k = h.by === 'hour' ? h.id : svcKey(h); if (h.by === 'hour' && host && !forStay(h, host)) return toast(`Не для «${host.name}». Оберіть інше житло`);
    if (host && n && !(res && !res.free)) return put(h); setWant(k);
    if (h.by === 'hour' && !host) setNear1(h.id); toast(host ? res && !res.free ? 'На ці дати зайнято. Оберіть інші' : 'Спершу оберіть дати' : 'Спершу оберіть, де житимете'); host ? toDates() : document.querySelector('.tm-m,.tm-map')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  useEffect(() => { if (!want || !n || step !== 1 || !host || !s.fresh || !res) return; const h = byWant(want); if (!res.free) return; setWant(null); setNear1(null); if (h && (h.by !== 'hour' || forStay(h, host))) put(h); }, [want, n, uid, lock, s.fresh, s.d]);
  /** Другий крок: чан свого будиночка додаємо так само на місці, а сам будиночок стає обраним */
  const addH = h => { const own = list.find(x => isOwn(h, x.u) && x.r.free); return own ? () => { load(own.u.id, many); setSel(own.u.id); put(h); } : null; };
  const flip = a => { if (a.meal && n && !mealDays(a.meal, from, to).length) return toast('На ці дати не подають. Оберіть інші дати'); setAdds(l => ({ ...l, [a.id]: l[a.id] ? 0 : a.meal ? {} : 1 })); };
  const MapHere = <MapView {...{ biz, cur, today, hot, hov }} fill={panel} fit={x => x.by === 'hour' || good1(x)} soon={soon.d?.free} list={n && list.length ? list : night.map(x => ({ u: x }))} hours={hour.map(x => ({ u: x }))} cart={many || cart.length ? new Set([...picked, ...(uid && !lock && step > 1 ? [uid] : [])]) : null} sel={step === 1 ? near1 || (lock ? uid : null) : sel} pick={step === 1 ? tap : setSel} />;
  const tell = (x, soft) => <TellMe key={x?.id || 'any'} {...{ biz, today, last, f, setF, soft }} u={x} from={soft ? null : from} to={soft ? null : to} guests={g.a + g.k} pick={(a, b) => { setD({ from: a, to: b }); setNote(null); }} />;
  return <div class={cx('lay stay', panel ? 'tm' : 's' + (step === 1 ? 1 : step === 4 ? 3 : 2), step === 1 && 'st1', coverClass(biz.cover))} key={panel ? 'map' : step}>
    {panel ? <><Band biz={biz} off={off} /><div class="tm-map">{MapHere}</div></> : <div class="side">{step === 4 ? sum : step === 3 && wide && sum ? sum : map && wide ? <div class="su-side">{MapHere}<p class="sm dim">Обирайте на карті або у списку</p></div> : <BizHero biz={biz} off={off} />}</div>}
    <div class="main" key={step}>
      {step === 1 && <><div class={cx('body', dir)}><Mine slug={slug} />{sw}
        {!panel && mapped && !pin && <div class="tm-m">{MapHere}</div>}
        <div class="sech" style={back && 'align-items:center'}>{back && <button type="button" class="rb" aria-label="Назад" onClick={back}><Icon n="back" /></button>}<Title class="h2 grow">Дати бронювання</Title><span class="sm dim">{count}</span></div>
        <FriendNote biz={biz} friend={friend} hints={hints} />
        <Wishes list={wishes} on={wish} set={setWish} left={night.filter(good1).length} />
        {hsel ? <Chosen {...{ biz, want: want === hsel.id }} u={hsel} host={host && forStay(hsel, host) ? host : null} all={() => { setWant(null); setNear1(null); }} add={plusH} /> : lock && u ? <Chosen {...{ biz, u, n, flip }} want={wanted && (wanted.by === 'hour' ? nameIn(wanted, u, hour) : wanted.name)} st={{ hrs: n ? live : hrs, adds }} q={n && q.fresh ? q.d : null} drop={x => setHrs(l => l.filter(y => !x.includes(y)))} r={s.fresh ? res : null} tell={tell(u)} near={d => near(null, d)} all={night.length > 1 ? () => tap(null) : null} add={plusH} /> : mapped && !from && <p class="tm-tip"><Icon n="map" s={20} /><span>Оберіть обʼєкт на карті або одразу дати.</span></p>}
        <Dates {...{ biz, unit: lock ? u : null, guests: g.a + g.k, today, last, from, to }} set={(a, b) => setD({ from: a, to: b })} />
        {!(res && !res.free) && tell(lock ? u : null, true)}
        <div class="sech"><h2 class="h2">Хто заселяється</h2></div><div class="card su-box"><Guests g={g} set={setG} max={max} noKids={noKids} more={max > 1 && !lock ? `Найбільше тут уміщується ${max}. Для більшої компанії оберіть кілька обʼєктів: гостей вкажете в кожному, а забронюєте разом.` : null} /></div>
        <Services biz={biz} list={svc} adds={adds} set={setAdds} time={plusH} classes={hasClasses(biz) && [...new Set([...biz.classes.courses, ...biz.classes.sessions].map(x => x.name))].join(', ')} go={solo.length || hasClasses(biz) ? go : null} />
        <About biz={biz} /></div>
        <div class="bar"><div class="line"><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1 cut">{n ? span(from, to) : from ? 'Оберіть виїзд' : 'Оберіть дати'}</div><div class="sm dim cut" style="margin-top:2px">{[n && nights(n), people(g.a + g.k, g.k), lock && res?.free && money(q.d?.ok ? q.d.total : res.total, cur)].filter(Boolean).join(', ')}</div></div><Btn disabled={!n || !!(lock && res && !res.free)} style="padding:0 20px 0 26px" onClick={() => { setNote(null); setWant(null); setNear1(null); if (lock && (many || cart.length)) { setCart(l => l.filter(c => c.uid !== uid)); setLock(false); } to_(lock ? 3 : 2); }}>{lock ? 'Далі' : s.fresh && n && list.some(x => x.r.free) ? `Показати вільні: ${list.filter(x => x.r.free && good1(x.u)).length}` : 'Показати вільні'}<Icon n="next" s={20} /></Btn></div></div></>}

      {step === 2 && <><Head back={backTo} title="Що вам підходить?" count={count} focus />
        <div class={cx('body', dir)}><Fields {...fields} />{note && <p class="note warn" role="alert" style="margin-bottom:12px"><Icon n="bell" s={20} /><span>{note}</span></p>}<Wishes list={wishes} on={wish} set={setWish} left={night.filter(good1).length} />
          <Places {...{ biz, s, units: night, hours: hour, g, wide, view, setView, sel, setSel, near, toHour, hov, hot, good: good1, tell, cart: picked.size ? picked : null }} nightsN={n} mapNode={MapHere} /></div>
        {s.d && <div class="bar"><Picked {...{ list, hours: hour, sel, n, cur, near, toHour, map, tell, addH }} added={live.length && sel === uid ? [...new Set(live.map(x => (h => h && nameIn(h, u, hour))(hour.find(h => h.id === x.unit_id))))].join(', ') : ''} next={open} cart={picked} add={night.length > 1 && cart.length < 10 ? addOne : null} drop={x => dropOne(x.id)} all={{ total: rest }} /></div>}</>}

      {step === 3 && u && <><Head back={backTo} title={u.name} count={count} focus />
        <div class={cx('body', dir)}><Place {...{ biz, u, q, now, note, fields, tell }} setPets={p => setG({ ...g, p })} st={{ from, to, pack, adds, pets: g.p || 0, guests: g.a + g.k, hrs: live, all: hrs, lost: hrs.length - live.length }} tabs={tabs} more={<>{extra}{outOne}</>} near={d => near(null, d)} all={many ? null : lock ? night.length > 1 ? () => { setLock(false); setNote(null); to_(2, true); } : null : backTo}
          set={x => { setNote(null); if ('pkg' in x) setPkg(x.pkg); if (x.adds) setAdds(x.adds); if (x.hrs) setHrs(x.hrs); }} openHour={put} openSvc={x => setSheet({ s: x })} svc={svc} /></div>
        <div class="bar"><div class="line"><div class="grow" aria-live="polite" aria-busy={!q.fresh} style={{ paddingLeft: '4px', opacity: q.fresh ? 1 : .55 }}><div class="su-t">{total != null ? <Roll v={total} f={x => money(x, cur)} /> : 'Рахуємо'}</div><div class="xs dim">{many ? `${cnt(all.length, 'обʼєкт', 'обʼєкти', 'обʼєктів')} разом, ${nights(n)}` : q.d ? [nights(n), q.d.lines.length > 1 && 'з усім обраним', q.d.deposit > 0 && `застава ${nb(money(q.d.deposit, cur))} окремо`].filter(Boolean).join(', ') : nights(n)}</div></div><Btn disabled={!good && !(q.d?.ok && badI >= 0)} style="padding:0 20px 0 26px" onClick={() => badI >= 0 ? (load(others[badI].uid), window.scrollTo(0, 0)) : q.d.package_min_left > 0 && pack?.hour_unit_id ? setSheet('left') : to_(4)}>Далі<Icon n="next" s={20} /></Btn></div></div></>}

      {step === 4 && u && q.d && total != null && <><Head back={backTo} label="Назад до подробиць" title="Майже готово" count={count} focus />
        <Contacts biz={biz} friend={friend} hints={hints} f={f} setF={setF} slot={{ at: toUtc(`${from}T${q.d.check_in}`, biz.tz), total, ...(many && { parts: all.map(x => x.q?.total || 0) }) }} setSlot={x => { setOver(x.total); q.again(); many && qs.again(); }} items={[]} dir={dir} finish={finish} reload={reload} drop={() => {}} ask={from === today && <ArriveAt now={now} ci={q.d.check_in} value={arrive} set={setArrive} />}
          stay={{ p: { ...p, ...come }, list: many ? ord([...others, { uid, g, pkg, adds, hrs }]).map(c => ({ ...askOf(c), ...come })) : null, fail, agree: <>Погоджуюся з <button type="button" class="lnk" onClick={e => { e.preventDefault(); setSheet('rules'); }}>правилами проживання</button> й </> }} /></>}
    </div>
    {datesSheet}{guestSheet}
    {sheet === 'rules' && u && <RulesSheet all={all} now={now} cur={cur} biz={biz} onClose={() => setSheet(null)} />}
    {(sheet?.h || sheet?.s) && u && <HourSheet key={(sheet.h || sheet.s).id} biz={biz} h={sheet.h} svc={sheet.s} w={w} picks={sheet.s ? (adds[svcKey(sheet.s)]?.t || []).filter(h => inside(h, w)) : live} taken={sheet.s ? others.flatMap(c => c.adds[svcKey(sheet.s)]?.t || []) : others.flatMap(c => c.hrs)} left={sheet.h && pack?.hour_unit_id === sheet.h.id ? q.d?.package_min_left || 0 : 0} stay={u} guests={g.a + g.k} onClose={() => setSheet(null)}
      add={x => { if (sheet.s) setAdds(l => ({ ...l, [svcKey(sheet.s)]: { t: [...(l[svcKey(sheet.s)]?.t || []), ...x].sort((a, b) => a.start < b.start ? -1 : 1) } })); else setHrs(l => [...l.filter(y => y.unit_id !== sheet.h.id || !y.whole && !x[0].whole), ...x].sort((a, b) => (a.start || '') < (b.start || '') ? -1 : 1)); setNote(null); setNear1(null); toast('Додано до проживання'); }} />}
    {sheet === 'left' && pack && <Sheet title="Час ще не обрано" onClose={() => setSheet(null)} footer={<div class="two" style="flex:1"><Btn kind="sec" class="m" style="padding:0 8px" onClick={() => to_(4)}>Обрати пізніше</Btn><Btn class="m" style="padding:0 8px" onClick={() => setSheet({ h: hour.find(h => h.id === pack.hour_unit_id) })}>Обрати час</Btn></div>}><p class="p">У ваш пакет «{pack.name}» входить «{hour.find(h => h.id === pack.hour_unit_id)?.name}» на {nb(len(q.d.package_min_left))}. Оберіть час зараз, поки він вільний, або домовтеся із закладом після бронювання.</p></Sheet>}
  </div>;
}

function GuestSheet({ g, max, noKids, onPick, onClose }) {
  const [x, set] = useState(g);
  return <Sheet title="Хто заселяється" onClose={onClose} footer={<Btn class="full" onClick={() => onPick(x)}>Готово</Btn>}><Guests g={x} set={set} max={Math.max(max, 1)} noKids={noKids} /></Sheet>;
}
const Dep = ({ sum, cur }) => sum > 0 && <p class="sm d2">Застава {money(sum, cur)} окремо. Повертають після виїзду, якщо все ціле</p>;
/** Підсумок. Кілька обʼєктів: кожен згортається в один рядок із сумою, розгорнутий той, який зараз заповнюють. pick(id): перейти до нього */
function Sum({ biz, all, uid, total, from, to, dir, busy, open, pick, now }) {
  const cur = biz.currency, one = all.length === 1, [see, setSee] = useState(uid), dep = all.reduce((s, x) => s + (x.q.deposit || 0), 0), left = all.reduce((s, x) => s + (x.q.package_min_left || 0), 0); useEffect(() => setSee(uid), [uid]);
  return <SumBox {...{ biz, dir, busy, open }} head={<><p class="sm d2">{one ? `${all[0].u.name}, ${people(all[0].g.a + all[0].g.k, all[0].g.k)}` : `${cnt(all.length, 'обʼєкт', 'обʼєкти', 'обʼєктів')} разом`}</p><p class="su-dt">{span(from, to)}</p><p class="sm d2">{nights(diffDays(from, to))}{one && `. ${arriveText(from, all[0].q.check_in, now, all[0].q.ready)}. Виїзд до ${all[0].q.check_out}`}</p></>}
    foot={<><Sum$ v={total} f={x => money(x, cur)} /><Dep sum={dep} cur={cur} />{left > 0 && <p class="sm d2">Час із пакета ({len(left)}) оберете разом із закладом</p>}</>}>
    {one ? <Lines lines={all[0].q.lines} cur={cur} all={biz.units} stay={all[0].u} hours={all[0].hrs} /> : all.map(({ u, g, q, hrs }) => { const on = see === u.id; return <div class={cx('sb-u', on && 'on')} key={u.id}><button type="button" aria-expanded={on} onClick={() => { setSee(on ? null : u.id); if (!on && pick) pick(u.id); }}><span class="grow"><b>{u.name}</b><small>{people(g.a + g.k, g.k)}</small></span><b>{money(q.total, cur)}</b><Icon n="down" s={18} /></button>{on && <div class="sb-in"><p class="sm d2">{arriveText(from, q.check_in, now, q.ready)}. Виїзд до {q.check_out}</p><Lines lines={q.lines} cur={cur} all={biz.units} stay={u} hours={hrs} /></div>}</div>; })}</SumBox>;
}
