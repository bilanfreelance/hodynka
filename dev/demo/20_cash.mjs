// Каси в демо: залишок на початку, візити готівкою й карткою, дві старі оплати без каси, внесення, переказ і витрати.
export default async pool => {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), [{ id: B, m, d }] = await q(`select id, date_trunc('month', now() at time zone tz)::date::text m, (now() at time zone tz)::date::text d from businesses where slug='studiia-lileia'`);
  await q(`insert into internal.visit_till (visit_id, business_id, till) select id, business_id, case when row_number() over (order by paid_at, id) % 5 < 2 then 'cash' else 'card' end from visits where business_id=$1 and paid_at is not null on conflict do nothing`, [B]);
  await q(`delete from internal.visit_till where visit_id in (select id from visits where business_id=$1 and paid_at is not null and total > prepaid and status <> 'cancelled' order by paid_at desc, id offset 4 limit 2)`, [B]);
  await q(`update expenses set till = case when category in ('materials') then 'cash' else 'card' end where business_id=$1`, [B]); await q(`update pay_entries set till='cash' where business_id=$1 and kind='payout'`, [B]); await q(`update passes set till='card' where business_id=$1`, [B]);
  const move = (kind, till, amount, date, note) => q('insert into internal.cash_moves (id, business_id, kind, till, amount, on_date, note) values (gen_random_uuid(),$1,$2,$3,$4,least($5::date,$6::date),$7)', [B, kind, till, amount, date, d, note]), first = (await q(`select ($1::date - interval '4 months')::date::text x`, [m]))[0].x;
  await move('in', 'cash', 9000, first, 'Було в касі'); await move('in', 'card', 60000, first, 'Було на рахунку'); await move('swap', 'cash', 2000, d, 'Поклали на рахунок'); await move('out', 'card', 3000, m, 'Собі');
};
