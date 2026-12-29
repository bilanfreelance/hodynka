// Власний контакт закладу: що це (телефон, пошта, посилання, просто текст), яка іконка і куди веде. Лише безпечні адреси
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const ICON = [[/(^|\.)(t\.me|telegram\.(me|org))$/, 'send'], [/instagram\.com$/, 'insta'], [/(viber\.com|wa\.me|whatsapp\.com|m\.me|messenger\.com)$/, 'chat'], [/(youtube\.com|youtu\.be|tiktok\.com)$/, 'tv'], [/(maps\.app\.goo\.gl|google\.[a-z.]+)$/, 'pin']];
export function contactOf(c) {
  const v = String(c.value || ''), k = c.kind;
  if (k === 'phone') return { icon: 'phone', href: 'tel:' + v.replace(/[^\d+]/g, '') };
  if (k === 'mail') return { icon: 'mail', href: 'mailto:' + v, show: v };
  if (k === 'link' && /^https?:\/\//i.test(v)) { const h = host(v); return { icon: (ICON.find(x => x[0].test(h)) || [0, 'link'])[1], href: v, show: v.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''), out: true }; }
  return { icon: 'chat', show: v };
}
/** Те саме, що робить база (internal.contacts_ok): номер, пошта, посилання чи текст. @імʼя: питаємо мережу */
export const kindOf = v => { const s = v.trim(), d = s.replace(/\D/g, ''); return !s ? '' : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? 'mail' : /^\+?[\d\s()\-.]+$/.test(s) && d.length >= 7 && d.length <= 15 ? 'phone' : /^@[\w.]{3,}$/.test(s) ? 'name' : /^https?:\/\/\S+$/i.test(s) || /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(s) ? 'link' : 'text'; };
