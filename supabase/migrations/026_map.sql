-- Версія 2.2, карта й спільні місця.
--
-- СПІЛЬНИЙ ОБʼЄКТ (басейн, зона відпочинку). Звичайний обʼєкт бере одна компанія, а спільний багато людей водночас, доки є місця.
-- Зайнятість лежить у тому самому allocations, лише рядок знає, скільки в ньому людей (people) і лежаків (beds). Для таких рядків
-- allocations_no_overlap не діє, натомість продати більше, ніж є, не дає тригер no_oversell: він рахує суму в кожну мить під блокуванням ресурсу.
-- Для планувальника «зайнято» = час, коли на цю компанію вже не лишилося місць (internal.shared_busy). Тому пошук часу, запис, перенесення,
-- скасування й години під час проживання працюють без окремого шляху.
-- Хто живе й має вхід безкоштовно (guest_free), того рахуємо в межі самі, поки він живе: дня й години йому обирати не треба.

-- ---------- Карта: більше елементів, друга територія ----------------------
create or replace function internal.territory_items(p jsonb) returns jsonb language plpgsql immutable as $$
declare e jsonb; items jsonb := '[]'; ln boolean; ar boolean; pts jsonb; k text;
begin
  if jsonb_typeof(coalesce(p, '[]')) <> 'array' or jsonb_array_length(coalesce(p, '[]')) > 200 then perform internal.fail('BAD_INPUT', 'territory.items'); end if;
  for e in select x from jsonb_array_elements(coalesce(p, '[]')) with ordinality q(x, o) order by o loop
    k := case when jsonb_typeof(e -> 'k') = 'string' then e ->> 'k' end; ar := coalesce(k in ('wood', 'water', 'sand'), false); ln := ar or coalesce(k in ('river', 'path', 'road'), false);
    perform internal.only_keys(e, (case when ln then '{k,pts}' else '{k,x,y,s,r}' end)::text[], 'territory.items');
    if k is null or not ln and k not in ('lake', 'trees', 'bush', 'flowers', 'rock', 'parking', 'bridge', 'pier', 'fire', 'gate', 'lamp', 'bench', 'play') then perform internal.fail('BAD_INPUT', 'territory.k'); end if;
    if ln then
      if jsonb_typeof(e -> 'pts') is distinct from 'array' or jsonb_array_length(e -> 'pts') not between (case when ar then 3 else 2 end) and 60 then perform internal.fail('BAD_INPUT', 'territory.pts'); end if;
      if exists (select from jsonb_array_elements(e -> 'pts') y where jsonb_typeof(y) <> 'array') or exists (select from jsonb_array_elements(e -> 'pts') y where jsonb_array_length(y) <> 2
          or jsonb_typeof(y -> 0) <> 'number' or jsonb_typeof(y -> 1) <> 'number') then perform internal.fail('BAD_INPUT', 'territory.pts'); end if;
      select jsonb_agg(jsonb_build_array(round(x, 1), round(y, 1)) order by o) into pts from (select (z ->> 0)::numeric x, (z ->> 1)::numeric y, o from jsonb_array_elements(e -> 'pts') with ordinality q(z, o)) w where x between 0 and 100 and y between 0 and 100;
      if coalesce(jsonb_array_length(pts), 0) <> jsonb_array_length(e -> 'pts') then perform internal.fail('BAD_INPUT', 'territory.pts'); end if;
      items := items || jsonb_build_object('k', k, 'pts', pts); continue;
    end if;
    items := items || jsonb_build_object('k', k, 'x', internal.jnum(e, 'x', 0, 100, null), 'y', internal.jnum(e, 'y', 0, 100, null), 's', internal.jnum(e, 's', 0.5, 2.5, 1), 'r', internal.jnum(e, 'r', -360, 360, 0));
  end loop;
  return items;
end $$;
create or replace function internal.territory(p_business uuid, t jsonb) returns jsonb language plpgsql stable as $$
-- live: жива карта (рухи, день і ніч, погода); osm: обриси з OpenStreetMap, тоді показуємо, звідки вони; more: інші території [{id,name,photo,items,osm}]
declare ph text; e jsonb; more jsonb := '[]'; nm text; mid text;
begin
  if t is null or t = 'null' then return null; end if;
  perform internal.only_keys(t, '{on,photo,items,live,osm,name,more}', 'territory');
  ph := internal.jtext(t, 'photo', 120, null);
  if ph is not null and not internal.photo_ok(p_business, 'map', ph) then perform internal.fail('BAD_INPUT', 'territory.photo'); end if;
  if jsonb_typeof(coalesce(t -> 'more', '[]')) <> 'array' or jsonb_array_length(coalesce(t -> 'more', '[]')) > 5 then perform internal.fail('BAD_INPUT', 'territory.more'); end if;
  for e in select x from jsonb_array_elements(coalesce(t -> 'more', '[]')) with ordinality q(x, o) order by o loop
    perform internal.only_keys(e, '{id,name,photo,items,osm}', 'territory.more');
    mid := internal.jtext(e, 'id', 12, null); nm := internal.jtext(e, 'name', 40, null);
    if mid is null or mid !~ '^[a-z0-9]{4,12}$' or nm is null or exists (select from jsonb_array_elements(more) y where y ->> 'id' = mid) then perform internal.fail('BAD_INPUT', 'territory.more'); end if;
    if e ->> 'photo' is not null and not internal.photo_ok(p_business, 'map', e ->> 'photo') then perform internal.fail('BAD_INPUT', 'territory.photo'); end if;
    more := more || jsonb_build_object('id', mid, 'name', nm, 'photo', e -> 'photo', 'items', internal.territory_items(e -> 'items'), 'osm', internal.jbool(e, 'osm', false));
  end loop;
  return jsonb_build_object('on', internal.jbool(t, 'on', false), 'photo', ph, 'items', internal.territory_items(t -> 'items'), 'live', internal.jbool(t, 'live', true), 'osm', internal.jbool(t, 'osm', false), 'name', internal.jtext(t, 'name', 40, null), 'more', more);
end $$;

-- Коли обʼєкт, де зараз хтось є, звільниться: {free: {unit_id: "YYYY-MM-DDTHH:MM"}}. Лише час, без жодного слова про гостей
create function public.stay_now(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; tz_ text := internal.unit_tz(p_business_id);
begin
  select * into b from public.businesses where id = p_business_id;
  if internal.stay_public(p_business_id) then perform internal.online_ok(b); end if;
  return jsonb_build_object('free', (select coalesce(jsonb_object_agg(q.id, internal.local(upper(q.r), tz_)), '{}') from (
    select u.id, (select r from unnest(internal.unit_busy(u.resource_id, now() - interval '1 day', now() + interval '200 days', null)) r where r @> now()) r
    from public.units u where u.business_id = b.id and u.gone_at is null and not u.hidden) q where q.r is not null));
end $$;
revoke all on function public.stay_now(uuid) from public, anon, authenticated;
grant execute on function public.stay_now(uuid) to anon, authenticated, service_role;

-- ---------- Обʼєкти: спільні, лише для своїх, безкоштовні -------------------
alter table public.units
  add column shared boolean not null default false,                                                    -- багато компаній водночас
  add column crowd int check (crowd between 1 and 5000),                                               -- скільки людей разом; null = без обмежень
  add column loungers int not null default 0 check (loungers between 0 and 1000),
  add column lounger_price bigint not null default 0 check (lounger_price >= 0),
  add column ticket text not null default 'hour' check (ticket in ('hour', 'day')),                    -- спільний: ціна за годину чи за весь день (з людини)
  add column access text not null default 'all' check (access in ('all', 'stay', 'free')),             -- усім; лише тим, хто живе; безкоштовно й без запису
  add column for_units uuid[] not null default '{}' check (cardinality(for_units) <= 300),             -- кому з тих, хто живе; порожньо = усім
  add column guest_free boolean not null default false,                                                -- хто живе, не платить
  add column tags text[] not null default '{}' check (cardinality(tags) <= 12),                        -- власні позначки закладу для відбору
  add constraint units_shared_hour check (not shared or mode = 'hour');
alter table public.allocations add column people int check (people > 0), add column beds int not null default 0 check (beds >= 0);
alter table public.visit_items add column people int check (people > 0), add column beds int not null default 0 check (beds >= 0);
alter table public.businesses add column units_manual boolean not null default false;                   -- порядок обʼєктів виставлено руками
alter table public.allocations drop constraint allocations_no_overlap;
alter table public.allocations add constraint allocations_no_overlap exclude using gist (resource_id with =, during with &&) where (active and people is null) deferrable;

create function internal.shared_unit(p_resource uuid) returns public.units language sql stable as $$ select u from public.units u where u.resource_id = p_resource and u.shared and u.gone_at is null limit 1 $$;
-- Час, коли на p нових людей і k лежаків уже не вистачає. Рядки без people (блок, майстер у цьому місці) закривають обʼєкт повністю.
-- Хто живе й заходить безкоштовно, рахується в межі весь час проживання
create function internal.crowd_ranges(u public.units, w tstzrange, p_skip uuid, p int, k int, p_off boolean) returns tstzmultirange language sql stable as $$
  with a as materialized (
      select al.during d, al.people n, al.beds b from public.allocations al left join public.visit_items i on i.id = al.visit_item_id
        where al.resource_id = u.resource_id and al.active and al.during && w and (p_skip is null or i.visit_id is distinct from p_skip)
      union all select tstzrange(v.starts_at, s.out_at), s.guests, 0 from public.stays s join public.visits v on v.id = s.visit_id
        where u.guest_free and u.crowd is not null and s.business_id = u.business_id and v.status in ('confirmed', 'cancel_requested') and s.state <> 'out' and v.starts_at < s.out_at
          and tstzrange(v.starts_at, s.out_at) && w and (u.for_units = '{}' or s.unit_id = any (u.for_units)) and (p_skip is null or v.id <> p_skip)),
    pt as (select lower(d) t from a union select upper(d) from a), sg as (select t, lead(t) over (order by t) z from pt)
  select coalesce(range_agg(r), '{}') from (
    select tstzrange(sg.t, sg.z) r from sg join a on a.n is not null and a.d @> sg.t where sg.z is not null group by sg.t, sg.z having sum(a.n) + p > u.crowd or sum(a.b) + k > u.loungers
    union all select d from a where n is null
    union all select t.during from public.timeoffs t where p_off and t.resource_id = u.resource_id and t.active and t.during && w
    union all select tstzrange(null, null) where p > u.crowd or k > u.loungers) q
$$;
-- Скільки людей і лежаків просять, лежить у налаштуванні транзакції: його ставить internal.prep
create function internal.crowd_ask(p_resource uuid, p_key text) returns int language sql stable as $$ select (nullif(current_setting('hodynka.crowd', true), '')::jsonb -> p_resource::text ->> p_key)::int $$;
create function internal.crowd_busy(p_resource uuid, p_from timestamptz, p_to timestamptz, p_skip uuid) returns tstzmultirange language sql stable as $$
  select internal.crowd_ranges(internal.shared_unit(p_resource), tstzrange(p_from, p_to), p_skip, coalesce(internal.crowd_ask(p_resource, 'p'), 1), coalesce(internal.crowd_ask(p_resource, 'k'), 0), true) $$;

create function internal.crowd_alloc() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if new.visit_item_id is not null then
    select coalesce(i.people, 1), i.beds into new.people, new.beds from public.visit_items i join public.units u on u.service_id = i.service_id and u.resource_id = new.resource_id and u.shared where i.id = new.visit_item_id;
    new.beds := coalesce(new.beds, 0);
  end if;
  return new;
end $$;
create trigger crowd_alloc before insert on public.allocations for each row execute function internal.crowd_alloc();
-- Остання межа, як allocations_no_overlap для звичайних обʼєктів: більше людей, ніж дозволено, у базу не запишеться
create function internal.no_oversell() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare u public.units;
begin
  perform internal.lock_resources(array[new.resource_id]);
  u := internal.shared_unit(new.resource_id);
  if new.people is not null then
    if u.id is not null and internal.crowd_ranges(u, new.during, null, 0, 0, false) && new.during then perform internal.fail('SLOT_TAKEN', 'crowd'); end if;
  elsif new.visit_item_id is not null or new.class_session_id is not null then
    if exists (select from public.allocations a where a.resource_id = new.resource_id and a.active and a.people is not null and a.during && new.during) then perform internal.fail('SLOT_TAKEN', 'crowd'); end if;
  end if;
  return null;
end $$;
create trigger no_oversell after insert or update of active, during on public.allocations for each row when (new.active) execute function internal.no_oversell();

select internal.patch('internal.load_ctx(uuid[], uuid, text, timestamptz, timestamptz, uuid)', 'if exists (select from public.resources where id = x and active) then',
  'if (internal.shared_unit(x)).id is not null then m := internal.crowd_busy(x, p_from, p_to, p_skip_visit);
    elsif exists (select from public.resources where id = x and active) then');
select internal.patch('public.stay_now(uuid)', 'from unnest(internal.unit_busy(u.resource_id, now() - interval ''1 day'', now() + interval ''200 days'', null)) r',
  'from unnest(case when u.shared then internal.crowd_busy(u.resource_id, now() - interval ''1 day'', now() + interval ''200 days'', null) else internal.unit_busy(u.resource_id, now() - interval ''1 day'', now() + interval ''200 days'', null) end) r');
select internal.patch('public.stay_now(uuid)', 'and u.gone_at is null and not u.hidden)', 'and u.gone_at is null and not u.hidden and u.access <> ''free'')');

-- Люди й лежаки їдуть разом із послугою
select internal.patch('internal.clean_items(jsonb)', '''duration_min'', (e ->> ''duration_min'')::int,', '''duration_min'', (e ->> ''duration_min'')::int, ''people'', (e ->> ''people'')::int, ''beds'', nullif((e ->> ''beds'')::int, 0),');
select internal.patch('internal.clean_items(jsonb)', 'where not e ? ''service_id''', 'where not e ? ''service_id'' or (e ->> ''people'')::int not between 1 and 1000 or (e ->> ''beds'')::int not between 0 and 1000');
select internal.patch('internal.replan_core(uuid, jsonb, boolean)', '''service_id'', i.service_id,', '''service_id'', i.service_id, ''people'', i.people, ''beds'', i.beds,');
create or replace function internal.prep(p_business uuid, p_location uuid, p_items jsonb, p_public boolean, p_load tstzrange default null) returns jsonb language plpgsql stable as $$
-- Сезонна ЦІНА (не відсоток) для «усіх» задумана за ніч: на погодинні вона переходить, лише коли ночей у закладі немає або місце названо прямо.
-- В обʼєкта, який здають і так, і так, сезон вибирають один раз; години беруть із нього відсоток.
-- Спільний обʼєкт: n = людей, k = лежаків, day = ціна за весь день. in_stay ставить лише сама база (stay_calc_core), гість його не передасть
declare r jsonb := internal.prep_core(p_business, p_location, p_items, p_public, p_load); w record; u public.units; tz_ text; o uuid; nights boolean; n int; k int;
begin
  for w in select x.id, e.o::int - 1 k, e.j from jsonb_array_elements(p_items) with ordinality e(j, o) join public.units x on x.service_id = (e.j ->> 'service_id')::uuid and x.mode = 'hour' loop
    select * into u from public.units where id = w.id;
    if u.shared then
      n := coalesce((w.j ->> 'people')::int, 1); k := coalesce((w.j ->> 'beds')::int, 0);
      if p_public and not w.j ? 'snapshot' and n > u.crowd then perform internal.fail('TOO_MANY_GUESTS', u.crowd::text); end if;
      if k > u.loungers and not w.j ? 'snapshot' then perform internal.fail('BEDS_TAKEN', u.loungers::text); end if;
      perform set_config('hodynka.crowd', (coalesce(nullif(current_setting('hodynka.crowd', true), '')::jsonb, '{}') || jsonb_build_object(u.resource_id::text, jsonb_build_object('p', n, 'k', k)))::text, true);
      r := jsonb_set(r, array['items', w.k::text], (r #> array['items', w.k::text]) || jsonb_build_object('people', n, 'beds', k)) || '{"rated": true}';
    end if;
    continue when w.j ? 'snapshot';
    if p_public and (u.access = 'free' or u.access = 'stay' and not w.j ? 'in_stay') then perform internal.fail('UNKNOWN_SERVICE', u.name); end if;
    tz_ := coalesce(tz_, internal.unit_tz(p_business)); o := internal.pair_of(u);
    nights := coalesce(nights, exists (select from public.units where business_id = p_business and mode = 'night' and gone_at is null));
    r := jsonb_set(r, array['items', w.k::text, 'rates'], jsonb_build_object('tz', tz_, 'p', u.price, 'we', u.price_weekend, 'fix', u.cleaning, 'n', case when u.shared then n else 1 end, 'day', u.shared and u.ticket = 'day', 'bed', case when u.shared then k * u.lounger_price else 0 end,
      's', (select coalesce(jsonb_agg(jsonb_build_object('f', s.from_d, 't', s.to_d, 'p', s.price, 'pc', s.percent) order by s.unit_ids = '{}', s.to_d - s.from_d, s.created_at desc, s.id), '[]')
            from public.seasons s where s.business_id = p_business and s.to_d >= current_date - 1 and (s.unit_ids = '{}' or u.id = any (s.unit_ids) or o = any (s.unit_ids))
              and (s.percent is not null or s.price is not null and o is null and (s.unit_ids <> '{}' or not nights))))) || '{"rated": true}';
  end loop;
  return r;
end $$;
select internal.patch('internal.rate_plan(jsonb, internal.plan)', 't := p_spec -> ''items'' -> i -> ''rates''; continue when t is null;',
  'if p_spec -> ''items'' -> i ? ''people'' then p_plan.items := jsonb_set(p_plan.items, array[i::text], (p_plan.items -> i) || jsonb_build_object(''people'', p_spec -> ''items'' -> i -> ''people'', ''beds'', p_spec -> ''items'' -> i -> ''beds'')); end if;
    t := p_spec -> ''items'' -> i -> ''rates''; continue when t is null; s := null;');
select internal.patch('internal.rate_plan(jsonb, internal.plan)', 'to_jsonb(round(p * (p_plan.items -> i ->> ''dur'')::int / 60.0)::bigint + (t ->> ''fix'')::bigint)',
  'to_jsonb(round(p * coalesce((t ->> ''n'')::int, 1) * case when t -> ''day'' = ''true'' then 1 else (p_plan.items -> i ->> ''dur'')::int / 60.0 end)::bigint + (t ->> ''fix'')::bigint + coalesce((t ->> ''bed'')::bigint, 0))');
select internal.patch('internal.store_visit(uuid, jsonb, internal.plan)', 'starts_at, ends_at, plan, segments)', 'starts_at, ends_at, plan, segments, people, beds)');
select internal.patch('internal.store_visit(uuid, jsonb, internal.plan)', E'e -> ''segs''\n', E'e -> ''segs'', (e ->> ''people'')::int, coalesce((e ->> ''beds'')::int, 0)\n');
select internal.patch('internal.visit_core(uuid)', '''price'', i.price, ''starts_at''', '''price'', i.price, ''people'', i.people, ''beds'', i.beds, ''starts_at''');
select internal.patch('internal.vis_stay(uuid)', '''duration_min'', h -> ''dur'',', '''duration_min'', h -> ''dur'', ''people'', h -> ''people'', ''beds'', h -> ''beds'',');

-- Квиток на весь день: гість обирає день, приходить коли завгодно. У базі це час від відкриття (сьогодні: від зараз) до закриття
create function internal.day_span(u public.units, p_day date, p_at timestamptz) returns tstzrange language plpgsql stable as $$
declare l public.locations := internal.main_location(u.business_id); tz_ text := internal.unit_tz(u.business_id); r tstzrange;
begin
  select x into r from unnest(internal.open_hours(u.resource_id, l.id, tz_, p_day::timestamp at time zone tz_, (p_day + 1)::timestamp at time zone tz_)) x
    where (lower(x) at time zone tz_)::date = p_day or p_at <@ x order by p_at <@ x desc nulls last, upper(x) - lower(x) desc limit 1;
  if r is null then return null; end if;
  return tstzrange(greatest(lower(r), p_at), upper(r));
exception when data_exception then return null;
end $$;
create function internal.day_items(p_business uuid, p_items jsonb, p_start timestamptz) returns jsonb language plpgsql stable as $$
declare u public.units; r tstzrange; e jsonb; res jsonb := '[]'; m int;
begin
  for e in select x from jsonb_array_elements(p_items) with ordinality q(x, o) order by o loop
    select * into u from public.units where service_id = (e ->> 'service_id')::uuid and business_id = p_business and mode = 'hour' and shared and ticket = 'day';
    if u.id is not null and p_start is not null then
      r := internal.day_span(u, (p_start at time zone internal.unit_tz(p_business))::date, p_start);
      m := (extract(epoch from upper(r) - lower(r)) / 60)::int;
      e := e || jsonb_build_object('duration_min', case when r is null or lower(r) <> p_start or m < 60 then coalesce((e ->> 'duration_min')::int, 60) else least(m, 1440) end);
    end if;
    res := res || e;
  end loop;
  return res;
end $$;
select internal.patch('internal.book(uuid, uuid, jsonb, jsonb, timestamptz[], text, boolean, boolean, bigint, text, text, boolean)', 'items jsonb := internal.clean_items(p_items);', 'items jsonb := internal.day_items(p_business, internal.clean_items(p_items), p_starts[1]);');
create function internal.day_slots(b public.businesses, l public.locations, p_items jsonb, p_from date, p_to date, p_visit uuid)
  returns table (starts_at timestamptz, ends_at timestamptz, local_start timestamp, total bigint, staff_ids uuid[]) language plpgsql stable as $$
declare u public.units; d date; r tstzrange; st timestamptz; mins int; last_ int; spec jsonb; ctx record; pl internal.plan; soon timestamptz := date_bin('5 minutes', now() + make_interval(mins => b.min_notice_min), 'epoch') + interval '5 minutes';
begin
  select x.* into u from public.units x where x.service_id = (p_items -> 0 ->> 'service_id')::uuid;
  for d in select g::date from generate_series(greatest(p_from, (now() at time zone l.tz)::date), p_to, interval '1 day') g loop
    r := internal.day_span(u, d, null); continue when r is null;
    st := greatest(lower(r), soon); continue when st > upper(r) - interval '1 hour';
    mins := least((extract(epoch from upper(r) - st) / 60)::int, 1440);
    if p_visit is not null then mins := (select sum((x ->> 'm')::int) from jsonb_array_elements(p_items #> '{0,snapshot,plan}') x); continue when st + make_interval(mins => mins) > upper(r); end if;
    if mins is distinct from last_ then spec := internal.prep(b.id, l.id, case when p_visit is null then jsonb_set(p_items, '{0,duration_min}', to_jsonb(mins)) else p_items end, true); last_ := mins; end if;
    continue when internal.check_time(b, spec, l.tz, st) is not null;
    ctx := internal.load_ctx(internal.phys(spec), l.id, l.tz, st - interval '2 days', internal.ctx_to(spec, st), p_visit);
    pl := internal.plan(spec, ctx.open, ctx.busy, false, st);
    if pl.ok then starts_at := st; ends_at := st + make_interval(mins => mins); local_start := st at time zone l.tz; total := (pl.items -> 0 ->> 'price')::bigint; staff_ids := null; return next; end if;
  end loop;
end $$;
create function internal.is_day(p_items jsonb) returns boolean language sql stable as $$
  select exists (select from jsonb_array_elements(p_items) e join public.units u on u.service_id = (e ->> 'service_id')::uuid and u.shared and u.ticket = 'day' and u.mode = 'hour') $$;
do $$ declare fn text := 'public.get_free_slots(uuid, jsonb, date, date, uuid, uuid, text)'; begin
  -- in_stay: час для гостя, який живе (обʼєкти «лише для тих, хто живе»). Забронювати окремо з цією позначкою не можна: internal.book її не бере
  perform internal.patch(fn, 'spec := internal.prep(p_business_id, l.id, internal.clean_items(p_items), true);',
    'if jsonb_typeof(p_items) = ''array'' and p_items -> 0 -> ''in_stay'' = ''true'' then select jsonb_agg(x || ''{"in_stay": true}'') into f from jsonb_array_elements(internal.clean_items(p_items)) x; else f := internal.clean_items(p_items); end if;
    if internal.is_day(f) then
      if jsonb_array_length(f) > 1 then perform internal.fail(''BAD_INPUT'', ''day ticket alone''); end if;
      return query select * from internal.day_slots(b, l, f, p_from, p_to, null); return;
    end if;
    spec := internal.prep(p_business_id, l.id, f, true);');
  perform internal.patch(fn, 'spec := internal.prep(p_business_id, l.id, internal.replan_items(v.id, ''{}'', false), true);',
    'f := internal.replan_items(v.id, ''{}'', false);
    if jsonb_array_length(f) = 1 and internal.is_day(f) then return query select * from internal.day_slots(b, l, f, p_from, p_to, v.id); return; end if;
    spec := internal.prep(p_business_id, l.id, f, true);');
end $$;

-- Години під час проживання: люди, лежаки, «лише для своїх», «своїм безкоштовно»
select internal.patch('internal.stay_input(jsonb, text, boolean)', 'a := a || jsonb_build_object(''unit_id'', u, ''start'', internal.iso(t), ''duration_min'', n);',
  'a := a || (jsonb_build_object(''unit_id'', u, ''start'', internal.iso(t), ''duration_min'', n) || jsonb_strip_nulls(jsonb_build_object(''people'', internal.jint(e, ''people'', 1, 1000, null), ''beds'', nullif(internal.jint(e, ''beds'', 0, 1000, null), 0))));');
do $$ declare fn text := 'internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)'; begin
  perform internal.patch(fn, 'm int; f timestamptz;', 'm int; f timestamptz; need_beds int;');
  perform internal.patch(fn, 'and (y ->> ''start'')::timestamptz = st and (y ->> ''dur'')::int = mins;', 'and (y ->> ''start'')::timestamptz = st and (y ->> ''dur'')::int = mins and coalesce(e ->> ''people'', y ->> ''people'') is not distinct from y ->> ''people'' and coalesce(e ->> ''beds'', ''0'') = coalesce(y ->> ''beds'', ''0'');');
  perform internal.patch(fn, 'if h.id is null then perform internal.fail(''UNKNOWN_UNIT'', ''hours''); end if;',
    'if h.id is null or h.access = ''free'' and q is null then perform internal.fail(''UNKNOWN_UNIT'', ''hours''); end if;
    if q is null and h.access = ''stay'' and h.for_units <> ''{}'' and not u.id = any (h.for_units) then if p_public then why := coalesce(why, ''UNIT_UNFIT''); else warn := warn || ''UNIT_UNFIT''::text; end if; end if;
    m := case when h.shared then coalesce((q ->> ''people'')::int, (e ->> ''people'')::int, g) end; need_beds := case when h.shared then coalesce((e ->> ''beds'')::int, 0) else 0 end;');
  perform internal.patch(fn, 'jsonb_build_object(''service_id'', h.service_id, ''duration_min'', mins)', 'jsonb_build_object(''service_id'', h.service_id, ''duration_min'', mins, ''in_stay'', true, ''people'', m, ''beds'', need_beds)');
  perform internal.patch(fn, 'inc := case when pk', 'if q is null and h.guest_free and (h.for_units = ''{}'' or u.id = any (h.for_units)) then raw := need_beds * h.lounger_price; end if;
    inc := case when pk');
  perform internal.patch(fn, '''kind'', case when inc = mins then ''included'' else ''hour'' end)', '''people'', m, ''kind'', case when inc = mins or raw = 0 then ''included'' else ''hour'' end)');
  perform internal.patch(fn, '''dur'', mins, ''raw'', raw,', '''dur'', mins, ''people'', m, ''beds'', need_beds, ''raw'', raw,');
  perform internal.patch(fn, '''full_end'', f + make_interval(mins => h.gap_min), ''res'', h.resource_id)', '''full_end'', f + make_interval(mins => h.gap_min), ''res'', h.resource_id, ''people'', m, ''beds'', need_beds)');
end $$;

-- ---------- Обʼєкт: нові поля -------------------------------------------------
do $$ declare fn text := 'internal.save_unit_core(uuid, jsonb)'; begin
  -- Житлу після гостей треба час: дві години, але не більше, ніж є між виїздом і заїздом
  perform internal.patch(fn, 'u.gap_min := coalesce((t ->> ''gap_min'')::int, 0);', 'u.shared := false; u.loungers := 0; u.lounger_price := 0; u.ticket := ''hour''; u.access := ''all''; u.for_units := ''{}''; u.guest_free := false; u.tags := ''{}''; u.gap_min := (t ->> ''gap_min'')::int;');
  perform internal.patch(fn, 'u.gap_min := coalesce(internal.jint(p, ''gap_min'', 0, 1440, u.gap_min), 0);', 'u.gap_min := internal.jint(p, ''gap_min'', 0, 1440, u.gap_min);');
  perform internal.patch(fn, 'if u.max_hours < u.min_hours then', 'if p ? ''shared'' then
    if internal.jbool(p, ''shared'', false) is distinct from u.shared and not isnew and exists (select from public.allocations a where a.resource_id = u.resource_id and a.active and a.kind = ''booking'' and upper(a.during) > now()) then perform internal.fail(''UNIT_HAS_STAYS'', ''shared''); end if;
    u.shared := internal.jbool(p, ''shared'', false);
  end if;
  if u.shared and (u.mode <> ''hour'' or not isnew and internal.pair_of(u) is not null) then perform internal.fail(''BAD_INPUT'', ''shared''); end if;
  u.crowd := internal.jint(p, ''crowd'', 1, 5000, u.crowd); u.loungers := coalesce(internal.jint(p, ''loungers'', 0, 1000, u.loungers), 0); u.lounger_price := coalesce(internal.jint(p, ''lounger_price'', 0, 10000000, u.lounger_price), 0);
  u.ticket := coalesce(internal.jtext(p, ''ticket'', 5, u.ticket), ''hour''); u.access := coalesce(internal.jtext(p, ''access'', 5, u.access), ''all''); u.guest_free := internal.jbool(p, ''guest_free'', u.guest_free);
  if u.ticket not in (''hour'', ''day'') or u.access not in (''all'', ''stay'', ''free'') or u.mode = ''night'' and u.access <> ''all'' then perform internal.fail(''BAD_INPUT'', ''ticket/access''); end if;
  if not u.shared then u.crowd := null; u.loungers := 0; u.lounger_price := 0; u.ticket := ''hour''; end if;
  if p ? ''for_units'' then
    if jsonb_typeof(coalesce(nullif(p -> ''for_units'', ''null''), ''[]'')) <> ''array'' then perform internal.fail(''BAD_INPUT'', ''for_units''); end if;
    ids := array(select distinct y::uuid from jsonb_array_elements_text(coalesce(nullif(p -> ''for_units'', ''null''), ''[]'')) y);
    if exists (select from unnest(ids) y where not exists (select from public.units w where w.id = y and w.business_id = p_business_id and w.mode = ''night'' and w.gone_at is null)) then perform internal.fail(''UNKNOWN_UNIT'', ''for_units''); end if;
    u.for_units := ids; ids := ''{}'';
  end if;
  if p ? ''tags'' then
    if jsonb_typeof(p -> ''tags'') <> ''array'' or exists (select from jsonb_array_elements(p -> ''tags'') y where jsonb_typeof(y) <> ''string'') then perform internal.fail(''BAD_INPUT'', ''tags''); end if;
    u.tags := array(select btrim(y) from jsonb_array_elements_text(p -> ''tags'') with ordinality q(y, o) where btrim(y) <> '''' group by btrim(y) order by min(o));
    if cardinality(u.tags) > 12 or exists (select from unnest(u.tags) y where length(y) > 40) then perform internal.fail(''BAD_INPUT'', ''tags''); end if;
  end if;
  u.gap_min := coalesce(u.gap_min, case when u.mode = ''night'' then least(120, greatest(0, extract(epoch from u.check_in - u.check_out)::int / 60)) end, 0);
  if u.shared then u.gap_min := 0; end if;
  if u.max_hours < u.min_hours then');
  perform internal.patch(fn, '''washer'', ''view'', ''pool'', ''tree'')', '''washer'', ''view'', ''pool'', ''tree'', ''heat'', ''lounger'', ''towel'', ''cup'', ''music'', ''wc'')');
  perform internal.patch(fn, '''{pets,smoking,kids,party,quiet}''', '''{pets,smoking,kids,party,drinks,quiet}''');
  perform internal.patch(fn, 'array[''pets'', ''smoking'', ''kids'', ''party'']', 'array[''pets'', ''smoking'', ''kids'', ''party'', ''drinks'']');
  perform internal.patch(fn, '''{x,y}'', ''map''); u.map := jsonb_build_object(', '''{x,y,m}'', ''map''); u.map := jsonb_strip_nulls(jsonb_build_object(''m'', internal.jtext(u.map, ''m'', 12, null))) || jsonb_build_object(');
  -- Загальна зона чи басейн без оплати: стоїть на карті, але не бронюється
  perform internal.patch('internal.put_unit(public.units)', 'online = u.mode = ''hour'' and not u.hidden', 'online = u.mode = ''hour'' and not u.hidden and u.access <> ''free''');
  perform internal.patch('internal.put_unit(public.units)', 'photos = u.photos, link = u.link,', 'photos = u.photos, link = u.link, shared = u.shared, crowd = u.crowd, loungers = u.loungers, lounger_price = u.lounger_price, ticket = u.ticket, access = u.access, for_units = u.for_units, guest_free = u.guest_free, tags = u.tags,');
  perform internal.patch('internal.put_unit(public.units)', 'step_min = 30, duration_step_min = 60,', 'step_min = case when u.shared and u.ticket = ''day'' then 5 else 30 end, duration_step_min = case when u.shared and u.ticket = ''day'' then 5 else 60 end,');
  perform internal.patch('internal.put_unit(public.units)', 'then u.min_hours * 60 end, max_duration_min = case when u.mode = ''hour'' then u.max_hours * 60 end', 'then case when u.shared and u.ticket = ''day'' then 60 else u.min_hours * 60 end end, max_duration_min = case when u.mode = ''hour'' then case when u.shared and u.ticket = ''day'' then 1440 else u.max_hours * 60 end end');
  perform internal.patch('internal.sync_pair(uuid)', 'w.photos := s.photos;', 'w.photos := s.photos; w.tags := s.tags;');
  perform internal.patch('internal.unit_core(public.units, boolean)', '"party": false,', '"party": false, "drinks": false,');
  perform internal.patch('internal.unit_core(public.units, boolean)', '''sort'', u.sort)', '''sort'', u.sort, ''shared'', u.shared, ''crowd'', u.crowd, ''loungers'', u.loungers, ''lounger_price'', u.lounger_price, ''ticket'', u.ticket, ''access'', u.access, ''for_units'', u.for_units, ''guest_free'', u.guest_free, ''tags'', u.tags)');
  perform internal.patch('internal.put_pair(uuid, jsonb)', 'select * into w from public.units where resource_id = u.resource_id and mode <> u.mode;', 'select * into w from public.units where resource_id = u.resource_id and mode <> u.mode;
  if u.shared then perform internal.fail(''BAD_INPUT'', ''shared''); end if;');
end $$;
-- Те саме для обʼєктів, що вже є: там, де між виїздом і заїздом є час, перерва стає двогодинною. На заїзд того самого дня це не впливає
do $$ begin
  perform set_config('hodynka.unit', 'on', true);
  update public.units set gap_min = least(120, extract(epoch from check_in - check_out)::int / 60) where mode = 'night' and gap_min = 0 and check_in > check_out;
  update public.services s set buffer_after_min = u.gap_min from public.units u where u.service_id = s.id and u.mode = 'night' and s.buffer_after_min <> u.gap_min;
  perform set_config('hodynka.unit', '', true);
end $$;

-- «Прибрано» раніше, ніж минула перерва: решта часу вільна одразу
create or replace function public.unit_clean(p_unit_id uuid, p_clean boolean default true) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Будь-хто з команди: прибиральник має звичайну роль майстра. false = «треба прибрати»
declare u public.units := internal.team_unit(p_unit_id, '{owner,admin,receptionist,staff}');
begin
  if p_clean is null then perform internal.fail('BAD_INPUT', 'clean'); end if;
  perform internal.lock_resources(array[u.resource_id]);
  update public.units set dirty = not p_clean, cleaned_at = case when p_clean then now() else cleaned_at end, cleaned_by = case when p_clean then internal.uid() else cleaned_by end where id = u.id and dirty = p_clean;
  if p_clean then update public.allocations set during = tstzrange(lower(during), greatest(date_trunc('minute', now()), upper(core))) where resource_id = u.resource_id and active and kind = 'booking' and upper(core) <= now() and upper(during) > now(); end if;
  return jsonb_build_object('id', u.id, 'dirty', not p_clean);
end $$;
-- Шахматка й карта: смужка прибирання, люди в спільних обʼєктах
select internal.patch('public.app_stays(uuid, date, date)', '''hours'', (select coalesce(jsonb_agg(jsonb_build_object(''visit_id'', v.id, ''unit_id'', u.id,',
  '''gaps'', (select coalesce(jsonb_agg(jsonb_build_object(''unit_id'', u.id, ''local_start'', internal.local(upper(al.core), tz_), ''local_end'', internal.local(upper(al.during), tz_)) order by upper(al.core), u.id), ''[]'')
        from public.units u join public.allocations al on al.resource_id = u.resource_id and al.active and al.kind = ''booking'' and upper(al.during) > upper(al.core) and al.during && tstzrange(a, z) where u.business_id = p_business_id and u.gone_at is null and not (u.mode = ''hour'' and internal.pair_of(u) is not null)),
    ''hours'', (select coalesce(jsonb_agg(jsonb_build_object(''people'', i.people, ''beds'', i.beds, ''visit_id'', v.id, ''unit_id'', u.id,');

-- ---------- Порядок: за видом, а всередині за назвою (2 перед 10) -------------
create function internal.kind_rank(k text) returns int language sql immutable as $$ select coalesce(array_position('{cabin,dome,flat,bed,bunk,tent,sauna,tub,pool,gazebo,hall,studio,office,court,other}'::text[], k), 99) $$;
create function internal.name_key(t text) returns text language sql immutable as $$ select string_agg(case when m[1] ~ '^[0-9]' then lpad(m[1], 12, '0') else lower(m[1]) end, '' order by o) from regexp_matches(t, '([0-9]+|[^0-9]+)', 'g') with ordinality q(m, o) $$;
create function internal.sort_units(p_business uuid) returns void language sql as $$
  update public.units u set sort = q.k from (select w.id, dense_rank() over (order by internal.kind_rank(w.kind), internal.name_key(w.name), w.resource_id) k from public.units w where w.business_id = p_business and w.gone_at is null) q
    where u.id = q.id and u.sort <> q.k $$;
-- Порядок виставлено руками: нові стають у кінець своєї групи, решту не чіпаємо
create function internal.slot_units(p_business uuid, p_ids uuid[]) returns void language plpgsql as $$
declare k text := (select kind from public.units where id = p_ids[1]); s int;
begin
  select max(sort) into s from public.units where business_id = p_business and gone_at is null and kind = k and not id = any (p_ids);
  if s is null then return; end if;
  update public.units set sort = sort + cardinality(p_ids) where business_id = p_business and gone_at is null and sort > s and not id = any (p_ids);
  update public.units u set sort = s + q.o from unnest(p_ids) with ordinality q(id, o) where u.id = q.id;
end $$;
select internal.patch('public.save_unit(uuid, jsonb)', 'return r;', 'if not (select units_manual from public.businesses where id = p_business_id) then perform internal.sort_units(p_business_id);
  elsif not p ? ''id'' and not p ? ''sort'' then perform internal.slot_units(p_business_id, internal.uuids(r -> ''ids'')); end if;
  return r;');
create or replace function public.order_units(p_business_id uuid, p_ids uuid[]) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Досить одного id на обʼєкт: пара стає поруч. Порожній список = знову за видом і назвою
declare r jsonb;
begin
  if p_ids = '{}' then
    perform internal.config_lock(p_business_id); update public.businesses set units_manual = false where id = p_business_id; perform internal.sort_units(p_business_id);
    return jsonb_build_object('moved', 0);
  end if;
  r := internal.order_units_core(p_business_id, p_ids);
  update public.units w set sort = u.sort from public.units u where u.business_id = p_business_id and u.id = any (p_ids) and w.resource_id = u.resource_id and w.id <> u.id and not w.id = any (p_ids);
  update public.businesses set units_manual = true where id = p_business_id;
  return r;
end $$;
select internal.patch('internal.cfg_stay(uuid, boolean)', 'jsonb_build_object(''territory'', t,', 'jsonb_build_object(''territory'', t, ''units_manual'', (select units_manual from public.businesses where id = p_business),');
do $$ declare b uuid; begin for b in select distinct business_id from public.units loop perform internal.sort_units(b); end loop; end $$;

-- ---------- «Сповістити, коли звільниться» для ночей ---------------------------
-- Лист іде, щойно дати стали вільні. Нічого не тримаємо: хто перший забронює, того й місце
create table internal.stay_waits (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade, unit_id uuid references public.units on delete cascade,     -- null = будь-яке житло
  from_d date not null, to_d date not null check (to_d > from_d), guests int not null, name text, email text not null, lang text,
  token_hash bytea not null unique, created_at timestamptz not null default now(), checked_at timestamptz not null default now(), open boolean not null default false, told_at timestamptz, tells int not null default 0,
  ended_at timestamptz, ended text check (ended in ('booked', 'left', 'expired')));
create index on internal.stay_waits (business_id) where ended_at is null;
create index on internal.stay_waits (unit_id);
alter table internal.stay_waits enable row level security; revoke all on internal.stay_waits from public, anon, authenticated;
-- Який обʼєкт зараз вільний на ці дати (null = жоден)
create function internal.stay_wait_unit(w internal.stay_waits) returns uuid language plpgsql stable as $$
declare b public.businesses; x uuid; s public.stays;
begin
  select * into b from public.businesses where id = w.business_id;
  for x in select id from public.units where business_id = w.business_id and mode = 'night' and gone_at is null and not hidden and (w.unit_id is null or id = w.unit_id) and guests >= w.guests order by sort, id loop
    if (internal.stay_calc(b, jsonb_build_object('unit_id', x, 'from', w.from_d, 'to', w.to_d, 'guests', w.guests), true, s) -> 'ok') = 'true' then return x; end if;
  end loop;
  return null;
end $$;
create function public.join_stay_wait(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; w internal.stay_waits; h bytea; today date := (now() at time zone internal.unit_tz(p_business_id))::date;
begin
  select * into b from public.businesses where id = p_business_id; perform internal.online_ok(b);
  perform internal.only_keys(p, '{unit_id,from,to,guests,name,email,lang}', 'wait');
  w.id := gen_random_uuid(); w.business_id := b.id; w.unit_id := internal.juuid(p, 'unit_id'); w.from_d := internal.jdate(p, 'from', '2020-01-01', '2100-01-01'); w.to_d := internal.jdate(p, 'to', '2020-01-01', '2100-01-01');
  w.guests := coalesce(internal.jint(p, 'guests', 1, 1000, 1), 1); w.name := internal.jtext(p, 'name', 120, null); w.email := lower(internal.jtext(p, 'email', 254, null)); w.lang := case when p ->> 'lang' = 'en' then 'en' end;
  if w.email is null or w.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then perform internal.fail('BAD_INPUT', 'client email'); end if;
  if w.from_d is null or w.to_d is null or w.from_d < today or w.to_d - w.from_d not between 1 and 90 or w.from_d > today + b.max_advance_days then perform internal.fail('BAD_INPUT', 'from/to'); end if;
  if w.unit_id is not null and not exists (select from public.units where id = w.unit_id and business_id = b.id and mode = 'night' and gone_at is null and not hidden) then perform internal.fail('UNKNOWN_UNIT'); end if;
  if internal.wait_blocked(b.id, null, w.email) then perform internal.fail('CLIENT_BLOCKED'); end if;
  h := internal.net_hash();
  if h is not null then
    h := sha256(h || convert_to('wait', 'UTF8')); perform pg_advisory_xact_lock(hashtextextended('guard/' || encode(h, 'hex'), 0)); insert into internal.guard (net, business_id) values (h, b.id);
    if (select count(*) filter (where at > now() - interval '10 minutes') > 5 or count(*) > 15 from internal.guard where net = h and business_id = b.id and at > now() - interval '24 hours') then perform internal.fail('TOO_MANY_REQUESTS'); end if;
  end if;
  if internal.stay_wait_unit(w) is not null then return '{"free": true}'; end if;                       -- уже вільно: чекати нема на що
  perform pg_advisory_xact_lock(hashtextextended('wait/' || b.id, 0));
  if exists (select from internal.stay_waits x where x.business_id = b.id and x.ended_at is null and x.email = w.email and x.unit_id is not distinct from w.unit_id and x.from_d = w.from_d and x.to_d = w.to_d) then return '{"free": false}'; end if;
  if (select count(*) from internal.stay_waits x where x.business_id = b.id and x.ended_at is null and x.email = w.email) >= 5 then perform internal.fail('WAIT_LIMIT', '5'); end if;
  if (select count(*) from internal.stay_waits x where x.business_id = b.id and x.ended_at is null) >= 500 then perform internal.fail('LIMIT_REACHED', 'waitlist'); end if;
  insert into internal.stay_waits (id, business_id, unit_id, from_d, to_d, guests, name, email, lang, token_hash) values (w.id, w.business_id, w.unit_id, w.from_d, w.to_d, w.guests, w.name, w.email, w.lang, internal.key_hash(internal.link_key('stay-wait', w.id)));
  return '{"free": false}';
end $$;
-- Щохвилини, але рахуємо лише там, де щось змінилося, і раз на 3 години решту (мінімум ночей чи горизонт теж могли відкрити дати)
create function internal.tick_stay_wait() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w internal.stay_waits; b public.businesses; x uuid; t0 timestamptz := clock_timestamp();
begin
  update internal.stay_waits y set ended_at = now(), ended = 'expired' from public.businesses z where z.id = y.business_id and y.ended_at is null and y.from_d < (now() at time zone z.tz)::date;
  delete from internal.stay_waits where ended_at < now() - interval '7 days';
  for w in select y.* from internal.stay_waits y join public.businesses z on z.id = y.business_id and z.status <> 'suspended'
           left join lateral (select e.at from public.audit_log e where e.business_id = z.id order by e.at desc limit 1) ch on true
           where y.ended_at is null and (ch.at > y.checked_at - interval '10 seconds' or y.checked_at < now() - interval '3 hours') order by y.checked_at limit 40 for update of y skip locked loop
    exit when clock_timestamp() > t0 + interval '2 seconds';
    if exists (select from public.stays s join public.visits v on v.id = s.visit_id join public.clients c on c.id = v.client_id where s.business_id = w.business_id and v.status in ('confirmed', 'cancel_requested') and v.created_at > w.created_at
        and s.from_d < w.to_d and s.to_d > w.from_d and (lower(c.email) = w.email or exists (select from internal.mail m where m.visit_id = v.id and m.email = w.email))) then
      update internal.stay_waits set ended_at = now(), ended = 'booked' where id = w.id; continue;
    end if;
    begin x := internal.stay_wait_unit(w); exception when others then x := null; end;
    if x is not null and not w.open and w.tells < 3 and internal.mail_room('free') > 0 then
      select * into b from public.businesses where id = w.business_id;
      insert into internal.outbox (kind, business_id, email, info) values ('free', b.id, w.email, jsonb_build_object('stay', true, 'unit', (select name from public.units where id = x), 'unit_id', x, 'from', w.from_d, 'to', w.to_d, 'guests', w.guests,
        'lang', w.lang, 'business', b.name, 'slug', b.slug, 'phone', b.phone, 'cover', b.cover, 'last', w.tells = 2, 'token', internal.link_key('stay-wait', w.id)));
      update internal.stay_waits set open = true, tells = tells + 1, told_at = now(), checked_at = clock_timestamp() where id = w.id;
    else update internal.stay_waits set open = x is not null and (open or tells >= 3), checked_at = clock_timestamp() where id = w.id; end if;         -- знову зайняли й знову звільнили = знову новина
  end loop;
end $$;
select internal.patch('internal.notify_tick()', '''tick_wait'', ', '''tick_wait'', ''tick_stay_wait'', ');
-- Те саме посилання «Більше не чекаю», що й у звичайного листа очікування
alter function public.get_wait(text) rename to get_wait_core; alter function public.get_wait_core(text) set schema internal;
create function public.get_wait(p_token text) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb;
begin
  select jsonb_build_object('business', b.name, 'slug', b.slug, 'cover', b.cover, 'stay', true, 'services', coalesce((select name from public.units where id = w.unit_id), 'Проживання'), 'from', w.from_d, 'to', w.to_d, 'part', 'any', 'active', w.ended_at is null and w.from_d >= (now() at time zone b.tz)::date)
    into r from internal.stay_waits w join public.businesses b on b.id = w.business_id where w.token_hash = internal.key_hash(p_token);
  return coalesce(r, internal.get_wait_core(p_token));
end $$;
alter function public.leave_waitlist(text) rename to leave_wait_core; alter function public.leave_wait_core(text) set schema internal;
create function public.leave_waitlist(p_token text) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  update internal.stay_waits set ended_at = coalesce(ended_at, now()), ended = coalesce(ended, 'left') where token_hash = internal.key_hash(p_token);
  if not found then return internal.leave_wait_core(p_token); end if;
  delete from internal.outbox where kind = 'free' and done_at is null and info ->> 'token' = p_token;
  return public.get_wait(p_token);
end $$;

-- Під час проживання: спільне місце питає людей і лежаки, чуже (лише для іншого будиночка) і безкоштовне без запису не пропонуємо
select internal.patch('public.stay_more(uuid, text)', '''max_hours'', h.max_hours, ''photo'', h.photos[1])', '''max_hours'', h.max_hours, ''photo'', h.photos[1], ''shared'', h.shared, ''crowd'', h.crowd, ''loungers'', h.loungers, ''lounger_price'', h.lounger_price, ''ticket'', h.ticket, ''guest_free'', h.guest_free and (h.for_units = ''{}'' or s.unit_id = any (h.for_units)))');
select internal.patch('public.stay_more(uuid, text)', 'and not h.hidden and internal.pair_of(h) is null', 'and not h.hidden and h.access <> ''free'' and (h.access = ''all'' or h.for_units = ''{}'' or s.unit_id = any (h.for_units)) and internal.pair_of(h) is null');

-- Заїхати сьогодні ввечері: година заїзду вже минула, але до 21:00 гість ще встигає. Якщо заклад просить попередити за пів доби чи більше, лишається година заїзду
create function internal.stay_soon(a timestamptz, p_notice integer, p_tz text) returns boolean language sql stable as $$
  select case when p_notice >= 720 then a else greatest(a, ((a at time zone p_tz)::date + time '21:00') at time zone p_tz) end < now() + make_interval(mins => p_notice) $$;
select internal.patch('internal.stay_calc_core(businesses, jsonb, boolean, stays)', 'a < now() + make_interval(mins => b.min_notice_min)', 'internal.stay_soon(a, b.min_notice_min, tz_)');
select internal.patch('internal.stay_near(businesses, jsonb, integer, boolean, uuid, integer)', 'lower(r) < now() + make_interval(mins => b.min_notice_min)', 'internal.stay_soon(lower(r), b.min_notice_min, tz_)');
select internal.patch('public.stay_days(uuid, uuid, date, date, uuid, text, integer)', 'lower(k.w) >= now() + make_interval(mins => b.min_notice_min)', 'not internal.stay_soon(lower(k.w), b.min_notice_min, tz_)');
select internal.patch('public.stay_days(uuid, uuid, date, date, uuid, text, integer)', 'lower(w) >= now() + make_interval(mins => b.min_notice_min)', 'not internal.stay_soon(lower(w), b.min_notice_min, tz_)');

-- Скільки майбутніх бронювань тримають обʼєкт: питаємо до видалення пальцем, щоб не показувати «видалено» дарма
create function public.unit_ahead(p_id uuid) returns integer language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare u public.units := internal.team_unit(p_id, '{owner,admin}');
begin
  return (select count(distinct i.visit_id) from public.allocations a join public.visit_items i on i.id = a.visit_item_id where a.resource_id = u.resource_id and a.active and upper(a.core) > now());
end $$;
revoke all on function public.unit_ahead(uuid) from public, anon; grant execute on function public.unit_ahead(uuid) to authenticated, service_role;

do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname::text n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('join_stay_wait', 'get_wait', 'leave_waitlist') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); execute format('grant execute on function %s to anon, authenticated, service_role', f.s);
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.prosecdef and p.proname in ('crowd_alloc', 'no_oversell', 'tick_stay_wait', 'get_wait_core', 'leave_wait_core') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
  -- усе нове внутрішнє закрито від гостей і працівників так само, як старе
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and has_function_privilege('anon', p.oid, 'execute') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
  end loop;
end $$;
