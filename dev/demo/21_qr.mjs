// QR і запити гостей у «Сосни над озером»: сталі коди для перевірки, гість із Wi-Fi і кілька запитів. Цифри гостя в «Сосна»: див. телефон.
import { randomUUID as uuid } from 'node:crypto';
export default async pool => {
  const q = (s, p) => pool.query(s, p).then(r => r.rows), one = async (s, p) => Object.values((await q(s, p))[0] || {})[0], B = await one(`select id from businesses where slug='sosny'`), U = await one(`select id from auth.users where email='orenda@test.ua'`); if (!B) return;
  const as = async (uid, fn, a) => { const c = await pool.connect(); try { await c.query('begin'); await c.query(`select set_config('role',$2,true), set_config('request.jwt.claims',$1,true)`, [JSON.stringify(uid ? { sub: uid, role: 'authenticated' } : { role: 'anon' }), uid ? 'authenticated' : 'anon']);
    const k = Object.keys(a), r = await c.query(`select public.${fn}(${k.map((x, i) => `${x} := $${i + 1}`)}) x`, k.map(x => a[x] !== null && typeof a[x] === 'object' ? JSON.stringify(a[x]) : a[x])); await c.query('commit'); return r.rows[0].x; } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); } };
  await as(U, 'app_qr', { p_business_id: B }); await as(U, 'save_stay_rules', { p_business_id: B, p: { late_price: 200, late_until: '16:00' } });
  const code = { 'Сосна': 'SSSSNA2222222222', 'Ялина': 'YALYNA2222222222', 'Сауна на дровах': 'SAUNA22222222222' }; for (const [n, c] of Object.entries(code)) await q(`update internal.unit_qr q set code=$2 from units u where u.id=q.unit_id and u.business_id=$1 and u.name=$3`, [B, c, n]);
  await q(`update units set wifi_name='Sosny-Guest', wifi_pass='ozero-2026' where business_id=$1 and name='Сосна'`, [B]);
  const v = await one(`select v.id from visits v join stays s on s.visit_id=v.id join units u on u.id=s.unit_id where v.business_id=$1 and u.name='Сосна' and s.state='in' limit 1`, [B]), token = 'ab12'.repeat(16); if (!v) return;
  await q(`insert into visit_tokens (visit_id, token_hash) values ($1, sha256(convert_to($2,'UTF8'))) on conflict do nothing`, [v, token]);
  const day = await one(`select to_d::text from stays where visit_id=$1`, [v]), add = await one(`select id from addons where business_id=$1 and name like 'Дрова%'`, [B]), next = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10), ask = p => as(null, 'more_ask', { p_visit_id: v, p_token: token, p, p_key: uuid() }).catch(e => console.log('QR демо:', p.kind, e.message));
  await ask({ kind: 'addon', id: add, qty: 2 }); await ask({ kind: 'extend', to: next }); console.log(`QR: /#q=${code['Сосна']}, гість /#v=${v}.${token}, цифри ${await one(`select right(c.phone,4) from visits v join clients c on c.id=v.client_id where v.id=$1`, [v])}`);
};
