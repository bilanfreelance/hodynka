// Відповідь на прохання гостя: продовжити, виїхати пізніше, послуга (internal.ask_tell). Повертає { from, subject, html, text }
import { button, esc, frame, from, line, money, phone, row } from './frame.js';
export const ask = ({ info: i }, base) => {
  const url = `${base}#v=${encodeURIComponent(i.visit_id)}.${encodeURIComponent(i.manage)}`, tel = i.phone && `<a href="tel:${esc(i.phone)}" style="color:#6D50E0;text-decoration:none">${esc(phone(i.phone))}</a>`, sum = i.sum > 0 && money(i.sum, i.currency);
  const html = frame({ business: i.business, color: i.yes ? i.cover : '#ECEBF1', title: i.title, sub: i.text, preview: `${i.what}. ${i.business}`, foot: i.foot || 'Лист надіслано, бо ви надіслали цей запит зі сторінки свого бронювання.',
    body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row('Місце', esc(i.unit))}${row(i.label || 'Запит', esc(i.what))}${sum ? row('Доплата', esc(sum)) : ''}${i.note ? row('Відповідь закладу', esc(i.note)) : ''}${tel ? row('Телефон', tel) : ''}</table>
${button(url, i.btn || 'Відкрити бронювання')}` });
  const text = [i.title, '', i.text, '', i.business, i.unit, i.what, sum && `Доплата: ${sum}`, i.note && `Відповідь закладу: ${i.note}`, i.phone && phone(i.phone), '', `Бронювання: ${url}`].filter(x => x !== null && x !== undefined && x !== false).join('\n');
  return { from: from(i.business), subject: line(`${i.title}, ${i.business}`).slice(0, 150), html, text };
};
