// 2.1: перетягування запису, змішаний заклад (оренда й майстер разом), листи англійською і про курс.
import { letter } from '../../supabase/functions/notify/letter.js';
export default async t => {
  const { section, ok, eq, err, rpc, q, one, newUser, uuid, today, add, wd, service } = t;
  const at = (d, h) => one(`select to_char(($1::timestamp at time zone 'Europe/Kyiv') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')`, [`${d} ${h}`]);
  const M = add(today, 15 - wd(today)), D = n => add(M, n); let ph = 0; const guest = (o = {}) => ({ name: 'Гість ' + ++ph, phone: '+38063' + String(5550000 + ph), ...o });
  let U, B, T1, T2, mas, sauna, cabin;
  const book = async (items, d, h, o = {}) => rpc(null, 'create_booking', { p_business_id: B, p_client: guest(o), p_items: items, p_start: await at(D(d), h), p_idempotency_key: uuid() }), free = async (items, d) => { const r = await rpc(null, 'get_free_slots', { p_business_id: B, p_items: items, p_from: D(d), p_to: D(d) }); return (Array.isArray(r) ? r : r.slots).map(s => s.local_start.slice(11)); };
  const drag = async (v, d, h, o = {}, u = U) => rpc(u, 'visit_drag', { p_visit_id: v.visit_id, p_new_start: await at(D(d), h), p_from: o.from || null, p_to: o.to || null, p_expected_version: o.version ?? null, p_allow_outside_hours: !!o.outside });

  await section('2.1 змішаний заклад: масаж у сауні', async () => {
    U = await newUser('mix@test.ua'); B = (await rpc(U, 'start_business', { p_name: 'Мікс', p_slug: 'mix-place', p_sphere: 'rooms', p_units: [{ kind: 'sauna' }, { kind: 'cabin' }] })).business_id;
    await q(`update businesses set status='active', contact_required='any', min_notice_min=0, max_open_per_client=null, cancel_deadline_min=60, max_advance_days=90 where id=$1`, [B]); await rpc(U, 'save_hours', { p_business_id: B, p_resource_id: null, p_week: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(d => [d, [['09:00', '21:00']]])) });
    const us = (await rpc(U, 'app_config', { p_business_id: B })).business.units; sauna = us.find(u => u.kind === 'sauna'); cabin = us.find(u => u.kind === 'cabin'); ok(sauna && cabin, 'дві різні оренди');
    T1 = (await rpc(U, 'save_staff', { p_business_id: B, p: { name: 'Перша' } })).id; T2 = (await rpc(U, 'save_staff', { p_business_id: B, p: { name: 'Друга' } })).id;
    mas = (await rpc(U, 'save_service', { p_business_id: B, p: { name: 'Масаж у сауні', stay_alone: true, price: 700, duration_min: 60, staff: { [T1]: {}, [T2]: {} }, needs_staff: true, room_ids: [sauna.resource_id] } })).id;
    await book([{ service_id: mas }], 0, '12:00'); await err(book([{ service_id: sauna.service_id }], 0, '12:00'), 'SLOT_TAKEN', 'масаж зайняв сауну'); ok(!(await free([{ service_id: sauna.service_id }], 0)).includes('12:00'), 'і вільних годин сауни там немає');
    await book([{ service_id: sauna.service_id }], 0, '15:00'); await err(book([{ service_id: mas }], 0, '15:00'), 'SLOT_TAKEN', 'оренда закрила сауну для масажу'); ok(!(await free([{ service_id: mas }], 0)).includes('15:00'), 'і масажу там не пропонуємо');
    const race = await Promise.allSettled([...Array(6)].map((_, i) => book([{ service_id: i % 2 ? mas : sauna.service_id }], 1, '12:00'))); eq(race.filter(x => x.status === 'fulfilled').length, 1, 'гонка оренди з майстром: рівно один');
  });

  await section('2.1 перетягнути запис', async () => {
    const m = [{ service_id: mas, staff_ids: [T1] }], v = await book(m, 3, '10:00'), w = await book([{ service_id: mas, staff_ids: [T2] }], 3, '18:00');
    await err(drag(v, 3, '18:00'), 'SLOT_TAKEN', 'зайняте місце не приймає'); const a = await drag(v, 3, '13:00', { from: T1, to: T2 }); eq([a.local_start, a.items[0].resources.filter(r => r.kind === 'staff').map(r => r.id)], [`${D(3)}T13:00`, [T2]], 'час і майстер разом'); await err(drag(v, 3, '14:00', { version: v.version }), 'VERSION_CONFLICT', 'застаріла версія');
    // поміняти місцями в часі навіть тоді, коли кожен окремий крок зайнятий
    const x = await book(m, 4, '10:00'); await book([{ service_id: mas, staff_ids: [T2] }], 4, '12:00'); await rpc(U, 'save_service', { p_business_id: B, p: { id: mas, room_ids: [] } }).catch(() => {});
    eq((await drag(x, 4, '14:00', { from: T1, to: T2 })).local_start, `${D(4)}T14:00`, 'на інший час до іншого'); await err(drag(x, 4, '21:00'), 'OUTSIDE_HOURS', 'поза годинами спершу питаємо'); eq((await drag(x, 4, '21:00', { outside: true })).local_start, `${D(4)}T21:00`, 'або переносимо свідомо');
    await err(rpc(null, 'visit_drag', { p_visit_id: x.visit_id, p_new_start: await at(D(5), '10:00') }), ['42501', 'NOT_FOUND'], 'не для гостей'); const alien = await newUser('alien@test.ua'); await err(drag(x, 5, '10:00', {}, alien), ['NOT_FOUND', 'FORBIDDEN'], 'і не для чужих'); ok(w, '');
  });

  await section('2.1 листи: англійською, «Так, буду», курс', async () => {
    const key = await one('select key from internal.notify_key'), take = async mail => { await q(`update internal.outbox set done_at=now() where done_at is null and visit_id is distinct from (select visit_id from internal.mail where email=$1 order by visit_id limit 1) and coalesce(visit_id not in (select visit_id from internal.mail where email=$1), true)`, [mail]); return (await service('notify_take', { p_key: key })).filter(x => x.email === mail); };
    const v = await book([{ service_id: mas }], 6, '10:00', { email: 'english@test.ua', lang: 'en' }), [j] = await take('english@test.ua'), L = letter(j, 'https://x.ua/'); eq(j.lang, 'en', 'мова в завданні'); ok(L.subject.startsWith('You are booked: ') && /Move or cancel: https:\/\/x\.ua\/\?lang=en#v=/.test(L.text), 'лист англійською', L.text); ok(!/[а-яіїє]/i.test(L.html.replace(/Масаж у сауні|Мікс|Перша|Друга|Сауна/g, '')), 'без українських слів', L.html.match(/[а-яіїє ]{4,}/i)?.[0]);
    const R = letter({ ...j, kind: 'reminder', lang: null }, 'https://x.ua/'); ok(R.html.includes('Так, буду') && R.text.includes(`#v=${v.visit_id}.${j.manage}&y=1`), 'у нагадуванні кнопка «Так, буду»'); ok(!letter({ ...j, lang: null }, 'https://x.ua/').html.includes('Так, буду'), 'у підтвердженні її немає');
    const yoga = (await rpc(U, 'save_service', { p_business_id: B, p: { name: 'Йога', price: 200, duration_min: 60, staff: { [T1]: {} }, needs_staff: true, is_class: true, seats: 5 } })).id, k = await rpc(U, 'save_class_plan', { p_business_id: B, p: { service_id: yoga, staff_id: T1, kind: 'course', name: 'Йога з нуля', days: [{ d: 1, t: '18:00' }], from: D(7), lessons: 3, price: 600 } });
    await rpc(null, 'book_course', { p_business_id: B, p_plan_id: k.id, p_client: guest({ email: 'kursant@test.ua' }), p_idempotency_key: uuid(), p_seats: 2 }); const [c] = await take('kursant@test.ua'), C = letter(c, 'https://x.ua/'); ok(C.html.includes('Ви записані на курс') && C.html.includes('Йога з нуля') && C.text.split(', 18:00').length >= 4, 'лист про курс з усіма датами', C.text);
  });
};
