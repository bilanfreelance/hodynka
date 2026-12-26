-- Версія 2.4: чан чи сауна з окремою ціною для тих, хто проживає; послуги (масаж) як додаток до проживання; кілька днів чана одним бронюванням.
--
-- ЦІНА ОБʼЄКТА. price (і price_weekend) = ціна за годину. Коли прийти можна й без проживання (access = all), це ціна для таких людей, а
--   stay_price = за годину для тих, хто проживає (null = так само), day_price = за добу для тих, хто проживає (null = за добу не беруть).
-- За годину гість із проживанням бере, коли ticket = hour; за добу, коли ticket = day або є day_price. Обидва способи разом: ticket = hour і day_price.
-- Старе (access = stay, ticket = day) працює як було: ціна доби лежить у price.
--
-- ПОСЛУГИ. stay_free = входить у ціну проживання; stay_time = гість сам обирає час у межах проживання (інакше домовляються на місці);
--   stay_alone = можна записатися й без проживання. У закладах без житла ці поля нічого не змінюють.

alter table public.units add column stay_price bigint check (stay_price >= 0), add column day_price bigint check (day_price >= 0);
alter table public.services add column stay_free boolean not null default false, add column stay_time boolean not null default false, add column stay_alone boolean not null default false;

-- ---------- ціна обʼєкта ----------
select internal.patch('internal.put_unit(public.units)', 'ticket = u.ticket,', 'ticket = u.ticket, stay_price = u.stay_price, day_price = u.day_price,');
select internal.patch('internal.unit_core(public.units, boolean)', $p$'ticket', u.ticket,$p$, $p$'ticket', u.ticket, 'stay_price', u.stay_price, 'day_price', u.day_price,$p$);
select internal.patch('public.save_unit(uuid, jsonb)', 'lounger_price,ticket,', 'lounger_price,ticket,stay_price,day_price,');
select internal.patch('internal.save_unit_core(uuid, jsonb)', $p$if u.access <> 'stay' or u.guest_free then u.ticket := 'hour'; end if; end if;$p$,
  $p$end if;
  u.stay_price := internal.jint(p, 'stay_price', 0, 10000000, u.stay_price); u.day_price := internal.jint(p, 'day_price', 0, 10000000, u.day_price);
  if u.mode = 'night' or u.guest_free or u.access <> 'all' then u.stay_price := null; end if;
  if u.mode = 'night' or u.guest_free or u.access = 'free' or u.shared then u.day_price := null; end if;
  if not u.shared and (u.guest_free or u.access = 'free' or u.access = 'all' and u.day_price is null) then u.ticket := 'hour'; end if;$p$);
-- Сезонна ЦІНА для всіх задумана за ніч у будиночку, на добу чана не переходить (як і на години, див. internal.prep)
create or replace function internal.whole_price(h public.units, p_from date, p_to date) returns bigint language sql stable as $$
  select sum(coalesce(z.price, round(y.p * (100 + coalesce(z.percent, 0)) / 100.0)::bigint))::bigint
  from (select d::date d, case when h.day_price is not null then h.day_price when extract(isodow from d) in (5, 6) then coalesce(h.price_weekend, h.price) else h.price end p from generate_series(p_from, p_to - 1, interval '1 day') d) y
  left join lateral (select case when h.day_price is null then s.price end price, s.percent from public.seasons s where s.business_id = h.business_id and y.d between s.from_d and s.to_d and (s.unit_ids = '{}' or h.id = any (s.unit_ids))
      and (s.percent is not null or s.price is not null and s.unit_ids <> '{}' and h.day_price is null) order by s.unit_ids = '{}', s.to_d - s.from_d, s.created_at desc, s.id limit 1) z on true $$;

select internal.patch('internal.prep(uuid, uuid, jsonb, boolean, tstzrange)', $p$'p', u.price, 'we', u.price_weekend,$p$,
  $p$'p', case when w.j ? 'in_stay' then coalesce(u.stay_price, u.price) else u.price end, 'we', case when w.j ? 'in_stay' and u.stay_price is not null then null else u.price_weekend end,$p$);
select internal.patch('internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)', $p$(h.ticket = 'day') <> whole_ and$p$, $p$(whole_ and h.ticket <> 'day' and h.day_price is null or not whole_ and h.ticket = 'day') and$p$);
select internal.patch('internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)', $p$jsonb_build_object('t', h.name, 'n', case when whole_$p$, $p$jsonb_build_object('t', h.name, 'unit', h.id, 'whole', whole_, 'n', case when whole_$p$);
-- Чан щодня протягом довгого проживання: до 40 годин-записів замість 9
select internal.patch('internal.stay_input(jsonb, text, boolean)', 'jsonb_array_length(e) > 9 then', 'jsonb_array_length(e) > 40 then');
select internal.patch('internal.more_calc(public.visits, public.stays, public.businesses, jsonb, uuid)', $p$jsonb_array_length(i -> 'hours') > 9 then$p$, $p$jsonb_array_length(i -> 'hours') > 40 then$p$);
-- Сторінка гостя, який уже живе: спільне й безкоштовне просити не треба; ціни ті, що для мешканців
select internal.patch('public.stay_more(uuid, text)', $p$'price', h.price, 'price_weekend', h.price_weekend,$p$, $p$'price', coalesce(h.stay_price, h.price), 'price_weekend', case when h.stay_price is null then h.price_weekend end,$p$);
select internal.patch('public.stay_more(uuid, text)', 'not internal.sole(h) and', $p$not internal.sole(h) and not (h.shared and h.guest_free and (h.for_units = '{}' or s.unit_id = any (h.for_units))) and$p$);

-- ---------- сторінка після бронювання: прибирання всіх обʼєктів, а не лише першого ----------
select internal.patch('internal.vis_stay(uuid)', $p$'cleaning', i.hour_fee))$p$, $p$'cleaning', (select sum(x.hour_fee) from public.visit_items x where x.visit_id = p_visit and x.hour_unit is not null),
      'fees', (select coalesce(jsonb_object_agg(x.id, x.hour_fee) filter (where x.hour_fee > 0), '{}') from public.visit_items x where x.visit_id = p_visit and x.hour_unit is not null)))$p$);

-- ---------- послуги до проживання ----------
create function internal.has_lodging(p_business uuid) returns boolean language sql stable as $$
  select exists (select from public.units where business_id = p_business and mode = 'night' and gone_at is null and not hidden) $$;
-- Ціна «на місці»: найдешевший майстер, як і «від» на сторінці
create function internal.stay_svc_price(s public.services) returns bigint language sql stable as $$
  select round(coalesce((select min(coalesce(ss.price, sl.price, s.price)) from public.service_staff ss join public.resources r on r.id = ss.resource_id and r.active and r.bookable_online
      left join public.service_levels sl on sl.service_id = s.id and sl.level_id = r.level_id where ss.service_id = s.id), s.price)
    * case when s.price_per_hour then coalesce(s.min_duration_min, (select sum(minutes) from public.service_segments g where g.service_id = s.id and g.kind <> 'cleanup')) / 60.0 else 1 end)::bigint $$;
-- Усі, хто може знадобитися для послуги: їх блокуємо, щоб двоє гостей не взяли той самий час
create function internal.svc_resources(p_service uuid) returns uuid[] language sql stable as $$
  with r as (select resource_id id from public.service_staff where service_id = p_service
    union select x.id from public.service_resource_requirements q left join public.requirement_resources rr on rr.requirement_id = q.id join public.resources x on x.id = rr.resource_id or x.pool_id = q.pool_id where q.service_id = p_service)
  select coalesce(array_agg(id), '{}') from (select id from r union select c.child_id from public.resource_components c join r on r.id = c.parent_id) z $$;

-- [{id, qty}] домовляються на місці; [{id, start}] гість обрав час
create function internal.services_in(e jsonb, p_tz text) returns jsonb language plpgsql stable as $$
declare a jsonb := '[]'; y jsonb; u uuid; n int; x text; t timestamptz;
begin
  e := coalesce(nullif(e, 'null'), '[]');
  if jsonb_typeof(e) <> 'array' or jsonb_array_length(e) > 20 then perform internal.fail('BAD_INPUT', 'services'); end if;
  for y in select z from jsonb_array_elements(e) z loop
    if jsonb_typeof(y) <> 'object' then perform internal.fail('BAD_INPUT', 'services'); end if;
    u := internal.juuid(y, 'id'); n := coalesce(internal.jint(y, 'qty', 0, 20, 1), 1); x := internal.jtext(y, 'start', 40, null); t := null;
    if u is null then perform internal.fail('BAD_INPUT', 'services'); end if;
    if x is not null then
      if x !~ '^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)?$' then perform internal.fail('BAD_INPUT', 'services'); end if;
      begin t := case when x ~ '(Z|[+-]\d\d(:?\d\d)?)$' and x ~ 'T.*(Z|[+-])|:.*(Z|[+-])' then x::timestamptz else x::timestamp at time zone p_tz end;
      exception when others then perform internal.fail('BAD_INPUT', 'services'); end;
      if extract(second from t) <> 0 then perform internal.fail('BAD_INPUT', 'services'); end if;
    end if;
    if exists (select from jsonb_array_elements(a) z where z ->> 'id' = u::text and (t is null or not z ? 'start' or (z ->> 'start')::timestamptz = t)) then perform internal.fail('BAD_INPUT', 'services'); end if;
    if t is not null then a := a || jsonb_build_object('id', u, 'start', internal.iso(t)); elsif n > 0 then a := a || jsonb_build_object('id', u, 'qty', n); end if;
  end loop;
  return (select coalesce(jsonb_agg(z order by z ->> 'id', z ->> 'start'), '[]') from jsonb_array_elements(a) z);
end $$;
select internal.patch('internal.stay_input(jsonb, text, boolean)', 'if p_staff then', $p$if p ? 'services' then r := r || jsonb_build_object('services', internal.services_in(p -> 'services', p_tz)); end if;
  if p_staff then$p$);
create or replace function internal.stay_resources(p_business uuid, p jsonb) returns uuid[] language sql stable as $$
  select coalesce(array_agg(u.resource_id), '{}') || coalesce((select array_agg(x) from jsonb_array_elements(coalesce(p -> 'services', '[]')) s, unnest(internal.svc_resources((s ->> 'id')::uuid)) x where s ? 'start'), '{}') from public.units u where u.business_id = p_business
    and (u.id::text = p ->> 'unit_id' or exists (select from jsonb_array_elements(coalesce(p -> 'hours', '[]')) h where h ->> 'unit_id' = u.id::text)) $$;

-- До порахованого проживання додаємо замовлене під час нього (extras) і послуги. Послуга «на місці» нікого не займає: її вартість іде в проживання, як і додаткове.
-- Послуга з часом стає окремим рядком візиту зі своїм майстром. Те, що вже було в бронюванні, лишається за тією ж ціною й у того самого майстра (terms.svc)
create or replace function internal.stay_calc(b public.businesses, p jsonb, p_public boolean, s public.stays) returns jsonb language plpgsql stable as $$
declare c jsonb := internal.stay_calc_core(b, p, p_public, s); x bigint := 0; t bigint; e jsonb; o jsonb; v public.services; pr bigint; n int; lines jsonb := '[]'; items jsonb := '[]'; keep_ jsonb := '[]'; one jsonb;
  tz_ text; st timestamptz; z timestamptz; a0 timestamptz; z0 timestamptz; spec jsonb; ctx record; pl internal.plan; why text; hint text; l uuid; k int; i int; who text;
begin
  if coalesce(jsonb_array_length(p -> 'extras'), 0) + coalesce(jsonb_array_length(p -> 'services'), 0) = 0 then return c; end if;
  if jsonb_array_length(coalesce(p -> 'extras', '[]')) > 0 then
    select sum((y ->> 'sum')::bigint), jsonb_agg(jsonb_build_object('t', y -> 't', 'n', y -> 'n', 'price', y -> 'price', 'sum', y -> 'sum', 'kind', 'addon') order by q.o) into x, lines from jsonb_array_elements(p -> 'extras') with ordinality q(y, o);
  end if;
  t := (c ->> 'total')::bigint + x;
  for e in select y from jsonb_array_elements(coalesce(p -> 'services', '[]')) y loop
    tz_ := coalesce(tz_, internal.unit_tz(b.id)); l := (c #>> '{_,location}')::uuid; a0 := (c #>> '{_,items,0,start}')::timestamptz; z0 := (c #>> '{_,out_at}')::timestamptz; st := (e ->> 'start')::timestamptz; o := null; who := null;
    select y into o from jsonb_array_elements(coalesce(s.terms -> 'svc', '[]')) y where y ->> 'id' = e ->> 'id' and (y ->> 'start')::timestamptz is not distinct from st;
    select * into v from public.services where id = (e ->> 'id')::uuid and business_id = b.id and not is_class and (o is not null or active and (online or not p_public)) and not exists (select from public.units u where u.service_id = services.id);
    if v.id is null then perform internal.fail('ADDON_UNFIT', 'services'); end if;
    if st is null then
      if o is null and p_public and v.stay_time then perform internal.fail('ADDON_UNFIT', 'services'); end if;                              -- власник щойно ввімкнув вибір часу
      n := (e ->> 'qty')::int; pr := coalesce((o ->> 'price')::bigint, case when v.stay_free then 0 else internal.stay_svc_price(v) end); x := x + pr * n; t := t + pr * n;
      one := jsonb_build_object('t', v.name, 'svc', v.id, 'n', n, 'price', pr, 'sum', pr * n, 'kind', case when pr = 0 then 'included' else 'service' end);
      keep_ := keep_ || jsonb_build_object('id', v.id, 'price', pr);
    else
      if o is not null then
        pr := (o ->> 'price')::bigint; who := o ->> 'staff'; z := (o #>> '{item,end}')::timestamptz; items := items || (o -> 'item');
      else
        if p_public and not v.stay_time then perform internal.fail('ADDON_UNFIT', 'services'); end if;
        spec := internal.prep(b.id, l, jsonb_build_array(jsonb_build_object('service_id', v.id, 'in_stay', true)), p_public);
        ctx := internal.load_ctx(internal.phys(spec), l, tz_, st - interval '2 days', internal.ctx_to(spec, st), s.visit_id);
        -- Час, який щойно зайняли інші рядки цього ж бронювання (сауна, інша послуга)
        for i in 1 .. cardinality(ctx.busy) loop
          ctx.busy[i] := ctx.busy[i] + coalesce((select range_agg(q.r) from (
              select tstzrange((y ->> 'start')::timestamptz, (y ->> 'full_end')::timestamptz) r from jsonb_array_elements(c #> '{_,items}') y where (y ->> 'res')::uuid = (internal.phys(spec))[i]
              union all select tstzrange((w ->> 'f0')::timestamptz, (w ->> 'f1')::timestamptz) from jsonb_array_elements(items) y, jsonb_array_elements(y -> 'allocs') w where (w ->> 'phys')::uuid = (internal.phys(spec))[i]) q), '{}');
        end loop;
        pl := internal.plan(spec, ctx.open, ctx.busy, not p_public, st);
        if not pl.ok then
          if why is null then why := pl.reason; hint := internal.local(st, tz_); end if;
          pr := case when v.stay_free then 0 else internal.stay_svc_price(v) end; z := st;
        else
          pr := case when v.stay_free then 0 else (pl.items -> 0 ->> 'price')::bigint end; z := (pl.items -> 0 ->> 'end')::timestamptz;
          if p_public and why is null then why := internal.check_time(b, spec, tz_, st); hint := case when why is not null then internal.local(st, tz_) end; end if;
          select r.name into who from public.resources r where r.id = any (pl.a_log) and r.kind = 'staff' order by array_position(pl.a_log, r.id) limit 1;
          one := (pl.items -> 0) || jsonb_build_object('parallel', true, 'price', pr, 'allocs', (select jsonb_agg(jsonb_build_object('req', pl.a_req[q], 'log', pl.a_log[q], 'phys', (internal.phys(spec))[pl.a_idx[q]],
              'c0', lower(pl.a_core[q]), 'c1', upper(pl.a_core[q]), 'f0', lower(pl.a_full[q]), 'f1', upper(pl.a_full[q])) order by q) from generate_series(1, cardinality(pl.a_item)) q));
          items := items || one; o := jsonb_build_object('id', v.id, 'start', internal.iso(st), 'price', pr, 'staff', who, 'item', one);
        end if;
      end if;
      if (st < a0 or z > z0) and why is null then
        if p_public then why := 'OUTSIDE_STAY'; hint := internal.local(st, tz_); else c := jsonb_set(c, '{warn}', case when c -> 'warn' ? 'OUTSIDE_STAY' then c -> 'warn' else (c -> 'warn') || '["OUTSIDE_STAY"]' end); end if;
      end if;
      t := t + pr; if o is not null then keep_ := keep_ || o; end if;
      one := jsonb_build_object('t', v.name, 'svc', v.id, 'n', 1, 'price', pr, 'sum', pr, 'kind', case when pr = 0 then 'included' else 'service' end, 'at', internal.local(st, tz_), 'staff', who);
    end if;
    lines := lines || one;
  end loop;
  c := c || jsonb_build_object('total', t, 'lines', (c -> 'lines') || lines);
  if c ->> 'why' is null and why is not null then c := c || jsonb_build_object('ok', false, 'why', why, 'hint', hint); end if;
  if c -> 'prepay' <> 'null' then c := jsonb_set(c, '{prepay,amount}', to_jsonb(internal.prepay_sum(t, b.prepay_percent))); end if;
  c := jsonb_set(jsonb_set(c, '{_,terms,svc}', keep_), '{_,items}', (c #> '{_,items}') || items);
  return jsonb_set(c, '{_,items,0,price}', to_jsonb((c #>> '{_,items,0,price}')::bigint + x));
end $$;
select internal.patch('internal.stay_near(public.businesses, jsonb, integer, boolean, uuid, integer)', '{addons,hours,', '{addons,services,hours,');

-- Рядок проживання чи години займає одне місце (res); послуга з часом = стільки, скільки порахував планувальник (allocs)
create or replace function internal.stay_store(p_visit uuid, p_items jsonb) returns void language plpgsql as $$
declare spec jsonb; pl internal.plan; ph uuid[];
begin
  select array_agg(distinct x) into ph from (select (e ->> 'res')::uuid x from jsonb_array_elements(p_items) e where e ? 'res' union all select (a ->> 'phys')::uuid from jsonb_array_elements(p_items) e, jsonb_array_elements(e -> 'allocs') a) q;
  select jsonb_build_object('phys', to_jsonb(ph), 'items', jsonb_agg(jsonb_build_object('must', case when e ? 'res' then jsonb_build_array(e -> 'res') else '[]' end) order by o)) into spec from jsonb_array_elements(p_items) with ordinality t(e, o);
  pl.ok := true;
  select jsonb_agg((e - '{res,full_end,allocs}'::text[]) || case when e ? 'allocs' then '{}' else jsonb_build_object('segs', jsonb_build_array(jsonb_build_object('kind', 'work', 'min', e -> 'dur', 'start', e -> 'start', 'end', e -> 'end', 'staff', false, 'room', true, 'equipment', false))) end order by o)
    into pl.items from jsonb_array_elements(p_items) with ordinality t(e, o);
  select array_agg(q.o - 1 order by q.o, q.n), array_agg(q.req order by q.o, q.n), array_agg(q.log order by q.o, q.n), array_agg(array_position(ph, q.phys) order by q.o, q.n), array_agg(tstzrange(q.c0, q.c1) order by q.o, q.n), array_agg(tstzrange(q.f0, q.f1) order by q.o, q.n)
    into pl.a_item, pl.a_req, pl.a_log, pl.a_idx, pl.a_core, pl.a_full from (
      select o::int o, 1 n, (select r.id from public.service_resource_requirements r where r.service_id = (e ->> 'service_id')::uuid order by r.sort, r.id limit 1) req, (e ->> 'res')::uuid log, (e ->> 'res')::uuid phys,
          (e ->> 'start')::timestamptz c0, (e ->> 'end')::timestamptz c1, (e ->> 'start')::timestamptz f0, (e ->> 'full_end')::timestamptz f1 from jsonb_array_elements(p_items) with ordinality t(e, o) where not e ? 'allocs'
      union all select o::int, m::int, (a ->> 'req')::uuid, (a ->> 'log')::uuid, (a ->> 'phys')::uuid, (a ->> 'c0')::timestamptz, (a ->> 'c1')::timestamptz, (a ->> 'f0')::timestamptz, (a ->> 'f1')::timestamptz
        from jsonb_array_elements(p_items) with ordinality t(e, o), jsonb_array_elements(e -> 'allocs') with ordinality w(a, m)) q;
  perform internal.store_visit(p_visit, spec, pl);
end $$;

-- Без проживання записатися можна лише на те, що власник дозволив. Перенести вже наявний запис (snapshot) можна завжди
select internal.patch('internal.prep(uuid, uuid, jsonb, boolean, tstzrange)', 'begin
  for w in', $p$begin
  if p_public and internal.has_lodging(p_business) then
    select s.name into tz_ from jsonb_array_elements(p_items) e join public.services s on s.id = (e ->> 'service_id')::uuid
      where not e ? 'snapshot' and not e ? 'in_stay' and not e ? 'for_class' and not s.is_class and not s.stay_alone and not exists (select from public.units x where x.service_id = s.id) limit 1;
    if found then perform internal.fail('UNKNOWN_SERVICE', tz_); end if;
    tz_ := null;
  end if;
  for w in$p$);

select internal.patch('public.save_service(uuid, jsonb)', 'update public.services set is_class = g,', $p$update public.services set stay_free = not g and internal.jbool(p, 'stay_free', stay_free), stay_time = not g and internal.jbool(p, 'stay_time', stay_time), stay_alone = not g and internal.jbool(p, 'stay_alone', stay_alone), is_class = g,$p$);
select internal.patch('internal.config_core(uuid)', $p$'per_hour', s.price_per_hour,$p$, $p$'per_hour', s.price_per_hour, 'stay_free', s.stay_free, 'stay_time', s.stay_time, 'stay_alone', s.stay_alone,$p$);
select internal.patch('internal.public_core(text)', $p$'per_hour', s.price_per_hour,$p$, $p$'per_hour', s.price_per_hour, 'stay_free', s.stay_free, 'stay_time', s.stay_time, 'stay_alone', s.stay_alone,$p$);
-- Про послугу «на місці» домовляються із закладом: майстра в застосунку для неї може й не бути
select internal.patch('internal.public_core(text)', $p$(s.is_class or (n.any_ and (not n.staffed or w.ids is not null)))$p$, $p$(s.is_class or (n.any_ and (not n.staffed or w.ids is not null)) or not s.stay_time and internal.has_lodging(b.id))$p$);

-- Масаж, замовлений разом із проживанням: майстер, який бачить лише своє, теж бачить його у своєму розкладі
select internal.patch('public.app_calendar(uuid, date, date)', 'where mine is null and s.business_id = p_business_id', 'where (mine is null or al.resource_id = mine) and s.business_id = p_business_id');
select internal.patch('public.app_calendar(uuid, date, date)', $p$'visit_id', v.id, 'local_start', internal.local(lower(al.core), tz_)$p$, $p$'visit_id', v.id, 'title', i.service_name, 'local_start', internal.local(lower(al.core), tz_)$p$);

revoke all on function internal.has_lodging(uuid), internal.stay_svc_price(public.services), internal.svc_resources(uuid), internal.services_in(jsonb, text) from public, anon, authenticated;
