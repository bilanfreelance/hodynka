// 2.9 (037): переказ на картку для занять і курсів
export default async t => {
  const { section, ok, eq, rpc, q, one, newUser, uuid, today, add } = t; let ph = 0;
  await section('2.9 переказ на картку: заняття й курси', async () => {
    const U = await newUser('classcard@test.ua'), B = (await rpc(U, 'start_business', { p_name: 'Йога', p_slug: 'yogacard', p_sphere: 'fitness', p_owner_name: 'Оля', p_owner_works: true })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', max_advance_days=300 where id=$1`, [B]);
    const me = (await rpc(U, 'app_config', { p_business_id: B })).staff[0].id, svc = (await rpc(U, 'save_service', { p_business_id: B, p: { name: 'Йога', active: true, online: true, duration_min: 60, price: 300, is_class: true, seats: 2, staff: { [me]: {} } } })).id;
    const plan = p => rpc(U, 'save_class_plan', { p_business_id: B, p: { service_id: svc, staff_id: me, from: add(today, 7), ...p } }); await plan({ kind: 'weekly', days: [{ d: 2, t: '15:00' }] }); const k = await plan({ kind: 'course', name: 'Курс', days: [{ d: 3, t: '15:00' }], lessons: 4, price: 1000, capacity: 2 });
    await rpc(U, 'save_more', { p_business_id: B, p: { card: { number: '4242424242424242', percent: 30, wait: 2, hold: true } } });
    const pub = await rpc(null, 'get_public_business', { p_slug: 'yogacard' }), s = pub.classes.sessions.find(x => x.plan_id !== k.id); eq(pub.more.card, { percent: 30, wait: 2 }, 'сторінка знає відсоток і час, але не номер');
    const who = n => ({ name: n, phone: '+38067' + (6970000 + ++ph) }), seat = (n, seats = 1, w = false) => rpc(null, 'book_class_seat', { p_business_id: B, p_session_id: s.id, p_client: who(n), p_idempotency_key: uuid(), p_seats: seats, p_join_waitlist: w }), inf = async x => (await rpc(null, 'stay_info', { p_visit_id: x.visit_id, p_token: x.manage_token })).card, st = x => one('select status::text from visits where id=$1', [x.visit_id]);
    const a = await seat('Аня', 2), w = await seat('Черга', 1, true), c = await rpc(null, 'book_course', { p_business_id: B, p_plan_id: k.id, p_client: who('Курс'), p_idempotency_key: uuid() });
    const ia = await inf(a); eq([ia.sum, ia.rest, !!ia.until], [180, 420, true], 'заняття: 30% за двох і час'); eq(await inf(w), null, 'у черзі не просимо'); eq([(await inf(c)).sum, (await inf(c)).rest], [300, 700], 'курс: 30% від усього');
    eq((await rpc(U, 'app_due', { p_business_id: B })).card.map(x => x.sum).sort(), [180, 300], 'власник бачить обидва, курс один раз'); eq((await rpc(U, 'app_visit', { p_visit_id: a.visit_id })).card?.sum, 180, 'і в записі');
    await q(`update businesses set more = jsonb_set(more, '{card,hold}', '"2020-01-01T00:00:00Z"') where id=$1`, [B]); await q(`update visits set created_at = now() - interval '3 hours' where business_id=$1`, [B]); await rpc(null, 'card_told', { p_visit_id: c.visit_id, p_token: c.manage_token });
    await q('select internal.tick_card()'); eq([await st(a), await st(w), await st(c)], ['cancelled', 'confirmed', 'confirmed'], 'неоплачене звільнили, місце дісталося черзі, курс «переказав» лишився');
    ok(Date.parse((await inf(w)).until) > Date.now() + 6e6, 'черга має свої дві години'); await q('select internal.tick_card()'); eq(await st(w), 'confirmed', 'і її не скасували одразу');
    const g = await rpc(null, 'get_booking', { p_visit_id: a.visit_id, p_token: a.manage_token }); eq([g.status, g.unpaid], ['cancelled', true], 'людина бачить чому');
    const d = await seat('Діна'); await rpc(null, 'cancel_booking', { p_visit_id: d.visit_id, p_token: d.manage_token }); eq((await rpc(null, 'get_booking', { p_visit_id: d.visit_id, p_token: d.manage_token })).unpaid, false, 'сама скасувала: інша річ');
    const e = await rpc(null, 'book_course', { p_business_id: B, p_plan_id: k.id, p_client: who('Курс 2'), p_idempotency_key: uuid() }); await q(`update visits set created_at = now() - interval '3 hours' where pack = (select pack from visits where id=$1)`, [e.visit_id]); await q('select internal.tick_card()'); eq((await q('select distinct status::text s from visits where pack = (select pack from visits where id=$1)', [e.visit_id])).map(x => x.s), ['cancelled'], 'неоплачений курс знято цілком');
  });
};
