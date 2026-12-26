// Усі дати тут «місцеві для бізнесу»: рядки YYYY-MM-DD та YYYY-MM-DDTHH:MM, без поясу телефону.
const p = n => String(n).padStart(2, '0');
const D = s => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)));
export const iso = d => `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
export const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const addMonths = (s, n) => { const d = D(s.slice(0, 7) + '-01'); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((D(b) - D(a)) / 864e5);
export const wd = s => (D(s).getUTCDay() + 6) % 7 + 1; // 1 = Пн
export const monday = s => addDays(s, 1 - wd(s));
export const daysInMonth = s => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0)).getUTCDate();
export const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
export const WDF = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'Пʼятниця', 'Субота', 'Неділя'];
export const MON = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
export const MONG = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
export const MONS = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
export const dayNum = s => +s.slice(8, 10);
export const dm = s => `${dayNum(s)} ${MONG[+s.slice(5, 7) - 1]}`;
export const full = s => `${WDF[wd(s) - 1]}, ${dm(s)}`;
export const monthTitle = s => MON[+s.slice(5, 7) - 1];
export const time = s => s.slice(11, 16);
export const mins = t => { const x = t.length > 5 ? t.slice(11, 16) : t; return +x.slice(0, 2) * 60 + +x.slice(3, 5); };
export const hm = m => `${p(Math.floor(m / 60) % 24)}:${p(m % 60)}`;
export const dur = m => { const h = Math.floor(m / 60), r = m % 60; return [h && `${h} год`, r && `${r} хв`].filter(Boolean).join(' ') || '0 хв'; };
/** Поточний місцевий час бізнесу як YYYY-MM-DDTHH:MM */
export const nowIn = (tz = 'Europe/Kyiv', at = new Date()) => { const o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).forEach(x => { o[x.type] = x.value; }); return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`; };
/** Місцевий час бізнесу → UTC ISO (з урахуванням літнього часу) */
export const toUtc = (local, tz = 'Europe/Kyiv') => { const want = Date.parse(local + ':00Z'); let t = want; for (let i = 0; i < 3; i++) t += want - Date.parse(nowIn(tz, new Date(t)) + ':00Z'); return new Date(t).toISOString(); };
export const relDay = (s, today) => { const n = diffDays(today, s); return n === 0 ? 'Сьогодні' : n === 1 ? 'Завтра' : n === -1 ? 'Учора' : WDF[wd(s) - 1]; };
export const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };
export const cnt = (n, ...f) => `${n} ${plural(n, ...f)}`;
export const money = (n, cur = 'UAH') => `${Math.round(n).toLocaleString('uk-UA').replace(/\s/g, '\u00a0')}\u00a0${{ UAH: '₴', PLN: 'zł', EUR: '€', USD: '$' }[cur] || cur}`;
/** Перші літери одного-двох слів. Лапки й інші знаки пропускаємо: «Березняк» → Б */
export const initials = s => (String(s || '').match(/[\p{L}\p{N}]+(?:['’ʼ-][\p{L}\p{N}]+)*/gu) || ['?']).slice(0, 2).map(x => x[0]).join('').toUpperCase();
/** +380 67 123 45 67 */
export const phoneFmt = s => { const d = (s || '').replace(/\D/g, ''); return d.length === 12 && d.startsWith('380') ? `+380 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : s || ''; };
/** Приймає 067…, 380…, +48…; повертає E.164 або null */
const TR = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia' };
export const slugify = s => s.toLowerCase().replace(/[а-яґєії]/g, c => TR[c] ?? '').replace(/[ʼ'’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
/** Змінний графік «2 через 2»: який з днів кола припадає на дату */
export const cycleDay = (c, date) => { const n = c.days.length; return c.days[((diffDays(c.from, date) % n) + n) % n]; };
