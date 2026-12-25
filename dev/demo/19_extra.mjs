// 2.0 у демо: точка на карті, посилання на відгуки, «Приведи друга», код сертифіката в записі, послуги, які беруть разом.
import { randomUUID as uuid } from 'node:crypto';
export default async pool => {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), [{ id: B }] = await q(`select id from businesses where slug='studiia-lileia'`), S = Object.fromEntries((await q('select id, name from services where business_id=$1', [B])).map(s => [s.name, s.id]));
  await q(`insert into internal.extra (business_id, friend_on, friend_percent, google, insta) values ($1, true, 10, 'https://g.page/r/demo-lileia/review', 'https://www.instagram.com/lileia.demo') on conflict (business_id) do update set friend_on=true, google=excluded.google, insta=excluded.insta`, [B]);
  await q('update locations set lat=50.4501, lng=30.5234, point_for=address where business_id=$1', [B]);
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), brows = S['Оформлення брів'], mani = S['Манікюр з покриттям'];
  const book = async (client, items, k) => { const slot = (await q('select starts_at from get_free_slots($1,$2,$3,$4)', [B, JSON.stringify(items), day(3), day(12)]))[k]; return (await q('select create_booking($1,$2,$3,$4,$5) x', [B, client, JSON.stringify(items), slot.starts_at, uuid()]))[0].x; };
  // Знижка запрошувача: Софія запросила Яну, і та вже приходила
  const a = await book({ name: 'Софія Кравець', phone: '+380671239001' }, [{ service_id: brows }], 5), code = (await q('select my_extra($1,$2) x', [a.visit_id, a.manage_token]))[0].x.code;
  if (code) { const b = await book({ name: 'Яна Лисенко', phone: '+380671239002', friend: code }, [{ service_id: brows }], 9); await q('select prepay_drop($1,$2)', [b.visit_id, b.manage_token]).catch(() => {}); }
  const [pass] = await q(`select code from passes where business_id=$1 and kind='money' and cancelled_at is null limit 1`, [B]); if (pass) await book({ name: 'Ніна Ткач', phone: '+380671239003', cert: pass.code }, [{ service_id: brows }], 14);
  // Минулим манікюрам дописуємо брови без ціни: стане видно «Часто беруть разом», а гроші в аналітиці не зміняться
  await q(`insert into visit_items (business_id, visit_id, pos, service_id, service_name, price, duration_min, starts_at, ends_at) select business_id, visit_id, pos + 50, $2, 'Оформлення брів', 0, duration_min, starts_at, ends_at from visit_items i where business_id=$1 and service_id=$3 and ends_at < now() - interval '2 days' order by starts_at desc limit 40`, [B, brows, mani]);
  await q('update visits set pay_until=null where business_id=$1 and client_name = any($2)', [B, ['Софія Кравець', 'Ніна Ткач']]);
};
