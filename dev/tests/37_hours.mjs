// 2.8 (034): кілька погодинних обʼєктів одним бронюванням, у кожного своя година.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add } = t;
  const ms = x => Date.parse(x); let ph = 0; const who = n => ({ name: n, phone: '+38067' + String(5980000 + ++ph) }), slot = (d, h) => one(`select internal.iso(($1::date + $2::time) at time zone 'Europe/Kyiv')`, [d, h]);
  await section('2.8 погодинно: свій час у кожного', async () => {
    const U = await newUser('hours28@test.ua'), B = (await rpc(U, 'start_business', { p_name: 'Години', p_slug: 'hodyny28', p_sphere: 'rooms', p_units: [{ kind: 'sauna', name: 'Сауна', price: 800 }, { kind: 'gazebo', name: 'Альтанка', price: 200 }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', min_notice_min=0, max_advance_days=300 where id=$1`, [B]);
    const us = (await rpc(U, 'app_config', { p_business_id: B })).business.units, S = us.find(u => u.name === 'Сауна'), A = us.find(u => u.name === 'Альтанка'), D = add(today, 20);
    const items = m => [{ service_id: S.service_id, duration_min: 120 }, { service_id: A.service_id, duration_min: 120, parallel: true, ...(m && { shift: m }) }], book = async (n, h, i) => rpc(null, 'create_booking', { p_business_id: B, p_client: who(n), p_items: i, p_start: await slot(D, h), p_idempotency_key: uuid() });
    const v = await book('Оля', '12:00', items(180)), at = v.items.map(i => ms(i.starts_at)); eq(at, [ms(await slot(D, '12:00')), ms(await slot(D, '15:00'))], 'сауна о 12, альтанка о 15'); eq(v.total, 2000, 'сума за обидва');
    await err(book('Іра', '15:00', [items()[1]].map(({ parallel, ...x }) => x)), 'SLOT_TAKEN', 'альтанка зайнята о 15'); ok((await book('Ніна', '12:00', [{ service_id: A.service_id, duration_min: 120 }])).visit_id, 'а о 12 вона вільна');
    await err(book('Х', '12:00', items(7)), 'BAD_INPUT', 'дивний зсув'); await err(book('Х', '12:00', items(2000)), 'BAD_INPUT', 'завеликий зсув');
    const l = await rpc(null, 'get_free_slots', { p_business_id: B, p_items: items(180), p_from: add(D, 1), p_to: add(D, 1) }); ok(l.length && l.every(x => x.total === 2000), 'вільний час для пари з різними годинами');
    const m = await rpc(null, 'reschedule_booking', { p_visit_id: v.visit_id, p_token: v.manage_token, p_new_start: await slot(add(D, 1), '13:00'), p_expected_version: v.version }).catch(e => e); eq(m.items?.map(i => ms(i.starts_at)), [ms(await slot(add(D, 1), '13:00')), ms(await slot(add(D, 1), '16:00'))], 'перенесли разом, проміжок той самий', JSON.stringify(m).slice(0, 200));
  });
};
