// Передоплата: ключі, утримання часу, підпис, повтори, прострочення, гонки. Справжнього WayForPay тут немає.
import { randomUUID } from 'node:crypto'; import { callback, md5, payFunction } from '../pay.mjs';
export default async t => {
  const { section, ok, eq, err, rpc, q, one, pool, newUser, uuid, add, mon, at, cfg, free, B, olena, mariia, iryna, sv, OLENA, MARTA, MARIIA, asClient, service } = t;
  const M = 'lileia_shop', KEY = 'k7Tq-very$ecret{Key}!9xZ', brows = sv['Оформлення брів'], day = add(mon, 14);
  const connect = (k = KEY, m = M) => rpc(OLENA, 'prepay_connect', { p_business_id: B, p_merchant: m, p_secret: k }), set = a => rpc(OLENA, 'prepay_set', { p_business_id: B, ...a });
  let phone = 5550000; const client = o => ({ name: 'Платник', phone: '+38097' + String(++phone), ...o });
  const book = async (h, c = {}, who = olena, d = day) => { const k = uuid(), a = { p_business_id: B, p_client: client(c), p_items: [{ service_id: brows.id, staff_ids: [who] }], p_start: await at(d, h), p_idempotency_key: k }; const v = await rpc(null, 'create_booking', a); return { ...v, id: v.visit_id, a: { p_visit_id: v.visit_id, p_token: v.manage_token }, req: a }; };
  const state = v => rpc(null, 'prepay_state', v.a), form = v => rpc(null, 'prepay_form', v.a).then(r => r.fields), send = body => service('prepay_callback', { p_body: typeof body === 'string' ? body : JSON.stringify(body) });
  const pay = async (v, st, more) => send(callback(KEY, await form(v), st, more)), row = id => q('select status::text, prepaid, pay_until, paid_at, cancel_reason, client_cancel, total from visits where id=$1', [id]).then(r => r[0]);
  const past = (id, min = 1) => q(`update visits set pay_until = now() - make_interval(mins => $2) where id=$1`, [id, min]), tick = () => q('select internal.tick_prepay()');
  const letters = id => q(`select kind from internal.outbox where visit_id=$1 order by id`, [id]).then(r => r.map(x => x.kind)), told = () => one('select count(*) from internal.events where business_id=$1 and go=$2', [B, 'prepay']);
  const isFree = async (h, who = olena, d = day) => { const s = await at(d, h); return (await free(B, { service_id: brows.id, staff_ids: [who] }, d)).some(x => Date.parse(x.starts_at) === Date.parse(s)); };
  const info = (v, u = OLENA) => rpc(u, 'prepay_visit', { p_visit_id: v.id });
  const RECEPT = await newUser('recept15@test.ua'); await q(`insert into users (id,name) values ($1,'Рецепція')`, [RECEPT]); await q(`insert into memberships (business_id,user_id,role) values ($1,$2,'receptionist')`, [B, RECEPT]);
  const ADMIN = await newUser('admin15@test.ua'); await q(`insert into users (id,name) values ($1,'Адмін')`, [ADMIN]); await q(`insert into memberships (business_id,user_id,role) values ($1,$2,'admin')`, [B, ADMIN]);

  await section('Передоплата: підпис за прикладом WayForPay', async () => {
    // Приклад із wiki.wayforpay.com/en/view/852102. Готовий підпис там порахований для порядку «ціни, кількості», хоча текст сторінки,
    // офіційний php-sdk (ProductCollection) і приклад нижче (тестовий магазин) кажуть «кількості, ціни»: так робимо й ми.
    eq(await one(`select internal.prepay_sign('dhkq3vUi94{Z!5frxs(02ML','test_merchant','www.market.ua','DH783023','1415379863','1547.36','UAH','Процессор Intel Core i5-4670 3.4GHz','Память Kingston DDR3-1600 4096MB PC3-12800','1000','547.36','1','1')`), 'b95932786cbe243a76b014846b63fe92', 'підпис збігся з документацією');
    eq(await one(`select internal.prepay_sign('flk3409refn54t54t*FNJRET','test_merch_n1','app.wepster.com','orderid001','14898322','1.00','USD','product name','2','2.00')`), '901874bb4df660cda5e3d0d3a4687bfe', 'підпис форми для тестового магазину');
    eq(await one(`select internal.prepay_sign('k', 'a', null, 'b')`), md5('k', 'a', '', 'b'), 'порожнє поле лишає крапку з комою');
    eq([await one('select internal.prepay_sum(1000,30)'), await one('select internal.prepay_sum(333,30)'), await one('select internal.prepay_sum(1,10)'), await one('select internal.prepay_sum(450,100)')], [300, 100, 1, 450], 'сума вгору до гривні');
  });

  await section('Передоплата: ключі й права', async () => {
    const s0 = await rpc(OLENA, 'prepay_settings', { p_business_id: B }); eq([s0.on, s0.connected, s0.percent, s0.key_end], [false, false, 30, null], 'спершу вимкнено');
    await err(set({ p_on: true }), 'PREPAY_NO_KEYS', 'без ключів не вмикається');
    for (const [u, w, n] of [[ADMIN, 'FORBIDDEN', 'адмін'], [RECEPT, 'FORBIDDEN', 'рецепція'], [MARIIA, 'FORBIDDEN', 'майстер'], [MARTA, 'FORBIDDEN', 'сторонній'], [null, '42501', 'гість']])
      for (const [f, a] of [['prepay_settings', {}], ['prepay_connect', { p_merchant: M, p_secret: KEY }], ['prepay_disconnect', {}], ['prepay_set', { p_on: false }]]) await err(rpc(u, f, { p_business_id: B, ...a }), w, `${f}: ${n}`);
    await err(rpc(null, 'prepay_callback', { p_body: '{}' }), '42501', 'prepay_callback: гість'); await err(rpc(OLENA, 'prepay_callback', { p_body: '{}' }), '42501', 'prepay_callback: власниця');
    for (const [m, k] of [['', KEY], ['a b', KEY], ['x;y', KEY], [M, ''], [M, 'short'], [M, 'має кирилицю тут'], [M, M], [null, KEY], [M, null]]) await err(connect(k, m), 'BAD_INPUT', `погані дані ${m}`);
    try { await connect('bad key with spaces'); } catch (e) { ok(!JSON.stringify([e.message, e.detail, e.hint, e.where]).includes('bad key'), 'помилка не показує ключа'); }
    const s = await connect(`  ${KEY}\n`, ` ${M} `); eq([s.connected, s.merchant, s.key_end, s.on, s.test], [true, M, KEY.slice(-4), false, false], 'підключено'); ok(!JSON.stringify(s).includes(KEY), 'ключ не повертається');
    eq((await connect(KEY, 'test_merch_n1')).test, true, 'тестовий магазин позначено'); await connect();
    await err(set({ p_percent: 0 }), 'BAD_INPUT', '0%'); await err(set({ p_percent: 101 }), 'BAD_INPUT', '101%');
    eq(await set({ p_on: true, p_percent: 30 }).then(x => [x.on, x.percent]), [true, 30], 'увімкнено');
    await rpc(OLENA, 'save_business', { p_business_id: B, p: { prepay_on: false, prepay_percent: 5 } }); eq((await cfg()).business.prepay_on, true, 'save_business цього не міняє');
    eq((await rpc(null, 'get_public_business', { p_slug: 'studiia-lileia' })).prepay_percent, 30, 'сторінка знає відсоток');
    const all = JSON.stringify([await cfg(), await rpc(null, 'get_public_business', { p_slug: 'studiia-lileia' }), await q('select * from audit_log'), await q('select * from internal.outbox'), await q('select * from businesses')]); ok(!all.includes(KEY), 'ключа немає в журналі, конфігурації й на сторінці');
    for (const r of ['anon', 'authenticated', 'service_role']) for (const x of ['prepay_keys', 'prepay_orders', 'prepay_holds', 'prepay_site']) eq(await one(`select has_table_privilege($1, 'internal.'||$2, 'select')`, [r, x]), false, `${r} не читає ${x}`);
    eq(await q(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='internal' and (p.proname like 'prepay%' or p.proname='visit_news') and has_function_privilege('authenticated', p.oid, 'execute')`), [], 'внутрішні функції закриті');
  });

  await section('Передоплата: час тримаємо, поки клієнт платить', async () => {
    const e0 = await one(`select count(*) from internal.outbox where kind='push'`), v = await book('09:00', { email: 'payer@example.com' });
    eq([v.status, v.total, v.prepay_amount, v.prepaid], ['confirmed', 450, 135, 0], 'відповідь на запис'); ok(Math.abs(Date.parse(v.pay_until) - Date.now() - 12e5) < 2e4, '20 хвилин');
    eq([await isFree('09:00'), await letters(v.id), await one(`select count(*) from internal.outbox where kind='push'`) - e0], [false, [], 0], 'час зайнято, листа й сигналу ще немає');
    const tok = (await rpc(OLENA, 'news_token')).token, news = async () => (await rpc(null, 'get_news', { p_token: tok, p_since: new Date(Date.now() - 6e5).toISOString() })).items.filter(x => x.visit_id === v.id).map(x => x.kind); eq(await news(), [], 'у Подіях ще порожньо');
    const s = await state(v); eq([s.state, s.amount, s.total], ['wait', 135, 450], 'стан'); ok(s.left_s > 1180 && s.left_s <= 1200, 'лишилося секунд', s.left_s);
    const again = await rpc(null, 'create_booking', v.req); eq([again.visit_id, again.pay_until, again.prepay_amount], [v.id, v.pay_until, 135], 'повтор того самого запиту');
    const f = await form(v); eq([f.amount, f.currency, f.merchantAccount, f.serviceUrl.endsWith('/functions/v1/pay'), f.returnUrl.endsWith('?v=' + v.id)], ['135', 'UAH', M, true, true], 'поля форми');
    eq(f.merchantSignature, md5(KEY, M, f.merchantDomainName, f.orderReference, f.orderDate, '135', 'UAH', f['productName[]'], '1', '135'), 'форму підписано'); ok(!JSON.stringify(f).includes(KEY) && !JSON.stringify(f).includes(v.manage_token) && !JSON.stringify(f).includes('Платник'), 'у формі немає ключа, посилання й імені');
    for (const x of ['prepay_form', 'prepay_state', 'prepay_drop']) { await err(rpc(null, x, { p_visit_id: v.id, p_token: 'x' }), 'NOT_FOUND', x + ': чужий токен'); await err(rpc(MARTA, x, { p_visit_id: v.id }), 'NOT_FOUND', x + ': сторонній'); }
    eq((await cfg(), await info(v)).state, 'wait', 'заклад бачить, що чекаємо');
    // перенесення не міняє строку

    const moved = await rpc(null, 'reschedule_booking', { ...v.a, p_new_start: await at(day, '10:00') }); eq([moved.pay_until, await letters(v.id), await news()], [v.pay_until, [], []], 'перенесли: строк той самий, заклад не тривожимо');
    const cb = callback(KEY, f), a = await send(cb); eq([a.orderReference, a.status, a.signature], [f.orderReference, 'accept', md5(KEY, f.orderReference, 'accept', a.time)], 'підписана відповідь');
    const r = await row(v.id); eq([r.status, r.prepaid, r.pay_until, r.paid_at], ['confirmed', 135, null, null], 'оплачено'); eq([await letters(v.id), await news()], [['push', 'confirm'], ['new']], 'тепер лист і новина «новий запис»');
    for (let i = 0; i < 3; i++) await send(cb); await Promise.all([1, 2, 3, 4].map(() => send(cb))); eq([(await row(v.id)).prepaid, await letters(v.id), (await info(v)).payments.length], [135, ['push', 'confirm'], 1], 'повтори нічого не міняють');
    await err(form(v), 'WRONG_STATUS', 'вдруге не заплатити'); await err(rpc(null, 'prepay_drop', v.a), 'WRONG_STATUS', 'оплачене так не скасувати'); eq((await state(v)).state, 'paid', 'стан: оплачено'); eq((await rpc(OLENA, 'prepay_settings', { p_business_id: B })).last_paid?.length, 16, 'видно, що оплати доходять');
    const st = await rpc(OLENA, 'staff_create', { p_business_id: B, p_client: client(), p_items: [{ service_id: brows.id, staff_ids: [olena] }], p_start: await at(day, '15:00') }); eq([st.pay_until, st.status], [null, 'confirmed'], 'запис від закладу без передоплати');
  });

  await section('Передоплата: підробки й чужі дані', async () => {
    const v = await book('11:00'), f = await form(v), good = callback(KEY, f), bad = async (b, w, n) => eq((await send(b)).error, w, n), sign = b => ({ ...b, merchantSignature: md5(KEY, b.merchantAccount, b.orderReference, b.amount, b.currency, b.authCode, b.cardPan, b.transactionStatus, b.reasonCode) });
    for (const [k, x] of Object.entries({ amount: 1, currency: 'USD', transactionStatus: 'Declined', reasonCode: 1, cardPan: '42****0000', authCode: '1', merchantSignature: '0'.repeat(32) })) await bad({ ...good, [k]: x }, 'BAD_SIGNATURE', 'змінено ' + k);
    for (const x of [null, '', undefined, 5, {}]) await bad({ ...good, merchantSignature: x }, 'BAD_SIGNATURE', 'підпис ' + x);
    await bad(callback('other-key-123', f), 'BAD_SIGNATURE', 'чужий ключ'); await bad({ ...good, orderReference: 'hdk-1' }, 'UNKNOWN_ORDER', 'невідоме замовлення'); await bad({ ...good, merchantAccount: 'other' }, 'WRONG_MERCHANT', 'інший магазин'); await bad(sign({ ...good, merchantAccount: 'other' }), 'WRONG_MERCHANT', 'інший магазин із підписом');
    await bad(sign({ ...good, amount: 1 }), 'WRONG_AMOUNT', 'правильний підпис, та не та сума'); await bad(sign({ ...good, currency: 'USD' }), 'WRONG_AMOUNT', 'не та валюта'); await bad(sign({ ...good, amount: '-135' }), 'WRONG_AMOUNT', 'мінус'); await bad(sign({ ...good, amount: '1e2' }), 'WRONG_AMOUNT', '1e2 рядком');
    for (const x of ['', 'x', '[]', '5', 'null', '{}', '{"orderReference":{"a":1}}', ' '.repeat(20001)]) ok(['BAD_BODY', 'UNKNOWN_ORDER'].includes((await send(x)).error), 'сміття ' + x.slice(0, 20));
    // підпис форми, який бачить браузер, не годиться як підпис оплати
    await bad({ ...good, merchantSignature: f.merchantSignature }, 'BAD_SIGNATURE', 'підпис форми');
    eq([(await row(v.id)).prepaid, (await state(v)).state], [0, 'wait'], 'жодна підробка не спрацювала');
    // інший бізнес зі своїм ключем не може підтвердити чужу оплату
    const X = await newUser('other15@test.ua'), b2 = (await rpc(X, 'start_business', { p_name: 'Інший', p_slug: 'inshyi-15', p_sphere: 'beauty', p_owner_name: 'Ікс', p_owner_works: true })).business_id; await rpc(X, 'prepay_connect', { p_business_id: b2, p_merchant: M, p_secret: 'another-secret-15' });
    await bad(callback('another-secret-15', f), 'BAD_SIGNATURE', 'власник іншого бізнесу з тим самим логіном'); await err(rpc(X, 'prepay_visit', { p_visit_id: v.id }), 'NOT_FOUND', 'prepay_visit: інший бізнес'); await err(rpc(X, 'prepay_waive', { p_visit_id: v.id }), 'NOT_FOUND', 'prepay_waive: інший бізнес'); await err(rpc(X, 'prepay_settings', { p_business_id: B }), 'FORBIDDEN', 'чужі налаштування');
    // сума 135.00 і 135.0 у JSON: підпис рахуємо від того, що написано, або від 135
    eq((await send(JSON.stringify(good).replace('"amount":135', '"amount":135.00'))).status, 'accept', '135.00 з підписом від 135'); eq((await row(v.id)).prepaid, 135, 'зараховано');
    const w = await book('12:00'), g = await form(w), raw = { ...callback(KEY, g), amount: '135.00' }; eq((await send(sign(raw))).status, 'accept', '135.00 рядком');
  });

  await section('Передоплата: не вийшло, банк думає, строк минув', async () => {
    const v = await book('09:00', { email: 'late@example.com' }, mariia); await pay(v, 'Declined'); eq([(await state(v)).state, (await row(v.id)).pay_until === null], ['declined', false], 'відмова: час ще тримаємо');
    await pay(v, 'InProcessing'); let s = await state(v); ok(s.state === 'pending' && s.left_s > 7000 && s.left_s <= 7200, 'банк думає: тримаємо до двох годин', s.left_s); await err(form(v), 'PAY_PENDING', 'другу оплату не починаємо'); await err(rpc(null, 'prepay_drop', v.a), 'PAY_PENDING', 'і не скасовуємо');
    const [o] = await q(`select * from internal.prepay_orders where visit_id=$1 and state='pending'`, [v.id]), f = { merchantAccount: M, orderReference: o.ref, amount: 114, currency: 'UAH' };
    await send(callback(KEY, f, 'Declined')); s = await state(v); ok(s.state === 'declined' && s.left_s <= 1200, 'потім відмова: знову 20 хвилин', s.left_s); await send(callback(KEY, f, 'Pending')); eq((await state(v)).state, 'declined', 'старе «банк думає» після відмови не рахується');
    await form(v); await past(v.id, 1); await tick(); eq((await row(v.id)).status, 'confirmed', 'клієнт на сторінці оплати: ще 3 хвилини'); await err(form(v), 'PAY_EXPIRED', 'але нову оплату вже не почати');
    await past(v.id, 4); await tick(); let r = await row(v.id); eq([r.status, r.cancel_reason, r.client_cancel, r.pay_until, await isFree('09:00', mariia)], ['cancelled', 'Не оплачено вчасно', false, null, true], 'строк минув: час вільний, клієнт не винен');
    eq([await letters(v.id), (await state(v)).state], [[], 'expired'], 'ні листів, ні сигналів');
    const tok = (await rpc(OLENA, 'news_token')).token; ok(!(await rpc(null, 'get_news', { p_token: tok, p_since: new Date(Date.now() - 6e5).toISOString() })).items.some(x => x.visit_id === v.id), 'у Подіях його не було');
    await tick(); const w = await book('10:00', {}, mariia); await past(w.id, 0); eq((await state(w)).state, 'expired', 'сторінка сама бачить, що час минув');
    // гроші прийшли пізно, а час вільний
    eq((await send(callback(KEY, { ...f, orderReference: (await q(`select ref from internal.prepay_orders where visit_id=$1 and state='open'`, [v.id]))[0].ref }))).status, 'accept', 'пізня оплата'); r = await row(v.id); eq([r.status, r.prepaid, r.cancel_reason, await isFree('09:00', mariia), await letters(v.id), (await state(v)).state], ['confirmed', 114, null, false, ['push', 'confirm'], 'paid'], 'запис повернувся');
    // …а тепер час зайняли
    const x = await book('11:00', {}, mariia), fx = await form(x); await past(x.id, 5); await tick(); const n0 = await told(), y = await book('11:00', {}, mariia); await pay(y); await send(callback(KEY, fx)); await send(callback(KEY, fx));
    r = await row(x.id); eq([r.status, r.prepaid, (await state(x)).state, (await row(y.id)).status, await told() - n0], ['cancelled', 114, 'gone_paid', 'confirmed', 1], 'час зайнятий: власнику одна подія про повернення');
    const due = (await rpc(OLENA, 'prepay_settings', { p_business_id: B })).due; eq(due.filter(d => d.visit_id === x.id).map(d => [d.why, d.amount, d.client_name]), [['late', 114, 'Платник']], 'у списку на повернення');
  });

  await section('Передоплата: повернення, скасування, подвійна оплата', async () => {
    const v = await book('14:00', {}, iryna), f1 = await form(v), f2 = await form(v), n0 = await told(); ok(f1.orderReference !== f2.orderReference, 'кожна спроба має свій номер');
    await send(callback(KEY, f1)); await send(callback(KEY, f2)); let p = await info(v); eq([p.payments.map(x => [x.amount, x.double]), (await row(v.id)).prepaid, await told() - n0], [[[90, false], [90, true]], 90, 1], 'заплатили двічі: зайву видно');
    const [a, b] = p.payments; for (const [u, w] of [[MARTA, 'NOT_FOUND'], [MARIIA, 'NOT_FOUND'], [null, '42501']]) await err(rpc(u, 'prepay_return', { p_id: b.id, p_what: 'returned' }), w, 'не може позначити'); await err(rpc(OLENA, 'prepay_return', { p_id: uuid(), p_what: 'returned' }), 'NOT_FOUND', 'немає такого'); await err(rpc(OLENA, 'prepay_return', { p_id: b.id, p_what: 'x' }), 'BAD_INPUT', 'дивне слово');
    await rpc(RECEPT, 'prepay_return', { p_id: b.id, p_what: 'returned' }); eq([(await row(v.id)).prepaid, (await info(v)).payments[1].double], [90, false], 'зайву повернули');
    await rpc(OLENA, 'cancel_booking', { p_visit_id: v.id }); eq((await rpc(OLENA, 'prepay_settings', { p_business_id: B })).due.find(d => d.visit_id === v.id)?.why, 'cancelled', 'оплачений і скасований: вирішує заклад');
    await rpc(OLENA, 'prepay_return', { p_id: a.id, p_what: 'kept' }); eq([(await rpc(OLENA, 'prepay_settings', { p_business_id: B })).due.some(d => d.visit_id === v.id), (await row(v.id)).prepaid], [false, 90], 'лишили собі');
    await rpc(OLENA, 'prepay_return', { p_id: a.id, p_what: 'returned' }); eq([(await row(v.id)).prepaid, (await state(v)).state], [0, 'returned'], 'повернули'); await send(callback(KEY, f1)); eq((await row(v.id)).prepaid, 0, 'старе «сплачено» повернення не скасовує');
    await rpc(OLENA, 'prepay_return', { p_id: a.id, p_what: 'none' }); eq((await row(v.id)).prepaid, 90, 'позначку можна зняти');
    await send(callback(KEY, f1, 'Refunded')); eq((await row(v.id)).prepaid, 0, 'WayForPay сам сказав про повернення'); await err(rpc(OLENA, 'prepay_return', { p_id: a.id, p_what: 'none' }), 'WRONG_STATUS', 'це вже не зняти');
    // клієнт скасував неоплачене, гроші прийшли потім: запис не повертаємо
    const w = await book('15:00', {}, iryna), fw = await form(w); eq((await rpc(null, 'prepay_drop', w.a)).status, 'cancelled', 'клієнт передумав'); eq((await rpc(null, 'prepay_drop', w.a)).status, 'cancelled', 'двічі'); await send(callback(KEY, fw)); eq([(await row(w.id)).status, (await info(w)).payments[0].late], ['cancelled', true], 'клієнт сам скасував: гроші на повернення');
    // заклад підтвердив без оплати
    const z = await book('16:00', { email: 'waive@example.com' }, iryna); await err(rpc(MARIIA, 'prepay_waive', { p_visit_id: z.id }), 'NOT_FOUND', 'чужий майстер'); await rpc(RECEPT, 'prepay_waive', { p_visit_id: z.id }); await rpc(RECEPT, 'prepay_waive', { p_visit_id: z.id }); eq([(await row(z.id)).pay_until, await letters(z.id)], [null, ['push', 'confirm']], 'підтвердили без передоплати: лист пішов один');
    // заклад скасував неоплачене: клієнту лист
    const c = await book('17:00', { email: 'c@example.com' }, iryna); await rpc(OLENA, 'cancel_booking', { p_visit_id: c.id }); eq(await letters(c.id), ['cancelled'], 'заклад скасував: клієнт знає');
  });

  await section('Передоплата: 100 %, знижка до нуля, вимкнення, заміна ключа', async () => {
    const d = add(day, 1); await set({ p_percent: 100 }); const v = await book('09:00', {}, olena, d); await pay(v); let r = await row(v.id); ok(r.prepaid === 450 && r.paid_at, 'сплачено повністю'); const [o] = (await info(v)).payments; await rpc(OLENA, 'prepay_return', { p_id: o.id, p_what: 'returned' }); r = await row(v.id); eq([r.prepaid, r.paid_at], [0, null], 'повернули: знову не оплачено');
    await set({ p_percent: 50 }); const w = await book('10:00', {}, olena, d); await q('update visits set total=200 where id=$1', [w.id]); eq((await form(w)).amount, '100', 'знижка під час очікування: сума менша'); await q('update visits set total=0, discount=450 where id=$1', [w.id]); eq([(await row(w.id)).pay_until, (await state(w)).state], [null, 'none'], 'безкоштовний візит нічого не чекає');
    const x = await book('11:00', { email: 'off@example.com' }, olena, d), fx = await form(x); await set({ p_on: false }); eq([(await row(x.id)).pay_until, await letters(x.id)], [null, ['push', 'confirm']], 'вимкнули: хто чекав, той записаний'); await send(callback(KEY, fx)); eq((await row(x.id)).prepaid, 225, 'а оплата, що була в дорозі, зарахувалася');
    eq((await book('12:00', {}, olena, d)).pay_until, null, 'нові записи без передоплати'); await set({ p_on: true });
    const y = await book('14:00', {}, olena, d), fy = await form(y); await connect('replaced-key-0000'); eq((await send(callback(KEY, fy))).error, 'BAD_SIGNATURE', 'старий ключ уже не діє'); eq((await send(callback('replaced-key-0000', fy))).status, 'accept', 'новий діє');
    const z = await book('15:00', {}, olena, d), fz = await form(z), s = await rpc(OLENA, 'prepay_disconnect', { p_business_id: B }); eq([s.connected, s.on, s.merchant, s.key_end, (await row(z.id)).pay_until], [false, false, null, null, null], 'відключили'); eq([(await send(callback('replaced-key-0000', fz))).error, await one('select count(*) from internal.prepay_keys where business_id=$1', [B])], ['WRONG_MERCHANT', 0], 'ключа більше немає');
    await connect(); await set({ p_on: true, p_percent: 30 });
    // обійти через серію чи клас не вийде
    const ser = await rpc(null, 'create_series', { p_business_id: B, p_client: client(), p_items: [{ service_id: brows.id, staff_ids: [olena] }], p_start: await at(d, '16:00'), p_count: 2, p_idempotency_key: uuid() }); ok(ser.visits.every(a => a.pay_until), 'серія теж чекає на оплату');
    await q('update visits set pay_until = now() - interval \'1 hour\' where id = any($1)', [ser.visits.map(a => a.visit_id)]); await tick(); eq(await one(`select count(*) from visits where id = any($1) and status='cancelled'`, [ser.visits.map(a => a.visit_id)]), 2, 'і так само звільняється');
  });

  await section('Передоплата: гонки', async () => {
    const d = add(day, 2); let bad = 0;
    for (const h of ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00']) {                       // оплата проти прострочення
      const v = await book(h, {}, olena, d), f = await form(v); await past(v.id, 5); const r = await Promise.allSettled([tick(), send(callback(KEY, f)), send(callback(KEY, f)), state(v)]); if (r.some(x => x.status === 'rejected')) bad++;
      const x = await row(v.id); if (x.status !== 'confirmed' || x.prepaid !== 135 || x.pay_until || (await letters(v.id)).filter(k => k === 'push').length !== 1) { bad++; console.log(h, x, await letters(v.id), r.map(y => y.reason?.message)); } }
    eq(bad, 0, 'оплата й прострочення одночасно: гроші не губляться, подія одна');
    for (const h of ['10:00', '11:00', '12:00']) {                                                    // пізня оплата проти нового клієнта на той самий час
      const v = await book(h, {}, mariia, d), f = await form(v); await past(v.id, 5); await tick(); const [p, n] = await Promise.allSettled([send(callback(KEY, f)), book(h, {}, mariia, d)]); const x = await row(v.id);
      ok(p.status === 'fulfilled' && x.prepaid === 114 && (x.status === 'confirmed') !== (n.status === 'fulfilled'), `${h}: час дістався рівно одному`, JSON.stringify([x, n.reason?.message])); }
    const v = await book('16:00', {}, mariia, d), f = await form(v), r = await Promise.allSettled([rpc(null, 'prepay_drop', v.a), send(callback(KEY, f))]), x = await row(v.id); ok(x.prepaid === 114 && (x.status === 'confirmed' || (await info(v)).payments[0].late), 'скасування проти оплати', JSON.stringify([x, r]));
  });

  await section('Передоплата: функція pay', async () => {
    let got, reply = { orderReference: 'a', status: 'accept', time: 1, signature: 's' }, status = 200; const was = globalThis.fetch; const pay = await payFunction({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'srv' });
    globalThis.fetch = async (u, o) => { got = { u, o, body: JSON.parse(o.body) }; return new Response(JSON.stringify(reply), { status }); };
    try {
      const post = (body, type = 'application/json') => pay(new Request('https://x.test/pay', { method: 'POST', body, headers: { 'content-type': type } })), id = randomUUID();
      let r = await post('{"orderReference":"a","amount":300.00}'); eq([r.status, await r.json(), got.body.p_body, got.u], [200, reply, '{"orderReference":"a","amount":300.00}', 'https://db.test/rest/v1/rpc/prepay_callback'], 'тіло йде в базу без змін');
      await post(encodeURIComponent('{"orderReference":"а б","amount":300}') + '=', 'application/x-www-form-urlencoded'); eq(got.body.p_body, '{"orderReference":"а б","amount":300}', 'JSON, підписаний як форма'); await post('orderReference=a&amount=300', 'application/x-www-form-urlencoded'); eq(JSON.parse(got.body.p_body), { orderReference: 'a', amount: '300' }, 'звичайна форма');
      reply = { error: 'BAD_SIGNATURE' }; eq((await post('{}')).status, 400, 'підробка'); status = 500; eq((await post('{}')).status, 500, 'база не відповіла: нехай повторить'); eq((await post('')).status, 400, 'порожньо'); eq((await post('x'.repeat(30000))).status, 400, 'завелике');
      for (const method of ['POST', 'GET']) { r = await pay(new Request('https://x.test/pay?v=' + id, { method })); eq([r.status, r.headers.get('location')], [303, 'https://bilanfreelance.github.io/hodynka/#pay=' + id], 'повернення ' + method); }
      r = await pay(new Request('https://x.test/pay?v=//evil.test')); eq(r.headers.get('location'), 'https://bilanfreelance.github.io/hodynka/', 'чужа адреса не проходить'); eq((await pay(new Request('https://x.test/pay'))).status, 405, 'GET без запису');
    } finally { globalThis.fetch = was; }
    await rpc(OLENA, 'prepay_disconnect', { p_business_id: B });
  });
};
