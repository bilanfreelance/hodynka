// Аналітика, підсумок тижня, гроші. Суми в коментарях пораховані вручну, не кодом.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, pool, newUser, uuid, today, add, wd, OLENA, MARTA, MARIIA, B } = t;
  const biz = async (mail, slug) => { const u = await newUser(mail), { business_id: id } = await rpc(u, 'start_business', { p_name: slug, p_slug: slug, p_sphere: 'beauty', p_owner_name: 'Власниця', p_owner_works: true }); const loc = await one('select id from locations where business_id=$1', [id]); return { u, id, loc }; };
  const X = await biz('money@test.ua', 'money-x'), Y = await biz('money2@test.ua', 'money-y');
  const staffOf = async (b, name, sort) => one(`insert into resources (business_id,location_id,kind,name,sort) values ($1,$2,'staff',$3,$4) returning id`, [b.id, b.loc, name, sort]);
  const a = await one(`select id from resources where business_id=$1 and kind='staff'`, [X.id]), b = await staffOf(X, 'Боря', 5), c = await staffOf(X, 'Віра', 6);
  const svc = await q('select id, name from services where business_id=$1 order by sort, name', [X.id]), client = (n, z = X) => one(`insert into clients (business_id,name) values ($1,$2) returning id`, [z.id, n]);
  const K = await client('Ганна'), K2 = await client('Леся');
  /** at: місцевий час Києва; items: [[послуга, ціна, [майстри]]] */
  const visit = async (at, items, o = {}) => {
    const z = o.biz || X, v = await one(`insert into visits (business_id,location_id,client_id,client_name,status,source,starts_at,ends_at,total,discount,covered,prepaid,currency,class_session_id) values ($1,$2,$3,'Х',$4,'staff',$5::timestamp at time zone 'Europe/Kyiv',($5::timestamp at time zone 'Europe/Kyiv') + make_interval(mins => $6),$7,$8,$9,$10,'UAH',$11) returning id`,
      [z.id, z.loc, o.client || K, o.status || 'completed', at, o.min || 60, o.total ?? items.reduce((s, i) => s + i[1], 0), o.discount || 0, o.covered || 0, o.prepaid || 0, o.session || null]);
    for (const [i, [s, price, who]] of items.entries()) { const it = await one(`insert into visit_items (business_id,visit_id,pos,service_id,service_name,price,duration_min,starts_at,ends_at) select business_id,id,$2,$3,'п',$4,60,starts_at,ends_at from visits where id=$1 returning id`, [v, i + 1, (o.svc || svc)[s].id, price]); for (const r of who) await q('insert into visit_item_resources (business_id,visit_item_id,resource_id) values ($1,$2,$3)', [z.id, it, r]); }
    return v;
  };
  const pass = (at, price, o = {}) => q(`insert into passes (business_id,kind,client_id,name,visits,price,sold_at,cancelled_at) values ($1,'visits',$2,'Абонемент',5,$3,$4::timestamp at time zone 'Europe/Kyiv',$5)`, [X.id, K, price, at, o.cancelled ? new Date() : null]);
  const money = (m, u = X.u, z = X) => rpc(u, 'app_money', { p_business_id: z.id, ...(m && { p_month: m }) }), stats = (unit, d, u = X.u, z = X) => rpc(u, 'app_stats', { p_business_id: z.id, p_unit: unit, p_date: d ?? null });
  const M = today.slice(0, 7) + '-01', shift = (m, n) => { const d = new Date(m + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); }, NEXT = shift(M, 1), PREV = shift(M, -1), man = (r, id) => r.staff.find(s => s.id === id);

  await section('Гроші: лише власник, і ніде більше їх не видно', async () => {
    const roles = {}; for (const role of ['admin', 'receptionist', 'staff']) { roles[role] = await newUser(role + '.m@test.ua'); await q(`insert into users (id,name) values ($1,'x') on conflict do nothing`, [roles[role]]); await q('insert into memberships (business_id,user_id,role,resource_id,can_see_all) values ($1,$2,$3,$4,true)', [X.id, roles[role], role, role === 'staff' ? b : null]); }
    const ex = (await rpc(X.u, 'save_expense', { p_business_id: X.id, p: { amount: 777, category: 'other', date: today, note: 'таємна' } })).id, pe = (await rpc(X.u, 'add_pay_entry', { p_resource_id: b, p: { kind: 'bonus', amount: 5, month: M, date: today } })).id; await rpc(X.u, 'save_pay_rule', { p_resource_id: b, p: { percent: 7, fixed: 0, month: M } });
    const calls = [['app_money', { p_business_id: X.id }], ['save_expense', { p_business_id: X.id, p: { amount: 1, category: 'rent', date: today } }], ['delete_expense', { p_business_id: X.id, p_id: ex }], ['save_pay_rule', { p_resource_id: b, p: { percent: 1, fixed: 0, month: M } }], ['add_pay_entry', { p_resource_id: b, p: { kind: 'bonus', amount: 1, month: M, date: today } }], ['delete_pay_entry', { p_business_id: X.id, p_id: pe }]];
    for (const [f, args] of calls) { for (const [r, u] of Object.entries(roles)) await err(rpc(u, f, args), 'FORBIDDEN', `${f}: ${r}`); await err(rpc(Y.u, f, args), 'FORBIDDEN', f + ': власник іншого бізнесу'); await err(rpc(MARTA, f, args), 'FORBIDDEN', f + ': сторонній'); await err(rpc(null, f, args), '42501', f + ': гість'); }
    await err(rpc(Y.u, 'delete_expense', { p_business_id: Y.id, p_id: ex }), 'NOT_FOUND', 'чужа витрата через свій бізнес'); await err(rpc(Y.u, 'save_expense', { p_business_id: Y.id, p: { id: ex, amount: 1, category: 'rent', date: today } }), 'NOT_FOUND', 'і зміна'); await err(rpc(Y.u, 'delete_pay_entry', { p_business_id: Y.id, p_id: pe }), 'NOT_FOUND', 'чуже нарахування'); await err(rpc(Y.u, 'save_expense', { p_business_id: Y.id, p: { new_id: ex, amount: 1, category: 'rent', date: today } }), 'BAD_INPUT', 'чужий new_id'); await err(rpc(X.u, 'save_pay_rule', { p_resource_id: uuid(), p: { percent: 1, fixed: 0, month: M } }), 'FORBIDDEN', 'немає такого майстра');
    eq(await one(`select count(*) from audit_log where table_name in ('expenses','pay_rules','pay_entries') or new_row::text like '%таємна%'`), 0, 'в audit_log порожньо'); for (const u of [roles.admin, X.u]) ok(!/таємна|percent_pay|pay_rules|expenses/.test(JSON.stringify(await rpc(u, 'app_config', { p_business_id: X.id }))), 'в app_config немає');
    for (const tb of ['expenses', 'pay_rules', 'pay_entries']) for (const u of [roles.admin, X.u]) { const cn = await pool.connect(); let e = ''; try { await cn.query('begin'); await cn.query(`select set_config('role','authenticated',true), set_config('request.jwt.claims',$1,true)`, [JSON.stringify({ sub: u, role: 'authenticated' })]); await cn.query('select * from ' + tb); } catch (x) { e = x.code; } finally { await cn.query('rollback'); cn.release(); } eq(e, '42501', tb + ': напряму не прочитати'); }
    eq((await stats('month', null, roles.admin)).unit, 'month', 'аналітика: адміністратор бачить'); for (const [r, u] of [['рецепція', roles.receptionist], ['майстер', roles.staff], ['сторонній', MARTA], ['інший власник', Y.u]]) await err(stats('day', null, u), 'FORBIDDEN', 'аналітика: ' + r); await err(stats('day', null, null), '42501', 'аналітика: гість');
    await rpc(X.u, 'delete_expense', { p_business_id: X.id, p_id: ex }); await rpc(X.u, 'delete_pay_entry', { p_business_id: X.id, p_id: pe }); await q('delete from pay_rules where business_id=$1', [X.id]);
  });

  await section('Гроші: дохід, частки, місяць у поясі бізнесу, літній час', async () => {
    // Березень 2026: перехід на літній час 29.03. Межі: 01.03 00:00 = 28.02 22:00Z, 01.04 00:00 = 31.03 21:00Z
    await visit('2026-02-28 23:59', [[0, 100, [b]]]);                                                         // лютий
    await visit('2026-03-01 00:00', [[0, 200, [b]]]);                                                         // березень, перша мить
    await visit('2026-03-31 23:30', [[0, 400, [b]]]);                                                         // березень (20:30Z), вже літній час
    await visit('2026-04-01 00:00', [[0, 800, [b]]]);                                                         // квітень (31.03 21:00Z)
    // Знижка й абонемент: ціни 600 + 300, подарували 100, абонемент закрив 300 → клієнт платить 500. Вартість 800: 533 і 267 (533.33 → 533, решта другій)
    await visit('2026-03-10 12:00', [[1, 600, [b]], [2, 300, [c]]], { total: 500, discount: 100, covered: 300 });
    // Одна послуга на двох: 101 → 50 і 51
    await visit('2026-03-11 12:00', [[0, 101, [b, c]]]);
    // Безкоштовні ціни, але total 7: порівну між двома послугами 3 і 4; у другої майстра немає
    await visit('2026-03-12 12:00', [[0, 0, [c]], [1, 0, []]], { total: 7 });
    await visit('2026-03-13 12:00', [[0, 1000, [b]]], { status: 'cancelled' }); await visit('2026-03-13 13:00', [[0, 1000, [b]]], { status: 'no_show', prepaid: 150 }); await visit('2026-03-14 12:00', [[0, 1000, [b]]], { status: 'waitlisted' });
    await visit('2026-03-15 12:00', [[0, 10, [c]]], { status: 'confirmed' }); await visit('2026-03-15 14:00', [[0, 20, [c]]], { status: 'cancel_requested' });   // час минув: відбулися
    await pass('2026-03-31 23:59', 2500); await pass('2026-04-01 00:00', 9000); await pass('2026-03-05 10:00', 5000, { cancelled: true });
    const r = await money('2026-03-01');
    // візити: 200 + 400 + 500 + 101 + 7 + 10 + 20 = 1238; абонемент 2500; неявка 150
    eq([r.income, r.revenue], [{ visits: 1238, passes: 2500, kept: 150 }, 3888], 'дохід березня');
    // Боря: 200 + 400 + 533 + 50 = 1183 за 4 візити; Віра: 267 + 51 + 3 + 10 + 20 = 351 за 5
    eq([man(r, b).base, man(r, b).visits, man(r, c).base, man(r, c).visits, man(r, a).base], [1183, 4, 351, 5, 0], 'частки майстрів'); eq(1183 + 351 + 4, 1238 + 300, 'разом із послугою без майстра (4) = платежі + абонемент');
    eq([(await money('2026-02-01')).revenue, (await money('2026-04-01')).revenue], [100, 9800], 'сусідні місяці');
    eq(r.history.map(h => [h.month, h.revenue]), [['2025-10-01', 0], ['2025-11-01', 0], ['2025-12-01', 0], ['2026-01-01', 0], ['2026-02-01', 100], ['2026-03-01', 3888]], 'шість місяців');
    // Жовтень 2025: зимовий час 26.10; 31.10 23:30 = 21:30Z, 01.11 00:00 = 31.10 22:00Z
    await visit('2025-10-31 23:30', [[0, 30, [b]]]); await visit('2025-11-01 00:00', [[0, 40, [b]]]); eq((await money('2025-11-01')).history.slice(-2).map(h => h.revenue), [30, 40], 'осінній перехід');
    // Інший пояс: та сама мить 31.03 23:30 Києва = 31.03 16:30 у Нью-Йорку; 01.04 00:00 Києва = 31.03 17:00 → теж березень
    await q(`update businesses set tz='America/New_York' where id=$1`, [X.id]); eq((await money('2026-03-01')).income.visits, 1238 + 800 - 200, 'пояс бізнесу: 01.04 00:00 Києва ще березень, 01.03 00:00 ще лютий'); await q(`update businesses set tz='Europe/Kyiv' where id=$1`, [X.id]);
    for (const m of [NEXT, '1999-12-01']) await err(money(m), 'BAD_INPUT', 'місяць ' + m); eq((await money('2026-03-17')).month, '2026-03-01', 'будь-який день місяця'); eq((await money()).month, M, 'без місяця: поточний');
  });

  await section('Гроші: групове заняття', async () => {
    const s = await one(`insert into class_sessions (business_id,location_id,service_id,starts_at,ends_at,capacity) values ($1,$2,$3,'2025-06-10 12:00+03','2025-06-10 13:00+03',10) returning id`, [X.id, X.loc, svc[0].id]);
    await q(`insert into allocations (business_id,resource_id,during,core,kind,class_session_id) select $1,x,tstzrange('2025-06-10 12:00+03','2025-06-10 13:00+03'),tstzrange('2025-06-10 12:00+03','2025-06-10 13:00+03'),'booking',$2 from unnest($3::uuid[]) x`, [X.id, s, [b, c]]);
    await visit('2025-06-10 12:00', [[0, 201, []]], { session: s }); await visit('2025-06-10 12:00', [[0, 100, []]], { session: s, client: K2 });
    const r = await money('2025-06-01'); eq([r.revenue, man(r, b).base, man(r, c).base], [301, 150, 151], 'місця рахуються, двоє тренерів ділять кожне: 100+50 і 101+50');
    const d = await stats('day', '2025-06-10'); eq([d.revenue, d.visits, d.bars, d.staff.find(x => x.id === b).busy_min], [301, 2, { 12: 301 }, 60], 'в аналітиці двоє на одному занятті = одна година роботи');
  });

  await section('Зарплата: відсоток, оклад, премія, штраф, виплата', async () => {
    const rule = (r, p, m) => q('insert into pay_rules (business_id,resource_id,percent,fixed,from_month) values ($1,$2,$3,$4,$5)', [X.id, r, ...p, m]);
    await rule(b, [35, 0], '2026-02-01'); await rule(b, [40, 1000], '2026-04-01'); await rule(c, [0, 8000], '2026-03-01');
    const ent = (r, kind, amount, month, date, o = {}) => rpc(X.u, 'add_pay_entry', { p_resource_id: r, p: { kind, amount, month, date, ...o } });
    await ent(b, 'bonus', 500, '2026-03-01', '2026-03-31', { note: ' за старання ' }); await ent(b, 'fine', 100, '2026-03-01', '2026-03-02'); await ent(b, 'payout', 300, '2026-03-01', '2026-03-15'); await ent(b, 'payout', 200, '2026-03-01', '2026-04-05');
    let r = await money('2026-03-01'); const B1 = man(r, b), C1 = man(r, c);
    // Боря: 35% від 1183 = 414.05 → 414; +500 −100 = 814; видано 500; лишилося 314
    eq([B1.percent, B1.share, B1.fixed, B1.bonus, B1.fine, B1.due, B1.paid, B1.left], [35, 414, 0, 500, 100, 814, 500, 314], 'Боря, березень'); eq(B1.entries.map(e => [e.kind, e.amount, e.date, e.note]), [['payout', 200, '2026-04-05', null], ['payout', 300, '2026-03-15', null], ['fine', 100, '2026-03-02', null], ['bonus', 500, '2026-03-31', 'за старання']].sort((x, y) => x[2] < y[2] ? 1 : -1), 'записи');
    eq([C1.share, C1.fixed, C1.due, C1.left], [0, 8000, 8000, 8000], 'Віра: оклад'); eq([r.revenue, r.expenses, r.pay, r.profit], [3888, 0, 8814, -4926], 'збиток чесно зі знаком мінус');
    eq(r.pay, r.staff.reduce((s, x) => s + x.due, 0), 'зарплата = сума по людях');
    // Лютий: 35% від 100. Квітень: 40% від 800 + 1000
    const f = await money('2026-02-01'), ap = await money('2026-04-01'); eq([man(f, b).due, man(f, c).due, man(f, c).ruled], [35, 0, false], 'лютий: оклад Віри ще не діяв'); eq([man(ap, b).due, man(ap, b).rule_from, man(f, b).next, man(f, b).now, man(f, b).plan], [1320, '2026-04-01', { from: '2026-04-01', percent: 40, fixed: 1000 }, { from: '2026-04-01', percent: 40, fixed: 1000 }, null], 'квітень за новим правилом'); eq([man(r, a).ruled, man(r, a).due], [false, 0], 'власниця без правила просто є в списку');
    // Округлення: 50% від 30 = 15; 5% від 30 = 1.5 → 2; 100% = рівно все
    await rule(b, [5, 0], '2025-10-01'); eq(man(await money('2025-10-01'), b).share, 2, '1.5 → 2'); await q(`update pay_rules set percent=100 where resource_id=$1 and from_month='2025-10-01'`, [b]); eq(man(await money('2025-10-01'), b).share, 30, '100%');
    // правило з цього / наступного місяця
    const save = (p, x = b) => rpc(X.u, 'save_pay_rule', { p_resource_id: x, p }); await save({ percent: 50, fixed: 2000, month: M }); eq([man(await money(), b).fixed, man(await money('2026-04-01'), b).due], [2000, 1320], 'минуле не переписано'); await save({ percent: 60, fixed: 0, month: NEXT }); let now = man(await money(), b); eq([now.percent, now.fixed, now.next], [50, 2000, { from: NEXT, percent: 60, fixed: 0 }], 'з наступного місяця');
    await save({ percent: 45, fixed: 100, month: M }); now = man(await money(), b); eq([now.percent, now.next], [45, null], 'нове правило скасовує заплановане далі'); await save({ percent: 0, fixed: 0, month: M }); eq([man(await money(), b).ruled, man(await money('2026-04-01'), b).ruled], [false, true], 'прибрали правило: далі нуль, минуле ціле');
    await save({ percent: 0, fixed: 0, month: M }, a); eq(await one('select count(*) from pay_rules where resource_id=$1', [a]), 0, 'нуль без минулого не лишає слідів');
    for (const p of [{ percent: 101, fixed: 0, month: M }, { percent: -1, fixed: 0, month: M }, { percent: 10.5, fixed: 0, month: M }, { fixed: 0, month: M }, { percent: 1, month: M }, { percent: 1, fixed: 1, month: PREV }, { percent: 1, fixed: 1, month: shift(M, 2) }, { percent: 1, fixed: 1, month: add(M, 1) }, { percent: 1, fixed: 1 }]) await err(save(p), 'BAD_INPUT', JSON.stringify(p));
    for (const p of [['bonus', 0, M, M], ['gift', 5, M, M], ['bonus', 5, M, add(M, -1)], ['fine', 5, NEXT, NEXT], ['payout', 5, M, NEXT], ['bonus', 5, '2026-02-01', '2026-02-30'], ['bonus', 5, '2026-02-02', '2026-02-02']]) await err(ent(b, ...p), 'BAD_INPUT', p.join(' '));
    const id = uuid(); await Promise.all([1, 2, 3].map(() => ent(c, 'bonus', 50, M, M, { new_id: id }))); eq(man(await money(), c).bonus, 50, 'потрійне натискання: одна премія'); await rpc(X.u, 'delete_pay_entry', { p_business_id: X.id, p_id: id }); eq(man(await money(), c).bonus, 0, 'скасовано'); await err(rpc(X.u, 'delete_pay_entry', { p_business_id: X.id, p_id: id }), 'NOT_FOUND', 'удруге вже нічого');
  });

  await section('Зарплата: людина пішла й повернулася', async () => {
    const act = (id, active) => rpc(X.u, 'save_staff', { p_business_id: X.id, p: { id, active } }), off = () => q(`select off_from::text f, on_from::text t from internal.staff_off where resource_id=$1`, [c]);
    await act(c, false); let r = await money(); eq([man(r, c).fixed, man(r, c).active], [8000, false], 'пішла посеред місяця: оклад за цей місяць повний, у списку є'); eq(await off(), [{ f: NEXT, t: null }], 'з наступного не нараховуємо');
    await act(c, true); eq(await off(), [], 'повернулась того ж місяця: ніби й не йшла'); await act(c, false);
    await q(`update internal.staff_off set off_from='2026-05-01' where resource_id=$1`, [c]); r = await money('2026-05-01'); ok(!man(r, c), 'місяць без роботи й окладу: у списку немає'); eq(man(await money('2026-04-01'), c).fixed, 8000, 'попередній цілий'); eq(man(await money('2026-03-01'), c).due, 8000, 'і березень');
    await act(c, true); eq(await off(), [{ f: '2026-05-01', t: M }], 'повернулась'); eq([man(await money(), c).fixed, man(await money('2026-05-01'), c).fixed], [8000, 0], 'оклад знову, а за перерву ні');
  });

  await section('Витрати: разові та щомісячні', async () => {
    const save = p => rpc(X.u, 'save_expense', { p_business_id: X.id, p }), del = (id, m, s) => rpc(X.u, 'delete_expense', { p_business_id: X.id, p_id: id, ...(m && { p_month: m, p_scope: s }) }), at = async m => (await money(m)).list.map(e => [e.category, e.amount, e.date]), sum = async m => (await money(m)).expenses;
    const o = (await save({ amount: 250, category: 'materials', date: '2025-07-31', note: '  лак ' })).id; eq([await sum('2025-06-01'), await at('2025-07-01'), await sum('2025-08-01')], [0, [['materials', 250, '2025-07-31']], 0], 'разова'); await save({ id: o, amount: 260, category: 'ads', date: '2025-08-01' }); eq([await sum('2025-07-01'), await at('2025-08-01')], [0, [['ads', 260, '2025-08-01']]], 'перенесли на інший місяць'); await del(o); eq(await sum('2025-08-01'), 0, 'видалено'); await err(del(o), 'NOT_FOUND', 'удруге');
    // Оренда 31 числа з січня 2025
    const r = (await save({ amount: 1000, category: 'rent', date: '2025-01-31', monthly: true })).id; eq([await at('2025-01-01'), await at('2025-02-01'), await at('2025-04-01'), await sum('2024-12-01')], [[['rent', 1000, '2025-01-31']], [['rent', 1000, '2025-02-28']], [['rent', 1000, '2025-04-30']], 0], '31 число в коротких місяцях'); eq(await sum(), 1000, 'і досі');
    await save({ id: r, amount: 1100, category: 'rent', date: '2025-02-28', month: '2025-02-01', scope: 'month' }); eq([await sum('2025-01-01'), await sum('2025-02-01'), await at('2025-03-01')], [1000, 1100, [['rent', 1000, '2025-03-31']]], 'лише лютий; день 31 не загубився'); const row = async m => (await money(m)).list[0]; eq([(await row('2025-02-01')).monthly, (await row('2025-01-01')).until, (await row('2025-03-01')).until], [false, '2025-01-01', null], 'ознаки');
    let mar = await row('2025-03-01'); await save({ id: mar.id, amount: 1500, category: 'rent', date: mar.date, month: '2025-05-01', scope: 'on' }).then(() => ok(false, 'дата не з того місяця'), e => eq(e.message, 'BAD_INPUT', 'дата не з того місяця'));
    await save({ id: mar.id, amount: 1500, category: 'rent', date: '2025-05-31', month: '2025-05-01', scope: 'on' }); eq([await sum('2025-01-01'), await sum('2025-02-01'), await sum('2025-04-01'), await sum('2025-05-01'), await sum('2025-06-01'), await sum()], [1000, 1100, 1000, 1500, 1500, 1500], 'з травня дорожче, минуле ціле');
    // зміна «з місяця» посеред уже поділеної історії накриває все далі
    await save({ id: (await row('2025-04-01')).id, amount: 1200, category: 'rent', date: '2025-04-15', month: '2025-04-01', scope: 'on' }); eq([await sum('2025-03-01'), await at('2025-04-01'), await at('2025-06-01'), (await money()).list.length], [1000, [['rent', 1200, '2025-04-15']], [['rent', 1200, '2025-06-15']], 1], 'без подвоєння');
    await del((await row('2025-06-01')).id, '2025-06-01', 'month'); eq([await sum('2025-05-01'), await sum('2025-06-01'), await sum('2025-07-01')], [1200, 0, 1200], 'прибрали один місяць'); const two = (await row('2025-08-01')).id; await del(two, '2025-08-01', 'after'); eq([await sum('2025-08-01'), await sum('2025-09-01'), await sum()], [1200, 0, 0], 'зупинили після серпня'); await del((await row('2025-03-01')).id, '2025-03-01', 'on'); eq([await sum('2025-02-01'), await sum('2025-03-01'), await sum('2025-07-01'), await sum('2025-08-01')], [1100, 0, 0, 0], 'прибрали з березня й далі, разом із пізнішими частинами'); await err(del((await row('2025-01-01')).id, '2025-03-01', 'on'), 'NOT_FOUND', 'її там уже немає');
    const f = (await row('2025-02-01')).id; await save({ id: f, amount: 900, category: 'rent', date: '2025-02-10', monthly: true }); eq([await sum('2025-01-01'), await sum('2025-02-01'), await sum('2025-03-01'), await sum()], [1000, 900, 900, 900], 'разову зробили щомісячною'); await del((await row('2025-02-01')).id, '2025-02-01', 'on'); eq([await sum('2025-01-01'), await sum()], [1000, 0], 'і прибрали');
    const id = uuid(); await Promise.all([1, 2, 3].map(() => save({ new_id: id, amount: 5, category: 'other', date: today, monthly: true }))); eq(await sum(), 5, 'потрійне натискання: одна витрата'); const race = await Promise.allSettled([1, 2].map(() => save({ id, amount: 6, category: 'other', date: today, month: M, scope: 'on' }))); eq([await sum(), race.filter(x => x.status === 'fulfilled').length], [6, 1], 'два телефони міняють разом: не подвоїлось'); await del((await row()).id, M, 'on');
    for (const p of [{ amount: 0, category: 'rent', date: today }, { amount: 5, category: 'x', date: today }, { amount: 5, category: 'rent' }, { amount: 5, category: 'rent', date: NEXT }, { amount: 5, category: 'rent', date: '2025-02-30' }, { amount: 5, category: 'rent', date: today, note: 'я'.repeat(201) }, { amount: '5a', category: 'rent', date: today }]) await err(save(p), 'BAD_INPUT', JSON.stringify(p).slice(0, 60));
    // прибуток: 3888 − 1000 − 8814
    const m = (await save({ amount: 1000, category: 'taxes', date: '2026-03-20' })).id; const z = await money('2026-03-01'); eq([z.revenue, z.expenses, z.pay, z.profit, z.history.at(-1).profit], [3888, 1000, 8814, -5926, -5926], 'прибуток = дохід − витрати − зарплата'); await del(m);
  });

  await section('Аналітика: суми, порівняння, нові клієнти', async () => {
    let s = await stats('month', '2026-03-20'); eq([s.from, s.to, s.revenue, s.prev, s.partial, s.visits, s.passes, s.no_shows, s.cancelled], ['2026-03-01', '2026-03-31', 3888, 100, false, 7, 2500, 1, 1], 'березень: сума та сама, що в «Грошах»');
    // середній чек: (1238 + 300 абонементом) / 7 = 219.71 → 220
    eq([s.avg, s.new_clients], [220, 0], 'середній чек; Ганна вже була раніше'); eq(Object.values(s.bars).reduce((x, y) => x + y, 0), 3888, 'стовпчики складаються в суму'); eq([s.bars[0], s.bars[30], s.bars[12]], [200, 2900, 150], 'перший і останній день, неявка з передоплатою');
    eq(s.services.map(x => [x.id, x.count, x.sum]), [[svc[0].id, 6, 734], [svc[1].id, 2, 537], [svc[2].id, 1, 267]], 'популярні: 200+400+101+3+10+20, 533+4, 267'); eq(734 + 537 + 267, 1538, 'разом = платежі + абонемент');
    // тиждень переходу на літній час: пн 23.03 … нд 29.03
    s = await stats('week', '2026-03-29'); eq([s.from, s.to, s.revenue, s.prev], ['2026-03-23', '2026-03-29', 0, 0], 'тиждень'); s = await stats('day', '2026-03-31'); eq([s.revenue, s.bars, s.prev], [2900, { 23: 2900 }, 0], 'день: по годинах');
    const N = await client('Нова'); await visit('2026-03-18 10:00', [[0, 1, [a]]], { client: N, status: 'cancelled' }); await visit('2026-04-02 10:00', [[0, 1, [a]]], { client: N }); await visit('2026-04-03 10:00', [[0, 1, [a]]], { client: N }); eq([(await stats('month', '2026-04-10')).new_clients, (await stats('month', '2026-05-10')).new_clients], [1, 0], 'нова один раз; скасований візит не рахується');
    for (const [u, d] of [['year', null], [null, null], ['day', '1999-01-01'], ['day', add(today, 500)]]) await err(stats(u, d), 'BAD_INPUT', `${u} ${d}`);
    const e = await stats('week', null, Y.u, Y); eq([e.revenue, e.visits, e.avg, e.services, e.best, e.any, e.new_clients], [0, 0, null, [], null, false, 0], 'порожній бізнес');
  });

  await section('Аналітика: незавершений період і завантаженість', async () => {
    const L = await one(`select to_char(now() at time zone 'Europe/Kyiv','YYYY-MM-DD HH24:MI:SS')`), back = (d, h) => one(`select to_char(($1::timestamp - make_interval(days => $2, hours => $3)),'YYYY-MM-DD HH24:MI:SS')`, [L, d, h]), ks = await client('Юрко', Y), svY = await q('select id from services where business_id=$1', [Y.id]), mY = await one(`select id from resources where business_id=$1 and kind='staff'`, [Y.id]), o = { biz: Y, client: ks, svc: svY, min: 1, status: 'confirmed' };
    await visit(await back(7, 2), [[0, 100, [mY]]], o); await visit(await back(7, -3), [[0, 5000, [mY]]], o);
    const inside = d => one(`select date_trunc('week', now() at time zone 'Europe/Kyiv') <= $1::timestamp`, [d]); const s = await stats('week', null, Y.u, Y), n = await stats('week', add(today, -7), Y.u, Y);
    if (await inside(await back(0, 2)) && await one(`select date_trunc('week', now() at time zone 'Europe/Kyiv') = date_trunc('week', (now() + interval '3 hours') at time zone 'Europe/Kyiv')`)) { eq([s.partial, s.prev], [true, 100], 'порівнюємо з такою самою частиною: те, що було пізніше, не входить'); eq([n.partial, n.revenue], [false, 5100], 'а той тиждень повний'); }
    await visit(await back(0, -5), [[0, 7000, [mY]]], o); eq((await stats('month', null, Y.u, Y)).revenue - (await money(M, Y.u, Y)).revenue, 0, 'майбутні записи ще не дохід'); ok(!Object.values((await stats('month', null, Y.u, Y)).bars).includes(7000), 'і не на графіку');
    // завантаженість: графік 09:00–13:00 і 14:00–18:00 щодня = 480 хв; відпустка 16:00–18:00 → 360; два записи по 60, один накладений наполовину → 90 → 25%
    await q('delete from working_hours where business_id=$1', [X.id]); for (let d = 1; d < 8; d++) for (const [f, g] of [['09:00', '13:00'], ['14:00', '18:00']]) await q('insert into working_hours (business_id,location_id,resource_id,weekday,start_time,end_time) values ($1,$2,$3,$4,$5,$6)', [X.id, X.loc, a, d, f, g]);
    await q(`insert into timeoffs (business_id,resource_id,kind,during) values ($1,$2,'timeoff','[2026-05-12 16:00+03,2026-05-12 20:00+03)')`, [X.id, a]); await visit('2026-05-12 09:00', [[0, 10, [a]]]); await visit('2026-05-12 09:30', [[0, 10, [a]]]); await visit('2026-05-12 11:00', [[0, 10, [a]]], { status: 'no_show' });
    let w = (await stats('day', '2026-05-12')).staff.find(x => x.id === a); eq([w.busy_min, w.work_min, w.percent], [90, 360, 25], 'завантаженість'); await visit('2026-05-12 20:00', [[0, 10, [a]]]); w = (await stats('day', '2026-05-12')).staff.find(x => x.id === a); eq([w.busy_min, w.work_min, w.percent], [150, 420, 36], 'вийшла поза графіком: 150 із 420'); eq((await stats('week', '2026-05-12')).staff.find(x => x.id === a).work_min, 480 * 6 + 420, 'тиждень'); eq((await stats('week', '2026-03-29')).staff.find(x => x.id === a).work_min, 480 * 7, 'тиждень переходу на літній час');
  });

  await section('Підсумок тижня', async () => {
    // годинник бази не переставити, тому підміняємо now() у копії функції
    const src = await one(`select pg_get_functiondef('internal.tick_digest()'::regprocedure)`), dep = {}; for (const f of ['income(uuid,timestamptz,timestamptz)', 'item_worth(uuid,timestamptz,timestamptz)']) dep[f] = 1;
    const tick = async at => { await q(src.replace('internal.tick_digest()', 'internal.tick_test()').replaceAll('now()', `'${at}'::timestamptz`)); await q('select internal.tick_test()'); };
    const Z = await biz('digest@test.ua', 'digest'), kz = await client('К', Z), sv = await q('select id, name from services where business_id=$1 order by sort,name', [Z.id]), mz = await one(`select id from resources where business_id=$1 and kind='staff'`, [Z.id]), v = (at, s, p, o) => visit(at, [[s, p, [mz]]], { biz: Z, client: kz, svc: sv, ...o });
    const ev = () => q('select owner_only, title, body, go from internal.events where business_id=$1 order by id', [Z.id]), clear = async () => { await q('delete from internal.events'); await q('delete from internal.digests'); };
    // Тиждень 04–10.05.2026: 3 записи, 1 120 ₴; попередній: 1 000 ₴
    await v('2026-04-27 00:00', 0, 1000); await v('2026-05-04 00:00', 1, 500); await v('2026-05-06 12:00', 1, 300); await v('2026-05-10 23:59', 0, 320); await v('2026-05-11 00:00', 0, 99999); await v('2026-05-07 12:00', 0, 777, { status: 'no_show' }); await clear();
    await tick('2026-05-11 08:59+03'); eq(await ev(), [], 'до дев’ятої тихо'); await tick('2026-05-11 09:00+03'); const want = [{ owner_only: true, title: 'Минулого тижня 3 записи, 1\u00a0120\u00a0₴', body: `На 12% більше, ніж тижнем раніше. Найпопулярніше: ${sv[1].name}`, go: 'stats' }]; eq(await ev(), want, 'понеділок 09:00');
    await tick('2026-05-11 09:01+03'); await tick('2026-05-12 12:00+03'); eq((await ev()).length, 1, 'один раз на тиждень'); await clear(); await tick('2026-05-12 10:00+03'); eq(await ev(), want, 'сервер лежав: надійшло у вівторок'); await clear(); for (const d of ['2026-05-12 22:00+03', '2026-05-13 10:00+03', '2026-05-15 10:00+03', '2026-05-10 10:00+03']) await tick(d); eq(await ev(), [], 'уночі, в середу, п’ятницю й неділю ні');
    await tick('2026-05-11 09:00+03'); await q('delete from internal.events'); await tick('2026-05-18 09:00+03'); eq((await ev()).map(e => e.title), ['Минулого тижня 1 запис, 99\u00a0999\u00a0₴'], 'наступного тижня знову'); eq((await ev())[0].body.split('.')[0], 'У 89 разів більше, ніж тижнем раніше', 'без тисяч відсотків'); await q('delete from internal.events'); await tick('2026-05-25 09:00+03'); eq(await ev(), [], 'порожній тиждень: мовчимо');
    await clear(); await q('update businesses set digest_on=false where id=$1', [Z.id]); await tick('2026-05-11 09:00+03'); eq(await ev(), [], 'вимкнено'); await rpc(Z.u, 'save_business', { p_business_id: Z.id, p: { digest_on: true } }); await q(`update businesses set status='suspended' where id=$1`, [Z.id]); await tick('2026-05-11 09:00+03'); eq(await ev(), [], 'призупинений'); await q(`update businesses set status='active' where id=$1`, [Z.id]);
    await q(`update businesses set tz='America/New_York' where id=$1`, [Z.id]); await tick('2026-05-11 09:00+03'); eq(await ev(), [], 'у Нью-Йорку ще ніч'); await tick('2026-05-11 09:00-04'); eq((await ev()).length, 1, 'дев’ята за місцевим часом'); await q(`update businesses set tz='Europe/Kyiv' where id=$1`, [Z.id]);
    await clear(); await q(src.replace('internal.tick_digest()', 'internal.tick_test()').replaceAll('now()', `'2026-05-11 09:00+03'::timestamptz`)); await Promise.all([1, 2, 3, 4].map(() => q('select internal.tick_test()'))); eq((await ev()).length, 1, 'чотири одночасні запуски: одна подія'); await q('select internal.tick_digest()'); await q('drop function internal.tick_test()');
    eq(await q(`select n, internal.plural(n,'запис','записи','записів') p from unnest(array[1,2,5,11,12,21,22,111,114]::bigint[]) n`).then(r => r.map(x => x.p).join()), 'запис,записи,записів,записів,записів,запис,записи,записів,записів', 'відмінки');
    eq(await q(`select internal.versus(x,y,'Р') v from (values (100::bigint,100::bigint),(1004,1000),(88,100),(0,5),(5,0),(299,100),(300,100),(999,1000),(1,1000)) t(x,y)`).then(r => r.map(x => x.v)), ['Стільки ж, як Р', 'Стільки ж, як Р', 'На 12% менше, ніж Р', null, null, 'На 199% більше, ніж Р', 'У 3 рази більше, ніж Р', 'Стільки ж, як Р', 'На 99% менше, ніж Р'], 'порівняння словами');
    await clear();
  });

  await section('Видалення акаунта стирає фінанси', async () => {
    const D = await biz('gone@test.ua', 'gone'), r = await one(`select id from resources where business_id=$1 and kind='staff'`, [D.id]); await rpc(D.u, 'save_expense', { p_business_id: D.id, p: { amount: 5, category: 'rent', date: today } }); await rpc(D.u, 'save_pay_rule', { p_resource_id: r, p: { percent: 5, fixed: 5, month: M } }); await rpc(D.u, 'add_pay_entry', { p_resource_id: r, p: { kind: 'bonus', amount: 1, month: M, date: M } });
    await rpc(D.u, 'delete_my_account'); eq(await one('select (select count(*) from expenses where business_id=$1) + (select count(*) from pay_rules where business_id=$1) + (select count(*) from pay_entries where business_id=$1)', [D.id]), 0, 'нічого не лишилось');
  });

  await section('Швидкість: аналітика й гроші на 3000 візитів за місяць', async () => {
    const G = await biz('fast@test.ua', 'fast'), sv = (await q('select id from services where business_id=$1', [G.id])).map(x => x.id);
    await q(`with r as (insert into resources (business_id,location_id,kind,name,sort) select $1,$2,'staff','М'||g,g from generate_series(1,12) g returning id), rr as (select array_agg(id) a from r), k as (insert into clients (business_id,name) select $1,'К'||g from generate_series(1,600) g returning id), kk as (select array_agg(id) a from k),
      v as (insert into visits (business_id,location_id,client_id,client_name,status,source,starts_at,ends_at,total,currency) select $1,$2,kk.a[1 + g % 600],'К','completed','staff',s,s + interval '1 hour',500,'UAH' from generate_series(0,17999) g, kk, lateral (select (date_trunc('month', now()) - interval '5 months' + make_interval(days => g / 100, hours => 6 + g % 11)) s) x returning id, starts_at, ends_at),
      vv as (select v.*, row_number() over () n from v), i as (insert into visit_items (business_id,visit_id,pos,service_id,service_name,price,duration_min,starts_at,ends_at) select $1,id,p,($3::uuid[])[1 + (n + p) % cardinality($3::uuid[])],'П',250,30,starts_at + (p - 1) * interval '30 minutes',starts_at + p * interval '30 minutes' from vv, generate_series(1,2) p returning id), ii as (select id, row_number() over () n from i)
      insert into visit_item_resources (business_id,visit_item_id,resource_id) select $1,ii.id,rr.a[1 + n % 12] from ii, rr`, [G.id, G.loc, sv]); await q('analyze visits; analyze visit_items; analyze visit_item_resources; analyze resources; analyze clients');
    const cn = await pool.connect(), time = async sql => { const ts = []; for (let i = 0; i < 5; i++) ts.push((await cn.query('explain (analyze, format json) ' + sql, [G.id])).rows[0]['QUERY PLAN'][0]['Execution Time']); return ts.sort((x, y) => x - y)[1]; };
    try { await cn.query(`select set_config('request.jwt.claims',$1,false)`, [JSON.stringify({ sub: G.u })]); const s = await time(`select public.app_stats($1,'month',((date_trunc('month', now()) - interval '2 days'))::date)`), m = await time('select public.app_money($1)'); console.log(`  app_stats ${s.toFixed(0)} мс, app_money (пів року, 18000 візитів) ${m.toFixed(0)} мс`); ok(s < 150, 'app_stats < 150 мс', s); ok(m < 1500, 'app_money < 1.5 с', m); } finally { await cn.query('reset all'); cn.release(); }
  });
};
