// Можливості 1.1 разом: знижка + передоплата + абонемент + гроші + лист очікування + відгуки.
import { callback } from '../pay.mjs';
export default async t => {
  const { section, ok, eq, rpc, q, one, uuid, add, mon, at, B, olena, iryna, sv, OLENA, service } = t, KEY = 'разом-key-1234567890'.replace(/[^\x20-\x7e]/g, 'x'), brows = sv['Оформлення брів'], day = add(mon, 16);
  let n = 0; const phone = () => '+38073' + String(4440000 + ++n);
  const book = async (h, c, who = iryna, d = day) => { const v = await rpc(null, 'create_booking', { p_business_id: B, p_client: c, p_items: [{ service_id: brows.id, staff_ids: [who] }], p_start: await at(d, h), p_idempotency_key: uuid() }); return { ...v, a: { p_visit_id: v.visit_id, p_token: v.manage_token } }; };
  const row = id => q('select status::text, total::int, discount::int, covered::int, prepaid::int, pay_until, paid_at from visits where id=$1', [id]).then(r => r[0]);
  const pay = async v => service('prepay_callback', { p_body: JSON.stringify(callback(KEY, (await rpc(null, 'prepay_form', v.a)).fields)) });
  await q('update businesses set max_advance_days=200, online_enabled=true, online_verify=false, waitlist_on=true, reviews_on=true where id=$1', [B]);
  const client = async pct => { const p = phone(), id = (await rpc(OLENA, 'save_client', { p_business_id: B, p_client: { name: 'Постійна ' + n, phone: p } })).id; if (pct) await rpc(OLENA, 'set_client_discount', { p_client_id: id, p_percent: pct }); return { id, c: { name: 'Постійна ' + n, phone: p, email: `together${n}@example.com` } }; };

  await section('Разом: передоплата зі знижкою, абонементом і відгуками', async () => {
    await rpc(OLENA, 'prepay_connect', { p_business_id: B, p_merchant: 'razom_shop', p_secret: KEY }); await rpc(OLENA, 'prepay_set', { p_business_id: B, p_on: true, p_percent: 30 });
    const a = await client(50), v = await book('10:00', a.c), r = await row(v.visit_id); eq([r.total, r.discount, !!r.pay_until], [150, 150, true], 'брови 300, знижка 50%: 150, час утримано');
    eq((await rpc(null, 'prepay_state', v.a)).amount, 45, 'передоплата 30% від 150 = 45'); await pay(v); const p = await row(v.visit_id); eq([p.prepaid, p.pay_until, p.total, p.discount], [45, null, 150, 150], 'оплачено, знижка на місці');
    const s = await rpc(OLENA, 'sell_pass', { p_business_id: B, p: { key: uuid(), kind: 'money', amount: 1000, price: 1000 } }), code = s.code || (await one('select code from passes where id=$1', [s.id || s.pass_id]));
    await rpc(OLENA, 'use_pass', { p_visit_id: v.visit_id, p_code: code }); const c = await row(v.visit_id); eq([c.total, c.covered, c.prepaid, c.total + c.discount + c.covered], [45, 105, 45, 300], 'сертифікат закрив решту, внесене онлайн не зникло'); ok(c.paid_at, 'більше платити нічого, тож оплачено');
    const g = await client(100), f = await book('11:00', g.c), z = await row(f.visit_id); eq([z.total, z.pay_until], [0, null], 'знижка 100%: передоплати не просимо');
    eq(await one(`select count(*) from internal.outbox where visit_id=$1 and kind='confirm'`, [f.visit_id]), 1, 'лист-підтвердження пішов одразу');
  });

  await section('Разом: неоплачений запис зник, місце дісталося черзі, а відгуку не просимо', async () => {
    const a = await client(), v = await book('12:00', a.c); ok((await row(v.visit_id)).pay_until, 'чекає на оплату');
    const off = []; for (const [x, y] of [['00:00', '12:00'], ['13:00', '23:59']]) off.push((await rpc(OLENA, 'add_timeoff', { p_resource_id: iryna, p_from: await at(day, x), p_to: await at(day, y) })).timeoff_ids);
    const w = await rpc(null, 'join_waitlist', { p_business_id: B, p_client: { name: 'Черга', phone: phone(), email: 'cherha20@example.com' }, p_items: [{ service_id: brows.id, staff_ids: [iryna] }], p_from: day, p_to: day, p_part: 'any' }); ok(w.token, 'стала в чергу');
    const mails = () => one(`select count(*) from internal.outbox where kind='free' and email='cherha20@example.com'`);
    await q('select internal.tick_wait()'); eq(await mails(), 0, 'поки час тримають за іншою людиною, листа немає');
    await q(`update visits set pay_until=now()-interval '1 minute' where id=$1`, [v.visit_id]); await q('select internal.tick_prepay()'); eq((await row(v.visit_id)).status, 'cancelled', 'час минув, запис зник');
    await q(`update waitlist set checked_at = checked_at - interval '1 hour'`); await q('select internal.tick_wait()'); eq(await mails(), 1, 'черга отримала лист');
    await q('select internal.tick_reviews()'); eq(await one(`select count(*) from internal.outbox where kind='review' and visit_id=$1`, [v.visit_id]), 0, 'за скасований відгуку не просимо');
    for (const x of off.flat()) await rpc(OLENA, 'remove_timeoff', { p_timeoff_id: x });
    await rpc(OLENA, 'prepay_set', { p_business_id: B, p_on: false });
  });

  await section('Разом: гроші не рахуються двічі', async () => {
    const m = (await one(`select (date_trunc('month', now() at time zone 'Europe/Kyiv'))::date::text`)), before = await rpc(OLENA, 'app_money', { p_business_id: B, p_month: m });
    const a = await client(), rev = x => x.revenue ?? x.earned ?? x.total?.revenue ?? x.sum?.revenue;
    ok(rev(before) != null, 'відповідь має виручку', JSON.stringify(before).slice(0, 300));
    const ty = await rpc(OLENA, 'save_pass_type', { p_business_id: B, p: { name: 'Разом 5', visits: 5, service_ids: [brows.id], price: 1000 } }), id = ty.id || ty.type_id || ty.types?.find(x => x.name === 'Разом 5')?.id;
    const s = await rpc(OLENA, 'sell_pass', { p_business_id: B, p: { key: uuid(), kind: 'visits', type_id: id, client_id: a.id, price: 1000 } }), pid = s.id || s.pass_id;
    const L = await one('select id from locations where business_id=$1', [B]), v = await one(`insert into visits (business_id,location_id,client_id,client_name,status,source,starts_at,ends_at,total,currency) values ($1,$2,$3,'Т','completed','staff',now()-interval '3 minutes',now()-interval '1 minute',300,'UAH') returning id`, [B, L, a.id]);
    const it = await one(`insert into visit_items (business_id,visit_id,pos,service_id,service_name,price,duration_min,starts_at,ends_at) values ($1,$2,0,$3,'Брови',300,2,now()-interval '3 minutes',now()-interval '1 minute') returning id`, [B, v, brows.id]);
    await q('insert into visit_item_resources (business_id,visit_item_id,resource_id) values ($1,$2,$3)', [B, it, olena]);
    await rpc(OLENA, 'use_pass', { p_visit_id: v, p_pass_id: pid }); eq((({ total, covered }) => [total, covered])(await row(v)), [0, 300], 'візит закрито абонементом');
    const after = await rpc(OLENA, 'app_money', { p_business_id: B, p_month: m }); eq(rev(after) - rev(before), 1000, 'дохід виріс лише на ціну абонемента');
  });
};
