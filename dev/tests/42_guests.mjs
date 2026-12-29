// 2.9 (038): кілька людей, у кожного кілька послуг
export default async t => {
  const { section, ok, eq, rpc, q, one, newUser, uuid, today, add } = t; let ph = 0;
  await section('2.9 кілька людей: по кілька послуг кожному', async () => {
    const U = await newUser('guests@test.ua'), B = (await rpc(U, 'start_business', { p_name: 'Салон', p_slug: 'guests', p_sphere: 'beauty', p_owner_name: 'Коля', p_owner_works: true })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', max_advance_days=300 where id=$1`, [B]);
    const k = (await rpc(U, 'app_config', { p_business_id: B })).staff[0].id, all7 = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, [['09:00', '19:00']]]));
    const o = (await rpc(U, 'save_staff', { p_business_id: B, p: { name: 'Олена', active: true, online: true } })).id;
    const sv = async (name, duration_min, price, staff, x = {}) => (await rpc(U, 'save_service', { p_business_id: B, p: { name, active: true, online: true, duration_min, price, staff: Object.fromEntries(staff.map(s => [s, {}])), ...x } })).id;
    const man = await sv('Манікюр', 60, 600, [k, o]), bro = await sv('Брови', 30, 300, [k, o]), ped = await sv('Педикюр', 90, 700, [k]); await rpc(U, 'save_hours', { p_business_id: B, p_resource_id: null, p_week: all7 });
    for (const r of [k, o]) await rpc(U, 'save_hours', { p_business_id: B, p_resource_id: r, p_week: all7 });
    const it = (g, s, x = {}) => ({ service_id: s, guest: g, ...x }), P = { parallel: true }, day = add(today, 9), slots = (items, x = {}) => rpc(null, 'get_free_slots', { p_business_id: B, p_items: items, p_from: day, p_to: day, ...x });
    const book = (items, s) => rpc(null, 'create_booking', { p_business_id: B, p_start: s.starts_at, p_items: items, p_client: { name: 'Гості', phone: '+38067' + (7970000 + ++ph) }, p_expected_total: s.total, p_idempotency_key: uuid() });
    const two = [it(1, man), it(1, bro, P), it(2, man, P), it(2, bro, P)], L = await slots(two), s = L[0], mins = x => (Date.parse(x.ends_at) - Date.parse(x.starts_at)) / 6e4;
    eq([mins(s), Number(s.total), s.staff_ids.length], [90, 1800, 2], 'двоє разом: довжина як у найдовшого, ціна за все, два майстри');
    const b = await book(two, s), g = await rpc(null, 'get_booking', { p_visit_id: b.visit_id, p_token: b.manage_token }), off = i => (Date.parse(i.starts_at) - Date.parse(g.starts_at)) / 6e4;
    eq(g.items.map(i => [i.guest, i.service, off(i)]), [[1, 'Манікюр', 0], [1, 'Брови', 60], [2, 'Манікюр', 0], [2, 'Брови', 60]], 'хто що й коли');
    ok(g.items[0].resources[0].id !== g.items[2].resources[0].id && g.items[1].resources[0].id !== g.items[3].resources[0].id, 'одночасно різні майстри');
    eq((await rpc(U, 'app_visit', { p_visit_id: b.visit_id })).items.map(i => i.guest), [1, 1, 2, 2], 'власник теж бачить');
    ok(!(await slots([it(1, man)])).some(x => x.local_start === s.local_start), 'обоє майстрів зайняті');
    // різні ланцюжки; педикюр робить лише Коля
    const mix = [it(1, ped), it(2, man, P), it(2, bro, P)], m = (await slots(mix))[0], bm = await book(mix, m), gm = await rpc(null, 'get_booking', { p_visit_id: bm.visit_id, p_token: bm.manage_token }); eq([mins(m), gm.items[0].resources[0].name, gm.items[1].resources[0].name, gm.items[2].resources[0].name], [90, 'Коля', 'Олена', 'Олена'], 'хто не робить послугу, того не беруть');
    eq((await slots([it(1, ped), it(2, ped, P)])).length, 0, 'одну послугу в одного майстра двоє разом не можуть'); const rw = (await slots([it(1, ped), it(2, ped)]))[0]; eq(mins(rw), 180, 'а по черзі можуть');
    eq((await slots([it(1, man), it(2, man, P), it(3, man, P)])).length, 0, 'трьох одночасно двоє майстрів не візьмуть');
    // перенесення тримає ланцюжки
    const mv = (await rpc(null, 'get_free_slots', { p_business_id: B, p_items: [], p_from: add(day, 1), p_to: add(day, 1), p_visit_id: b.visit_id, p_token: b.manage_token })).at(-1); eq(mins(mv), 90, 'переносимо так само разом');
    await rpc(null, 'reschedule_booking', { p_visit_id: b.visit_id, p_token: b.manage_token, p_new_start: mv.starts_at }); const g2 = await rpc(null, 'get_booking', { p_visit_id: b.visit_id, p_token: b.manage_token }); eq([g2.items.map(i => i.guest), g2.items.map(i => (Date.parse(i.starts_at) - Date.parse(mv.starts_at)) / 6e4)], [[1, 1, 2, 2], [0, 60, 0, 60]], 'після перенесення те саме');
    await rpc(null, 'visit_drop_item', { p_visit_id: b.visit_id, p_item_id: g2.items[0].item_id, p_token: b.manage_token }); eq((await rpc(null, 'get_booking', { p_visit_id: b.visit_id, p_token: b.manage_token })).items.map(i => i.guest), [1, 2, 2], 'послугу першої людини прибрали, решта лишилась');
    await rpc(null, 'cancel_booking', { p_visit_id: b.visit_id, p_token: b.manage_token }); eq(await one(`select count(*)::int from allocations a join visit_items i on i.id=a.visit_item_id where i.visit_id=$1 and a.active`, [b.visit_id]), 0, 'скасували: усе вільне');
    let e; await slots([it(0, man)]).catch(x => { e = x; }); ok(e, 'номер людини лише від 1');
    const big = [1, 2, 3].flatMap(g => [man, bro, bro].map((x, i) => it(g, x, g + i > 1 ? P : {}))), t0 = Date.now(); await rpc(null, 'get_free_slots', { p_business_id: B, p_items: big, p_from: today, p_to: add(today, 40) }); const ms = Date.now() - t0; console.log('  троє по три послуги, 40 днів, марно:', ms, 'мс'); 
    const big2 = [1, 2].flatMap(g => [man, bro, bro, man, bro].map((x, i) => it(g, x, g + i > 1 ? P : {}))), t1 = Date.now(); await rpc(null, 'get_free_slots', { p_business_id: B, p_items: big2, p_from: today, p_to: add(today, 40) }); console.log('  двоє по пʼять:', Date.now() - t1, 'мс');
    // троє людей, двоє майстрів: третю беруть, щойно хтось звільниться
    const W = { parallel: true, wait: true }, off = x => x.map(i => [i.from, i.to]), plan = (items, s) => rpc(null, 'crew_plan', { p_business_id: B, p_items: items, p_start: s.starts_at }), fixed = (items, p) => items.map(({ wait, ...i }, n) => ({ ...i, ...(wait && p[n].from ? { shift: p[n].from } : {}) }));
    const d3 = add(today, 12), tri = [it(1, man), it(2, man, W), it(3, man, W)], ws = await slots(tri, { p_from: d3, p_to: d3 }), w = ws[0], wp = await plan(tri, w);
    eq([mins(w), off(wp)], [120, [[0, 60], [0, 60], [60, 120]]], 'двоє одразу, третя після них');
    const wb = await book(fixed(tri, wp), w), look = async v => (await rpc(null, 'get_booking', { p_visit_id: v.visit_id, p_token: v.manage_token })), rel = v => v.items.map(i => (Date.parse(i.starts_at) - Math.min(...v.items.map(x => Date.parse(x.starts_at)))) / 6e4); eq(rel(await look(wb)), [0, 0, 60], 'записано рівно так, як показали');
    const mix3 = [it(1, man), it(1, bro, P), it(2, bro, W), it(3, bro, W), it(3, man, P)], x3 = (await slots(mix3, { p_from: d3, p_to: d3 })).at(-1); eq([mins(x3), off(await plan(mix3, x3))], [120, [[0, 60], [60, 90], [0, 30], [30, 60], [60, 120]]], 'різні послуги: третя йде до того, хто звільнився раніше');
    const p3 = [it(1, ped), it(2, ped, W), it(3, man, W)], y3 = (await slots(p3, { p_from: add(d3, 1), p_to: add(d3, 1) }))[0]; eq(off(await plan(p3, y3)), [[0, 90], [90, 180], [0, 60]], 'чекає той, чий майстер зайнятий, а не обовʼязково третій');
    e = null; await plan(tri, { starts_at: new Date(Date.parse(w.starts_at)).toISOString() }).catch(x => { e = x; }); ok(e, 'зайнятий час плану не дає');
    const mvw = async (v, d) => { const l = await rpc(null, 'get_free_slots', { p_business_id: B, p_items: [], p_from: d, p_to: d, p_visit_id: v.visit_id, p_token: v.manage_token }); await rpc(null, 'reschedule_booking', { p_visit_id: v.visit_id, p_token: v.manage_token, p_new_start: l[0].starts_at }); return rel(await look(v)); };
    eq(await mvw(wb, add(d3, 2)), [0, 0, 60], 'після перенесення третя так само пізніше');
    const drop = async (v, n) => rpc(null, 'visit_drop_item', { p_visit_id: v.visit_id, p_item_id: (await look(v)).items[n].item_id, p_token: v.manage_token });
    const pb = await book(fixed(p3, await plan(p3, y3)), y3); await drop(pb, 0); eq(rel(await look(pb)), [90, 0], 'першу прибрали: решта на своєму часі'); eq((await mvw(pb, add(d3, 3))).length, 2, 'і запис можна перенести');
    await drop(wb, 0); eq(await mvw(wb, add(d3, 4)), [0, 60], 'першу прибрали: третя лишається після другої');
    const big3 = [1, 2, 3].flatMap(g => [man, bro, bro].map((x, i) => it(g, x, i ? P : g > 1 ? W : {}))), t2 = Date.now(), b3 = await rpc(null, 'get_free_slots', { p_business_id: B, p_items: big3, p_from: today, p_to: add(today, 30) }); console.log('  троє по три послуги, третя після:', Date.now() - t2, 'мс,', b3.length, 'годин');
    const big4 = [1, 2, 3].flatMap(g => [man, ped, bro].map((x, i) => it(g, x, i ? P : g > 1 ? W : {}))), t3 = Date.now(), b4 = await rpc(null, 'get_free_slots', { p_business_id: B, p_items: big4, p_from: today, p_to: add(today, 30) }); console.log('  те саме, з послугою лише в одного майстра:', Date.now() - t3, 'мс,', b4.length, 'годин');
  });
};
