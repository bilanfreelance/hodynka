// Лише для розробки й тестів: несправжній Telegram. Памʼятає, що йому надіслали, і вміє відмовляти.
export function fakeTelegram(token, username) {
  const t = { sent: [], calls: [], hook: null, blocked: new Set(), next: null };
  /** Відповідь { status, body } на POST /bot<токен>/<метод> */
  t.handle = (pathname, body) => {
    const [, tok, method] = pathname.match(/^\/bot([^/]+)\/(\w+)$/) || []; t.calls.push(method);
    if (t.next) { const n = t.next; t.next = null; return n; }
    if (tok !== token) return { status: 401, body: { ok: false, error_code: 401, description: 'Unauthorized' } };
    if (method === 'getMe') return { status: 200, body: { ok: true, result: { id: 1, is_bot: true, username } } };
    if (method === 'setWebhook') { t.hook = body; return { status: 200, body: { ok: true, result: true } }; }
    if (method === 'sendMessage') {
      if (t.blocked.has(body.chat_id)) return { status: 403, body: { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' } };
      t.sent.push(body); return { status: 200, body: { ok: true, result: { message_id: t.sent.length } } };
    }
    return { status: 404, body: { ok: false, error_code: 404, description: 'Not Found' } };
  };
  return t;
}
let n = 1000;
export const message = (chat, text, id = ++n, type = 'private') => ({ update_id: id, message: { message_id: id, date: 0, chat: { id: chat, type }, from: { id: chat }, text } });
