// Запуск:  node dev/test_core.mjs            (вбудований PostgreSQL 19 з embedded-postgres)
//          PG_BIN=/usr/lib/postgresql/16/bin node test.mjs   (інша версія сервера)
//          MIG_N=2 CHAOS_SEC=20 node dev/test_core.mjs   (коротший хаос)
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { randomUUID as uuid } from 'crypto';
import { spawn, execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 54329), CHAOS_SEC = +(process.env.CHAOS_SEC || 90), CONNS = 50;
const DATA = path.join(DIR, `.pgdata-${PORT}`);
const FLAGS = ['-c', 'max_connections=200', '-c', 'fsync=off', '-c', 'full_page_writes=off', '-c', 'shared_buffers=512MB',
  '-c', 'timezone=UTC', '-c', 'deadlock_timeout=200ms', '-c', `unix_socket_directories=`, '-c', 'autovacuum_naptime=5s'];
pg.types.setTypeParser(20, Number);
const MIG = process.env.MIG_DIR || path.join(DIR, '..', 'supabase', 'migrations'), FILES = fs.readdirSync(MIG).filter(f => /^\d+_.*\.sql$/.test(f)).sort().slice(0, +(process.env.MIG_N || 99)), APP = FILES.length > 2;

// ---------- сервер ----------
fs.rmSync(DATA, { recursive: true, force: true });
let stop;
if (process.env.PG_BIN) {
  const uid = +execFileSync('id', ['-u', 'postgres']), gid = +execFileSync('id', ['-g', 'postgres']);
  fs.mkdirSync(DATA); fs.chownSync(DATA, uid, gid);
  execFileSync(`${process.env.PG_BIN}/initdb`, ['-D', DATA, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C'], { uid, gid, cwd: '/' });
  const p = spawn(`${process.env.PG_BIN}/postgres`, ['-D', DATA, '-p', PORT, '-c', 'listen_addresses=127.0.0.1', ...FLAGS], { uid, gid, cwd: '/', stdio: 'ignore' });
  stop = () => new Promise(r => { p.on('exit', r); p.kill('SIGINT'); });
  process.on('exit', () => p.kill('SIGKILL'));
} else {
  const e = new EmbeddedPostgres({ databaseDir: DATA, port: PORT, user: 'postgres', password: 'pw', persistent: false, createPostgresUser: true,
    initdbFlags: ['-E', 'UTF8', '--locale=C'], postgresFlags: FLAGS, onLog: () => {}, onError: () => {} });
  await e.initialise(); await e.start(); stop = () => e.stop();
}
const pools = [];
const mkPool = (database, max, opts = {}) => {
  const p = new pg.Pool({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'pw', database, max, ...opts });
  p.on('error', () => {}); pools.push(p); return p;
};
const root = mkPool('postgres', 2);
for (let i = 0; ; i++) { try { await root.query('select 1'); break; } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 200)); } }

// ---------- звіт ----------
let passed = 0; const failed = [];
const ok = (c, name, extra = '') => { if (c) passed++; else { failed.push(name); console.log('  ✗', name, extra); } };
const srt = x => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Date) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x;
const eq = (a, b, name) => (a = srt(a), b = srt(b), 0) || ok(JSON.stringify(a) === JSON.stringify(b), name, `отримано ${JSON.stringify(a)}, очікували ${JSON.stringify(b)}`);
const section = async (name, fn) => {
  const p0 = passed, f0 = failed.length, t = Date.now();
  try { await fn(); } catch (e) { failed.push(`${name}: ${e.message}`); console.log('  ✗ виняток:', e.message, e.detail || '', e.where?.split('\n')[0] || '', e.stack?.split('\n').find(l => l.includes('test.mjs'))); }
  console.log(`${failed.length === f0 ? '✓' : '✗'} ${name} — ${passed - p0} перевірок, ${Date.now() - t} мс`);
};

const tally = r => r.reduce((m, x) => { const k = x.status === 'fulfilled' ? 'ok' : code(x.reason) + (x.reason.detail === 'constraint' ? ':constraint' : ''); m[k] = (m[k] || 0) + 1; return m; }, {});

// ---------- доступ як через PostgREST: роль + claims ----------
const arg = v => v !== null && typeof v === 'object' && !(v instanceof Date) && !(Array.isArray(v) && v.every(x => typeof x === 'string')) ? JSON.stringify(v) : v;
const sqlCall = (fn, a) => [`select x from public.${fn}(${Object.keys(a).map((k, i) => `p_${k} => $${i + 1}`)}) x`, Object.values(a).map(arg)];
class DB {
  constructor(name) { this.name = name; this.su = mkPool(name, 6); this.api = mkPool(name, CONNS); }
  q(sql, p) { return this.su.query(sql, p).then(r => r.rows); }
  async one(sql, p) { const r = (await this.q(sql, p))[0]; return r && Object.values(r)[0]; }
  async as(uid, sql, p) {
    const c = await this.api.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`,
        [uid ? 'authenticated' : 'anon', uid ? JSON.stringify({ sub: uid, role: 'authenticated' }) : '']);
      const r = await c.query(sql, p); await c.query('commit'); return r.rows;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }
  async rpc(uid, fn, a) { return (await this.as(uid, ...sqlCall(fn, a)))[0]?.x; }
  async slots(uid, a) {
    return this.as(uid, `select starts_at, to_char(local_start,'YYYY-MM-DD HH24:MI') l, total, staff_ids from public.get_free_slots(${Object.keys(a).map((k, i) => `p_${k} => $${i + 1}`)})`, Object.values(a).map(arg));
  }
  async ins(uid, table, row) {
    const k = Object.keys(row);
    return Object.values((await this.as(uid, `insert into public.${table} (${k}) values (${k.map((_, i) => '$' + (i + 1))}) returning *`, Object.values(row)))[0])[0];
  }
}
const code = e => e.code === 'P0001' ? e.message : e.code;
const err = async (p, want, name) => { try { await p; ok(false, name, `помилки не було, очікували ${want}`); } catch (e) { eq(code(e), want, name); } };

// ---------- бази ----------
console.log((await root.query('select version()')).rows[0].version);
// Середовище ЯК У SUPABASE, ДО накатування: ролі вже є, міграцію веде НЕ суперкористувач, pgcrypto в extensions,
// а дефолтні привілеї роздають anon усе, що з'явиться в public.
await root.query(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create role sb_owner login password 'pw' nosuperuser createrole bypassrls; grant anon, authenticated, service_role to sb_owner`);
await root.query('create database tpl owner sb_owner');
{ const s = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'pw', database: 'tpl' }); await s.connect();
  await s.query(`create schema extensions; grant all on schema extensions to sb_owner; grant usage on schema extensions to anon, authenticated, service_role;
    create extension pgcrypto with schema extensions; grant usage on schema public to anon, authenticated, service_role;
    alter default privileges for role sb_owner in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges for role sb_owner in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges for role sb_owner in schema public grant all on sequences to anon, authenticated, service_role`);
  // Сховище фото: лише те, на що спираються політики (те саме, що в pg.mjs)
  await s.query(`create schema storage authorization sb_owner; grant usage on schema storage to anon, authenticated, service_role;
    create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, unique (bucket_id, name));
    alter table storage.buckets owner to sb_owner; alter table storage.objects owner to sb_owner; alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated, service_role`);
  await s.end();
  const c = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'sb_owner', password: 'pw', database: 'tpl' }); await c.connect();
  await c.query('create table public._probe (id bigint generated always as identity)');       // доказ, що пастка справді ввімкнена
  const probe = (await c.query(`select has_table_privilege('anon','public._probe','select,insert,delete') p`)).rows[0].p; await c.query('drop table public._probe');
  if (!probe) throw new Error('модель Supabase не ввімкнулась');
  for (const f of FILES) {
    const text = fs.readFileSync(path.join(MIG, f), 'utf8');
    try { await c.query('begin;' + text + ';commit'); } catch (e) { console.error(`${f}: рядок ${text.slice(0, e.position - 6).split('\n').length}: ${e.message}`, e.where || ''); process.exit(1); }
  }
  // Застосунок змінює бізнес лише через save_business. Ці тести пишуть у таблицю напряму, тож дозволяємо їм перевірки фото
  for (const f of ['photo_ok(uuid,text,text)', 'cover_ok(uuid,text)', 'works_ok(uuid,text[])']) if (FILES.length > 3) await c.query(`grant execute on function internal.${f} to authenticated`);
  await c.end(); }
const clone = async n => { await root.query(`create database ${n} template tpl owner sb_owner`); return new DB(n); };

// ---------- конструктор бізнесу (усе через RLS під власником) ----------
const ADMIN = uuid();
async function biz(db, slug, { hours = ['09:00', '18:00'], days = [1, 2, 3, 4, 5, 6, 7], set = {}, tz = 'Europe/Kyiv', trial = false } = {}) {
  const owner = uuid();
  const r = await db.rpc(owner, 'create_business', { name: slug, slug, tz });
  const B = { db, owner, id: r.business_id, loc: r.location_id, tz };
  await db.q('insert into platform_admins values ($1) on conflict do nothing', [ADMIN]);
  if (!trial) await db.rpc(ADMIN, 'set_business_status', { business_id: B.id, status: 'active' });
  const s = { min_notice_min: 0, max_advance_days: 730, cancel_deadline_min: 1440, max_open_per_client: null, ...set };
  await db.as(owner, `update businesses set ${Object.keys(s).map((k, i) => `${k}=$${i + 2}`)} where id=$1`, [B.id, ...Object.values(s)]);
  B.ins = (t, row) => db.ins(owner, t, { business_id: B.id, ...row });
  B.hours = async (res, h, dd = days) => { for (const d of dd) await B.ins('working_hours', { location_id: B.loc, resource_id: res, weekday: d, start_time: h[0], end_time: h[1] }); };
  if (hours) await B.hours(null, hours);
  B.res = (kind, name, o = {}) => db.as(owner, `insert into resources (business_id, location_id, kind, name, level_id, pool_id, sort) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [B.id, B.loc, kind, name, o.level_id || null, o.pool_id || null, o.sort || 0]).then(r => r[0].id);
  // segs: число або [[kind, хв, staff, room, equip]...]; needs: [[kind, qty, {pool|list}, buffers]]; staff: [id | {id, price, duration_min}]
  B.svc = async (name, segs, o = {}) => {
    const { needs = [['staff', 1]], staff = [], ...cols } = o;
    const id = await B.ins('services', { name, price: 50000, step_min: 15, buffer_after_min: 0, ...cols });
    if (typeof segs === 'number') segs = [['work', segs]];
    for (const [i, [k, m, s = true, r = true, e = true]] of segs.entries())
      await db.as(owner, 'insert into service_segments values ($1,$2,$3,$4,$5,$6,$7,$8)', [B.id, id, i, k, m, s, r, e]);
    for (const [kind, qty, src = {}, buf = {}] of needs) {
      const rq = await B.ins('service_resource_requirements', { service_id: id, kind, qty, pool_id: src.pool || null, ...buf });
      for (const x of src.list || []) await db.as(owner, 'insert into requirement_resources values ($1,$2,$3)', [B.id, rq, x]);
    }
    for (const x of staff) await db.as(owner, 'insert into service_staff values ($1,$2,$3,$4,$5)', [B.id, id, x.id || x, x.price ?? null, x.duration_min ?? null]);
    return id;
  };
  B.t = s => db.one('select $1::timestamp at time zone $2', [s, tz]);
  B.book = async (items, start, o = {}) => db.rpc(o.uid || null, 'create_booking', { business_id: B.id, client: o.client || { name: 'Клієнт', phone: '+380501112233' },
    items: Array.isArray(items) ? items : [items], start: typeof start === 'string' ? await B.t(start) : start, idempotency_key: o.key || uuid(), ...(o.args || {}) });
  B.free = async (items, from, to = from, o = {}) => (await db.slots(o.uid || null, { business_id: B.id, items: Array.isArray(items) ? items : [items], from, to, ...(o.args || {}) }));
  B.staff = async (fn, a) => db.rpc(owner, fn, a);
  return B;
}
const cancel = (B, v, tok = v.manage_token) => B.db.rpc(null, 'cancel_booking', { visit_id: v.visit_id, token: tok });
const names = v => v.items.flatMap(i => i.resources.map(r => r.name));
const times = r => r.map(x => x.l.slice(11));

const db = await clone('main_t');
// Базовий понеділок ≥ 14 днів уперед; day(k) — рядок дати
const base = await db.one(`select to_char(date_trunc('week', now() + interval '21 days'), 'YYYY-MM-DD')`);
const day = k => new Date(Date.parse(base) + k * 864e5).toISOString().slice(0, 10);

// =================== 10 БІЗНЕСІВ ===================
await section('1. Салон: рівні, кабінети, кілька послуг, фарбування з витримкою', async () => {
  const B = await biz(db, 'salon');
  const top = await B.ins('staff_levels', { name: 'Топ' }), jun = await B.ins('staff_levels', { name: 'Молодший' });
  const olya = await B.res('staff', 'Оля', { level_id: top }), ira = await B.res('staff', 'Іра', { level_id: jun }), nata = await B.res('staff', 'Ната', { level_id: jun });
  const c1 = await B.res('room', 'Крісло 1'), c2 = await B.res('room', 'Крісло 2');
  const chairs = ['room', 1, { list: [c1, c2] }];
  const cut = await B.svc('Стрижка', 60, { price: 40000, needs: [['staff', 1], chairs], staff: [olya, ira, { id: nata, price: 45000, duration_min: 45 }] });
  await B.db.as(B.owner, 'insert into service_levels values ($1,$2,$3,$4,$5)', [B.id, cut, top, 70000, 50]);
  const color = await B.svc('Фарбування', [['work', 60], ['processing', 40, false], ['work', 30]], { price: 150000, needs: [['staff', 1], chairs], staff: [olya, ira] });
  const d = day(0);

  const v1 = await B.book({ service_id: cut, staff_ids: [olya] }, `${d} 09:00`);
  eq([v1.total, (new Date(v1.ends_at) - new Date(v1.starts_at)) / 6e4], [70000, 50], 'рівень дає ціну й тривалість');
  const v2 = await B.book({ service_id: cut, staff_ids: [nata] }, `${d} 09:00`);
  eq([v2.total, (new Date(v2.ends_at) - new Date(v2.starts_at)) / 6e4], [45000, 45], 'майстер перекриває базу');
  await err(B.book({ service_id: cut, staff_ids: [ira] }, `${d} 09:00`), 'SLOT_TAKEN', 'майстер вільний, але крісел лише два');
  await err(B.book({ service_id: color, staff_ids: [nata] }, `${d} 12:00`), 'STAFF_CANNOT_DO_SERVICE', 'майстер не робить послугу');
  await err(B.book({ service_id: cut, staff_ids: [olya], resource_ids: [ira] }, `${d} 12:00`), 'BAD_INPUT', 'двоє обраних на одне місце');

  const f = await B.book({ service_id: color, staff_ids: [ira] }, `${d} 11:00`);                 // робота 11–12, витримка 12–12:40, робота –13:10
  ok(!!f, 'фарбування записано');
  await B.db.as(B.owner, 'update service_staff set duration_min=40 where service_id=$1 and resource_id=$2', [cut, ira]);
  const inside = await B.book({ service_id: cut, staff_ids: [ira] }, `${d} 12:00`);
  ok(!!inside, 'під час витримки майстер бере іншого клієнта');
  ok(names(inside).find(n => n.startsWith('Крісло')) !== names(f).find(n => n.startsWith('Крісло')), 'але в іншому кріслі: перше зайняте клієнткою');
  await err(B.book({ service_id: cut, staff_ids: [ira] }, `${d} 12:15`), 'SLOT_TAKEN', 'другий у ту саму витримку не влазить');

  const multi = await B.book([{ service_id: cut, staff_ids: [olya] }, { service_id: color, staff_ids: [ira] }], `${d} 14:00`);
  eq([multi.items.length, multi.items[1].starts_at === multi.items[0].ends_at, multi.total], [2, true, 220000], 'дві послуги, два майстри, впритул');
  const n0 = await B.db.one('select count(*) from visits where business_id=$1', [B.id]);
  await err(B.book([{ service_id: cut, staff_ids: [nata] }, { service_id: cut, staff_ids: [ira] }], `${d} 14:00`), 'SLOT_TAKEN', 'друга послуга зайнята → все або нічого');
  eq(await B.db.one('select count(*) from visits where business_id=$1', [B.id]), n0, 'жодного напівзапису');
  const par = await B.book([{ service_id: cut, staff_ids: [olya] }, { service_id: cut, staff_ids: [nata], parallel: true }], `${d} 17:00`);
  eq(par.items[0].starts_at, par.items[1].starts_at, 'дві послуги одночасно двома майстрами');
  await err(B.book({ service_id: cut, staff_ids: [ira] }, `${d} 17:30`), 'OUTSIDE_HOURS', 'не встигає до закриття');
  await err(B.book({ service_id: cut }, `${d} 10:07`), 'BAD_START', 'час не на сітці');
  await err(B.book({ service_id: cut, price: 1, snapshot: { price: 1, plan: [] } }, `${day(1)} 10:00`, { args: { expected_total: 1 } }), 'PRICE_CHANGED', 'ціну з клієнта не підсунути');
  await err(B.book({ service_id: cut }, new Date(Date.now() - 36e5)), 'TOO_SOON', 'минуле');

  // слот → запис: перший показаний слот і ціна «будь-кого» збігаються з фактом
  const sl = await B.free({ service_id: cut }, day(2)); let same = 0;
  for (const s of [sl[0], sl[Math.floor(sl.length / 2)], sl.at(-1)]) { const v = await B.book({ service_id: cut }, s.starts_at, { args: { expected_total: s.total } }); same += v.total === s.total; await cancel(B, v); }
  eq(same, 3, 'показаний слот завжди можна забронювати за показану ціну');
  // повна звірка: кожен крок дня або є у слотах і бронюється, або нема і не бронюється
  let mism = 0; const list = new Set(times(await B.free({ service_id: cut, staff_ids: [ira] }, d)));
  for (let m = 9 * 60; m < 18 * 60; m += 15) {
    const h = `${String(m / 60 | 0).padStart(2, 0)}:${String(m % 60).padStart(2, 0)}`; let can = false;
    try { const v = await B.book({ service_id: cut, staff_ids: [ira] }, `${d} ${h}`); can = true; await cancel(B, v); } catch { }
    if (can !== list.has(h)) mism++;
  }
  eq(mism, 0, 'get_free_slots ⇔ create_booking на всіх 36 кроках дня');

  // пауза
  const wax = await B.svc('Віск', 30, { needs: [['staff', 1]], staff: [nata], buffer_after_min: 10, step_min: 5 });
  await B.book({ service_id: wax }, `${day(3)} 10:00`);
  await err(B.book({ service_id: wax }, `${day(3)} 10:35`), 'SLOT_TAKEN', 'у паузу не стати');
  await B.book({ service_id: wax }, `${day(3)} 10:40`); passed++;
  const two = await B.book([{ service_id: wax }, { service_id: wax }], `${day(3)} 12:00`);
  eq(two.items[1].starts_at, two.items[0].ends_at, 'між послугами одного візиту паузи нема');
  await B.book({ service_id: wax }, `${day(3)} 17:30`); ok(true, 'пауза після закриття дозволена');
});

await section('2. Парний масаж: 2 майстри + 1 кабінет', async () => {
  const B = await biz(db, 'massage'); const d = day(0);
  const m = []; for (const n of ['М1', 'М2', 'М3', 'М4', 'М5']) m.push(await B.res('staff', n));
  const r1 = await B.res('room', 'К1'), r2 = await B.res('room', 'К2');
  const pair = await B.svc('Парний', 90, { needs: [['staff', 2], ['room', 1, { list: [r1, r2] }]], staff: m, step_min: 30 });
  const solo = await B.svc('Соло', 60, { needs: [['staff', 1], ['room', 1, { list: [r1] }]], staff: m, step_min: 30 });
  const a = await B.book({ service_id: pair }, `${d} 10:00`);
  eq(a.items[0].resources.map(r => r.kind), ['staff', 'staff', 'room'], 'два різні майстри і кабінет');
  const b = await B.book({ service_id: pair }, `${d} 10:00`);
  eq(new Set([...names(a), ...names(b)]).size, 6, 'другий сеанс — інші 4 майстри/кабінети');
  await err(B.book({ service_id: pair }, `${d} 10:00`), 'SLOT_TAKEN', 'третій: майстер один, кабінету нема');
  await err(B.book({ service_id: solo }, `${d} 10:30`), 'SLOT_TAKEN', 'соло без вільного К1');
  const w = await B.book({ service_id: pair, staff_ids: [m[4]] }, `${d} 13:00`);
  ok(names(w).includes('М5') && w.items[0].resources.length === 3, 'один обраний + один будь-хто');
  await err(B.book({ service_id: solo, resource_ids: [r2] }, `${d} 15:00`), 'RESOURCE_NOT_SUITABLE', 'кабінет не підходить');
});

await section('3. Клініка: лікар + кабінет + апарат', async () => {
  const B = await biz(db, 'clinic'); const d = day(0);
  const d1 = await B.res('staff', 'Др1'), d2 = await B.res('staff', 'Др2'), r1 = await B.res('room', 'Каб1'), r2 = await B.res('room', 'Каб2'), uzi = await B.res('equipment', 'УЗД');
  // апарат потрібен лише перші 20 хв
  const s = await B.svc('УЗД', [['work', 20], ['work', 20, true, true, false]], { staff: [d1, d2], needs: [['staff', 1], ['room', 1, { list: [r1, r2] }], ['equipment', 1, { list: [uzi] }]], step_min: 10 });
  const a = await B.book({ service_id: s }, `${d} 09:00`); eq(a.items[0].resources.length, 3, 'три ресурси');
  await err(B.book({ service_id: s }, `${d} 09:10`), 'SLOT_TAKEN', 'лікар і кабінет є, апарат зайнятий');
  const b = await B.book({ service_id: s }, `${d} 09:20`); ok(names(b).includes('УЗД'), 'апарат звільнився раніше за лікаря');
  await B.ins('hours_exceptions', { location_id: B.loc, resource_id: uzi, on_date: day(1), closed: true });
  await err(B.book({ service_id: s }, `${day(1)} 10:00`), 'OUTSIDE_HOURS', 'апарат на повірці');
  await B.ins('hours_exceptions', { location_id: B.loc, on_date: day(2), start_time: '10:00', end_time: '12:00' });
  eq([times(await B.free({ service_id: s }, day(2)))[0], times(await B.free({ service_id: s }, day(2))).at(-1)], ['10:00', '11:20'], 'скорочений день філії');
  await B.ins('hours_exceptions', { location_id: B.loc, on_date: day(3), closed: true });
  eq((await B.free({ service_id: s }, day(3))).length, 0, 'свято: слотів нема');
});

await section('4. Йога: місця і лист очікування', async () => {
  const B = await biz(db, 'yoga'); const d = day(0);
  const t = await B.res('staff', 'Тренер'), h = await B.res('room', 'Зал');
  const y = await B.svc('Йога', 60, { is_class: true, staff: [t], needs: [['staff', 1], ['room', 1, { list: [h] }]], price: 20000 });
  const ind = await B.svc('Індивідуальне', 60, { staff: [t] });
  const S = (await B.staff('create_class_session', { business_id: B.id, service_id: y, start: await B.t(`${d} 18:00`), capacity: 3, allow_outside_hours: true })).session_id;
  await err(B.staff('create_class_session', { business_id: B.id, service_id: y, start: await B.t(`${d} 18:30`), capacity: 3, allow_outside_hours: true }), 'SLOT_TAKEN', 'друге заняття в тому ж залі');
  await err(B.staff('staff_create', { business_id: B.id, client: { name: 'Х', phone: '0500000000' }, items: [{ service_id: ind }], start: await B.t(`${d} 18:15`) }), 'SLOT_TAKEN', 'тренер на групі');
  await err(B.book({ service_id: y }, `${d} 10:00`), 'USE_CLASS_BOOKING', 'групове лише через заняття');
  const seat = (n, o = {}) => db.rpc(null, 'book_class_seat', { business_id: B.id, session_id: S, client: { name: 'К' + n, phone: '+38050000000' + n }, idempotency_key: uuid(), ...o });
  const s1 = await seat(1), s2 = await seat(2, { seats: 2 });
  eq(s2.total, 40000, 'ціна за 2 місця');
  await err(seat(3), 'CLASS_FULL', 'місць нема');
  await err(seat(1), 'ALREADY_BOOKED', 'двічі той самий клієнт');
  const w3 = await seat(3, { join_waitlist: true, seats: 2 }), w4 = await seat(4, { join_waitlist: true });
  eq([w3.status, w4.status], ['waitlisted', 'waitlisted'], 'у черзі');
  await cancel(B, s1);
  const st = async v => (await db.rpc(null, 'get_booking', { visit_id: v.visit_id, token: v.manage_token })).status;
  eq([await st(w3), await st(w4)], ['waitlisted', 'confirmed'], 'звільнилось 1: пара чекає, одиночка стала');
  await cancel(B, s2);
  eq(await st(w3), 'confirmed', 'звільнилось 2: пара стала');
  const r = await B.staff('cancel_class_session', { session_id: S });
  eq(r.affected_visits.length, 2, 'скасування заняття повертає, кого повідомити');
  await B.staff('staff_create', { business_id: B.id, client: { name: 'Х', phone: '0500000000' }, items: [{ service_id: ind }], start: await B.t(`${d} 18:15`) }); ok(true, 'тренер вільний після скасування');
});

await section('5. Репетитор: щотижневі повтори, конфлікт одного з них', async () => {
  const B = await biz(db, 'tutor'); const t = await B.res('staff', 'Репетитор'); const s = await B.svc('Урок', 60, { staff: [t] });
  await B.book({ service_id: s }, `${day(14)} 15:00`);
  const a = { business_id: B.id, client: { name: 'Учень', phone: '0671234567' }, items: [{ service_id: s }], start: await B.t(`${day(0)} 15:00`), count: 5 };
  try { await db.rpc(null, 'create_series', { ...a, idempotency_key: uuid() }); ok(false, 'мав бути SERIES_CONFLICT'); }
  catch (e) { eq([code(e), JSON.parse(e.detail).map(x => [x.local, x.reason])], ['SERIES_CONFLICT', [[`${day(14)}T15:00`, 'SLOT_TAKEN']]], 'названо саме той тиждень'); }
  eq(await db.one('select count(*) from visits where business_id=$1', [B.id]), 1, 'усе або нічого');
  const r = await db.rpc(null, 'create_series', { ...a, idempotency_key: uuid(), skip_conflicts: true });
  eq([r.visits.length, r.conflicts.length, new Set(r.visits.map(v => v.manage_token)).size], [4, 1, 4], 'з пропуском: 4 записи, 4 різні токени');
  await cancel(B, r.visits[1]); ok((await B.free({ service_id: s }, day(7))).some(x => x.l.endsWith('15:00')), 'один із серії скасовується окремо');
});

await section('6. СТО: бокс + механік, 16 робочих годин через ночі й вихідні', async () => {
  const B = await biz(db, 'sto', { days: [1, 2, 3, 4, 5] });
  const m1 = await B.res('staff', 'Механік1'), m2 = await B.res('staff', 'Механік2'), box = await B.res('room', 'Бокс');
  for (const m of [m1, m2]) { await B.hours(m, ['09:00', '13:00'], [1, 2, 3, 4, 5]); await B.hours(m, ['14:00', '18:00'], [1, 2, 3, 4, 5]); }
  const big = await B.svc('Капремонт', 960, { staff: [m1, m2], needs: [['staff', 1], ['room', 1, { list: [box] }]], spans_closed_hours: true, step_min: 60 });
  const oil = await B.svc('Мастило', 60, { staff: [m1, m2], needs: [['staff', 1], ['room', 1, { list: [box] }]], step_min: 60 });
  const diag = await B.svc('Діагностика', 60, { staff: [m1, m2], step_min: 60 });
  const v = await B.book({ service_id: big, staff_ids: [m1] }, `${day(3)} 10:00`);     // Чт 10–18 (7 год), Пт (8 год), Пн 09–10
  eq(await db.one(`select to_char($1::timestamptz at time zone 'Europe/Kyiv','YYYY-MM-DD HH24:MI')`, [v.ends_at]), `${day(7)} 10:00`, 'кінець у понеділок 10:00');
  const al = await db.q(`select r.name, count(*) n, sum(extract(epoch from upper(core)-lower(core))/3600)::float h from allocations a join resources r on r.id=a.resource_id join visit_items i on i.id=a.visit_item_id where i.visit_id=$1 and a.active group by 1 order by 1`, [v.visit_id]);
  eq(al, [{ name: 'Бокс', n: 1, h: 96 }, { name: 'Механік1', n: 5, h: 16 }], 'бокс 96 год поспіль, механік 5 відрізків = 16 год');
  await err(B.book({ service_id: oil, staff_ids: [m2] }, `${day(4)} 11:00`), 'SLOT_TAKEN', 'бокс зайнятий чужою машиною');
  await err(B.book({ service_id: diag, staff_ids: [m1] }, `${day(4)} 11:00`), 'SLOT_TAKEN', 'механік зайнятий');
  ok(!!await B.book({ service_id: diag, staff_ids: [m2] }, `${day(4)} 11:00`), 'другий механік вільний');
  await err(B.book({ service_id: big }, `${day(9)} 13:00`), 'OUTSIDE_HOURS', 'почати в обід не можна');
  const re = await db.rpc(null, 'reschedule_booking', { visit_id: v.visit_id, new_start: await B.t(`${day(8)} 09:00`), token: v.manage_token });
  eq(await db.one(`select to_char($1::timestamptz at time zone 'Europe/Kyiv','YYYY-MM-DD HH24:MI')`, [re.ends_at]), `${day(9)} 18:00`, 'перенесена робота знову 16 РОБОЧИХ годин');
});

await section('7. Виїзний ремонт: дорога як пауза', async () => {
  const B = await biz(db, 'mobile'); const t = await B.res('staff', 'Майстер'); const s = await B.svc('Виїзд', 60, { staff: [t], buffer_before_min: 30, buffer_after_min: 30 }); const d = day(0);
  const v = await B.book({ service_id: s }, `${d} 12:00`);
  eq((new Date(v.ends_at) - new Date(v.starts_at)) / 6e4, 60, 'клієнт бачить 60 хв без дороги');
  eq(await db.one(`select extract(epoch from upper(during)-lower(during))/60 from allocations a join visit_items i on i.id=a.visit_item_id where i.visit_id=$1`, [v.visit_id]).then(Number), 120, 'майстер зайнятий 120 хв');
  await err(B.book({ service_id: s }, `${d} 13:45`), 'SLOT_TAKEN', 'дорога туди + назад = 60 хв між візитами');
  ok(!!await B.book({ service_id: s }, `${d} 14:00`), 'рівно після двох доріг — можна');
  ok(!!await B.book({ service_id: s }, `${d} 09:00`), 'дорога до початку зміни дозволена');
});

await section('8. Оренда залу: 1–4 год, прибирання, A+B', async () => {
  const B = await biz(db, 'hall', { hours: ['08:00', '22:00'] }); const d = day(0);
  const A = await B.res('room', 'A'), Bb = await B.res('room', 'B'), AB = await B.res('room', 'A+B');
  for (const c of [A, Bb]) await db.as(B.owner, 'insert into resource_components values ($1,$2,$3)', [B.id, AB, c]);
  const rent = await B.svc('Оренда', [['work', 60], ['cleanup', 30]], { needs: [['room', 1, { list: [A, Bb, AB] }]], price: 60000, price_per_hour: true, min_duration_min: 60, max_duration_min: 240, duration_step_min: 30, step_min: 30 });
  const a = await B.book({ service_id: rent, resource_ids: [A], duration_min: 150 }, `${d} 10:00`);
  eq([a.total, (new Date(a.ends_at) - new Date(a.starts_at)) / 6e4], [150000, 150], '2,5 год × 600 грн, прибирання клієнту не показано');
  await err(B.book({ service_id: rent, resource_ids: [AB], duration_min: 60 }, `${d} 11:00`), 'SLOT_TAKEN', 'A зайнятий → A+B недоступний');
  await err(B.book({ service_id: rent, resource_ids: [A], duration_min: 60 }, `${d} 12:30`), 'SLOT_TAKEN', 'прибирання');
  const ab = await B.book({ service_id: rent, resource_ids: [AB], duration_min: 60 }, `${d} 13:00`); ok(names(ab)[0] === 'A+B', 'A+B одразу після прибирання');
  await err(B.book({ service_id: rent, resource_ids: [Bb], duration_min: 60 }, `${d} 13:30`), 'SLOT_TAKEN', 'A+B зайняв і B');
  for (const x of [30, 300, 75]) await err(B.book({ service_id: rent, resource_ids: [A], duration_min: x }, `${d} 17:00`), 'BAD_DURATION', `тривалість ${x}`);
  await err(B.book({ service_id: rent, duration_min: 240 }, `${d} 18:00`), 'OUTSIDE_HOURS', 'прибирання має встигнути до закриття');
  await err(B.book([{ service_id: rent, resource_ids: [A], duration_min: 60 }, { service_id: rent, resource_ids: [AB], duration_min: 60, parallel: true }], `${d} 17:00`), 'SLOT_TAKEN', 'A разом з A+B в одному візиті');
  eq(await db.one('select count(*) from allocations where resource_id=$1', [AB]), 0, 'на самому A+B відрізків нема');
  await err(db.as(B.owner, 'insert into resource_components values ($1,$2,$3)', [B.id, A, Bb]), 'BAD_COMPONENT', 'вкладеність заборонена');
});

await section('9. Прокат: 5 однакових велосипедів', async () => {
  const B = await biz(db, 'bikes'); const d = day(0); const pool = await B.ins('resource_pools', { name: 'Вело' });
  for (let i = 1; i <= 5; i++) await B.res('equipment', 'Вело' + i, { pool_id: pool });
  const one = await B.svc('Вело', 60, { needs: [['equipment', 1, { pool }]], min_duration_min: 60, max_duration_min: 480, step_min: 30 });
  const three = await B.svc('Вело×3', 120, { needs: [['equipment', 3, { pool }]], step_min: 30 });
  const v3 = await B.book({ service_id: three }, `${d} 10:00`); eq(new Set(names(v3)).size, 3, 'три різні');
  const v = []; for (let i = 0; i < 2; i++) v.push(await B.book({ service_id: one, duration_min: 60 }, `${d} 10:30`));
  await err(B.book({ service_id: one }, `${d} 10:00`), 'SLOT_TAKEN', 'шостого нема');
  await cancel(B, v[0]); ok(!!await B.book({ service_id: one }, `${d} 10:30`), 'повернули — знову можна');
});

await section('10. Нічний заклад: 20:00–04:00', async () => {
  const B = await biz(db, 'night', { hours: ['20:00', '04:00'], days: [5, 6] }); const t = await B.res('staff', 'Кальянник'); const s = await B.svc('Стіл', 120, { staff: [t], step_min: 60 });
  eq(times(await B.free({ service_id: s }, day(4), day(5))), ['20:00', '21:00', '22:00', '23:00', '00:00', '01:00', '02:00', '20:00', '21:00', '22:00', '23:00'], 'п’ятнична зміна тягнеться в суботу');
  ok(!!await B.book({ service_id: s }, `${day(4)} 23:00`), 'запис через північ');
  await err(B.book({ service_id: s }, `${day(5)} 00:00`), 'SLOT_TAKEN', 'після півночі той самий майстер');
  await err(B.book({ service_id: s }, `${day(5)} 03:00`), 'OUTSIDE_HOURS', 'не встигає до 04:00');
  await B.ins('hours_exceptions', { location_id: B.loc, on_date: day(5), closed: true });
  ok((await B.free({ service_id: s }, day(5))).map(x => x.l.slice(11)).includes('01:00'), 'субота закрита, але хвіст п’ятниці працює');
  eq((await B.free({ service_id: s }, day(6))).length, 0, 'а суботньої зміни (хвіст у неділю) нема');
});

// =================== ЧАС ===================
await section('Перехід на літній/зимовий час, Europe/Kyiv', async () => {
  const y = +(await db.one(`select extract(year from now())::int + 1`));
  const lastSun = m => { const d = new Date(Date.UTC(y, m, 0)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };
  const spring = lastSun(3), autumn = lastSun(10), prev = s => new Date(Date.parse(s) - 864e5).toISOString().slice(0, 10);
  const off = await db.q(`select extract(epoch from ($1::timestamp at time zone 'UTC') - ($1::timestamp at time zone 'Europe/Kyiv'))/3600 h`, [`${spring} 12:00`]);
  eq(+off[0].h, 3, `tzdata знає про літній час ${spring}`);
  const B = await biz(db, 'dst', { hours: ['22:00', '06:00'] }); const t = await B.res('staff', 'Ніч'); const s = await B.svc('Година', 60, { staff: [t], step_min: 60 });
  const night = async d => (await db.slots(null, { business_id: B.id, items: [{ service_id: s }], from: d, to: new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10) })).filter(x => x.l >= `${d} 22:00` && x.l < new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10) + ' 22:00');
  const sp = await night(prev(spring)), au = await night(prev(autumn));
  eq(times(sp), ['22:00', '23:00', '00:00', '01:00', '02:00', '04:00', '05:00'], 'весна: 7 годин, 03:00 не існує');
  eq(times(au), ['22:00', '23:00', '00:00', '01:00', '02:00', '03:00', '03:00', '04:00', '05:00'], 'осінь: 9 годин, 03:00 двічі');
  const two = au.filter(x => x.l.endsWith('03:00')); await B.book({ service_id: s }, two[0].starts_at); await B.book({ service_id: s }, two[1].starts_at); ok(true, 'обидві «третьої ночі» — різні слоти');
  await err(B.book({ service_id: s }, two[1].starts_at), 'SLOT_TAKEN', 'але кожна — один раз');
  const D = await biz(db, 'dst2'); const t2 = await D.res('staff', 'Т'); const s2 = await D.svc('Урок', 60, { staff: [t2] });
  const r = await db.rpc(null, 'create_series', { business_id: D.id, client: { name: 'У', phone: '0671234567' }, items: [{ service_id: s2 }], start: await D.t(`${prev(autumn)} 17:00`), count: 3, idempotency_key: uuid() });
  eq([r.visits.map(v => v.local_start.slice(11)), (new Date(r.visits[1].starts_at) - new Date(r.visits[0].starts_at)) / 36e5], [['17:00', '17:00', '17:00'], 169], 'щотижня о 17:00 місцевого, між ними 169 год');
});

// =================== ЖИТТЄВИЙ ЦИКЛ ===================
await section('Перенесення, скасування, відпустка, обмін, версії', async () => {
  const B = await biz(db, 'life'); const [a, b, c] = [await B.res('staff', 'А'), await B.res('staff', 'Б'), await B.res('staff', 'В')]; const d = day(0);
  const s = await B.svc('П', 60, { staff: [a, b], price: 100 }), only = await B.svc('Лише А', 60, { staff: [a] });
  const v = await B.book({ service_id: s, staff_ids: [a] }, `${d} 10:00`), w = await B.book({ service_id: s, staff_ids: [b] }, `${d} 12:00`);
  await db.as(B.owner, 'update services set price=999 where id=$1', [s]);
  const T = h => B.t(`${d} ${h}`), re = async (x, h, o = {}) => db.rpc(null, 'reschedule_booking', { visit_id: x.visit_id, new_start: await T(h), token: x.manage_token, ...o });
  const r1 = await re(v, '10:30', { expected_version: 1 }); eq([r1.version, r1.total], [2, 100], 'на пів години (перетин із собою), ціна зі знімка');
  await err(re(v, '11:00', { expected_version: 1 }), 'VERSION_CONFLICT', 'стара версія');
  await err(db.rpc(null, 'reschedule_booking', { visit_id: v.visit_id, new_start: await T('15:00'), token: 'x'.repeat(64) }), 'NOT_FOUND', 'чужий токен');
  await err(db.rpc(null, 'get_booking', { visit_id: v.visit_id }), 'NOT_FOUND', 'без токена');
  const free = await db.slots(null, { business_id: B.id, items: [], from: d, to: d, visit_id: v.visit_id, token: v.manage_token }); ok(times(free).includes('10:45'), 'слоти для перенесення не рахують себе зайнятим');
  // обмін
  const sw = await B.staff('swap_visits', { visit_a: v.visit_id, visit_b: w.visit_id }); eq(sw.map(x => names(x)[0]), ['Б', 'А'], 'обмін майстрами');
  await B.staff('swap_visits', { visit_a: v.visit_id, visit_b: w.visit_id, what: 'time' }); eq((await B.staff('get_booking', { visit_id: v.visit_id })).local_start.slice(11), '12:00', 'обмін часом');
  await B.staff('swap_visits', { visit_a: v.visit_id, visit_b: w.visit_id, what: 'time' });
  await err(B.staff('reassign_booking', { visit_id: v.visit_id, from_resource: b, to_resource: c }), 'STAFF_CANNOT_DO_SERVICE', 'переназначити на того, хто не вміє');
  const o = await B.book({ service_id: only }, `${d} 10:00`);
  await err(B.staff('reassign_booking', { visit_id: v.visit_id, from_resource: b, to_resource: a }), 'SLOT_TAKEN', 'переназначити на зайнятого');
  await cancel(B, o); eq(names(await B.staff('reassign_booking', { visit_id: v.visit_id, from_resource: b, to_resource: a }))[0], 'А', 'переназначено');
  // відпустка: v (А, 10:30) і w (А, 12:00) всередині
  const off = await B.staff('add_timeoff', { resource_id: a, from: await T('10:00'), to: await T('15:00') });
  eq(off.affected_visits.map(x => x.visit_id), [v.visit_id, w.visit_id], 'повернула обидва зачеплені візити');
  eq((await B.staff('get_booking', { visit_id: v.visit_id })).status, 'confirmed', 'нічого не скасовано мовчки');
  await err(B.book({ service_id: only }, `${d} 13:30`), 'SLOT_TAKEN', 'вільний час відпустки закрито');
  await err(re(v, '10:45'), 'SLOT_TAKEN', 'усередині відпустки не перенести');
  await cancel(B, v); await err(B.book({ service_id: only }, `${d} 10:30`), 'SLOT_TAKEN', 'після скасування діра закривається відпусткою');
  const off2 = await B.staff('add_timeoff', { resource_id: a, from: await T('14:00'), to: await T('16:00'), kind: 'block' });
  await B.staff('remove_timeoff', { timeoff_id: off.timeoff_ids[0] });
  await err(B.book({ service_id: only }, `${d} 14:00`), 'SLOT_TAKEN', 'знята відпустка відкрила час, але блок під нею тримає');
  ok(!!await B.book({ service_id: only }, `${d} 10:30`), 'а решта вільна'); await B.staff('remove_timeoff', { timeoff_id: off2.timeoff_ids[0] });
  // ручний запис
  const man = async (h, o = {}) => B.staff('staff_create', { business_id: B.id, client: { name: 'Т', phone: '0931112233' }, items: [{ service_id: only }], start: await T(h), staff_notes: 'СЕКРЕТ', ...o });
  ok(!!await man('19:10'), 'поза графіком і сіткою'); await err(man('19:30'), 'SLOT_TAKEN', 'але без накладки'); await err(man('20:30', { allow_outside_hours: false }), 'OUTSIDE_HOURS', 'з перевіркою графіка');
  // дедлайн
  await db.as(B.owner, 'update businesses set cancel_deadline_min=60*24*60 where id=$1', [B.id]);
  const l = await B.book({ service_id: s, staff_ids: [b] }, `${day(1)} 10:00`);
  eq((await cancel(B, l)).status, 'cancel_requested', 'після дедлайну — запит'); await err(B.book({ service_id: s, staff_ids: [b] }, `${day(1)} 10:00`), 'SLOT_TAKEN', 'час ще тримається');
  await err(re(l, '16:00'), 'WRONG_STATUS', 'і перенести не можна');
  eq((await B.staff('cancel_booking', { visit_id: l.visit_id })).status, 'cancelled', 'персонал підтвердив'); eq((await cancel(B, l)).status, 'cancelled', 'повторне скасування безпечне');
  // аудит і майстер-користувач
  ok(await db.one(`select count(*) from audit_log where row_id=$1 and actor=$2`, [l.visit_id, B.owner]) > 0, 'журнал знає, хто скасував');
  const mu = uuid(); await db.q('insert into users values ($1)', [mu]); await db.as(B.owner, `insert into memberships values ($1,$2,'staff',$3,false,true)`, [B.id, mu, b]);
  await err(db.rpc(mu, 'add_timeoff', { resource_id: a, from: await T('06:00'), to: await T('07:00') }), 'FORBIDDEN', 'майстер не чіпає чужий календар');
  ok(!!await db.rpc(mu, 'add_timeoff', { resource_id: b, from: await T('06:00'), to: await T('07:00') }), 'свій — може');
  await err(db.rpc(mu, 'staff_create', { business_id: B.id, client: { name: 'Т', phone: '0931112233' }, items: [{ service_id: s }], start: await T('17:00') }), 'FORBIDDEN', 'і записує лише до себе');
});

// =================== АКАУНТИ, ДОСТУП ===================
await section('Акаунт клієнта: чужі записи, токен, нотатки', async () => {
  const B = await biz(db, 'acc1'), C = await biz(db, 'acc2'); const d = day(0), PH = '+380671234567';
  const s = await B.svc('П', 60, { staff: [await B.res('staff', 'А')] }), s2 = await C.svc('П', 60, { staff: [await C.res('staff', 'А')] });
  const A = uuid(), X = uuid(); await db.rpc(A, 'register_customer', { name: 'Анна', phone: PH }); await db.rpc(X, 'register_customer', { name: 'Хакер', phone: PH });
  const guest = await B.book({ service_id: s }, `${d} 09:00`, { client: { name: 'Анна', phone: PH } });
  const va = await B.book({ service_id: s }, `${d} 10:00`, { uid: A, client: { name: 'Анна', phone: PH } }), va2 = await C.book({ service_id: s2 }, `${d} 10:00`, { uid: A, client: { name: 'Анна', phone: PH } });
  const vx = await B.book({ service_id: s }, `${d} 11:00`, { uid: X, client: { name: 'Хакер', phone: PH } });
  const mine = async u => (await db.as(u, 'select x from my_bookings() x')).map(r => r.x.visit_id).sort();
  eq(await mine(A), [va.visit_id, va2.visit_id].sort(), 'А бачить свої у двох бізнесах, без гостьового'); eq(await mine(X), [vx.visit_id], 'Х з тим самим телефоном — лише свій');
  await err(db.rpc(X, 'get_booking', { visit_id: va.visit_id }), 'NOT_FOUND', 'Х не відкриє запис А'); await err(db.rpc(X, 'cancel_booking', { visit_id: va.visit_id }), 'NOT_FOUND', 'і не скасує');
  await db.rpc(A, 'claim_booking', { manage_token: guest.manage_token }); eq((await mine(A)).length, 3, 'claim за токеном'); await db.rpc(A, 'claim_booking', { manage_token: guest.manage_token }); ok(true, 'повторний claim безпечний');
  await err(db.rpc(X, 'claim_booking', { manage_token: guest.manage_token }), 'ALREADY_CLAIMED', 'claim не відбирає'); await err(db.rpc(X, 'claim_booking', { manage_token: 'f'.repeat(64) }), 'NOT_FOUND', 'вигаданий токен');
  await err(db.rpc(null, 'claim_booking', { manage_token: guest.manage_token }), '42501', 'анонім не може claim'); await err(db.rpc(null, 'my_bookings', {}), '42501', 'анонім без my_bookings');
  // одночасний claim двома акаунтами
  const g2 = await B.book({ service_id: s }, `${d} 12:00`, { client: { name: 'Г', phone: PH } }); const rr = await Promise.allSettled([A, X, A, X, A, X].map(u => db.rpc(u, 'claim_booking', { manage_token: g2.manage_token })));
  const own = await db.one('select customer_account_id from visits where id=$1', [g2.visit_id]); eq(rr.map((r, i) => r.status === 'fulfilled' === ([A, X][i % 2] === own)).every(Boolean), true, 'гонка claim: рівно один власник');
  // нотатки персоналу
  await db.q(`update visits set staff_notes='СЕКРЕТ' where id=$1`, [va.visit_id]); await db.q(`update clients set staff_notes='СЕКРЕТ' where business_id=$1`, [B.id]);
  const seen = JSON.stringify([await db.as(A, 'select x from my_bookings() x'), await db.rpc(A, 'get_booking', { visit_id: va.visit_id }), await db.rpc(null, 'get_booking', { visit_id: va.visit_id, token: va.manage_token }), await db.rpc(null, 'get_public_business', { slug: 'acc1' })]);
  ok(!seen.includes('СЕКРЕТ') && !seen.includes('staff_notes'), 'клієнт не бачить нотаток'); eq((await db.as(A, 'select * from visits')).length + (await db.as(A, 'select * from clients')).length + (await db.as(A, 'select * from customer_accounts')).length, 1, 'напряму з таблиць — лише власний акаунт');
  eq((await db.rpc(A, 'cancel_booking', { visit_id: va.visit_id })).status, 'cancelled', 'зі свого акаунта — без токена');
  eq((await db.one('select count(*) from customer_accounts c join users u on u.id=c.id')), 0, 'клієнти й персонал окремо'); await db.rpc(B.owner, 'register_customer', { name: 'Власник', phone: PH }); ok(true, 'власник може бути й клієнтом');
});

await section('Контакт клієнта: телефон, пошта, без контакту', async () => {
  const B = await biz(db, 'contact'), m = await B.res('staff', 'М'), s = await B.svc('П', 30, { staff: [m] }), it = { service_id: s };
  const set = o => db.as(B.owner, `update businesses set ${Object.keys(o).map((k, i) => `${k}=$${i + 2}`)} where id=$1`, [B.id, ...Object.values(o)]);
  eq(await db.one(`select contact_required from businesses where id=$1`, [B.id]), 'phone', 'за замовчуванням потрібен телефон');
  await err(B.book(it, `${day(0)} 09:00`, { client: { name: 'А' } }), 'CONTACT_REQUIRED', 'онлайн без телефону');
  await err(B.book(it, `${day(0)} 09:00`, { client: { name: 'А', email: 'a@b.co' } }), 'CONTACT_REQUIRED', 'пошти замало');
  await err(B.book(it, `${day(0)} 09:00`, { client: { phone: '+380501110000' } }), 'BAD_INPUT', 'онлайн без імені');
  await err(B.book(it, `${day(0)} 09:00`, { client: { name: 'А', phone: '12' } }), 'BAD_INPUT', 'кривий телефон');
  await set({ contact_required: 'email' }); await err(B.book(it, `${day(0)} 09:00`), 'CONTACT_REQUIRED', 'онлайн-курс: телефону замало');
  await err(B.book(it, `${day(0)} 09:00`, { client: { name: 'А', email: 'крива' } }), 'BAD_INPUT', 'крива пошта');
  ok(!!await B.book(it, `${day(0)} 09:00`, { client: { name: 'А', email: 'A@b.co' } }), 'лише пошта'); await B.book(it, `${day(0)} 09:30`, { client: { name: 'А', email: 'a@B.co' } });
  eq(await db.one(`select count(*) from clients where business_id=$1`, [B.id]), 1, 'одна картка на пошту, регістр не важить');
  await set({ contact_required: 'any' }); ok(!!await B.book(it, `${day(0)} 10:00`), 'будь-що: телефон'); await err(B.book(it, `${day(0)} 10:30`, { client: { name: 'А' } }), 'CONTACT_REQUIRED', 'зовсім без контакту онлайн не можна');
  const st = async (t, c) => B.staff('staff_create', { business_id: B.id, client: c, items: [it], start: await B.t(`${day(0)} ${t}`) });
  const a = await st('11:00', {}), b = await st('11:30', {}); eq([a.client_name, b.client_name], ['Без імені', 'Без імені'], 'власник записує без імені й телефону');
  eq(await db.one(`select count(distinct client_id) from visits where id = any($1)`, [[a.visit_id, b.visit_id]]), 2, 'безіменні не зливаються в одну людину');
  await err(st('11:00', {}), 'SLOT_TAKEN', 'але накладки й тут немає');
  await set({ contact_required: 'phone', max_open_per_client: 3 }); const c = { name: 'Спам', phone: '+380670000002' }, T = ['12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30'];
  const r = tally(await Promise.allSettled(T.map(t => B.book(it, `${day(0)} ${t}`, { client: c })))); eq(r, { ok: 3, TOO_MANY_BOOKINGS: 5 }, '8 одночасних з одного номера → рівно 3');
  ok(!!await B.book(it, `${day(0)} 16:00`, { client: { name: 'Інша', phone: '+380670000001' } }), 'іншій людині не заважає');
});
await section('Реєстрація бізнесу, пробний ліміт, призупинення', async () => {
  const B = await biz(db, 'trial', { trial: true }); const d = day(0);
  eq(await db.as(B.owner, `select status::text, (select role::text from memberships where business_id=b.id) r from businesses b`), [{ status: 'trial', r: 'owner' }], 'власник + trial');
  await err(db.as(B.owner, `update businesses set status='active' where id=$1`, [B.id]), '42501', 'сам собі статус не змінить'); await err(db.as(B.owner, `update businesses set trial_daily_limit=9999 where id=$1`, [B.id]), '42501', 'і ліміт теж');
  await err(db.rpc(B.owner, 'set_business_status', { business_id: B.id, status: 'active' }), 'FORBIDDEN', 'не платформний адмін'); await err(db.rpc(uuid(), 'create_business', { name: 'x', slug: 'trial' }), 'SLUG_TAKEN', 'зайнята адреса'); await err(db.rpc(null, 'create_business', { name: 'x', slug: 'xx' }), '42501', 'анонім');
  const st = []; for (let i = 0; i < 40; i++) st.push(await B.res('staff', 'С' + i)); const s = await B.svc('П', 60, { staff: st }); const start = await B.t(`${d} 10:00`);
  await db.q('update businesses set trial_daily_limit=7 where id=$1', [B.id]);
  const r = await Promise.allSettled(Array.from({ length: 40 }, () => B.book({ service_id: s }, start)));
  eq([r.filter(x => x.status === 'fulfilled').length, r.filter(x => x.status === 'rejected' && code(x.reason) === 'DAILY_LIMIT').length], [7, 33], '40 одночасних при ліміті 7 → рівно 7');
  ok(!!await B.staff('staff_create', { business_id: B.id, client: { name: 'Т', phone: '0931112233' }, items: [{ service_id: s }], start }), 'ручні записи ліміт не чіпає');
  const v = r.find(x => x.status === 'fulfilled').value; await db.rpc(ADMIN, 'set_business_status', { business_id: B.id, status: 'suspended', reason: 'спам' });
  await err(B.book({ service_id: s }, start), 'BUSINESS_SUSPENDED', 'нові онлайн-записи відхилено'); await err(B.free({ service_id: s }, d), 'BUSINESS_SUSPENDED', 'слоти теж');
  eq((await db.rpc(null, 'get_booking', { visit_id: v.visit_id, token: v.manage_token })).status, 'confirmed', 'наявний запис видно'); eq((await db.as(B.owner, 'select id from visits')).length, 8, 'і персоналу'); eq((await cancel(B, v)).status, 'cancelled', 'і скасувати можна');
});

await section('Ізоляція: бізнес А ↔ ресурс Б', async () => {
  const A = await biz(db, 'iso-a'), B = await biz(db, 'iso-b'); const ra = await A.res('staff', 'А'), rb = await B.res('staff', 'Б'); const sa = await A.svc('ПА', 60, { staff: [ra] }), sb = await B.svc('ПБ', 60, { staff: [rb] }); const d = day(0);
  const v = await B.book({ service_id: sb }, `${d} 10:00`);
  let rows = 0; for (const t of ['resources', 'services', 'visits', 'visit_items', 'visit_item_resources', 'allocations', 'clients', 'service_staff', 'working_hours', 'locations', 'businesses', 'audit_log', 'memberships', 'timeoffs'])
    rows += (await db.as(A.owner, `select 1 from ${t} where ${t === 'businesses' ? 'id' : 'business_id'}=$1`, [B.id])).length;
  eq(rows, 0, 'власник А не бачить жодного рядка Б у 14 таблицях');
  await err(A.book({ service_id: sb }, `${d} 10:00`), 'UNKNOWN_SERVICE', 'послуга Б через А'); await err(A.book({ service_id: sa, staff_ids: [rb] }, `${d} 11:00`), 'UNKNOWN_RESOURCE', 'майстер Б через А');
  await err(A.book({ service_id: sa }, `${d} 11:00`, { args: { location_id: B.loc } }), 'UNKNOWN_LOCATION', 'філія Б через А');
  await err(A.staff('add_timeoff', { resource_id: rb, from: await A.t(`${d} 10:00`), to: await A.t(`${d} 11:00`) }), 'UNKNOWN_RESOURCE', 'відпустка на ресурс Б');
  await err(A.staff('staff_create', { business_id: B.id, client: { name: 'Т', phone: '0931112233' }, items: [{ service_id: sb }], start: await A.t(`${d} 15:00`) }), 'FORBIDDEN', 'ручний запис у Б');
  for (const [f, a] of [['cancel_booking', {}], ['get_booking', {}], ['reassign_booking', { from_resource: rb, to_resource: ra }], ['swap_visits', null]]) await err(A.staff(f, a ? { visit_id: v.visit_id, ...a } : { visit_a: v.visit_id, visit_b: uuid() }), 'NOT_FOUND', `${f} візиту Б`);
  await err(db.as(A.owner, 'insert into service_staff (business_id,service_id,resource_id) values ($1,$2,$3)', [A.id, sa, rb]), '23503', 'підключити майстра Б до послуги А (складений FK)');
  await err(db.as(A.owner, 'insert into service_staff (business_id,service_id,resource_id) values ($1,$2,$3)', [B.id, sb, rb]), '42501', 'писати в Б (RLS)');
  await err(db.as(A.owner, 'insert into memberships values ($1,$2,$3)', [B.id, A.owner, 'owner']), '42501', 'дописати себе у Б'); await err(db.as(A.owner, `update visits set total=0`), '42501', 'visits напряму'); await err(db.as(A.owner, 'delete from allocations'), '42501', 'allocations напряму');
  let leak = 0; for (const { tablename: t } of await db.q(`select tablename from pg_tables where schemaname='public'`)) try { await db.as(null, `select 1 from ${t} limit 1`); leak++; } catch { } eq(leak, 0, 'анонім не читає жодної таблиці');
  eq(await db.q(`select proname from pg_proc where prosecdef and pronamespace in ('public'::regnamespace,'internal'::regnamespace) and not coalesce(array_to_string(proconfig,','),'') like '%search_path=%'`), [], 'усі SECURITY DEFINER мають фіксований search_path');
  eq(await db.q(`select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity`), [], 'RLS на всіх таблицях');
  await err(db.as(null, 'select internal.lock_resources($1)', [[ra]]), '42501', 'внутрішні функції недоступні');
});

await section('Майстер бачить лише своє; права ролі staff', async () => {
  const B = await biz(db, 'roles'), d = day(0), T = h => B.t(`${d} ${h}`); const a = await B.res('staff', 'А'), b = await B.res('staff', 'Б');
  const s = await B.svc('П', 60, { staff: [a, b] }), pair = await B.svc('Пара', 60, { staff: [a, b], needs: [['staff', 2]] }), y = await B.svc('Й', 60, { is_class: true, staff: [a, b] });
  const join = async (role, res, all = false, sch = false) => { const u = uuid(); await db.q('insert into users values ($1)', [u]); await db.as(B.owner, 'insert into memberships values ($1,$2,$3,$4,$5,$6)', [B.id, u, role, res, all, sch]); return u; };
  const ua = await join('staff', a), ub = await join('staff', b, false, true), all = await join('staff', null, true), desk = await join('receptionist', null), adm = await join('admin', null);
  const bk = (it, h, n) => B.book(it, `${d} ${h}`, { client: { name: n, phone: '+38067000000' + n.length } });
  const va = await bk({ service_id: s, staff_ids: [a] }, '09:00', 'к'), vb = await bk({ service_id: s, staff_ids: [b] }, '09:00', 'кк'), vp = await bk({ service_id: pair }, '10:00', 'ккк');
  const vm = await bk([{ service_id: s, staff_ids: [a] }, { service_id: s, staff_ids: [b] }], '11:00', 'кккк');
  const seats = []; for (const [r, h] of [[a, '14:00'], [b, '16:00']]) { const S = (await B.staff('create_class_session', { business_id: B.id, service_id: y, start: await T(h), capacity: 5, resource_ids: [r] })).session_id;
    seats.push(await db.rpc(null, 'book_class_seat', { business_id: B.id, session_id: S, client: { name: 'Йога' + h, phone: '+38067999990' + h[1] }, idempotency_key: uuid() })); }
  await B.staff('add_timeoff', { resource_id: b, from: await T('17:00'), to: await T('18:00') }); await B.staff('add_timeoff', { resource_id: a, from: await T('17:00'), to: await T('18:00') });
  const see = async (u, t) => (await db.as(u, `select * from ${t}`)).length, ids = async u => (await db.as(u, 'select id from visits')).map(x => x.id).sort();
  eq(await ids(ua), [va, vp, vm, seats[0]].map(v => v.visit_id).sort(), 'майстер А: лише візити, де він задіяний, і своя група');
  const cnt = async u => { const o = {}; for (const t of ['visits', 'visit_items', 'visit_item_resources', 'allocations', 'timeoffs', 'class_seats', 'clients', 'audit_log']) o[t] = await see(u, t); return o; };
  eq(await cnt(ua), { visits: 4, visit_items: 4, visit_item_resources: 3, allocations: 5, timeoffs: 1, class_seats: 1, clients: 4, audit_log: 0 }, 'А: рядки в 8 таблицях');
  const full = { visits: 6, visit_items: 7, visit_item_resources: 6, allocations: 10, timeoffs: 2, class_seats: 2, clients: 6 };
  for (const [n, u] of [['ресепшн', desk], ['майстер з can_see_all', all], ['admin', adm]]) { const { audit_log, ...o } = await cnt(u); eq(o, full, `${n} бачить усе`); }
  eq((await db.as(ua, `select distinct resource_id from allocations`)).map(x => x.resource_id), [a], 'жодного чужого відрізка');
  await err(db.rpc(ua, 'get_booking', { visit_id: vb.visit_id }), 'NOT_FOUND', 'чужий запис через функцію'); ok(!!await db.rpc(all, 'get_booking', { visit_id: vb.visit_id }), 'can_see_all читає');
  for (const [n, u, v, w] of [['чужий', ua, vb, 'NOT_FOUND'], ['спільний із Б', ua, vp, 'FORBIDDEN'], ['лише перегляд', all, vb, 'FORBIDDEN']]) for (const [f, x] of [['cancel_booking', {}], ['reschedule_booking', { new_start: await T('15:00') }], ['set_visit_status', { status: 'no_show' }]]) await err(db.rpc(u, f, { visit_id: v.visit_id, ...x }), w, `${f}: ${n}`);
  await err(db.rpc(ua, 'swap_visits', { visit_a: va.visit_id, visit_b: vb.visit_id }), 'NOT_FOUND', 'обмін — не для майстра'); await err(db.rpc(ua, 'reassign_booking', { visit_id: va.visit_id, from_resource: a, to_resource: b }), 'NOT_FOUND', 'віддати запис іншому — теж');
  await err(db.rpc(ua, 'reschedule_booking', { visit_id: va.visit_id, new_start: await T('13:00'), any_staff: true }), 'FORBIDDEN', 'перенесення «на будь-кого»'); eq((await db.rpc(ua, 'reschedule_booking', { visit_id: va.visit_id, new_start: await T('13:00') })).local_start.slice(11), '13:00', 'свій — переносить');
  const mk = async (u, it, h) => db.rpc(u, 'staff_create', { business_id: B.id, client: { name: 'Т', phone: '0931112233' }, items: [it], start: await T(h) });
  ok(!!await mk(ua, { service_id: s, staff_ids: [a] }, '20:00'), 'до себе записує'); await err(mk(ua, { service_id: s, staff_ids: [b] }, '20:00'), 'FORBIDDEN', 'до Б — ні'); await err(mk(ua, { service_id: pair, staff_ids: [a] }, '21:00'), 'FORBIDDEN', 'послуга на двох зачепила б Б');
  const cb = (await B.db.q('select client_id from visits where id=$1', [vb.visit_id]))[0].client_id; await err(db.rpc(ua, 'staff_create', { business_id: B.id, client: { id: cb }, items: [{ service_id: s, staff_ids: [a] }], start: await T('22:00') }), 'NOT_FOUND', 'чужу картку клієнта за id не витягти');
  const off = async (u, r) => db.rpc(u, 'add_timeoff', { resource_id: r, from: await T('06:00'), to: await T('07:00') });
  await err(off(ua, a), 'FORBIDDEN', 'відпустка собі без can_edit_schedule'); ok(!!await off(ub, b), 'з прапорцем — можна'); await err(off(ub, a), 'FORBIDDEN', 'але не іншому'); await err(off(all, a), 'FORBIDDEN', 'can_see_all не дає змінювати');
  const wh = (u, r) => db.as(u, `insert into working_hours (business_id,location_id,resource_id,weekday,start_time,end_time) values ($1,$2,$3,1,'10:00','12:00')`, [B.id, B.loc, r]);
  await err(wh(ua, a), '42501', 'графік без прапорця'); await wh(ub, b); ok(true, 'свій графік з прапорцем'); await err(wh(ub, a), '42501', 'чужий графік'); await err(wh(ub, null), '42501', 'графік філії');
  await db.as(ua, 'update memberships set can_see_all=true, role=\'owner\''); eq(await db.q('select role::text, can_see_all from memberships where user_id=$1', [ua]), [{ role: 'staff', can_see_all: false }], 'сам собі прав не додасть');
  await db.as(adm, 'update memberships set role=\'owner\''); eq(await db.one('select role::text from memberships where user_id=$1', [adm]), 'admin', 'admin теж');
});

await section('Запрошення майстра', async () => {
  const B = await biz(db, 'invites'); await db.q(`update users set name='Марта' where id=$1`, [B.owner]); const lvl = await B.ins('staff_levels', { name: 'Топ' }), s = await B.svc('П', 60, { staff: [] });
  const inv = (u, o = {}) => db.rpc(u, 'invite_staff', { business_id: B.id, name: 'Оля', ...o }), acc = (u, t) => db.rpc(u, 'accept_invite', { token: t }), get = t => db.rpc(null, 'get_invite', { token: t });
  const i1 = await inv(B.owner, { level_id: lvl, can_edit_schedule: true }), g = await get(i1.token);
  eq([g.business, g.invited_by, g.role, g.level, Math.round((new Date(g.expires_at) - Date.now()) / 864e5)], ['invites', 'Марта', 'staff', 'Топ', 7], 'екран запрошення: бізнес, хто, роль, рівень, 7 днів');
  eq(await db.one(`select count(*) from staff_invites i where i::text like '%'||$1||'%'`, [i1.token]) + await db.one(`select count(*) from audit_log i where i::text like '%'||$1||'%'`, [i1.token]), 0, 'сам токен у базі не лежить');
  await err(db.rpc(null, 'accept_invite', { token: i1.token }), '42501', 'прийняти без входу не можна');
  const us = Array.from({ length: 30 }, uuid), r = await Promise.allSettled(us.map(u => acc(u, i1.token))); eq(tally(r), { ok: 1, INVITE_USED: 29 }, '30 людей одночасно → рівно один');
  const w = us[r.findIndex(x => x.status === 'fulfilled')], rid = r.find(x => x.status === 'fulfilled').value.resource_id; eq(await db.q('select name, level_id=$2 lv from resources where business_id=$1', [B.id, lvl]), [{ name: 'Оля', lv: true }], 'створено рівно одного майстра з рівнем');
  eq(await db.q('select role::text, resource_id=$2 res, can_see_all, can_edit_schedule from memberships where user_id=$1', [w, rid]), [{ role: 'staff', res: true, can_see_all: false, can_edit_schedule: true }], 'членство'); await err(acc(w, i1.token), 'INVITE_USED', 'двічі не прийняти'); await err(get(i1.token), 'INVITE_USED', 'і екран не показати');
  await db.as(B.owner, 'insert into service_staff (business_id,service_id,resource_id) values ($1,$2,$3)', [B.id, s, rid]); ok(!!await B.book({ service_id: s, staff_ids: [rid] }, `${day(0)} 10:00`), 'до запрошеного можна записатись');
  await err(inv(B.owner, { resource_id: rid }), 'RESOURCE_TAKEN', 'майстер уже має акаунт'); const r2 = await B.res('staff', 'Іра'), i2 = await inv(B.owner, { resource_id: r2, role: 'staff' }); const u2 = uuid(); eq((await acc(u2, i2.token)).resource_id, r2, 'прив’язка до наявного майстра');
  const ia = await inv(B.owner, { role: 'admin', name: 'Адмін' }), adm = uuid(); await acc(adm, ia.token); for (const role of ['owner', 'admin']) await err(inv(adm, { role }), 'FORBIDDEN', `admin не запросить ${role}`);
  const i3 = await inv(adm, { role: 'receptionist' }); await err(inv(w), 'FORBIDDEN', 'майстер не запрошує'); await err(inv(uuid()), 'FORBIDDEN', 'сторонній'); await err(acc(B.owner, i3.token), 'ALREADY_MEMBER', 'власник не понизить себе чужим запрошенням'); eq((await get(i3.token)).role, 'receptionist', 'і запрошення лишилось чинним');
  await db.q('update staff_invites set expires_at=now() where id=$1', [i3.invite_id]); await err(acc(uuid(), i3.token), 'INVITE_EXPIRED', 'прострочене');
  const i4 = await inv(B.owner); await db.rpc(null, 'decline_invite', { token: i4.token }); await err(acc(uuid(), i4.token), 'INVITE_USED', 'відхилене'); const i5 = await inv(B.owner); await err(db.rpc(w, 'revoke_invite', { invite_id: i5.invite_id }), 'INVITE_USED', 'майстер не відкличе'); await db.rpc(adm, 'revoke_invite', { invite_id: i5.invite_id }); await err(acc(uuid(), i5.token), 'INVITE_USED', 'відкликане');
  const i6 = await inv(adm); await db.as(B.owner, 'delete from memberships where user_id=$1', [adm]); await err(acc(uuid(), i6.token), 'INVITE_USED', 'запрошення звільненого адміна не діє'); await err(get('0'.repeat(64)), 'NOT_FOUND', 'вигаданий токен');
  eq([await see0(B.owner), await see0(w)], [7, 0], 'список запрошень бачить власник, не майстер'); async function see0(u) { return (await db.as(u, 'select id from staff_invites')).length; }
  const [bd] = await db.q(`insert into businesses (slug,name) values ('defaults','d') returning id, min_notice_min m, cancel_deadline_min c`); eq([bd.m, bd.c, await db.q(`insert into services (business_id,name) values ($1,'x') returning step_min s, buffer_after_min b, buffer_before_min f`, [bd.id])], [120, 720, [{ s: 30, b: 10, f: 0 }]], 'дефолти: 120 / 720 / крок 30 / пауза 10');
});

await section('Supabase: дефолтні GRANT-и роздали все — міграція забрала', async () => {
  const GUEST = ['book_class_seat', 'cancel_booking', 'create_booking', 'create_series', 'decline_invite', 'get_booking', 'get_free_slots', 'get_invite', 'get_public_business', 'reschedule_booking'];
  const MEMBER = ['accept_invite', 'add_timeoff', 'cancel_class_session', 'claim_booking', 'create_business', 'create_class_session', 'invite_staff', 'my_bookings', 'reassign_booking', 'register_customer', 'remove_timeoff', 'revoke_invite', 'set_business_status', 'set_visit_status', 'staff_create', 'swap_visits'];
  if (APP) { GUEST.push('card_told', 'weather_now', 'get_news', 'revoke_news_token', 'set_push'); GUEST.sort(); MEMBER.push('app_me', 'start_business', 'app_config', 'app_calendar', 'app_visit', 'set_visit_paid', 'set_visit_notes', 'resolve_cancel_request', 'app_clients', 'app_client', 'save_client', 'save_service', 'delete_service', 'save_level', 'delete_level', 'save_staff', 'set_member_access', 'remove_member', 'save_room', 'save_hours', 'save_exception', 'delete_exception', 'save_business', 'news_token', 'delete_my_account', 'set_staff_photo'); }
  if (await db.one(`select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='app_money'`) > 0) MEMBER.push('app_stats', 'app_money', 'save_expense', 'delete_expense', 'save_pay_rule', 'add_pay_entry', 'delete_pay_entry'); // 011
  if (await db.one(`select to_regclass('public.pass_types') is not null`)) { GUEST.push('get_visit_money'); GUEST.sort(); MEMBER.push('save_pass_type', 'sell_pass', 'cancel_pass', 'app_passes', 'app_pass', 'use_pass', 'return_pass', 'set_visit_discount', 'set_client_discount'); }   // 013
  if (await db.one(`select to_regclass('public.waits') is not null or exists (select from pg_proc where proname='join_waitlist')`)) { GUEST.push('join_waitlist', 'get_wait', 'leave_waitlist', 'get_promo', 'stop_promo'); GUEST.sort(); MEMBER.push('app_waitlist', 'save_wait', 'remove_wait', 'wait_hint', 'app_lapsed', 'lapsed_count', 'lapsed_invite', 'lapsed_stop', 'lapsed_mark', 'save_return_text'); }   // 012
  if (await db.one(`select count(*) from pg_proc where proname='leave_review'`) > 0) { GUEST.push('leave_review'); GUEST.sort(); MEMBER.push('app_reviews', 'set_review'); }   // 014
  if (await db.one(`select count(*) from pg_proc where proname='prepay_state'`) > 0) { GUEST.push('prepay_state', 'prepay_form', 'prepay_drop'); GUEST.sort(); MEMBER.push('prepay_settings', 'prepay_connect', 'prepay_disconnect', 'prepay_set', 'prepay_visit', 'prepay_waive', 'prepay_return'); }   // 015
  if (await db.one(`select count(*) from pg_proc where proname='push_key'`) > 0) MEMBER.push('push_key');   // 016
  if (await db.one(`select count(*) from pg_proc where proname='create_stay'`) > 0) { GUEST.push('stay_search', 'stay_days', 'stay_quote', 'create_stay', 'stay_info', 'stay_change'); GUEST.sort(); MEMBER.push('app_stays', 'order_units', 'save_unit', 'delete_unit', 'save_season', 'delete_season', 'save_addon', 'delete_addon', 'save_package', 'delete_package', 'staff_stay', 'stay_state', 'unit_clean', 'block_unit'); }   // 018
  if (await db.one(`select count(*) from pg_proc where proname='save_house'`) > 0) MEMBER.push('save_house', 'delete_house', 'delete_business', 'restore_business');   // 028
  if (await db.one(`select count(*) from pg_proc where proname='app_cash'`) > 0) MEMBER.push('mono_connect', 'app_cash', 'save_cash_move', 'delete_cash_move', 'set_till');   // 020
  if (await db.one(`select count(*) from pg_proc where proname='get_hints'`) > 0) { GUEST.push('friend_check', 'get_hints', 'my_extra', 'tg_code'); GUEST.sort(); MEMBER.push('friend_use', 'visit_extra'); }   // 019
  if (await db.one(`select count(*) from pg_proc where proname='qr_open'`) > 0) { GUEST.push('more_ask', 'more_cancel', 'more_quote', 'qr_confirm', 'qr_open', 'stay_more'); GUEST.sort(); MEMBER.push('app_asks', 'app_qr', 'ask_answer', 'qr_renew', 'save_stay_rules'); }   // 021
  if (await db.one(`select count(*) from pg_proc where proname='visit_yes'`) > 0) { GUEST.push('visit_yes', 'human_task', 'book_course', 'class_move', 'visit_drop_item'); GUEST.sort(); MEMBER.push('save_class_plan', 'class_change', 'class_cancel', 'app_class', 'save_cycle', 'app_flood', 'flood_cancel', 'flood_ok', 'my_pay', 'visit_drag'); }   // 023–025
  if (await db.one(`select count(*) from pg_proc where proname='join_stay_wait'`) > 0) { GUEST.push('join_stay_wait', 'stay_now', 'stay_quotes', 'create_stays'); GUEST.sort(); MEMBER.push('unit_ahead', 'meals_plan'); }   // 026
  if (await db.one(`select count(*) from pg_proc where proname='news_clean'`) > 0) { GUEST.push('news_clean'); GUEST.sort(); MEMBER.push('clean_list', 'invite_cleaner', 'save_clean_by', 'save_lang', 'save_news', 'save_today_until'); }   // 030
  if (await db.one(`select count(*) from pg_proc where proname='guest_snag'`) > 0) { GUEST.push('guest_snag'); GUEST.sort(); MEMBER.push('add_payment', 'app_care', 'copies', 'copy_back', 'save_care', 'save_more', 'save_snag'); }   // 031
  if (await db.one(`select count(*) from pg_proc where proname='money_back'`) > 0) { GUEST.push('guest_here', 'visit_mail'); GUEST.sort(); MEMBER.push('app_due', 'class_keep', 'meal_served', 'money_back'); }   // 032
  const fns = r => db.q(`select proname::text n from pg_proc where pronamespace='public'::regnamespace and has_function_privilege($1,oid,'execute') order by 1`, [r]).then(x => x.map(y => y.n));
  eq(await fns('anon'), GUEST, 'anon: рівно дозволені функції'); eq(await fns('authenticated'), [...GUEST, ...MEMBER].sort(), 'authenticated: рівно дозволені'); eq(await db.one(`select count(*) from pg_proc where pronamespace='internal'::regnamespace and has_function_privilege('anon',oid,'execute')`), 0, 'internal: anon — жодної');
  eq(await db.q(`select relname, p from pg_class, unnest('{select,insert,update,delete,truncate,references,trigger}'::text[]) p where relnamespace='public'::regnamespace and relkind in ('r','v','m','p') and has_table_privilege('anon',oid,p)`), [], 'anon: 0 привілеїв на всі таблиці');
  eq(await db.q(`select relname, attname from pg_class c join pg_attribute a on attrelid=c.oid and attnum>0 and not attisdropped where relnamespace='public'::regnamespace and relkind='r' and has_column_privilege('anon',c.oid,attnum,'select,insert,update')`), [], 'і на колонки'); eq(await db.q(`select relname from pg_class where relnamespace='public'::regnamespace and relkind='S' and (has_sequence_privilege('anon',oid,'usage,select,update') or has_sequence_privilege('authenticated',oid,'usage,select,update'))`), [], 'і на послідовності');
  eq(await db.q(`select relname from pg_class c where relnamespace='public'::regnamespace and relkind='r' and has_table_privilege('authenticated',oid,'truncate,trigger,references')`), [], 'authenticated без TRUNCATE (RLS його не стримує)'); eq(await db.one(`select count(*) from pg_class c join pg_roles r on r.oid=relowner where relnamespace='public'::regnamespace and rolsuper`), 0, 'усе створено не суперкористувачем');
  let n = 0; for (const { t } of await db.q(`select tablename::text t from pg_tables where schemaname='public'`)) { for (const q of [`select * from ${t} limit 1`, `delete from ${t}`, `truncate ${t}`]) try { await db.as(null, q); ok(false, 'anon: ' + q); } catch (e) { n += e.code === '42501'; } } eq(n, 3 * await db.one(`select count(*) from pg_tables where schemaname='public'`), 'живі спроби anon SELECT/DELETE/TRUNCATE: всі відбито');
});

// =================== ГОНКИ ===================
await section('Гонки: один слот, подвійний клік, відпустка, останнє місце', async () => {
  const B = await biz(db, 'race'); const [a, b, c] = [await B.res('staff', '1'), await B.res('staff', '2'), await B.res('staff', '3')];
  const s1 = await B.svc('П1', 60, { staff: [a] }), s3 = await B.svc('П3', 60, { staff: [a, b, c] }), d = day(0);
  const go = (n, f) => Promise.allSettled(Array.from({ length: n }, (_, i) => f(i)));
  await Promise.all(Array.from({ length: CONNS }, () => db.as(null, 'select pg_sleep(0.2)')));      // прогріти рівно 50 з'єднань
  const t10 = await B.t(`${d} 10:00`), t12 = await B.t(`${d} 12:00`);
  const r = tally(await go(300, () => B.book({ service_id: s1 }, t10))); console.log(`  300 запитів / ${db.api.totalCount} з'єднань на один слот:`, r); eq(r, { ok: 1, SLOT_TAKEN: 299 }, 'рівно один успіх');
  const r3 = tally(await go(300, () => B.book({ service_id: s3 }, t12))); console.log('  «будь-хто вільний», 3 майстри:', r3); eq(r3, { ok: 3, SLOT_TAKEN: 297 }, 'рівно три успіхи');
  const key = uuid(), dc = await go(50, () => B.book({ service_id: s1 }, `${d} 15:00`, { key })); const vals = dc.map(x => x.value || {});
  eq([tally(dc), new Set(vals.map(v => v.visit_id)).size, new Set(vals.map(v => v.manage_token)).size, vals.filter(v => !v.replayed).length], [{ ok: 50 }, 1, 1, 1], '50 кліків з одним ключем = один запис, той самий токен');
  await err(B.book({ service_id: s1 }, `${d} 16:00`, { key }), 'IDEMPOTENCY_MISMATCH', 'той самий ключ з іншим запитом');
  let bad = 0, first = 0; for (let i = 0; i < 150; i++) { const x = await B.t(`${day(20 + i)} 10:00`), y = new Date(+x + 36e5);
    const [bk, to] = await Promise.allSettled([B.book({ service_id: s1 }, x), B.staff('add_timeoff', { resource_id: a, from: x, to: y })]); const aff = to.value?.affected_visits.length;
    if (bk.status === 'fulfilled') first++; if (to.status !== 'fulfilled' || (bk.status === 'fulfilled') !== (aff === 1) || (bk.status === 'rejected' && code(bk.reason) !== 'SLOT_TAKEN')) bad++; }
  console.log(`  відпустка проти запису, 150 раундів: запис перший ${first}, відпустка перша ${150 - first}, непомічених ${bad}`); eq(bad, 0, 'візит або у списку зачеплених, або відхилений');
  const y = await B.svc('Клас', 60, { is_class: true, staff: [b] }); const S = (await B.staff('create_class_session', { business_id: B.id, service_id: y, start: await B.t(`${day(1)} 10:00`), capacity: 10 })).session_id;
  const cs = tally(await go(200, i => db.rpc(null, 'book_class_seat', { business_id: B.id, session_id: S, client: { name: 'К', phone: '+3805' + String(10000001 + i) }, idempotency_key: uuid() }))); eq(cs, { ok: 10, CLASS_FULL: 190 }, '200 на 10 місць');
  // ланцюжок взаємних обмінів: чи немає deadlock
  const vs = []; for (const h of ['09:00', '10:00', '11:00', '12:00']) for (const m of [b, c]) vs.push(await B.book({ service_id: s3, staff_ids: [m] }, `${day(2)} ${h}`));
  const sw = tally(await go(200, i => { const p = vs[i % 8], q = vs[(i * 3 + 1) % 8]; return p === q ? Promise.resolve() : B.staff('swap_visits', { visit_a: p.visit_id, visit_b: q.visit_id, what: i % 2 ? 'staff' : 'time' }); })); console.log('  200 одночасних обмінів:', sw); ok(!sw['40P01'], 'без deadlock');
});

// =================== ОРАКУЛ ===================
// Незалежний від constraint: O1 — самоз'єднання відрізків звичайними порівняннями; O2 — самоз'єднання,
// яке ВЗАГАЛІ не дивиться в allocations, а розгортає сегменти візитів і складені зали заново.
const ORACLE = {
  'накладки відрізків': `select count(*) from allocations a join allocations b on a.resource_id=b.resource_id and a.id<b.id and a.active and b.active and lower(a.during)<upper(b.during) and lower(b.during)<upper(a.during)`,
  'накладки за сегментами візитів': `with u as (select i.id item, x.resource_id lr, coalesce(rc.child_id, x.resource_id) res, (g->>'start')::timestamptz s, (g->>'end')::timestamptz e
      from visits v join visit_items i on i.visit_id=v.id join services sv on sv.id=i.service_id and not sv.spans_closed_hours join visit_item_resources x on x.visit_item_id=i.id join resources r on r.id=x.resource_id left join resource_components rc on rc.parent_id=x.resource_id, jsonb_array_elements(i.segments) g
      where v.status not in ('cancelled') and (g->>r.kind::text)::boolean)
    select count(*) from u a join u b on a.res=b.res and (a.item,a.lr)<(b.item,b.lr) and a.s<b.e and b.s<a.e`,
  'сирітські відрізки': `select count(*) from allocations a left join visit_items i on i.id=a.visit_item_id left join visits v on v.id=i.visit_id left join timeoffs t on t.id=a.timeoff_id left join class_sessions c on c.id=a.class_session_id
    where a.active and not coalesce(v.status<>'cancelled', t.active, c.status='active', false)`,
  'втрачені або зайві відрізки': `with want as (select i.id item, coalesce(rc.child_id, x.resource_id) res, unnest(range_agg(tstzrange((g->>'start')::timestamptz,(g->>'end')::timestamptz))) c
      from visits v join visit_items i on i.visit_id=v.id join services sv on sv.id=i.service_id and not sv.spans_closed_hours join visit_item_resources x on x.visit_item_id=i.id join resources r on r.id=x.resource_id left join resource_components rc on rc.parent_id=x.resource_id, jsonb_array_elements(i.segments) g
      where v.status<>'cancelled' and (g->>r.kind::text)::boolean group by 1,2),
    have as (select visit_item_id, resource_id, core from allocations a join visit_items i on i.id=a.visit_item_id join services sv on sv.id=i.service_id and not sv.spans_closed_hours where a.active)
    select (select count(*) from (select * from want except all select * from have) q)+(select count(*) from (select * from have except all select * from want) q)`,
  'не та кількість ресурсів': `select count(*) from visits v join visit_items i on i.visit_id=v.id where v.status<>'cancelled' and v.class_session_id is null
    and (select count(*) from visit_item_resources where visit_item_id=i.id) <> (select sum(qty) from service_resource_requirements where service_id=i.service_id)`,
  'неправильна пауза': `select count(*) from (select i.id from visits v join visit_items i on i.visit_id=v.id join services s on s.id=i.service_id join allocations a on a.visit_item_id=i.id and a.active where v.status<>'cancelled'
      and (select count(*) from visit_items where visit_id=v.id)=1 and not exists (select from service_resource_requirements q where q.service_id=s.id and (q.buffer_after_min is not null or q.buffer_before_min is not null))
      group by i.id, a.resource_id, s.id having sum((upper(a.during)-lower(a.during))-(upper(a.core)-lower(a.core))) <> make_interval(mins=>s.buffer_before_min+s.buffer_after_min)) q`,
  'дірки у відпустках': `select count(*) from timeoffs t where t.active and upper(t.during)>now() and not isempty(tstzmultirange(t.during)-coalesce((select range_agg(during) from allocations a where a.resource_id=t.resource_id and a.active),'{}'))`,
  'місця понад ліміт/лічильник': `select count(*) from class_sessions c where (select coalesce(sum(seats) filter (where status='booked'),0) from class_seats where session_id=c.id) not between 0 and c.capacity or c.seats_taken<>(select coalesce(sum(seats) filter (where status='booked'),0) from class_seats where session_id=c.id)`,
  'забуті в черзі': `select count(*) from class_seats s join class_sessions c on c.id=s.session_id where s.status='waiting' and (c.status<>'active' or s.seats<=c.capacity-c.seats_taken)`,
  'статус місця ≠ візиту': `select count(*) from class_seats s join visits v on v.id=s.visit_id where (s.status,v.status::text) not in (('booked','confirmed'),('booked','cancel_requested'),('booked','completed'),('booked','no_show'),('waiting','waitlisted'),('cancelled','cancelled'))`,
  'чужий бізнес': `select count(*) from allocations a join resources r on r.id=a.resource_id left join visit_items i on i.id=a.visit_item_id left join visits v on v.id=i.visit_id where r.business_id<>a.business_id or v.business_id<>r.business_id`,
  'майстер не вміє': `select count(*) from visit_items i join visits v on v.id=i.visit_id and v.status<>'cancelled' join visit_item_resources x on x.visit_item_id=i.id join resources r on r.id=x.resource_id and r.kind='staff' where not exists (select from service_staff s where s.service_id=i.service_id and s.resource_id=r.id)`,
};
const oracle = async D => { const o = {}; for (const [k, sql] of Object.entries(ORACLE)) o[k] = +(await D.one(sql)); return o; };
const clean = o => Object.values(o).every(x => x === 0);
const hits = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
await section('Оракул на базі сценаріїв', async () => { const o = await oracle(db); ok(clean(o), 'усі сценарії чисті', JSON.stringify(hits(o))); });

// =================== ХАОС ===================
async function chaos(D, sec, workers = CONNS) {
  const Bs = [];
  for (const n of ['x', 'y']) {
    const B = await biz(D, 'chaos-' + n, { hours: ['08:00', '20:00'], set: { cancel_deadline_min: 0 } }); B.st = []; for (let i = 0; i < 6; i++) B.st.push(await B.res('staff', 'S' + i));
    const rooms = []; for (let i = 0; i < 3; i++) rooms.push(await B.res('room', 'R' + i)); const HA = await B.res('room', 'A'), HB = await B.res('room', 'B'), AB = await B.res('room', 'AB'); for (const c of [HA, HB]) await D.as(B.owner, 'insert into resource_components values ($1,$2,$3)', [B.id, AB, c]);
    const pool = await B.ins('resource_pools', { name: 'P' }); for (let i = 0; i < 5; i++) await B.res('equipment', 'V' + i, { pool_id: pool }); const rq = ['room', 1, { list: rooms }];
    const cut = await B.svc('cut', 30, { staff: B.st, buffer_after_min: 10 }), color = await B.svc('color', [['work', 45], ['processing', 45, false], ['work', 30]], { staff: B.st, needs: [['staff', 1], rq] }), pair = await B.svc('pair', 60, { staff: B.st, needs: [['staff', 2], rq], buffer_before_min: 5, buffer_after_min: 10 });
    const hall = await B.svc('hall', [['work', 60], ['cleanup', 15]], { needs: [['room', 1, { list: [HA, HB, AB] }]], min_duration_min: 60, max_duration_min: 240 }), bike = await B.svc('bike', 90, { needs: [['equipment', 2, { pool }]] }); const yoga = await B.svc('yoga', 60, { is_class: true, staff: B.st, needs: [['staff', 1], rq] });
    B.all = [...B.st, ...rooms, HA, HB, AB]; const R = a => a[Math.random() * a.length | 0];
    B.items = () => { const x = Math.random(), who = Math.random() < .5 ? { staff_ids: [R(B.st)] } : {}; return x < .35 ? [{ service_id: cut, ...who }] : x < .5 ? [{ service_id: color, ...who }] : x < .62 ? [{ service_id: pair, ...who }] : x < .75 ? [{ service_id: hall, duration_min: 60 + 30 * (Math.random() * 7 | 0), ...(Math.random() < .6 ? { resource_ids: [R([HA, HB, AB])] } : {}) }] : x < .85 ? [{ service_id: bike }] : x < .95 ? [{ service_id: cut, ...who }, { service_id: color }] : [{ service_id: cut }, { service_id: cut, parallel: true }]; };
    B.yoga = yoga; B.sessions = []; B.visits = []; B.offs = []; B.day0 = +await B.t(`${day(0)} 08:00`); Bs.push(B);
  }
  // три пули з'єднань зі сталою роллю, як у PostgREST
  const conn = async uid => { const c = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'pw', database: D.name }); await c.connect(); await c.query(`select set_config('role',$1,false), set_config('request.jwt.claims',$2,false)`, [uid ? 'authenticated' : 'anon', uid ? JSON.stringify({ sub: uid }) : '']); return c; };
  const R = a => a[Math.random() * a.length | 0], when = B => new Date(B.day0 + (Math.random() * 4 | 0) * 864e5 + (Math.random() * 48 | 0) * 9e5), cli = () => ({ name: 'К', phone: '+38050' + (1000000 + (Math.random() * 3000 | 0)) });
  const stat = {}, codes = {}; let ops = 0, wins = 0; const created = new Set(), affected = new Map(), odd = []; const end = Date.now() + sec * 1000, t0 = Date.now(); let replayBad = 0;
  const EXPECT = new Set(['SLOT_TAKEN', 'OUTSIDE_HOURS', 'WRONG_STATUS', 'CLASS_FULL', 'ALREADY_BOOKED', 'SESSION_CLOSED', 'VERSION_CONFLICT', 'STAFF_CANNOT_DO_SERVICE', 'SWAP_UNSUPPORTED', 'UNKNOWN_RESOURCE', 'RESOURCE_NOT_SUITABLE', 'BAD_START', 'USE_CLASS_BOOKING']);
  const run = async (c, name, fn, a) => { ops++; stat[name] ??= [0, 0]; stat[name][0]++; try { const r = (await c.query(...sqlCall(fn, a))).rows[0]?.x; wins++; stat[name][1]++; return r; } catch (e) { const k = code(e) + (e.detail === 'constraint' ? ':constraint' : ''); codes[k] = (codes[k] || 0) + 1; if (!EXPECT.has(code(e))) odd.length < 5 && odd.push(`${name}: ${e.message} ${e.detail || ''}`); } };
  const worker = async i => {
    const B = Bs[i % 2], anon = await conn(null), own = await conn(B.owner), spare = i % 10 === 0 ? await conn(null) : null;
    while (Date.now() < end) {
      const x = Math.random(), v = R(B.visits), drop = v => { const k = B.visits.indexOf(v); if (k >= 0) { B.visits[k] = B.visits.at(-1); B.visits.pop(); } };
      if (x < .32 || !v) {
        const a = { business_id: B.id, client: cli(), items: B.items(), start: when(B), idempotency_key: uuid() };
        const rs = spare ? await Promise.all([run(anon, 'create', 'create_booking', a), run(spare, 'create', 'create_booking', a)]) : [await run(anon, 'create', 'create_booking', a)];
        if (rs[0] && rs[1] && rs[0].visit_id !== rs[1].visit_id) replayBad++; const r = rs[0] || rs[1]; if (r) { created.add(r.visit_id); B.visits.push(r); }
      } else if (x < .38) { const r = await run(own, 'staff_create', 'staff_create', { business_id: B.id, client: cli(), items: B.items(), start: when(B) }); if (r) { created.add(r.visit_id); B.visits.push(r); } }
      else if (x < .56) { if (await run(anon, 'cancel', 'cancel_booking', { visit_id: v.visit_id, token: v.manage_token })) drop(v); }
      else if (x < .72) await run(anon, 'reschedule', 'reschedule_booking', { visit_id: v.visit_id, new_start: when(B), token: v.manage_token, any_staff: Math.random() < .5 });
      else if (x < .78) { const f = v.items[0].resources[0]; f ? await run(own, 'reassign', 'reassign_booking', { visit_id: v.visit_id, from_resource: f.id, to_resource: R(B.st) }) : 0; }
      else if (x < .85) { const w = R(B.visits); if (w !== v) await run(own, 'swap', 'swap_visits', { visit_a: v.visit_id, visit_b: w.visit_id, what: Math.random() < .5 ? 'staff' : 'time' }); }
      else if (x < .88) { const s = when(B), r = await run(own, 'timeoff+', 'add_timeoff', { resource_id: R(B.all), from: s, to: new Date(+s + (1 + Math.random() * 5 | 0) * 36e5), kind: R(['timeoff', 'break', 'block']) }); if (r) for (const t of r.timeoff_ids) { affected.set(t, new Set(r.affected_visits.map(z => z.visit_id))); B.offs.push(t); } }
      else if (x < .912) { const t = B.offs.shift(); if (t) await run(own, 'timeoff−', 'remove_timeoff', { timeoff_id: t }); }
      else if (x < .915) { const r = await run(own, 'class+', 'create_class_session', { business_id: B.id, service_id: B.yoga, start: when(B), capacity: 4 }); if (r) B.sessions.push(r.session_id); }
      else if (x < .9155) { const s = B.sessions.shift(); if (s) await run(own, 'class−', 'cancel_class_session', { session_id: s }); }
      else if (x < .985) { const s = R(B.sessions); if (s) { const r = await run(anon, 'seat', 'book_class_seat', { business_id: B.id, session_id: s, client: cli(), idempotency_key: uuid(), seats: 1 + (Math.random() * 2 | 0), join_waitlist: Math.random() < .6 }); if (r) { created.add(r.visit_id); B.visits.push(r); } } }
      else { ops++; stat.slots ??= [0, 0]; stat.slots[0]++; stat.slots[1]++; const d = day(Math.random() * 4 | 0); await anon.query('select count(*) from get_free_slots($1,$2,$3,$3)', [B.id, JSON.stringify(B.items()), d]); }
    }
    for (const c of [anon, own, spare]) await c?.end();
  };
  await Promise.all(Array.from({ length: workers }, (_, i) => worker(i)));
  const o = await oracle(D), n = +await D.one('select count(*) from visits'), secs = (Date.now() - t0) / 1000;
  const lost = [...created].length - +await D.one('select count(*) from visits where id = any($1)', [[...created]]);
  const pairs = await D.q(`select distinct t.id t, i.visit_id v from timeoffs t join allocations a on a.resource_id=t.resource_id and a.active and a.during && t.during join visit_items i on i.id=a.visit_item_id where t.active`);
  o['візит став у відпустку після неї'] = pairs.filter(p => !affected.get(p.t)?.has(p.v)).length; o['записів у базі ≠ успішних відповідей'] = Math.abs(n - created.size) + lost; o['подвійний клік → два записи'] = replayBad;
  return { ops, wins, secs, stat, codes, odd, o, live: await D.one(`select count(*) from visits where status<>'cancelled'`), act: await D.one('select count(*) from allocations where active'), all: await D.one('select count(*) from allocations') };
}
const show = r => { console.log(`  ${r.ops} операцій за ${r.secs.toFixed(1)} с (${Math.round(r.ops / r.secs)}/с), успішних ${r.wins}; живих візитів ${r.live}, активних відрізків ${r.act} з ${r.all}`); console.log('  виклики/успіхи:', Object.entries(r.stat).map(([k, v]) => `${k} ${v[0]}/${v[1]}`).join(', ')); console.log('  відмови:', JSON.stringify(r.codes)); };

await section(`Хаос: ${CHAOS_SEC} с, ${CONNS} потоків, constraint + блокування`, async () => {
  const D = await clone('chaos_t'), r = await chaos(D, CHAOS_SEC); show(r); console.log('  оракул:', JSON.stringify(r.o));
  const cu = await D.one(`select user_id from memberships m join businesses b on b.id=m.business_id and b.slug='chaos-x' limit 1`), mu = uuid(), t = async (u, q) => { const s = Date.now(), n = +(await D.as(u, q))[0].n; return `${n} за ${Date.now() - s} мс`; };
  await D.q('insert into users values ($1)', [mu]); await D.q(`insert into memberships select business_id,$1,'staff',id from resources where kind='staff' and business_id=(select id from businesses where slug='chaos-x') limit 1`, [mu]); await D.q('analyze');
  console.log('  RLS, count(*) visits: власник', await t(cu, 'select count(*) n from visits'), '| майстер', await t(mu, 'select count(*) n from visits'), '| allocations: власник', await t(cu, 'select count(*) n from allocations'), '| майстер', await t(mu, 'select count(*) n from allocations'));
  ok(clean(r.o), 'оракул: нуль порушень', JSON.stringify(hits(r.o))); eq(r.odd, [], 'жодних неочікуваних помилок (deadlock, 23P01, …)'); ok(r.ops >= 10000 || CHAOS_SEC < 60, 'десятки тисяч операцій', r.ops);
  for (const k of ['create', 'staff_create', 'cancel', 'reschedule', 'reassign', 'swap', 'timeoff+', 'timeoff−', 'class+', 'seat']) ok(r.stat[k]?.[1] > 0, `операція ${k} справді відбувалась`);
});

// =================== МУТАЦІЇ ===================
const patch = async (D, fn, from, to) => { const def = await D.one(`select pg_get_functiondef(p.oid) from pg_proc p where proname=$1 and pronamespace in ('public'::regnamespace,'internal'::regnamespace)`, [fn]); const n = def.replace(from, to); if (n === def) throw new Error('мутація не застосувалась: ' + fn); await D.q(n); };
const noConstraint = async D => { await patch(D, 'store_allocs', /set constraints[^;]*;/, ''); await D.q('alter table allocations drop constraint allocations_no_overlap'); await D.q('create index on allocations using gist (resource_id, during) where active'); };
const noLock = D => patch(D, 'lock_resources', / order by id for no key update/, '');
const MS = Math.max(8, Math.min(20, CHAOS_SEC / 4));
await section('Мутація А: без constraint І без блокувань — оракул має закричати', async () => {
  const D = await clone('mut_a'); await noConstraint(D); await noLock(D); const r = await chaos(D, MS); show(r); console.log('  оракул:', JSON.stringify(hits(r.o)));
  ok(r.o['накладки відрізків'] > 0 && r.o['накладки за сегментами візитів'] > 0, 'обидва незалежні оракули знайшли накладки');
});
await section('Мутація Б: без блокувань, constraint є — він один тримає', async () => {
  const D = await clone('mut_b'); await noLock(D); const r = await chaos(D, MS); show(r); console.log('  оракул:', JSON.stringify(hits(r.o)));
  eq([r.o['накладки відрізків'], r.o['накладки за сегментами візитів']], [0, 0], 'накладок нема'); ok(Object.keys(r.codes).some(k => k.includes(':constraint') || k === '40P01'), 'constraint справді спрацьовував');
});
await section('Мутація В: без constraint, блокування є', async () => {
  const D = await clone('mut_c'); await noConstraint(D); const r = await chaos(D, MS); show(r); console.log('  оракул:', JSON.stringify(hits(r.o))); eq(r.o['накладки відрізків'], 0, 'блокування самі тримають');
  const row = `insert into allocations (business_id,resource_id,during,core,kind,visit_item_id) select business_id,resource_id,during,core,kind,visit_item_id from allocations where active and visit_item_id is not null limit 1`;
  await D.q(row); ok((await oracle(D))['накладки відрізків'] === 1, 'одна вписана руками накладка видна оракулу');
  await D.q(`update allocations set active=false where id=(select max(id) from allocations)`); await D.q(`update allocations set active=false where id=(select a.id from allocations a where active and visit_item_id is not null limit 1)`); ok((await oracle(D))['втрачені або зайві відрізки'] > 0, 'оракул бачить втрачений відрізок');
  await D.q(`update visits set status='cancelled' where id=(select i.visit_id from visit_items i join allocations a on a.visit_item_id=i.id and a.active limit 1)`); ok((await oracle(D))['сирітські відрізки'] > 0, 'оракул бачить сирітський відрізок');
});
await section('Мутація Г: місця без блокування сесії і без CHECK', async () => {
  const D = await clone('mut_d'); await patch(D, await D.one(`select count(*) from pg_proc where proname='seat_core'`) > 0 ? 'seat_core' : 'book_class_seat', /(p_session_id and business_id = p_business_id) for no key update/, '$1'); await D.q('alter table class_sessions drop constraint class_sessions_no_oversell');
  const B = await biz(D, 'seats'); const y = await B.svc('Й', 60, { is_class: true, staff: [await B.res('staff', 'Т')] }); const S = (await B.staff('create_class_session', { business_id: B.id, service_id: y, start: await B.t(`${day(1)} 10:00`), capacity: 5 })).session_id;
  await Promise.allSettled(Array.from({ length: 200 }, (_, i) => D.rpc(null, 'book_class_seat', { business_id: B.id, session_id: S, client: { name: 'К', phone: '+3805' + (10000000 + i) }, idempotency_key: uuid() })));
  const o = await oracle(D); console.log('  оракул:', JSON.stringify(hits(o)), 'продано', await D.one('select seats_taken from class_sessions'), 'з 5'); ok(o['місця понад ліміт/лічильник'] > 0, 'перепродаж помічено');
});

console.log(`\nРАЗОМ: ${passed} перевірок пройдено, ${failed.length} провалено`); for (const f of failed) console.log('  ✗', f);
for (const p of pools) await p.end().catch(() => {}); await stop(); fs.rmSync(DATA, { recursive: true, force: true }); process.exit(failed.length ? 1 : 0);
