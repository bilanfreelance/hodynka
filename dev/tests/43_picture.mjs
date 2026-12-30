// 043: збережена карта картинкою, опади, погода
export default async t => {
  const { section, ok, eq, rpc, q, one, newUser } = t;
  await section('Карта картинкою й погода', async () => {
    const U = await newUser('pic@test.ua'), B = (await rpc(U, 'start_business', { p_name: 'Садиба', p_slug: 'picmap', p_sphere: 'beauty', p_owner_name: 'Оля', p_owner_works: true })).business_id, f = n => `${B}/map-abcdefgh${n}.jpg`;
    const T = x => ({ on: true, style: 'live', items: [{ k: 'yard', pts: [[1, 1], [9, 1], [9, 9], [1, 9]], q: true }], ...x }), ter = async x => (await q(`select internal.territory($1,$2) t`, [B, T(x)]))[0].t, bad = async (x, name) => { let e; await ter(x).catch(y => { e = y; }); ok(e, name); };
    const p = { k: 'abc123', d: [f(1), f(2)], n: [f(3), f(4)], at: [51.3, 25.5] }, r = await ter({ fall: 'snow', pic: p, more: [{ id: 'abcd', name: 'Озеро', items: [], pic: { k: 'z', d: [f(5), f(6)] } }] });
    eq([r.pic, r.fall, r.more[0].pic.d, r.items[0].q], [p, 'snow', [f(5), f(6)], true], 'картинки, опади й рівний квадрат збережено'); const n = await ter({}); ok(!('pic' in n) && !('fall' in n), 'без картинок поля немає');
    await bad({ pic: { k: 'x', d: ['11111111-1111-1111-1111-111111111111/map-abcdefgh1.jpg', f(1)] } }, 'чужа картинка'); await bad({ pic: { k: 'x', d: [f(1)] } }, 'одна картинка замість двох'); await bad({ pic: { k: 'x' } }, 'без картинок'); await bad({ pic: { ...p, at: ['a', 1] } }, 'погане місце'); eq((await ter({ fall: 'fire' })).fall ?? null, null, 'невідомі опади');
    // погода
    const w = () => rpc(null, 'weather_now', { p_business_id: B }); eq(await w(), {}, 'без точки на карті погоди немає');
    await q(`update locations set address='Лісова, 1', lat=51.267061, lng=25.505296, point_for='Лісова, 1' where business_id=$1`, [B]);
    const had = await one(`select to_regnamespace('net') is not null`); if (!had) await q(`create schema net`); await q(`create table if not exists net._http_response (id bigint primary key, status_code int, content text, headers jsonb); create table net.gets (id bigserial, url text, headers jsonb); create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as 'insert into net.gets (url, headers) values ($1, $3) returning id'`); await q(`grant usage on schema net to public; grant all on all tables in schema net to public; grant all on all sequences in schema net to public`);
    try {
      eq(await w(), { wait: true }, 'перший раз: відповідь у дорозі'); eq(await w(), { wait: true }, 'другого запиту не шлемо'); const g = await q(`select * from net.gets`); eq([g.length, g[0].url.split('?')[1]], [1, 'lat=51.3&lon=25.5'], 'місце приблизне'); ok(!JSON.stringify(g[0]).includes('test.ua'), 'пошти в запиті немає');
      const h = d => new Date(Math.floor(Date.now() / 36e5) * 36e5 + d * 36e5).toISOString().slice(0, 19) + 'Z', S = [-1, 0, 1, 2].map(d => ({ time: h(d), data: { instant: { details: { air_temperature: -3.4 + d } }, next_1_hours: { summary: { symbol_code: d ? 'cloudy' : 'lightsnow' } } } }));
      await q(`insert into net._http_response values ($1, 200, $2, $3)`, [g[0].id, JSON.stringify({ properties: { timeseries: S } }), { expires: new Date(Date.now() + 36e5).toUTCString() }]); const a = await w(); ok([-3, -2].includes(a.t) && ['lightsnow', 'cloudy'].includes(a.s), 'температура й код'); await w(); eq(await one(`select count(*)::int from net.gets`), 1, 'до строку більше не питаємо');
      await q(`update internal.weather set until = now() - interval '1 minute'`); eq((await w()).t, a.t, 'поки питаємо знову, видно попереднє'); const id = await one(`select max(id) from net.gets`); await q(`insert into net._http_response values ($1, 403, '', '{}')`, [id]); await w(); await w(); eq(await one(`select count(*)::int from net.gets`), 2, 'відмовили: не довбаємо');
      await q(`update internal.weather set until = now() - interval '1 minute'`); await w(); await q(`insert into net._http_response values ((select max(id) from net.gets), 200, 'не json', '{}')`); eq((await w()).t, a.t, 'зіпсована відповідь нічого не ламає');
    } finally { await q(had ? `drop table net.gets; drop function net.http_get(text,jsonb,jsonb,int)` : `drop schema net cascade`); }
  });
};
