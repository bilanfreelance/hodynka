// Лист очікування і «Час повернутися» для студії Лілея: хтось чекає, для когось час уже є, дехто погодився на листи.
export default async pool => {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), [{ id: B }] = await q(`select id from businesses where slug='studiia-lileia'`);
  await q('update businesses set waitlist_on = true where id = $1', [B]);
  const sv = await q(`select id, staff from (select s.id, s.price, s.name, array(select k.resource_id from service_staff k join resources r on r.id = k.resource_id where k.service_id = s.id order by r.sort) staff from services s where s.business_id = $1 and s.active and s.online) x order by price, name`, [B]);
  const put = (name, phone, email, s, staff, from, to, part, fresh, told) => q(`with w as (select internal.put_wait(b, $2, $3, $4, $5::jsonb, current_date + $6::int, current_date + $7::int, $8, 'online') j from businesses b where b.id = $1) select j ->> 'id' id from w`,
    [B, name, phone, email, JSON.stringify([{ service_id: s.id, ...(staff && s.staff[0] ? { staff_ids: [s.staff[0]] } : {}) }]), from, to, part])
    .then(([w]) => fresh && q(`update waitlist w set base = '{}', free = internal.wait_slots(w), told = internal.wait_slots(w), told_at = case when $2 then now() - interval '2 hours' end, tells = $2::int, via = case when $2 then 'mail' end where id = $1`, [w.id, !!told]));
  await put('Марта Гук', '+380672345611', 'marta@example.com', sv[0], true, 1, 1, 'evening', true, true);
  await put('Олександра-Вікторія Нечуй-Левицька', '+380501112233', null, sv[1 % sv.length], false, 2, 9, 'any', true);
  await put('Соломія Бондар', null, 'solomiia.bondar@example.com', sv[2 % sv.length], false, 1, 7, 'morning', false);
  await put('Ніна', '+380931234567', null, sv[0], true, 3, 3, 'day', false);
  await q(`update clients set promo_at = now() - interval '50 days', promo_email = lower(email) where business_id = $1 and email is not null`, [B]);
  console.log('Лист очікування: 4 людини');
};
