// Абонементи, сертифікати, знижки: суми пораховано руками, списання з двох пристроїв, права, скасування.
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add, mon, at, book, B, olena, iryna, sv, OLENA, MARTA, code } = t;
  const mani = sv['Манікюр з покриттям'], brows = sv['Оформлення брів'], pedi = sv['Педикюр'];
  let n = 0; const phone = () => '+38063' + String(5550000 + ++n), week = add(mon, 7 * 7);                    // далеко попереду, щоб не заважати іншим
  await q(`update businesses set max_advance_days=200 where id=$1`, [B]);
  let hour = 0; const slot = async () => { const h = hour++; return at(add(week, Math.floor(h / 8) * 7 + 1), `${String(9 + (h % 8)).padStart(2, '0')}:00`); };
  const sale = (p, u = OLENA) => rpc(u, 'sell_pass', { p_business_id: B, p: { key: uuid(), ...p } }), type = (p, u = OLENA) => rpc(u, 'save_pass_type', { p_business_id: B, p });
  const client = async (name = 'Абонентка ' + n) => (await rpc(OLENA, 'save_client', { p_business_id: B, p_client: { name, phone: phone() } })).id;
  // Візити напряму: ціни довільні, щоб рахувати руками
  const L = await one('select id from locations where business_id=$1', [B]);
  const visit = async (cl, prices, o = {}) => {
    const v = await one(`insert into visits (business_id,location_id,client_id,client_name,status,source,starts_at,ends_at,total,currency) values ($1,$2,$3,'Тест',$4,'staff',$5::timestamptz,$5::timestamptz+interval '1 hour',$6,'UAH') returning id`, [B, L, cl, o.status || 'confirmed', o.start || await slot(), prices.reduce((a, x) => a + x[1], 0)]);
    for (const [i, [s, p]] of prices.entries()) await q(`insert into visit_items (business_id,visit_id,pos,service_id,service_name,price,duration_min,starts_at,ends_at) select $1,$2,$3,$4,s.name,$5,60,v.starts_at,v.ends_at from visits v, services s where v.id=$2 and s.id=$4`, [B, v, i + 1, s.id, p]);
    return v;
  };
  const get = (v, u = OLENA) => rpc(u, 'app_visit', { p_visit_id: v }), m = x => [x.total, x.discount, x.covered, x.paid], use = (v, a, u = OLENA) => rpc(u, 'use_pass', { p_visit_id: v, ...a }), disc = (v, a, u = OLENA) => rpc(u, 'set_visit_discount', { p_visit_id: v, ...a }), back = (v, id, u = OLENA) => rpc(u, 'return_pass', { p_visit_id: v, p_use_id: id });
  const pay = (v, p) => rpc(OLENA, 'set_visit_paid', { p_visit_id: v, p_paid: p }), pass = (id, u = OLENA) => rpc(u, 'app_pass', { p_pass_id: id });
  const whole = async name => eq(await q(`select v.id from visits v where v.business_id=$1 and (v.total+v.discount+v.covered <> (select sum(price) from visit_items i where i.visit_id=v.id) or v.covered <> coalesce((select sum(amount) from pass_uses u where u.visit_id=v.id),0) or v.total < v.prepaid)`, [B]), [], name);
  const recep = await newUser('recep13@test.ua'), alien = await newUser('alien13@test.ua'), MARIIA = await newUser('master13@test.ua');       // свій майстер: попередні тести могли змінити команду
  await q(`insert into users (id,name) values ($1,'Рецепція'),($2,'Чужа'),($3,'Майстер')`, [recep, alien, MARIIA]); await q(`delete from memberships where business_id=$1 and resource_id=$2`, [B, t.mariia]); await q(`insert into memberships (business_id,user_id,role,resource_id) values ($1,$2,'staff',$3)`, [B, MARIIA, t.mariia]); await q(`insert into memberships (business_id,user_id,role) values ($1,$2,'receptionist')`, [B, recep]);
  const other = (await rpc(alien, 'start_business', { p_name: 'Чужий салон', p_slug: 'chuzhyi-13', p_sphere: 'beauty', p_owner_name: 'Чужа', p_address: null, p_phone: null, p_owner_works: true })).business_id;

  await section('Абонементи: види і продаж', async () => {
    const id = (await type({ name: '10 манікюрів', visits: 10, service_ids: [mani.id], price: 4000, months: 3 })).id;
    await type({ id, price: 4200 }); let l = await rpc(recep, 'app_passes', { p_business_id: B, p_kind: 'visits' });
    eq([l.types, l.items, l.any], [[{ id, name: '10 манікюрів', visits: 10, service_ids: [mani.id], price: 4200, months: 3, active: true }], [], false], 'вид створено й змінено частково');
    for (const u of [recep, MARIIA, MARTA, alien]) await err(type({ name: 'x', visits: 1, price: 1 }, u), 'FORBIDDEN', 'види міняють лише власник і адміністратор');
    await err(type({ name: 'x', visits: 0, price: 1 }), 'BAD_INPUT', '0 відвідувань'); await err(type({ name: '', visits: 1, price: 1 }), 'BAD_INPUT', 'без назви');
    const foreign = (await rpc(alien, 'app_config', { p_business_id: other })).services[0].id; await err(type({ name: 'x', visits: 1, price: 1, service_ids: [foreign] }), 'UNKNOWN_SERVICE', 'послуга чужого бізнесу'); await err(rpc(alien, 'save_pass_type', { p_business_id: other, p: { id, price: 1 } }), 'NOT_FOUND', 'чужий вид');
    const cl = await client('Ніна Абонемент'), key = uuid(), a = { kind: 'visits', type_id: id, client_id: cl, price: 4000, date: today, note: 'готівка', key };
    const [s1, s2] = await Promise.all([sale(a, recep), sale(a, recep)]); eq(s1.id, s2.id, 'подвійне натискання: один продаж');
    const until = await one(`select ($1::date + interval '3 months')::date::text`, [today]);
    eq([s1.name, s1.visits, s1.left, s1.used, s1.price, s1.sold_on, s1.expires_on, s1.state, s1.client_name, s1.note, s1.code], ['10 манікюрів', 10, 10, 0, 4000, today, until, 'active', 'Ніна Абонемент', 'готівка', null], 'проданий абонемент');
    await type({ id, visits: 5, active: false }); eq((await pass(s1.id)).visits, 10, 'проданий не змінюється разом із видом'); await err(sale({ kind: 'visits', type_id: id, client_id: cl }), 'TYPE_ARCHIVED', 'архівний не продаємо'); await type({ id, visits: 10, active: true });
    const nw = await sale({ kind: 'visits', type_id: id, client: { name: 'Нова Людина', phone: '0635559999' }, date: add(today, -100) }); eq([nw.client_name, nw.client_phone, nw.state, nw.price], ['Нова Людина', '+380635559999', 'expired', 4200], 'новий клієнт, минула дата');
    await err(sale({ kind: 'visits', type_id: id }), 'BAD_INPUT', 'без клієнта'); await err(sale({ kind: 'visits', type_id: id, client_id: cl, date: add(today, 1) }), 'BAD_INPUT', 'продаж завтра'); await err(rpc(OLENA, 'sell_pass', { p_business_id: B, p: { ...a, key: null } }), 'BAD_INPUT', 'без ключа');
    for (const u of [MARIIA, MARTA, alien]) await err(sale({ kind: 'visits', type_id: id, client_id: cl }, u), 'FORBIDDEN', 'продає лише рецепція'); await err(rpc(null, 'sell_pass', { p_business_id: B, p: a }), '42501', 'гість');
    await err(rpc(alien, 'sell_pass', { p_business_id: other, p: { kind: 'visits', type_id: id, client: { name: 'x' }, key: uuid() } }), 'NOT_FOUND', 'чужий вид у продажу');
    await err(rpc(alien, 'sell_pass', { p_business_id: other, p: { kind: 'money', amount: 100, client_id: cl, key: uuid() } }), 'NOT_FOUND', 'чужий клієнт');
    for (const [k, args, want] of [[false, {}, 1], [true, {}, 1], [false, { p_query: 'ніна' }, 1], [false, { p_query: 'немає такої' }, 0], [true, { p_query: '063 555 99' }, 1]]) eq((await rpc(OLENA, 'app_passes', { p_business_id: B, p_kind: 'visits', p_done: k, ...args })).items.length, want, `список ${k} ${JSON.stringify(args)}`);
    for (const u of [MARIIA, MARTA, alien]) await err(rpc(u, 'app_passes', { p_business_id: B, p_kind: 'visits' }), 'FORBIDDEN', 'список лише для рецепції'); await err(pass(s1.id, alien), 'PASS_NOT_FOUND', 'чужий бізнес'); await err(pass(s1.id, MARIIA), 'FORBIDDEN', 'майстер');
    eq((await rpc(OLENA, 'app_client', { p_client_id: cl })).passes.map(x => [x.id, x.left]), [[s1.id, 10]], 'у картці клієнта');
    eq((await rpc(OLENA, 'cancel_pass', { p_pass_id: s1.id })).state, 'cancelled', 'продаж скасовано'); eq((await rpc(OLENA, 'app_client', { p_client_id: cl })).passes, [], 'і зник із картки'); eq((await rpc(OLENA, 'cancel_pass', { p_pass_id: s1.id, p_cancel: false })).state, 'active', 'і повернуто');
    await err(rpc(MARIIA, 'cancel_pass', { p_pass_id: s1.id }), 'FORBIDDEN', 'майстер не скасує'); await err(rpc(alien, 'cancel_pass', { p_pass_id: s1.id }), 'PASS_NOT_FOUND', 'чужий не скасує');
  });

  await section('Знижка, абонемент, сертифікат: рахунок', async () => {
    const id = (await type({ name: 'Два манікюри', visits: 2, service_ids: [mani.id], price: 900 })).id, cl = await client(), p = await sale({ kind: 'visits', type_id: id, client_id: cl });
    // 1000 = манікюр 400 + брови 600. Знижка 10% = 100. Манікюр зі знижкою 360, брови 540. Сертифікат 500 → до сплати 40
    const v = await visit(cl, [[mani, 400], [brows, 600]]); let x = await get(v);
    eq(x.passes, { rate: null, uses: [], no: [], fit: [{ pass_id: p.id, kind: 'visits', name: 'Два манікюри', code: null, item_id: x.items[0].item_id, service: mani.name, amount: 400, left: 1 }] }, 'пропонуємо абонемент');
    x = await disc(v, { p_percent: 10 }); eq([m(x), x.passes.rate, x.passes.fit[0].amount], [[900, 100, 0, false], 10, 360], '10%');
    const it = x.passes.fit[0].item_id; x = await use(v, { p_pass_id: p.id, p_item_id: it }); eq([m(x), x.passes.uses.map(u => [u.amount, u.left, u.service]), x.passes.fit], [[540, 100, 360, false], [[360, 1, mani.name]], []], 'абонемент закрив манікюр');
    x = await use(v, { p_pass_id: p.id, p_item_id: it }); eq([m(x), x.passes.uses.length], [[540, 100, 360, false], 1], 'повтор нічого не змінює'); await err(use(v, { p_pass_id: p.id, p_item_id: x.items[1].item_id }), 'PASS_OTHER_SERVICE', 'брови цим не закрити');
    const c = await sale({ kind: 'money', amount: 500, for_name: 'Мама' }, recep); ok(/^[ACDEFGHJKMNPRTUWXY34679]{4}-[ACDEFGHJKMNPRTUWXY34679]{4}$/.test(c.code), 'код', c.code); eq([c.price, c.left, c.for_name, c.expires_on], [500, 500, 'Мама', null], 'сертифікат');
    x = await use(v, { p_code: ' ' + c.code.toLowerCase().replace('-', ' ') + ' ' }); eq([m(x), x.passes.uses[1].left], [[40, 100, 860, false], 0], 'сертифікат закрив 500');
    eq(await one(`select internal.norm_code($1)`, ['асен кмрт']), 'ACEH-KMPT', 'код українською розкладкою');
    x = await disc(v, { p_percent: 20 }); eq([m(x), x.passes.uses.map(u => u.amount), x.passes.uses[1].left], [[0, 200, 800, true], [320, 480], 20], '20%: манікюр 320, сертифікат 480, 20 вернулося, оплачено');
    x = await back(v, x.passes.uses[0].id); eq([m(x), (await pass(p.id)).left], [[300, 200, 500, false], 2], 'без абонемента: сертифікат бере 500 з 800');
    x = await disc(v, {}); eq([m(x), x.passes.rate], [[500, 0, 500, false], null], 'знижку прибрано'); x = await disc(v, { p_amount: 700 }); eq(m(x), [0, 700, 300, true], 'сумою 700: сертифікат 300');
    await err(disc(v, { p_amount: 1001 }), 'DISCOUNT_TOO_BIG', 'більша за ціну'); await err(disc(v, { p_amount: 5, p_percent: 5 }), 'BAD_INPUT', 'і те, і те'); await err(disc(v, { p_percent: 101 }), 'BAD_INPUT', '101%');
    x = await disc(v, { p_percent: 100 }); eq([m(x), x.passes.uses], [[0, 1000, 0, true], []], '100%: сертифікат не витрачено'); eq((await pass(c.id)).left, 500, 'і він цілий'); x = await disc(v, { p_percent: 0 }); eq(m(x), [1000, 0, 0, false], 'усе як було');
    // Округлення: 333 + 333 + 334 = 1000 зі знижкою 15% = 850; рядки 283, 283, 284
    const id3 = (await type({ name: 'Будь-що', visits: 3, price: 900 })).id, p3 = await sale({ kind: 'visits', type_id: id3, client_id: cl }), v3 = await visit(cl, [[mani, 333], [brows, 333], [pedi, 334]]); await disc(v3, { p_percent: 15 });
    for (let k = 0; k < 3; k++) { const f = (await get(v3)).passes.fit.find(y => y.pass_id === p3.id); x = await use(v3, { p_pass_id: f.pass_id, p_item_id: f.item_id }); } eq([m(x), x.passes.uses.map(u => u.amount), (await pass(p3.id)).state], [[0, 150, 850, true], [283, 283, 284], 'used'], 'копійки не губляться');
    await whole('сума сходиться в усіх візитах');
  });

  await section('Оплата, передоплата, скасування, неприхід', async () => {
    const id = (await type({ name: 'Пʼять', visits: 5, price: 900 })).id, cl = await client(), p = await sale({ kind: 'visits', type_id: id, client_id: cl }), c = await sale({ kind: 'money', amount: 300 }), left = async () => [(await pass(p.id)).left, (await pass(c.id)).left];
    let v = await visit(cl, [[mani, 500]]), x = await use(v, { p_code: c.code }); eq(m(x), [200, 0, 300, false], 'частково'); await pay(v, true);
    for (const [f, name] of [[() => back(v, x.passes.uses[0].id), 'повернення'], [() => disc(v, { p_percent: 5 }), 'знижка'], [() => use(v, { p_pass_id: p.id }), 'абонемент']]) await err(f(), 'VISIT_PAID', `після оплати грошима: ${name}`);
    await pay(v, false); x = await use(v, { p_pass_id: p.id }); eq([m(x), await left()], [[0, 0, 500, true], [4, 300]], 'абонемент витіснив сертифікат'); await err(use(v, { p_code: c.code }), 'NOTHING_TO_PAY', 'уже все закрито');
    await err(rpc(OLENA, 'cancel_pass', { p_pass_id: p.id }), 'PASS_USED', 'використаний продаж не скасувати');
    await rpc(OLENA, 'set_visit_status', { p_visit_id: v, p_status: 'no_show' }); eq([m(await get(v)), await left()], [[0, 0, 500, true], [4, 300]], 'не прийшов: списано'); x = await back(v, (await get(v)).passes.uses[0].id); eq([m(x), await left()], [[500, 0, 0, false], [5, 300]], 'але можна повернути');
    await rpc(OLENA, 'set_visit_status', { p_visit_id: v, p_status: 'confirmed' }); await disc(v, { p_percent: 10 }); await use(v, { p_pass_id: p.id }); await rpc(OLENA, 'cancel_booking', { p_visit_id: v }); eq([m(await get(v)), await left()], [[450, 50, 0, false], [5, 300]], 'скасовано: відвідування повернулося'); await err(use(v, { p_pass_id: p.id }), 'WRONG_STATUS', 'на скасований не списати');
    // Скасував сам клієнт за посиланням
    const b = await book(B, { service_id: brows.id, staff_ids: [olena] }, await at(add(week, 3), '16:00'), { name: 'Сама', phone: phone() }), bc = await sale({ kind: 'money', amount: 1000 }); x = await use(b.visit_id, { p_code: bc.code }); eq(m(x), [0, 0, 450, true], 'онлайн-запис закрито');
    const g = await rpc(null, 'get_visit_money', { p_visit_id: b.visit_id, p_token: b.manage_token }); eq([g.total, g.covered, g.uses], [0, 450, [{ kind: 'money', name: 'Подарунковий сертифікат', amount: 450, left: 550 }]], 'клієнт бачить, чим закрито'); await err(rpc(null, 'get_visit_money', { p_visit_id: b.visit_id, p_token: 'x' }), 'NOT_FOUND', 'без посилання ні');
    await rpc(null, 'cancel_booking', { p_visit_id: b.visit_id, p_token: b.manage_token }); eq((await pass(bc.id)).left, 1000, 'клієнт скасував: гроші на сертифікаті');
    // Передоплата 300 із 1000: абонемент закриває лише 700, знижка не лізе у внесене
    v = await visit(cl, [[mani, 1000]]); await q('update visits set prepaid=300 where id=$1', [v]); x = await get(v); eq(x.passes.fit.map(f => f.amount), [700, 700].slice(0, x.passes.fit.length), 'пропонуємо 700');
    x = await use(v, { p_pass_id: p.id }); eq(m(x), [300, 0, 700, true], 'передоплата 300 + абонемент 700'); x = await back(v, x.passes.uses[0].id); eq(m(x), [1000, 0, 0, false], 'назад'); x = await disc(v, { p_percent: 80 }); eq(m(x), [300, 700, 0, true], '80% зупиняється на внесеному'); await err(disc(v, { p_amount: 701 }), 'DISCOUNT_TOO_BIG', 'сумою теж');
    await q(`update visits set pay_until=now()+interval '10 minutes' where id=$1`, [v]); await err(disc(v, { p_percent: 5 }), 'WAITS_PREPAY', 'поки чекаємо на передоплату, суму не міняємо'); eq((await get(v)).passes.fit, [], 'і не пропонуємо');
    // Перенесення й інший майстер суму не чіпають
    const r = await rpc(OLENA, 'staff_create', { p_business_id: B, p_client: { id: cl }, p_items: [{ service_id: mani.id, staff_ids: [olena] }], p_start: await at(add(week, 4), '10:00') }); await disc(r.visit_id, { p_percent: 10 }); x = await use(r.visit_id, { p_code: c.code }); eq(m(x), [375, 75, 300, false], '750: −75, −300');
    await rpc(OLENA, 'reschedule_booking', { p_visit_id: r.visit_id, p_new_start: await at(add(week, 4), '15:00') }); await rpc(OLENA, 'reassign_booking', { p_visit_id: r.visit_id, p_from_resource: olena, p_to_resource: iryna }); eq(m(await get(r.visit_id)), [375, 75, 300, false], 'перенесли й передали: те саме');
    await whole('сума сходиться');
  });

  await section('Відмови, права, сторонні', async () => {
    const id = (await type({ name: 'Манік', visits: 1, service_ids: [mani.id], price: 100, months: 1 })).id, a = await client(), b = await client(), p = await sale({ kind: 'visits', type_id: id, client_id: a, date: add(today, -20) });
    const near = await at(add(today, 1), '07:00'), v = await visit(a, [[mani, 500]], { start: near }), far = await visit(a, [[mani, 500]]), br = await visit(a, [[brows, 500]], { start: near }), vb = await visit(b, [[mani, 500]], { start: near });
    await err(use(far, { p_pass_id: p.id }), 'PASS_EXPIRED', 'візит після останнього дня'); eq((await get(far)).passes.no.map(x => x.why), ['expired'], 'і пояснюємо'); await err(use(br, { p_pass_id: p.id }), 'PASS_OTHER_SERVICE', 'інша послуга'); eq((await get(br)).passes.no.map(x => x.why), ['service'], 'пояснення'); await err(use(vb, { p_pass_id: p.id }), 'PASS_OTHER_CLIENT', 'чужий абонемент');
    await err(use(v, { p_code: 'AAAA-AAAA' }), 'PASS_NOT_FOUND', 'немає такого коду'); await err(use(v, { p_code: '' }), 'PASS_NOT_FOUND', 'порожній код'); await err(use(v, {}), 'BAD_INPUT', 'нічого');
    for (const [u, w] of [[MARIIA, 'FORBIDDEN'], [alien, 'NOT_FOUND'], [MARTA, 'NOT_FOUND']]) { await err(use(v, { p_pass_id: p.id }, u), w, 'списати'); await err(disc(v, { p_percent: 5 }, u), w, 'знижка'); await err(back(v, 1, u), w, 'повернути'); await err(rpc(u, 'set_client_discount', { p_client_id: a, p_percent: 5 }), w, 'постійна знижка'); }
    for (const f of ['use_pass', 'set_visit_discount', 'return_pass']) await err(rpc(null, f, { p_visit_id: v }), ['42501', '42883'], 'гість ' + f);
    const oc = await rpc(alien, 'sell_pass', { p_business_id: other, p: { kind: 'money', amount: 500, key: uuid() } }); await err(use(v, { p_code: oc.code }), 'PASS_NOT_FOUND', 'сертифікат іншого бізнесу'); await err(use(v, { p_pass_id: oc.id }), 'PASS_NOT_FOUND', 'і за id');
    const cc = await sale({ kind: 'money', amount: 500 }); await rpc(OLENA, 'cancel_pass', { p_pass_id: cc.id }); await err(use(v, { p_code: cc.code }), 'PASS_CANCELLED', 'скасований сертифікат');
    await use(v, { p_pass_id: p.id }); const u1 = (await get(v)).passes.uses[0].id; await back(vb, u1); eq((await pass(p.id)).left, 0, 'через інший візит не повернути'); const v2 = await visit(a, [[mani, 500]], { start: near }); await err(use(v2, { p_pass_id: p.id }), 'PASS_EMPTY', 'закінчився');
    // Майстер бачить, чим закрито, але без кодів і кнопок
    const st = await rpc(OLENA, 'staff_create', { p_business_id: B, p_client: { id: b }, p_items: [{ service_id: brows.id, staff_ids: [t.mariia] }], p_start: await at(add(week, 5), '10:00') }), gc = await sale({ kind: 'money', amount: 100, client_id: b }); await use(st.visit_id, { p_code: gc.code });
    const mv = await get(st.visit_id, MARIIA); eq([mv.passes.uses.map(x => [x.amount, x.code, x.pass_id]), mv.passes.fit], [[[100, null, null]], []], 'майстер бачить лише суми');
    eq(await one(`select count(*)::int from information_schema.role_table_grants where table_name in ('pass_types','passes','pass_uses') and grantee in ('anon','authenticated','PUBLIC')`), 0, 'таблиці закриті');
  });

  await section('Одночасні списання', async () => {
    const id = (await type({ name: 'Один', visits: 1, price: 100 })).id, cl = await client(), p = await sale({ kind: 'visits', type_id: id, client_id: cl }), vs = []; for (let k = 0; k < 6; k++) vs.push(await visit(cl, [[mani, 500]]));
    let r = await Promise.all(vs.map(v => use(v, { p_pass_id: p.id }).then(() => 'ok', code))); eq(r.sort(), ['PASS_EMPTY', 'PASS_EMPTY', 'PASS_EMPTY', 'PASS_EMPTY', 'PASS_EMPTY', 'ok'], 'останнє відвідування з шести пристроїв');
    const c = await sale({ kind: 'money', amount: 1200 }), ws = []; for (let k = 0; k < 5; k++) ws.push(await visit(cl, [[mani, 500]])); r = await Promise.all(ws.map(v => use(v, { p_code: c.code }).then(x => x.covered, code))); eq([r.filter(x => x === 500).length, r.filter(x => x === 200).length, r.filter(x => x === 'PASS_EMPTY').length], [2, 1, 2], '1200 = 500 + 500 + 200');
    const d = await sale({ kind: 'money', amount: 500 }), w = await visit(cl, [[mani, 500]]); r = await Promise.all([1, 2, 3, 4].map(() => use(w, { p_code: d.code }).then(x => x.covered, code))); eq([r, (await pass(d.id)).uses.length], [[500, 500, 500, 500], 1], 'чотири натискання = одне списання');
    // Скасування продажу проти списання: перемагає хтось один
    for (let k = 0; k < 6; k++) { const e = await sale({ kind: 'money', amount: 500 }), z = await visit(cl, [[mani, 500]]), [a, b] = await Promise.all([use(z, { p_code: e.code }).then(() => 'ok', code), rpc(OLENA, 'cancel_pass', { p_pass_id: e.id }).then(() => 'ok', code)]); ok((a === 'ok') !== (b === 'ok'), 'або списали, або скасували', a + ' ' + b); }
    // Зустрічні візити з двома сертифікатами не зчіплюються
    const s1 = await sale({ kind: 'money', amount: 5000 }), s2 = await sale({ kind: 'money', amount: 5000 }), p1 = await visit(cl, [[mani, 9000]]), p2 = await visit(cl, [[mani, 9000]]); r = await Promise.all([[p1, s1, s2], [p2, s2, s1]].flatMap(([v, a, b]) => [use(v, { p_code: a.code }), use(v, { p_code: b.code })]).map(x => x.then(() => 'ok', code))); ok(r.every(x => x === 'ok' || x === 'PASS_EMPTY'), 'без взаємного блокування', r.join());
    eq(await q(`select p.id from passes p where p.business_id=$1 and internal.pass_used(p.id) > coalesce(p.visits,p.amount)`, [B]), [], 'ніхто не пішов у мінус'); await whole('і суми сходяться');
  });

  await section('Постійна знижка клієнта', async () => {
    const ph = phone(), cl = (await rpc(OLENA, 'save_client', { p_business_id: B, p_client: { name: 'Постійна', phone: ph } })).id, old = await rpc(OLENA, 'staff_create', { p_business_id: B, p_client: { id: cl }, p_items: [{ service_id: brows.id, staff_ids: [olena] }], p_start: await at(add(week, 2), '09:00') });
    await rpc(recep, 'set_client_discount', { p_client_id: cl, p_percent: 15 }); eq((await rpc(OLENA, 'app_client', { p_client_id: cl })).discount_pct, 15, 'збережено'); eq((await get(old.visit_id)).total, 450, 'старий запис не змінився');
    const s = await rpc(OLENA, 'staff_create', { p_business_id: B, p_client: { id: cl }, p_items: [{ service_id: brows.id, staff_ids: [olena] }], p_start: await at(add(week, 2), '11:00') }); eq([s.total, s.discount, (await get(s.visit_id)).passes.rate], [382, 68, 15], '450 − 15% = 67,5 → 68');
    // Незнайомець вписав чужий телефон: до запису ціна звичайна, звірка ціни не ламається
    const start = await at(add(week, 2), '16:00'), slot = (await rpc(null, 'get_free_slots', { p_business_id: B, p_items: [{ service_id: brows.id, staff_ids: [olena] }], p_from: add(week, 2), p_to: add(week, 2) })).find(x => new Date(x.starts_at).getTime() === new Date(start).getTime()); eq(slot.total, 450, 'у слотах повна ціна');
    await err(book(B, { service_id: brows.id, staff_ids: [olena] }, start, { name: 'Хтось', phone: ph }, { args: { p_expected_total: 382 } }), 'PRICE_CHANGED', 'вгадати знижку через звірку не вийде: порівнюємо з повною'); const o = await book(B, { service_id: brows.id, staff_ids: [olena] }, start, { name: 'Хтось', phone: ph }, { args: { p_expected_total: 450 } }); eq([o.total, o.discount], [382, 68], 'онлайн-запис теж зі знижкою');
    await rpc(OLENA, 'set_client_discount', { p_client_id: cl, p_percent: 100 }); const f = await rpc(OLENA, 'staff_create', { p_business_id: B, p_client: { id: cl }, p_items: [{ service_id: brows.id, staff_ids: [olena] }], p_start: await at(add(week, 2), '14:00') }); eq(m(await get(f.visit_id)), [0, 450, 0, true], '100%: платити нічого'); eq(m(await disc(f.visit_id, {})), [450, 0, 0, false], 'і назад');
    for (const x of [-1, 101, null]) await err(rpc(OLENA, 'set_client_discount', { p_client_id: cl, p_percent: x }), 'BAD_INPUT', 'межі ' + x); await whole('суми сходяться');
  });
};
