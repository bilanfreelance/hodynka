// 2.1 (025): невидима перевірка, хвиля записів, свій заробіток, мова листа.
import { createHash } from 'node:crypto';
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add, setHdr } = t;
  const at = (d, h) => one(`select to_char(($1::timestamp at time zone 'Europe/Kyiv') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')`, [`${d} ${h}`]);
  const D = n => add(today, 10 + n), solve = ({ t: x, bits }) => { for (let n = 0; ; n++) { const h = createHash('sha256').update(x + '.' + n).digest(); if (h.readUInt32BE(0) >>> (32 - bits) === 0) return x + '.' + n; } };
  let U, B, S, T, ph = 0; const net = async (ip, f) => { setHdr({ 'cf-connecting-ip': ip }); try { return await f(); } finally { setHdr({}); } }, guest = o => ({ name: 'Л ' + ++ph, phone: '+38050' + String(5550000 + ph), ...o });
  const book = async (human, o = {}) => rpc(o.uid || null, 'create_booking', { p_business_id: B, p_client: guest({ human, ...o.client }), p_items: [{ service_id: S }], p_start: await at(D(o.d || Math.floor(ph / 8)), `${String(9 + ph % 8).padStart(2, '0')}:00`), p_idempotency_key: o.key || uuid() }), task = () => rpc(null, 'human_task', { p_business_id: B });
  await section('2.1 захист: невидима перевірка', async () => {
    U = await newUser('zahyst@test.ua'); B = (await rpc(U, 'start_business', { p_name: 'Захист', p_slug: 'zahyst-studio', p_sphere: 'rooms', p_units: [{ kind: 'hall' }] })).business_id; await q(`update businesses set status='active', contact_required='any', min_notice_min=0 where id=$1`, [B]);
    const u = (await rpc(U, 'app_config', { p_business_id: B })).business.units[0]; S = u.service_id; T = u; await rpc(U, 'save_hours', { p_business_id: B, p_resource_id: null, p_week: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, [['08:00', '20:00']]])) });
    await net('10.0.0.1', async () => {
      await err(book(), 'HUMAN', 'без розвʼязку'); await err(book('15.1.2.3.4'), 'HUMAN', 'вигаданий'); const x = await task(), p = solve(x), v = await book(p, { client: { email: 'en@test.ua', lang: 'en' } }); ok(v.visit_id, 'з розвʼязком записався'); await err(book(p), 'HUMAN', 'той самий розвʼязок удруге'); await err(book(x.t + '.x'), 'HUMAN', 'не розвʼязок');
      eq(await one('select lang from internal.mail where visit_id=$1', [v.visit_id]), 'en', 'мова листа'); const other = await rpc(null, 'human_task', { p_business_id: uuid() }); await err(book(solve(other)), 'HUMAN', 'завдання іншого закладу');
      const key = uuid(), y = solve(await task()), body = { p_business_id: B, p_client: guest({ human: y }), p_items: [{ service_id: S }], p_start: await at(D(5), '19:00'), p_idempotency_key: key }; const a = await rpc(null, 'create_booking', body), b = await rpc(null, 'create_booking', body); eq(a.visit_id, b.visit_id, 'повтор через обрив звʼязку проходить');
    });
  });
  await section('2.1 захист: хвиля записів', async () => {
    const pub = () => rpc(null, 'get_public_business', { p_slug: 'zahyst-studio' }), cf = async () => (await rpc(U, 'app_config', { p_business_id: B })).business; eq([(await pub()).verify, (await cf()).flood], [false, false], 'спокійно'); const made = []; for (let i = 0; i < 13; i++) made.push(await net('10.0.1.' + (i >> 2), async () => book(solve(await task()))));
    eq([(await pub()).verify, (await cf()).flood], [true, true], 'пʼятнадцятий за годину: сторінка просить код'); eq((await q(`select title, go from internal.events where business_id=$1`, [B])), [{ title: 'Незвично багато записів', go: 'flood' }], 'власник дізнався один раз');
    await net('10.0.2.1', async () => { const x = await task(); eq(x.bits, 18, 'складніше завдання'); await err(book(solve(x)), 'VERIFY_REQUIRED', 'без пошти вже ні'); const P = await newUser('real@test.ua'); await rpc(P, 'register_customer', { p_name: 'Справжня', p_phone: '+380505559999' }); ok((await book(solve(await task()), { uid: P })).visit_id, 'з підтвердженою поштою так'); });
    const l = await rpc(U, 'app_flood', { p_business_id: B }); eq([l.on, l.list.length], [true, 15], 'підозрілі без підтвердженої'); eq((await rpc(U, 'flood_cancel', { p_business_id: B, p_ids: made.slice(0, 10).map(v => v.visit_id) })).cancelled, 10, 'скасували разом'); eq((await rpc(U, 'app_flood', { p_business_id: B })).list.length, 5, 'решта лишилась');
    await err(rpc(null, 'app_flood', { p_business_id: B }), ['42501', 'FORBIDDEN'], 'не для гостей'); await rpc(U, 'flood_ok', { p_business_id: B }); eq((await pub()).verify, false, '«це справжні»: код більше не просимо'); ph += 8; ok((await net('10.0.3.1', async () => book(solve(await task())))).visit_id, 'і знову без коду');
  });
  await section('2.1 свій заробіток', async () => {
    const me = await one(`select user_id from memberships where business_id=$1 and role='staff' and resource_id is not null limit 1`, [t.B]), r = await rpc(me, 'my_pay', { p_business_id: t.B }); eq([r.months.length, Object.keys(r.months[0]).includes('due')], [3, true], 'три місяці'); ok(!JSON.stringify(r).includes('Олена'), 'лише своє'); await err(rpc(U, 'my_pay', { p_business_id: t.B }), 'FORBIDDEN', 'сторонній ні');
  });
};
