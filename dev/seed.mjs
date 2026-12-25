// Демо-дані «Студія Лілея» з BRIEF.md навколо сьогоднішньої дати.
import { randomUUID } from 'node:crypto';
export const OLENA = '00000000-0000-4000-8000-000000000001', MARTA = '00000000-0000-4000-8000-000000000002', MARIIA = '00000000-0000-4000-8000-000000000003';

export async function seed(pool, { visits = true } = {}) {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), one = async (s, p) => Object.values((await q(s, p))[0] || {})[0];
  const as = async (uid, fn, a) => {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [uid ? 'authenticated' : 'anon', uid ? JSON.stringify({ sub: uid, role: 'authenticated' }) : '{}']);
      const k = Object.keys(a), r = await c.query(`select public.${fn}(${k.map((x, i) => `p_${x} => $${i + 1}`)}) x`, Object.values(a).map(v => v && typeof v === 'object' ? JSON.stringify(v) : v));
      await c.query('commit'); return r.rows[0].x;
    } catch (e) { await c.query('rollback'); e.message = `${fn}: ${e.message}`; throw e; } finally { c.release(); }
  };
  await q(`insert into auth.users (id, email) values ($1,'olena@test.ua'),($2,'marta@test.ua'),($3,'mariia@test.ua')`, [OLENA, MARTA, MARIIA]);
  const { business_id: B, location_id: L } = await as(OLENA, 'create_business', { name: 'Студія Лілея', slug: 'studiia-lileia', owner_name: 'Олена Гнатюк' });
  await q(`update businesses set status='active' where id=$1`, [B]);        // без денного ліміту пробного тарифу
  await q(`update locations set address='вул. Лесі Українки 24, Луцьк' where id=$1`, [L]);
  if (await one(`select count(*)::int from information_schema.columns where table_schema='public' and table_name='businesses' and column_name in ('sphere','phone')`) === 2)
    await q(`update businesses set sphere='beauty', phone='+380671112233' where id=$1`, [B]);

  const lv = []; for (const [i, n] of ['Початківець', 'Майстер', 'Топ-майстер'].entries()) lv.push(await one('insert into staff_levels (business_id,name,sort) values ($1,$2,$3) returning id', [B, n, i]));
  const st = []; for (const [i, [n, l]] of [['Олена Гнатюк', 2], ['Марія Левчук', 1], ['Ірина Савчук', 0]].entries()) st.push(await one(`insert into resources (business_id,location_id,kind,name,level_id,sort) values ($1,$2,'staff',$3,$4,$5) returning id`, [B, L, n, lv[l], i]));
  const rm = []; for (const i of [0, 1, 2]) rm.push(await one(`insert into resources (business_id,location_id,kind,name,sort) values ($1,$2,'room',$3,$4) returning id`, [B, L, 'Кабінет ' + (i + 1), i]));
  await q(`update memberships set resource_id=$2 where business_id=$1`, [B, st[0]]);
  await q(`insert into users (id,name) values ($1,'Марія Левчук')`, [MARIIA]);
  await q(`insert into memberships (business_id,user_id,role,resource_id,can_edit_schedule) values ($1,$2,'staff',$3,true)`, [B, MARIIA, st[1]]);
  const sv = [];
  for (const [n, m, p] of [['Манікюр з покриттям', 90, [450, 600, 750]], ['Манікюр з дизайном', 120, [600, 780, 950]], ['Педикюр', 90, [550, 700, 850]], ['Оформлення брів', 60, [300, 380, 450]]]) {
    const s = await one('insert into services (business_id,name,price,buffer_after_min) values ($1,$2,$3,0) returning id', [B, n, p[0]]); sv.push(s);
    await q('insert into service_segments (business_id,service_id,pos,minutes) values ($1,$2,0,$3)', [B, s, m]);
    for (const i of [0, 1, 2]) await q('insert into service_levels values ($1,$2,$3,$4,null)', [B, s, lv[i], p[i]]);
    for (const r of st) await q('insert into service_staff (business_id,service_id,resource_id) values ($1,$2,$3)', [B, s, r]);
    await q(`insert into service_resource_requirements (business_id,service_id,kind) values ($1,$2,'staff')`, [B, s]);
    const rq = await one(`insert into service_resource_requirements (business_id,service_id,kind,sort) values ($1,$2,'room',1) returning id`, [B, s]);
    for (const r of rm) await q('insert into requirement_resources values ($1,$2,$3)', [B, rq, r]);
  }
  const week = { 1: ['09:00', '19:00'], 2: ['09:00', '19:00'], 3: ['09:00', '19:00'], 4: ['10:00', '19:00'], 5: ['09:00', '18:00'], 6: ['10:00', '16:00'] };
  const wh = (r, d, a, b) => q('insert into working_hours (business_id,location_id,resource_id,weekday,start_time,end_time) values ($1,$2,$3,$4,$5,$6)', [B, L, r, d, a, b]);
  for (const [d, [a, b]] of Object.entries(week)) { await wh(null, d, a, b); for (const [i, [x, y]] of [['13:00', '14:00'], ['14:00', '15:00'], ['13:00', '14:00']].entries()) { await wh(st[i], d, a, x); await wh(st[i], d, y, b); } }
  if (!visits) return { business_id: B, staff: st, rooms: rm, services: sv, levels: lv };

  // [день відносно сьогодні, майстер, година, клієнт, послуга, стан, оплачено, онлайн]
  const V = [
    [0, 0, '09:00', 'Наталія Бойко', 0, 'completed', 1], [0, 0, '11:00', 'Софія Коваль', 3, 'completed', 1], [0, 0, '14:00', 'Дарина Мельник', 1, 0, 0, 1], [0, 0, '16:30', 'Оксана Рудь', 3],
    [0, 1, '10:00', 'Катерина Лис', 2, 'completed', 1], [0, 1, '12:00', 'Юлія Ткач', 0, 0, 1], [0, 1, '15:00', 'Аліна Панчук', 0, 'cancel_requested', 0, 1],
    [0, 2, '09:30', 'Вікторія Гай', 0, 'completed', 1], [0, 2, '15:30', 'Марта Гук', 0, 0, 0, 1],
    [-1, 0, '10:00', 'Тетяна Савчук', 1, 'completed', 1], [-1, 1, '11:00', 'Наталія Бойко', 2, 'completed', 1], [-1, 2, '14:30', 'Христина Дуб', 3, 'no_show'],
    [-2, 0, '10:00', 'Лілія Марчук', 0, 'completed', 1], [-2, 1, '16:00', 'Софія Коваль', 0, 'completed'], [-4, 2, '10:30', 'Марта Гук', 0, 'completed', 1], [-7, 0, '10:00', 'Дарина Мельник', 1, 'completed', 1],
    [1, 0, '10:00', 'Ольга Кравчук', 0, 0, 0, 1], [1, 1, '10:30', 'Іванна Поліщук', 3, 0, 0, 1], [1, 2, '11:00', 'Вікторія Гай', 2],
    [3, 0, '09:30', 'Наталія Бойко', 1, 0, 0, 1], [3, 1, '16:00', 'Катерина Лис', 0], [3, 2, '15:00', 'Юлія Ткач', 3, 0, 0, 1],
    [4, 0, '15:00', 'Тетяна Савчук', 2], [5, 1, '11:00', 'Соломія Олександрівна Перебийніс-Кропивницька', 1, 0, 0, 1], [7, 0, '11:00', 'Софія Коваль', 3], [10, 2, '10:00', 'Аліна Панчук', 0, 0, 0, 1],
  ];
  const phones = {}, sunday = o => q(`select extract(isodow from (now() at time zone 'Europe/Kyiv')::date + $1::int) = 7 s`, [o]).then(r => r[0].s);
  const hasPaid = await one(`select count(*)::int from information_schema.columns where table_schema='public' and table_name='visits' and column_name='paid_at'`);
  let n = 0;
  for (let [o, m, h, name, s, status, paid, online] of V) {
    if (o && await sunday(o)) o += o < 0 ? -1 : 1;
    const start = await one(`select (((now() at time zone 'Europe/Kyiv')::date + $1::int) + $2::time) at time zone 'Europe/Kyiv'`, [o, h]);
    phones[name] ||= '+38067' + String(1234567 + Object.keys(phones).length * 13579);
    const client = { name, phone: phones[name] }, items = [{ service_id: sv[s], staff_ids: [st[m]], resource_ids: [rm[m]] }];
    let v = online && await as(null, 'create_booking', { business_id: B, client, items, start, idempotency_key: randomUUID(), comment: n % 3 ? null : 'Буду з дитиною, якщо можна' }).catch(() => null);   // замало часу до початку: впише майстер
    v ||= await as(OLENA, 'staff_create', { business_id: B, client, items, start, allow_outside_hours: true });
    if (status === 'cancel_requested') await q(`update visits set status='cancel_requested', cancel_reason='Захворіла', source='online', version=version+1 where id=$1`, [v.visit_id]);
    else if (status) await as(OLENA, 'set_visit_status', { visit_id: v.visit_id, status });
    if (paid && hasPaid) await q('update visits set paid_at=starts_at where id=$1', [v.visit_id]);
    n++;
  }
  const at = (o, h) => one(`select (((now() at time zone 'Europe/Kyiv')::date + $1::int) + $2::time) at time zone 'Europe/Kyiv'`, [o, h]);
  await as(OLENA, 'add_timeoff', { resource_id: st[2], from: await at(0, '12:00'), to: await at(0, '13:00'), kind: 'block', reason: 'Навчання' });
  await as(OLENA, 'add_timeoff', { resource_id: st[1], from: await at(14, '00:00'), to: await at(17, '00:00'), kind: 'timeoff', reason: 'Відпустка' });
  await as(OLENA, 'invite_staff', { business_id: B, name: 'Софія Мельник', role: 'staff', level_id: lv[0] });
  return `Демо: /?b=studiia-lileia, ${n} записів. Код для всіх 123456: olena@test.ua (власниця), mariia@test.ua (майстер, бачить лише своє), marta@test.ua (без бізнесу)`;
}
