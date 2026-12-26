// Запрошення повернутися: job.info (internal.promo_drain). Іде лише тим, хто сам погодився. Повертає { from, subject, html, text, headers }
import { button, esc, frame, from, line, phone, row } from './frame.js';
import { link } from './free.js';
export const DEFAULT = 'Ми давно не бачилися. Будемо раді знову вас прийняти: оберіть зручний день і час.';
export const promo = ({ info: i }, base) => {
  const url = link(base, i), off = `${base}#u=${i.token}`, say = i.text || DEFAULT, btn = i.items.length ? 'Записатися знову' : 'Обрати час', tel = i.phone && `<a href="tel:${esc(i.phone)}" style="color:#6D50E0;text-decoration:none">${esc(phone(i.phone))}</a>`;
  const table = `${i.services.length ? row('Минулого разу', i.services.map(esc).join('<br>')) : ''}${i.staff ? row('Майстер', esc(i.staff.name)) : ''}${tel ? row('Телефон', tel) : ''}`;
  const html = frame({ business: i.business, color: i.cover, title: 'Запрошуємо вас знову', sub: 'Чекаємо на вас.', preview: line(say).slice(0, 120),
    foot: `Лист надіслано, бо ви погодилися отримувати пропозиції від «${esc(i.business)}».<br><a href="${esc(off)}" style="color:#6B6878">Відписатися</a>`,
    body: `<div style="font-size:17px;line-height:25px;color:#1F1D26;margin:0 0 18px;overflow-wrap:anywhere">${esc(say).replace(/\n/g, '<br>')}</div>
${table && `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${table}</table>`}
${button(url, btn)}` });
  const text = [say, '', i.services.length && `Минулого разу: ${i.services.join(', ')}`, i.staff?.name, `${btn}: ${url}`, i.phone && phone(i.phone), '', i.business, `Відписатися: ${off}`].filter(x => x !== null && x !== undefined && x !== false && x !== 0).join('\n');
  // Поштові програми показують біля листа свою кнопку відписки: вона відкриває ту саму сторінку
  return { from: from(i.business), subject: line(`${i.business}: запрошуємо вас знову`).slice(0, 150), html, text, headers: { 'List-Unsubscribe': `<${off}>` } };
};
