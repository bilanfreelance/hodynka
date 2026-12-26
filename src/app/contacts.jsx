// Взяти людину з контактів телефону. Системне вікно показує контакти саме, застосунок бачить лише обраний, тож дозволів не треба
import { native } from '../shared/config.js'; import { Icon, toast } from '../shared/ui.jsx';
const web = () => !native && 'contacts' in navigator && 'ContactsManager' in window;
export const canPick = () => !!native?.pickContact || web();
const pick = () => native ? new Promise(ok => { window.__contact = x => { window.__contact = null; ok(x); }; native.pickContact(); }) : navigator.contacts.select(['name', 'tel'], { multiple: false }).then(l => l[0] ? { name: l[0].name?.[0] || '', phone: l[0].tel?.[0] || '' } : null, () => null);
export const FromContacts = ({ onPick, style }) => canPick() && <button type="button" class="chip" style={style} onClick={async () => { const c = await pick(); if (!c) return; const phone = (c.phone || '').replace(/[^\d+]/g, ''); if (!phone && !c.name) return toast('У цього контакту немає номера'); onPick({ name: (c.name || '').trim().slice(0, 100), phone }); }}><Icon n="users" s={18} />З контактів</button>;
