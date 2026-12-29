// 2.8 (033): години чана чи альтанки, на які день і час обирають пізніше.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add } = t;
  let ph = 0; const who = n => ({ name: n, phone: '+38067' + String(5990000 + ++ph) }), slot = (d, h) => one(`select internal.iso(($1::date + $2::time) at time zone 'Europe/Kyiv')`, [d, h]);
  await section('2.8 час оберуть пізніше', async () => {
    const U = await newUser('later@test.ua'), B = (await rpc(U, 'start_business', { p_name: 'Потім', p_slug: 'potim28', p_sphere: 'rooms', p_units: [{ kind: 'cabin', count: 2, price: 1000 }, { kind: 'tub', name: 'Чан', price: 600 }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', min_notice_min=0, max_advance_days=300 where id=$1`, [B]);
    const us = (await rpc(U, 'app_config', { p_business_id: B })).business.units, by = n => us.find(u => u.name === n), C1 = by('Будиночок 1'), C2 = by('Будиночок 2'), T = by('Чан'); await q(`update units set price_weekend=900, cleaning=100 where id=$1`, [T.id]);
    let mon = add(today, 20); while (new Date(mon).getUTCDay() !== 5) mon = add(mon, 1); const F = mon, S = add(F, 1), E = add(F, 2);                           // пʼятниця, субота, неділя
    const base = { unit_id: C1.id, from: F, to: E, guests: 2 }, L = m => ({ later: [{ unit_id: T.id, duration_min: m }] }), quote = p => rpc(null, 'stay_quote', { p_business_id: B, p }), book = (n, p) => rpc(null, 'create_stay', { p_business_id: B, p_client: who(n), p: { agree: true, ...p }, p_idempotency_key: uuid() });
    const c0 = await quote(base), c = await quote({ ...base, ...L(120) }); eq([c.why, c.total - c0.total, c.package_left], [null, 1300, { [T.id]: 120 }], 'найнижча ціна за дні проживання + прибирання, одразу в сумі');
    const h = async (d, x, m = 120) => ({ unit_id: T.id, start: await slot(d, x), duration_min: m });
    eq((await quote({ ...base, ...L(120), hours: [await h(F, '18:00')] })).total, c.total, 'звичайний день: без доплати'); eq((await quote({ ...base, ...L(120), hours: [await h(S, '18:00')] })).total - c.total, 600, 'дорожчий день: лише різниця');
    const v = await book('Оля', { ...base, ...L(120) }), k = v.manage_token; eq([v.total, v.stay.pack_left.all.map(x => [x.unit_id, x.min, x.later.sum])], [c.total, [[T.id, 120, 1300]]], 'заброньовано, час чекає');
    const p = { kind: 'hour', ...await h(S, '18:00') }, mq = await rpc(null, 'more_quote', { p_visit_id: v.visit_id, p_token: k, p }); eq([mq.ok, mq.sum], [true, 600], 'доплату видно до підтвердження');
    await rpc(null, 'more_ask', { p_visit_id: v.visit_id, p, p_key: uuid(), p_token: k, p_expected: 600 }); let x = await rpc(null, 'get_booking', { p_visit_id: v.visit_id, p_token: k }); eq([x.total - c.total, x.stay.pack_left ?? null], [600, null], 'час обрано');
    x = await rpc(U, 'stay_change', { p_visit_id: v.visit_id, p: { hours: [] } }); eq([x.total, x.stay.pack_left.min], [c.total, 120], 'власник прибрав час: години лишилися гостю');
    await q(`update units set access='stay', for_units=array[$2]::uuid[] where id=$1`, [T.id, C1.id]); x = await rpc(U, 'stay_change', { p_visit_id: v.visit_id, p: { unit_id: C2.id } }); eq([x.total, x.stay.pack_left ?? null], [c0.total, null], 'інше житло без цього чана'); await err(book('Чужий', { ...base, ...L(120), from: add(F, 7), to: add(E, 7), unit_id: C2.id }), 'UNIT_UNFIT', 'чан не для цього житла'); await q(`update units set access='all', for_units='{}' where id=$1`, [T.id]);
    // Місця обмаль: вільне лише вікно на дві години, перший гість узяв його «на потім»
    const F2 = add(F, 14), E2 = add(F, 15), b2 = { from: F2, to: E2, guests: 2 }, off = (a, z) => q(`insert into timeoffs (business_id, resource_id, during) select $1, resource_id, tstzrange(($3::date + $4::time) at time zone 'Europe/Kyiv', ($5::date + $6::time) at time zone 'Europe/Kyiv') from units where id=$2`, [B, T.id, ...a, ...z]);
    await off([F2, '00:00'], [F2, '18:00']); await off([F2, '20:00'], [E2, '23:59']); eq((await quote({ ...b2, unit_id: C1.id, ...L(180) })).why, 'LATER_FULL', 'на три години місця немає');
    await book('Перший', { ...b2, unit_id: C1.id, ...L(120) }); eq((await quote({ ...b2, unit_id: C2.id, ...L(120) })).why, 'LATER_FULL', 'другому те саме вікно вже не обіцяємо');
    await rpc(U, 'save_more', { p_business_id: B, p: { later: false } }); await err(quote({ ...base, from: add(F, 21), to: add(E, 21), ...L(120) }), 'UNKNOWN_UNIT', 'власник вимкнув'); 
  });
};
