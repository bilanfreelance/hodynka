// Supabase відхиляє update і delete без where у запитах через API (safeupdate). У тестовій базі цього запобіжника немає, тож дивимося в код функцій.
export default async t => {
  await t.section('Немає update і delete без where', async () => {
    const l = (await t.q(`select p.oid::regprocedure::text n, p.prosrc s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'internal') and not exists (select from pg_depend d where d.objid = p.oid and d.deptype = 'e')`)).rows, bad = [];
    for (const { n, s } of l) for (const m of s.replace(/--[^\n]*/g, '').matchAll(/\b(?:update\s+(?:only\s+)?[\w.]+(?:\s+(?:as\s+)?\w+)?\s+set\b|delete\s+from\s+[\w.]+)[^;]*;/gi)) if (!/\bwhere\b/i.test(m[0])) bad.push(n + ': ' + m[0].slice(0, 80));
    t.ok(l.length > 400, 'функції прочитано', l.length); t.eq(bad, [], 'усі зміни мають умову');
  });
};
