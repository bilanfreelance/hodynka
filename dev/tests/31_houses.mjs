// 2.3 (028): будівлі з номерами, чан за добу й чан, що входить у ціну, місце на карті, контакти.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add, wd } = t;
  const M = add(today, 29 - wd(today)), D = n => add(M, n); let ph = 0; const guest = () => ({ name: 'Гість ' + ++ph, phone: '+38067' + String(5660000 + ph) });
  let U, B, us, hs; const save = p => rpc(U, 'save_unit', { p_business_id: B, p }), units = async () => { const b = (await rpc(U, 'app_config', { p_business_id: B })).business; hs = b.houses; return us = b.units; }, by = (n, m) => us.find(u => u.name === n && (!m || u.by === m));
  const house = p => rpc(U, 'save_house', { p_business_id: B, p }), quote = (u, a, b, hours = []) => rpc(null, 'stay_quote', { p_business_id: B, p: { unit_id: u.id, from: D(a), to: D(b), guests: 2, hours } });
  const stay = (u, a, b, hours = []) => rpc(null, 'create_stay', { p_business_id: B, p_client: guest(), p: { unit_id: u.id, from: D(a), to: D(b), guests: 2, hours, agree: true }, p_idempotency_key: uuid() }), slot = (u, d, h) => ({ unit_id: u.id, start: D(d) + 'T' + h, duration_min: 60 });
  const pub = () => rpc(null, 'get_public_business', { p_slug: 'hotel23' });

  await section('2.3 будівля з номерами', async () => {
    U = await newUser('hotel23@test.ua'); B = (await rpc(U, 'start_business', { p_name: 'Готель', p_slug: 'hotel23', p_sphere: 'rooms', p_units: [{ kind: 'bed', count: 3, price: 1000 }, { kind: 'cabin', count: 2, price: 2000 }, { kind: 'tub', name: 'Чан' }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', min_notice_min=0, max_advance_days=200 where id=$1`, [B]); await units();
    eq(hs, [], 'будівель ще немає'); eq([by('Чан').min_hours, by('Чан').max_hours], [1, 8], 'чан: від 1 до 8 годин');
    await save({ id: by('Номер 1').id, pair: { price: 200 } }); await units(); const rooms = us.filter(u => u.kind === 'bed' && u.by === 'night').map(u => u.id), id = uuid();
    eq((await house({ new_id: id, name: 'Готель «Липа»', map: { x: 30, y: 40 }, units: rooms })).id, id, 'три номери зібрали одним дотиком'); await units(); eq(us.filter(u => u.house_id === id).length, 4, 'номер, який здають і на ніч, і на години, переїхав весь');
    eq((await pub()).houses.map(h => [h.name, h.map.x]), [['Готель «Липа»', 30]], 'гість бачить будівлю'); await save({ id: by('Чан').id, access: 'stay', for_units: rooms }); await save({ kind: 'bed', name: 'Номер 4', house_id: id }); await units();
    ok(by('Чан').for_units.includes(by('Номер 4').id), 'новий номер теж користується чаном готелю'); await save({ id: by('Чан').id, for_units: rooms }); await save({ id: by('Номер 4').id, house_id: id, price: 900 }); await units(); ok(!by('Чан').for_units.includes(by('Номер 4').id), 'а якщо прибрали руками, самі не повертаємо');
    await house({ id, name: 'Корпус А', units: rooms.slice(0, 2) }); await units(); eq([hs[0].name, us.filter(u => u.house_id === id && u.by === 'night').length, hs[0].map.x], ['Корпус А', 2, 30], 'номер можна винести');
    await err(house({ name: 'Чужий', units: [uuid()] }), 'UNKNOWN_UNIT', 'невідомий номер'); await err(rpc(null, 'save_house', { p_business_id: B, p: { name: 'x' } }), ['42501', 'NOT_AUTHENTICATED', 'FORBIDDEN'], 'гостю зась'); await err(house({ name: '' }), 'BAD_INPUT', 'без назви');
    const V = await newUser('other23@test.ua'); await err(rpc(V, 'delete_house', { p_id: id }), 'FORBIDDEN', 'чужу будівлю не видалити'); await rpc(U, 'delete_house', { p_id: id }); await units(); eq([hs.length, us.filter(u => u.house_id).length, us.filter(u => u.kind === 'bed').length], [0, 0, 5], 'будівлі немає, номери цілі');
  });

  await section('2.3 чан за добу й чан, що входить у ціну', async () => {
    const A = by('Будиночок 1'), C = by('Будиночок 2'), T = by('Чан'), whole = { unit_id: T.id, whole: true };
    await save({ id: T.id, access: 'stay', for_units: [A.id, C.id], ticket: 'day', guest_free: false, price: 500, price_weekend: 800 }); await units(); eq([by('Чан').ticket, by('Чан').access], ['day', 'stay'], 'за добу й лише для гостей двох будиночків');
    const x = await quote(A, 3, 6, [whole]); eq([x.ok, x.total, x.lines.at(-1).kind, x.lines.at(-1).n], [true, 6000 + 500 + 800 + 800, 'whole', 3], 'четвер, пʼятниця, субота: дві ночі за вихідною ціною');
    await err(quote(A, 3, 6, [slot(T, 4, '12:00')]), 'BAD_INPUT', 'на години такий чан не беруть'); const v = await stay(A, 3, 6, [whole]); eq([v.total, v.stay.hours[0].whole, v.stay.hours[0].local_start.slice(0, 10), v.stay.hours[0].local_end.slice(0, 10)], [8100, true, D(3), D(6)], 'чан на все проживання');
    eq((await quote(C, 5, 7, [whole])).why, 'SLOT_TAKEN', 'сусідам він уже зайнятий'); eq((await quote(C, 6, 8, [whole])).ok, true, 'а після виселення вільний'); await err(stay(C, 4, 5, [whole]), 'SLOT_TAKEN', 'двічі не продати');
    const race = await Promise.allSettled([A, C, A, C].map(u => stay(u, 10, 12, [whole]))); eq(race.filter(r => r.status === 'fulfilled').length, 1, 'гонка: чан дістався одним');
    const m = await rpc(null, 'stay_change', { p_visit_id: v.visit_id, p_token: v.manage_token, p: { from: D(7), to: D(9) } }); eq([m.total, m.stay.hours[0].local_start.slice(0, 10)], [4000 + 1000, D(7)], 'дати змінили: чан переїхав разом');
    await save({ id: T.id, price: 900, price_weekend: null }); eq((await rpc(null, 'stay_change', { p_visit_id: v.visit_id, p_token: v.manage_token, p: { guests: 1 } })).total, 5000, 'обіцяна ціна чана не міняється'); await rpc(null, 'cancel_booking', { p_visit_id: v.visit_id, p_token: v.manage_token }); eq((await quote(C, 7, 9, [whole])).ok, true, 'скасували: чан вільний');
    await save({ id: T.id, for_units: [A.id], guest_free: true }); await units(); eq([by('Чан').ticket, by('Чан').guest_free], ['hour', true], 'входить у ціну'); eq(await one('select internal.sole(u) from units u where id=$1', [T.id]), true, 'біля одного: часу не просить');
    await save({ id: T.id, for_units: [A.id, C.id] }); const y = await quote(A, 20, 22, [slot(T, 21, '12:00')]); eq([y.total, y.lines.at(-1).kind], [4000, 'included'], 'один на двох: година за 0'); await stay(A, 20, 22, [slot(T, 21, '12:00')]); eq((await quote(C, 20, 22, [slot(T, 21, '12:00')])).why, 'SLOT_TAKEN', 'але не водночас');
  });

  // З кожного стану чана в кожен інший одним збереженням: саме так, як надсилає форма
  await section('2.3 чан: будь-яка зміна одним збереженням', async () => {
    const A = by('Будиночок 1'), C = by('Будиночок 2'), none = { shared: false, crowd: null, loungers: 0, lounger_price: 0 }, hr = { price: 300, min_hours: 1, max_hours: 8, gap_min: 30 }, nt = { price: 1500 };
    const S = { 'усім на години': { by: 'hour', ...hr, ...none, ticket: 'hour', access: 'all', for_units: [], guest_free: false }, 'усім за добу': { by: 'night', ...nt, night: true }, 'усім і так, і так': { by: 'night', ...nt, pair: hr, ...none, ticket: 'hour', access: 'all', for_units: [], guest_free: false },
      'своїм за добу': { by: 'hour', ...hr, ...none, ticket: 'day', access: 'stay', for_units: [A.id], guest_free: false }, 'своїм на години': { by: 'hour', ...hr, ...none, ticket: 'hour', access: 'stay', for_units: [], guest_free: false }, 'входить у ціну': { by: 'hour', ...hr, ...none, price: 0, ticket: 'hour', access: 'stay', for_units: [A.id, C.id], guest_free: true },
      'спільний без запису': { by: 'hour', ...hr, ...none, price: 0, shared: true, ticket: 'hour', access: 'free', for_units: [], guest_free: false } };
    const look = l => l.map(u => [u.by, u.access, u.ticket, u.guest_free, u.for_units.length, u.shared, u.price]).sort(), want = s => (s.pair ? [['hour', 'all', 'hour', false, 0, false, 300], ['night', 'all', 'hour', false, 0, false, 1500]] : [[s.by, s.access || 'all', s.ticket || 'hour', !!s.guest_free, (s.for_units || []).length, !!s.shared, s.price]]);
    let n = 0; for (const [a, x] of Object.entries(S)) for (const [b, y] of Object.entries(S)) {
      if (a === b) continue; const name = 'Чан ' + ++n, { night: _, ...x1 } = x; await save({ kind: 'tub', name, ...x1 }); await units(); let l = us.filter(u => u.name === name); if (JSON.stringify(look(l)) !== JSON.stringify(want(x))) { eq(look(l), want(x), 'створено: ' + a); continue; }
      const cur = l.find(u => u.by === y.by) || l[0], { by: m, night: __, pair, ...rest } = y; let p;
      if (cur.by === m) p = { id: cur.id, ...rest, pair: pair || null }; else { const { price, min_hours, max_hours, gap_min, ...opts } = rest; p = { id: cur.id, ...opts, pair: m === 'hour' ? { price, min_hours, max_hours, gap_min } : { price }, drop: !pair }; if (pair) Object.assign(p, pair); }
      await save(p).catch(e => ok(false, a + ' → ' + b, e.message)); await units(); l = us.filter(u => u.name === name); eq(look(l), want(y), a + ' → ' + b); await rpc(U, 'delete_unit', { p_id: l[0].id });
    }
  });

  await section('2.3 місце на карті й контакти', async () => {
    await units(); const T = by('Чан'); await save({ id: T.id, map: { x: 10, y: 20, own: true } }); await units(); eq(by('Чан').map, { x: 10, y: 20, own: true }, 'чан відʼєднали на карті'); await save({ id: T.id, map: { x: 10, y: 20, own: false } }); await units(); eq(by('Чан').map, { x: 10, y: 20 }, 'і повернули');
    const put = extra => rpc(U, 'save_business', { p_business_id: B, p: { extra } }); await put({ tg: 'hotel_lypa', viber: '+380671234567', mail: 'lypa@test.ua', insta: 'https://www.instagram.com/lypa' }); const e = (await pub()).extra; eq([e.tg, e.viber, e.mail, e.insta], ['hotel_lypa', '+380671234567', 'lypa@test.ua', 'https://www.instagram.com/lypa'], 'контакти на сторінці');
    await put({ viber: null }); eq([(await pub()).extra.viber, (await pub()).extra.tg], [undefined, 'hotel_lypa'], 'порожнього немає'); await err(put({ tg: 'https://evil.ua' }), 'BAD_LINK', 'лише назва'); await err(put({ mail: 'не пошта' }), 'BAD_LINK', 'і справжня пошта');
  });

  await section('2.3 видалити бізнес чи акаунт і повернути', async () => {
    await units(); const A = by('Будиночок 1'), v = await stay(A, 50, 52), W = await newUser('trash23@test.ua'); await rpc(W, 'accept_invite', { p_token: (await rpc(U, 'invite_staff', { p_business_id: B, p_name: 'Керівник', p_role: 'admin' })).token });
    const me = async u => { const m = await rpc(u, 'app_me'); return [m.businesses.map(b => b.name), m.deleted.map(b => [b.name, b.ahead])]; }, two = (await rpc(U, 'start_business', { p_name: 'Чани', p_slug: 'chany23', p_sphere: 'rooms', p_units: [{ kind: 'tub' }] })).business_id;
    await err(rpc(W, 'delete_business', { p_business_id: B }), 'FORBIDDEN', 'керівник не видалить'); await rpc(U, 'delete_business', { p_business_id: two }); eq(await me(U), [['Готель'], [['Чани', 0]]], 'видалили лише «Чани»');
    eq(await rpc(null, 'get_public_business', { p_slug: 'chany23' }), null, 'його сторінки немає'); await err(rpc(U, 'app_config', { p_business_id: two }), 'FORBIDDEN', 'і в застосунку'); await rpc(U, 'restore_business', { p_business_id: two }); eq(await me(U), [['Готель', 'Чани'], []], 'повернули');
    const r = await rpc(U, 'delete_my_account'); eq([r.closed_businesses, r.until], [2, add(today, 30)], 'акаунт видалено, є 30 днів'); const [a, b] = await me(U); eq([a, b.sort()], [[], [['Готель', b.find(x => x[0] === 'Готель')[1]], ['Чани', 0]]], 'обидва в кошику'); ok(b[0][1] > 0, 'видно, що попереду є бронювання');
    eq((await me(W))[1], [], 'керівникові їх не показуємо'); await err(rpc(W, 'restore_business', { p_business_id: B }), 'NOT_FOUND', 'і він не поверне'); eq((await rpc(null, 'get_booking', { p_visit_id: v.visit_id, p_token: v.manage_token })).status, 'confirmed', 'бронювання гостя ціле');
    const X = await newUser('zaimav@test.ua'); await rpc(X, 'start_business', { p_name: 'Інший', p_slug: 'chany23', p_sphere: 'beauty' }); eq((await rpc(U, 'restore_business', { p_business_id: two })).slug, 'chany23-2', 'посилання вже зайняли: даємо схоже');
    await q('select internal.empty_trash()'); await rpc(U, 'restore_business', { p_business_id: B }); await units(); eq([(await rpc(W, 'app_me')).businesses.map(x => [x.name, x.role]), by('Будиночок 1').name, (await rpc(null, 'get_booking', { p_visit_id: v.visit_id, p_token: v.manage_token })).client_name === v.client_name], [[['Готель', 'admin']], 'Будиночок 1', true], 'повернулося все: команда, обʼєкти, гості'); eq((await pub()).name, 'Готель', 'сторінка знову працює');
    await rpc(U, 'delete_my_account'); await q(`update internal.trash set at = at - interval '31 days'`); await q(`update internal.trash_users set at = at - interval '31 days'`); await q('select internal.clean()'); eq([await one('select name from businesses where id=$1', [B]), await one('select count(*)::int from auth.users where id=$1', [U]), await one('select status::text from visits where id=$1', [v.visit_id])], ['Видалений бізнес', 0, 'cancelled'], 'через 30 днів стерто назавжди');
  });
};
