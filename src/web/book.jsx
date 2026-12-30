import { Fragment } from 'preact'; import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { rpc, uid, getSession, sendCode, store, verifyCode } from '../shared/api.js';
import { Btn, Face, Icon, Lily, Round, Segmented, Sheet, Skeleton, buzz, cx, Empty, toast } from '../shared/ui.jsx';
import { addDays, cnt, dm, full, money, dur as len, nowIn, WDF, wd } from '../shared/dates.js';
import { able, bookUrl, call, copy, doers, durOf, EMBED, errVy, fromPrice, gcal, go, href, levelName, mailErr, nb, outside, phoneErr, phoneFull, phoneParse, range, remember, route, saveIcs, savedAll, span, tell, useBiz, useSlots, varies, visitUrl, BASE } from './lib.js';
import { Flower, Photo, coverClass, isPhoto, photoUrl } from '../shared/photo.jsx';
import { Tel } from './contacts.jsx'; import { BizHero, BizInfo, Clock, CodeBox, Fail, Field2, HowLong, Mark, Steps, Phone, StaffPick, TimePick, useNow, useWide, Who, Works } from './parts.jsx';
import { thumbUrl } from '../shared/config.js'; import { Viewer } from './parts.jsx'; import { bizSeo, seo } from './seo.js';
import { Done, setFresh } from './visit.jsx'; import { CrewRows, Row, Sum$, SumBox, human } from './lines.jsx'; import { CardAsk } from './extra/carddue.jsx'; import { Reset } from './reset.jsx'; import { wake } from './cheer.jsx'; import { cheerDone, cheerFail, cheerQuiet, cheerStart, dropOpening, useOpening } from './show.jsx'; import { waitText } from './visit.jsx';
import { WaitJoin } from './extra/wait.jsx'; import { PromoAgree } from './extra/promo.jsx'; import { PayNote, prepaySum } from './extra/pay.jsx'; import { ReviewsShow } from './extra/review.jsx';
import { StayPart } from './stay/load.jsx'; import { ClassFlow, ClassList, hasClasses, useClass } from './classes.jsx'; import { spent, warm } from './human.js'; import { cancelNote } from './lib.js'; import { EN } from './lang.js';
import { CertField, FriendNote, ReviewLinks, StepHints, WithHint, certErr, plusClient, useFriend, useHints } from './extra/plus.jsx';
import { avgText } from '../shared/stars.jsx'; import { place } from './lib.js';

let acct = false;                                  // є вхід і картка клієнта: запис одразу потрапляє в кабінет
const DRAFT = 'hdk.draft';
const draft = { get: () => { try { return JSON.parse(sessionStorage.getItem(DRAFT)) || {}; } catch { return {}; } }, set: v => { try { sessionStorage.setItem(DRAFT, JSON.stringify(v)); } catch { /* приватний режим */ } } };
/** Що обрано, живе до кінця вкладки: оновили сторінку, і все на місці. q: інше посилання починає з чистого */
const SVC = 'hdk.svc.', kept = { get: id => { try { const x = JSON.parse(sessionStorage.getItem(SVC + id)); return x?.q === location.search ? x : null; } catch { return null; } }, set: (id, v) => { try { v ? sessionStorage.setItem(SVC + id, JSON.stringify({ ...v, q: location.search })) : sessionStorage.removeItem(SVC + id); } catch { /* приватний режим */ } } };
const TIME_ERR = ['SLOT_TAKEN', 'TOO_SOON', 'TOO_FAR', 'OUTSIDE_HOURS', 'BAD_START'], SETUP_ERR = ['UNKNOWN_SERVICE', 'STAFF_CANNOT_DO_SERVICE', 'NO_SUITABLE_RESOURCE', 'BAD_DURATION', 'UNKNOWN_RESOURCE', 'RESOURCE_NOT_SUITABLE'];

export function Book({ slug }) {
  const { d: biz, e, off, reload } = useBiz(slug);
  useEffect(() => { if (!biz) return seo({ title: 'Онлайн-запис' }); if (biz.missing) return seo({ title: 'Сторінку не знайдено' }); bizSeo(biz, slug); }, [biz, slug]);
  useOpening(slug, biz); useEffect(() => { if (e && !biz) dropOpening(); }, [!!e, !biz]);
  if (e && !biz) return <div class="lay" style="justify-content:center"><Fail e={e} retry={reload} /></div>;
  if (!biz) return <div class="lay s1" aria-busy="true"><div class="side"><div class="sk hero" style="background:var(--mut)" /></div><div class="main"><div class="body" style="padding-top:72px"><Skeleton h={82} n={4} /></div></div></div>;
  if (biz.missing) return <div class="lay" style="justify-content:center"><Empty icon="search" title="Такої сторінки запису немає" text="Можливо, у посиланні помилка або заклад змінив адресу."><a class="btn sec" {...href(BASE)}>На головну Hodynka</a></Empty></div>;
  // Є місця для оренди: далі керує окрема частина src/web/stay. Онлайн вимкнено: звичайна сторінка сама про це скаже
  return <Tel.Provider value={biz.phone}>{biz.units?.length && biz.accepts_online ? <StayPart key={biz.id} biz={biz} slug={slug} off={off} reload={reload} /> : <Flow key={biz.id} biz={biz} slug={slug} off={off} reload={reload} />}</Tel.Provider>;
}

/** Записи з цього браузера, що ще попереду */
const MineRow = ({ b }) => <a class="row-b" {...(EMBED ? { href: visitUrl(b.v, b.t), ...outside } : href(visitUrl(b.v, b.t)))}><Icon n="calendar" /><span class="grow"><span class="xs" style="display:block;color:var(--ti2)">{b.stay || b.rent ? 'Ваше бронювання' : 'Ваш запис'}</span><span class="t2" style="display:block;overflow-wrap:anywhere">{b.stay ? `${span(b.stay.from, b.stay.to)}, ${b.stay.units.join(', ')}` : `${full(b.local)}, ${b.local.slice(11)}`}</span>{!b.stay && b.what && <span class="sm cut" style="display:block;color:var(--ti2)">{b.what}</span>}</span><Icon n="next" s={20} /></a>;
export const Mine = ({ slug }) => (l => l.length > 0 && <div class="col g8" style="margin-bottom:12px">{l.map(b => <MineRow b={b} key={b.v} />)}</div>)(savedAll(slug).slice(0, 3));
/** «Мої бронювання» в шапці: скільки попереду, а в вікні самі бронювання. Нічого немає: одразу кабінет */
export function MineBtn({ slug }) {
  const [open, set] = useState(false), l = savedAll(slug), me = EMBED ? { href: BASE + '#me', ...outside } : href(BASE + '#me'), t = 'Мої бронювання';
  if (!l.length) return <a class="callb bd-m" aria-label={t} title={t} {...me}><Icon n="user" s={20} /><span>{t}</span></a>;
  return <><button type="button" class="callb bd-m" aria-haspopup="dialog" aria-label={`${t}: ${l.length}`} title={t} onClick={() => set(true)}><Icon n="user" s={20} /><span>{t}</span><b class="bd-n">{l.length}</b></button>
    {open && <Sheet title={t} onClose={() => set(false)} footer={<a class="btn sec full" {...me}>Усі бронювання в кабінеті</a>}><div class="col g8">{l.map(b => <MineRow b={b} key={b.v} />)}</div></Sheet>}</>;
}
/** Низ першого кроку: роботи, відгуки, адреса, кабінет */
/** Те саме, але за кнопками: на першому кроці оренди лише бронювання */
export function AboutBar({ biz }) {
  const [open, set] = useState(null), r = biz.reviews, rev = r && (r.avg != null || r.items.length > 0) || biz.extra?.google, x = biz.extra || {}, info = place(biz) || biz.phone || x.tg || x.viber || x.insta || x.mail || x.point || x.contacts?.length || biz.hours;
  const l = [rev && ['rev', 'star', r?.avg != null ? `Відгуки ${avgText(r.avg)}` : 'Відгуки'], info && ['info', 'clock', 'Контакти'], biz.works?.length > 0 && ['works', 'image', 'Фото']].filter(Boolean); if (!l.length) return null;
  return <><div class={cx('ab-r', l.length === 1 && info && biz.phone && 'one')}>{l.map(([k, i, t]) => <button type="button" class="chip" key={k} aria-label={t} aria-haspopup="dialog" onClick={() => set(k)}>{k === 'info' && <i><Icon n="phone" s={20} /></i>}<Icon n={i} s={18} /><span>{t}</span></button>)}</div>
    {open && <Sheet title={open === 'rev' ? 'Відгуки' : open === 'info' ? 'Контакти й графік' : 'Фото'} sub={biz.name} onClose={() => set(null)}><div class="ab-s">{open === 'rev' ? <><ReviewsShow biz={biz} /><ReviewLinks biz={biz} /></> : open === 'info' ? <BizInfo biz={biz} /> : <Works biz={biz} />}</div></Sheet>}</>;
}
export const MyLink = () => <div style="display:flex;justify-content:center;margin-top:8px"><a class="quiet" {...(EMBED ? { href: BASE + '#me', ...outside } : href(BASE + '#me'))}><Icon n="user" s={18} />Мої записи</a></div>;
export const About = ({ biz }) => <><Works biz={biz} />
  <ReviewsShow biz={biz} /><ReviewLinks biz={biz} />
  <BizInfo biz={biz} />
  <MyLink /></>;
/** Запис створено: запамʼятати, сказати сайту, відкрити сторінку запису. true = лишаємося тут і показуємо Done */
export function settle(v, slug) {
  const token = v.manage_token; remember(v, token, { claimed: acct && !!getSession() });
  tell('booked', { detail: { visit_id: v.visit_id, slug, business: v.business, services: v.items.map(i => i.service), total: v.total, currency: v.currency, starts_at: v.starts_at } });
  window.scrollTo(0, 0); tell('step');
  if (EMBED || !token) return true; setFresh(v); go(BASE + `#v=${v.visit_id}.${token}`, true);
}
/** Контакти гостя: чернетка на час вкладки, а якщо є вхід, то з кабінету */
export function useContacts(biz) {
  const [f, setF] = useState(() => ({ name: '', phone: { cc: biz.currency === 'PLN' ? '48' : '380', d: '' }, email: '', by: biz.contact_required === 'email' ? 'email' : 'phone', ...draft.get(), comment: '', agree: false }));
  useEffect(() => { draft.set({ name: f.name, phone: f.phone, email: f.email, by: f.by }); }, [f.name, f.phone, f.email, f.by]);
  useEffect(() => { if (getSession()) rpc('app_me').then(m => (acct = !!m?.customer) && setF(x => ({ ...x, name: x.name || m.customer.name || '', phone: x.phone.d ? x.phone : phoneParse(m.customer.phone || '', '380') })), () => {}); }, []);
  return [f, setF];
}

/** kit (лише оренда, погодинні місця): {title, back, pre, lead(s), more(s, обрано, люди, setЛюди), fee(s), plain: звичайні послуги поруч з орендою, day(s): квиток на весь день, crowd(s): спільне місце, cost(s, хв, люди), rate(s), who(люди)} */
export function Flow({ biz, slug, off, reload, kit }) {
  const all = useMemo(() => biz.services.filter(s => !s.is_class && (s.staff.length || !biz.staff.length || !s.needs_staff)), [biz]);
  const q = useMemo(() => new URLSearchParams(location.search), []);
  const pre = useMemo(() => { const o = {}; (kit?.pre || q.get('s') || '').split(',').forEach(x => { const [id, m] = x.split('~'), s = all.find(y => y.id === id); if (s) { const r = range(s); o[id] = r ? Math.min(r.max, Math.max(r.min, +m || r.min)) : 0; } }); return o; }, []);
  const was = useMemo(() => {
    const x = !kit || kit.plain ? kept.get(biz.id) : null, t = nowIn(biz.tz).slice(0, 10), has = id => all.some(s => s.id === id); if (!x) return null;
    const picks = (x.picks || []).map(l => [].concat(l || []).filter(has)), sel = Object.fromEntries(Object.entries(x.sel || {}).filter(([id]) => has(id))), day = x.day >= t ? x.day : null, whole = x.ppl > 1 ? picks.slice(0, x.ppl).filter(l => l.length).length === x.ppl : Object.keys(sel).length > 0 && Object.keys(sel).length === Object.keys(x.sel).length, slot = whole && day && Date.parse(x.slot?.at) > Date.now() ? x.slot : null;
    return { ...x, picks, sel, day, slot, step: whole ? Math.min(EMBED ? 1 : history.state?.s || 1, slot ? 3 : 2) : 1 };
  }, []);
  // &d=РРРР-ММ-ДД: відкрити одразу цей день («Записатися знову»). Минуле й задалеке не зважаємо
  const wish = useMemo(() => { const d = q.get('d') || '', t = nowIn(biz.tz).slice(0, 10); return /^\d{4}-\d\d-\d\d$/.test(d) && addDays(d, 0) === d && d >= t && d <= addDays(t, biz.max_advance_days || 90) ? d : null; }, []), jump = !was && !!wish && biz.accepts_online && Object.keys(pre).length > 0;
  const [step, setStep] = useState(was ? was.step : jump && (!kit || kit.plain) ? 2 : 1), [dir, setDir] = useState('first'), [sel, setSel] = useState(was?.sel || pre), [want, setWho] = useState(was?.want || q.get('w') || 'any'), [day, setDay] = useState(was ? was.day : wish), [slot, setSlot] = useState(was?.slot || null), [note, setNote] = useState(null), [done, setDone] = useState(null), [find, setFind] = useState('');
  const [f, setF] = useContacts(biz), group = !kit && hasClasses(biz), [tab, setTab] = useState(group && (!all.length || (was ? was.tab === 'group' : q.get('c'))) ? 'group' : 'one'), [cls, setCls] = useClass(biz);
  // Кілька людей разом: у кожного свої послуги (picks[людина] = [послуги]). Різні люди одночасно в різних майстрів, послуги однієї одна за одною; або все по черзі
  const [ppl, setPpl] = useState(was?.ppl || 1), [picks, setPicks] = useState(was?.picks || []), [turn, setTurn] = useState(was?.turn || 0), [row, setRow] = useState(!!was?.row), [byIt, setByIt] = useState(!!was?.byIt), crew = ppl > 1, [mob, setMob] = useState({}), [ext, setExt] = useState({ adds: {}, pkg: null });
  const now = useNow(biz.tz), today = now.slice(0, 10), last = addDays(today, biz.max_advance_days || 90), hints = useHints(biz), friend = useFriend(biz);
  const hourly = !!kit && !kit.plain, own1 = i => all.filter(s => picks[i]?.includes(s.id)), duo = crew ? [...Array(ppl)].flatMap((_, g) => own1(g).map(s => ({ s, g }))) : [], went = new Set(duo.map(x => x.g)).size, list = crew ? duo.map(x => x.s) : all.filter(s => s.id in sel), ready = crew ? went === ppl : list.length > 0, staffed = list.filter(s => s.staff.length), team = biz.staff.filter(x => staffed.some(s => s.staff.includes(x.id))), solo = biz.staff.length === 1;
  const many = hourly ? list.map(s => s.name).join(', ') : cnt(list.length, 'послуга', 'послуги', 'послуг');
  const okTeam = team.filter(m => able(m, staffed)), who = crew && !row ? 'any' : want !== 'any' && okTeam.some(m => m.id === want) ? want : 'any';
  const same = list.length > 1 && (hourly || crew && !row), whole = !!list[0] && !!kit?.day?.(list[0]), mobOf = s => mob[s.id] || { p: 1, b: 0 }, items = list.map((s, i) => ({ service_id: s.id, ...(crew ? { guest: duo[i].g + 1 } : {}), ...(same && i ? { parallel: true } : {}), ...(who !== 'any' && s.staff.length ? { staff_ids: [who] } : {}), ...(range(s) && !whole ? { duration_min: sel[s.id] } : {}), ...(kit?.crowd?.(s) ? { people: mobOf(s).p, beds: mobOf(s).b } : {}) })), wrapped = kit?.plus ? kit.plus.wrap(items, ext, list) : items, plus = kit?.plus ? kit.plus.rows(ext, list, mobOf) : [];
  const args = ready ? { p_business_id: biz.id, p_items: wrapped } : null, sl = useSlots(step > 1 || hourly ? args : null, today, last);
  const chosen = who === 'any' ? null : biz.staff.find(x => x.id === who), long = l => l.reduce((a, s) => a + durOf(s, sel[s.id], chosen), 0), mins = !same ? long(list) : crew ? Math.max(...[...Array(ppl)].map((_, g) => long(own1(g)))) : Math.max(...list.map(s => long([s]))), cost = s => kit?.cost?.(s, Math.max(0, sel[s.id] - (kit.plus?.cover(ext, list, s) || 0)), mobOf(s)) ?? fromPrice(biz, s, sel[s.id]), low = list.reduce((a, s) => a + cost(s) + (kit?.fee(s) || 0), 0) + plus.reduce((a, x) => a + (x.price || 0), 0), dur = whole ? 'весь день' : len(mins), bulk = hourly ? list.filter(s => kit.crowd?.(s)).map(s => kit.who(mobOf(s))).join('; ') : '', approx = hourly ? list.some(s => kit.from?.(s)) : list.some(s => varies(biz, s));

  kit?.on?.(slot ? slot.local.slice(0, 10) : step > 1 || hourly && ready ? day : null);      // ціна години на той день, який уже обрали
  // Кроки живуть в історії браузера, тож «Назад» на телефоні повертає на крок, а не закриває сторінку. Відкриту картку спершу закриває
  const to = (n, back) => { setDir(back ? 'back' : 'go'); setStep(n); if (!back && !EMBED) history.pushState({ s: n }, ''); window.scrollTo(0, 0); tell('step'); };
  const backTo = n => { if (!EMBED && history.state?.s === step) history.back(); else to(n, true); };
  useEffect(() => { if (!jump || EMBED || hourly) return; if ((history.state?.s || 1) < 2) { history.replaceState({ s: 1 }, ''); history.pushState({ s: 2 }, ''); } else history.replaceState({ s: 2 }, ''); }, []);
  useEffect(() => { const h = () => { if (location.hash) return; const x = step > 1 && document.querySelector('.sheet .hd button'); if (x) { x.click(); history.pushState({ s: step }, ''); return; } const n = Math.min(history.state?.s || 1, ready ? 3 : 1); if (n !== step) { setDir(n < step ? 'back' : 'go'); setStep(n); window.scrollTo(0, 0); } }; window.addEventListener('popstate', h); return () => window.removeEventListener('popstate', h); });

  // Погодинна оренда у два кроки: 1 що, день і година разом, 2 контакти (step 3)
  const real = hourly ? step === 3 && slot ? 3 : 1 : step === 3 && !slot ? 2 : step, pick = slot && slot.staff.length === 1 ? biz.staff.find(x => x.id === slot.staff[0]) : null;
  const plain = () => { if (byIt) { setRow(false); setByIt(false); } };
  // Стільки майстрів одночасно немає взагалі: самі переходимо на «По черзі» й пояснюємо чому
  useEffect(() => { if (step === 2 && crew && !row && sl.nearest(today) === null) { setRow(true); setByIt(true); setSlot(null); setDay(null); } });
  // Те, що обрали, памʼятаємо; після запису забуваємо
  const over = useRef(false); useEffect(() => { if ((!kit || kit.plain) && !over.current) kept.set(biz.id, { sel, want, day, slot, tab, ppl, picks, turn, row, byIt }); }, [sel, want, day, slot, tab, ppl, picks, turn, row, byIt]);
  // Повернулися на крок із контактами: час міг хтось зайняти, поки сторінку оновлювали
  const seen = useRef(!was?.slot); useEffect(() => { if (seen.current || !slot || step < 2) return; const x = sl.day(slot.local.slice(0, 10)); if (x.busy || x.e) return; seen.current = true; const now1 = x.list.find(y => y.at === slot.at); if (!now1) return lost(2, 'Цей час уже зайняли. Оберіть, будь ласка, інший.'); if (now1.total !== slot.total) setSlot(now1); });
  const fresh = () => { const p = new URLSearchParams(location.search); ['s', 'w', 'd', 'c'].forEach(k => p.delete(k)); kept.set(biz.id, null); setSel({}); setPpl(1); setPicks([]); setTurn(0); setRow(false); setByIt(false); setWho('any'); setDay(null); setSlot(null); setNote(null); setFind(''); if (step > 1) to(1, true); if (!EMBED) history.replaceState({ ...history.state, s: 1 }, '', location.pathname + '?' + p); };
  const toggle = s => { setNote(null); setSlot(null); plain(); if (crew) { const had = on(s); if (!had && list.length >= 10) return toast('Одним записом можна обрати до 10 послуг'); setPicks([...Array(ppl)].map((_, i) => i !== turn ? picks[i] || [] : had ? picks[i].filter(id => id !== s.id) : [...picks[i] || [], s.id])); if (range(s)) setSel(o => ({ ...o, [s.id]: o[s.id] || range(s).min })); return; } setSel(o => { const n = kit?.day?.(s) && !(s.id in o) || Object.keys(o).some(id => kit?.day?.(all.find(x => x.id === id))) && !(s.id in o) ? {} : { ...o }; if (s.id in n) delete n[s.id]; else n[s.id] = range(s)?.min || 0; return n; }); };

  const crewOf = n => { setNote(null); setSlot(null); setRow(false); setByIt(false); if (n > 1 && ppl === 1) { setPicks([all.filter(s => s.id in sel).map(s => s.id)]); setTurn(0); } if (n === 1) setSel(Object.fromEntries(own1(0).map(s => [s.id, sel[s.id] || range(s)?.min || 0]))); if (turn >= n) setTurn(n - 1); setPpl(n); }, on = s => crew ? !!picks[turn]?.includes(s.id) : s.id in sel;
  // Хто ще без послуг: спершу наступні за тим, для кого зараз обираємо
  const next = crew && !ready ? [...Array(ppl)].map((_, i) => (turn + 1 + i) % ppl).find(i => !own1(i).length) : null, step1 = () => { setTurn(next); requestAnimationFrame(() => document.querySelector('.pp')?.scrollIntoView({ block: 'start', behavior: 'smooth' })); };

  if (cls) return <ClassFlow {...{ biz, slug, reload }} x={cls} close={() => setCls(null)} />;
  if (done) return <Done visit={done.visit} token={done.token} biz={biz} again={() => { over.current = false; setPpl(1); setPicks([]); setTurn(0); setDone(null); setSel({}); setSlot(null); setDay(null); setStep(1); }} />;
  const lost = (k, text) => { const n = hourly ? 1 : k; setSlot(null); setNote(text); to(n, true); if (!EMBED) history.replaceState({ s: n }, ''); };
  const finish = v => { over.current = true; kept.set(biz.id, null); const here = settle(v, slug); setF(x => ({ ...x, comment: '', cert: '', agree: false })); sl.dropAll(); if (here) setDone({ visit: v, token: v.manage_token }); };

  const closed = !biz.accepts_online, own = !kit || kit.plain, reset = own && <Reset chosen={list.length > 0 || ppl > 1} fresh={fresh} />, cur0 = day || sl.nearest(today);
  // Рядок під заголовком: що зробити далі
  const tip1 = !own ? null : tab === 'group' ? 'Торкніться заняття, на яке хочете піти' : !all.length ? null : ready ? 'Тепер натисніть «Далі», щоб обрати час' : crew ? !own1(turn).length ? turn ? `Оберіть послуги для ${turn + 1}-ї людини` : 'Оберіть послуги для себе' : 'Можна додати ще послугу або перейти до наступної людини' : 'Торкніться послуги, яка вам потрібна';
  const tip2 = !own ? null : slot ? 'Час обрано. Тепер натисніть «Далі»' : cur0 && !sl.day(cur0).busy && !sl.day(cur0).list.length ? 'Цього дня вільного часу немає. Оберіть інший день' : 'Оберіть день і натисніть зручну годину';
  const map = real === 1 && !closed && kit?.panel;
  const band = real === 1 && !closed && kit?.band, big = !hourly && !isPhoto(biz.cover);      // велика квітка вже є ліворуч, тож малої в блоці кроку не показуємо
  return <div class={cx('lay', hourly && 'stay', map ? 'tm' : 's' + real, real === 1 && (kit || !isPhoto(biz.cover)) && 'st1', coverClass(biz.cover))} key={real}>
    {map ? map({ sel, toggle }) : band ? null : <div class="side">{hourly && real === 2 ? <SumBox biz={biz} dir={dir} head={<><p class="sm d2">{biz.name}</p><p class="su-dt">{slot ? `${full(slot.local)}, ${slot.local.slice(11)}` : 'Оберіть день і годину'}</p><p class="sm d2">{slot ? `до ${endOf(slot)}` : dur}</p></>} foot={<Sum$ v={slot ? slot.total : low} f={x => (slot || !approx ? '' : 'від ') + money(x, biz.currency)} />}><ul>{list.map((s, i) => <Row key={i} icon={kit.icon?.(s) || 'sparkle'} name={s.name} sub={[whole ? 'весь день' : len(durOf(s, sel[s.id])), kit.crowd?.(s) && kit.who(mobOf(s))].filter(Boolean).join(', ')} />)}{plus.map((x, i) => <Row key={'p' + i} icon={x.icon} name={x.name} sub={x.sub} soft={x.price == null} price={x.price == null ? 'у пакеті' : money(x.price, biz.currency)} />)}</ul></SumBox> : real === 3 ? <Summary biz={biz} slot={slot} pick={pick} list={list} same={same} mins={s => durOf(s, sel[s.id], chosen)} icon={kit?.icon} dir={dir} fee={kit?.fee} cost={cost} whole={whole} why={kit?.why} plus={plus} crew={crew && (row ? 'row' : 'same')} duo={duo} who={s => kit?.crowd?.(s) ? kit.who(mobOf(s)) : ''} /> : <BizHero biz={biz} off={off} foot={real === 2 && <Chosen biz={biz} duo={duo} list={list} cost={cost} dur={dur} fee={kit?.fee} />} />}</div>}
    <div class="main">
      {real === 1 && <><div class={cx('body', dir)}>
        {map || band ? kit.band : <Mine slug={slug} />}{!closed && !(kit && (map || band)) && <AboutBar biz={biz} />}
        {closed ? <div class="none" style="margin-top:16px"><Icon n="phone" s={28} /><h2 class="t1" style="margin-top:14px">Онлайн-запис зараз вимкнено</h2><p class="p dim" style="margin:6px 0 20px">{biz.phone ? 'Зателефонуйте, і вас запишуть.' : 'Звʼяжіться із закладом напряму.'}</p>{biz.phone && <a class="btn dark m" href={'tel:' + biz.phone}>Зателефонувати</a>}</div> : <>
          <Steps n={1} of={hourly || tab === 'group' ? 2 : 3} big={big} back={kit?.back} title={kit?.title || (tab === 'group' ? 'Оберіть заняття' : group && !crew ? 'Оберіть послугу' : 'Оберіть послуги')} sub={tip1} />{kit?.sw}{tab === 'one' && reset}
          {group && all.length > 0 && <div style="margin-bottom:12px"><Segmented label="Що обираємо" value={tab} options={[['one', 'Особисто'], ['group', 'Групові заняття']]} onChange={setTab} /></div>}
          <FriendNote biz={biz} friend={friend} hints={hints} />
          {note && <p class="note warn" role="alert" style="margin-bottom:12px"><Icon n="bell" s={20} /><span>{note}</span></p>}
          {tab === 'group' ? <ClassList biz={biz} open={setCls} now={now} /> : <>
          {!hourly && all.length > 0 && <div class="pp"><span class="grow t2">Скільки вас?</span><div class="pp-s" role="group" aria-label="Скільки вас?">{[1, 2, 3].map(n => <button type="button" key={n} aria-pressed={ppl === n} onClick={() => crewOf(n)}>{n}</button>)}</div></div>}
          {crew && <div class="pp-w" role="group" aria-label="Для кого обираєте">{[...Array(ppl)].map((_, i) => <button type="button" key={i} aria-pressed={turn === i} onClick={() => setTurn(i)}><span class="xs dim">{human(i)}</span><span class="t2 clamp2">{own1(i).map(s => s.name).join(', ') || 'Оберіть послуги'}</span>{own1(i).length > 0 && <span class="sm pp-m">{(own1(i).some(s => varies(biz, s)) ? 'від ' : '') + money(own1(i).reduce((a, s) => a + cost(s), 0), biz.currency)}</span>}</button>)}</div>}
          {!map && kit?.top?.({ sel, toggle })}
          {all.length > 10 && <div style="margin-bottom:8px"><Field2 id="find" label="Знайти послугу" type="search" value={find} onInput={setFind} placeholder="Назва послуги" /></div>}
          {all.length ? <div class="svcs">{all.filter(s => on(s) || (kit?.show?.(s) ?? true) && s.name.toLowerCase().includes(find.trim().toLowerCase())).map(s => <Fragment key={s.id}><Service biz={biz} s={s} on={on(s)} min={sel[s.id]} kit={kit} toggle={() => toggle(s)} setMin={m => { setSlot(null); setSel(o => ({ ...o, [s.id]: m })); }} mob={mobOf(s)} setMob={x => { setSlot(null); setMob(o => ({ ...o, [s.id]: x })); }} />{!crew && s.id in sel && <WithHint hints={hints} all={all} sel={sel} id={s.id} toggle={toggle} />}</Fragment>)}</div> : <Empty title="Послуг для онлайн-запису ще немає" text="Зателефонуйте до закладу, щоб записатися." />}{kit?.plus && <kit.plus.View list={list} st={ext} set={x => { setSlot(null); setExt(x); }} pick={m => { setSlot(null); setSel(o => ({ ...o, ...Object.fromEntries(Object.entries(m).map(([id, n]) => { const r = range(all.find(s => s.id === id)); return [id, Math.min(r?.max || n, Math.max(o[id] || 0, n))]; })) })); }} mob={mobOf} />}
          {hourly && ready && <section class="hw" id="when"><div class="sech"><h2 class="h2">{whole ? 'Оберіть день' : 'Оберіть день і годину'}</h2></div>
            <TimePick biz={biz} sl={sl} today={today} last={last} day={day} setDay={setDay} slot={slot} setSlot={s => { setSlot(s); if (s) { setDay(s.local.slice(0, 10)); setNote(null); } }} need={dur} crew={1} whole={whole} others={null} change={() => document.querySelector('.svcs')?.scrollIntoView({ block: 'start', behavior: 'smooth' })} />
            {!same && !whole && <WaitJoin biz={biz} items={items} list={list} who={who} day={day} today={today} last={last} sl={sl} f={f} setF={setF} />}</section>}</>}</>}
        {kit?.also}{!(kit && (map || band)) && (closed ? <About biz={biz} /> : <MyLink />)}
      </div>
      {!closed && all.length > 0 && tab === 'one' && <div class="bar"><div class="line"><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1">{hourly && slot ? `${dm(slot.local)}, ${whole ? 'весь день' : `${slot.local.slice(11)}–${endOf(slot)}`}` : ready ? crew && !same ? `Разом ${len(mins)}` : whole ? 'Весь день' : len(mins) : crew ? `Обрано ${went} з ${ppl}` : hourly ? 'Нічого не обрано' : 'Послуг не обрано'}</div><div class="sm dim" style="margin-top:2px">{hourly && slot ? [many, bulk, money(slot.total, biz.currency)].filter(Boolean).join(', ') : list.length ? `${hourly ? bulk && bulk + ', ' : next != null ? '' : cnt(list.length, 'послуга', 'послуги', 'послуг') + ', '}${approx ? 'від ' : ''}${money(low, biz.currency)}` : crew ? 'Кожному можна кілька послуг' : hourly ? all.length > 1 ? 'Можна обрати кілька' : 'Натисніть картку вище' : 'Можна кілька за один візит'}</div></div><Btn disabled={!ready && !(crew && own1(turn).length)} style={next != null ? 'padding:0 12px 0 18px' : 'padding:0 20px 0 28px'} onClick={() => { setNote(null); if (next != null) return step1(); if (hourly && !slot) return document.getElementById('when')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); to(hourly ? 3 : 2); }}>{hourly && ready && !slot ? whole ? 'Обрати день' : 'Обрати час' : next != null && own1(turn).length ? next ? `Далі: ${human(next)}` : 'Далі: ви' : 'Далі'}<Icon n="next" s={20} /></Btn></div></div>}</>}

      {real === 2 && <><Steps n={2} big={big} hero={!hourly} back={() => backTo(1)} title={team.length && !solo ? 'Оберіть майстра, день і годину' : whole ? 'Оберіть день' : 'Оберіть день і годину'} sub={tip2} focus />
        <div class={cx('body', dir)}>{reset}
          {note && <p class="note warn" role="alert" style="margin-bottom:16px"><Icon n="clock" s={20} /><span>{note}</span></p>}
          {crew && <>{!(row && byIt) && <Segmented label="Як записати" value={row ? 'row' : 'same'} options={[['same', 'Усі одночасно'], ['row', 'По черзі']]} onChange={v => { setRow(v === 'row'); setByIt(false); setSlot(null); setDay(null); }} />}{row && byIt && <p class="note" role="status" style="margin-top:12px"><Icon n="users" s={20} /><span>{`Одночасно ${ppl} вільних майстрів немає, тому запишемо вас по черзі, одне за одним.`}</span></p>}<div style="height:16px" /></>}
          <StepHints {...{ hints, biz, team, list, who, sl, slot, today }} pickWho={w => { setWho(w); setSlot(null); }} pickSlot={s => { setSlot(s); setDay(s.local.slice(0, 10)); setNote(null); }} />
          {team.length > 0 && !solo && !(crew && !row) && <StaffPick biz={biz} list={list} team={team} dur={sel} who={who} onPick={w => { setWho(w); setSlot(null); }} />}
          <TimePick biz={biz} sl={sl} today={today} last={last} day={day} setDay={setDay} slot={slot} setSlot={s => { setSlot(s); if (s) { setDay(s.local.slice(0, 10)); setNote(null); } }} need={dur} crew={ppl} whole={whole} others={who !== 'any' ? () => { setWho('any'); setSlot(null); } : null} change={() => backTo(1)} />
          {!crew && !(hourly && same) && !whole && <WaitJoin biz={biz} items={items} list={list} who={who} day={day} today={today} last={last} sl={sl} f={f} setF={setF} />}
        </div>
        <div class="bar"><div class="line" style="min-height:64px">{slot && pick && <span class="av" aria-hidden="true" style={{ width: 48, height: 48, fontSize: 16, background: ['var(--lil)', 'var(--blu)', 'var(--lil2)', 'var(--blu2)', 'var(--mut)'][biz.staff.indexOf(pick) % 5] }}>{pick.name.split(/\s+/).slice(0, 2).map(x => x[0]).join('')}{pick.photo && <Face photo={pick.photo} />}</span>}<div class="grow" aria-live="polite" style={{ paddingLeft: slot && pick ? 0 : 4 }}><div class="t1 cut">{slot ? whole ? money(slot.total, biz.currency) : `${slot.local.slice(11)}${hourly ? '–' + endOf(slot) : ''}, ${money(slot.total, biz.currency)}` : whole ? 'Оберіть день' : 'Оберіть час'}</div><div class="sm cut" style="margin-top:2px">{slot ? pick ? who === 'any' && !solo ? 'Вас прийме ' + pick.name.split(/\s+/)[0] : pick.name : slot.staff.length > 1 ? cnt(slot.staff.length, 'майстер', 'майстри', 'майстрів') + (same ? ' одночасно' : ' по черзі') : many : many}</div><div class="xs dim cut">{slot ? [levelName(pick), whole ? `${slot.local.slice(11)} – ${endOf(slot)}` : !hourly && 'до ' + endOf(slot), bulk].filter(Boolean).join(', ') : [dur, bulk].filter(Boolean).join(', ')}</div></div><Btn disabled={!slot} style="padding:0 20px 0 28px" onClick={() => to(3)}>Далі<Icon n="next" s={20} /></Btn></div></div></>}

      {real === 3 && <><Steps n={hourly ? 2 : 3} of={hourly ? 2 : 3} back={() => backTo(hourly ? 1 : 2)} label="Назад до вибору часу" title="Залиште свої контакти" sub={hourly ? 'Перевірте бронювання й напишіть, як з вами звʼязатися' : 'Перевірте запис і напишіть, як з вами звʼязатися'} focus />
        <Contacts biz={biz} friend={friend} hints={hints} f={f} setF={setF} slot={slot} setSlot={setSlot} items={wrapped} rent={hourly} note={cancelNote(biz, slot, kit?.hours?.(list))} pin={pick && who === 'any' ? pick.id : null} dir={dir} finish={finish} lost={lost} reload={reload} drop={() => sl.dropAll()} /></>}
    </div>
  </div>;
}
const ends = (s, m) => endOf({ ...s, end: new Date(Date.parse(s.at) + m * 60000).toISOString() });
const endOf = s => { const m = (Date.parse(s.end) - Date.parse(s.at)) / 60000 + +s.local.slice(11, 13) * 60 + +s.local.slice(14, 16); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

function Service({ biz, s, on, min, toggle, setMin, kit, mob, setMob }) {
  const day = kit?.day?.(s), r = !day && range(s), price = kit?.rate ? kit.rate(s) : s.per_hour ? money(fromPrice(biz, s, 60), biz.currency) + '/год' : money(fromPrice(biz, s, min), biz.currency);
  const [see, setSee] = useState(false), img = s.photo;
  return <div class={cx('svc', on && 'on', img && 'ph')} id={'s-' + s.id}>{img && <button type="button" class="svt" aria-label={`Фото: ${s.name}`} onClick={() => setSee(true)}><img src={thumbUrl(img)} alt="" loading="lazy" decoding="async" width="64" height="64" /></button>}{see && <Viewer all={[img]} at={0} word={s.name} close={() => setSee(false)} />}<button type="button" class="svm" aria-pressed={on} onClick={toggle}>{kit?.lead(s)}<span class="sx"><span class="t2 sn">{s.name}</span><span class="sm dim sd"><Icon n="clock" s={16} />{day ? 'Весь день' : r ? r.max > r.min ? r.min % 60 || r.max % 60 ? `від ${len(r.min)} до ${len(r.max)}` : `від ${r.min / 60} до ${r.max / 60} год` : len(r.min) : len(s.duration_min)}</span><span class="t2 sp">{varies(biz, s) && 'від '}{price}</span></span><span class="mark"><Icon key={on} n={on ? 'check' : 'plus'} s={18} w={on ? 2 : 1.6} /></span></button>
    {on && r && r.max > r.min && <HowLong r={r} value={min} set={setMin} price={m => (kit?.from?.(s) ? 'від ' : '') + money((kit?.cost?.(s, m, mob) ?? fromPrice(biz, s, m)) + (kit?.fee?.(s) || 0), biz.currency)} />}{kit?.more(s, on, mob, setMob)}</div>;
}
const Chosen = ({ biz, list, duo, cost, dur, fee = () => 0 }) => <div style="border-top:1px solid var(--card);padding-top:16px"><div class="sm" style="color:var(--ti2);margin-bottom:8px">Ваш візит, {dur}</div>{list.map((s, i) => <div class="row p w5" key={i} style="justify-content:space-between;gap:16px;padding:3px 0"><span>{duo[i] ? `${human(duo[i].g)}: ${s.name}` : s.name}</span><span style="white-space:nowrap">{varies(biz, s) && 'від '}{money(cost(s), biz.currency)}</span></div>)}{list.some(fee) && <div class="row p w5" style="justify-content:space-between;gap:16px;padding:3px 0"><span>Прибирання</span><span style="white-space:nowrap">{money(list.reduce((a, s) => a + fee(s), 0), biz.currency)}</span></div>}</div>;

/** Час, який повністю оплачує пакет */
const free0 = (s, c, plus) => !c && s.price > 0 && plus.some(x => x.price == null || x.icon === 'gift');
function Summary({ biz, slot, pick, list, dir, fee = () => 0, cost, whole, who, icon, same, mins, why, plus = [], crew, duo }) {
  const clean = list.reduce((a, s) => a + fee(s), 0) + plus.reduce((a, x) => a + (x.price || 0), 0);
  const i = pick ? biz.staff.indexOf(pick) : 0, one = list.length === 1 && !clean && !plus.length, exact = list.reduce((a, s) => a + cost(s), clean) === slot.total;   // ціни рядків показуємо, лише коли вони сходяться з «Разом»
  return <SumBox biz={biz} dir={dir} head={<><p class="sm d2">{full(slot.local)}</p><p class="hr">{slot.local.slice(11)}</p><p class="sm d2" style="margin-top:6px">до {endOf(slot)}</p></>} foot={<Sum$ v={slot.total} f={x => money(x, biz.currency)} />}>
    <div class="sb-w">{pick ? <Who name={pick.name} photo={pick.photo} i={i} bg="var(--card)" sub={[levelName(pick), biz.name].filter(Boolean).join(', ')} dim="var(--ti2)" /> : <><div class="t2">{biz.name}</div><div class="sm d2">{slot.staff.length > 1 ? 'Кожну послугу зробить вільний майстер' : biz.locations?.[0]?.address || ''}</div></>}</div>
    <ul>{crew ? <CrewRows f={x => money(x, biz.currency)} l={duo.map(({ s, g }, i) => { const a = duo.slice(0, i).filter(x => crew === 'row' || x.g === g).reduce((n, x) => n + mins(x.s), 0); return { g, name: s.name, sub: `${ends(slot, a)}–${ends(slot, a + mins(s))}, ${len(mins(s))}`, price: exact ? cost(s) : null }; })} /> : list.map((s, i) => [<Row key={i} icon={icon?.(s) || 'sparkle'} name={s.name} sub={[whole ? 'весь день' : same || one ? `${slot.local.slice(11)}–${one ? endOf(slot) : ends(slot, mins(s))}, ${len(mins(s))}` : len(mins(s)), who(s), (one || exact) && why?.(s)].filter(Boolean).join(', ')} price={one || exact ? free0(s, cost(s), plus) ? 'у пакеті' : money(one ? slot.total : cost(s), biz.currency) : ''} soft={!one && free0(s, cost(s), plus)} />, fee(s) > 0 && <Row key={i + 'f'} icon="broom" name={`Прибирання: ${s.name}`} price={money(fee(s), biz.currency)} />])}{plus.map((x, i) => <Row key={'p' + i} icon={x.icon} name={x.name} sub={x.sub} soft={x.price == null} price={x.price == null ? 'у пакеті' : exact ? money(x.price, biz.currency) : ''} />)}</ul></SumBox>;
}

/** stay (лише проживання): {p, fail(e), agree}: замість create_booking викликаємо create_stay */
export function Contacts({ biz, friend, hints, f, setF, slot, setSlot, items, pin, dir, finish, lost, reload, drop, stay, rent, cls, top, note, tail, ask: extra }) {
  const [tried, setTried] = useState(false), [err, setErr] = useState(null), [price, setPrice] = useState(null), key = useRef({}), busy = useRef(false), need = biz.contact_required, by = need === 'any' ? f.by : need, [ask, setAsk] = useState(false), trap = useRef();
  // Заклад увімкнув підтвердження пошти: спершу код із листа, потім запис. Хто вже ввійшов, код не вводить
  const [must, setMust] = useState(false), prove = (biz.verify || must) && !(acct && getSession()), mailMust = prove && !getSession();
  const nameE = f.name.trim().length > 1 ? '' : f.name.trim() ? 'Імʼя закоротке, напишіть повністю' : 'Напишіть, як до вас звертатися', phE = by === 'phone' ? phoneErr(f.phone) : '', emE = by === 'email' || mailMust || f.email.trim() ? mailErr(f.email) : '', put = p => { setErr(null); setF(x => ({ ...x, ...p })); };
  const ask1 = !stay && !cls?.wait && biz.more?.card && slot.total > 0 && !prepaySum(biz, slot.total);
  const join = async () => { await rpc('register_customer', { p_name: f.name.trim(), p_phone: by === 'phone' ? phoneFull(f.phone) : null, p_email: getSession()?.user?.email || null }); acct = true; };
  // Нижня панель закриває низ сторінки: поле з помилкою ставимо вище за неї, разом із її поясненням
  const toErr = id => setTimeout(() => { const el = document.getElementById(id); if (!el) return; el.focus({ preventScroll: true }); (el.closest('.ok') || el.closest('.fld')?.parentElement || el).scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 60);
  const again = useRef(); useEffect(() => { warm(biz.id).catch(() => {}); }, []);
  const send = again.current = async () => {
    if (busy.current) return; wake();                       // звук дозволено лише від дотику, тож готуємо його тут
    const ceE = biz.extra?.cert && certErr(f);
    if (nameE || phE || emE || ceE || !f.agree) { setTried(true); toErr(nameE ? 'name' : phE ? 'phone' : emE ? 'email' : ceE ? 'cert' : 'agree'); return; }
    if (trap.current?.checked) return setErr((stay || rent ? 'Не вдалося забронювати' : 'Не вдалося записатися') + '. Зателефонуйте, будь ласка, у заклад.');             // невидиме поле заповнюють лише боти
    busy.current = true; setErr(null);
    try { if (prove && !(acct && getSession())) { if (!getSession()) { await sendCode(f.email); busy.current = false; return setAsk(true); } await join(); } } catch (e) { busy.current = false; return setErr(errVy(e) + '.'); }
    const client = { name: f.name.trim(), ...(by === 'phone' && { phone: phoneFull(f.phone) }), ...(f.email.trim() && { email: f.email.trim().toLowerCase(), ...(f.promo && { promo: true }) }), ...plusClient(biz, f, friend) };
    // Один ключ на одну спробу: повтор після обриву звʼязку поверне той самий запис, а не створить другий
    const post = async its => {
      const a = { p_business_id: biz.id, p_items: its, p_start: slot.at, p_expected_total: slot.total, p_comment: [tail, f.comment.trim()].filter(Boolean).join('. ').slice(0, 500) || null }, sig = JSON.stringify([client, tail, its, slot.at, slot.total, stay?.p, stay?.list, cls?.wait]);
      if (stay) { delete a.p_items; delete a.p_start; if (stay.list) a.p_list = stay.list.map(x => ({ ...x, agree: true })); else a.p = { ...stay.p, agree: true }; }
      if (key.current.sig !== sig) key.current = { sig, k: uid() };
      const run = async () => { const p_client = { ...client, human: await warm(biz.id), ...(EN && { lang: 'en' }) }, k = key.current.k; return cls ? cls.run(p_client, k, slot.total) : call(stay ? stay.list ? 'create_stays' : 'create_stay' : 'create_booking', { ...a, p_client, p_idempotency_key: k }); };
      try { return await run(); } catch (e) { if (e.code === 'HUMAN') { spent(); return run(); } if (e.code === 'IDEMPOTENCY_MISMATCH') { key.current.k = uid(); return run(); } if (e.code !== 'OFFLINE' && !(e.status >= 500)) throw e; await new Promise(r => setTimeout(r, 1200)); return run(); }
    };
    cheerStart(document.getElementById('send'), biz.cover);
    try {
      let v; try { v = await post(pin ? items.map((x, i) => biz.services.find(s => s.id === x.service_id)?.staff.length ? { ...x, staff_ids: [pin] } : x) : items); } catch (e) { if (!pin || e.code !== 'SLOT_TAKEN') throw e; v = await post(items); }   // «будь-хто»: показаного майстра зайняли, але є інший
      spent(); finish(v); if (v.pay_until || v.status === 'waitlisted') cheerQuiet(); else cheerDone('Заброньовано!', waitText(v), biz.cover);
    } catch (e) {
      cheerFail();
      if ((stay || cls)?.fail(e)) return;
      if (TIME_ERR.includes(e.code)) { buzz('no'); drop(); lost(2, errVy(e) + '. Оберіть, будь ласка, інший: ваші контакти збережено.'); }
      else if (SETUP_ERR.includes(e.code)) { drop(); reload(); lost(1, errVy(e) + '.'); }
      else if (e.code === 'PRICE_CHANGED' && +e.detail > 0) { drop(); setPrice(slot.total); setSlot({ ...slot, total: +e.detail }); reload(); }
      else if (e.code === 'BAD_INPUT') { setTried(true); if (/phone/.test(e.detail)) toErr('phone'); setErr(/phone/.test(e.detail) ? 'Такого номера телефону немає. Перевірте цифри після коду країни.' : /email/.test(e.detail) ? 'Перевірте адресу пошти.' : 'Перевірте введені дані.'); }
      else { if (e.code === 'VERIFY_REQUIRED') { acct = false; setMust(true); spent(); setErr(mailErr(f.email) ? 'Щоб підтвердити, що це ви, вкажіть пошту: надішлемо на неї код.' : null); setTimeout(() => again.current(), 60); return; } setErr(errVy(e) + '.'); }
    } finally { busy.current = false; }
  };
  const show = tried, mailF = <Field2 id="email" icon={<Mark n="mail" ok={!mailErr(f.email)} a={by === 'phone' ? 'var(--lem)' : 'var(--blu)'} />} label={by === 'phone' && !mailMust ? 'Пошта, необовʼязково' : 'Електронна пошта'} type="email" inputMode="email" autoComplete="email" placeholder={mailMust ? 'На неї прийде код' : by === 'phone' ? 'Для підтвердження' : 'name@example.com'} value={f.email} onInput={v => put({ email: v })} error={show && emE} />;
  return <><form class={cx('body', dir)} onSubmit={e => { e.preventDefault(); document.getElementById('send')?.click(); }} noValidate>{top}
    {price != null && <p class="note warn" role="alert" style="margin:0 0 12px"><Icon n="card" s={20} /><span>Поки ви {stay || rent ? 'бронювали' : 'записувалися'}, ціна змінилася: було {nb(money(price, biz.currency))}, тепер {nb(money(slot.total, biz.currency))}. Якщо все гаразд, натисніть «{stay || rent ? 'Забронювати' : 'Записатися'}» ще раз.</span></p>}
    <FriendNote biz={biz} friend={friend} hints={hints} />
    <div class="form" style="margin-top:var(--ft,0)">
      {need === 'any' && <Segmented label="Як з вами звʼязатися" value={f.by} options={[['phone', 'Телефон'], ['email', 'Пошта']]} onChange={v => put({ by: v })} />}
      <div class="f2 form"><Field2 id="name" icon={<Mark n="user" ok={!nameE} a="var(--cbg,var(--lil))" />} label="Імʼя" autoComplete="name" maxLength={100} placeholder="Як до вас звертатися" value={f.name} onInput={v => put({ name: v })} error={show && nameE} />
        {by === 'phone' && <Phone icon={<Mark n="phone" ok={!phoneErr(f.phone)} a="var(--blu)" />} value={f.phone} onChange={v => put({ phone: v })} error={show && phE} />}
        {by === 'email' && mailF}</div>
      {by === 'phone' && mailF}
      {!cls && <Field2 id="note" icon={<Mark n="edit" ok={!!f.comment.trim()} a="var(--lil2)" />} as="textarea" rows={Math.min(5, Math.max(1, Math.ceil(f.comment.length / 34)))} maxLength={500} label="Коментар, необовʼязково" placeholder={!stay && !rent && biz.staff.length ? 'Що варто знати майстру' : 'Що варто знати закладу'} value={f.comment} onInput={v => put({ comment: v })} />}
      <CertField biz={biz} f={f} put={put} show={show} />
    </div>{extra}
    <label class={cx('ok', show && !f.agree && 'bad')} style="margin-top:8px"><input id="agree" type="checkbox" checked={f.agree} onChange={e => put({ agree: e.currentTarget.checked })} aria-invalid={show && !f.agree || undefined} /><i><Icon n="check" s={18} w={2.2} /></i><span>{stay?.agree || 'Погоджуюся з'} <a class="lnk" href={EMBED ? BASE + '#privacy' : '#privacy'} {...(EMBED ? outside : {})}>обробкою моїх даних</a></span></label>
    {show && !f.agree && <p class="err" role="alert" style="padding:0 4px 32px 42px">Поставте позначку: без згоди ми не можемо зберегти {stay || rent ? 'бронювання' : 'запис'}</p>}
    <PromoAgree f={f} put={put} />
    {!cls?.wait && <PayNote biz={biz} total={slot.total} parts={slot.parts} stay={!!stay} />}
    {ask1 && <CardAsk card={biz.more.card} total={slot.total} cur={biz.currency} at={slot.at} book={rent} />}
    {(note || cls && !cls.wait && cancelNote(biz, slot, null, cls.course)) && <p class="note" style="margin-top:12px"><Icon n="clock" s={20} /><span>{note || cancelNote(biz, slot, null, cls.course)}</span></p>}
    {!stay && <Clock tz={biz.tz} at={slot.at} />}
    <input ref={trap} type="checkbox" name="confirm_all" tabIndex={-1} aria-hidden="true" style="position:absolute;left:-9999px;opacity:0" />
    <button type="submit" hidden />
  </form>
  <div class="bar">{err && <p class="err" role="alert" style="padding:0 4px 12px;text-align:center">{err}</p>}<Btn id="send" class="full" onClick={send}>{cls?.wait ? 'Стати в чергу' : (stay || rent ? 'Забронювати' : 'Записатися') + (prepaySum(biz, slot.total) ? ' й сплатити' : '')}</Btn><p class="sm dim" style="margin-top:10px;text-align:center">{mailMust ? 'Надішлемо код на пошту, щоб підтвердити ' + (stay || rent ? 'бронювання' : 'запис') : prepaySum(biz, slot.total) && !cls?.wait ? 'Далі відкриється оплата' : stay && biz.more?.card ? 'Без реєстрації' : ask1 ? 'Без реєстрації. Картку для переказу покажемо після запису' : 'Без реєстрації й передоплати'}</p></div>
  {ask && <Verify mail={f.email.trim().toLowerCase()} onClose={() => setAsk(false)} onDone={async () => { await join(); setAsk(false); await send(); }} />}</>;
}

function Verify({ mail, onClose, onDone }) {
  const [code, setCode] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), r = useRef();
  useEffect(() => { r.current?.focus({ preventScroll: true }); }, []);
  const enter = async c => { if (busy) return; setBusy(true); setErr(''); try { if (!getSession()) await verifyCode(mail, c); await onDone(); } catch (e) { setErr(errVy(e)); setCode(''); setBusy(false); r.current?.focus(); } };
  return <Sheet title="Підтвердіть пошту" onClose={onClose}><p style="line-height:23px;margin-bottom:16px;color:var(--ink2)">Код надіслано на <b style="font-weight:600;color:var(--ink);overflow-wrap:anywhere">{mail}</b>. Щойно введете його, запис буде створено.</p>
    <CodeBox el={r} code={code} bad={!!err} onCode={c => { setErr(''); setCode(c); if (c.length === 6) enter(c); }} />
    <p class={err ? 'err' : 'sm dim'} role={err ? 'alert' : 'status'} style="padding:12px 4px 4px">{err || (busy ? 'Записуємо вас' : 'Листа немає? Перевірте «Спам» або закрийте це вікно й виправте адресу')}</p></Sheet>;
}
