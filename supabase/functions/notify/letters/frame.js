// Спільний вигляд усіх листів
export const MON = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
export const DAY = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота'];
export const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const line = s => String(s ?? '').replace(/\s+/g, ' ').trim();
export const money = (n, c) => `${Number(n).toLocaleString('uk-UA').replace(/\s/g, '\u00a0')}\u00a0${c === 'UAH' ? '₴' : c}`;
export const phone = p => String(p).replace(/^\+380(\d\d)(\d{3})(\d\d)(\d\d)$/, '+380 $1 $2 $3 $4');
const COLOR = { rose: '#F7D3DF', peach: '#FCD9C0', lemon: '#F9F98F', mint: '#C9E8D4', sky: '#C5DADE', night: '#DAD8F6' };


export const row = (a, b) => `<tr><td style="padding:14px 0;border-top:1px solid #ECEBF1;font-size:15px;line-height:22px;color:#6B6878;vertical-align:top;width:104px">${a}</td><td style="padding:14px 0;border-top:1px solid #ECEBF1;font-size:15px;line-height:22px;color:#1F1D26;font-weight:600;text-align:right">${b}</td></tr>`;
export const button = (url, text, soft) => `<a href="${esc(url)}" style="display:block;margin-top:${soft ? 8 : 14}px;background:${soft ? '#ECEBF1' : '#6D50E0'};color:${soft ? '#1F1D26' : '#FFFFFF'};text-decoration:none;text-align:center;font-size:16px;line-height:24px;font-weight:600;padding:15px;border-radius:99px">${esc(text)}</a>`;
/** body і foot: готовий HTML (чужий текст пропускати через esc); решта — звичайний текст. color: назва обкладинки або #код */
export const frame = ({ business, title, sub, preview, body, foot, color, lang }) => `<!doctype html><html lang="${lang || 'uk'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;background:#F7F7F9;font-family:Mulish,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;letter-spacing:-.01em">
<div style="display:none;max-height:0;overflow:hidden">${esc(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F7F9"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="background:${/^#[0-9A-F]{6}$/i.test(color) ? color : COLOR[color] || '#DAD8F6'};border-radius:28px 28px 0 0;padding:28px 24px;color:#1F1D26">
<div style="font-size:15px;line-height:20px;font-weight:600">${esc(business)}</div>
<div style="font-size:36px;line-height:38px;letter-spacing:-.05em;margin-top:56px">${esc(title)}</div>
<div style="font-size:15px;line-height:22px;margin-top:10px;color:#46425A">${esc(sub)}</div></td></tr>
<tr><td style="background:#FFFFFF;border-radius:0 0 28px 28px;padding:24px">
${body}</td></tr>
<tr><td style="padding:18px 24px;font-size:13px;line-height:19px;color:#6B6878;text-align:center">${foot}<br>Hodynka</td></tr>
</table></td></tr></table></body></html>`;
/** Імʼя відправника й тема без переносів і лапок */
export const from = s => line(s).replace(/["<>\\,;:@]/g, '').slice(0, 60);
