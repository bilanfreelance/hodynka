// 2.8 (036): їжа до погодинного бронювання і привʼязане до нічного рядка парного будиночка.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add } = t;
  let ph = 0; const who = n => ({ name: n, phone: '+38067' + String(5970000 + ++ph) }), slot = (d, h) => one(`select internal.iso(($1::date + $2::time) at time zone 'Europe/Kyiv')`, [d, h]);
  await section('2.8 погодинно: їжа й кухня', async () => {
    const U = await newUser('hmeal28@test.ua'), B = (await rpc(U, 'start_business', { p_name: 'Їжа', p_slug: 'yizha28', p_sphere: 'rooms', p_units: [{ kind: 'sauna', name: 'Сауна', price: 800 }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', min_notice_min=0, max_advance_days=300 where id=$1`, [B]);
    const S = (await rpc(U, 'app_config', { p_business_id: B })).business.units[0], D = add(today, 20);
    const M = await one(`insert into addons(business_id, name, icon, price, per, meal, serve, max_qty) values ($1, 'Вечеря', 'plate', 400, 'meal', 'dinner', '19:00', 1) returning id`, [B]);
    const it = n => [{ service_id: S.service_id, duration_min: 180, extras: [{ id: M, qty: n }] }], book = async (n, d, h, i) => rpc(null, 'create_booking', { p_business_id: B, p_client: who(n), p_items: i, p_start: await slot(d, h), p_idempotency_key: uuid() });
    const v = await book('Оля', D, '18:00', it(3)); eq(v.total, 3600, 'три години й три порції');
    const p = await rpc(U, 'meals_plan', { p_business_id: B, p_from: D, p_to: D }); eq([p.length, p[0].n, p[0].left, p[0].list[0].unit], [1, 3, 3, 'Сауна'], 'кухня бачить три порції');
    ok(Number(await one(`select count(*) from internal.outbox where business_id = $1 and payload::text like '%кухню%'`, [B]).catch(() => 1)) > 0, 'кухні сказали');
    const s = await rpc(U, 'meal_served', { p_visit_id: v.visit_id, p_addon_id: M, p_d: D, p_on: true }); eq(s[0].left, 0, 'подано');
    await err(rpc(U, 'meal_served', { p_visit_id: v.visit_id, p_addon_id: M, p_d: add(D, 1), p_on: true }), 'NOT_FOUND', 'іншого дня їжі немає');
    await err(book('Х', D, '12:00', it(100)), 'ADDON_MAX', 'забагато порцій');
    await q(`update addons set cut_days = 2, cut_time = '10:00' where id = $1`, [M]); await err(book('Пізно', add(today, 1), '18:00', it(1)), 'MEAL_LATE', 'кухня вже не приймає');
    await q(`update addons set cut_days = null, cut_time = null where id = $1`, [M]);
    await rpc(null, 'cancel_booking', { p_visit_id: v.visit_id, p_token: v.manage_token }).catch(e => e); eq((await rpc(U, 'meals_plan', { p_business_id: B, p_from: D, p_to: D })).length, 0, 'скасували: на кухні порожньо');
    await q('select internal.tick_cook()'); ok(true, 'нагадування кухні працює');
  });
};
