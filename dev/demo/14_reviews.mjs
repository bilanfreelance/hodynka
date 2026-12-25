// Відгуки для студії Лілея: увімкнено, 14 оцінок, частину текстів уже показано на сторінці запису.
export default async pool => {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), [{ id: B }] = await q(`select id from businesses where slug='studiia-lileia'`);
  await q('update businesses set reviews_on=true where id=$1', [B]);
  const T = [[5, 'Дуже акуратно й спокійно. Покриття тримається третій тиждень, прийду ще.', 1, 'Дякуємо! Чекаємо на вас знову.'], [5, 'Нарешті майстриня, яка слухає, чого я хочу.', 0], [2, 'Довелося чекати двадцять хвилин, хоча я прийшла вчасно.', 0], [5, null, 0],
    [4, 'Усе сподобалося, лише запаркуватися було ніде.', 1], [5, 'Брови мрії! Форма ідеальна, і навіть було смачне какао. Пораджу всім подругам, бо такого уважного ставлення я ще ніде не бачила: розпитали про все, показали кілька варіантів, нічого не навʼязували. Окреме дякую за чистоту й тишу.', 1], [5, 'Швидко і красиво.', 1], [4, null, 0], [3, 'Нормально, але колір вийшов темніший, ніж на фото.', 0], [5, null, 0], [5, 'Дякую Олені за терпіння!', 0], [5, null, 0], [4, null, 0], [5, null, 0]];
  const V = await q(`select id, ends_at from visits where business_id=$1 and status='completed' and ends_at < now() - interval '1 day' order by ends_at desc limit $2`, [B, T.length * 3]);
  for (const [i, [s, t, shown, reply]] of T.entries()) { const v = V[i * 3]; if (v) await q(`insert into reviews (visit_id,business_id,stars,text,shown,reply,created_at) values ($1,$2,$3,$4,$5,$6,least(now(), $7::timestamptz + interval '20 hours'))`, [v.id, B, s, t, !!shown, reply || null, v.ends_at]); }
};
