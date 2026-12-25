// Сповіщення, коли Hodynka закрита: iPhone (іконка на початковому екрані) і браузер на компʼютері.
// Сигнал порожній, подробиці питаємо в бази. Сторінок не кешуємо: застосунок завжди свіжий.
import { API, KEY } from '../shared/config.js'; import { dm, time } from '../shared/dates.js';
const BOX = 'hdk-news', AT = './news-state', SCOPE = self.registration.scope;
const read = async () => { try { return await (await (await caches.open(BOX)).match(AT)).json(); } catch { return null; } };
const write = async v => (await caches.open(BOX)).put(AT, new Response(JSON.stringify(v)));
const TITLE = { new: 'Новий запис', cancelled: 'Запис скасовано', cancel_request: 'Просять скасувати запис', moved: 'Запис перенесено' };
self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
let line = Promise.resolve();                              // два сигнали поспіль не мають показати одне двічі
self.addEventListener('push', e => { line = line.then(news, news); e.waitUntil(line); });
async function news() {
  const icon = SCOPE + 'icon-192.png', show = (title, body, tag, url) => self.registration.showNotification(title, { body, tag, icon, badge: icon, lang: 'uk', data: { url } });
  const s = await read(); let xs = [];
  if (s?.token) try {
    const r = await fetch(`${API}/rest/v1/rpc/get_news`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY }, body: JSON.stringify({ p_token: s.token, p_since: s.since, p_more: true }) });
    if (r.ok) { const d = await r.json(), seen = s.seen || []; xs = d.items.filter(x => x.at > s.from && !seen.includes(x.visit_id + x.at)); const now = await read(); if (now?.token === s.token) await write({ ...s, since: d.now, seen: [...seen, ...xs.map(x => x.visit_id + x.at)].slice(-200) }); }
  } catch { /* немає мережі: скажемо загальними словами */ }
  // Apple забирає дозвіл, якщо на сигнал нічого не показати
  if (!xs.length) return show('Hodynka', 'Є новини. Відкрий, щоб подивитися', 'news', 'hodynka://go/news');
  for (const x of xs.slice(-5)) await (x.kind === 'info' ? show(x.title, x.body || '', x.visit_id, `hodynka://go/${x.go || 'news'}?b=${x.business_id}`)
    : show(TITLE[x.kind] || TITLE.new, [`${dm(x.local_start)}, ${time(x.local_start)}`, x.client_name, x.service].filter(Boolean).join(' · '), x.visit_id, 'hodynka://visit/' + x.visit_id));
}
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = e.notification.data?.url || 'hodynka://go/news', v = url.match(/visit\/([\w-]+)/), g = url.match(/go\/(\w+)(?:\?b=([\w-]+))?/);
  e.waitUntil((async () => {
    const w = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.startsWith(SCOPE));
    if (w) { w.postMessage({ open: url }); return w.focus().catch(() => {}); }
    return self.clients.openWindow(SCOPE + (v ? '?visit=' + v[1] : `?go=${g?.[1] || 'news'}${g?.[2] ? '&b=' + g[2] : ''}`));
  })());
});
