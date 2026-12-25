-- Відбиток схем public + internal. Порівняй результат із hashes.txt: рядки мають збігтися всі. search_path — стандартний.
-- Не залежить від версії PostgreSQL і від того, хто власник об'єктів. Розбіжність видно по виду (kind);
-- щоб знайти сам об'єкт, заміни останній select на:  select kind, name, md5(def) from o order by 1, 2;
with ns as (select oid, nspname::text n from pg_namespace where nspname in ('public', 'internal')),
fn as (select p.*, ns.n || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' sig from pg_proc p join ns on ns.oid = p.pronamespace
       where not exists (select from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
rel as (select c.*, ns.n || '.' || c.relname nm from pg_class c join ns on ns.oid = c.relnamespace),
o as (
  select 'функції' kind, sig name, concat_ws('|', sig, pg_get_function_arguments(f.oid), pg_get_function_result(f.oid), l.lanname, f.prosecdef, f.provolatile, f.proisstrict,
         array_to_string(f.proconfig, ','), replace(f.prosrc, chr(13), '')) def
  from fn f join pg_language l on l.oid = f.prolang
  union all
  select 'права на функції', sig || ' ' || r, has_function_privilege(r, f.oid, 'execute')::text from fn f, unnest('{anon,authenticated,service_role}'::text[]) r
  union all
  select 'колонки', nm || '.' || a.attname, concat_ws('|', format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, pg_get_expr(d.adbin, d.adrelid))
  from rel c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relkind = 'r'
  union all
  select 'права на таблиці', nm || ' ' || r || ' ' || p, has_table_privilege(r, c.oid, p)::text from rel c, unnest('{anon,authenticated}'::text[]) r, unnest('{select,insert,update,delete,truncate,references,trigger}'::text[]) p where c.relkind = 'r'
  union all
  select 'права на колонки', nm || '.' || a.attname || ' ' || r || ' ' || p, has_column_privilege(r, c.oid, a.attnum, p)::text
  from rel c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped, unnest('{anon,authenticated}'::text[]) r, unnest('{select,insert,update}'::text[]) p where c.relkind = 'r'
  union all
  select 'RLS', nm, c.relrowsecurity::text from rel c where c.relkind = 'r'
  union all
  select 'обмеження', nm || '.' || x.conname, pg_get_constraintdef(x.oid) from pg_constraint x join rel c on c.oid = x.conrelid where x.contype in ('p', 'u', 'f', 'c', 'x')
  union all
  select 'індекси', nm, pg_get_indexdef(c.oid) from rel c where c.relkind = 'i'
  union all
  select 'політики', nm || '.' || p.polname, concat_ws('|', p.polcmd, p.polpermissive, (select string_agg(rolname, ',' order by rolname) from pg_roles where oid = any (p.polroles)),
         pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) from pg_policy p join rel c on c.oid = p.polrelid
  union all
  select 'тригери', nm || '.' || t.tgname, pg_get_triggerdef(t.oid) from pg_trigger t join rel c on c.oid = t.tgrelid where not t.tgisinternal
  union all
  select 'типи', ns.n || '.' || t.typname, (select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum where enumtypid = t.oid) from pg_type t join ns on ns.oid = t.typnamespace where t.typtype = 'e')
select kind, count(*)::int n, md5(string_agg(name || '=' || coalesce(def, ''), chr(10) order by name collate "C", def collate "C")) md5 from o group by kind order by kind collate "C";
