// Telegram-бот Hodynka: один на всіх. Відкрита функція, без JWT. Нічого не вирішує сама: відповідь складає база (bot_update).
// GET: перевірити токен і підключити бота. Відкривають у браузері після того, як додали секрет. Повторювати безпечно.
// POST: повідомлення від Telegram. Справжнє лише те, що має наш secret_token у заголовку.
// Токен лежить тільки в секреті функцій TELEGRAM_BOT_TOKEN: ні в базі, ні в коді, ні в журналах його немає.
const env = (k: string) => Deno.env.get(k) ?? '', BASE = env('WEB_URL') || 'https://bilanfreelance.github.io/hodynka/', API = env('TELEGRAM_API') || 'https://api.telegram.org', MAX = 100000;
const token = () => env('TELEGRAM_BOT_TOKEN').trim();
const say = (status: number, text: string) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
const rpc = async (fn: string, args: unknown) => {
  const k = env('SUPABASE_SERVICE_ROLE_KEY'), r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k, Authorization: `Bearer ${k}` }, body: JSON.stringify(args) });
  if (!r.ok) { await r.body?.cancel(); throw new Error(`${fn}: ${r.status}`); }
  return r.status === 204 ? null : r.json();
};
/** Секрет вебхука рахуємо з токена: окремо зберігати нічого, а новий токен одразу дає новий секрет */
const hook = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hodynka-hook:' + t)))].map(b => b.toString(16).padStart(2, '0')).join('');
const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i); return d === 0; };
/** Помилку показуємо без адреси: у ній токен */
const tg = async (t: string, method: string, body: unknown = {}) => {
  try { const r = await fetch(`${API}/bot${t}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return await r.json() as { ok: boolean; error_code?: number; result?: { username?: string } }; }
  catch { return { ok: false, error_code: 0 }; }
};

let last = { at: 0, text: '', status: 200 };
async function connect(): Promise<[number, string]> {
  const t = token();
  if (!t) { await rpc('bot_ready', { p_name: null }); return [200, 'Токена бота ще немає. Додайте секрет TELEGRAM_BOT_TOKEN і відкрийте цю сторінку ще раз.']; }
  const me = await tg(t, 'getMe');
  if (!me.ok) { if ([401, 404].includes(me.error_code!)) { await rpc('bot_ready', { p_name: null }); return [200, 'Telegram не прийняв токен. Скопіюйте його з BotFather ще раз.']; } return [502, 'Telegram зараз не відповідає. Спробуйте за хвилину.']; }
  const set = await tg(t, 'setWebhook', { url: `${env('SUPABASE_URL')}/functions/v1/bot`, secret_token: await hook(t), allowed_updates: ['message', 'my_chat_member'], max_connections: 10 });
  if (!set.ok) return [502, 'Бот справжній, але підключити його не вдалося. Спробуйте за хвилину.'];
  await rpc('bot_ready', { p_name: me.result!.username });
  return [200, `Готово. Бот @${me.result!.username} підключено, кнопка «Нагадати в Telegram» уже на сторінках запису.`];
}

Deno.serve(async (req: Request) => {
  if (req.method === 'GET') {
    // Сторінка відкрита всім, тож частіше ніж раз на 10 секунд Telegram не турбуємо
    if (Date.now() - last.at > 10000) { last = { at: Date.now(), text: 'Зачекайте кілька секунд і оновіть сторінку.', status: 200 }; try { const [status, text] = await connect(); last = { at: Date.now(), text, status }; } catch { last = { at: 0, text: 'База ще не готова: спершу оновіть її до версії 2.0.', status: 503 }; } }
    return say(last.status, last.text);
  }
  if (req.method !== 'POST') return say(405, '');
  const t = token(); if (!t || !same(req.headers.get('x-telegram-bot-api-secret-token') ?? '', await hook(t))) return say(403, '');
  if (Number(req.headers.get('content-length') ?? 0) > MAX) return say(200, '');                       // таке нам не потрібне, а повтор не допоможе
  let p: unknown; try { const s = await req.text(); if (s.length > MAX) return say(200, ''); p = JSON.parse(s); } catch { return say(200, ''); }
  try {
    const r = await rpc('bot_update', { p, p_base: BASE });
    return r ? Response.json({ method: 'sendMessage', ...r }) : say(200, '');                             // відповідь прямо в тілі: зайвий запит до Telegram не потрібен
  } catch (e) { console.error(String(e)); return say(500, ''); }                                          // Telegram повторить сам
});
