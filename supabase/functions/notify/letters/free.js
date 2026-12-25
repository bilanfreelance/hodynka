// Звільнився час: job.info від листа очікування (internal.tick_wait). Повертає { from, subject, html, text }
import { DAY, MON, button, esc, frame, from, line, phone, row } from './frame.js';
const day = d => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`, wd = d => DAY[new Date(d + 'T12:00:00Z').getUTCDay()];
/** Сторінка запису з уже вибраними послугами, майстром і днем */
export const link = (base, i) => `${base}?b=${encodeURIComponent(i.slug)}${i.items?.length ? `&s=${i.items.map(x => x.id + (x.min ? '~' + x.min : '')).join(',')}` : ''}${i.staff ? `&w=${i.staff.id}` : ''}${i.day ? `&d=${i.day}` : ''}`;
export const free = ({ info: i }, base) => {
  const url = link(base, i), off = `${base}#w=${i.token}`, tel = i.phone && `<a href="tel:${esc(i.phone)}" style="color:#6D50E0;text-decoration:none">${esc(phone(i.phone))}</a>`, last = i.last ? 'Це останній лист про це очікування.' : '';
  const html = frame({ business: i.business, color: i.cover, title: 'Звільнився час', sub: 'Ви просили повідомити. Час дістанеться тому, хто запишеться першим.', preview: `${day(i.day)} о ${i.times[0]}, ${i.business}`,
    foot: `${last ? last + '<br>' : ''}<a href="${esc(off)}" style="color:#6B6878">Більше не чекаю</a>`,
    body: `<div style="font-size:15px;line-height:20px;color:#6B6878">${esc(day(i.day))}, ${wd(i.day)}</div>
<div style="font-size:30px;line-height:38px;letter-spacing:-.04em;color:#1F1D26;margin:2px 0 18px">${i.times.map(t => `<span style="white-space:nowrap">${esc(t)}</span>`).join(', ')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${i.more ? row('Ще того дня', `інших годин: ${+i.more}`) : ''}${i.days.length ? row('Є час і', i.days.map(d => esc(day(d))).join('<br>')) : ''}${i.services.length ? row('Послуга', i.services.map(esc).join('<br>')) : ''}${i.staff ? row('Майстер', esc(i.staff.name)) : ''}${tel ? row('Телефон', tel) : ''}</table>
${button(url, 'Записатися')}` });
  const text = ['Звільнився час', '', `${day(i.day)}, ${wd(i.day)}: ${i.times.join(', ')}`, i.days.length && `Є час і ${i.days.map(day).join(', ')}`, i.business, i.services.join(', '), i.staff?.name, i.phone && phone(i.phone), '', 'Час дістанеться тому, хто запишеться першим.', `Записатися: ${url}`, last, '', `Більше не чекаю: ${off}`].filter(x => x !== null && x !== undefined && x !== false && x !== 0).join('\n');
  return { from: from(i.business), subject: line(`Звільнився час: ${day(i.day)} о ${i.times[0]}, ${i.business}`).slice(0, 150), html, text };
};
