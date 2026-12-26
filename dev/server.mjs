// Локальний «Supabase»: справжній PostgreSQL, RPC за правилами PostgREST, вхід кодом 123456, статика dist.
//   node dev/server.mjs [--seed]          PORT_BASE=100 зсуває всі порти (бери кратне 100)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { osmSample } from './osm.mjs'; import pg from 'pg';
import { ROOT, startPg, createDb } from './pg.mjs'; import { fakeMono, fakePay, monoPage, payFunction } from './pay.mjs'; import { fakeTelegram, message } from './telegram.mjs';

const N = +(process.env.PORT_BASE || 0), P = { api: 54321 + N, web: 5173 + N, pg: 54329 + N }, H = '127.0.0.1';
const DIST = path.join(ROOT, 'dist'), TTL = +(process.env.TOKEN_TTL || 3600), SECRET = 'hodynka-dev';

const busy = port => new Promise(r => { const s = http.createServer(); s.once('error', () => r(true)); s.listen(port, H, () => s.close(() => r(false))); });
for (const p of [P.api, P.web]) if (await busy(p)) { console.error(`Порт ${p} зайнятий. Запусти зі зсувом: PORT_BASE=100 node dev/server.mjs`); process.exit(1); }

const srv = await startPg(P.pg);
let pool;
const stop = async c => { stop.on ||= (async () => { api?.close(); web?.close(); await pool?.end().catch(() => {}); await srv.stop(); process.exit(c); })(); };
let api, web;
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => stop(0));
try {
  await createDb(srv, 'app');
  pool = new pg.Pool({ ...srv.conn('app'), max: 20 }); pool.on('error', () => {});
  await pool.query(`update internal.prepay_site set pay_url=$1, hook_url=$2, domain='127.0.0.1'`, [`http://${H}:${P.api}/dev/wayforpay`, `http://${H}:${P.api}/functions/v1/pay`]);      // несправжній WayForPay
  if (process.argv.includes('--seed')) { const { seed } = await import('./seed.mjs'); console.log(await seed(pool)); const D = path.join(ROOT, 'dev', 'demo'); for (const f of fs.existsSync(D) ? fs.readdirSync(D).filter(x => x.endsWith('.mjs')).sort() : []) await (await import(path.join(D, f))).default(pool); }
} catch (e) { console.error(e.message, e.detail || '', e.where || ''); await stop(1); }

// ---------- токени ----------
const b64 = x => Buffer.from(JSON.stringify(x)).toString('base64url');
const sign = p => { const b = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(p); return b + '.' + createHmac('sha256', SECRET).update(b).digest('base64url'); };
const read = t => { const [h, b, s] = String(t || '').split('.'); if (!s || createHmac('sha256', SECRET).update(h + '.' + b).digest('base64url') !== s) return null; return JSON.parse(Buffer.from(b, 'base64url')); };
const links = new Map(), codes = new Map(), gone = new Set(), now = () => Math.floor(Date.now() / 1000);
const userJson = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, created_at: u.created_at, app_metadata: { provider: 'email' }, user_metadata: u.raw_user_meta_data || {} });
const session = (u, sid = randomUUID()) => ({ token_type: 'bearer', expires_in: TTL, expires_at: now() + TTL, user: userJson(u),
  access_token: sign({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', session_id: sid, exp: now() + TTL }), refresh_token: sign({ r: u.id, sid, n: randomUUID() }) });
const authErr = (status, error_code, msg) => ({ status, body: { code: status, error_code, msg } });

async function auth(req, url, body) {
  const what = url.pathname.slice('/auth/v1/'.length), email = String(body?.email || '').trim().toLowerCase();
  const claims = read((req.headers.authorization || '').replace(/^Bearer /i, ''));
  if (what === 'settings') return { status: 200, body: { external: { google: false, email: true }, disable_signup: false, mailer_autoconfirm: false } };
  if (what === 'otp') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return authErr(400, 'validation_failed', 'Unable to validate email address: invalid format');
    if (body.create_user === false && !(await pool.query('select from auth.users where email=$1', [email])).rowCount) return authErr(422, 'otp_disabled', 'Signups not allowed for otp');
    await pool.query('insert into auth.users (email) values ($1) on conflict do nothing', [email]);
    links.delete(email);
    if (body.code_challenge) {                                               // PKCE: у листі ще й посилання redirect_to?code=…
      let to; try { to = new URL(url.searchParams.get('redirect_to') || body.redirect_to || `http://${H}:${P.web}/`); } catch { return authErr(400, 'validation_failed', 'redirect_to'); }
      const code = randomUUID(); to.searchParams.set('code', code); links.set(email, to.href);
      codes.set(code, { email, challenge: body.code_challenge, plain: /^plain$/i.test(body.code_challenge_method || 's256'), exp: now() + 300 });
    }
    return { status: 200, body: {} };
  }
  if (what === 'verify') {
    const u = body?.token === '123456' && (await pool.query('update auth.users set last_sign_in_at=now() where email=$1 returning *', [email])).rows[0];
    return u ? { status: 200, body: session(u) } : authErr(403, 'otp_expired', 'Token has expired or is invalid');
  }
  if (what === 'token' && url.searchParams.get('grant_type') === 'refresh_token') {
    const r = read(body?.refresh_token), u = r?.r && !gone.has(r.sid) && (await pool.query('select * from auth.users where id=$1', [r.r])).rows[0];
    return u ? { status: 200, body: session(u, r.sid) } : authErr(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
  }
  if (what === 'token' && url.searchParams.get('grant_type') === 'pkce') {
    const c = codes.get(body?.auth_code), v = String(body?.code_verifier || '');
    if (!c || c.exp < now()) return authErr(404, 'flow_state_not_found', 'invalid flow state, no valid flow state found');
    if ((c.plain ? v : createHash('sha256').update(v).digest('base64url')) !== c.challenge) return authErr(400, 'bad_code_verifier', 'code challenge does not match previously saved code verifier');
    codes.delete(body.auth_code);                                            // одноразово
    const u = (await pool.query('update auth.users set last_sign_in_at=now() where email=$1 returning *', [c.email])).rows[0];
    return u ? { status: 200, body: session(u) } : authErr(404, 'user_not_found', 'User not found');
  }
  if (what === 'token') return authErr(400, 'validation_failed', 'Unsupported provider: provider is not enabled');
  if (what === 'logout') { if (claims?.session_id) gone.add(claims.session_id); return { status: 204 }; }
  if (what === 'user') {
    if (!claims?.sub || claims.exp < now()) return authErr(403, 'bad_jwt', 'invalid JWT');
    const u = (await pool.query('select * from auth.users where id=$1', [claims.sub])).rows[0];
    return u ? { status: 200, body: userJson(u) } : authErr(403, 'user_not_found', 'User from sub claim in JWT does not exist');
  }
  return authErr(404, 'not_found', 'not found');
}

// ---------- RPC ----------
const STATUS = { 42501: 0, 23505: 409, 23503: 409, 42883: 404, 40001: 500, '40P01': 500, 57014: 500, 25006: 405, 53300: 503 };
async function rpc(req, fn, args) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer /i, '');
  let claims = null;
  if (bearer.includes('.')) {                                                // sb_publishable_… означає гостя
    claims = read(bearer);
    if (!claims?.sub && claims?.role !== 'service_role') return { status: 401, body: { code: 'PGRST301', message: 'JWSError JWSInvalidSignature', details: null, hint: null } };
    if (claims.exp < now()) return { status: 401, body: { code: 'PGRST303', message: 'JWT expired', details: null, hint: null } };
  }
  const role = claims ? claims.sub ? 'authenticated' : 'service_role' : 'anon', names = Object.keys(args || {});
  const f = (await pool.query(`select p.proretset, p.provolatile, p.prorettype = 'void'::regtype is_void, t.typtype = 'c' or p.prorettype = 'record'::regtype composite,
      p.proargnames[1:p.pronargs] names, array(select format_type(x, null) from unnest(p.proargtypes) with ordinality a(x, o) order by o) types, p.pronargs - p.pronargdefaults req
    from pg_proc p join pg_type t on t.oid = p.prorettype where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [fn])).rows
    .find(p => names.every(n => p.names?.includes(n)) && (p.names || []).slice(0, p.req).every(n => names.includes(n)));
  if (!f) return { status: 404, body: { code: 'PGRST202', message: `Could not find the function public.${fn}(${names.sort().join(', ')}) in the schema cache`, details: null, hint: null } };
  const q = s => '"' + s.replace(/"/g, '""') + '"';
  const from = names.length ? `json_to_record($1::json) a(${names.map(n => `${q(n)} ${f.types[f.names.indexOf(n)]}`).join(', ')}), ` : '';
  const call = `${from}lateral public.${q(fn)}(${names.map(n => `${q(n)} := a.${q(n)}`).join(', ')}) r`;
  const one = f.composite ? 'to_json(r)' : 'to_json(r.r)';
  const c = await pool.connect();
  try {
    await c.query(f.provolatile === 'v' ? 'begin' : 'begin read only');
    await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true), set_config('statement_timeout', $3, true), set_config('request.headers', $4, true)`,
      [role, JSON.stringify(claims || { role }), role === 'anon' ? '3s' : '8s', JSON.stringify(req.headers)]);          // ті самі обмеження часу, що в Supabase
    const r = await c.query(`select ${f.is_void ? 'null' : f.proretset ? `coalesce(json_agg(${one}), '[]')` : one}::text x from ${call}`, names.length ? [JSON.stringify(args)] : []);
    await c.query('commit');
    return f.is_void ? { status: 204 } : { status: 200, raw: r.rows[0]?.x ?? 'null' };
  } catch (e) {
    await c.query('rollback').catch(() => {});
    if (!e.code) throw e;
    const status = e.code === 'P0001' ? 400 : e.code === '42501' ? (claims ? 403 : 401) : STATUS[e.code] || (/^(XX|58|53|08)/.test(e.code) ? 500 : 400);
    if (e.code !== 'P0001') console.error(`! ${fn}: ${e.code} ${e.message}`, (e.where || '').split('\n').slice(0, 3).join(' < '));
    return { status, body: { code: e.code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null } };
  } finally { c.release(); }
}

const mono = fakeMono({ merchants: { 'mDemoTokenLileia-0000-2468': { merchantId: 'demo_merchant', merchantName: 'ФОП Лілея Олена' }, 'uDemoTestToken-0000-1357': { merchantId: 'demo_test', merchantName: 'Тестовий мерчант' } }, page: i => `http://${H}:${P.api}/dev/mono/pay?i=${i}` });       // несправжній monobank
// Одне середовище на обидві функції: вони читають його під час виклику
const ENV = { MONO_API: `http://${H}:${P.api}/dev/mono`, SUPABASE_URL: `http://${H}:${P.api}`, SUPABASE_SERVICE_ROLE_KEY: sign({ role: 'service_role', exp: now() + 1e7 }), WEB_URL: `http://${H}:${P.web}/`, TELEGRAM_API: `http://${H}:${P.api}/dev/tgapi`, TELEGRAM_BOT_TOKEN: 'dev:token' };
const pay = await payFunction(ENV);
// Несправжній Telegram: сторінка /dev/telegram?start=код замість бота, «Start» шле справжній вебхук функції bot
const tg = fakeTelegram('dev:token', 'hodynka_dev_bot'), bot = await payFunction(ENV, 'bot');
const start = async code => { const r = await bot(new Request('http://x/functions/v1/bot', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': tg.hook?.secret_token || '' }, body: JSON.stringify(message(777, '/start ' + code, Date.now())) })), t = await r.text(); return t ? JSON.parse(t).text : r.status; };
/** Плитка-заглушка: вулиці без справжньої карти, щоб не ходити в мережу */
const tile = (z, x, y) => { const r = (n, k) => ((x * 73 + y * 151 + z * 7 + k * 37) % n); return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#f2efe9"/><rect x="${20 + r(60, 1)}" y="${24 + r(50, 2)}" width="70" height="52" fill="#d9d0c9"/><rect x="${140 + r(30, 3)}" y="${130 + r(40, 4)}" width="66" height="60" fill="#cdebb0"/><path d="M0 110H256M96 0V256M200 0V256M0 220H256" stroke="#fff" stroke-width="14"/><path d="M0 110H256" stroke="#fcd6a4" stroke-width="10"/></svg>`; };
setInterval(() => pool.query('select internal.tick_prepay()').catch(() => {}), 20000).unref();
const payTick = async () => { const k = (await pool.query('select key from internal.prepay_site where exists (select from internal.mono_due())')).rows[0]?.key; if (k) await pay(new Request('http://x/pay?m=tick', { method: 'POST', headers: { 'x-pay-key': k }, body: '{}' })); };
setInterval(() => payTick().catch(() => {}), 10000).unref();                                              // замість pg_net
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, cache-control, x-client-info, prefer, accept, accept-profile, content-profile, range', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'Access-Control-Max-Age': '3600' };
// Сховище фото: файли в пам'яті, права перевіряють справжні політики бази
const photos = new Map();
async function storage(req, kind, name) {
  if (kind === 'public/') return photos.has(name) ? { file: photos.get(name) } : { status: 400, body: { message: 'Object not found' } };
  const parts = []; for await (const ch of req) parts.push(ch); const raw = Buffer.concat(parts), claims = read((req.headers.authorization || '').replace(/^Bearer /i, '')), c = await pool.connect();
  try {
    await c.query('begin'); await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [claims?.sub ? 'authenticated' : 'anon', JSON.stringify(claims || {})]);
    let body;
    if (kind === 'list/') { const p = JSON.parse(raw).prefix + '/'; body = (await c.query(`select name from storage.objects where bucket_id = 'photos' and name like $1`, [p + '%'])).rows.map(r => ({ name: r.name.slice(p.length) })); }
    else if (req.method === 'DELETE') { body = (await c.query(`delete from storage.objects where bucket_id = 'photos' and name = any ($1) returning name`, [JSON.parse(raw).prefixes])).rows; body.forEach(r => photos.delete(r.name)); }
    else { if (req.headers['content-type'] !== 'image/jpeg' || raw.length > 614400) return { status: 400, body: { message: 'invalid_mime_type або завеликий' } }; await c.query(`insert into storage.objects (bucket_id, name) values ('photos', $1)`, [name]); photos.set(name, raw); body = { Key: 'photos/' + name }; }
    await c.query('commit'); return { status: 200, body };
  } catch (e) { return { status: 400, body: { message: e.message } }; } finally { await c.query('rollback').catch(() => {}); c.release(); }
}
api = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${H}`), send = o => { res.writeHead(o.status, { ...CORS, ...(o.status === 204 ? {} : { 'Content-Type': 'application/json; charset=utf-8' }) }); res.end(o.status === 204 ? undefined : o.raw ?? JSON.stringify(o.body)); };
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const t = Date.now();
  try {
    const st = url.pathname.match(/^\/storage\/v1\/object\/(public\/|list\/)?photos\/?(.*)$/);
    if (st) { const o = await storage(req, st[1] || '', decodeURIComponent(st[2])); if (o.file) { res.writeHead(200, { ...CORS, 'Content-Type': 'image/jpeg' }); return res.end(o.file); } if (!process.env.QUIET) console.log(`${o.status} сховище ${req.method}${o.status >= 400 ? ' ' + o.body.message : ''}`); return send(o); }
    let text = ''; req.setEncoding('utf8'); for await (const ch of req) text += ch;
    if (url.pathname === '/functions/v1/pay') { const r = await pay(new Request(url, { method: req.method, headers: { 'content-type': req.headers['content-type'] || '', 'x-sign': req.headers['x-sign'] || '', 'x-pay-key': req.headers['x-pay-key'] || '' }, ...(req.method === 'POST' && { body: text }) })); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text()); }
    if (url.pathname === '/dev/mono/pay') { const o = await monoPage(mono, url, req.method === 'POST' ? text : ''); if (o.to) { res.writeHead(303, { Location: o.to }); return res.end(); } res.writeHead(o.status, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(o.html); }
    if (url.pathname.startsWith('/dev/mono/')) { const o = await mono.api(req.method, req.url.slice(9), req.headers['x-token'], text); res.writeHead(o.status, { 'Content-Type': 'application/json' }); return res.end(o.body); }
    if (url.pathname === '/functions/v1/bot') { const r = await bot(new Request(url, { method: req.method, headers: req.method === 'POST' ? { 'x-telegram-bot-api-secret-token': req.headers['x-telegram-bot-api-secret-token'] || '' } : {}, ...(req.method === 'POST' && { body: text }) })); res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text()); }
    if (url.pathname.startsWith('/dev/wayforpay')) { const o = await fakePay(pool, url.pathname, text); res.writeHead(o.status, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(o.html); }
    const tl = url.pathname.match(/^\/dev\/tile\/(\d+)\/(\d+)\/(\d+)\.svg$/); if (tl) { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=600' }); return res.end(tile(+tl[1], +tl[2], +tl[3])); }
    if (url.pathname === '/dev/geocode') return send({ status: 200, body: /немає/i.test(url.searchParams.get('q')) ? [] : [{ lat: '50.4501', lon: '30.5234' }] });
    if (url.pathname === '/dev/overpass') return send({ status: 200, body: osmSample(decodeURIComponent(text)) });
    if (url.pathname.startsWith('/dev/tgapi/')) return send(tg.handle(url.pathname.slice(10), JSON.parse(text || '{}')));
    if (url.pathname === '/dev/telegram') { const t = await start(url.searchParams.get('start') || ''); res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Несправжній Telegram (лише для розробки)\n\n' + t); }
    let body; try { body = text ? JSON.parse(text) : {}; } catch { return send({ status: 400, body: { code: 'PGRST102', message: 'Empty or invalid json', details: null, hint: null } }); }
    if (req.method === 'GET' && url.pathname === '/dev/last-link') { const link = links.get((url.searchParams.get('email') || '').trim().toLowerCase()); return send(link ? { status: 200, body: { url: link } } : { status: 404, body: { message: 'Листа з посиланням ще не було' } }); }
    const m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/);
    const o = m && req.method === 'POST' ? await rpc(req, m[1], body) : url.pathname.startsWith('/auth/v1/') ? await auth(req, url, body)
      : { status: 404, body: { code: 'PGRST205', message: 'Доступ лише через POST /rest/v1/rpc/<fn>', details: null, hint: null } };
    if (!process.env.QUIET) console.log(`${o.status} ${m ? m[1] : url.pathname} ${Date.now() - t} мс${o.status >= 400 ? ' ' + (o.body.error_code || o.body.message) : ''}`);
    send(o);
  } catch (e) { console.error(e); send({ status: 500, body: { code: 'DEV', message: String(e.message), details: null, hint: null } }); }
}).listen(P.api, H);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.apk': 'application/vnd.android.package-archive', '.webmanifest': 'application/manifest+json' };
web = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${H}`); let f = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
  if (f !== DIST && !f.startsWith(DIST + path.sep)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) { if (!url.pathname.endsWith('/')) { res.writeHead(301, { Location: url.pathname + '/' + url.search }); return res.end(); } f = path.join(f, 'index.html'); }
  if (!fs.existsSync(f)) { res.writeHead(404, { 'Content-Type': MIME['.html'] }); return res.end('Немає файлу. Спершу: npm run build'); }
  let d = fs.readFileSync(f); const ext = path.extname(f);
  if (N && (ext === '.html' || ext === '.js')) d = d.toString().replaceAll('http://127.0.0.1:54321', `http://${H}:${P.api}`).replaceAll('http://127.0.0.1:5173', `http://${H}:${P.web}`);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store', ...CORS }); res.end(d);
}).listen(P.web, H);
console.log(`ГОТОВО  api http://${H}:${P.api}  сайт http://${H}:${P.web}/  застосунок http://${H}:${P.web}/app/  psql postgresql://postgres:pw@${H}:${P.pg}/app`);
await fetch(`http://${H}:${P.api}/functions/v1/bot`).then(async r => console.log(await r.text())).catch(e => console.error('bot', e.message));      // підключити несправжнього бота
