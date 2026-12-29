// Telegram, друзі, сертифікат під час запису, посилання на відгуки, точка на карті, підказки (019). Справжнього Telegram тут немає.
import { createHash } from 'node:crypto'; import { payFunction } from '../pay.mjs'; import { fakeTelegram, message } from '../telegram.mjs';
import { sendTelegram } from '../../supabase/functions/notify/telegram.js'; import { letter } from '../../supabase/functions/notify/letter.js';
export default async t => {
  const { section, ok, eq, err, rpc, q, one, pool, newUser, uuid, add, mon, at, cfg, B, olena, mariia, iryna, sv, OLENA, MARTA, MARIIA, service } = t;
  const brows = sv['Оформлення брів'], mani = sv['Манікюр з покриттям'], TOK = '123456:TEST-token_abc', BASE = 'https://web.test/', KEY = await one('select key from internal.notify_key');
  let n = 0, day = 70; const phone = () => '+38066' + String(7000000 + ++n);
  await q(`update businesses set max_advance_days=500, max_open_per_client=null, online_enabled=true, online_verify=false, prepay_on=false where id=$1`, [B]);
  const next = () => { do day++; while ([0, 6].includes(new Date(add(mon, day)).getUTCDay())); return add(mon, day); };
  const book = async (c = {}, { who = iryna, h = '11:00', uid = null, key = uuid(), items } = {}) => { const a = { p_business_id: B, p_client: { name: 'Клієнт', phone: phone(), ...c }, p_items: items || [{ service_id: brows.id, staff_ids: [who] }], p_start: await at(next(), h), p_idempotency_key: key }, v = await rpc(uid, 'create_booking', a); return { ...v, id: v.visit_id, tok: v.manage_token, me: v.visit_id + '.' + v.manage_token, a: { p_visit_id: v.visit_id, p_token: v.manage_token }, req: a }; };
  // Пересунути час візиту повз правила запису: без тригерів, лише для тесту
  const quiet = async (s, p) => { const c = await pool.connect(); try { await c.query('begin'); await c.query('set local session_replication_role = replica'); await c.query(s, p); await c.query('commit'); } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); } };
  const shift = (id, hours, status) => quiet(`update visits set starts_at = now() + make_interval(mins => $2), ends_at = now() + make_interval(mins => $2 + 30), status = coalesce($3::visit_status, status) where id=$1`, [id, Math.round(hours * 60), status ?? null]);
  const came = id => shift(id, -5), set = (x, u = OLENA) => rpc(u, 'save_business', { p_business_id: B, p: { extra: x } }), ex = async () => (await cfg()).business.extra, pub = async () => (await rpc(null, 'get_public_business', { p_slug: 'studiia-lileia' })).extra;
  const RECEPT = await newUser('recept19@test.ua'), ADMIN = await newUser('admin19@test.ua'); for (const [u, r] of [[RECEPT, 'receptionist'], [ADMIN, 'admin']]) { await q(`insert into users (id,name) values ($1,$2)`, [u, r]); await q(`insert into memberships (business_id,user_id,role) values ($1,$2,$3)`, [B, u, r]); }

  await section('Додатково: вимкнено за замовчуванням, права', async () => {
    eq(await ex(), { contacts: [], friend_on: false, friend_percent: 10, google: null, insta: null, mail: null, point: null, point_old: false, telegram: null, tg: null, viber: null }, 'налаштування порожні');
    const p = await pub(); eq([p.friend, p.telegram, p.point, p.google, p.insta], [undefined, undefined, undefined, undefined, undefined], 'на сторінці нічого нового');
    const v = await book(); eq(await rpc(null, 'my_extra', v.a), { code: null, percent: null, ready: null, telegram: false }, 'клієнтові теж'); await err(rpc(null, 'tg_code', v.a), 'TELEGRAM_OFF', 'бота немає');
    for (const f of ['my_extra', 'tg_code']) { await err(rpc(null, f, { ...v.a, p_token: 'x' }), 'NOT_FOUND', f + ': чужий токен'); await err(rpc(MARTA, f, { p_visit_id: v.id }), 'NOT_FOUND', f + ': сторонній'); await err(rpc(OLENA, f, { p_visit_id: v.id }), 'NOT_FOUND', f + ': команда не клієнт'); }
    for (const [f, a] of [['bot_update', { p: {}, p_base: '' }], ['bot_ready', { p_name: 'evil_bot' }], ['tg_take', { p_key: KEY, p_base: '' }], ['tg_done', { p_key: KEY, p_ok: [] }]]) for (const u of [null, OLENA]) await err(rpc(u, f, a), '42501', f + ' закрита');
    for (const f of ['visit_extra', 'friend_use']) { await err(rpc(null, f, { p_visit_id: v.id }), '42501', f + ': гість'); await err(rpc(MARTA, f, { p_visit_id: v.id }), 'NOT_FOUND', f + ': сторонній'); await err(rpc(MARIIA, f, { p_visit_id: v.id }), 'NOT_FOUND', f + ': чужий майстер'); }
    for (const [u, w] of [[MARIIA, 'FORBIDDEN'], [RECEPT, 'FORBIDDEN'], [MARTA, 'FORBIDDEN'], [null, '42501']]) await err(set({ google: null }, u), w, 'налаштування: ' + w);
    await err(set({ friend_on: true }, ADMIN), 'FORBIDDEN', 'знижку для друзів вмикає лише власник'); await set({ insta: 'https://instagram.com/lileia' }, ADMIN); await set({ insta: null }, ADMIN);
    for (const r of ['anon', 'authenticated', 'service_role']) eq(await q(`select tablename from pg_tables where schemaname='internal' and tablename = any('{extra,bot,tg_codes,tg_links,tg_out,tg_updates,friend_codes,friends,visit_certs}') and (has_table_privilege($1, 'internal.'||tablename, 'select') or not rowsecurity)`, [r]), [], r + ' таблиць не читає');
    eq(await q(`select p.proname from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='internal' and p.proname ~ '(extra|^tg_|^mine|reward|same_person|phone_key|vis_point|day_words|^point)' and has_function_privilege('authenticated', p.oid, 'execute')`), [], 'внутрішні функції закриті');
  });

  await section('Відгуки: посилання лише на Google та Instagram', async () => {
    for (const g of ['https://g.page/r/CabcDEF/review', 'https://maps.app.goo.gl/AbC12', 'https://search.google.com/local/writereview?placeid=ChIJ', 'https://www.google.com/maps/place/x', 'https://www.google.com.ua/maps/place/x', 'https://maps.google.com/?cid=12']) { await set({ google: g }); eq((await pub()).google, g, g); }
    for (const g of ['http://g.page/r/x', 'javascript:alert(1)', 'https://evil.com/g.page/r/x', 'https://g.page.evil.com/r/x', 'https://google.com.evil.com/maps/x', 'https://google.evil/maps/x', 'https://user@evil.com/', 'https://www.google.com/url?q=https://evil.com', 'https://g.page/r/x"onclick=', 'https://g.page@evil.com/r/x', ' https://g.page/r x', 'https://g.page/' + 'a'.repeat(490)]) await err(set({ google: g }), ['BAD_LINK', 'BAD_INPUT'], g.slice(0, 50));
    for (const g of ['https://www.instagram.com/studio.lileia/', 'https://instagram.com/lileia?igsh=abc%3D']) { await set({ insta: g }); eq((await pub()).insta, g, g); }
    for (const g of ['http://instagram.com/x', 'https://instagram.com.evil.com/x', 'https://evil.com/instagram.com/x', 'https://instagram.com/', 'https://instagram.com/a/b/c', 'https://instagram.com/x#"><script>']) await err(set({ insta: g }), 'BAD_LINK', g);
    await err(q(`update internal.extra set google='http://evil.com' where business_id=$1`, [B]), '23514', 'повз функцію теж не можна'); await set({ google: '', insta: null }); const p = await pub(); eq([p.google, p.insta], [undefined, undefined], 'прибрано');
    await err(set('x'), 'BAD_INPUT', 'не обʼєкт'); await rpc(OLENA, 'save_business', { p_business_id: B, p: { phone: '+380441112233' } }); eq((await ex()).friend_percent, 10, 'звичайне збереження нічого не чіпає');
  });

  await section('Точка на карті: перевірка й зміна адреси', async () => {
    const addr = 'Луцьк, вул. Лесі Українки, 24'; await rpc(OLENA, 'save_business', { p_business_id: B, p: { address: addr } }); const P = { lat: 50.450123, lng: 30.523456 };
    for (const x of [{ lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: 'x', lng: 1 }, { lat: 1 }, [1, 2], 5, { lat: null, lng: null }]) await err(set({ point: x }), 'BAD_INPUT', JSON.stringify(x));
    await set({ point: P }); eq([(await ex()).point, (await pub()).point], [P, P], 'точка на місці');
    await q('update internal.outbox set done_at=now() where done_at is null'); const v = await book({ email: 'map19@example.com' }), key = KEY, job = (await service('notify_take', { p_key: key })).find(j => j.email === 'map19@example.com'), l = letter(job, BASE); eq(job.visit.extra.point, P, 'точка в даних листа'); ok(l.html.includes('destination=50.450123%2C30.523456') && l.text.includes('Маршрут: https://www.google.com/maps/dir/'), 'та сама точка в листі');
    eq((await rpc(OLENA, 'app_visit', { p_visit_id: v.id })).extra, undefined, 'у календар точку не возимо');
    await rpc(OLENA, 'save_business', { p_business_id: B, p: { address: '  ' + addr.toUpperCase() + '.' } }); eq((await ex()).point, P, 'та сама адреса іншими літерами');
    await rpc(OLENA, 'save_business', { p_business_id: B, p: { address: 'Львів, вул. Нова, 5' } }); let e = await ex(); eq([e.point, e.point_old, (await pub()).point], [null, true, undefined], 'адреса інша: стара точка не веде не туди');
    await set({ point: { lat: 49.84, lng: 24.03 } }); e = await ex(); eq([e.point, e.point_old], [{ lat: 49.84, lng: 24.03 }, false], 'нова точка для нової адреси');
    await rpc(OLENA, 'save_business', { p_business_id: B, p: { address: addr, extra: { point: null } } }); e = await ex(); eq([e.point, e.point_old], [null, false], 'прибрано');
  });

  await section('Сертифікат під час запису: нічого не розкриваємо', async () => {
    const pass = await rpc(OLENA, 'sell_pass', { p_business_id: B, p: { kind: 'money', amount: 1000, key: uuid() } }), info = (v, u = OLENA) => rpc(u, 'visit_extra', { p_visit_id: v.id }); eq((await pub()).cert, true, 'сертифікати продають: поле є');
    const good = await book({ cert: pass.code.toLowerCase().replace('-', ' ') }), bad = await book({ cert: 'ZZZZ-9999' }), none = await book(), keys = v => Object.keys(v).sort();
    eq([keys(good), keys(bad)], [keys(none), keys(none)], 'відповідь однакова для справжнього, вигаданого й без коду'); eq([good.total, good.covered, bad.total], [none.total, 0, none.total], 'гроші не списано');
    ok(!JSON.stringify([good, bad, await rpc(null, 'get_booking', good.a), await rpc(null, 'my_extra', good.a)]).includes(pass.code), 'коду немає в жодній відповіді клієнтові');
    eq([(await info(good)).cert, (await info(bad)).cert, (await info(none)).cert], [{ code: pass.code, kind: 'money', state: 'active', left: 1000 }, { code: 'ZZZZ-9999', kind: null, state: 'none', left: null }, null], 'заклад бачить, чи справжній');
    eq(await one(`select count(*) from internal.events where business_id=$1 and title='Клієнт має сертифікат'`, [B]), 2, 'і дістає подію'); const again = await rpc(null, 'create_booking', good.req); eq([again.visit_id, await one(`select count(*) from internal.events where title='Клієнт має сертифікат'`)], [good.id, 2], 'повтор запиту: події не подвоюються');
    await rpc(OLENA, 'use_pass', { p_visit_id: good.id, p_code: pass.code }); eq((await info(good)).cert.state, 'visit-used', 'списано на візиті');
    for (const c of ['123', 'AAAA-BBBB-CCCC', '<b>x</b>']) await err(book({ cert: c }), 'CERT_FORMAT', c); await book({ cert: '  ' });
    const mine = await book({ cert: pass.code }, { who: mariia }); const master = await one('select user_id from memberships where resource_id=$1', [mariia]) || MARIIA; eq((await rpc(master, 'visit_extra', { p_visit_id: mine.id })).cert, { code: pass.code, kind: null, state: 'hidden', left: null }, 'майстрові залишку не показуємо');
  });

  await section('Приведи друга: обидва дістають знижку, накрутка не проходить', async () => {
    await err(set({ friend_percent: 0 }), 'BAD_INPUT', '0%'); await err(set({ friend_percent: 51 }), 'BAD_INPUT', '51%'); await set({ friend_on: true, friend_percent: 20 }); eq((await pub()).friend, 20, 'на сторінці видно');
    const a = await book({ phone: '+380661234567', email: 'anna19@example.com' }), L = await rpc(null, 'my_extra', a.a), code = L.code; ok(/^[A-Z2-9]{10}$/.test(code), 'код', code); eq([L.percent, L.ready, (await rpc(null, 'my_extra', a.a)).code], [20, null, code], 'код сталий');
    eq([await rpc(null, 'friend_check', { p_business_id: B, p_code: code }), await rpc(null, 'friend_check', { p_business_id: B, p_code: 'AAAAAAAAAA' }), await rpc(null, 'friend_check', { p_business_id: uuid(), p_code: code })], [true, false, false], 'перевірка коду');
    const cut = v => [v.total, v.discount || 0], P = 300;
    for (const [c, o, w] of [[{ phone: '+380661234567' }, {}, 'сам себе за номером'], [{ phone: '0661234567' }, {}, 'той самий номер іншим записом'], [{ email: 'ANNA19@example.com' }, {}, 'та сама пошта'], [{ me: [a.me] }, {}, 'інший номер, але той самий пристрій'], [{ friend: 'AAAAAAAAAA' }, {}, 'вигаданий код']]) eq(cut(await book({ friend: code, ...c }, o)), [P, 0], w);
    const old = await book({ phone: '+380660000001' }); eq(cut(await book({ phone: '+380660000001', friend: code })), [P, 0], 'уже наш клієнт');
    const f = await book({ friend: code, phone: '+380660000002' }); eq(cut(f), [240, 60], 'друг: −20%'); eq(cut(await rpc(null, 'create_booking', f.req)), [240, 60], 'повтор запиту: та сама знижка'); eq(cut(await book({ friend: code, phone: '+380660000002' })), [P, 0], 'друг: лише один раз');
    eq((await rpc(OLENA, 'visit_extra', { p_visit_id: f.id })).friend, { percent: 20, from: 'Клієнт' }, 'заклад бачить, звідки знижка'); ok(!JSON.stringify(await rpc(null, 'get_booking', f.a)).includes('friend'), 'клієнтові зайвого немає');
    eq([(await rpc(null, 'my_extra', a.a)).ready, cut(await book({ phone: '+380661234567', me: [a.me] }))], [null, [P, 0]], 'друг ще не прийшов: запрошувачу нічого');
    await shift(f.id, -5, 'no_show'); eq((await rpc(null, 'my_extra', a.a)).ready, null, 'друг не прийшов'); await shift(f.id, -5, 'confirmed'); await set({ friend_percent: 5 }); eq((await rpc(null, 'my_extra', a.a)).ready, 20, 'прийшов: знижка чекає, відсоток той, що обіцяли'); await set({ friend_percent: 20 });
    eq(cut(await book({ phone: '+380661234567' })), [P, 0], 'лише номер нічого не доводить'); const stranger = await book({ phone: '+380661234567' }); eq([(await rpc(null, 'my_extra', stranger.a)).ready, cut(await book({ phone: phone(), me: [stranger.me] }))], [null, [P, 0]], 'чужий, що ввів її номер, знижки не бачить і не бере');
    for (const me of ['x', [1], [a.id + '.' + 'f'.repeat(64)], [null], {}]) eq(cut(await book({ me })), [P, 0], 'погане me: ' + JSON.stringify(me).slice(0, 20));
    const two = await Promise.all([book({ phone: '+380661234567', me: [a.me] }, { who: iryna, h: '12:00' }), book({ phone: '+380661234567', me: [a.me] }, { who: olena, h: '15:00' })]); eq(two.filter(v => v.discount).length, 1, 'дві вкладки водночас: одна знижка');
    const used = two.find(v => v.discount); eq((await rpc(null, 'my_extra', a.a)).ready, null, 'використано'); await rpc(null, 'cancel_booking', used.a); eq((await rpc(null, 'my_extra', a.a)).ready, 20, 'той запис скасували: знижка повернулася');
    // Запис зробила рецепція: застосовує кнопкою
    const c = (await q('select client_id from visits where id=$1', [a.id]))[0].client_id, s = await rpc(OLENA, 'staff_create', { p_business_id: B, p_client: { id: c }, p_items: [{ service_id: brows.id, staff_ids: [iryna] }], p_start: await at(next(), '15:00') }); eq((await rpc(RECEPT, 'visit_extra', { p_visit_id: s.visit_id })).reward, 20, 'рецепція бачить знижку');
    const got = await Promise.all([rpc(RECEPT, 'friend_use', { p_visit_id: s.visit_id }), rpc(OLENA, 'friend_use', { p_visit_id: s.visit_id })]); eq(got.map(cut), [[240, 60], [240, 60]], 'подвійне натискання: одна знижка'); await err(rpc(OLENA, 'friend_use', { p_visit_id: old.id }), 'NO_REWARD', 'немає що застосувати');
    // Гонка: двоє «нових» з одним номером
    const race = await Promise.all([book({ friend: code, phone: '+380660000009' }, { who: iryna, h: '12:00' }), book({ friend: code, phone: '0660000009' }, { who: olena, h: '15:00' })]); eq(race.filter(v => v.discount).length, 1, 'одна людина двома номерами водночас: одна знижка');
    await set({ friend_on: false }); eq([cut(await book({ friend: code })), (await rpc(null, 'my_extra', a.a)).code, await rpc(null, 'friend_check', { p_business_id: B, p_code: code })], [[P, 0], null, false], 'вимкнули: нових знижок немає');
  });

  await section('Підказки: разом беруть, минулий майстер', async () => {
    const H = (m, u = null) => rpc(u, 'get_hints', { p_business_id: B, ...(m && { p_mine: m }) }), pair = c => book(c, { who: olena, h: '14:00', items: [{ service_id: brows.id, staff_ids: [olena] }, { service_id: mani.id, staff_ids: [olena] }] });
    await quiet(`update visits set status='no_show' where business_id=$1 and (select count(*) from visit_items i where i.visit_id=visits.id)>1`, [B]); eq((await H()).with, {}, 'ще рано радити');
    const same = phone(); for (let i = 0; i < 3; i++) await pair({ phone: same }); eq((await H()).with, {}, 'тричі той самий клієнт: не порада, а чужа звичка'); await pair(); await pair();
    const w = (await H()).with; ok(w[mani.id]?.[0] === brows.id, 'три різні клієнти: радимо', JSON.stringify(w));
    const v = await book({ phone: '+380667770001' }, { who: olena }); eq((await H([v.me])).staff, null, 'візиту ще не було'); await came(v.id); eq((await H([v.me])).staff, olena, 'минулий майстер за токеном');
    const s = await book({ phone: '+380667770001' }); eq([(await H([s.me])).staff, (await H()).staff, (await H([v.id + '.' + 'a'.repeat(64)])).staff], [null, null, null], 'чужий номер, без токена й з вигаданим токеном: нічого');
    ok(!/name|phone|Клієнт/.test(JSON.stringify(await H([v.me]))), 'жодних імен'); eq(await rpc(null, 'get_hints', { p_business_id: uuid() }), { with: {}, staff: null, reward: null }, 'невідомий заклад');
    await rpc(MARTA, 'register_customer', { p_name: 'Марта', p_phone: '+380931112233' }).catch(() => {}); const m = await book({ name: 'Марта' }, { uid: MARTA }); await came(m.id); eq([(await H(null, MARTA)).staff, (await H(null, OLENA)).staff], [iryna, null], 'за кабінетом: лише свої');
  });

  // ---------- Telegram ----------
  const fake = fakeTelegram(TOK, 'hodynka_test_bot'), env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'srv', TELEGRAM_API: 'https://tg.test', WEB_URL: BASE }, secret = createHash('sha256').update('hodynka-hook:' + TOK).digest('hex'); let dbDown = false;
  const net = async (u, o) => { const { hostname, pathname } = new URL(u), body = JSON.parse(o.body); if (hostname === 'tg.test') { const r = fake.handle(pathname, body); return new Response(JSON.stringify(r.body), { status: r.status }); } if (hostname !== 'db.test') throw new Error('чужа адреса ' + u); if (dbDown) return new Response('', { status: 500 }); const r = await service(pathname.split('/').pop(), body); return r == null || r === '' ? new Response(pathname.endsWith('bot_update') ? 'null' : null, { status: pathname.endsWith('bot_update') ? 200 : 204 }) : new Response(JSON.stringify(r)); };
  const online = async f => { const was = globalThis.fetch; globalThis.fetch = net; try { return await f(); } finally { globalThis.fetch = was; } };
  let bot = await payFunction(env, 'bot'); const hook = (m, s = secret) => online(() => bot(new Request('https://db.test/functions/v1/bot', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': s }, body: typeof m === 'string' ? m : JSON.stringify(m) }))), talk = async m => { const r = await hook(m), s = await r.text(); return s ? JSON.parse(s) : null; };
  const start = async v => new URL((await rpc(null, 'tg_code', v.a)).url).searchParams.get('start'), link = async (v, chat) => talk(message(chat, '/start ' + await start(v))), take = () => service('tg_take', { p_key: KEY, p_base: BASE }), tick = () => q('select internal.tick_extra()');
  const run = async () => { const jobs = await take(), r = await online(() => sendTelegram(TOK, jobs, { api: 'https://tg.test', pause: 1 })); await service('tg_done', { p_key: KEY, p_ok: r.ok, p_gone: r.gone }); return r; }, texts = c => fake.sent.filter(x => x.chat_id === c).map(x => x.text.split('\n')[0]);

  await section('Telegram: підключення бота', async () => {
    const get = async () => { bot = await payFunction(env, 'bot'); return online(async () => { const r = await bot(new Request('https://db.test/functions/v1/bot')); return [r.status, await r.text()]; }); };
    let r = await get(); ok(r[1].startsWith('Токена бота ще немає'), 'без токена', r); eq([(await pub()).telegram, (await hook(message(1, '/start'))).status, fake.calls.length], [undefined, 403, 0], 'кнопки немає, вебхук закритий, Telegram не турбуємо');
    env.TELEGRAM_BOT_TOKEN = 'wrong'; r = await get(); ok(r[1].includes('не прийняв токен'), 'поганий токен', r); env.TELEGRAM_BOT_TOKEN = ' ' + TOK + '\n'; r = await get(); ok(r[1].includes('@hodynka_test_bot') && !r[1].includes(TOK), 'підключено, токена не показуємо', r);
    eq(fake.hook, { url: 'https://db.test/functions/v1/bot', secret_token: secret, allowed_updates: ['message', 'my_chat_member'], max_connections: 10 }, 'вебхук із секретом'); eq((await pub()).telegram, 'hodynka_test_bot', 'кнопка зʼявилася');
    const c = fake.calls.length; await online(() => Promise.all([1, 2, 3].map(() => bot(new Request('https://db.test/functions/v1/bot'))))); eq(fake.calls.length, c, 'сторінку оновлюють часто: Telegram не чіпаємо'); eq(await one(`select count(*) from pg_attribute where attrelid='internal.bot'::regclass and attname ~ 'token|secret'`), 0, 'токена в базі немає');
    for (const s of ['', 'x', secret.slice(1), secret + 'a']) eq((await hook(message(1, '/start'), s)).status, 403, 'чужий секрет'); for (const m of ['', '{', '[]', '{"update_id":1}', 'x'.repeat(200000)]) eq((await hook(m)).status, 200, 'дивне тіло не ламає');
  });

  await section('Telegram: одноразове посилання, повтори, відвʼязка', async () => {
    const v = await book({ name: 'Оля' }), c = await start(v); ok(/^[A-Za-z0-9_-]{32,64}$/.test(c), 'код підходить Telegram'); eq(await one(`select count(*) from internal.tg_codes where encode(hash,'escape') like '%'||$1||'%'`, [c]), 0, 'у базі лише хеш');
    const m = message(501, '/start ' + c), a = await talk(m); eq([a.method, a.chat_id, a.text.split('\n')[0]], ['sendMessage', 501, 'Готово, ви записані й нагадування увімкнено.'], 'підтвердження'); ok(a.text.includes('Оформлення брів') && a.text.includes('Нагадаю за добу') && a.reply_markup.inline_keyboard[0][0].url === `${BASE}#v=${v.id}.${v.tok}`, 'деталі й кнопка', JSON.stringify(a));
    eq(await talk(m), a, 'Telegram повторив: та сама відповідь'); eq(await one('select count(*) from internal.tg_links where visit_id=$1', [v.id]), 1, 'звʼязок один'); ok((await talk(message(666, '/start ' + c))).text.includes('вже не діє'), 'код одноразовий'); eq(await one('select chat from internal.tg_links where visit_id=$1', [v.id]), 501, 'чужий чат не привʼязався');
    eq((await rpc(null, 'my_extra', v.a)).telegram, true, 'сторінка знає, що увімкнено'); const old = await start(v); await q(`update internal.tg_codes set at = now() - interval '31 minutes'`); ok((await talk(message(501, '/start ' + old))).text.includes('вже не діє'), 'за пів години код згасає');
    for (let i = 0; i < 9; i++) await start(v); ok(await one('select count(*) from internal.tg_codes where visit_id=$1', [v.id]) <= 5, 'кодів не накопичити');
    const par = await start(v), pm = message(502, '/start ' + par), rs = await Promise.all([talk(pm), talk(pm), talk(pm)]); ok(rs.every(x => JSON.stringify(x) === JSON.stringify(rs[0])) && rs[0].text.startsWith('Готово'), 'три однакові повідомлення водночас');
    for (const x of ['/start', 'привіт', '/start a b', '/start@hodynka_test_bot', '/help']) ok((await talk(message(503, x))).text.startsWith('Я нагадую'), x); eq(await talk(message(-100, '/start ' + await start(v), undefined, 'group')), null, 'у групі мовчимо');
    dbDown = true; const z = message(502, '/stop'); eq((await hook(z)).status, 500, 'база лежить: нехай повторить'); dbDown = false; ok((await talk(z)).text.startsWith('Готово, більше'), '/stop'); eq([await one('select count(*) from internal.tg_links where chat=502'), (await talk(message(502, '/stop'))).text], [0, 'Нагадувань і так немає.'], 'відвʼязано');
    await link(v, 504); await talk({ update_id: 99001, my_chat_member: { chat: { id: 504, type: 'private' }, new_chat_member: { status: 'kicked' } } }); eq(await one('select count(*) from internal.tg_links where chat=504'), 0, 'заблокував бота: забули чат');
    await rpc(null, 'cancel_booking', v.a); await err(rpc(null, 'tg_code', v.a), 'WRONG_STATUS', 'скасований запис');
  });

  await section('Telegram: перенесення, скасування, нагадування без повторів', async () => {
    await q('update internal.tg_out set done_at=now() where done_at is null'); const v = await book(), C = 601; await link(v, C); await rpc(null, 'reschedule_booking', { ...v.a, p_new_start: await at(next(), '12:00') }); await rpc(null, 'reschedule_booking', { ...v.a, p_new_start: await at(next(), '15:00') });
    await run(); eq(texts(C), ['Запис перенесено. Ось новий час.'], 'два перенесення поспіль: одне повідомлення'); ok(fake.sent.at(-1).text.includes('15:00'), 'з останнім часом'); await run(); eq(texts(C).length, 1, 'удруге не надсилаємо');
    await tick(); await run(); eq(texts(C).length, 1, 'до візиту далеко: мовчимо'); await shift(v.id, 23.9); await quiet(`update internal.tg_links set told_at=now()-interval '5 days' where visit_id=$1`, [v.id]);
    await Promise.all([tick(), tick(), tick()]); const [j1, j2] = await Promise.all([take(), take()]); eq(j1.length + j2.length, 1, 'три запуски й дві черги водночас: одне нагадування'); await q('update internal.tg_out set next_at=now() where done_at is null'); await run(); await tick(); await run(); await tick(); await run(); eq(texts(C), ['Запис перенесено. Ось новий час.', 'Нагадую про ваш візит.'], 'нагадали один раз');
    // Telegram просить зачекати, потім падає, потім приймає
    await rpc(null, 'reschedule_booking', { ...v.a, p_new_start: await at(next(), '14:00') }).catch(() => rpc(OLENA, 'reschedule_booking', { p_visit_id: v.id, p_new_start: v.starts_at })); fake.next = { status: 429, body: { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 5 } } }; let r = await run(); eq([r.ok.length, texts(C).length], [0, 2], '429: лишається в черзі'); eq((await take()).length, 0, 'і повториться не одразу');
    await q('update internal.tg_out set next_at=now() where done_at is null'); await run(); eq(texts(C).length, 3, 'згодом надіслано');
    await rpc(OLENA, 'cancel_booking', { p_visit_id: v.id }); await run(); eq(texts(C).at(-1), 'Запис скасовано. У цей час ми вас уже не чекаємо.', 'скасування'); eq(fake.sent.at(-1).reply_markup.inline_keyboard.flat().map(x => x.url), [BASE + '?b=studiia-lileia'], 'кнопка веде записатися знову');
    // Запис на сьогодні: нагадування за 2 години
    const s = await book(); await shift(s.id, 5); ok((await link(s, 602)).text.includes('за 2 години'), 'обіцяємо за 2 години'); await tick(); await run(); eq(texts(602), [], 'ще рано'); await shift(s.id, 1.9); await q(`update internal.tg_links set told_at=now()-interval '4 hours' where visit_id=$1`, [s.id]); await tick(); await tick(); await run(); eq(texts(602), ['Нагадую про ваш візит.'], 'за 2 години');
    const near = await book(); await shift(near.id, 1); ok((await link(near, 603)).text.includes('Візит уже скоро'), 'за годину не обіцяємо'); await tick(); await run(); eq(texts(603), [], 'і не нагадуємо');
    // Скасували, поки нагадування чекало
    const w = await book(); await link(w, 604); await shift(w.id, 23); await q(`update internal.tg_links set told_at=now()-interval '5 days' where visit_id=$1`, [w.id]); await tick(); await shift(w.id, 23, 'cancelled'); await run(); eq(texts(604), [], 'застаріле нагадування не йде');
    fake.blocked.add(605); const b = await book(); await link(b, 605); await rpc(OLENA, 'reschedule_booking', { p_visit_id: b.id, p_new_start: await at(next(), '12:00') }); r = await run(); eq([r.gone, await one('select count(*) from internal.tg_links where chat=605'), await one('select count(*) from internal.tg_out where done_at is null')], [[605], 0, 0], 'бота заблоковано: більше не пишемо');
    const mails = await one(`select count(*) from internal.outbox where kind<>'push' and visit_id=$1`, [b.id]); eq(mails, 0, 'межі листів Telegram не чіпає'); eq((await online(() => sendTelegram('bad', [{ id: 1, body: { chat_id: 1, text: 'x' } }], { api: 'https://tg.test' }))).off, true, 'токен відкликали: вимикаємо');
    await quiet(`update visits set starts_at=now()-interval '3 days', ends_at=now()-interval '2 days' where id=$1`, [s.id]); await tick(); eq(await one('select count(*) from internal.tg_links where visit_id=$1', [s.id]), 0, 'після візиту чат забуваємо');
  });

  await section('Telegram: передоплата й вимкнення', async () => {
    const v = await book(); await q(`update visits set pay_until=now()+interval '20 minutes' where id=$1`, [v.id]); ok((await link(v, 701)).text.startsWith('Готово. Щойно оплата'), 'чекаємо на оплату'); await q(`update visits set pay_until=null where id=$1`, [v.id]); await run(); eq(texts(701), ['Оплату отримано, ви записані.'], 'оплата надійшла');
    await service('bot_ready', { p_name: null }); await rpc(OLENA, 'reschedule_booking', { p_visit_id: v.id, p_new_start: await at(next(), '12:00') }); await tick(); eq([await take(), (await pub()).telegram, (await ex()).telegram], [[], undefined, null], 'бота прибрали: усе тихо'); await err(rpc(null, 'tg_code', v.a), 'TELEGRAM_OFF', 'і посилань немає'); await err(service('tg_take', { p_key: 'x', p_base: '' }), 'FORBIDDEN', 'чужий ключ');
  });

  await section('Додатково: видалення бізнесу стирає сліди', async () => {
    const u = await newUser('gone19@test.ua'), b = (await rpc(u, 'create_business', { p_name: 'Тимчасовий', p_slug: 'tymchas-19' }).catch(e => ({ e }))); if (b.e) return ok(false, 'create_business', b.e.message); const id = b.id || b.business_id;
    await rpc(u, 'save_business', { p_business_id: id, p: { address: 'Київ', extra: { friend_on: true, insta: 'https://instagram.com/x', point: { lat: 50, lng: 30 } } } }); await rpc(u, 'delete_my_account'); await q(`select internal.empty_trash('0')`); eq([await one('select count(*) from internal.extra where business_id=$1', [id]), await one('select count(lat) from locations where business_id=$1', [id])], [0, 0], 'налаштувань і точки немає');
  });
  await q(`update businesses set max_advance_days=200 where id=$1`, [B]);
};
