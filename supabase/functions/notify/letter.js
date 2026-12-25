// Лист клієнту. Лише таблиці й стилі в атрибутах: так його однаково показують Gmail, пошта телефона і Outlook.
const MON = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const DAY = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const line = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const money = (n, c) => `${Number(n).toLocaleString('uk-UA').replace(/\s/g, '\u00a0')}\u00a0${c === 'UAH' ? '₴' : c}`;
const phone = p => String(p).replace(/^\+380(\d\d)(\d{3})(\d\d)(\d\d)$/, '+380 $1 $2 $3 $4');
const HEAD = {
  confirm: ['Ви записані', 'Чекаємо на вас. За добу до візиту надішлемо нагадування.', 'Ви записані'],
  reminder: ['Нагадуємо про візит', 'Уже скоро побачимося.', 'Нагадування'],
  moved: ['Запис перенесено', 'Ось новий час вашого візиту.', 'Запис перенесено'],
  cancelled: ['Запис скасовано', 'Цей час більше не за вами.', 'Запис скасовано'],
};
const COLOR = { rose: '#F7D3DF', peach: '#FCD9C0', lemon: '#F9F98F', mint: '#C9E8D4', sky: '#C5DADE', night: '#DAD8F6' };

/** base: адреса сторінки запису. Повертає { from, subject, html, text } */
export function letter({ kind, manage, visit: v }, base) {
  const [title, sub, subj] = HEAD[kind], [d, t] = v.local_start.split('T'), day = `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`, wd = DAY[new Date(d + 'T12:00:00Z').getUTCDay()], end = v.local_end.slice(11), off = kind === 'cancelled';
  const who = [...new Set(v.items.flatMap(i => i.resources.filter(r => r.kind === 'staff').map(r => r.name)))], url = off ? `${base}?b=${encodeURIComponent(v.slug)}` : `${base}#v=${v.visit_id}.${manage}`, btn = off ? 'Записатися знову' : 'Перенести чи скасувати';
  const map = v.address && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.business + ', ' + v.address)}`, soft = kind === 'confirm' && Date.parse(v.starts_at) - Date.now() < 26 * 36e5 ? 'Чекаємо на вас.' : sub;
  const row = (a, b) => `<tr><td style="padding:14px 0;border-top:1px solid #ECEBF1;font-size:15px;line-height:22px;color:#6B6878;vertical-align:top;width:104px">${a}</td><td style="padding:14px 0;border-top:1px solid #ECEBF1;font-size:15px;line-height:22px;color:#1F1D26;font-weight:600;text-align:right">${b}</td></tr>`;
  const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;background:#F7F7F9;font-family:Mulish,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;letter-spacing:-.01em">
<div style="display:none;max-height:0;overflow:hidden">${esc(`${day} о ${t}, ${v.business}`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F7F9"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="background:${off ? '#ECEBF1' : COLOR[v.cover] || '#DAD8F6'};border-radius:28px 28px 0 0;padding:28px 24px;color:#1F1D26">
<div style="font-size:15px;line-height:20px;font-weight:600">${esc(v.business)}</div>
<div style="font-size:36px;line-height:38px;letter-spacing:-.05em;margin-top:56px">${esc(title)}</div>
<div style="font-size:15px;line-height:22px;margin-top:10px;color:#46425A">${esc(soft)}</div></td></tr>
<tr><td style="background:#FFFFFF;border-radius:0 0 28px 28px;padding:24px">
<div style="font-size:15px;line-height:20px;color:#6B6878">${esc(day)}, ${wd}</div>
<div style="font-size:34px;line-height:40px;letter-spacing:-.05em;color:#1F1D26;margin:2px 0 18px;${off ? 'text-decoration:line-through;' : ''}">${t}–${end}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row('Послуга', v.items.map(i => esc(i.service)).join('<br>'))}${who.length ? row('Майстер', who.map(esc).join('<br>')) : ''}${v.total ? row('До сплати', esc(money(v.total, v.currency))) : ''}${v.address ? row('Адреса', `<a href="${esc(map)}" style="color:#6D50E0;text-decoration:none">${esc(v.address)}</a>`) : ''}${v.phone ? row('Телефон', `<a href="tel:${esc(v.phone)}" style="color:#6D50E0;text-decoration:none">${esc(phone(v.phone))}</a>`) : ''}</table>
<a href="${esc(url)}" style="display:block;margin-top:14px;background:#6D50E0;color:#FFFFFF;text-decoration:none;text-align:center;font-size:16px;line-height:24px;font-weight:600;padding:15px;border-radius:99px">${btn}</a></td></tr>
<tr><td style="padding:18px 24px;font-size:13px;line-height:19px;color:#6B6878;text-align:center">Лист надіслано, бо цю адресу вказали під час запису. Якщо це були не ви, просто не зважайте на нього.<br>Hodynka</td></tr>
</table></td></tr></table></body></html>`;
  const text = [title, '', `${day}, ${wd}, ${t}–${end}`, v.business, v.items.map(i => i.service).join(', '), who.join(', '), v.address, v.phone && phone(v.phone), '', `${btn}: ${url}`].filter(x => x !== null && x !== undefined && x !== false).join('\n');
  return { from: line(v.business).replace(/["<>\\,;:@]/g, '').slice(0, 60), subject: line(`${subj}: ${day} о ${t}, ${v.business}`).slice(0, 150), html, text };
}
