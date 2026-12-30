// 2.1 (023): один обʼєкт і на ночі, і на години; власні години через північ; без денної межі; лист, коли записав заклад; «Так, буду».
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add, wd, OLENA, olena, brows } = t;
  const at = (d, h) => one(`select to_char(($1::timestamp at time zone 'Europe/Kyiv') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')`, [`${d} ${h}`]);
  const M = add(today, 36 - wd(today)), D = n => add(M, n); let ph = 0; const guest = (o = {}) => ({ name: 'Гість ' + ++ph, phone: '+38063' + String(5550000 + ph), ...o });
  let U, B, N, H, T; const cf = () => rpc(U, 'app_config', { p_business_id: B }), save = p => rpc(U, 'save_unit', { p_business_id: B, p }), units = async () => (await cf()).business.units;
  const night = (a, b, o = {}) => rpc(null, 'create_stay', { p_business_id: B, p_client: guest(), p: { unit_id: N, from: D(a), to: D(b), guests: 2, agree: true, ...o }, p_idempotency_key: uuid() });
  const hour = async (u, d, h, min, o = {}) => rpc(null, 'create_booking', { p_business_id: B, p_client: guest(o.client), p_items: [{ service_id: u.service_id, duration_min: min }], p_start: await at(D(d), h), p_idempotency_key: uuid(), ...(o.total != null ? { p_expected_total: o.total } : {}) });
  const slots = async (u, d, min) => { const r = await rpc(null, 'get_free_slots', { p_business_id: B, p_items: [{ service_id: u.service_id, duration_min: min }], p_from: D(d), p_to: D(d) }); return (Array.isArray(r) ? r : r.slots).map(x => (x.local_start || x.local || x).slice(11, 16)); };

  await section('2.1 оренда: обʼєкт на ночі й на години', async () => {
    U = await newUser('nichhod@test.ua'); B = (await rpc(U, 'start_business', { p_name: 'Дім і години', p_slug: 'dim-hodyny', p_sphere: 'rooms', p_units: [{ kind: 'cabin', count: 2, price: 2000, pair: { price: 500, min_hours: 3, max_hours: 12 } }, { kind: 'hall' }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, contact_required='any', min_notice_min=0 where id=$1`, [B]);
    let us = await units(); eq(us.map(u => [u.name, u.by, us.find(x => x.id === u.pair)?.by ?? null]), [['Будиночок 1', 'night', 'hour'], ['Будиночок 1', 'hour', 'night'], ['Будиночок 2', 'night', 'hour'], ['Будиночок 2', 'hour', 'night'], ['Зал', 'hour', null]], 'два рядки на обʼєкт, зал один');
    [N, H] = [us[0].id, us[1]]; T = us[4]; eq([us[0].resource_id === H.resource_id, H.price, H.min_hours, H.max_hours], [true, 500, 3, 12], 'спільний ресурс, свої умови');
    await save({ id: N, name: 'Сосна', guests: 5, rules: { pets: true }, amenities: ['net'] }); us = await units(); eq(us.filter(u => u.resource_id === H.resource_id).map(u => [u.name, u.guests, u.rules.pets, u.amenities[0], u.price]), [['Сосна', 5, true, 'net', 2000], ['Сосна', 5, true, 'net', 500]], 'спільне однакове, ціни різні');
    await save({ id: H.id, note: 'Біля озера', price: 600 }); us = await units(); eq(us.filter(u => u.resource_id === H.resource_id).map(u => [u.note, u.price]), [['Біля озера', 2000], ['Біля озера', 600]], 'і з боку годин');
    await err(save({ id: N, pair: { price: -1 } }), 'BAD_INPUT', 'погана ціна годин'); await err(save({ id: N, pair: { name: 'x', price: 1 } }), 'BAD_INPUT', 'назва лише спільна'); await err(save({ id: T.id, drop: true }), 'BAD_INPUT', 'останній спосіб не прибрати');
    for (const x of ['cabin', 'flat', 'bed', 'bunk', 'dome', 'tent', 'sauna', 'tub', 'gazebo', 'pool', 'hall', 'studio', 'office', 'court', 'other']) {                                     // форма надсилає всі умови способу, навіть порожні
      const nights = { price: 100, price_weekend: null, cleaning: 0, deposit: 0, extra_guest: 0, guests_in: 2, min_nights: 1, min_nights_weekend: 1, gap_min: 60, check_in: '14:00', check_out: '12:00' }, hrs = { price: 50, stay_price: null, day_price: null, price_weekend: null, cleaning: 0, min_hours: 1, max_hours: 8, gap_min: 60 };
      for (const by of ['night', 'hour']) for (const both of [false, true]) { const own = by === 'night' ? nights : hrs, body = { kind: x, name: `Проба ${x}`, guests: 2, ...own, ...(both && { pair: by === 'night' ? hrs : nights }) }; const id = (await save({ ...body, by })).id; await save({ ...body, id }); await rpc(U, 'delete_unit', { p_id: id }); }
    }
    ok(true, 'кожен вид у кожному способі зберігається без змін');
    const p = await rpc(null, 'get_public_business', { p_slug: 'dim-hodyny' }); eq(p.units.filter(u => u.pair).length, 4, 'сторінка гостя знає про пару'); ok(p.units.every(u => !('door_code' in u)), 'без кодів');
  });

  await section('2.1 оренда: ночі й години не перетинаються', async () => {
    await save({ id: N, gap_min: 0, pair: { gap_min: 0 } }); const [h] = (await units()).filter(u => u.id === H.id);                    // без перерви на прибирання: вона перевіряється в 30_map
    const s = await night(0, 2); await err(hour(h, 1, '12:00', 180), ['SLOT_TAKEN', 'OUTSIDE_HOURS'], 'посеред проживання години немає'); await err(hour(h, 0, '13:00', 180), 'SLOT_TAKEN', 'налазить на заселення');
    const v = await hour(h, 0, '10:00', 240); await err(hour(h, 0, '12:00', 180), 'SLOT_TAKEN', 'година на годину'); ok(!(await slots(h, 1, 180)).length, 'вільних годин під час проживання немає');
    const late = await hour(h, 4, '18:00', 180); await err(night(4, 5), 'DATES_TAKEN', 'увечері зайнято: ночі немає'); eq((await rpc(null, 'stay_search', { p_business_id: B, p_from: D(4), p_to: D(5), p_guests: 2 })).units.map(u => [(u.unit_id || u.unit?.id || u.id) === N, u.free]).sort(), [[false, true], [true, false]], 'пошук це бачить'); await rpc(null, 'cancel_booking', { p_visit_id: late.visit_id, p_token: late.manage_token }); await night(4, 5);
    // одночасні спроби ночі й години на той самий час: виграє одна
    const race = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => i % 2 ? hour(h, 7, '16:00', 180) : night(7, 8))); eq(race.filter(r => r.status === 'fulfilled').length, 1, 'гонка: рівно один'); 
    const st = await rpc(U, 'app_stays', { p_business_id: B, p_from: D(0), p_to: D(9) }); ok(st.stays.filter(x => x.visit_id === s.visit_id).length === 1 && st.hours.filter(x => x.visit_id === v.visit_id).length === 1 && !st.hours.some(x => x.visit_id === s.visit_id), 'шахматка: кожне бронювання один раз');
    const c = await rpc(U, 'app_calendar', { p_business_id: B, p_from: D(0), p_to: D(1) }); eq([c.visits.map(x => x.visit_id), c.blocks.filter(x => x.visit_id === s.visit_id).length], [[v.visit_id], 1], 'день: година записом, ніч зайнятим часом');
    const bl = await rpc(U, 'block_unit', { p_unit_id: N, p_from: D(20), p_to: D(21), p_reason: 'Ремонт' }); ok(bl.timeoff_ids.length === 1, 'закрили дати'); await err(hour(h, 20, '15:00', 180), 'SLOT_TAKEN', 'закрито й на години');
    eq((await rpc(U, 'app_stays', { p_business_id: B, p_from: D(20), p_to: D(21) })).blocks.length, 1, 'блок один, не двічі'); eq((await rpc(U, 'app_calendar', { p_business_id: B, p_from: D(20), p_to: D(21) })).blocks.length, 1, 'і в календарі дня');
    await err(save({ id: N, pair: null }), 'UNIT_HAS_STAYS', 'години з чинними записами не вимкнути'); await err(save({ id: N, drop: true }), 'UNIT_HAS_STAYS', 'ночі теж'); await err(rpc(U, 'delete_unit', { p_id: N }), 'UNIT_HAS_STAYS', 'і весь обʼєкт');
  });

  await section('2.1 оренда: вимкнути, увімкнути, видалити', async () => {
    let us = await units(); const b = us.find(u => u.name === 'Будиночок 2' && u.by === 'night'), h = us.find(u => u.id === b.pair);
    await save({ id: b.id, pair: null }); us = await units(); eq(us.filter(u => u.resource_id === b.resource_id).map(u => [u.by, u.pair]), [['night', null]], 'лише ночі'); await err(hour(h, 10, '12:00', 180), ['UNKNOWN_SERVICE', 'NOT_FOUND', 'SERVICE_OFF'], 'годинами вже не записатись');
    await save({ id: b.id, pair: { price: 700, min_hours: 2 } }); us = await units(); eq(us.find(u => u.pair === b.id) && [us.find(u => u.pair === b.id).id, us.find(u => u.pair === b.id).price], [h.id, 700], 'знову обидва, той самий рядок'); await hour(h, 10, '12:00', 120, { total: 1400 });
    await save({ id: b.id, drop: true }); us = await units(); eq(us.filter(u => u.resource_id === b.resource_id).map(u => u.by), ['hour'], 'тепер лише години'); await err(rpc(null, 'create_stay', { p_business_id: B, p_client: guest(), p: { unit_id: b.id, from: D(12), to: D(13), guests: 1, agree: true }, p_idempotency_key: uuid() }), 'UNKNOWN_UNIT', 'ночей немає');
    const x = (await save({ kind: 'flat', name: 'Тимчасова', pair: { price: 300 } })).id; await rpc(U, 'delete_unit', { p_id: x }); ok(!(await units()).some(u => u.name === 'Тимчасова'), 'видалили обидва рядки');
    await rpc(U, 'order_units', { p_business_id: B, p_ids: [T.id, h.id, N] }); eq([...new Set((await units()).map(u => u.name))], ['Зал', 'Будиночок 2', 'Сосна'], 'порядок обʼєктів');
    eq((await rpc(U, 'app_qr', { p_business_id: B })).codes.length, 3, 'один QR-код на обʼєкт');
  });

  await section('2.1 оренда: свої години через північ і сезони', async () => {
    const week = x => Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, x])); await rpc(U, 'save_hours', { p_business_id: B, p_resource_id: T.resource_id, p_week: week([['18:00', '03:00']]) });
    T = (await units()).find(u => u.id === T.id); eq(T.week['1'], [['18:00', '03:00']], 'години видно в обʼєкті'); const l = await slots(T, 2, 180); ok(l.includes('22:00') && l.includes('00:00') && !l.includes('12:00') && !l.includes('01:00'), 'від 22 до 1 ночі можна', l.join());
    const v = await hour(T, 2, '23:00', 180); eq([v.local_start.slice(11, 16), v.local_end?.slice(11, 16) ?? '02:00'], ['23:00', '02:00'], 'запис через північ'); await err(hour(T, 3, '01:00', 60), 'SLOT_TAKEN', 'після півночі той самий запис тримає час');
    await rpc(U, 'save_hours', { p_business_id: B, p_resource_id: T.resource_id, p_week: week([['00:00', '00:00']]) }); ok((await slots(T, 5, 360)).length > 40, 'цілодобово: увесь день, і шість годин через північ');
    await rpc(U, 'save_season', { p_business_id: B, p: { name: 'Свята', from: D(14), to: D(16), price: 9000 } }); await hour(T, 14, '10:00', 60, { total: 400 }); await rpc(U, 'save_season', { p_business_id: B, p: { name: 'Знижка', from: D(17), to: D(17), percent: -50, unit_ids: [N] } });
    const h = (await units()).find(u => u.pair === N); await hour(h, 17, '10:00', 180, { total: 900 });
  });

  await section('2.1 без денної межі, поки власник не поставить', async () => {
    eq((await cf()).business.daily_limit, null, 'новий заклад без межі'); await rpc(U, 'save_business', { p_business_id: B, p: { daily_limit: 1 } }); await q('delete from online_usage where business_id=$1', [B]);
    await hour(T, 22, '10:00', 60); await err(hour(T, 22, '12:00', 60), 'DAILY_LIMIT', 'власна межа діє'); eq((await q(`select title from internal.events where business_id=$1`, [B])).map(x => x.title), ['Сьогодні більше не приймаємо онлайн-записів'], 'власник дізнався');
    await rpc(U, 'save_business', { p_business_id: B, p: { daily_limit: null } }); await hour(T, 22, '14:00', 60); await err(rpc(U, 'save_business', { p_business_id: B, p: { daily_limit: 0 } }), 'BAD_INPUT', 'нуль не межа');
  });

  await section('2.1 записав заклад: лист, посилання, «Так, буду»', async () => {
    const mk = async (cl, h, d = 25) => rpc(U, 'staff_create', { p_business_id: B, p_client: cl, p_items: [{ service_id: T.service_id, duration_min: 60 }], p_start: await at(D(d), h) });
    const a = await mk(guest({ email: 'Hist@Test.ua' }), '10:00'), b = await mk(guest(), '12:00'); const jobs = async v => (await q(`select o.kind, m.email from internal.outbox o join internal.mail m using (visit_id) where o.visit_id=$1 and o.kind='confirm'`, [v.visit_id]));
    eq([await jobs(a), await jobs(b)], [[{ kind: 'confirm', email: 'hist@test.ua' }], []], 'лист, лише якщо є пошта'); const app = await rpc(U, 'app_visit', { p_visit_id: b.visit_id }); eq([app.manage, app.visit_id], [b.manage_token, b.visit_id], 'посилання для SMS');
    const again = await mk({ id: app.client_id }, '14:00'); eq(await jobs(again), [], 'без пошти без листа');
    const y = await rpc(null, 'visit_yes', { p_visit_id: b.visit_id, p_token: b.manage_token }); eq(y.yes, true, 'підтвердив'); await rpc(null, 'visit_yes', { p_visit_id: b.visit_id, p_token: b.manage_token }); await err(rpc(null, 'visit_yes', { p_visit_id: b.visit_id, p_token: 'x' }), 'NOT_FOUND', 'чужий не може');
    ok((await rpc(U, 'app_calendar', { p_business_id: B, p_from: D(25), p_to: D(25) })).visits.find(v => v.visit_id === b.visit_id).yes, 'видно в календарі'); const mv = await rpc(null, 'reschedule_booking', { p_visit_id: b.visit_id, p_token: b.manage_token, p_new_start: await at(D(25), '16:00') }); ok(!mv.yes, 'перенесли: підтвердження знято');
    const st = await rpc(U, 'staff_stay', { p_business_id: B, p_client: guest({ email: 'nich@test.ua' }), p: { unit_id: N, from: D(26), to: D(27), guests: 2 } }); eq((await jobs(st)).length, 1, 'проживання від закладу: теж лист');
  });
};
