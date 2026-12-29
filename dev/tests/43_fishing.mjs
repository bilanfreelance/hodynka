// 2.9 (039): рибні місця, прокат речей із кількістю, ціна за день і добу, свої правила, залишок додаткового.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, today, add } = t;
  let ph = 0; const who = n => ({ name: n, phone: '+38067' + String(5990000 + ++ph) }), slot = (d, h) => one(`select internal.iso(($1::date + $2::time) at time zone 'Europe/Kyiv')`, [d, h]);
  // Середа далеко від свят і переведення годинника
  let D = add(today, 20); while (new Date(D + 'T12:00Z').getUTCDay() !== 3) D = add(D, 1); const SA = add(D, 3);
  let U, B, us; const cf = async () => (await rpc(U, 'app_config', { p_business_id: B })).business, by = n => us.find(u => u.name === n), save = p => rpc(U, 'save_unit', { p_business_id: B, p });
  const book = async (n, d, h, items, x = {}) => rpc(null, 'create_booking', { p_business_id: B, p_client: who(n), p_items: items, p_start: await slot(d, h), p_idempotency_key: 'fish-' + n + '-' + ph + '-0123456789', ...x });
  const free = (items, d = D) => rpc(null, 'get_free_slots', { p_business_id: B, p_items: items, p_from: d, p_to: d }), left = async (d, a, z) => rpc(null, 'things_left', { p_business_id: B, p_start: await slot(d, a), p_end: await slot(d, z) });
  const week = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, [['07:00', '19:00']]]));

  await section('2.9 рибні місця: година, день, доба', async () => {
    U = await newUser('fish29@test.ua');
    B = (await rpc(U, 'start_business', { p_name: 'Тихий плес', p_slug: 'tykhyi-ples', p_sphere: 'rooms', p_units: [
      { kind: 'fishing', by: 'night', name: 'Місце', count: 3, price: 1000, check_in: '13:00', check_out: '12:00', rods: 4, pair: { price: 100, full_price: 800, full_weekend: 900, max_hours: 6 } },
      { kind: 'fishing', by: 'hour', name: 'Берег', count: 2, price: 500, full_only: true },
      { kind: 'lake', by: 'hour', name: 'Ставок', shared: true, ticket: 'day', price: 250, crowd: 50, access: 'all' },
      { kind: 'thing', icon: 'lounger', name: 'Лежаки', shared: true, crowd: 25, online_max: 15, ticket: 'day', price: 100 },
      { kind: 'thing', icon: 'boat', name: 'Човни', shared: true, crowd: 3, price: 200, full_price: 900, round_price: 1500, max_hours: 4 }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', min_notice_min=0, max_advance_days=300 where id=$1`, [B]);
    for (const u of (await cf()).units) await rpc(U, 'save_unit', { p_business_id: B, p: { id: u.id, week } });
    us = (await cf()).units; const M = us.filter(u => u.name === 'Місце 1'), H = M.find(u => u.by === 'hour'); eq([M.length, H.full_price, H.full_weekend, M[0].rods, M[1].rods], [2, 800, 900, 4, 4], 'місце з трьома тарифами');
    const it = (u, m, x) => ({ service_id: u.service_id, duration_min: m, ...x });
    eq((await free([it(H, 180)]))[0].total, 300, 'три години'); eq((await free([it(H, 720)])).map(x => [x.local_start.slice(11, 16), x.total]), [['07:00', 800]], 'весь день не дорожчий за денну ціну'); eq((await free([it(H, 720)], SA))[0].total, 900, 'у вихідний своя денна ціна');
    const v = await book('Іван', D, '07:00', [it(H, 720)]); eq(v.total, 800, 'день заброньовано'); eq((await rpc(null, 'stay_quote', { p_business_id: B, p: { unit_id: M.find(u => u.by === 'night').id, from: D, to: add(D, 1), guests: 1 } })).ok, false, 'на ту саму добу вже ні');
    eq((await free([{ service_id: H.service_id, full: true }], add(D, 1))).map(x => [x.local_start.slice(11, 16), x.total]), [['07:00', 800]], 'тариф «весь день»'); eq((await free([{ service_id: H.service_id, full: true }, { service_id: by('Берег 1').service_id }], SA))[0].total, 1400, 'разом із денним, у вихідний');
    await err(free([it(H, 90)]), 'BAD_DURATION', 'півтори години');
    const b1 = by('Берег 1'), b2 = by('Берег 2'); eq((await free([it(b1, 60), it(b2, 60)])).map(x => [x.local_start.slice(11, 16), x.total]), [['07:00', 1000]], 'два місця разом: один початок, дві ціни');
    const w = await book('Двоє', D, '07:00', [it(b1, 60), it(b2, 60)]); eq(w.items.map(i => i.starts_at === w.items[0].starts_at && i.ends_at === w.items[0].ends_at), [true, true], 'поруч, на весь день'); eq((await free([it(b2, 60)])).length, 0, 'зайняте');
    await err(free([it(b1, 60), it(H, 60)]), 'BAD_INPUT', 'день і години разом ні');
    const p = by('Ставок'); eq((await free([it(p, 60, { people: 3 })]))[0].total, 750, 'три квитки'); eq((await book('Гурт', D, '07:00', [it(p, 60, { people: 3 }), it(by('Лежаки'), 60, { people: 2 })])).total, 950, 'квитки з лежаками');
  });

  await section('2.9 речі з кількістю', async () => {
    const L = by('Лежаки'), C = by('Човни'), it = (u, m, x) => ({ service_id: u.service_id, duration_min: m, ...x });
    const pub = (await rpc(null, 'get_booking_page', { p_slug: 'tykhyi-ples' }).catch(() => null)); if (pub) { const l = pub.business.units.find(u => u.name === 'Лежаки'); eq([l.crowd, 'online_max' in l], [15, false], 'гість бачить лише онлайн-частину'); }
    eq((await left(D, '07:00', '19:00')).units[L.id], 13, 'вільно 13 з 15'); await err(book('Багато', D, '07:00', [it(L, 60, { people: 14 })]), 'SLOT_TAKEN', 'чотирнадцяти вже немає'); await err(book('Забагато', D, '07:00', [it(L, 60, { people: 16 })]), 'TOO_MANY_GUESTS', 'більше за онлайн');
    await book('Решта', D, '07:00', [it(L, 60, { people: 13 })]); eq((await left(D, '07:00', '19:00')).units[L.id], 0, 'онлайн скінчились'); eq((await free([it(L, 60, { people: 1 })])).length, 0, 'і день закрито');
    ok((await rpc(U, 'staff_create', { p_business_id: B, p_client: who('На місці'), p_items: [it(L, 720, { people: 10 })], p_start: await slot(D, '07:00') })).visit_id, 'сам власник може записати решту');
    // Човни: години, стеля дня, доба
    eq((await free([it(C, 120, { people: 2 })]))[0].total, 800, 'два човни на дві години'); eq((await free([it(C, 720, { people: 2 })]))[0].total, 1800, 'на день двома цінами дня');
    const r = await book('Доба', D, '15:00', [it(C, 1440, { people: 2, round: true })]); eq(r.total, 3000, 'доба, два човни'); eq(Date.parse(r.items[0].ends_at) - Date.parse(r.items[0].starts_at), 864e5, 'рівно доба через ніч');
    eq([(await left(D, '16:00', '18:00')).units[C.id], (await left(add(D, 1), '10:00', '12:00')).units[C.id], (await left(add(D, 1), '15:00', '16:00')).units[C.id], (await left(D, '10:00', '15:00')).units[C.id]], [1, 1, 3, 3], 'повернули через добу');
    await err(book('Перетин', D, '14:00', [it(C, 120, { people: 2 })]), 'SLOT_TAKEN', 'години, що перетинаються'); ok((await book('Один', D, '14:00', [it(C, 120)])).visit_id, 'а один ще є'); eq((await left(D, '15:00', '16:00')).units[C.id], 0, 'усі три в ділі');
    await err(book('Ніч', add(D, 5), '03:00', [it(C, 1440, { round: true })]), 'OUTSIDE_HOURS', 'уночі не видають'); await err(book('Півтори', add(D, 5), '10:00', [it(C, 2160, { round: true })]), 'BAD_DURATION', 'півтори доби'); await err(book('Ч', add(D, 5), '08:00', [it(C, 1440)]), 'OUTSIDE_HOURS', 'без доби на 24 години ні');
    eq((await book('Дві', add(D, 5), '10:00', [it(C, 2880, { round: true })])).total, 3000, 'дві доби'); await err(book('Довго', D, '07:00', [it(by('Ставок'), 60, { round: true })]), 'BAD_DURATION', 'доби для квитка немає');
    await err(save({ kind: 'thing', icon: 'bike', name: 'Велосипеди', price: 5 }), 'BAD_INPUT', 'річ без кількості');
    // Перенесення доби
    const mv = await rpc(null, 'reschedule_booking', { p_visit_id: r.visit_id, p_token: r.manage_token, p_new_start: await slot(add(D, 8), '16:00'), p_expected_version: r.version }); eq(mv.total, 3000, 'добу перенесли');
    const td = await rpc(U, 'things_today', { p_business_id: B }); eq(td.map(x => [x.total, x.online, x.held]), [[25, 15, 0], [3, 3, 0]], 'на сьогодні'); const h = await rpc(U, 'hold_things', { p_unit_id: L.id, p_n: 5 }); eq([h[0].held, h[0].left], [5, 10], 'зайняли ще пʼять');
    eq((await rpc(U, 'hold_things', { p_unit_id: L.id, p_n: 25 }))[0].left, 0, 'немає вільних'); eq((await rpc(U, 'hold_things', { p_unit_id: L.id, p_n: 0 }))[0].left, 15, 'звільнили'); await err(rpc(null, 'hold_things', { p_unit_id: L.id, p_n: 1 }), '42501', 'гостю не можна');
  });

  await section('2.9 речі під час проживання', async () => {
    const C = by('Човни'), L = by('Лежаки'), M = us.find(u => u.name === 'Місце 2' && u.by === 'night'), d = add(D, 12), Q = p => rpc(null, 'stay_quote', { p_business_id: B, p: { unit_id: M.id, from: d, to: add(d, 2), guests: 2, ...p } });
    const q1 = await Q({ hours: [{ unit_id: C.id, whole: true, people: 2 }] }); eq([q1.ok, q1.total], [true, 2000 + 2 * 2 * 1500], 'два човни на обидві доби'); const q4 = await Q({ hours: [{ unit_id: C.id, whole: true, people: 4 }] }); eq(q4.ok, false, 'чотирьох немає');
    const q2 = await Q({ hours: [{ unit_id: C.id, start: await slot(add(d, 1), '07:00'), duration_min: 720, people: 1 }] }); eq([q2.ok, q2.total, q2.lines.at(-1).note.full], [true, 2900, 900], 'день човна до проживання');
    const q3 = await Q({ hours: [{ unit_id: L.id, start: await slot(add(d, 1), '07:00'), duration_min: 720, people: 5 }] }); eq([q3.ok, q3.total], [true, 2500], 'пʼять лежаків, хоч гостей двоє');
  });

  await section('2.9 залишок додаткового', async () => {
    const A = (await rpc(U, 'save_addon', { p_business_id: B, p: { name: 'Підсак', price: 100, per: 'once', max_qty: 5, stock: 6 } })).id, M = n => us.find(u => u.name === 'Місце ' + n && u.by === 'night'), H = us.find(u => u.name === 'Місце 3' && u.by === 'hour'), d = add(D, 15);
    const stay = (n, qty, i) => rpc(null, 'create_stay', { p_business_id: B, p_client: who(n), p: { unit_id: M(i).id, from: d, to: add(d, 1), guests: 1, agree: true, addons: [{ id: A, qty }] }, p_idempotency_key: 'net-' + n + '-0123456789abc' });
    await stay('Перший', 4, 1); eq((await left(d, '14:00', '18:00')).addons[A], 2, 'лишилось два'); await err(stay('Другий', 3, 2), 'ADDON_MAX', 'третього немає'); ok((await stay('Третій', 2, 2)).visit_id, 'а два є');
    await err(book('Денний', d, '15:00', [{ service_id: H.service_id, duration_min: 120, extras: [{ id: A, qty: 1 }] }]), 'ADDON_MAX', 'і погодинний гість його не візьме'); ok((await book('Ранок', d, '08:00', [{ service_id: H.service_id, duration_min: 120, extras: [{ id: A, qty: 5 }] }])).visit_id, 'а зранку, до заїзду, можна');
    const s = await one(`select v.id from visits v join stays s on s.visit_id = v.id where v.business_id=$1 and v.client_name='Перший'`, [B]); await rpc(U, 'cancel_visit', { p_visit_id: s, p_reason: '' }).catch(() => q(`update visits set status='cancelled' where id=$1`, [s])); eq((await left(d, '14:00', '18:00')).addons[A], 4, 'скасували: повернулось');
  });

  await section('2.9 свої правила й риба', async () => {
    const m = await rpc(U, 'save_more', { p_business_id: B, p: { terms: ' Не більше 4 вудок.\nРибу відпускаємо. ', fish: { list: [{ n: 'Короп', p: 180 }, { n: 'Щука', p: 300 }], note: '3 кг входить' } } }); eq([m.terms.startsWith('Не більше'), m.fish.list.length], [true, 2], 'збережено');
    const p = await one(`select internal.pub_season($1)`, [B]); eq([p.more.terms, p.more.fish], [m.terms, m.fish], 'гість бачить'); await err(rpc(U, 'save_more', { p_business_id: B, p: { fish: { list: [{ n: '', p: 1 }] } } }), 'BAD_INPUT', 'риба без назви');
    const e = await rpc(U, 'save_more', { p_business_id: B, p: { terms: null, fish: null } }); ok(!('terms' in e) && !('fish' in e), 'прибрали');
    const T = { items: ['reeds', 'boat', 'fish', 'rods', 'scales', 'umbrella'].map((k, i) => ({ k, x: 10 * i, y: 50 })) }; eq((await one(`select internal.territory_items($1::jsonb)`, [JSON.stringify(T.items)])).length, 6, 'фігури карти');
  });
};
