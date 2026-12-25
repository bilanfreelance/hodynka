// Передоплата в демо: Лілея підключена до несправжнього WayForPay і просить 30 %. Один запис чекає на оплату, один сплачено.
import { randomUUID as uuid } from 'node:crypto'; import { callback } from '../pay.mjs';
export default async pool => {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), key = 'demo-secret-key-2468', M = 'lileia_studio';
  const [{ id: B }] = await q(`select id from businesses where slug='studiia-lileia'`), [{ id: S }] = await q(`select id from services where business_id=$1 and name='Педикюр'`, [B]);
  await q('insert into internal.prepay_keys (business_id, merchant, secret) values ($1,$2,$3)', [B, M, key]); await q('update businesses set prepay_on=true, prepay_percent=30 where id=$1', [B]);
  for (const [name, phone, paid] of [['Богдана Яцків', '+380671230015', 0], ['Роксолана Мазур', '+380671230016', 1]]) {
    const day = (n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)), slot = (await q('select starts_at from get_free_slots($1,$2,$3,$4)', [B, JSON.stringify([{ service_id: S }]), day(2), day(6)]))[paid * 3];
    const v = (await q('select create_booking($1,$2,$3,$4,$5) x', [B, { name, phone }, JSON.stringify([{ service_id: S }]), slot.starts_at, uuid()]))[0].x;
    const f = (await q('select prepay_form($1,$2) x', [v.visit_id, v.manage_token]))[0].x.fields; if (paid) await q('select prepay_callback($1)', [JSON.stringify(callback(key, f))]);
  }
};
