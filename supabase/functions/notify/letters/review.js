// Прохання оцінити візит: job.info. Повертає { from, subject, html, text }
// Зірка лише відкриває сторінку з цією оцінкою; надсилає її людина сама, тож перевірка посилань поштою нічого не поставить.
import { DAY, MON, esc, frame, from, line } from './frame.js';
export function review(job, base) {
  const i = job.info, [d, t] = i.local_start.split('T'), day = `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`, wd = DAY[new Date(d + 'T12:00:00Z').getUTCDay()], url = `${base}#v=${encodeURIComponent(i.visit_id)}.${encodeURIComponent(i.manage)}`;
  const what = [(i.services || []).join(', '), (i.staff || []).join(', ')].filter(Boolean), why = 'Ви отримали цей лист, бо були на візиті й залишили свою пошту. Про кожен візит питаємо лише раз і не частіше, ніж раз на місяць. Не хочете оцінювати, просто не зважайте.';
  const star = n => `<td align="center" width="20%" style="padding:0 3px"><a href="${esc(`${url}&r=${n}`)}" title="${n} з 5" aria-label="Оцінка ${n} з 5" style="display:block;background:#ECEBFB;border-radius:18px;color:#6D50E0;text-decoration:none;font-size:36px;line-height:58px;font-family:Arial,sans-serif">&#9733;</a></td>`;
  const html = frame({ business: i.business, title: 'Як пройшов візит?', sub: 'Поставте оцінку. Це займе пів хвилини.', preview: `Оцініть візит ${day}, ${i.business}`, color: i.cover, foot: why, body: `<div style="font-size:15px;line-height:20px;color:#6B6878">${esc(day)}, ${wd}, ${esc(t)}</div>
<div style="font-size:18px;line-height:25px;font-weight:600;color:#1F1D26;margin:4px 0 20px">${what.map(esc).join('<br>')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed"><tr>${[1, 2, 3, 4, 5].map(star).join('')}</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:8px 4px 0;font-size:13px;line-height:18px;color:#6B6878">погано</td><td align="right" style="padding:8px 4px 0;font-size:13px;line-height:18px;color:#6B6878">чудово</td></tr></table>
<div style="margin-top:18px;font-size:14px;line-height:20px;color:#6B6878">Натисніть на зірку, і відкриється сторінка візиту. Там можна дописати кілька слів і надіслати.</div>` });
  const text = ['Як пройшов візит?', '', `${day}, ${wd}, ${t}`, i.business, ...what, '', `Оцінити: ${url}`, '', why].join('\n');
  return { from: from(i.business), subject: line(`Як пройшов візит? ${day}, ${i.business}`).slice(0, 150), html, text };
}
