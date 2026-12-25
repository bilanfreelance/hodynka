// Спільне для dev/server.mjs і dev/test.mjs: вбудований PostgreSQL + база «як у Supabase».
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIGRATIONS = path.join(ROOT, 'supabase', 'migrations');
export const migrationFiles = (dir = MIGRATIONS) => fs.readdirSync(dir).filter(f => /^\d+_.*\.sql$/.test(f)).sort().map(f => path.join(dir, f));

function external(bin, data, port, flags) {
  const id = f => +execFileSync('id', [f, 'postgres']), uid = id('-u'), gid = id('-g'); let p;
  return {
    async initialise() { fs.mkdirSync(data); fs.chownSync(data, uid, gid); execFileSync(`${bin}/initdb`, ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C'], { uid, gid, cwd: '/' }); },
    async start() { p = spawn(`${bin}/postgres`, ['-D', data, '-p', port, ...flags], { uid, gid, cwd: '/', stdio: 'ignore' });
      for (let i = 0; i < 50; i++) { try { execFileSync(`${bin}/pg_isready`, ['-h', '127.0.0.1', '-p', port], { stdio: 'ignore' }); return; } catch { await new Promise(r => setTimeout(r, 200)); } } throw new Error('не відповідає'); },
    stop: () => new Promise(r => { p.on('exit', r); p.kill('SIGINT'); }),
  };
}

export async function startPg(port) {
  const data = path.join(os.tmpdir(), `hodynka-pg-${port}`);
  // Осиротілий сервер від нашого ж аварійно вбитого запуску (цей порт HTTP уже перевірено вільним)
  try { const pid = +fs.readFileSync(path.join(data, 'postmaster.pid'), 'utf8').split('\n')[0]; process.kill(pid, 'SIGINT'); await new Promise(r => setTimeout(r, 1500)); } catch { /* немає */ }
  fs.rmSync(data, { recursive: true, force: true });
  const log = [], flags = ['-c', 'max_connections=150', '-c', 'fsync=off', '-c', 'full_page_writes=off', '-c', 'shared_buffers=256MB', '-c', 'timezone=UTC', '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories='];
  // PG_BIN=/usr/lib/postgresql/16/bin: перевірити на іншій версії сервера
  const e = process.env.PG_BIN ? external(process.env.PG_BIN, data, port, flags) : new EmbeddedPostgres({ databaseDir: data, port, user: 'postgres', password: 'pw', persistent: false, createPostgresUser: true, initdbFlags: ['-E', 'UTF8', '--locale=C'], postgresFlags: flags,
    onLog: m => log.push(String(m)), onError: m => log.push(String(m)) });
  try { await e.initialise(); await e.start(); } catch (x) { throw new Error(`PostgreSQL не стартував: ${x?.message || x}\n${log.slice(-15).join('')}`); }
  const conn = (database, user = 'postgres') => ({ host: '127.0.0.1', port, user, password: 'pw', database });
  const root = new pg.Client(conn('postgres')); await root.connect();
  // Міграції веде НЕ суперкористувач; anon/authenticated за замовчуванням дістають усе, що з'явиться в public.
  await root.query(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role supabase_auth_admin nologin;
    create role sb_owner login password 'pw' nosuperuser createrole bypassrls; grant anon, authenticated, service_role to sb_owner`);
  await root.end();
  return { conn, stop: async () => { await e.stop().catch(() => {}); fs.rmSync(data, { recursive: true, force: true }); } };
}

export async function createDb(srv, name, files = migrationFiles()) {
  const r = new pg.Client(srv.conn('postgres')); await r.connect(); await r.query(`create database ${name} owner sb_owner`); await r.end();
  const s = new pg.Client(srv.conn(name)); await s.connect();
  await s.query(`create schema extensions; grant all on schema extensions to sb_owner; grant usage on schema extensions to anon, authenticated, service_role;
    create extension pgcrypto with schema extensions; grant usage on schema public to anon, authenticated, service_role;
    alter default privileges for role sb_owner in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges for role sb_owner in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges for role sb_owner in schema public grant all on sequences to anon, authenticated, service_role;
    create schema auth authorization supabase_auth_admin; grant usage on schema auth to anon, authenticated, service_role, sb_owner;
    create table auth.users (id uuid primary key default gen_random_uuid(), email varchar(255) unique, raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz);
    create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade);
    alter table auth.users owner to supabase_auth_admin; alter table auth.identities owner to supabase_auth_admin;
    alter table auth.users enable row level security;
    grant all on auth.users to sb_owner;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')::uuid $$`);
  // Сховище: лише те, на що спираються політики
  await s.query(`create schema storage authorization sb_owner; grant usage on schema storage to anon, authenticated, service_role;
    create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, unique (bucket_id, name));
    alter table storage.buckets owner to sb_owner; alter table storage.objects owner to sb_owner; alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated, service_role`);
  await s.end();
  for (const f of files) await migrate(srv, name, f);
}

export async function migrate(srv, name, file) {
  const c = new pg.Client(srv.conn(name, 'sb_owner')); await c.connect();
  const text = fs.readFileSync(file, 'utf8');
  try { await c.query('begin'); await c.query(text); await c.query('commit'); }
  catch (e) { throw new Error(`${path.basename(file)}: рядок ${text.slice(0, e.position || 0).split('\n').length}: ${e.message} ${e.detail || ''} ${e.where || ''}`); }
  finally { await c.end(); }
}
