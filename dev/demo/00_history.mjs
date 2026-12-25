// Вісім тижнів минулих записів для студії Лілея: щоб аналітика, гроші й «Час повернутися» мали що показати.
/** Відтворювана випадковість: демо щоразу однакове */
export const dice = s => () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
export default async pool => {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), r = dice(7);
  const [{ id: B, tz }] = await q(`select id, tz from businesses where slug='studiia-lileia'`), [{ id: L }] = await q('select id from locations where business_id=$1', [B]);
  const st = (await q(`select id from resources where business_id=$1 and kind='staff' order by sort`, [B])).map(x => x.id), sv = await q(`select s.id, s.name, (select minutes from service_segments g where g.service_id=s.id limit 1) m, array(select l.price::int from service_levels l join staff_levels v on v.id=l.level_id where l.service_id=s.id order by v.sort) p from services s where s.business_id=$1 order by s.price, s.name`, [B]);
  const names = ['Наталія Бойко', 'Софія Коваль', 'Дарина Мельник', 'Оксана Рудь', 'Катерина Лис', 'Юлія Ткач', 'Аліна Панчук', 'Вікторія Гай', 'Марта Гук', 'Тетяна Савчук', 'Христина Дуб', 'Лілія Марчук', 'Ольга Кравчук', 'Іванна Поліщук', 'Ганна Яремчук', 'Світлана Мороз', 'Леся Романюк', 'Інна Гончар', 'Зоряна Климчук', 'Поліна Шевчук'];
  const cl = []; for (const [i, n] of names.entries()) cl.push((await q('select id from clients where business_id=$1 and name=$2', [B, n]))[0]?.id || (await q('insert into clients (business_id,name,phone,email) values ($1,$2,$3,$4) returning id', [B, n, '+38050' + String(2345671 + i * 1357), i % 3 ? null : `client${i}@example.com`]))[0].id);
  const lvl = [2, 1, 0], today = (await q(`select (now() at time zone $1)::date::text d`, [tz]))[0].d; let n = 0;
  const c = await pool.connect();
  try {
    await c.query('begin'); await c.query('set local session_replication_role = replica');                     // минуле пишемо напряму: без сповіщень і перевірок графіка
    for (let d = 60; d >= 9; d--) {
      const day = new Date(Date.parse(today) - d * 864e5), w = day.getUTCDay(), ds = day.toISOString().slice(0, 10); if (!w) continue;
      for (const m of [0, 1, 2]) { let h = 9 + (w === 4 || w === 6 ? 1 : 0), end = w === 6 ? 16 : 18; const busy = [.78, .62, .45][m] + (60 - d) / 300;
        while (h < end - 1) {
          if (r() > busy * (h > 15 ? 1.15 : h < 11 ? .7 : 1)) { h += 1; continue; }
          const s = sv[Math.floor(r() ** 1.6 * sv.length)], k = Math.floor(r() * (d < 45 ? 14 : 20)), x = r(), status = x < .05 ? 'no_show' : x < .12 ? 'cancelled' : 'completed', price = s.p[lvl[m]];
          const [{ a, z }] = (await c.query(`select ($1::date + make_interval(mins => $2::int)) at time zone $4 a, ($1::date + make_interval(mins => $2::int + $3::int)) at time zone $4 z`, [ds, h * 60, s.m, tz])).rows;
          const v = (await c.query(`insert into visits (business_id,location_id,client_id,client_name,status,source,starts_at,ends_at,total,currency,paid_at,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'UAH',$10,$7::timestamptz - interval '3 days') returning id`, [B, L, cl[k], names[k], status, r() < .5 ? 'online' : 'staff', a, z, price, status === 'completed' ? z : null])).rows[0].id;
          const it = (await c.query(`insert into visit_items (business_id,visit_id,pos,service_id,service_name,starts_at,ends_at,price,duration_min) values ($1,$2,0,$3,$4,$5,$6,$7,$8) returning id`, [B, v, s.id, s.name, a, z, price, s.m])).rows[0].id;
          await c.query('insert into visit_item_resources (business_id,visit_item_id,resource_id) values ($1,$2,$3)', [B, it, st[m]]);
          h += s.m / 60; n++; } } }
    await c.query('commit');
  } catch (e) { await c.query('rollback'); e.message = '00_history: ' + e.message; throw e; } finally { c.release(); }
  console.log(`Історія: ${n} візитів за вісім тижнів`);
};
