// Лист клієнту. Лише таблиці й стилі в атрибутах: так його однаково показують Gmail, пошта телефона і Outlook.
import { free } from './letters/free.js';
import { promo } from './letters/promo.js';
import { review } from './letters/review.js';
import { ask } from './letters/ask.js';
import { MON, DAY, esc, line, money, phone, frame, button, row, from } from './letters/frame.js';
const HEAD = {
  confirm: ['Ви записані', 'Чекаємо на вас. За добу до візиту надішлемо нагадування.', 'Ви записані'],
  reminder: ['Нагадуємо про візит', 'Уже скоро побачимося.', 'Нагадування'],
  moved: ['Запис перенесено', 'Ось новий час вашого візиту.', 'Запис перенесено'],
  cancelled: ['Запис скасовано', 'Цей час більше не за вами.', 'Запис скасовано'],
};
// Проживання (018): дати, а не години. Код дверей і Wi-Fi у лист не кладемо: їх видно на сторінці бронювання за добу до заїзду
const STAY = {
  confirm: ['Проживання заброньовано', 'Чекаємо на вас. За добу до заїзду надішлемо нагадування.', 'Проживання заброньовано'],
  reminder: ['Нагадуємо про заїзд', 'Уже скоро побачимося. Як доїхати й зайти, дивіться на сторінці бронювання.', 'Нагадування про заїзд'],
  moved: ['Бронювання змінено', 'Ось нові дати вашого проживання.', 'Бронювання змінено'],
  cancelled: ['Бронювання скасовано', 'Ці дати більше не за вами.', 'Бронювання скасовано'],
};
/** base: адреса сторінки запису. Повертає { from, subject, html, text } */
export function letter(job, base) {
  const other = { free, promo, review, ask }[job.kind]; if (other) return other(job, base);
  const { kind, manage, visit: v } = job;
  const [title, sub, subj] = (v.stay ? STAY : HEAD)[kind], [d, t] = v.local_start.split('T'), st = v.stay, dm = x => `${+x.slice(8)} ${MON[+x.slice(5, 7) - 1]}`, day = st ? `${dm(st.from)} – ${dm(st.to)}` : dm(d), wd = st ? st.unit : DAY[new Date(d + 'T12:00:00Z').getUTCDay()], end = v.local_end.slice(11), off = kind === 'cancelled';
  const who = [...new Set(v.items.flatMap(i => i.resources.filter(r => r.kind === 'staff').map(r => r.name)))], url = off ? `${base}?b=${encodeURIComponent(v.slug)}` : `${base}#v=${v.visit_id}.${manage}`, btn = off ? 'Записатися знову' : 'Перенести чи скасувати',
    at = st ? day : `${day} о ${t}`, span = st ? `Заїзд з ${st.check_in}, виїзд до ${st.late_out || st.check_out}` : `${t}–${end}`;
  const pt = v.extra?.point, map = pt ? `https://www.google.com/maps/dir/?api=1&destination=${pt.lat}%2C${pt.lng}` : v.address && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.business + ', ' + v.address)}`, soft = kind === 'confirm' && Date.parse(v.starts_at) - Date.now() < 26 * 36e5 ? 'Чекаємо на вас.' : sub;
  const due = v.total - (v.prepaid || 0) - (v.settled ? v.total : v.taken || 0);
  const html = frame({ business: v.business, title, sub: soft, preview: `${at}, ${v.business}`, color: off ? '#ECEBF1' : v.cover, foot: 'Лист надіслано, бо цю адресу вказали під час запису. Якщо це були не ви, просто не зважайте на нього.', body: `<div style="font-size:15px;line-height:20px;color:#6B6878">${esc(day)}, ${esc(wd)}</div>
<div style="font-size:${st ? '22px;line-height:28px' : '34px;line-height:40px'};letter-spacing:-.05em;color:#1F1D26;margin:2px 0 18px;${off ? 'text-decoration:line-through;' : ''}">${span}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row(st ? 'Місце' : 'Послуга', v.items.map(i => esc(i.service)).join('<br>'))}${who.length ? row('Майстер', who.map(esc).join('<br>')) : ''}${v.prepaid ? row('Сплачено онлайн', esc(money(v.prepaid, v.currency))) : ''}${due > 0 ? row('До сплати', esc(money(due, v.currency))) : v.covered > 0 && !off ? row('Оплата', 'Уже оплачено, доплачувати не потрібно') : ''}${map ? row('Адреса', `${v.address ? esc(v.address) + '<br>' : ''}<a href="${esc(map)}" style="color:#6D50E0;text-decoration:none">Прокласти маршрут</a>`) : ''}${v.phone ? row('Телефон', `<a href="tel:${esc(v.phone)}" style="color:#6D50E0;text-decoration:none">${esc(phone(v.phone))}</a>`) : ''}</table>
${button(url, btn)}` });
  const text = [title, '', `${day}, ${wd}, ${span}`, v.business, v.items.map(i => i.service).join(', '), who.join(', '), v.address, pt && !off && 'Маршрут: ' + map, v.phone && phone(v.phone), '', `${btn}: ${url}`].filter(x => x !== null && x !== undefined && x !== false).join('\n');
  return { from: from(v.business), subject: line(`${subj}: ${at}, ${v.business}`).slice(0, 150), html, text };
}
