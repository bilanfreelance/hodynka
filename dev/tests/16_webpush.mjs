// Сповіщення в браузері: ключі, адреси, підпис. Справжніх серверів Apple і Google тут немає.
import { newKeys, webPush } from '../../supabase/functions/notify/webpush.js';
export default async t => {
  const { section, ok, eq, err, rpc, one, q, service, OLENA } = t;
  await section('Сповіщення в браузері: ключі й адреси', async () => {
    const key = await one('select key from internal.notify_key'), F = (p = {}) => service('notify_vapid', { p_key: key, p: JSON.stringify(p) });
    await err(rpc(null, 'push_key', {}), '42501', 'гість ключа не питає'); eq(await rpc(OLENA, 'push_key', {}), null, 'ще немає'); eq(await F(), null, 'функція бачить, що ключів немає');
    await err(rpc(OLENA, 'notify_vapid', { p_key: key }), '42501', 'власниця таємного ключа не дістане'); await err(service('notify_vapid', { p_key: 'x', p: '{}' }), 'FORBIDDEN', 'чужий ключ');
    const a = await newKeys(), b = await newKeys(); eq((await F(a)).pub, a.pub, 'створено'); eq((await F(b)).pub, a.pub, 'вдруге ключі не міняються'); eq(await rpc(OLENA, 'push_key', {}), a.pub, 'застосунок бачить лише відкритий');
    for (const r of ['anon', 'authenticated', 'service_role']) eq(await one(`select has_table_privilege($1, 'internal.web_push', 'select')`, [r]), false, r + ' таблиці не читає');
    const tok = (await rpc(OLENA, 'news_token', {})).token, put = u => rpc(null, 'set_push', { p_token: tok, p_push: u }), good = 'https://web.push.apple.com/QGuQyavXutnMH_-abc.123';
    for (const u of ['https://evil.example/x-long-enough', 'http://web.push.apple.com/abcdefghijk', 'https://web.push.apple.com.evil.ua/abcdef', 'https://169.254.169.254/latest/meta-data', 'https://evil.ua/?web.push.apple.com/aaaa', 'https://u@evil.ua/push.apple.com/aaaaa']) await err(put(u), 'BAD_INPUT', u);
    for (const u of [good, 'https://fcm.googleapis.com/fcm/send/abc:DEF-1_2', 'https://updates.push.services.mozilla.com/wpush/v2/gAAA', 'https://db5p.notify.windows.com/w/?token=BQ%2b', 'dQw4w9WgXcQ:APA91bExample-old-android-token']) { await put(u); eq(await one('select push from news_tokens where push=$1', [u]), u, 'приймаємо ' + u.slice(0, 34)); }
    await put('');
    // Підпис перевіряємо так, як це робить сервер сповіщень
    const calls = [], keys = await F(), saved = [], go = (st, text = '') => webPush(keys, good, 'mailto:x@example.com', async p => { saved.push(p); await F({ pass: p }); }, async (u, o) => { calls.push([u, o]); return new Response(st === 201 ? null : text, { status: st }); });
    eq(await go(201), 'ok', 'надіслано'); eq(await go(410), 'dead', 'адреси більше немає'); eq(await go(400, '{"reason":"VapidPkHashMismatch"}'), 'dead', 'інший ключ'); const ce = console.error; console.error = () => {}; eq(await go(503), 'retry', 'спробуємо ще'); console.error = ce;
    eq(saved.length, 1, 'одна перепустка на всі сигнали'); ok((await F()).passes['https://web.push.apple.com'].t, 'і вона в базі');
    const [, tk, k] = calls[0][1].headers.Authorization.match(/^vapid t=(\S+), k=(\S+)$/), [h, p, s] = tk.split('.'), raw = x => Buffer.from(x, 'base64url'); eq(k, a.pub, 'відкритий ключ');
    const pub = await crypto.subtle.importKey('raw', raw(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, raw(s), Buffer.from(h + '.' + p)), 'підпис справжній');
    const c = JSON.parse(raw(p)); eq([c.aud, c.sub, c.exp - Date.now() / 1000 < 86400], ['https://web.push.apple.com', 'mailto:x@example.com', true], 'дані перепустки'); eq([calls[0][1].method, calls[0][1].headers.TTL, calls[0][1].body], ['POST', '3600', undefined], 'вмісту немає');
    await q('delete from internal.web_push');
  });
};
