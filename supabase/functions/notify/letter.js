// Лист клієнту. Лише таблиці й стилі в атрибутах: так його однаково показують Gmail, пошта телефона і Outlook.
import { free } from './letters/free.js';
import { promo } from './letters/promo.js';
import { review } from './letters/review.js';
import { ask } from './letters/ask.js';
import { MON, DAY, MON_EN, DAY_EN, esc, line, money, phone, frame, button, row, from } from './letters/frame.js';
const HEAD = {
  confirm: ['Ви записані', 'Чекаємо на вас. За добу до візиту надішлемо нагадування.', 'Ви записані'],
  reminder: ['Нагадуємо про візит', 'Уже скоро побачимося.', 'Нагадування'],
  moved: ['Запис перенесено', 'Ось новий час вашого візиту.', 'Запис перенесено'],
  cancelled: ['Запис скасовано', 'У цей час ми вас уже не чекаємо.', 'Запис скасовано'],
};
// Проживання (018): дати, а не години. Код дверей і Wi-Fi у лист не кладемо: їх видно на сторінці бронювання за добу до заселення
const STAY = {
  confirm: ['Проживання заброньовано', 'Чекаємо на вас. За добу до заселення надішлемо нагадування.', 'Проживання заброньовано'],
  reminder: ['Нагадуємо про заселення', 'Уже скоро побачимося. Як доїхати й зайти, дивіться на сторінці бронювання.', 'Нагадування про заселення'],
  moved: ['Бронювання змінено', 'Ось нові дати вашого проживання.', 'Бронювання змінено'],
  cancelled: ['Бронювання скасовано', 'У ці дні ми вас уже не чекаємо.', 'Бронювання скасовано'],
};
// Заняття й курси (024)
const CLASS = { ...HEAD, confirm: ['Ви записані', 'Чекаємо на вас. За добу до заняття надішлемо нагадування.', 'Ви записані'], reminder: ['Нагадуємо про заняття', 'Уже скоро побачимося.', 'Нагадування'], moved: ['Заняття перенесено', 'Ось новий час.', 'Заняття перенесено'], cancelled: ['Заняття скасовано', 'У цей час заняття не буде.', 'Заняття скасовано'] };
const COURSE = { ...CLASS, confirm: ['Ви записані на курс', 'Чекаємо на вас. За добу до кожного заняття надішлемо нагадування.', 'Ви записані на курс'] };
// Хто записувався англійською сторінкою, той і листи отримує англійською
const EN = {
  HEAD: { confirm: ['You are booked', 'See you soon. We will send a reminder a day before the visit.', 'You are booked'], reminder: ['A reminder about your visit', 'See you soon.', 'Reminder'], moved: ['Your booking has moved', 'Here is the new time of your visit.', 'Booking moved'], cancelled: ['Your booking is cancelled', 'This time is no longer held for you.', 'Booking cancelled'] },
  STAY: { confirm: ['Your stay is booked', 'See you soon. We will send a reminder a day before check-in.', 'Your stay is booked'], reminder: ['A reminder about your stay', 'See you soon. Directions and how to get in are on the booking page.', 'Check-in reminder'], moved: ['Your booking has changed', 'Here are the new dates of your stay.', 'Booking changed'], cancelled: ['Your booking is cancelled', 'These dates are no longer held for you.', 'Booking cancelled'] },
  CLASS: { confirm: ['You are booked', 'See you soon. We will send a reminder a day before the class.', 'You are booked'], reminder: ['A reminder about your class', 'See you soon.', 'Reminder'], moved: ['Your class has moved', 'Here is the new time.', 'Class moved'], cancelled: ['Your class is cancelled', 'It will not take place this time.', 'Class cancelled'] },
  COURSE: { confirm: ['You are booked for the course', 'See you soon. We will send a reminder a day before each class.', 'You are booked for the course'] },
};
const UK_T = { again: 'Записатися знову', change: 'Перенести чи скасувати', cancel: 'Подивитися чи скасувати', yes: 'Так, буду', at: 'о', in: (a, b) => `Заселення з ${a}, виселення до ${b}`, soon: 'Чекаємо на вас.', foot: 'Лист надіслано, бо цю адресу вказали під час запису. Якщо це були не ви, просто не зважайте на нього.', place: 'Місце', service: 'Послуга', cls: 'Заняття', course: 'Курс', dates: 'Дати', seats: 'Місць', who: 'Майстер', teacher: 'Веде', paid: 'Сплачено онлайн', due: 'До сплати', pay: 'Оплата', free: 'Уже оплачено, доплачувати не потрібно', all: 'Разом', addr: 'Адреса', route: 'Прокласти маршрут', tel: 'Телефон', way: 'Маршрут' };
const EN_T = { again: 'Book again', change: 'Move or cancel', cancel: 'View or cancel', yes: 'Yes, I will be there', at: 'at', in: (a, b) => `Check-in from ${a}, check-out by ${b}`, soon: 'See you soon.', foot: 'You received this email because this address was given with the booking. If it was not you, just ignore it.', place: 'Place', service: 'Service', cls: 'Class', course: 'Course', dates: 'Dates', seats: 'Places', who: 'Specialist', teacher: 'Teacher', paid: 'Paid online', due: 'To pay', pay: 'Payment', free: 'Already paid, nothing more to pay', all: 'Total', addr: 'Address', route: 'Get directions', tel: 'Phone', way: 'Directions' };
/** base: адреса сторінки запису. Повертає { from, subject, html, text } */
export function letter(job, base) {
  const other = { free, promo, review, ask }[job.kind]; if (other) return other(job, base);
  const { kind, manage, visit: v } = job, en = job.lang === 'en', T = en ? EN_T : UK_T, cls = v.class_session_id, course = v.course, set = v.stay ? 'STAY' : course ? 'COURSE' : cls ? 'CLASS' : 'HEAD', MN = en ? MON_EN : MON;
  // Кілька будиночків разом: у підтвердженні й нагадуванні всі, одна сума. Про зміну чи скасування лист лише про той, якого це стосується
  const more = ['confirm', 'reminder'].includes(kind) && v.stay ? (v.stay.party || []).filter(x => x.status === 'confirmed' && (kind === 'confirm' || x.from === v.stay.from)) : [], set1 = more.length > 0 && [{ items: v.items.map(i => i.service), total: v.total }, ...more], total = v.total + more.reduce((s, x) => s + x.total, 0), prepaid = (v.prepaid || 0) + more.reduce((s, x) => s + (x.prepaid || 0), 0);
  const [title, sub, subj] = en ? { ...EN.CLASS, ...EN[set] }[kind] : { STAY, COURSE, CLASS, HEAD }[set][kind], [d, t] = v.local_start.split('T'), st = v.stay, dm = x => `${+x.slice(8)} ${MN[+x.slice(5, 7) - 1]}`, day = st ? `${dm(st.from)} – ${dm(st.to)}` : dm(d), wd = st ? [st.unit, ...more.map(x => x.unit)].join(', ') : (en ? DAY_EN : DAY)[new Date(d + 'T12:00:00Z').getUTCDay()], end = v.local_end.slice(11), off = kind === 'cancelled';
  const who = [...new Set(v.items.flatMap(i => i.resources.filter(r => r.kind === 'staff').map(r => r.name)))], url = off ? `${base}?b=${encodeURIComponent(v.slug)}` : `${base}#v=${v.visit_id}.${manage}`, btn = off ? T.again : course ? T.cancel : T.change, yes = kind === 'reminder' && `${url}&y=1`, go = en ? off ? url.replace('?b=', '?lang=en&b=') : url.replace('#', '?lang=en#') : url, goYes = yes && (en ? yes.replace('#', '?lang=en#') : yes),
    at = st ? day : `${day} ${T.at} ${t}`, span = st ? T.in(st.check_in, st.late_out || st.check_out) : `${t}–${end}`;
  const pt = v.extra?.point, map = pt ? `https://www.google.com/maps/dir/?api=1&destination=${pt.lat}%2C${pt.lng}` : v.address && `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(/\d/.test(v.address) ? v.address : v.business + ', ' + v.address)}`, soft = kind === 'confirm' && Date.parse(v.starts_at) - Date.now() < 26 * 36e5 ? T.soon : sub;
  // Погодинно кілька обʼєктів, у кожного свій час: пишемо його поруч із назвою
  const own = !st && !course && new Set(v.items.map(i => i.starts_at)).size > 1, hhmm = x => { const m = (+t.slice(0, 2) * 60 + +t.slice(3, 5) + Math.round((Date.parse(x) - Date.parse(v.starts_at)) / 6e4)) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }, what = v.items.map(i => own ? `${i.service}, ${hhmm(i.starts_at)}–${hhmm(i.ends_at)}` : i.service);
  const many = course && kind === 'confirm' ? course.lessons.filter(x => x.status === 'confirmed').map(x => `${dm(x.local_start.slice(0, 10))}, ${x.local_start.slice(11)}`) : [];
  const due = total - prepaid - (v.settled ? v.total : v.taken || 0), list = set1 && set1.map(x => `${x.items.join(' + ')}: ${money(x.total, v.currency)}`);
  const html = frame({ business: v.business, title, sub: soft, preview: `${at}, ${v.business}`, color: off ? '#ECEBF1' : v.cover, lang: en && 'en', foot: T.foot, body: `<div style="font-size:15px;line-height:20px;color:#6B6878">${esc(day)}, ${esc(wd)}</div>
<div style="font-size:${st ? '22px;line-height:28px' : '34px;line-height:40px'};letter-spacing:-.05em;color:#1F1D26;margin:2px 0 18px;${off ? 'text-decoration:line-through;' : ''}">${span}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row(st ? T.place : course ? T.course : cls ? T.cls : T.service, course ? esc(course.name) : (list || what).map(esc).join('<br>'))}${list ? row(T.all, esc(money(total, v.currency))) : ''}${many.length > 1 ? row(T.dates, many.map(esc).join('<br>')) : ''}${v.seats > 1 ? row(T.seats, String(v.seats)) : ''}${who.length ? row(cls ? T.teacher : T.who, who.map(esc).join('<br>')) : ''}${prepaid ? row(T.paid, esc(money(prepaid, v.currency))) : ''}${due > 0 ? row(T.due, esc(money(due, v.currency))) : v.covered > 0 && !off ? row(T.pay, T.free) : ''}${map ? row(T.addr, `${v.address ? esc(v.address) + '<br>' : ''}<a href="${esc(map)}" style="color:#6D50E0;text-decoration:none">${T.route}</a>`) : ''}${v.phone ? row(T.tel, `<a href="tel:${esc(v.phone)}" style="color:#6D50E0;text-decoration:none">${esc(phone(v.phone))}</a>`) : ''}</table>
${goYes ? button(goYes, T.yes) + button(go, btn, true) : button(go, btn)}` });
  const text = [title, '', `${day}, ${wd}, ${span}`, v.business, course ? course.name : list ? [...list, `${T.all}: ${money(total, v.currency)}`].join('\n') : what.join(own ? '\n' : ', '), who.join(', '), v.address, many.length > 1 && `${T.dates}: ${many.join(', ')}`, pt && !off && `${T.way}: ${map}`, v.phone && phone(v.phone), '', goYes && `${T.yes}: ${goYes}`, `${btn}: ${go}`].filter(x => x !== null && x !== undefined && x !== false).join('\n');
  return { from: from(v.business), subject: line(`${subj}: ${at}, ${v.business}`).slice(0, 150), html, text };
}
