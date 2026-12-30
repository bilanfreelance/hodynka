// Звільнився час: job.info від листа очікування (internal.tick_wait). Повертає { from, subject, html, text }
import { DAY, DAY_EN, MON, MON_EN, button, esc, frame, from, line, phone, row } from './frame.js';
const day = d => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`, wd = d => DAY[new Date(d + 'T12:00:00Z').getUTCDay()];
/** Сторінка запису з уже вибраними послугами, майстром і днем */
export const link = (base, i) => `${base}?b=${encodeURIComponent(i.slug)}${i.items?.length ? `&s=${i.items.map(x => x.id + (x.min ? '~' + x.min : '')).join(',')}` : ''}${i.staff ? `&w=${i.staff.id}` : ''}${i.day ? `&d=${i.day}` : ''}`;
/** Звільнилося житло на потрібні дати (internal.tick_stay_wait); мовою, якою гість просив повідомити */
const UK = { t: 'Дати звільнилися', sub: 'Ви просили повідомити. Дістанеться тому, хто забронює першим.', any: 'Є вільне житло', what: 'Житло', in: 'Заселення', out: 'Виселення', n: 'Скільки вас', tel: 'Телефон', go: 'Забронювати', off: 'Більше не чекаю', last: 'Це останній лист про це очікування.' };
const EN = { t: 'Your dates are free', sub: 'You asked us to let you know. The first one to book gets it.', any: 'A place is available', what: 'Place', in: 'Check-in', out: 'Check-out', n: 'Guests', tel: 'Phone', go: 'Book now', off: 'Stop waiting', last: 'This is the last email about these dates.' };
export const stayFree = ({ info: i }, base) => {
  const en = i.lang === 'en', T = en ? EN : UK, d = x => en ? `${+x.slice(8)} ${MON_EN[+x.slice(5, 7) - 1]}` : day(x), w = x => (en ? DAY_EN : DAY)[new Date(x + 'T12:00:00Z').getUTCDay()], l = en ? '&lang=en' : '';
  const url = `${base}?b=${encodeURIComponent(i.slug)}${i.unit_id ? `&u=${i.unit_id}` : ''}&from=${i.from}&to=${i.to}&g=${+i.guests || 1}${l}`, off = `${base}${en ? '?lang=en' : ''}#w=${i.token}`, tel = i.phone && `<a href="tel:${esc(i.phone)}" style="color:#6D50E0;text-decoration:none">${esc(phone(i.phone))}</a>`, name = i.unit || T.any, last = i.last ? T.last : '';
  const html = frame({ business: i.business, color: i.cover, title: T.t, sub: T.sub, preview: `${name}, ${d(i.from)} – ${d(i.to)}`, lang: i.lang, foot: `${last ? last + '<br>' : ''}<a href="${esc(off)}" style="color:#6B6878">${T.off}</a>`,
    body: `<div style="font-size:28px;line-height:34px;letter-spacing:-.04em;color:#1F1D26;margin:2px 0 18px">${esc(name)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row(T.in, `${esc(d(i.from))}, ${w(i.from)}`)}${row(T.out, `${esc(d(i.to))}, ${w(i.to)}`)}${row(T.n, String(+i.guests || 1))}${tel ? row(T.tel, tel) : ''}</table>
${button(url, T.go)}` });
  const text = [T.t, '', name, `${T.in}: ${d(i.from)}`, `${T.out}: ${d(i.to)}`, `${T.n}: ${+i.guests || 1}`, i.business, i.phone && phone(i.phone), '', T.sub, `${T.go}: ${url}`, last, '', `${T.off}: ${off}`].filter(x => x !== null && x !== undefined && x !== false).join('\n');
  return { from: from(i.business), subject: line(`${T.t}: ${name}, ${d(i.from)} – ${d(i.to)}`).slice(0, 150), html, text };
};
export const free = (job, base) => {
  if (job.info.stay) return stayFree(job, base);
  const { info: i } = job;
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
