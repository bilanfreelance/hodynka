import { API, KEY, WEB, native } from './config.js';

const SKEY = 'hdk.session', memory = {};
export const store = {
  get(k) { try { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch { return memory[k] ?? null; } },
  set(k, v) { memory[k] = v; try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватний режим */ } },
  clear(prefix) { try { Object.keys(localStorage).filter(k => k.startsWith(prefix)).forEach(k => localStorage.removeItem(k)); } catch { /* ok */ } for (const k in memory) if (k.startsWith(prefix)) delete memory[k]; },
};

let session = store.get(SKEY), refreshing = null;
const subs = new Set();
export const getSession = () => session;
export const onSession = f => (subs.add(f), () => subs.delete(f));
function setSession(s) {
  session = s && s.access_token ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user: s.user || session?.user } : null;
  store.set(SKEY, session); subs.forEach(f => f(session));
}
// Інша вкладка могла вже оновити токен
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key === SKEY) { session = store.get(SKEY); subs.forEach(f => f(session)); } });

export class ApiError extends Error { constructor(code, detail, status) { super(code); this.code = code; this.detail = detail; this.status = status; } }

async function http(path, { method = 'POST', body, token, timeout = 20000, headers } = {}) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout);
  let r, j;
  try {
    r = await fetch(API + path, { method, signal: ac.signal, cache: 'no-store', headers: { apikey: KEY, 'Content-Type': 'application/json', ...headers, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined || body instanceof Blob ? body : JSON.stringify(body) });
    const text = await r.text(); try { j = text ? JSON.parse(text) : null; } catch { j = null; }
  } catch { throw new ApiError('OFFLINE'); } finally { clearTimeout(t); }
  if (!r.ok) throw new ApiError((j && (j.error_code || j.message || j.msg || j.error)) || 'HTTP_' + r.status, j && (j.details || j.msg || j.error_description), r.status);
  return j;
}

export async function refresh() {
  if (!session?.refresh_token) return null;
  refreshing ||= (async () => {
    const mine = session.refresh_token, latest = store.get(SKEY);
    if (latest && latest.refresh_token !== mine && latest.expires_at - Date.now() / 1000 > 60) { session = latest; return session; }
    try { setSession(await http('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: mine } })); return session; }
    catch (e) { if (e.code !== 'OFFLINE' && e.status < 500 && e.status !== 429) setSession(null); throw e; }
  })().finally(() => { refreshing = null; });
  return refreshing;
}
async function token() {
  if (!session) return null;
  if (session.expires_at - Date.now() / 1000 < 60) await refresh();
  return session?.access_token;
}

/** Сторінка клієнта підписує свої запити: за цим база розуміє, що змінив саме клієнт, а не заклад */
let client; export const setClient = v => { client = v; };
/** Виклик функції бази. auth:false — навмисно як гість. */
/** Англійській потрібно знати, що вписали люди: ці тексти не перекладаємо (див. app/lang.js) */
let seen = v => v; export const onData = f => { seen = f; };
export async function rpc(fn, args = {}, { auth = true, retry = true } = {}) {
  const t = auth ? await token() : null;
  try { return seen(await http('/rest/v1/rpc/' + fn, { body: args, token: t, headers: client && { 'X-Client-Info': client } })); }
  catch (e) {
    if (e.status === 401 && t && retry) { await refresh(); return rpc(fn, args, { auth, retry: false }); }
    if (e.code === 'RETRY' && retry) { await new Promise(r => setTimeout(r, 250)); return rpc(fn, args, { auth, retry: false }); }
    throw e;
  }
}

/** Фото у сховищі: кожен бізнес має свою теку */
const box = async (path, o) => { try { return await http('/storage/v1/object/' + path, { ...o, token: await token() }); } catch (e) { throw e.code === 'OFFLINE' ? e : new ApiError('PHOTO_FAILED', e.code, e.status); } };
export const files = {
  put: (path, blob) => box('photos/' + path, { body: blob, timeout: 60000, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000' } }),
  /** kind: cover | logo | work | face, без нього всі фото бізнесу */
  list: async (biz, kind = '') => (await box('list/photos', { body: { prefix: biz, limit: 100, ...(kind && { search: kind }), sortBy: { column: 'created_at', order: 'desc' } } })).filter(x => x.name.startsWith(kind) && x.name.endsWith('.jpg')).map(x => biz + '/' + x.name),
  drop: async paths => paths.length ? box('photos', { method: 'DELETE', body: { prefixes: paths.flatMap(p => /\/(unit|svc)-/.test(p) ? [p, p.replace('/unit-', '/mini-').replace('/svc-', '/svm-')] : [p]) } }) : null,
};

/** Спершу кеш, потім свіже. cb(data, {stale}) може спрацювати двічі. Повертає свіже або кидає, якщо й кешу нема. */
export async function cached(key, load, cb) {
  const k = 'hdk.c.' + key, old = store.get(k); if (old != null) { cb(old, { stale: true }); mark(key, 1); }
  try { const v = await load(); store.set(k, v); cb(v, { stale: false }); return v; }
  catch (e) { if (old == null || e.code !== 'OFFLINE') throw e; return old; } finally { if (old != null) mark(key, -1); }
}
/** Показуємо збережене, а свіже ще їде: поки так, дії з цими даними недоступні. watchStale(f): f(чи чекаємо на календар або проживання) */
const waits = new Map(), ears = new Set(), mark = (k, n) => { if (!/^(cal|stays)\./.test(k)) return; const v = (waits.get(k) || 0) + n; v > 0 ? waits.set(k, v) : waits.delete(k); ears.forEach(f => f(waits.size > 0)); };
export const watchStale = f => { ears.add(f); f(waits.size > 0); return () => ears.delete(f); };
export const uid = () => [...crypto.getRandomValues(new Uint8Array(20))].map(b => b.toString(16).padStart(2, '0')).join('');

// ---------- вхід ----------
export const authSettings = () => http('/auth/v1/settings', { method: 'GET' });
export async function verifyCode(email, code) { setSession(await http('/auth/v1/verify', { body: { type: 'email', email: email.trim().toLowerCase(), token: code } })); return session; }
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function challenge() { const v = b64(crypto.getRandomValues(new Uint8Array(48))); store.set('hdk.pkce', v); return b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))); }
const here = () => native ? 'hodynka://auth' : location.href.split(/[?#]/)[0];
/** У листі код, посилання або обидва (залежить від шаблону). Код → verifyCode, посилання повертає ?code=… → finishGoogle */
export async function sendCode(email) {
  return http('/auth/v1/otp?redirect_to=' + encodeURIComponent(here()), { body: { email: email.trim().toLowerCase(), create_user: true, code_challenge: await challenge(), code_challenge_method: 's256' } });
}
export async function googleUrl(back) {
  const ch = await challenge();
  return `${API}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(back)}&code_challenge=${ch}&code_challenge_method=s256`;
}
/** back: адреса повернення; у застосунку вхід іде через системний браузер, бо Google забороняє WebView */
export async function signInGoogle(back = here()) {
  const url = await googleUrl(back);
  native ? native.openUrl(url) : location.assign(url);
}
export async function finishGoogle(url) {
  const q = new URL(url).searchParams, code = q.get('code');
  if (!code) { if (q.get('error')) throw new ApiError('GOOGLE_FAILED', q.get('error_description')); return null; }
  setSession(await http('/auth/v1/token?grant_type=pkce', { body: { auth_code: code, code_verifier: store.get('hdk.pkce') } })); store.set('hdk.pkce', null); return session;
}
export async function signOut() {
  const t = session?.access_token, n = store.get('hdk.news');
  if (n) await rpc('revoke_news_token', { p_token: n }).catch(() => {});
  if (t) await http('/auth/v1/logout?scope=local', { token: t }).catch(() => {});
  store.clear('hdk.c.'); store.set('hdk.news', null); native?.setNews?.(''); setSession(null);
}

const TEXT = {
  PHOTO_FAILED: 'Не вдалося зберегти фото. Спробуй ще раз', OFFLINE: 'Немає звʼязку. Перевір інтернет і спробуй ще раз', SLOT_TAKEN: 'Цей час щойно зайняли. Обери інший', OUTSIDE_HOURS: 'Це поза робочим часом',
  TOO_SOON: 'До цього часу лишилося замало. Обери пізніший', TOO_FAR: 'Так далеко запис ще не відкрито', CONTACT_REQUIRED: 'Потрібен контакт, щоб попередити про зміни', TOO_MANY_BOOKINGS: 'На цей номер уже забагато майбутніх записів',
  VERSION_CONFLICT: 'Запис щойно змінили. Онови екран', FORBIDDEN: 'Немає доступу до цієї дії', NOT_FOUND: 'Не знайдено', WRONG_STATUS: 'Цей запис уже змінено', SLUG_TAKEN: 'Така адреса вже зайнята', TOO_MANY_BUSINESSES: 'Можна створити до трьох бізнесів',
  STAFF_CANNOT_DO_SERVICE: 'Цей майстер не виконує послугу', NO_SUITABLE_RESOURCE: 'Немає кому або де виконати цю послугу', LOGIN_REQUIRED: 'Спершу увійди', INVITE_EXPIRED: 'Запрошення вже не діє', PRICE_CHANGED: 'Ціна змінилася. Перевір і підтверди ще раз',
  BUSINESS_SUSPENDED: 'Онлайн-запис зараз вимкнено', ONLINE_DISABLED: 'Онлайн-запис зараз вимкнено', DAILY_LIMIT: 'На сьогодні онлайн-записи закінчилися', CLIENT_BLOCKED: 'Онлайн-запис недоступний. Зателефонуйте, будь ласка', ALREADY_CLAIMED: 'Цей запис уже в іншому кабінеті',
  LEVEL_IN_USE: 'Цей рівень ще має хтось із майстрів', LAST_OWNER: 'У бізнесі має лишитися власник', PHONE_TAKEN: 'Клієнт із таким телефоном уже є', EMAIL_TAKEN: 'Клієнт із такою поштою вже є', LIMIT_REACHED: 'Більше додати вже не можна. Видали щось зайве', ALREADY_LINKED: 'Ти вже привʼязаний до іншого майстра', RESOURCE_TAKEN: 'Цей майстер уже має свій вхід', NEWS_TOKEN_INVALID: 'Сповіщення треба ввімкнути ще раз',
  PASS_NOT_FOUND: 'Такого коду немає. Перевір літери й цифри', PASS_CANCELLED: 'Цей продаж скасовано, списати з нього не можна', PASS_EXPIRED: 'Термін дії закінчується раніше за цей візит', PASS_EMPTY: 'Тут уже нічого не лишилося', PASS_OTHER_SERVICE: 'Цей абонемент на інші послуги', PASS_OTHER_CLIENT: 'Це абонемент іншого клієнта', PASS_USED: 'З нього вже списали. Спершу поверни списане на екрані запису',
  QR_OLD: 'Цей код уже замінено', ASK_DONE: 'На цей запит уже відповіли',
  ITEM_COVERED: 'За цю послугу вже заплачено абонементом', NOTHING_TO_PAY: 'За цей запис уже нема чого платити', VISIT_PAID: 'Запис уже оплачено. Щоб змінити суму, спершу натисни «Повернути»', WAITS_PREPAY: 'Запис ще чекає на передоплату. Суму можна змінити після неї', DISCOUNT_TOO_BIG: 'Знижка більша за те, що лишилося сплатити', TYPE_ARCHIVED: 'Цей абонемент уже в архіві. Обери інший',
  WAIT_LIMIT: 'Ця людина вже чекає на три різні записи', INVITED_RECENTLY: 'Цій людині вже писали за останні 30 днів', NO_CONSENT: 'Ця людина не погоджувалася на листи', NOT_LAPSED: 'Ця людина вже записалася або нещодавно була',
  DATES_TAKEN: 'Ці дати вже зайняті. Обери інші', STAY_ONLY: 'Це беруть лише разом із проживанням. Відкрий бронювання гостя й додай там', UNIT_UNFIT: 'У бронюванні є чан чи сауна, що належать іншому будиночку. Спершу прибери їх', MIN_NIGHTS: 'На ці дати потрібно більше ночей', TOO_MANY_GUESTS: 'Стільки гостей тут не вміститься', BEDS_TAKEN: 'Стільки вільних лежаків на цей час немає', KIDS_NOT_ALLOWED: 'Тут приймають лише дорослих', OUTSIDE_STAY: 'Цей час поза датами проживання', PACKAGE_NIGHTS: 'Для цього пакета потрібно більше ночей',
  PACKAGE_UNFIT: 'Цей пакет тут не діє', ADDON_UNFIT: 'Цієї додаткової послуги тут немає', AGREE_REQUIRED: 'Постав позначку, що правила підходять', UNKNOWN_UNIT: 'Такого обʼєкта вже немає', UNIT_HAS_STAYS: 'Тут ще є майбутні бронювання. Обʼєкт можна сховати', USE_UNIT: 'Це здають в оренду. Зміни його в розділі «Що здаю в оренду»',
  CLASS_CONFLICT: 'На цей час хтось або щось уже зайняте', CLASS_SEATS: 'Уже записалося більше людей. Менше місць поставити не можна', CLASS_FULL: 'Вільних місць уже немає', ALREADY_BOOKED: 'Ця людина вже записана на це заняття', CLASS_HAS_VISITS: 'Спершу проведи або скасуй майбутні заняття', COURSE_MOVE: 'Заняття курсу не скасовують окремо. Перенеси його на інший день', COURSE_STARTED: 'Курс уже почався', USE_COURSE: 'Це заняття курсу. Запиши людину на весь курс', LAST_ITEM: 'Це останнє в записі. Скасуй увесь запис', HUMAN: 'Не вдалося перевірити браузер. Онови сторінку і спробуй ще раз',
  USE_STAY_CHANGE: 'Дати проживання змінюються на екрані бронювання', PREPAID_MORE: 'Гість уже вніс більше за нову суму. Спершу поверни різницю',
  BAD_LINK: 'Це посилання не підходить. Скопіюй його ще раз', NO_REWARD: 'Знижки за друга вже немає',
  PREPAY_NO_KEYS: 'Спершу підключи спосіб оплати', PREPAY_CURRENCY: 'Оплата онлайн працює лише з гривнею',
  MONO_TOKEN: 'Банк не прийняв токен. Скопіюй його ще раз повністю', MONO_BANK: 'Банк зараз не відповідає. Спробуй за хвилину',
  otp_expired: 'Код неправильний або застарів', email_address_not_authorized: 'На цю пошту коди поки не надсилаються', over_email_send_rate_limit: 'Забагато листів. Спробуй за кілька хвилин', over_request_rate_limit: 'Забагато спроб. Зачекай хвилину', email_address_invalid: 'Перевір адресу пошти', validation_failed: 'Перевір адресу пошти', GOOGLE_FAILED: 'Не вдалося увійти через Google', refresh_token_not_found: 'Увійди ще раз',
};
/** Що саме не прийняла база: назва поля для людини. Немає в списку, то кажемо технічну назву, щоб можна було підказати */
const FIELD = {
  name: 'назва', price: 'ціна', price_weekend: 'ціна у вихідні', stay_price: 'ціна для тих, хто проживає', day_price: 'ціна за добу', cleaning: 'прибирання', deposit: 'застава', extra_guest: 'доплата за гостя', guests: 'скільки гостей', guests_in: 'скільки гостей у ціні', min_nights: 'найменше ночей', min_nights_weekend: 'найменше ночей у вихідні', min_hours: 'найменше годин', max_hours: 'найбільше годин', gap_min: 'перерва після гостей', check_in: 'час заселення', check_out: 'час виселення',
  pair: 'умови другого способу здавати', note: 'опис', notes: 'нотатка', link: 'посилання', photo: 'фото', photos: 'фото', amenities: 'зручності', tags: 'свої позначки', rules: 'правила', pet_fee: 'доплата за тварину', arrival: 'як дістатися', door_code: 'код дверей', wifi_name: 'назва Wi-Fi', wifi_pass: 'пароль Wi-Fi', cancel_hours: 'скасування', week: 'години роботи', hours: 'години', intervals: 'години', loungers: 'лежаки', lounger_price: 'ціна лежака', crowd: 'скільки людей разом', for_units: 'хто може брати', house_id: 'де стоїть',
  phone: 'телефон', email: 'пошта', address: 'адреса', text: 'текст', date: 'дата', from: 'дата заселення', till: 'до якого дня', until: 'до якого часу', start: 'час початку', days: 'дні', percent: 'відсоток', discount: 'знижка', amount: 'сума', paid: 'оплата', seats: 'кількість місць', kids: 'діти', services: 'послуги', addons: 'додатково', units: 'обʼєкти', items: 'склад', minutes: 'тривалість', duration: 'тривалість', step_min: 'крок запису', arrive: 'час заселення', instagram: 'Instagram',
};
/** Поле з відповіді бази: 'pair.price' → 'price' */
export const badField = e => e?.code === 'BAD_INPUT' && typeof e.detail === 'string' ? e.detail.split('.').pop() : '';
const badText = e => { const k = badField(e); return k ? `Не вдалося зберегти. Перевір поле «${FIELD[k] || k}»` : 'Перевір введені дані'; };
export const errText = e => TEXT[e?.code] || (e?.code === 'BAD_INPUT' ? badText(e) : 'Щось пішло не так. Спробуй ще раз');
export { WEB };
