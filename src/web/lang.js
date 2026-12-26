// Друга мова сторінки запису. Словник en.json вантажиться окремим файлом і лише тим, хто обрав English (як саме підставляється, див. shared/tr.js).
// Назви послуг, імена й описи закладу лишаються такими, як їх написав власник.
import { hook, setup } from '../shared/tr.js'; export { tr } from '../shared/tr.js'; import { store } from '../shared/api.js'; import { BASE } from './lib.js';
const q = new URLSearchParams(location.search).get('lang'); if (q === 'en' || q === 'uk') store.set('hdk.lang', q);
export const EN = store.get('hdk.lang') === 'en';
export const setLang = l => { store.set('hdk.lang', l); const u = new URL(location.href); if (u.searchParams.has('lang')) { u.searchParams.delete('lang'); history.replaceState(history.state, '', u); } location.reload(); };

export async function loadLang() {
  if (!EN) return; document.documentElement.lang = 'en';
  try { await new Promise((ok, no) => { const s = document.createElement('script'); s.src = BASE + __EN__; s.onload = ok; s.onerror = no; document.head.append(s); }); setup(globalThis.__en); } catch { document.documentElement.lang = 'uk'; return; }
  hook();
}
