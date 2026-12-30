-- Одне слово для одного: заселення й виселення. Числа після дострокового виселення однакові всюди. Хто ще не заселився, той не «зараз тут»
-- Коли візит справді закінчився: гості могли виїхати раніше
create function internal.ended(v public.visits) returns timestamptz language sql stable as $$ select least(v.ends_at, (select s.left_at from public.stays s where s.visit_id = v.id and s.state = 'out')) $$;
do $do$ declare f text; d text; n int; r text[]; begin
  foreach r slice 1 in array array[
    -- гості виїхали раніше: дохід уже рахував таке проживання, а середній чек, нові клієнти, популярне й заробіток ще ні
    ['internal.item_worth(uuid, timestamptz, timestamptz)', 'internal.happened(v.status, v.ends_at)', 'internal.happened(v.status, internal.ended(v))', '1'],
    ['public.app_stats(uuid, text, date)', 'internal.happened(v.status, v.ends_at)', 'internal.happened(v.status, internal.ended(v))', '3'],
    ['public.app_stats(uuid, text, date)', 'internal.happened(o.status, o.ends_at)', 'internal.happened(o.status, internal.ended(o))', '1'],
    ['public.app_due(uuid)', 'case when q.starts_at > now() then ''before'' when q.z > now() then ''now'' else ''after'' end', 'case when q.st = ''out'' then ''after'' when q.starts_at > now() or q.st = ''booked'' and q.z > now() then ''before'' when q.z > now() then ''now'' else ''after'' end', '1'],
    ['public.app_due(uuid)', 's.visit_id is not null stay, internal.owes(v) due', 's.visit_id is not null stay, s.state::text st, internal.owes(v) due', '1'],
    ['internal.stay_calc_core', '''Пізній виїзд''', '''Пізнє виселення''', '1'],
    ['internal.more_calc', '''Пізній виїзд''', '''Пізнє виселення''', '1'],
    ['internal.more_calc', '''Виїзд о ''', '''Виселення о ''', '1'],
    ['internal.ask_say', 'Виїзд пізніше підтверджено', 'Пізнє виселення підтверджено', '1'],
    ['internal.tick_stay', ', виїзд о ', ', виселення о ', '1'],
    ['internal.tick_stay', 'Гості заїжджають о ', 'Заселення о ', '1'],
    ['internal.tell_clean', 'Нових заїздів поки немає', 'Нових заселень поки немає', '1'],
    ['internal.tell_stay', '''Заїхали: ''', '''Заселилися: ''', '1']
  ] loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname || '.' || p.proname = split_part(r[1], '(', 1);
    n := (length(d) - length(replace(d, r[2], ''))) / length(r[2]);
    if n <> r[4]::int then raise exception '044: % має % разів «%»', r[1], n, r[2]; end if;
    execute replace(d, r[2], r[3]);
  end loop;
end $do$;
insert into internal.phrases values ('Заселилися: {}', 'Checked in: {}'), ('Нових заселень поки немає', 'No new arrivals yet'), ('Заселення о {}', 'Guests arrive at {}'), ('Лишилося {}, виселення о {}. {}', '{} left to pay, check-out at {}. {}') on conflict (uk) do update set en = excluded.en;

-- У листі чан зветься так само, як на сторінці гостя: «Чан біля «Будиночок 2»». Правила ті самі, що в nameBy (src/web/stay/kit.jsx)
create function internal.unit_called(p_service uuid, p_name text, p_lang text) returns text language plpgsql stable as $$
declare h public.units; x public.units; many boolean; base text; twin boolean; en boolean := p_lang = 'en';
begin
  select * into h from public.units where service_id = p_service and mode = 'hour' and not shared and access <> 'free' and cardinality(for_units) = 1;
  if h.id is null then return p_name; end if;
  select * into x from public.units where id = h.for_units[1] and business_id = h.business_id and gone_at is null;
  if x.id is null or strpos(p_name, x.name) > 0 then return p_name; end if;
  many := (select count(*) > 1 from public.units where business_id = h.business_id and mode = 'night' and gone_at is null and not hidden);
  base := regexp_replace(btrim(p_name), '\s+біля\s+(будиночка|квартири|номера|купола|намету|житла)$', '', 'i');
  if base ~* '(^|\s)біля\s' or not many and base <> btrim(p_name) then return case when many then p_name || ', «' || x.name || '»' else p_name end; end if;
  twin := exists (select from public.units y where y.id <> h.id and y.business_id = h.business_id and y.mode = 'hour' and not y.shared and y.access <> 'free' and y.for_units = h.for_units and y.gone_at is null and regexp_replace(y.name, '\s*№?\s*\d+$', '') = regexp_replace(base, '\s*№?\s*\d+$', ''));
  if not twin then base := coalesce(nullif(btrim(regexp_replace(base, '\s*№?\s*\d+$', '')), ''), base); end if;
  if many then return base || case when en then ' by “' || x.name || '”' else ' біля «' || x.name || '»' end; end if;
  return case when en then base else base || ' біля ' || coalesce('{"cabin":"будиночка","flat":"квартири","bed":"номера","dome":"купола","tent":"намету"}'::jsonb ->> x.kind::text, 'житла') end;
end $$;
create function internal.mail_visit(p_visit uuid, p_lang text) returns jsonb language sql stable as $$
  select j || jsonb_build_object('items', (select coalesce(jsonb_agg(i || jsonb_build_object('service', internal.unit_called((i ->> 'service_id')::uuid, i ->> 'service', p_lang)) order by o), '[]') from jsonb_array_elements(j -> 'items') with ordinality q(i, o)))
    || case when jsonb_typeof(j #> '{stay,party}') = 'array' then jsonb_build_object('stay', j -> 'stay' || jsonb_build_object('party', (select coalesce(jsonb_agg(p || jsonb_build_object('items',
        (select coalesce(jsonb_agg(internal.unit_called(i.service_id, i.service_name, p_lang) order by i.pos), '[]') from public.visit_items i where i.visit_id = (p ->> 'visit_id')::uuid)) order by o), '[]')
        from jsonb_array_elements(j #> '{stay,party}') with ordinality q(p, o)))) else '{}' end
  from (select internal.visit_json(p_visit) j) z $$;
do $do$ declare d text := pg_get_functiondef('public.notify_take(text)'::regprocedure); begin
  if strpos(d, 'internal.visit_json(v.id)') = 0 then raise exception '044: notify_take'; end if;
  execute replace(d, 'internal.visit_json(v.id)', 'internal.mail_visit(v.id, m.lang)');
end $do$;
-- Внутрішні функції ззовні не викликають: закриваємо ті, що відкриті всім: нові тут і дві з 042 та 043
do $do$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute') loop
    raise notice '044: закрито %', r.f; execute format('revoke all on function %s from public, anon, authenticated', r.f);
  end loop;
end $do$;
