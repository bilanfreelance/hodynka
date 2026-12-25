// supabase/migrations → supabase/deploy: ті самі міграції без коментарів і відступів + очікувані відбитки.
//   node dev/pack.mjs            перезаписати     node dev/pack.mjs --check    лише звірити (і на PG_BIN)
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { ROOT, migrationFiles, startPg, createDb } from './pg.mjs';
const OUT = path.join(ROOT, 'supabase', 'deploy'), check = process.argv.includes('--check'); let bad = 0;
export function strip(s) {
  let out = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!q && c === '-' && s[i + 1] === '-') { i = s.indexOf('\n', i); if (i < 0) break; out += '\n'; continue; }
    if (c === "'") q = !q;
    out += c;
  }
  return out.split('\n').map(l => l.trim()).filter(Boolean).join('\n') + '\n';
}
const put = (f, t) => { const p = path.join(OUT, f); if (!check) return fs.writeFileSync(p, t); if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== t) { bad++; console.log('✗ не збігається:', f); } };
for (const f of migrationFiles()) { const s = fs.readFileSync(f, 'utf8'), t = strip(s); put(path.basename(f), t); console.log(path.basename(f), s.length, '→', t.length); }
const srv = await startPg(57010);
try {
  await createDb(srv, 'h', migrationFiles(OUT)); const c = new pg.Client(srv.conn('h')); await c.connect();
  const r = (await c.query(fs.readFileSync(path.join(OUT, 'hashes.sql'), 'utf8'))).rows, t = r.map(x => `${x.kind} | ${x.n} | ${x.md5}`).join('\n') + '\n';
  console.log((await c.query('show server_version')).rows[0].server_version); console.log(t); put('hashes.txt', t); await c.end();
} finally { await srv.stop(); }
console.log(bad ? 'РОЗБІЖНОСТІ' : 'гаразд'); process.exit(bad ? 1 : 0);
