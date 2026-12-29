// Перевірка перед випуском 2.0: помилки, знайдені свіжим оком. Каса й онлайн-оплата, абонемент у проживанні, взаємні блокування, важкий пошук.
export default async t => {
  const { section, ok, eq, rpc, q, one, pool, newUser, uuid, today, add, service } = t, D = n => add(today, n);
  let U, B, C1, C2, C3, SA, TUB, ph = 0;
  const guest = () => ({ name: 'Гість', phone: '+38067240' + String(1000 + ++ph) });
  const stay = (p, o = {}) => rpc(null, 'create_stay', { p_business_id: B, p_client: guest(), p: { from: D(3), to: D(5), guests: 1, agree: true, ...p }, p_idempotency_key: uuid(), ...o });
  const row = id => q(`select status::text, total, prepaid, covered, paid_at is not null paid, internal.taken(id) taken from visits where id=$1`, [id]).then(r => Object.values(r[0]));
  const cash = async () => (await rpc(U, 'app_cash', { p_business_id: B })).tills.cash.now, mark = (v, on, till) => rpc(U, 'set_visit_paid', { p_visit_id: v.visit_id, p_paid: on, ...(till && { p_till: till }) });
  const prepay = (on, percent = 30) => rpc(U, 'prepay_set', { p_business_id: B, p_on: on, p_percent: percent }), form = v => rpc(null, 'prepay_form', { p_visit_id: v.visit_id, p_token: v.manage_token });
  const order = v => one('select id from internal.prepay_orders where visit_id=$1 order by created_at limit 1', [v.visit_id]), bank = async v => q(`select internal.prepay_apply($1,'approved',true)`, [await order(v)]), back = async (v, what) => rpc(U, 'prepay_return', { p_id: await order(v), p_what: what });
  const drop = v => rpc(U, 'cancel_booking', { p_visit_id: v.visit_id }).then(async r => { if ((await rpc(U, 'app_visit', { p_visit_id: v.visit_id })).in_hand > 0) await rpc(U, 'money_back', { p_visit_id: v.visit_id, p_how: 'returned' }); return r; });

  await section('Рецензія: онлайн-оплата й каса', async () => {
    U = await newUser('rev24@test.ua'); B = (await rpc(U, 'start_business', { p_name: 'Сосни', p_slug: 'sosny-24', p_sphere: 'rooms', p_owner_name: 'Ганна', p_units: [{ kind: 'cabin', count: 3, price: 1000 }, { kind: 'sauna', price: 700 }, { kind: 'tub', price: 600 }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=10000, min_notice_min=0, max_advance_days=700 where id=$1`, [B]);
    await rpc(U, 'save_hours', { p_business_id: B, p_resource_id: null, p_week: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, [['07:00', '23:00']]])) });
    [C1, C2, C3, SA, TUB] = (await rpc(U, 'app_config', { p_business_id: B })).business.units; await rpc(U, 'prepay_connect', { p_business_id: B, p_merchant: 'sosny_24', p_secret: 'secret-secret-24' }); await prepay(true);
    // решту взяли готівкою, потім повернули онлайн-частину: у касі лишилася лише готівка
    let v = await stay({ unit_id: C1.id }); await form(v); await bank(v); await mark(v, true, 'cash'); eq([await row(v.visit_id), await cash()], [['confirmed', 2000, 600, 0, true, 0], 1400], 'онлайн 600, готівка 1400');
    await back(v, 'returned'); eq([await row(v.visit_id), await cash()], [['confirmed', 2000, 0, 0, false, 1400], 1400], 'повернули онлайн: каса та сама, 600 клієнт винен знову');
    const inCal = (await rpc(U, 'app_stays', { p_business_id: B, p_from: D(0), p_to: D(9) })).stays.find(x => x.visit_id === v.visit_id); eq([inCal.taken, inCal.settled, inCal.paid], [1400, false, false], 'і це видно в списку');
    await back(v, 'none'); eq([await row(v.visit_id), await cash()], [['confirmed', 2000, 600, 0, true, 0], 1400], 'позначку зняли: усе, як було'); await drop(v); await back(v, 'returned');
    // решту закрили знижкою: «оплачено» поставила база, готівки не було
    v = await stay({ unit_id: C1.id }); await form(v); await bank(v); await rpc(U, 'set_visit_discount', { p_visit_id: v.visit_id, p_percent: 100 }); const was = await cash(); eq((await row(v.visit_id)).slice(1, 5), [600, 600, 0, true], 'решту подаровано');
    await back(v, 'returned'); eq([(await row(v.visit_id)).slice(1, 6), await cash()], [[600, 0, 0, false, 0], was], 'повернули: у касі нічого не зʼявилося'); await drop(v);
    // чекали на передоплату, а клієнт заплатив на місці
    v = await stay({ unit_id: C1.id }); await form(v); await mark(v, true, 'cash'); await q(`update visits set pay_until=now()-interval '10 minutes' where id=$1 and pay_until is not null`, [v.visit_id]); await q('select internal.prepay_expire()');
    eq([await row(v.visit_id), await cash()], [['confirmed', 2000, 0, 0, true, 0], 2000], 'оплачений на місці запис база не скасовує');
    await bank(v); eq([await row(v.visit_id), await cash()], [['confirmed', 2000, 600, 0, false, 2000], 2000], 'дійшла ще й онлайн-оплата: готівка на місці');
    eq([(await rpc(U, 'prepay_settings', { p_business_id: B })).due.map(x => [x.visit_id, x.amount, x.why]), (await rpc(U, 'prepay_visit', { p_visit_id: v.visit_id })).payments[0].double, await one(`select title from internal.events where business_id=$1 order by id desc limit 1`, [B])], [[[v.visit_id, 600, 'double']], true, 'Поверни клієнту 600 ₴'], 'власник знає, що треба повернути');
    await back(v, 'returned'); eq([await row(v.visit_id), await cash(), (await rpc(U, 'prepay_settings', { p_business_id: B })).due], [['confirmed', 2000, 0, 0, true, 0], 2000, []], 'повернув: оплачено на місці'); await drop(v);
    // те саме для звичайного запису на години: «уже взято» видно в календарі
    const f = (await rpc(null, 'get_free_slots', { p_business_id: B, p_items: [{ service_id: SA.service_id, duration_min: 120 }], p_from: D(4), p_to: D(4) }))[0];
    v = await rpc(null, 'create_booking', { p_business_id: B, p_client: guest(), p_items: [{ service_id: SA.service_id, duration_min: 120 }], p_start: f.starts_at, p_idempotency_key: uuid() }); await form(v); await bank(v); await mark(v, true, 'card'); await back(v, 'returned');
    const c = (await rpc(U, 'app_calendar', { p_business_id: B, p_from: D(4), p_to: D(4) })).visits.find(x => x.visit_id === v.visit_id); eq([c.total, c.prepaid, c.taken, c.paid], [1400, 0, 980, false], 'календар: взято 980 із 1400'); await drop(v); await prepay(false);
  });

  await section('Рецензія: абонемент на сауну в проживанні', async () => {
    const h = (u, at) => ({ unit_id: u.id, start: `${D(4)}T${at}`, duration_min: 120 }), v = await stay({ unit_id: C2.id, hours: [h(SA, '15:00')] }), cl = await one('select client_id from visits where id=$1', [v.visit_id]);
    const { id: ty } = await rpc(U, 'save_pass_type', { p_business_id: B, p: { name: 'Сауна 5', visits: 5, price: 3000, service_ids: [SA.service_id], days: 90 } }), p = await rpc(U, 'sell_pass', { p_business_id: B, p: { kind: 'visits', type_id: ty, client_id: cl, key: uuid() } });
    await rpc(U, 'use_pass', { p_visit_id: v.visit_id, p_pass_id: p.id }); eq((await row(v.visit_id)).slice(1, 4), [2000, 0, 1400], 'сауну закрив абонемент');
    const uses = () => q('select i.service_name n, u.amount a from pass_uses u join visit_items i on i.id=u.item_id where u.visit_id=$1', [v.visit_id]), change = p => rpc(U, 'stay_change', { p_visit_id: v.visit_id, p }), left = async () => (await rpc(U, 'app_pass', { p_pass_id: p.id })).left;
    await change({ hours: [h(TUB, '09:00'), h(SA, '15:00')] }); eq([(await row(v.visit_id)).slice(1, 4), await uses()], [[3200, 0, 1400], [{ n: 'Сауна', a: 1400 }]], 'додали раніший чан: абонемент лишився на сауні, чан платний');
    await rpc(U, 'save_unit', { p_business_id: B, p: { id: TUB.id, price: 700 } }); await change({ hours: [h(SA, '15:00')] }); await mark(v, true, 'cash'); const was = await cash();
    await change({ hours: [h(TUB, '15:00')] }); eq([await row(v.visit_id), await uses(), await left(), await cash()], [['confirmed', 3400, 0, 0, false, 2000], [], 5, was], 'сауну замінили на чан за ту саму ціну: заняття повернулося, доплата видна, каса не змінилась');
    eq(await one('select count(*) from visit_items where visit_id=$1 and pos>1000', [v.visit_id]), 0, 'зайвих рядків немає'); await mark(v, false); await mark(v, false); await drop(v);
  });

  await section('Рецензія: зустрічні блокування', async () => {
    // Чуже зʼєднання вже тримає перше блокування й тягнеться по друге, поки наша функція працює
    const cross = async (hold, run, then) => { const c = await pool.connect(); try { await c.query('begin'); await c.query(...hold); const r = run().then(() => 'ok', e => e.code || e.message); await new Promise(x => setTimeout(x, 150)); let a = 'ok'; await c.query(...then).catch(e => { a = e.code; }); await c.query(a === 'ok' ? 'commit' : 'rollback'); return [a, await r]; } finally { c.release(); } };
    await q(`update internal.prepay_keys set via='mono', secret=$2 where business_id=$1`, [B, 'u' + 'T'.repeat(40)]); await prepay(true);
    const v = await stay({ unit_id: C3.id }), ref = (await form(v)).fields.order; await service('mono_take', { p_ref: ref }); await service('mono_made', { p_ref: ref, p_invoice: 'inv-24', p_page: 'https://pay.example/24' });
    eq(await cross(['select internal.lock_visit($1)', [v.visit_id]], () => service('mono_dropped', { p_ref: ref }), ['select 1 from internal.prepay_orders where ref=$1 for update', [ref]]), ['ok', 'ok'], 'банк скасував рахунок і надіслав сповіщення водночас');
    const { ticket } = await rpc(U, 'mono_connect', { p_business_id: B, p_token: 'u' + 'N'.repeat(40) });
    eq(await cross(['select 1 from businesses where id=$1 for no key update', [B]], () => service('mono_checked', { p_ticket: ticket, p_merchant: 'm24', p_name: 'x', p_key: 'A'.repeat(60) }), ['update internal.mono_new set at=now() where business_id=$1', [B]]), ['ok', 'ok'], 'власник підключає mono двічі поспіль');
    const bot = await one('select name from internal.bot'); await service('bot_ready', { p_name: 'hodynka_24_bot' }); const { url } = await rpc(null, 'tg_code', { p_visit_id: v.visit_id, p_token: v.manage_token });
    eq(await cross(['select internal.lock_visit($1)', [v.visit_id]], () => service('bot_update', { p: { update_id: 2400001, message: { chat: { id: 24, type: 'private' }, text: '/start ' + url.split('=')[1] } }, p_base: 'https://x/' }), ['delete from internal.tg_codes where visit_id=$1', [v.visit_id]]), ['ok', 'ok'], 'кнопка на сайті й Start у боті водночас'); await service('bot_ready', { p_name: bot });
    // Скасували запис із відкритим рахунком: функцію pay будимо одразу, щоб рахунок закрили
    await prepay(true); const w = await stay({ unit_id: C2.id }), r2 = (await form(w)).fields.order; await service('mono_take', { p_ref: r2 }); await service('mono_made', { p_ref: r2, p_invoice: 'inv-24b', p_page: 'https://pay.example/24b' });
    if (!await one(`select to_regnamespace('net')`)) {
      await q(`create schema net; create table net.calls (u text); create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns int language sql as $$ insert into net.calls values (url); select 1 $$; grant usage on schema net to public; grant all on net.calls to public`);
      try { await rpc(null, 'prepay_drop', { p_visit_id: w.visit_id, p_token: w.manage_token }); ok(await one(`select count(*) from net.calls where u like '%m=tick'`) > 0, 'рахунок скасованого запису закриваємо одразу'); } finally { await q('drop schema net cascade'); }
    }
    await prepay(false);
  });

  await section('Рецензія: пошук на рік наперед не займає бази', async () => {
    await rpc(U, 'save_unit', { p_business_id: B, p: { kind: 'bunk', count: 60, price: 400 } }); const all = await q(`select id from units where business_id=$1 and kind='bunk'`, [B]);
    for (const u of all) await rpc(U, 'block_unit', { p_unit_id: u.id, p_from: D(20), p_to: D(21) });
    const s = Date.now(), r = await rpc(null, 'stay_search', { p_business_id: B, p_from: D(5), p_to: D(370), p_guests: 1 }), ms = Date.now() - s; eq([r.units.length, r.units.filter(x => x.why === 'DATES_TAKEN').length, r.units.every(x => Array.isArray(x.near))], [63, 60, true], 'усі місця з ціною'); ok(ms < 2500, 'швидше за межу гостя (3 с)', ms);
    const x = await rpc(null, 'stay_search', { p_business_id: B, p_from: D(19), p_to: D(22), p_guests: 1 }); ok(x.units.filter(y => !y.free).every(y => y.near.length > 0), 'для звичайних дат сусідні вільні є');
  });
};
