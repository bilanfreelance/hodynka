import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc, cached, store, getSession } from '../shared/api.js';
import { addDays, daysInMonth, diffDays, dm, wd, hm, mins, nowIn } from '../shared/dates.js';

// ---------- де ми ----------
const query = new URLSearchParams(location.search);
export const FRAMED = (() => { try { return window.top !== window.self; } catch { return true; } })();
export const EMBED = FRAMED ? (query.get('embed') === 'inline' ? 'inline' : 'modal') : '';
export const BASE = location.origin + location.pathname.replace(/index\.html$/, '');
export const bookUrl = (slug, items, staff) => BASE + '?b=' + encodeURIComponent(slug) + (items?.length ? '&s=' + items.map(i => i.id + (i.min ? '~' + i.min : '')).join(',') : '') + (staff ? '&w=' + staff : '');
export const visitUrl = (id, token) => `${BASE}#v=${id}.${token}`;

export function route() {
  if (/^#pay=[0-9a-f-]{36}$/i.test(location.hash)) {                                       // повернулися з оплати: далі це звичайна сторінка запису
    const id = location.hash.slice(5).toLowerCase(), s = saved().find(x => x.v === id); if (!s && !getSession()) return { name: 'paid', key: 'paid' };
    store.set('hdk.pay', { id, at: Date.now(), back: Date.now() }); history.replaceState(null, '', s ? visitUrl(id, s.t) : BASE + '#me/' + id);
  }
  const h = location.hash, b = new URLSearchParams(location.search).get('b'), v = h.match(/^#v=([0-9a-f-]{36})\.([0-9a-f]{32,128})(?:&r=([1-5])|&(y)=1)?$/i), me = h.match(/^#me(?:\/([0-9a-f-]{36})(\/move)?)?$/i);
  const privacy = h === '#privacy';
  if (v) return { name: 'visit', id: v[1], token: v[2], rate: +v[3] || 0, yes: !!v[4], key: 'v' + v[1] };
  const x = h.match(/^#([uw])=([0-9a-f]{32,128})$/i);
  if (x) return { name: x[1].toLowerCase() === 'u' ? 'unsub' : 'unwait', token: x[2], key: h };
  const qr = h.match(/^#q=([A-Z2-9]{16})$/i); if (qr || h.startsWith('#q=')) return { name: 'qr', code: qr ? qr[1].toUpperCase() : 'x', key: h };
  if (/^#[uw]=/.test(h)) return { name: 'bad', key: 'bad' };
  if (h.startsWith('#v=')) return { name: 'bad', key: 'bad' };
  if (me) return me[1] ? { name: 'mine', id: me[1], move: !!me[2], key: 'm' + me[1] } : { name: 'me', key: 'me' };
  return b ? { name: 'book', slug: b, key: 'b' + location.search, privacy } : { name: 'home', key: 'home', privacy };
}
export const go = (url, replace) => { history[replace ? 'replaceState' : 'pushState'](null, '', url); window.dispatchEvent(new Event('hdk:nav')); };
export const href = url => ({ href: url, onClick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(url); } });
export const outside = { target: '_blank', rel: 'noopener' };

// ---------- розмова з віджетом ----------
const parentOrigin = (() => { try { return new URL(query.get('po')).origin; } catch { return null; } })();
export const tell = (type, data) => { if (FRAMED && parentOrigin && parentOrigin !== 'null') window.parent.postMessage({ hodynka: 1, type, ...data }, parentOrigin); };
export function startEmbed() {
  if (!EMBED) return;
  document.documentElement.classList.add('em', 'em-' + EMBED);
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented) tell('close'); });
  if (EMBED === 'inline' && 'ResizeObserver' in window) { const el = document.getElementById('app'); new ResizeObserver(() => tell('height', { height: Math.ceil(el.getBoundingClientRect().height) })).observe(el); }
  tell('ready');
}

// ---------- записи, зроблені в цьому браузері ----------
const MINE = 'hdk.mine';
export const saved = () => (store.get(MINE) || []).filter(x => x && x.v && x.t);
export function remember(visit, token, extra) {
  if (!token) return;
  const old = saved(), was = old.find(x => x.v === visit.visit_id);
  const row = { claimed: false, ...was, v: visit.visit_id, t: token, slug: visit.slug, business: visit.business, at: visit.starts_at, end: visit.ends_at, local: visit.local_start.slice(0, 16), what: visit.items.map(i => i.service).join(', '), status: visit.status, ...(visit.stay && { stay: { from: visit.stay.from, to: visit.stay.to, unit: visit.stay.unit } }), ...(visit.place && { rent: true }), ...extra };
  store.set(MINE, [row, ...old.filter(x => x.v !== visit.visit_id && Date.now() - Date.parse(x.end) < 60 * 864e5)].slice(0, 20));
}
/** Чужий чи неіснуючий: більше не пропонуємо додати */
remember.mark = id => store.set(MINE, saved().map(x => x.v === id ? { ...x, claimed: true } : x));
export const AFTER = 'hdk.after';
export const forget = f => store.set(MINE, saved().filter(x => !f(x)));
/** Кілька будиночків, узятих разом, це одне бронювання: [{ ...головне, stay: { from, to, units: [назви] } }] */
export const savedAll = slug => { const out = []; for (const x of savedNext(slug)) { const o = x.stay && out.find(y => y.t === x.t && y.stay); if (!o) out.push({ ...x, ...(x.stay && { stay: { ...x.stay, units: [x.stay.unit] } }) }); else { const name = o.stay.units.includes(x.stay.unit) ? (x.what || '').split(', ')[0] : x.stay.unit; if (name && !o.stay.units.includes(name)) o.stay.units.push(name); } } return out; };
export const savedNext = slug => saved().filter(x => Date.parse(x.end) > Date.now() && x.status !== 'cancelled' && (!slug || x.slug === slug)).sort((a, b) => a.at < b.at ? -1 : 1);

// ---------- помилки, на «ви» ----------
const TEXT = {
  OFFLINE: 'Немає звʼязку. Перевірте інтернет і спробуйте ще раз', SLOT_TAKEN: 'Цей час щойно зайняли', LATER_KEPT: 'Останній вільний час тримаємо для тих, хто живе тут. Спробуйте інший час або день', LATER_SOON: 'До цього часу лишилося замало годин. Оберіть пізніший', OUTSIDE_HOURS: 'У цей час заклад уже не приймає', BAD_START: 'Цей час більше недоступний',
  TOO_SOON: 'До цього часу лишилося замало', TOO_FAR: 'Так далеко запис ще не відкрито', TOO_MANY_BOOKINGS: 'На ці контакти вже забагато майбутніх записів. Зателефонуйте, будь ласка, у заклад',
  TOO_MANY_REQUESTS: 'Із вашої мережі щойно надійшло забагато записів. Спробуйте трохи згодом або зателефонуйте в заклад', VERIFY_REQUIRED: 'Заклад просить підтвердити пошту. Натисніть «Записатися» ще раз',
  CONTACT_REQUIRED: 'Залиште контакт, щоб заклад міг попередити вас про зміни', TOO_LATE: 'Змінити цей запис онлайн уже не можна. Зателефонуйте, будь ласка', VERSION_CONFLICT: 'Запис щойно змінили. Показуємо свіжі дані', WRONG_STATUS: 'Цей запис уже змінено',
  HUMAN: 'Не вдалося перевірити браузер. Оновіть сторінку й спробуйте ще раз', CLASS_FULL: 'Вільних місць уже немає', SESSION_CLOSED: 'Це заняття вже не відбудеться', PAST_DATE: 'Це заняття вже почалося', ALREADY_BOOKED: 'Ви вже записані на це заняття', COURSE_STARTED: 'Курс уже почався, тому скасувати його може лише заклад', LAST_ITEM: 'Це останнє в записі. Скасуйте його цілком', VISIT_PAID: 'Запис уже оплачено, тому змінити його може лише заклад', PREPAID_MORE: 'Ви вже сплатили більше. Змінити запис може лише заклад', USE_CLASS_BOOKING: 'Оберіть інше заняття з розкладу',
  NOT_FOUND: 'Не знайдено', FORBIDDEN: 'Цей запис недоступний', LOGIN_REQUIRED: 'Спершу увійдіть', BUSINESS_SUSPENDED: 'Онлайн-запис зараз вимкнено', ONLINE_DISABLED: 'Онлайн-запис зараз вимкнено', CLIENT_BLOCKED: 'Онлайн-запис недоступний. Зателефонуйте, будь ласка, у заклад',
  DAILY_LIMIT: 'На сьогодні онлайн-запис закрито. Спробуйте завтра або зателефонуйте', TRIAL_LIMIT: 'На сьогодні онлайн-запис закрито. Спробуйте завтра або зателефонуйте', PRICE_CHANGED: 'Ціна щойно змінилася',
  UNKNOWN_SERVICE: 'Перелік послуг щойно змінився. Оберіть, будь ласка, ще раз', STAFF_CANNOT_DO_SERVICE: 'Цей майстер більше не виконує обрану послугу', NO_SUITABLE_RESOURCE: 'Зараз цю послугу нікому виконати. Оберіть іншу або зателефонуйте', BAD_DURATION: 'Така тривалість більше недоступна',
  REVIEWS_OFF: 'Заклад зараз не збирає відгуків', REVIEW_EARLY: 'Оцінити можна після візиту', REVIEW_LATE: 'Відгук можна змінити лише протягом 7 днів', REVIEW_LIMIT: 'Цей відгук уже змінювали багато разів',
  WAIT_LIMIT: 'Ви вже чекаєте тут на кілька записів. Приберіть зайве або зателефонуйте', WAITLIST_OFF: 'Заклад щойно вимкнув список очікування. Зателефонуйте, будь ласка',
  MEAL_LATE: 'Кухня вже не приймає замовлення на цей час', DATES_TAKEN: 'Ці дати вже зайнято', QR_OLD: 'Цей код уже не діє', QR_SESSION: 'Ваше проживання завершилося', ADDON_MAX: 'Стільки вже немає. Оберіть менше', ADDON_UNFIT: 'Цю послугу щойно прибрали', EXTEND_OFF: 'Продовжити можна лише через заклад. Зателефонуйте, будь ласка', LATE_OFF: 'Про пізнє виселення домовтеся із закладом', TOO_MANY_ORDERS: 'Забагато запитів поспіль. Спробуйте за годину або зателефонуйте', ASK_DONE: 'Заклад уже відповів на цей запит', UNKNOWN_UNIT: 'Цей обʼєкт щойно прибрали',
  CERT_FORMAT: 'У коді сертифіката має бути 8 літер і цифр', TELEGRAM_OFF: 'Telegram зараз недоступний. Збережіть візит у календар',
  PAY_EXPIRED: 'Час на оплату минув', PAY_PENDING: 'Попередня оплата ще обробляється. Зачекайте, будь ласка',
  ALREADY_CLAIMED: 'Цей запис уже в іншому кабінеті', RETRY: 'Забагато охочих одночасно. Спробуйте ще раз', BAD_INPUT: 'Перевірте введені дані',
  otp_expired: 'Код неправильний або застарів', email_address_not_authorized: 'Вхід поштою тимчасово недоступний. Записатися можна й без входу', over_email_send_rate_limit: 'Забагато листів. Спробуйте за кілька хвилин', over_request_rate_limit: 'Забагато спроб. Зачекайте хвилину', email_address_invalid: 'Перевірте адресу пошти', validation_failed: 'Перевірте адресу пошти', GOOGLE_FAILED: 'Не вдалося увійти через Google', refresh_token_not_found: 'Увійдіть ще раз',
};
export const errVy = e => TEXT[e?.code] || 'Щось пішло не так. Спробуйте ще раз';

/** Застарілий вхід не має заважати гостю: повторюємо запит без нього */
export async function call(fn, args) { const had = !!getSession(); try { return await rpc(fn, args); } catch (e) { if (had && !getSession()) return rpc(fn, args, { auth: false }); throw e; } }

/** {d, e, off, reload, set}: спершу кеш, потім свіже; off = показано збережене без інтернету */
export function useData(key, load) {
  const [s, set] = useState({}), n = useRef(0);
  const run = async () => {
    const id = ++n.current, mine = p => id === n.current && set(x => ({ ...x, ...p }));
    try { await cached(key, load, (d, { stale }) => mine({ d, off: stale && navigator.onLine === false, e: null })); if (id === n.current && navigator.onLine === false) mine({ off: true }); }
    catch (e) { mine({ e, d: e.code === 'OFFLINE' ? store.get('hdk.c.' + key) || undefined : undefined }); }
  };
  useEffect(() => { set({}); if (key) run(); return () => { n.current++; }; }, [key]);
  useEffect(() => { const f = () => key && run(); window.addEventListener('online', f); return () => window.removeEventListener('online', f); }, [key]);
  return { ...s, reload: run, set: d => { n.current++; store.set('hdk.c.' + key, d); set({ d }); } };
}
export const useBiz = slug => useData(slug ? 'pub.' + slug : null, async () => { const b = await rpc('get_public_business', { p_slug: slug }, { auth: false }); return b || { missing: true }; });

// ---------- вільний час ----------
const cache = new Map(), FRESH = 60000;
const isTimeout = e => e.code === '57014' || /statement timeout/.test(e.code || '');
async function slots(args, from, to) {
  try { return (await call('get_free_slots', { ...args, p_from: from, p_to: to })).map(s => ({ at: s.starts_at, end: s.ends_at, local: s.local_start.slice(0, 16), total: s.total, staff: s.staff_ids || [] })); }
  catch (e) { const n = diffDays(from, to); if (!isTimeout(e) || n < 6) throw e; const mid = addDays(from, n >> 1); const [a, b] = [await slots(args, from, mid), await slots(args, addDays(mid, 1), to)]; return a.concat(b); }
}
const monthOf = d => d.slice(0, 8) + '01';
/** Місяці вільного часу. Відповідь лягає під ключ своїх параметрів, тож застаріла ніколи не потрапляє на екран. */
const useLive = () => {
  const [, tick] = useState(0), live = useRef(true);
  useEffect(() => { live.current = true; const f = e => { if (e?.type === 'online') cache.forEach(c => { if (c.e) { c.e = null; c.t = 0; } }); if (document.visibilityState === 'visible') tick(n => n + 1); }; document.addEventListener('visibilitychange', f); window.addEventListener('online', f); return () => { live.current = false; document.removeEventListener('visibilitychange', f); window.removeEventListener('online', f); }; }, []);
  return () => live.current && tick(n => n + 1);
};
export function useSlots(args, today, last) { return slotsOf(args, today, last, useLive()); }
/** Вільний час кількох обʼєктів одразу: map = {ключ: args}. of(ключ) → те саме, що useSlots */
export function useManySlots(map, today, last) { const draw = useLive(), all = Object.fromEntries(Object.entries(map).map(([k, a]) => [k, slotsOf(a, today, last, draw)])); return { of: k => all[k], retry: () => Object.values(all).forEach(x => x.retry()), dropAll: () => { cache.clear(); draw(); } }; }
function slotsOf(args, today, last, draw) {
  const base = args && JSON.stringify(args) + last;      // last у ключі: січень, завантажений лише до 7-го, не годиться для проживання до 31-го
  const load = (m, force) => {
    const k = base + m, c = cache.get(k);
    if (c && (c.busy || (!force && (c.e || Date.now() - c.t < FRESH)))) return c;
    const row = { ...c, busy: true, e: null }; if (cache.size > 240) cache.clear(); cache.set(k, row);
    const from = m < today ? today : m, end = addDays(m, daysInMonth(m) - 1), to = end > last ? last : end;
    slots(args, from, to).then(list => { const by = {}; list.forEach(s => (by[s.local.slice(0, 10)] ||= []).push(s)); cache.set(k, { by, t: Date.now() }); }, e => cache.set(k, { ...row, busy: false, e, t: Date.now() })).then(() => draw());
    return row;
  };
  const want = new Set();
  // Місяць просять під час малювання (також із календаря-дитини), тож завантаження відкладаємо на мить
  const month = d => {
    const m = monthOf(d); if (!args || m > last || addDays(m, 31) <= today) return { by: {} };
    const c = cache.get(base + m); want.add(m);
    if (!c || (!c.busy && !c.e && Date.now() - c.t >= FRESH)) queueMicrotask(() => load(m));
    return c || { busy: true };
  };
  const day = d => { const c = month(d); return { list: c.by?.[d] || [], busy: !c.by && !c.e, e: c.by ? null : c.e }; };
  /** Найближчий вільний день від from: рядок, null (немає) або undefined (ще шукаємо) */
  const nearest = from => { for (let m = monthOf(from); m <= last; m = addDays(m, daysInMonth(m))) { const c = month(m); if (!c.by) return c.e ? null : undefined; const d = Object.keys(c.by).sort().find(x => x >= from); if (d) return d; } return null; };
  return { day, nearest, month, retry: () => want.forEach(m => load(m, true)), drop: () => { [...cache.keys()].filter(k => k.startsWith(base)).forEach(k => cache.delete(k)); draw(); }, dropAll: () => { cache.clear(); draw(); } };
}

// ---------- послуги, ціни, майстри ----------
const NB = '\u00a0';
export const nb = s => s.replace(/ /g, NB);
export const range = s => s.min_duration_min ? { min: s.min_duration_min, max: s.max_duration_min || s.min_duration_min, step: s.duration_step_min || (s.step_min && s.per_hour ? Math.max(s.step_min, 30) : 0) || 60 } : null;
const lvlOf = (s, st) => { const L = s.levels, id = st?.level_id; if (!L || !st) return null; return Array.isArray(L) ? L.find(x => (x.id || x.level_id) === id || (!id && x.name === st.level)) : L[id]; };
const own = (s, st) => { const o = s.staff_prices || s.overrides; return !o || !st ? null : Array.isArray(o) ? o.find(x => (x.staff_id || x.id) === st.id) : o[st.id]; };
const hours = (s, p, min) => s.per_hour ? Math.round(p * durOf(s, min) / 60) : p;
export const priceBy = (s, st, min) => hours(s, own(s, st)?.price ?? lvlOf(s, st)?.price ?? s.price, min);
export const durOf = (s, min, st) => range(s) ? (min || s.min_duration_min) : own(s, st)?.duration_min ?? lvlOf(s, st)?.duration_min ?? s.duration_min;
/** Підпис біля імені: посада, а якщо її немає, рівень */
export const levelName = st => st?.title || st?.level?.name || (typeof st?.level === 'string' ? st.level : '');
export const doers = (biz, s) => biz.staff.filter(x => s.staff.includes(x.id));
export const fromPrice = (biz, s, min) => { const t = doers(biz, s).map(x => priceBy(s, x, min)); return t.length ? Math.min(...t) : hours(s, s.price_from ?? s.price, min); };
export const varies = (biz, s) => (l => l.length ? new Set(l.map(x => priceBy(s, x))).size > 1 : s.price_from != null && s.price_from < s.price)(doers(biz, s));
/** Чи виконує майстер усе обране (послуги без майстра, як-от зал, не рахуються) */
export const able = (st, list) => list.every(s => !s.staff.length || s.staff.includes(st.id));
export const place = biz => biz.address || biz.locations?.[0]?.address || '';
/** Маршрут, коли точки на карті немає. Є номер будинку: ведемо рівно за адресою, бо назва збиває пошук. Лише село чи місто: шукаємо заклад за назвою */
export const mapUrl = (name, addr) => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(/\d/.test(addr) ? addr : `${name}, ${addr}`);

// ---------- графік ----------
export const WDS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
export function weekRows(week) {
  if (!week || !Object.values(week).some(x => x?.length)) return null;
  const rows = []; for (let i = 1; i <= 7; i++) { const t = (week[i] || []).map(x => x.map(y => y.slice(0, 5)).join('–')).join(', ') || 'Закрито', p = rows[rows.length - 1]; if (p && p.t === t) p.b = i; else rows.push({ a: i, b: i, t }); }
  return rows.map(r => ({ a: r.a, b: r.b, d: r.a === 1 && r.b === 7 ? 'Щодня' : r.a === r.b ? WDS[r.a - 1] : WDS[r.a - 1] + (r.b - r.a === 1 ? ', ' : '–') + WDS[r.b - 1], t: r.t }));
}
/** shut: дні, на які заклад закрили окремо від графіка */
export function openNow(week, tz, shut) {
  if (!weekRows(week)) return '';
  const now = nowIn(tz); if (shut?.includes(now.slice(0, 10))) return 'Сьогодні вихідний';
  const m = mins(now), day = (new Date(now.slice(0, 10) + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1, today = (week[day] || []).map(x => [mins(x[0]), mins(x[1]) || 1440]);
  const cur = today.find(x => m >= x[0] && m < x[1]); if (cur) return 'Відчинено до ' + hm(today[today.length - 1][1]);
  const next = today.find(x => x[0] > m); return next ? 'Відчиниться о ' + hm(next[0]) : today.length ? 'Сьогодні вже закрито' : 'Сьогодні вихідний';
}

/** Чи живе клієнт зараз за іншим годинником, ніж заклад */
export const otherClock = (tz, at) => { try { const d = new Date(at), a = nowIn(tz, d), b = nowIn(Intl.DateTimeFormat().resolvedOptions().timeZone, d); return a === b ? null : b; } catch { return null; } };
export const city = tz => ({ 'Europe/Kyiv': 'за Києвом', 'Europe/Kiev': 'за Києвом', 'Europe/Warsaw': 'за Варшавою', 'Europe/Prague': 'за Прагою', 'Europe/Berlin': 'за Берліном' }[tz] || 'за місцевим часом закладу');
export const endLocal = v => hm(mins(v.local_start) + Math.round((Date.parse(v.ends_at) - Date.parse(v.starts_at)) / 60000));
const ACC = ['понеділок', 'вівторок', 'середу', 'четвер', 'пʼятницю', 'суботу', 'неділю'];
/** «на середу, 13 січня» */
export const onDay = s => `${ACC[wd(s) - 1]}, ${dm(s)}`;

/** До коли клієнт може сам скасувати чи перенести: кажемо це ще до запису. own: своя межа в годинах (оренда) */
export const cancelNote = (biz, slot, own, course) => { if (biz.cancel_deadline_min == null) return null; const t = Date.parse(slot.at) - (own != null ? own * 60 : biz.cancel_deadline_min) * 60000; if (t <= Date.now()) return 'До початку вже мало часу, тож скасувати чи перенести можна буде лише через заклад.'; const l = nowIn(biz.tz, new Date(t)); return `${course ? 'Скасувати' : 'Скасувати чи перенести'} онлайн можна до ${dm(l)}, ${l.slice(11, 16)}.`; };

/** Дати проживання: «9–11 січня», «30 грудня – 2 січня» */
export const span = (a, b) => a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${dm(b)}` : `${nb(dm(a))} – ${nb(dm(b))}`;

export { phoneErr, phoneFull, phoneParse, showPhone } from '../shared/phone.jsx';
export const mailErr = v => !v.trim() ? 'Напишіть адресу пошти' : !v.includes('@') ? 'В адресі бракує знака @' : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Перевірте адресу, після @ має бути щось на зразок gmail.com';

// ---------- календар на телефоні ----------
const stamp = s => new Date(s).toISOString().replace(/[-:]|\.\d{3}/g, '');
const esc = s => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const fold = line => { const out = []; let cur = '', n = 0; for (const c of line) { const b = new TextEncoder().encode(c).length; if (n + b > 74) { out.push(cur); cur = ' '; n = 1; } cur += c; n += b; } out.push(cur); return out.join('\r\n'); };
export const what = v => v.items.map(i => i.service).join(', ');
const whoAll = v => [...new Set(v.items.flatMap(i => i.resources).filter(r => r.kind === 'staff').map(r => r.name))];
export { whoAll };
export const icsText = (v, url) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hodynka//Booking//UK', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${v.visit_id}@hodynka`, `SEQUENCE:${v.version || 0}`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(v.starts_at)}`, `DTEND:${stamp(v.ends_at)}`, `SUMMARY:${esc(v.business + ': ' + what(v))}`, `DESCRIPTION:${esc([whoAll(v).join(', '), url && 'Перенести чи скасувати: ' + url].filter(Boolean).join('\n'))}`, ...(v.address ? [`LOCATION:${esc(v.address)}`] : []), ...(url ? [`URL:${url}`] : []), 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n');
export function saveIcs(v, url) {
  const a = document.createElement('a'), u = URL.createObjectURL(new Blob([icsText(v, url)], { type: 'text/calendar;charset=utf-8' }));
  a.href = u; a.download = `zapys-${v.local_start.slice(0, 10)}.ics`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
export const gcal = v => 'https://calendar.google.com/calendar/render?action=TEMPLATE&' + new URLSearchParams({ text: v.business + ': ' + what(v), dates: stamp(v.starts_at) + '/' + stamp(v.ends_at), location: v.address || '', details: whoAll(v).join(', ') });
export const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* немає доступу */ } a.remove(); return ok; } };
