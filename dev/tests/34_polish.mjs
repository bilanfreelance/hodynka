// 2.6 (031): платежі списком, повернення й доплата, ранній виїзд, поломки, догляд, копії, стилі карти, відкриті сезони.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add } = t;
  const D = n => add(today, n); let ph = 0; const who = n => ({ name: n, phone: '+38067' + String(5880000 + ++ph) });
  let U, G, B, us, C1, C2, S; const load = async () => us = (await rpc(U, 'app_config', { p_business_id: B })).business.units, save = p => rpc(U, 'save_unit', { p_business_id: B, p }), by = n => us.find(u => u.name === n);
  const stay = (n, u, a, b, x = {}) => rpc(U, 'staff_stay', { p_business_id: B, p_client: who(n), p: { unit_id: u.id, from: D(a), to: D(b), guests: 2, ...x } }), change = (v, p) => rpc(U, 'stay_change', { p_visit_id: v.visit_id, p });
  const pay = (v, sum, till = 'cash', due) => rpc(U, 'add_payment', { p_visit_id: v.visit_id, p_amount: sum, p_till: till, ...(due != null && { p_due: due }) }), sums = v => v.pays.map(x => x.sum);

  await section('2.6 платежі списком', async () => {
    U = await newUser('polish@test.ua'); G = await newUser('polish-guest@test.ua'); B = (await rpc(U, 'start_business', { p_name: 'Поле', p_slug: 'pole26', p_sphere: 'rooms', p_units: [{ kind: 'cabin', count: 2, price: 1000 }, { kind: 'sauna', name: 'Сауна', price: 500 }] })).business_id;
    await q(`update businesses set status='active', max_open_per_client=null, trial_daily_limit=1000, contact_required='any', min_notice_min=0, max_advance_days=300 where id=$1`, [B]); await load(); [C1, C2, S] = [by('Будиночок 1'), by('Будиночок 2'), by('Сауна')];
    let v = await stay('Ніна', C1, 10, 13); eq([v.total, (await rpc(U, 'app_visit', { p_visit_id: v.visit_id })).pays], [3000, []], 'спершу платежів немає');
    v = await pay(v, 1000, 'cash', 3000); eq([v.paid, v.taken, sums(v)], [false, 1000, [1000]], 'частина готівкою');
    await err(pay(v, 500, 'cash', 3000), 'VERSION_CONFLICT', 'друге натискання зі старою сумою'); await err(pay(v, 2500), 'BAD_INPUT', 'більше, ніж лишилося'); await err(pay(v, -1500), 'BAD_INPUT', 'повернути більше, ніж узяли'); await err(pay(v, 5, 'x'), 'BAD_INPUT', 'каса');
    v = await pay(v, 2000, 'card', 2000); eq([v.paid, sums(v), v.pays.map(x => x.till)], [true, [1000, 2000], ['cash', 'card']], 'решта карткою: оплачено двома способами');
    v = await change(v, { to: D(14) }); eq([v.total, v.paid, v.taken, sums(v)], [4000, false, 3000, [1000, 2000]], 'довше на ніч: лишилася доплата, платежі на місці');
    v = await pay(v, 1000, 'cash'); eq([v.paid, sums(v)], [true, [1000, 2000, 1000]], 'доплату взяли');
    v = await change(v, { to: D(12) }); eq([v.total, v.paid, sums(v)], [2000, true, [1000, 2000, 1000, -2000]], 'коротше: різницю записано як повернення');
    const c = await rpc(U, 'app_cash', { p_business_id: B }); eq(c.tills.cash.now + c.tills.card.now, 2000, 'у касі рівно стільки, скільки лишилося'); eq(c.list.filter(x => x.sum < 0).length, 1, 'повернення видно в касі');
    v = await pay(v, -500, 'card'); eq([v.paid, v.taken, sums(v).reduce((a, b) => a + b, 0)], [false, 1500, 1500], 'повернули частину грошей'); await err(rpc(G, 'add_payment', { p_visit_id: v.visit_id, p_amount: 1, p_till: 'cash' }), 'NOT_FOUND', 'чужому не можна');
    const w = await stay('Олег', C2, 10, 11); await rpc(U, 'set_visit_paid', { p_visit_id: w.visit_id, p_paid: true, p_till: 'card' }); eq((await rpc(U, 'app_visit', { p_visit_id: w.visit_id })).pays.map(x => [x.sum, x.till]), [[1000, 'card']], 'звичайна оплата теж у списку'); await rpc(U, 'cancel_booking', { p_visit_id: w.visit_id, p_reason: null });
  });
  await section('2.6 ранній виїзд і виручка', async () => {
    const v = await stay('Рано', C2, -2, 3); await rpc(U, 'set_visit_paid', { p_visit_id: v.visit_id, p_paid: true, p_till: 'cash' }); await rpc(U, 'stay_state', { p_visit_id: v.visit_id, p: { state: 'in' } });
    const x = await change(v, { to: D(0) }); eq([x.total, x.paid, sums(x)], [2000, true, [5000, -3000]], 'дві ночі замість пʼяти'); await rpc(U, 'stay_state', { p_visit_id: v.visit_id, p: { state: 'out' } });
    ok((await rpc(null, 'stay_search', { p_business_id: B, p_from: D(1), p_to: D(3), p_guests: 2 })).units.find(u => u.unit_id === C2.id).free, 'ночі знову вільні');
    const full = await stay('Довго', C1, -1, 4); await rpc(U, 'stay_state', { p_visit_id: full.visit_id, p: { state: 'in' } }); const was = await one(`select coalesce(sum(sum),0) from internal.income($1, now() - interval '9 days', now())`, [B]); await rpc(U, 'stay_state', { p_visit_id: full.visit_id, p: { state: 'out' } });
    eq(await one(`select coalesce(sum(sum),0) from internal.income($1, now() - interval '9 days', now())`, [B]) - was, 5000, 'виїхали: сума одразу у виручці');
  });
  await section('2.6 заїзд сьогодні, сезони, дні в рядках', async () => {
    await save({ id: C1.id, check_in: '23:59' }); const v = await stay('Сьогодні', C1, 0, 2); const n = await rpc(null, 'stay_now', { p_business_id: B }); ok(n.free[C1.id]?.startsWith(D(2)), 'заїзд сьогодні: вільно аж після виїзду', JSON.stringify(n)); await rpc(U, 'cancel_booking', { p_visit_id: v.visit_id, p_reason: null }); await save({ id: C1.id, check_in: '14:00' });
    await rpc(U, 'save_season', { p_business_id: B, p: { name: 'Свята', from: D(20), to: D(21), unit_ids: [], percent: 40 } }); const pub = await rpc(null, 'get_public_business', { p_slug: 'pole26' }); eq(pub.seasons.map(s => [s.name, s.percent, s.from]), [['Свята', 40, D(20)]], 'гість бачить сезон'); ok(!('checklist' in pub.more), 'список прибирання гість не бачить');
    const c = await rpc(null, 'stay_quote', { p_business_id: B, p: { unit_id: C1.id, from: D(18), to: D(22), guests: 2 } }), s = c.lines.find(l => l.kind === 'season'); eq([s.sum, s.d0, s.d1], [2800, D(20), D(21)], 'дні сезону в рядку');
  });
  await section('2.6 поломки, догляд, налаштування', async () => {
    let c = await rpc(U, 'save_snag', { p_business_id: B, p: { unit_id: C1.id, text: 'Не гріє чайник' } }); eq([c.snags.length, c.snags[0].unit, c.snags[0].done], [1, 'Будиночок 1', false], 'записали поломку'); c = await rpc(U, 'save_snag', { p_business_id: B, p: { done: c.snags[0].id } }); eq(c.snags[0].done, true, 'полагодили');
    const id = uuid(); c = await rpc(U, 'save_care', { p_business_id: B, p: { id, unit_id: S.id, name: 'Почистити димохід', every: 90, last: D(-95) } }); eq([c.cares[0].next, c.cares[0].unit], [D(-5), 'Сауна'], 'нагадування прострочене'); c = await rpc(U, 'save_care', { p_business_id: B, p: { id, did: true } }); eq(c.cares[0].next, D(90), 'зроблено: наступне за 90 днів'); await err(rpc(G, 'app_care', { p_business_id: B }), 'FORBIDDEN', 'чужому не можна');
    c = await rpc(U, 'save_care', { p_business_id: B, p: { id, drop: true } }); eq(c.cares, [], 'прибрали');
    const v = await stay('Гість', C1, 0, 1), k = await rpc(null, 'create_stay', { p_business_id: B, p_client: who('Онлайн'), p: { unit_id: C2.id, from: D(5), to: D(6), guests: 2, agree: true }, p_idempotency_key: uuid() }); eq((await rpc(null, 'guest_snag', { p_visit_id: k.visit_id, p_text: 'Немає води', p_token: k.manage_token })).ok, true, 'гість написав'); await err(rpc(null, 'guest_snag', { p_visit_id: v.visit_id, p_text: 'Немає води' }), 'NOT_FOUND', 'без посилання не можна');
    await rpc(U, 'save_more', { p_business_id: B, p: { checklist: ['Рушники', 'Дрова'], common: ['grill'], card: { number: '5375 4141 0000 0000', name: 'Ніна К.', percent: 30 } } }); const p = await rpc(null, 'get_public_business', { p_slug: 'pole26' }); eq([p.more.common, p.more.card, p.more.checklist], [['grill'], { percent: 30 }, undefined], 'усім видно лише відсоток'); eq((await rpc(null, 'stay_info', { p_visit_id: k.visit_id, p_token: k.manage_token })).card.number, '5375414100000000', 'номер картки бачить той, хто забронював'); eq((await rpc(U, 'stay_info', { p_visit_id: v.visit_id })).card, null, 'запис без сторінки картки не просить'); await err(rpc(U, 'save_more', { p_business_id: B, p: { card: { number: '123' } } }), 'BAD_INPUT', 'номер картки');
    const T = { on: true, items: [{ k: 'hill', pts: [[1, 1], [20, 1], [20, 20]] }], style: 'topo' }; await rpc(U, 'save_business', { p_business_id: B, p: { territory: T } }).catch(async () => q(`update businesses set territory = internal.territory($1,$2) where id=$1`, [B, T])); eq((await rpc(null, 'get_public_business', { p_slug: 'pole26' })).territory.style, 'topo', 'стиль карти');
  });
  await section('2.6 копії', async () => {
    await q(`select internal.copy_all()`); await q(`update internal.copies set day = day - 1 where business_id=$1`, [B]); const l = await rpc(U, 'copies', { p_business_id: B }); eq([l.length, l[0].units, l[0].map], [1, 3, true], 'копія є');
    await q(`select internal.copy_all()`); eq((await rpc(U, 'copies', { p_business_id: B })).length, 1, 'нічого не змінилося: нової копії не треба');
    const s = (await rpc(U, 'app_config', { p_business_id: B })).business.seasons[0]; await rpc(U, 'delete_season', { p_id: s.id }); await save({ id: S.id, price: 9999 });
    const day = l[0].day, r = await rpc(U, 'copy_back', { p_business_id: B, p_day: day, p_parts: ['units', 'extras'] }); ok(r.back >= 2, 'повернули сезон і ціну', JSON.stringify(r)); await load(); eq([by('Сауна').price, (await rpc(U, 'app_config', { p_business_id: B })).business.seasons.length], [500, 1], 'усе як було'); await err(rpc(G, 'copies', { p_business_id: B }), 'FORBIDDEN', 'чужому не можна');
  });
};
