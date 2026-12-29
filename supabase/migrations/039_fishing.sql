-- 2.9: рибні місця, платний ставок, прокат речей із кількістю (лежаки, човни, велосипеди…), ціна за весь день і за добу, свої правила з галочкою, залишок додаткового.
-- Наявні рядки не змінюються: усі нові поля порожні, а порожнє означає «як було».

-- full_price: ціна за весь день поруч із годинною (дорожче за день години не коштують); full_only: продаємо лише днем, тоді price = ціна за день.
-- round_price: доба за штуку, лише для речей; online_max: скільки з crowd продаємо онлайн; rods: скільки вудок можна
alter table public.units add column full_price bigint check (full_price >= 0), add column full_weekend bigint check (full_weekend >= 0), add column full_only boolean, add column round_price bigint check (round_price >= 0),
  add column online_max int check (online_max between 0 and 5000), add column rods int check (rods between 1 and 50);
alter table public.addons add column stock int check (stock between 0 and 5000);
alter table public.units drop constraint units_kind_check, add constraint units_kind_check check (kind in ('cabin', 'flat', 'bed', 'bunk', 'dome', 'tent', 'sauna', 'tub', 'gazebo', 'pool', 'lake', 'hall', 'studio', 'office', 'court', 'other', 'spot', 'fishing', 'thing'));
alter table public.units drop constraint units_ticket_check, add constraint units_ticket_check check (ticket in ('hour', 'day', 'round'));
alter table public.units add constraint units_round check (round_price is null or shared), add constraint units_ticket_round check (ticket <> 'round' or round_price is not null);
do $$ begin
  perform internal.patch('internal.unit_kind(text)', 'when ''hall'' then', 'when ''fishing'' then ''{"by":"night","name":"Рибне місце","guests":2,"price":0}'' when ''thing'' then ''{"by":"hour","name":"Прокат","guests":1,"price":0,"min_hours":1,"max_hours":8}'' when ''hall'' then');
  perform internal.patch('internal.kind_rank(text)', 'tent,sauna', 'tent,fishing,sauna'); perform internal.patch('internal.kind_rank(text)', 'other,spot', 'thing,other,spot');
end $$;

/* ─────────── Ціна за весь день і за добу ─────────── */
create function internal.day_unit(u public.units) returns boolean language sql immutable as $$ select u.mode = 'hour' and (u.shared and u.ticket = 'day' or coalesce(u.full_only, false)) $$;
-- Добою бронюють: у новому записі так сказав гість, у перенесенні видно з тривалості
create function internal.round_item(e jsonb, u public.units) returns boolean language sql immutable as $$
  select u.round_price is not null and case when e ? 'snapshot' then (select sum((x ->> 'm')::int) >= 1440 and sum((x ->> 'm')::int) % 1440 = 0 from jsonb_array_elements(e #> '{snapshot,plan}') x) else coalesce((e ->> 'round')::boolean, false) end $$;
-- Ця позиція на весь день: або обʼєкт здають лише так, або гість обрав тариф «весь день» замість годин
create function internal.day_item(e jsonb, u public.units) returns boolean language sql immutable as $$
  select not internal.round_item(e, u) and (internal.day_unit(u) or u.mode = 'hour' and u.full_price is not null and not e ? 'snapshot' and coalesce((e ->> 'full')::boolean, false)) $$;
create or replace function internal.is_day(p_items jsonb) returns boolean language sql stable as $$
  select exists (select from jsonb_array_elements(p_items) e join public.units u on u.service_id = (e ->> 'service_id')::uuid and internal.day_item(e, u)) $$;
create function internal.all_day(p_items jsonb) returns boolean language sql stable as $$
  select not exists (select from jsonb_array_elements(p_items) e where not exists (select from public.units u where u.service_id = (e ->> 'service_id')::uuid and internal.day_item(e, u))) $$;

create or replace function internal.day_items(p_business uuid, p_items jsonb, p_start timestamptz) returns jsonb language plpgsql stable as $$
-- Денні беремо від початку до закриття; кілька денних в одному бронюванні йдуть поруч, а не одне за одним
declare u public.units; r tstzrange; e jsonb; res jsonb := '[]'; m int; many boolean := internal.all_day(p_items);
begin
  for e in select x from jsonb_array_elements(p_items) with ordinality q(x, o) order by o loop
    select * into u from public.units y where y.service_id = (e ->> 'service_id')::uuid and y.business_id = p_business and internal.day_item(e, y);
    if u.id is not null and p_start is not null then
      r := internal.day_span(u, (p_start at time zone internal.unit_tz(p_business))::date, p_start);
      m := (extract(epoch from upper(r) - lower(r)) / 60)::int;
      e := e || jsonb_build_object('duration_min', case when r is null or lower(r) <> p_start or m < 60 then coalesce((e ->> 'duration_min')::int, 60) else least(m, 1440) end) || case when many and res <> '[]' then '{"parallel": true}' else '{}' end::jsonb;
    end if;
    res := res || e;
  end loop;
  return res;
end $$;

create or replace function internal.day_slots(b public.businesses, l public.locations, p_items jsonb, p_from date, p_to date, p_visit uuid)
  returns table(starts_at timestamptz, ends_at timestamptz, local_start timestamp, total bigint, staff_ids uuid[]) language plpgsql stable as $$
declare us public.units[]; d date; r tstzrange; st timestamptz; fin timestamptz; mins int[]; last_ int[]; its jsonb; spec jsonb; ctx record; pl internal.plan; i int; ok boolean;
        soon timestamptz;
begin
  select array_agg(x order by q.o) into us from jsonb_array_elements(p_items) with ordinality q(e, o) join public.units x on x.service_id = (q.e ->> 'service_id')::uuid;
  soon := date_bin('5 minutes', now() + make_interval(mins => case when exists (select from unnest(us) x where x.kind <> 'thing') then b.min_notice_min else 0 end), 'epoch') + interval '5 minutes';
  for d in select g::date from generate_series(greatest(p_from, (now() at time zone l.tz)::date), p_to, interval '1 day') g loop
    st := soon; ok := true; mins := '{}'; fin := null;
    for i in 1 .. cardinality(us) loop r := internal.day_span(us[i], d, null); if r is null then ok := false; exit; end if; st := greatest(st, lower(r)); end loop;
    continue when not ok;
    for i in 1 .. cardinality(us) loop
      r := internal.day_span(us[i], d, null); if st > upper(r) - interval '1 hour' then ok := false; exit; end if;
      mins := mins || least((extract(epoch from upper(r) - st) / 60)::int, 1440); fin := greatest(fin, st + make_interval(mins => mins[i]));
    end loop;
    continue when not ok;
    if p_visit is not null then mins[1] := (select sum((x ->> 'm')::int) from jsonb_array_elements(p_items #> '{0,snapshot,plan}') x); continue when st + make_interval(mins => mins[1]) > fin; fin := st + make_interval(mins => mins[1]); end if;
    if mins is distinct from last_ then
      if p_visit is null then select jsonb_agg(e || jsonb_build_object('duration_min', mins[o::int], 'parallel', o > 1) order by o) into its from jsonb_array_elements(p_items) with ordinality q(e, o); else its := p_items; end if;
      spec := internal.prep(b.id, l.id, its, true); last_ := mins;
    end if;
    continue when internal.check_time(b, spec, l.tz, st) is not null;
    ctx := internal.load_ctx(internal.phys(spec), l.id, l.tz, st - interval '2 days', internal.ctx_to(spec, st), p_visit);
    pl := internal.plan(spec, ctx.open, ctx.busy, false, st);
    if pl.ok then starts_at := st; ends_at := fin; local_start := st at time zone l.tz; select sum((e ->> 'price')::bigint) into total from jsonb_array_elements(pl.items) e; staff_ids := null; return next; end if;
  end loop;
end $$;

-- Ціна цілого дня на дату: вихідні й сезонний відсоток
create function internal.full_of(h public.units, d date) returns bigint language sql stable as $$
  select round(case when extract(isodow from d) in (6, 7) then coalesce(h.full_weekend, h.full_price) else h.full_price end * (100 + coalesce((select z.percent from public.seasons z where z.business_id = h.business_id and d between z.from_d and z.to_d and (z.unit_ids = '{}' or h.id = any (z.unit_ids)) and (z.percent is not null or z.price is not null and z.unit_ids <> '{}')
    order by z.unit_ids = '{}', z.to_d - z.from_d, z.created_at desc, z.id limit 1), 0)) / 100.0)::bigint $$;

do $do$ begin
  -- Годинна ціна не перевищує денної; доба рахується від своєї ціни
  perform internal.patch('internal.rate_plan(jsonb,internal.plan)', $p$if s is not null then p := coalesce((s ->> 'p')::bigint, round(p * (100 + (s ->> 'pc')::int) / 100.0)::bigint); end if;$p$,
    $p$if t ? 'rd' then p := (t ->> 'rd')::bigint; if s ->> 'pc' is not null then p := round(p * (100 + (s ->> 'pc')::int) / 100.0)::bigint; end if;
    elsif s is not null then p := coalesce(case when not t ? 'fd' then (s ->> 'p')::bigint end, round(p * (100 + (s ->> 'pc')::int) / 100.0)::bigint); end if;
    cov := null; if t ? 'full' then cov := round(case when extract(isodow from d) in (6, 7) then coalesce((t ->> 'fwe')::bigint, (t ->> 'full')::bigint) else (t ->> 'full')::bigint end * (100 + coalesce((s ->> 'pc')::int, 0)) / 100.0)::bigint; end if;$p$);
  perform internal.patch('internal.rate_plan(jsonb,internal.plan)', $p$round(p * coalesce((t ->> 'n')::int, 1) * case when t -> 'day' = 'true' then 1 else (p_plan.items -> i ->> 'dur')::int / 60.0 end)::bigint$p$,
    $p$round(coalesce((t ->> 'n')::int, 1) * case when t -> 'day' = 'true' then p when t ? 'rd' then p * ((p_plan.items -> i ->> 'dur')::int / 1440.0) else least(p * ((p_plan.items -> i ->> 'dur')::int / 60.0), cov) end)::bigint$p$);
  perform internal.patch('internal.hour_note(public.units,timestamptz,integer,integer,integer,bigint,text)', $p$v := base * n * (100 + pc) / 100.0 * case when h.shared and h.ticket = 'day' then 1 else p_min / 60.0 end;$p$,
    $p$v := base * n * (100 + pc) / 100.0 * case when internal.day_unit(h) then 1 else p_min / 60.0 end;
  if h.full_price is not null and not internal.day_unit(h) and n * internal.full_of(h, d) < v then return jsonb_build_object('full', internal.full_of(h, d)) || case when fee > 0 then jsonb_build_object('fee', fee) else '{}' end || case when bed > 0 then jsonb_build_object('beds', p_beds, 'bed', h.lounger_price) else '{}' end; end if;$p$);
  perform internal.patch('internal.stay_calc_core(public.businesses,jsonb,boolean,public.stays)', $p$'sum', round(v * mins / 60.0)::bigint + h.cleaning$p$, $p$'sum', least(round(v * mins / 60.0)::bigint, case when h.full_price is not null then (select min(internal.full_of(h, g::date)) from generate_series(d0, d1, interval '1 day') g) end) + h.cleaning$p$);
  perform internal.patch('internal.stay_calc_core(public.businesses,jsonb,boolean,public.stays)', $p$h.shared or h.ticket = 'day' or internal.sole(h)$p$, $p$h.shared or h.ticket = 'day' or internal.day_unit(h) or internal.sole(h)$p$);
  -- Річ на все проживання: ціна доби × ночі × штуки
  perform internal.patch('internal.stay_calc_core(public.businesses,jsonb,boolean,public.stays)', $p$if h.shared and whole_ or q is null$p$, $p$if h.shared and whole_ and h.round_price is null or q is null$p$);
  perform internal.patch('internal.stay_calc_core(public.businesses,jsonb,boolean,public.stays)', $p$raw := internal.whole_price(h, d0, d1);
      if internal.unit_busy(h.resource_id, st, f + make_interval(mins => h.gap_min), s.visit_id) &&$p$, $p$if h.shared then h.day_price := h.round_price; perform set_config('hodynka.crowd', jsonb_build_object(h.resource_id::text, jsonb_build_object('p', m, 'k', 0))::text, true); end if;
      raw := internal.whole_price(h, d0, d1) * case when h.shared then m else 1 end;
      if (case when h.shared then internal.crowd_busy(h.resource_id, st, f, s.visit_id) else internal.unit_busy(h.resource_id, st, f + make_interval(mins => h.gap_min), s.visit_id) end) &&$p$);

  perform internal.patch('internal.stay_input(jsonb,text,boolean)', $p$a := a || jsonb_build_object('unit_id', u, 'whole', true); continue;$p$, $p$a := a || (jsonb_build_object('unit_id', u, 'whole', true) || jsonb_strip_nulls(jsonb_build_object('people', case when exists (select from public.units y where y.id = u and y.shared) then internal.jint(e, 'people', 1, 1000, null) end))); continue;$p$);
  perform internal.patch('internal.prep(uuid,uuid,jsonb,boolean,tstzrange)', $p$'day', u.shared and u.ticket = 'day', $p$, $p$'day', internal.day_item(w.j, u), $p$);
  perform internal.patch('internal.prep(uuid,uuid,jsonb,boolean,tstzrange)', $p$and (s.percent is not null or s.price is not null and o is null and (s.unit_ids <> '{}' or not nights))))) || '{"rated": true}';$p$,
    $p$and (s.percent is not null or s.price is not null and o is null and (s.unit_ids <> '{}' or not nights)))) || case when internal.round_item(w.j, u) then jsonb_build_object('rd', u.round_price) when internal.day_item(w.j, u) and u.full_price is not null then jsonb_build_object('fd', true, 'p', u.full_price, 'we', u.full_weekend) when u.full_price is not null then jsonb_strip_nulls(jsonb_build_object('full', u.full_price, 'fwe', u.full_weekend)) else '{}' end) || '{"rated": true}';$p$);
  -- Речам підготовка не потрібна: беруть одразу. Добою можна й через ніч, коли зачинено
  perform internal.patch('internal.prep(uuid,uuid,jsonb,boolean,tstzrange)', $p$    continue when w.j ? 'snapshot';
    if p_public and (u.access$p$, $p$    if u.kind = 'thing' then r := jsonb_set(r, array['items', w.k::text, 'notice'], '0'); end if;
    if internal.day_item(w.j, u) then r := jsonb_set(r, array['items', w.k::text, 'step'], '5'); end if;
    if internal.round_item(w.j, u) then r := r || '{"free": true}'; elsif (w.j ->> 'round')::boolean then perform internal.fail('BAD_DURATION', 'round'); end if;
    continue when w.j ? 'snapshot';
    if p_public and not w.j ? 'in_stay' then
      mn := (w.j ->> 'duration_min')::int;
      if internal.round_item(w.j, u) then if mn is null or mn % 1440 <> 0 then perform internal.fail('BAD_DURATION', 'round'); end if;
      elsif (w.j ->> 'full')::boolean and not internal.day_item(w.j, u) then perform internal.fail('BAD_DURATION', 'full');
      elsif u.ticket = 'round' or not internal.day_item(w.j, u) and (mn > (case when u.full_price is not null then 1440 else u.max_hours * 60 end) or mn < u.min_hours * 60 or mn % 60 <> 0) then perform internal.fail('BAD_DURATION', u.max_hours::text); end if;
    end if;
    if p_public and (u.access$p$);
  perform internal.patch('internal.prep(uuid,uuid,jsonb,boolean,tstzrange)', $p$n > u.crowd then perform internal.fail('TOO_MANY_GUESTS', u.crowd::text)$p$, $p$n > internal.crowd_max(u) then perform internal.fail('TOO_MANY_GUESTS', internal.crowd_max(u)::text)$p$);
  perform internal.patch('internal.prep(uuid,uuid,jsonb,boolean,tstzrange)', $p$or u.shared and u.ticket = 'day' then perform internal.fail('PACKAGE_UNFIT')$p$, $p$or internal.day_item(w.j, u) or internal.round_item(w.j, u) then perform internal.fail('PACKAGE_UNFIT')$p$);
  perform internal.patch('internal.prep(uuid,uuid,jsonb,boolean,tstzrange)', $p$  return r;
end$p$, $p$  if r ? 'free' and exists (select from jsonb_array_elements(p_items) e where not exists (select from public.units y where y.service_id = (e ->> 'service_id')::uuid and internal.round_item(e, y))) then perform internal.fail('BAD_INPUT', 'round alone'); end if;
  return r;
end$p$);
  perform internal.patch('internal.clean_items(jsonb)', $p$'shift', nullif((e ->> 'shift')::int, 0),$p$, $p$'full', nullif(coalesce((e ->> 'full')::boolean, false), false), 'round', nullif(coalesce((e ->> 'round')::boolean, false), false), 'shift', nullif((e ->> 'shift')::int, 0),$p$);
  perform internal.patch('public.get_free_slots(uuid,jsonb,date,date,uuid,uuid,text)', $p$if jsonb_array_length(f) > 1 then perform internal.fail('BAD_INPUT', 'day ticket alone'); end if;$p$, $p$if not internal.all_day(f) then perform internal.fail('BAD_INPUT', 'day ticket alone'); end if;$p$);
  perform internal.patch('public.get_free_slots(uuid,jsonb,date,date,uuid,uuid,text)', $p$pl := internal.plan(spec, ctx.open, ctx.busy, false, st);$p$, $p$pl := internal.plan(spec, ctx.open, ctx.busy, spec ? 'free', st);$p$);
  perform internal.patch('internal.book(uuid,uuid,jsonb,jsonb,timestamptz[],text,boolean,boolean,bigint,text,text,boolean)', $p$pl := internal.plan(spec, ctx.open, ctx.busy, false, st); if not pl.ok$p$,
    $p$pl := internal.plan(spec, ctx.open, ctx.busy, spec ? 'free', st); if pl.ok and spec ? 'free' and p_public and not exists (select from unnest(ctx.open) o where o @> st) then pl.ok := false; pl.reason := 'OUTSIDE_HOURS'; end if; if not pl.ok$p$);

  perform internal.patch('internal.place(public.visits,jsonb,jsonb,timestamptz,boolean)', 'ctx.busy, p_free_hours, p_start)', $p$ctx.busy, p_free_hours or p_spec ? 'free', p_start)$p$);
  perform internal.patch('internal.put_unit(public.units)', $p$stay_price = u.stay_price, day_price = u.day_price,$p$, $p$stay_price = u.stay_price, day_price = u.day_price, full_price = u.full_price, full_weekend = u.full_weekend, full_only = u.full_only, round_price = u.round_price, online_max = u.online_max, rods = u.rods,$p$);
  perform internal.patch('internal.put_unit(public.units)', $p$step_min = case when u.shared and u.ticket = 'day' then 5 else 30 end, duration_step_min = case when u.shared and u.ticket = 'day' then 5 else 60 end$p$, $p$step_min = case when internal.day_unit(u) then 5 else 30 end, duration_step_min = case when internal.day_unit(u) or u.full_price is not null then 5 else 60 end$p$);
  perform internal.patch('internal.put_unit(public.units)', $p$min_duration_min = case when u.mode = 'hour' then case when u.shared and u.ticket = 'day' then 60 else u.min_hours * 60 end end, max_duration_min = case when u.mode = 'hour' then case when u.shared and u.ticket = 'day' then 1440 else u.max_hours * 60 end end$p$,
    $p$min_duration_min = case when u.mode = 'hour' then case when internal.day_unit(u) or u.ticket = 'round' or u.full_price is not null then 60 else u.min_hours * 60 end end, max_duration_min = case when u.mode = 'hour' then case when u.round_price is not null then 20160 when internal.day_unit(u) or u.full_price is not null then 1440 else u.max_hours * 60 end end$p$);
  perform internal.patch('internal.put_pair(uuid,jsonb)', '{price,stay_price,day_price,', '{price,stay_price,day_price,full_price,full_weekend,full_only,');
  perform internal.patch('internal.sync_pair(uuid)', 'w.tags := s.tags;', 'w.tags := s.tags; w.rods := s.rods;');
  perform internal.patch('internal.save_unit_core(uuid,jsonb)', $p$  if u.ticket not in ('hour', 'day')$p$, $p$  u.full_price := internal.jint(p, 'full_price', 0, 10000000, u.full_price); u.full_weekend := internal.jint(p, 'full_weekend', 0, 10000000, u.full_weekend); u.full_only := nullif(internal.jbool(p, 'full_only', u.full_only), false);
  u.round_price := internal.jint(p, 'round_price', 0, 10000000, u.round_price); u.online_max := internal.jint(p, 'online_max', 0, 5000, u.online_max); u.rods := internal.jint(p, 'rods', 1, 50, u.rods);
  if u.kind = 'thing' and (u.mode <> 'hour' or not u.shared or u.crowd is null or u.access = 'free') then perform internal.fail('BAD_INPUT', 'thing'); end if;
  if u.mode = 'night' or u.access = 'free' then u.full_price := null; u.full_only := null; u.round_price := null; u.online_max := null; end if;
  if u.shared then u.full_only := null; else u.round_price := null; u.online_max := null; if u.ticket = 'round' then u.ticket := 'hour'; end if; end if;
  if u.full_only or u.ticket <> 'hour' and u.shared then u.full_price := null; end if;
  if u.full_price is null then u.full_weekend := null; end if;
  if u.ticket = 'round' and u.round_price is null then perform internal.fail('BAD_INPUT', 'round_price'); end if;
  if u.online_max >= u.crowd then u.online_max := null; end if;
  if u.ticket not in ('hour', 'day', 'round')$p$);
  perform internal.patch('internal.unit_core(public.units,boolean)', $p$'crowd', u.crowd,$p$, $p$'crowd', case when p_team then u.crowd else least(u.crowd, u.online_max) end, 'full_price', u.full_price, 'full_weekend', u.full_weekend, 'full_only', coalesce(u.full_only, false), 'round_price', u.round_price, 'rods', u.rods,$p$);
  perform internal.patch('internal.unit_core(public.units,boolean)', $p$jsonb_build_object('hidden', u.hidden,$p$, $p$jsonb_build_object('online_max', u.online_max, 'hidden', u.hidden,$p$);
end $do$;

/* ─────────── Кількість: скільки ще вільно ─────────── */
-- «Зайняти ще»: роздали на місці понад те, що лишали для тих, хто підійшов. Саме звільняється наприкінці дня
create table internal.crowd_holds (id uuid primary key default gen_random_uuid(), unit_id uuid not null references public.units(id) on delete cascade, during tstzrange not null, n int not null check (n between 1 and 5000), by_ uuid, at timestamptz not null default now());
create index on internal.crowd_holds (unit_id);
revoke all on internal.crowd_holds from public, anon, authenticated, service_role;
create function internal.crowd_max(u public.units) returns int language sql stable as $$ select case when u.online_max is not null and internal.from_client(u.business_id) then least(u.crowd, u.online_max) else u.crowd end $$;
do $do$ begin
  perform internal.patch('internal.crowd_ranges(public.units,tstzrange,uuid,integer,integer,boolean)', 'with a as materialized (', 'with lim as materialized (select internal.crowd_max(u) m), a as materialized (');
  perform internal.patch('internal.crowd_ranges(public.units,tstzrange,uuid,integer,integer,boolean)', $p$      union all select tstzrange(v.starts_at, s.out_at)$p$, $p$      union all select h.during, h.n, 0 from internal.crowd_holds h where p_off and h.unit_id = u.id and h.during && w
      union all select tstzrange(v.starts_at, s.out_at)$p$);
  perform internal.patch('internal.crowd_ranges(public.units,tstzrange,uuid,integer,integer,boolean)', 'sum(a.n) + p > u.crowd', 'sum(a.n) + p > (select m from lim)');
  perform internal.patch('internal.crowd_ranges(public.units,tstzrange,uuid,integer,integer,boolean)', 'where p > u.crowd', 'where p > (select m from lim)');
end $do$;

create function internal.peak(p_during tstzrange[], p_n int[], w tstzrange) returns int language sql immutable as $$
  with a as (select * from unnest(p_during, p_n) q(d, n) where d && w), pt as (select lower(d * w) t from a union select lower(w))
  select coalesce(max((select coalesce(sum(a.n), 0) from a where a.d @> pt.t)), 0)::int from pt $$;
-- Скільки людей чи штук ще вміститься на весь час w. p_all: рахувати від усіх, а не від онлайн-частини
create function internal.crowd_left(u public.units, w tstzrange, p_skip uuid) returns int language plpgsql stable as $$
declare lo int := 0; hi int := internal.crowd_max(u); mid int;
begin
  if hi is null then return null; end if;
  -- та сама функція, що й відмовляє в бронюванні: два різні підрахунки колись розійшлися б
  while lo < hi loop mid := (lo + hi + 1) / 2; if internal.crowd_ranges(u, w, p_skip, mid, 0, true) && w then hi := mid - 1; else lo := mid; end if; end loop;
  return lo;
end $$;

create function internal.addon_units(s public.stays, p_id uuid) returns int language sql stable as $$
  select (internal.addon_used(s, p_id) + coalesce((select sum(coalesce((e ->> 'qty')::int, 1)) from jsonb_array_elements(internal.pk_parts(nullif(s.terms -> 'pk', 'null')) -> 'addons') e where e ->> 'id' = p_id::text), 0))::int
    * case when exists (select from public.addons a where a.id = p_id and a.per in ('guest', 'guest_night')) then s.guests else 1 end $$;
create function internal.addon_uses(p_addon uuid, p_business uuid, w tstzrange, p_skip uuid) returns table(d tstzrange, n int) language sql stable as $$
  select tstzrange(i.starts_at, i.ends_at), (e ->> 'n')::int from public.visits v join public.visit_items i on i.visit_id = v.id cross join lateral jsonb_array_elements(i.extras) e
    where v.business_id = p_business and v.status in ('confirmed', 'cancel_requested', 'completed') and v.starts_at < upper(w) and v.ends_at > lower(w) and tstzrange(i.starts_at, i.ends_at) && w and v.id is distinct from p_skip and jsonb_typeof(i.extras) = 'array' and e ->> 'id' = p_addon::text
  union all select tstzrange(v.starts_at, s.out_at), internal.addon_units(s, p_addon) from public.stays s join public.visits v on v.id = s.visit_id
    where s.business_id = p_business and v.status in ('confirmed', 'cancel_requested', 'completed') and s.state <> 'out' and v.starts_at < upper(w) and s.out_at > greatest(lower(w), v.starts_at) and v.id is distinct from p_skip $$;
create function internal.addon_left(a public.addons, w tstzrange, p_skip uuid) returns int language sql stable as $$
  select case when a.stock is not null then greatest(0, a.stock - (select internal.peak(array_agg(x.d), array_agg(x.n), w) from internal.addon_uses(a.id, a.business_id, w, p_skip) x)) end $$;

create function internal.stock_guard() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Двадцять перший підсак із двадцяти не продати навіть одночасно з двох телефонів: рядок товару замкнено до кінця запису
declare a public.addons; w tstzrange; v public.visits; now_ int; was int; same boolean := false;
begin
  if not exists (select from public.addons where business_id = new.business_id and stock is not null) then return null; end if;
  select * into v from public.visits where id = new.visit_id; if v.status in ('cancelled', 'no_show', 'waitlisted') then return null; end if;
  if tg_table_name = 'stays' then w := tstzrange(v.starts_at, new.out_at); else w := tstzrange(new.starts_at, new.ends_at); end if;
  if isempty(w) then return null; end if;
  for a in select * from public.addons where business_id = new.business_id and stock is not null order by id loop
    if tg_table_name = 'stays' then
      now_ := internal.addon_units(new, a.id); if tg_op = 'UPDATE' then was := internal.addon_units(old, a.id); same := new.out_at <= old.out_at and new.from_d >= old.from_d; end if;
    else
      now_ := (select sum((e ->> 'n')::int) from jsonb_array_elements(case when jsonb_typeof(new.extras) = 'array' then new.extras else '[]' end) e where e ->> 'id' = a.id::text);
      if tg_op = 'UPDATE' then was := (select sum((e ->> 'n')::int) from jsonb_array_elements(case when jsonb_typeof(old.extras) = 'array' then old.extras else '[]' end) e where e ->> 'id' = a.id::text); same := new.starts_at >= old.starts_at and new.ends_at <= old.ends_at; end if;
    end if;
    continue when coalesce(now_, 0) = 0 or same and now_ <= coalesce(was, 0);
    perform from public.addons where id = a.id for no key update;
    if (select internal.peak(array_agg(x.d), array_agg(x.n), w) from internal.addon_uses(a.id, a.business_id, w, null) x) > a.stock then perform internal.fail('ADDON_MAX', a.name); end if;
  end loop;
  return null;
end $$;
create trigger stock_guard after insert or update of extras, starts_at, ends_at on public.visit_items for each row execute function internal.stock_guard();
create trigger stock_guard after insert or update of ask, terms, from_d, to_d, out_at, guests on public.stays for each row execute function internal.stock_guard();

do $do$ begin
  perform internal.patch('internal.addon_json(public.addons)', $p$'max_qty', a.max_qty,$p$, $p$'max_qty', a.max_qty, 'stock', a.stock,$p$);
  perform internal.patch('public.save_addon(uuid,jsonb)', $p$  if a.name is null or a.price is null$p$, $p$  a.stock := case when a.per <> 'meal' then internal.jint(p, 'stock', 0, 5000, a.stock) end;
  if a.name is null or a.price is null$p$);
  perform internal.patch('public.save_addon(uuid,jsonb)', 'active, note, cut_days, cut_time) values', 'active, note, cut_days, cut_time, stock) values');
  perform internal.patch('public.save_addon(uuid,jsonb)', 'a.note, a.cut_days, a.cut_time)', 'a.note, a.cut_days, a.cut_time, a.stock)');
  perform internal.patch('public.save_addon(uuid,jsonb)', 'cut_time = excluded.cut_time', 'cut_time = excluded.cut_time, stock = excluded.stock');
  perform internal.patch('public.stay_more(uuid,text)', $p$else greatest(a.max_qty - internal.addon_used(s, a.id) - internal.addon_packed(s, a.id)::int, 0) end$p$, $p$else greatest(least(a.max_qty - internal.addon_used(s, a.id) - internal.addon_packed(s, a.id)::int, internal.addon_left(a, tstzrange(v.starts_at, greatest(s.out_at, v.starts_at + interval '1 minute')), null)), 0) end$p$);
  perform internal.patch('public.stay_more(uuid,text)', $p$'crowd', h.crowd,$p$, $p$'crowd', least(h.crowd, h.online_max), 'full_price', h.full_price, 'full_weekend', h.full_weekend, 'full_only', coalesce(h.full_only, false), 'round_price', h.round_price, 'icon', h.icon,$p$);
end $do$;

-- Скільки вільно на обраний час: люди чи штуки в спільних місцях і залишок додаткового. Без часу: зараз
create function public.things_left(p_business_id uuid, p_start timestamptz, p_end timestamptz, p_visit_id uuid default null, p_token text default null) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; w tstzrange;
begin
  select * into b from public.businesses where id = p_business_id; if b.id is null then perform internal.fail('NOT_FOUND', 'business'); end if;
  if p_visit_id is not null then perform internal.access((select v from public.visits v where v.id = p_visit_id and v.business_id = b.id), p_token); elsif internal.from_client(b.id) then perform internal.online_ok(b); end if;
  if p_start is null or p_end is null or p_end <= p_start or p_end - p_start > interval '400 days' or p_start < now() - interval '400 days' then perform internal.fail('BAD_INPUT', 'range'); end if;
  w := tstzrange(p_start, p_end);
  return jsonb_build_object('units', (select coalesce(jsonb_object_agg(u.id, internal.crowd_left(u, w, p_visit_id)), '{}') from public.units u where u.business_id = b.id and u.shared and u.crowd is not null and u.gone_at is null and u.access <> 'free' and (not u.hidden or not internal.from_client(b.id))),
    'addons', (select coalesce(jsonb_object_agg(a.id, internal.addon_left(a, w, p_visit_id)), '{}') from public.addons a where a.business_id = b.id and a.stock is not null and a.active));
end $$;

/* ─────────── «Сьогодні»: зайняти ще, немає вільних ─────────── */
create function internal.day_end(u public.units) returns timestamptz language sql stable as $$
  select greatest(coalesce(upper(internal.day_span(u, (now() at time zone internal.unit_tz(u.business_id))::date, null)), now()), now() + interval '1 minute') $$;
create function public.things_today(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Для команди. taken: заброньовано просто зараз, held: позначили на місці, left: скільки ще продається онлайн до кінця дня
begin
  if not exists (select from public.memberships m where m.business_id = p_business_id and m.user_id = internal.uid()) then perform internal.fail('FORBIDDEN'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('unit_id', u.id, 'total', u.crowd, 'online', least(u.crowd, coalesce(u.online_max, u.crowd)), 'held', h.n, 'taken', t.n,
      'left', case when z.off then 0 else greatest(0, least(u.crowd, coalesce(u.online_max, u.crowd)) - h.n - t.peak) end, 'off', z.off, 'until', to_char(e.x at time zone internal.unit_tz(u.business_id), 'HH24:MI')) order by u.sort, u.id), '[]')
    from public.units u cross join lateral (select internal.day_end(u) x) e
      cross join lateral (select coalesce(sum(y.n), 0)::int n from internal.crowd_holds y where y.unit_id = u.id and y.during @> now()) h
      cross join lateral (select coalesce(sum(al.people) filter (where al.during @> now()), 0)::int n, coalesce(internal.peak(array_agg(al.during), array_agg(al.people), tstzrange(now(), e.x)), 0) peak from public.allocations al where al.resource_id = u.resource_id and al.active and al.people is not null and al.during && tstzrange(now(), e.x)) t
      cross join lateral (select exists (select from public.timeoffs f where f.resource_id = u.resource_id and f.active and f.during && tstzrange(now(), e.x)) or h.n >= u.crowd as off) z
    where u.business_id = p_business_id and u.kind = 'thing' and u.gone_at is null and not u.hidden);
end $$;
create function public.hold_things(p_unit_id uuid, p_n int) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Скільки зараз роздано на місці понад запас: 0 = звільнити, повна кількість = «немає вільних». Діє до кінця дня
declare u public.units := internal.team_unit(p_unit_id, '{owner,admin,receptionist,staff}');
begin
  if u.crowd is null or not u.shared then perform internal.fail('BAD_INPUT', 'unit'); end if;
  if p_n is null or p_n not between 0 and u.crowd then perform internal.fail('BAD_INPUT', 'n'); end if;
  perform internal.lock_resources(array[u.resource_id]);
  delete from internal.crowd_holds where unit_id = u.id;
  if p_n > 0 then insert into internal.crowd_holds (unit_id, during, n, by_) values (u.id, tstzrange(now(), internal.day_end(u)), p_n, internal.uid()); end if;
  return public.things_today(u.business_id);
end $$;

/* ─────────── Свої правила, риба за кілограм ─────────── */
do $do$ begin
  perform internal.patch('public.save_more(uuid,jsonb)', 'later_ahead,later_back}', 'later_ahead,later_back,terms,fish}');
  perform internal.patch('public.save_more(uuid,jsonb)', $p$  if p ? 'later_ahead' then$p$, $p$  -- terms: свої правила, які гість підтверджує галочкою. fish: риба за кілограм (платять на місці після зважування) і скільки улову входить у ціну
  if p ? 'terms' then n := internal.jtext(p, 'terms', 8000, null); m := m - 'terms' || case when n is null then '{}' else jsonb_build_object('terms', n) end; end if;
  if p ? 'fish' then
    c := p -> 'fish';
    if c = 'null' then m := m - 'fish';
    else
      perform internal.only_keys(c, '{list,note}', 'fish');
      if jsonb_typeof(c -> 'list') is distinct from 'array' or jsonb_array_length(c -> 'list') > 30 or exists (select from jsonb_array_elements(c -> 'list') y where jsonb_typeof(y) <> 'object') then perform internal.fail('BAD_INPUT', 'fish'); end if;
      if exists (select from jsonb_array_elements(c -> 'list') y where internal.jtext(y, 'n', 40, null) is null or internal.jint(y, 'p', 0, 10000000, null) is null) then perform internal.fail('BAD_INPUT', 'fish'); end if;
      c := jsonb_build_object('list', (select coalesce(jsonb_agg(jsonb_build_object('n', btrim(y ->> 'n'), 'p', (y ->> 'p')::bigint) order by o), '[]') from jsonb_array_elements(c -> 'list') with ordinality q(y, o)), 'note', internal.jtext(c, 'note', 300, null));
      m := m - 'fish' || case when c -> 'list' = '[]' and c -> 'note' = 'null' then '{}' else jsonb_build_object('fish', c) end;
    end if;
  end if;
  if p ? 'later_ahead' then$p$);
  perform internal.patch('internal.pub_season(uuid)', $p$'later_back', b.more -> 'later_back',$p$, $p$'later_back', b.more -> 'later_back', 'terms', b.more -> 'terms', 'fish', b.more -> 'fish',$p$);
  -- Риболовля на карті
  perform internal.patch('internal.territory_items(jsonb)', $p$'bench', 'play')$p$, $p$'bench', 'play', 'reeds', 'boat', 'fish', 'rods', 'scales', 'umbrella')$p$);
end $do$;

-- Рибне місце й речі напрокат після гостей не прибирають, як номер
create function internal.no_dirt() returns trigger language plpgsql as $$ begin new.dirty := false; return new; end $$;
create trigger no_dirt before update of dirty on public.units for each row when (new.dirty and new.kind in ('fishing', 'thing')) execute function internal.no_dirt();
select internal.patch('internal.tell_clean(uuid,uuid)', $p$tz_ := internal.unit_tz(u.business_id);$p$, $p$if u.kind in ('fishing', 'thing') then return; end if; tz_ := internal.unit_tz(u.business_id);$p$);

do $$ declare f record; begin
  for f in select p.oid::regprocedure s, n.nspname ns from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'internal') and p.proname in ('day_unit', 'day_item', 'round_item', 'all_day', 'full_of', 'crowd_max', 'peak', 'crowd_left', 'addon_uses', 'addon_units', 'addon_left', 'stock_guard', 'things_left', 'day_end', 'things_today', 'hold_things', 'no_dirt') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
    if f.ns = 'public' then execute format('grant execute on function %s to authenticated, service_role', f.s); end if;
  end loop;
  grant execute on function public.things_left(uuid, timestamptz, timestamptz, uuid, text) to anon;
end $$;
