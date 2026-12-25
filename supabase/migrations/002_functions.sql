-- =====================================================================
--  functions.sql — уся логіка запису. Після schema.sql.
--
--  Помилка = RAISE з MESSAGE-кодом (SQLSTATE P0001), деталі в DETAIL:
--   SLOT_TAKEN            час уже зайнято (або відпустка/блок)
--   OUTSIDE_HOURS         поза графіком майстра/кабінету/філії
--   TOO_SOON / TOO_FAR    раніше мінімального часу до запису / далі горизонту
--   TOO_LATE              дедлайн самостійної зміни минув
--   BAD_START             час не на сітці кроку
--   BAD_DURATION          недозволена тривалість
--   UNKNOWN_SERVICE / UNKNOWN_RESOURCE / UNKNOWN_LOCATION / NOT_FOUND
--   STAFF_CANNOT_DO_SERVICE / RESOURCE_NOT_SUITABLE / NO_SUITABLE_RESOURCE
--   USE_CLASS_BOOKING, CLASS_FULL, ALREADY_BOOKED, SESSION_CLOSED
--   PRICE_CHANGED, VERSION_CONFLICT, WRONG_STATUS, SWAP_UNSUPPORTED
--   IDEMPOTENCY_MISMATCH / BAD_KEY, BAD_INPUT, CONFIG_ERROR, SERIES_CONFLICT
--   BUSINESS_SUSPENDED / ONLINE_DISABLED / DAILY_LIMIT, ALREADY_CLAIMED
--   SLUG_TAKEN, TOO_MANY_BUSINESSES
--   INVITE_USED (прийняте/відхилене/відкликане), INVITE_EXPIRED, ALREADY_MEMBER, RESOURCE_TAKEN
--   LOGIN_REQUIRED, FORBIDDEN, RETRY (повторити той самий запит)
--  Також повторювати на SQLSTATE 40001 і 40P01.
--
--  Один планувальник (plan_items) обслуговує і get_free_slots, і створення,
--  і перенесення: показаний слот і перевірка на запис не можуть розійтися в
--  правилах. Під час запису план рахується ПІД блокуванням ресурсів, а
--  exclusion constraint страхує, якщо в коді колись з'явиться помилка.
-- =====================================================================

create type internal.timeline as (
  ok boolean, staff tstzrange[], room tstzrange[], equipment tstzrange[], client_end timestamptz, segs jsonb);
create type internal.plan as (
  ok boolean, reason text, nodes int, items jsonb,
  a_item int[], a_req uuid[], a_log uuid[], a_idx int[], a_core tstzrange[], a_full tstzrange[]);

create function internal.fail(p_code text, p_detail text default null) returns void language plpgsql as $$
begin
  raise exception using errcode = 'P0001', message = p_code, detail = coalesce(p_detail, '');
end $$;

create function internal.need_role(p_business uuid, p_roles public.member_role[]) returns void language plpgsql as $$
begin
  if not internal.has_role(p_business, p_roles) then perform internal.fail('FORBIDDEN'); end if;
end $$;

-- ---------- Графік -----------------------------------------------------
create function internal.shift(d date, s time, e time, p_tz text) returns tstzrange language sql stable as $$
  -- greatest(): зміна, що цілком випала на «зниклу» годину переходу, стає порожньою
  select tstzrange((d + s) at time zone p_tz, greatest((d + s) at time zone p_tz,
    ((case when e <= s then d + 1 else d end) + e) at time zone p_tz), '[)')
$$;

create function internal.open_hours(p_res uuid, p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz)
returns tstzmultirange language plpgsql stable as $$
-- plpgsql, а не sql: план запиту кешується на з'єднання, інакше він будувався б щоразу
begin return (
  with
  days as (select g::date d from generate_series((p_from at time zone p_tz)::date - 1,
                                                 (p_to at time zone p_tz)::date + 1, interval '1 day') g),
  own as (select exists (select from public.working_hours where resource_id = p_res) o),
  home as (select coalesce((select location_id = p_loc from public.resources where id = p_res), false) h),
  base as (
    select days.d, range_agg(internal.shift(days.d, w.start_time, w.end_time, p_tz)) r
    from days cross join own cross join home
    join public.working_hours w on w.weekday = extract(isodow from days.d) and w.location_id = p_loc
     and ((own.o and w.resource_id = p_res) or (not own.o and home.h and w.resource_id is null))
    group by days.d),
  ex as (
    select x.on_date d, x.resource_id is not null is_res,
           coalesce(range_agg(internal.shift(x.on_date, x.start_time, x.end_time, p_tz))
                      filter (where not x.closed), '{}'::tstzmultirange) r
    from public.hours_exceptions x
    where x.location_id = p_loc and (x.resource_id = p_res or x.resource_id is null)
      and x.on_date between (p_from at time zone p_tz)::date - 1 and (p_to at time zone p_tz)::date + 1
    group by 1, 2),
  per_day as (
    select case
        when re.d is not null then re.r
        when le.d is not null and own.o then coalesce(base.r, '{}') * le.r
        when le.d is not null and home.h then le.r
        else coalesce(base.r, '{}') end r
    from days cross join own cross join home
    left join base on base.d = days.d
    left join ex re on re.d = days.d and re.is_res
    left join ex le on le.d = days.d and not le.is_res)
  select coalesce(range_agg(u), '{}'::tstzmultirange) from per_day, unnest(per_day.r) u);
end $$;

-- Сітка — за місцевим годинником, тож «кожні 2 години» лишаються 10:00, 12:00… і після переходу.
create function internal.on_grid(p_ts timestamptz, p_tz text, p_step int, p_offset int) returns boolean
language sql stable as $$
  select extract(second from l) = 0
     and mod((extract(hour from l) * 60 + extract(minute from l))::int - p_offset % p_step + p_step, p_step) = 0
  from (select p_ts at time zone p_tz l) x
$$;

-- ---------- Вхідні дані ------------------------------------------------
create function internal.clean_items(p_items jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 10 then
    perform internal.fail('BAD_INPUT', 'items: array of 1..10');
  end if;
  -- лише дозволені ключі: ціну чи «знімок» підсунути неможливо
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'service_id', (e ->> 'service_id')::uuid,
      'level_id', (e ->> 'level_id')::uuid,
      'staff_ids', e -> 'staff_ids', 'resource_ids', e -> 'resource_ids',
      'duration_min', (e ->> 'duration_min')::int,
      'parallel', coalesce((e ->> 'parallel')::boolean, false))) order by o)
    into r from jsonb_array_elements(p_items) with ordinality t(e, o);
  if exists (select from jsonb_array_elements(r) e where not e ? 'service_id'
             or jsonb_typeof(coalesce(e -> 'staff_ids', '[]')) <> 'array' or jsonb_array_length(coalesce(e -> 'staff_ids', '[]')) > 20
             or jsonb_typeof(coalesce(e -> 'resource_ids', '[]')) <> 'array' or jsonb_array_length(coalesce(e -> 'resource_ids', '[]')) > 20) then
    perform internal.fail('BAD_INPUT', 'item');
  end if;
  return r;
exception when invalid_text_representation or datatype_mismatch then
  perform internal.fail('BAD_INPUT', 'items');
end $$;

create function internal.uuids(j jsonb) returns uuid[] language plpgsql immutable as $$
begin
  if j is null or j = '[]' then return '{}'; end if;
  return (select array_agg(distinct x::uuid) from jsonb_array_elements_text(j) x);
end $$;

-- Майстер працює швидше/повільніше: різницю поглинають сегменти 'work' пропорційно;
-- витримка (хімія) і прибирання не масштабуються.
create function internal.fit_segments(p_segs jsonb, p_target int) returns jsonb language plpgsql immutable as $$
declare w int; f int; n int; i int := 0; acc int := 0; m int; s jsonb; r jsonb := '[]';
begin
  select coalesce(sum((e ->> 'm')::int) filter (where e ->> 'k' = 'work'), 0),
         coalesce(sum((e ->> 'm')::int) filter (where e ->> 'k' = 'processing'), 0),
         count(*) filter (where e ->> 'k' = 'work')
    into w, f, n from jsonb_array_elements(p_segs) e;
  if w + f = p_target then return p_segs; end if;
  if n = 0 or p_target - f < n then
    raise exception using message = 'CONFIG_ERROR', detail = 'duration does not fit segments';
  end if;
  for s in select e from jsonb_array_elements(p_segs) with ordinality t(e, o) order by o loop
    if s ->> 'k' = 'work' then
      i := i + 1;
      m := case when i = n then p_target - f - acc
                else least(greatest(1, ((s ->> 'm')::int * (p_target - f)) / w), p_target - f - acc - (n - i)) end;
      acc := acc + m;
      s := s || jsonb_build_object('m', m);
    end if;
    r := r || jsonb_build_array(s);
  end loop;
  return r;
end $$;

-- ---------- Специфікація: хто може, за скільки, скільки триває ----------
-- p_items тут уже довірені: clean_items() або знімок візиту ({"snapshot": {...}}).
create function internal.prep(p_business uuid, p_location uuid, p_items jsonb, p_public boolean,
                              p_load tstzrange default null) returns jsonb language plpgsql stable as $$
declare
  it jsonb; svc public.services; snap jsonb; segs jsonb; base int; want int;
  req record; cands jsonb; reqs jsonb; opts jsonb; items jsonb := '[]';
  phys uuid[] := '{}'; must uuid[]; found uuid[]; qty int; hit int; x uuid; k public.resource_kind;
  mx int; total int := 0; c record; cj jsonb; occ uuid[]; staffed boolean;
begin
  for it in select e from jsonb_array_elements(p_items) with ordinality t(e, o) order by o loop
    select * into svc from public.services where id = (it ->> 'service_id')::uuid and business_id = p_business;
    snap := it -> 'snapshot';
    if svc.id is null or (snap is null and (not svc.active or (p_public and not svc.online))) then
      perform internal.fail('UNKNOWN_SERVICE', it ->> 'service_id');
    end if;
    if svc.is_class and not coalesce((it ->> 'for_class')::boolean, false) then
      perform internal.fail('USE_CLASS_BOOKING', svc.name);
    end if;

    if snap is not null then
      segs := snap -> 'plan';
    else
      select jsonb_agg(jsonb_build_object('k', kind, 'm', minutes, 's', staff_busy, 'r', room_busy, 'e', equipment_busy)
                       order by pos) into segs from public.service_segments where service_id = svc.id;
    end if;
    if segs is null then perform internal.fail('CONFIG_ERROR', 'service has no segments: ' || svc.name); end if;
    select coalesce(sum((e ->> 'm')::int) filter (where e ->> 'k' <> 'cleanup'), 0) into base from jsonb_array_elements(segs) e;

    want := null;
    if snap is null then
      want := (it ->> 'duration_min')::int;
      if svc.min_duration_min is not null then
        want := coalesce(want, svc.min_duration_min);
        if p_public and (want not between svc.min_duration_min and svc.max_duration_min
                         or (want - svc.min_duration_min) % svc.duration_step_min <> 0) then
          perform internal.fail('BAD_DURATION', format('%s..%s, step %s', svc.min_duration_min, svc.max_duration_min, svc.duration_step_min));
        end if;
      elsif p_public and want is not null then
        perform internal.fail('BAD_DURATION', 'fixed duration');
      end if;
      if want is not null and want not between 1 and 43200 then perform internal.fail('BAD_DURATION'); end if;
    end if;

    must := (select coalesce(array_agg(distinct u), '{}')
             from unnest(internal.uuids(it -> 'staff_ids') || internal.uuids(it -> 'resource_ids')) u);
    found := '{}'; reqs := '[]'; qty := 0; staffed := false;

    for req in select * from public.service_resource_requirements where service_id = svc.id
               order by kind, sort, id loop
      if req.kind = 'staff' then staffed := true; end if;
      cands := '[]';
      for c in
        select r.id, r.name,
          coalesce(want, ss.duration_min, sl.duration_min, base) as dur,
          case when snap is not null then (snap ->> 'price')::bigint
               else coalesce(ss.price, sl.price, svc.price) end as price,
          coalesce((select array_agg(rc.child_id order by rc.child_id) from public.resource_components rc
                    where rc.parent_id = r.id), array[r.id]) as occ
        from public.resources r
        left join public.service_staff ss on ss.service_id = svc.id and ss.resource_id = r.id
        left join public.service_levels sl on sl.service_id = svc.id and sl.level_id = r.level_id
        where r.business_id = p_business and r.active and r.kind = req.kind
          and (r.location_id is null or r.location_id = p_location)
          and (r.bookable_online or not p_public or snap is not null)
          and (req.kind <> 'staff' or ss.resource_id is not null)
          and (req.kind <> 'staff' or it ->> 'level_id' is null or r.level_id = (it ->> 'level_id')::uuid)
          and ((req.pool_id is not null and r.pool_id = req.pool_id)
            or exists (select from public.requirement_resources q where q.requirement_id = req.id and q.resource_id = r.id)
            or (req.kind = 'staff' and req.pool_id is null
                and not exists (select from public.requirement_resources q where q.requirement_id = req.id)))
        -- «будь-хто»: спершу обрані/попередні, далі дешевший (щоб ціна зі слота збіглася), далі менш завантажений
        order by (r.id = any (must)) desc,
          (r.id = any (internal.uuids(it -> 'prefer'))) desc,
          4 nulls last,
          (select coalesce(sum(upper(a.core) - lower(a.core)), interval '0') from public.allocations a
           where p_load is not null and a.resource_id = r.id and a.active and a.kind = 'booking' and a.during && p_load),
          r.sort, r.id
      loop
        occ := c.occ;
        foreach x in array array[c.id] || occ loop
          if array_position(phys, x) is null then phys := phys || x; end if;
        end loop;
        cj := jsonb_build_object('id', c.id, 'dur', c.dur, 'price', c.price, 'self', array_position(phys, c.id),
                'occ', (select jsonb_agg(array_position(phys, u)) from unnest(occ) u));
        cands := cands || jsonb_build_array(cj);
        if c.id = any (must) then found := found || c.id; end if;
      end loop;

      -- якщо обрано стільки, скільки треба, — інших не розглядаємо (і не блокуємо)
      select count(*) into hit from jsonb_array_elements(cands) e where (e ->> 'id')::uuid = any (must);
      if hit >= req.qty then
        select jsonb_agg(e order by o) into cands from jsonb_array_elements(cands) with ordinality t(e, o)
        where (e ->> 'id')::uuid = any (must);
      end if;
      if jsonb_array_length(cands) < req.qty and cardinality(must) = 0 then
        perform internal.fail('NO_SUITABLE_RESOURCE', svc.name || ': ' || req.kind);
      end if;
      if not exists (select from jsonb_array_elements(segs) e where (e ->> case req.kind when 'staff' then 's' when 'room' then 'r' else 'e' end)::boolean) then
        perform internal.fail('CONFIG_ERROR', format('%s: no segment keeps %s busy', svc.name, req.kind));
      end if;
      reqs := reqs || jsonb_build_array(jsonb_build_object('id', req.id, 'kind', req.kind, 'qty', req.qty,
        'bb', coalesce(req.buffer_before_min, svc.buffer_before_min),
        'ba', coalesce(req.buffer_after_min, svc.buffer_after_min), 'cands', cands));
      qty := qty + req.qty;
    end loop;

    foreach x in array must loop
      if not x = any (found) then
        k := null;
        select kind into k from public.resources where id = x and business_id = p_business;
        perform internal.fail(case when k is null then 'UNKNOWN_RESOURCE'
                                   when k = 'staff' then 'STAFF_CANNOT_DO_SERVICE'
                                   else 'RESOURCE_NOT_SUITABLE' end, x::text);
      end if;
    end loop;
    if exists (select from public.resources x where x.id = any (must) group by x.kind
               having count(*) > (select sum((q ->> 'qty')::int) from jsonb_array_elements(reqs) q where q ->> 'kind' = x.kind::text)) then
      perform internal.fail('BAD_INPUT', 'too many resources chosen');
    end if;
    if exists (select from jsonb_array_elements(reqs) r where jsonb_array_length(r -> 'cands') < (r ->> 'qty')::int) then
      perform internal.fail('NO_SUITABLE_RESOURCE', svc.name);
    end if;
    if qty = 0 then perform internal.fail('CONFIG_ERROR', 'service needs no resources: ' || svc.name); end if;
    if svc.spans_closed_hours and not staffed then
      perform internal.fail('CONFIG_ERROR', 'spans_closed_hours needs a staff requirement');
    end if;

    -- Варіанти тривалості: по одному на кожну можливу (або на майстра, якщо робота «тягнеться»)
    if snap is not null then
      opts := jsonb_build_array(jsonb_build_object('segs', segs));
    elsif staffed then
      select jsonb_agg(jsonb_build_object('dur', d, 'segs', internal.fit_segments(segs, d)) order by d) into opts
      from (select distinct (e ->> 'dur')::int d from jsonb_array_elements(reqs) r, jsonb_array_elements(r -> 'cands') e
            where r ->> 'kind' = 'staff') q;
    else
      opts := jsonb_build_array(jsonb_build_object('segs', internal.fit_segments(segs, coalesce(want, base))));
    end if;
    if svc.spans_closed_hours then
      select jsonb_agg(o || jsonb_build_object('lead', e -> 'self') order by n) into opts
      from (select r from jsonb_array_elements(reqs) r where r ->> 'kind' = 'staff' limit 1) f,
           jsonb_array_elements(f.r -> 'cands') with ordinality t(e, n), jsonb_array_elements(opts) o
      where o -> 'dur' is null or o -> 'dur' = e -> 'dur';
    end if;

    select max((select sum((s ->> 'm')::int) from jsonb_array_elements(o -> 'segs') s)) into mx from jsonb_array_elements(opts) o;
    total := total + mx;
    items := items || jsonb_build_array(jsonb_build_object(
      'service_id', svc.id, 'name', svc.name, 'parallel', coalesce((it ->> 'parallel')::boolean, false),
      'stretch', svc.spans_closed_hours, 'per_hour', svc.price_per_hour and snap is null,
      'base_price', coalesce((snap ->> 'price')::bigint, svc.price), 'must', to_jsonb(must),
      'reqs', reqs, 'opts', opts, 'notice', svc.min_notice_min,
      'step', svc.step_min, 'offset', svc.step_offset_min));
  end loop;
  return jsonb_build_object('items', items, 'phys', to_jsonb(phys), 'minutes', total,
    'stretch', exists (select from jsonb_array_elements(items) e where (e ->> 'stretch')::boolean));
end $$;

create function internal.phys(p_spec jsonb) returns uuid[] language sql immutable as $$
  select array_agg(x::uuid order by o) from jsonb_array_elements_text(p_spec -> 'phys') with ordinality t(x, o)
$$;

-- Відкриті години і зайнятість усіх ресурсів специфікації, одним заходом.
create function internal.load_ctx(p_phys uuid[], p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz,
  p_skip_visit uuid, out open tstzmultirange[], out busy tstzmultirange[]) language plpgsql stable as $$
declare x uuid; m tstzmultirange; w tstzrange := tstzrange(p_from, p_to);
begin
  open := '{}'; busy := '{}';
  foreach x in array p_phys loop
    open := open || internal.open_hours(x, p_loc, p_tz, p_from, p_to);
    if exists (select from public.resources where id = x and active) then
      select coalesce(range_agg(d), '{}') into m from (
        select a.during d from public.allocations a left join public.visit_items i on i.id = a.visit_item_id
        where a.resource_id = x and a.active and a.during && w
          and (p_skip_visit is null or i.visit_id is distinct from p_skip_visit)
        union all
        -- відпустка діє і там, де її шматок ще «перекритий» візитом, який зараз переносять
        select t.during from public.timeoffs t where t.resource_id = x and t.active and t.during && w) q;
    else
      m := '{(,)}';
    end if;
    busy := busy || m;
  end loop;
end $$;

-- ---------- Планувальник (чиста функція, без запитів до таблиць) --------
create function internal.make_timeline(p_segs jsonb, p_start timestamptz, p_open tstzmultirange) returns internal.timeline
language plpgsql immutable as $$
-- p_open не null → «розтягнута» робота: сегменти з майстром їдять лише робочі години.
declare
  r internal.timeline; s jsonb; t timestamptz := p_start; a timestamptz; b timestamptz; left_ interval; w tstzrange;
  parts tstzrange[]; p tstzrange; n int; pr boolean := false; pe boolean := false; first_ boolean := true;
begin
  r.ok := false; r.staff := '{}'; r.room := '{}'; r.equipment := '{}'; r.segs := '[]'; r.client_end := p_start;
  for s in select e from jsonb_array_elements(p_segs) with ordinality x(e, o) order by o loop
    left_ := make_interval(mins => (s ->> 'm')::int);
    if p_open is null or not (s ->> 's')::boolean then
      a := t; b := t + left_; parts := array[tstzrange(a, b)];
    else
      if first_ and not p_open @> p_start then return r; end if;
      parts := '{}'; a := null;
      for w in select u from unnest(p_open * tstzmultirange(tstzrange(t, null))) u loop
        b := least(upper(w), lower(w) + left_);
        a := coalesce(a, lower(w));
        parts := parts || tstzrange(lower(w), b);
        left_ := left_ - (b - lower(w));
        exit when left_ <= interval '0';
      end loop;
      if left_ > interval '0' then return r; end if;
    end if;
    first_ := false;
    if (s ->> 's')::boolean then
      foreach p in array parts loop
        n := cardinality(r.staff);
        if n > 0 and upper(r.staff[n]) = lower(p) then r.staff[n] := tstzrange(lower(r.staff[n]), upper(p));
        else r.staff := r.staff || p; end if;
      end loop;
    end if;
    if (s ->> 'r')::boolean then
      n := cardinality(r.room);
      if pr then r.room[n] := tstzrange(lower(r.room[n]), b); else r.room := r.room || tstzrange(a, b); end if;
    end if;
    if (s ->> 'e')::boolean then
      n := cardinality(r.equipment);
      if pe then r.equipment[n] := tstzrange(lower(r.equipment[n]), b); else r.equipment := r.equipment || tstzrange(a, b); end if;
    end if;
    pr := (s ->> 'r')::boolean; pe := (s ->> 'e')::boolean;
    r.segs := r.segs || jsonb_build_array(jsonb_build_object('kind', s ->> 'k', 'min', s -> 'm', 'start', a, 'end', b,
                'staff', s -> 's', 'room', s -> 'r', 'equipment', s -> 'e'));
    if s ->> 'k' <> 'cleanup' then r.client_end := b; end if;
    t := b;
  end loop;
  r.ok := true;
  return r;
end $$;

create function internal.padded(p tstzrange[], bb int, ba int) returns tstzrange[] language plpgsql immutable as $$
declare n int := cardinality(p);
begin
  p[1] := tstzrange(lower(p[1]) - make_interval(mins => bb), upper(p[1]));
  p[n] := tstzrange(lower(p[n]), upper(p[n]) + make_interval(mins => ba));
  return p;
end $$;

create function internal.pick(p_spec jsonb, p_open tstzmultirange[], p_busy tstzmultirange[], p_free_hours boolean,
  p_i int, p_start timestamptz, p_end timestamptz, p_tl internal.timeline, p_dur int, p_reqs jsonb,
  p_r int, p_k int, p_from int, p_price bigint, p_maxdur int, p_chosen uuid[], p_acc internal.plan)
returns internal.plan language plpgsql immutable as $$
declare
  it jsonb := p_spec -> 'items' -> p_i; q jsonb; c jsonb; n int; j int; ix int; m int; clash boolean;
  cores tstzrange[]; fulls tstzrange[]; a internal.plan; res internal.plan; price bigint; mins int;
begin
  if p_r >= jsonb_array_length(p_reqs) then
    -- усі ресурси послуги підібрано
    if not internal.uuids(it -> 'must') <@ p_chosen or (p_maxdur is not null and p_dur is not null and p_maxdur <> p_dur) then
      return p_acc;
    end if;
    price := coalesce(p_price, (it ->> 'base_price')::bigint);
    select sum(extract(epoch from upper(u) - lower(u)) / 60)::int into mins from unnest(array[tstzrange(p_start, p_tl.client_end)]) u;
    mins := coalesce(p_dur, mins);
    if (it ->> 'per_hour')::boolean then price := round(price * mins / 60.0); end if;
    a := p_acc;
    a.items := a.items || jsonb_build_array(jsonb_build_object('service_id', it -> 'service_id', 'name', it -> 'name',
      'parallel', it -> 'parallel', 'price', price, 'dur', mins, 'start', p_start, 'end', p_tl.client_end, 'segs', p_tl.segs));
    return internal.plan_items(p_spec, p_open, p_busy, p_free_hours, p_i + 1, p_start, greatest(p_end, p_tl.client_end), a);
  end if;

  q := p_reqs -> p_r;
  if p_k >= (q ->> 'qty')::int then
    return internal.pick(p_spec, p_open, p_busy, p_free_hours, p_i, p_start, p_end, p_tl, p_dur, p_reqs,
                         p_r + 1, 0, 0, p_price, p_maxdur, p_chosen, p_acc);
  end if;
  cores := case q ->> 'kind' when 'staff' then p_tl.staff when 'room' then p_tl.room else p_tl.equipment end;
  fulls := internal.padded(cores, (q ->> 'bb')::int, (q ->> 'ba')::int);
  n := jsonb_array_length(q -> 'cands');
  a := p_acc;
  for j in p_from .. n - 1 loop
    a.nodes := a.nodes + 1;
    if a.nodes > 3000 then exit; end if;                   -- запобіжник від вибуху перебору
    c := q -> 'cands' -> j;
    clash := (c ->> 'id')::uuid = any (p_chosen);
    if not clash and cardinality(p_acc.a_idx) > 0 then
      -- не перетнутися з іншою послугою цього ж візиту (зал A і зал A+B — теж перетин)
      select exists (select from unnest(p_acc.a_idx, p_acc.a_core) t(ax, ac), unnest(cores) u
                     where ac && u and (c -> 'occ') @> to_jsonb(ax)) into clash;
    end if;
    continue when clash;
    res := p_acc; res.nodes := a.nodes;
    for ix in select x::int from jsonb_array_elements_text(c -> 'occ') x loop
      for m in 1 .. cardinality(cores) loop
        res.a_item := res.a_item || p_i;               res.a_req := res.a_req || (q ->> 'id')::uuid;
        res.a_log := res.a_log || (c ->> 'id')::uuid;  res.a_idx := res.a_idx || ix;
        res.a_core := res.a_core || cores[m];          res.a_full := res.a_full || fulls[m];
      end loop;
    end loop;
    res := internal.pick(p_spec, p_open, p_busy, p_free_hours, p_i, p_start, p_end, p_tl, p_dur, p_reqs, p_r, p_k + 1, j + 1,
      case when q ->> 'kind' = 'staff' then greatest(p_price, (c ->> 'price')::bigint) else p_price end,
      case when q ->> 'kind' = 'staff' then greatest(p_maxdur, (c ->> 'dur')::int) else p_maxdur end,
      p_chosen || (c ->> 'id')::uuid, res);
    if res.ok then return res; end if;
    a.nodes := res.nodes;
    if res.reason = 'SLOT_TAKEN' then a.reason := res.reason; end if;
  end loop;
  a.reason := coalesce(a.reason, 'SLOT_TAKEN');
  a.ok := false;
  return a;
end $$;

-- p_start — початок попередньої послуги, p_end — найпізніший кінець досі
create function internal.plan_items(p_spec jsonb, p_open tstzmultirange[], p_busy tstzmultirange[], p_free_hours boolean,
  p_i int, p_start timestamptz, p_end timestamptz, p_acc internal.plan)
returns internal.plan language plpgsql immutable as $$
declare
  it jsonb := p_spec -> 'items' -> p_i; o jsonb; tl internal.timeline; st timestamptz; r jsonb; reqs jsonb; good jsonb;
  c jsonb; cores tstzrange[]; cm tstzmultirange; fm tstzmultirange; hm tstzmultirange; ix int; okh boolean; okb boolean;
  nh int; acc internal.plan := p_acc; res internal.plan; stretch boolean; fits boolean;
begin
  if it is null then acc.ok := true; acc.reason := null; return acc; end if;
  acc.ok := false;
  stretch := (it ->> 'stretch')::boolean;
  st := case when p_i > 0 and (it ->> 'parallel')::boolean then p_start else p_end end;
  <<options>>
  for o in select e from jsonb_array_elements(it -> 'opts') with ordinality t(e, n) order by n loop
    tl := internal.make_timeline(o -> 'segs', st, case when stretch then p_open[(o ->> 'lead')::int] end);
    if not tl.ok then acc.reason := coalesce(acc.reason, 'OUTSIDE_HOURS'); continue; end if;
    reqs := '[]'; fits := true;
    for r in select e from jsonb_array_elements(it -> 'reqs') with ordinality t(e, n) order by n loop
      cores := case r ->> 'kind' when 'staff' then tl.staff when 'room' then tl.room else tl.equipment end;
      cm := range_agg(u) from unnest(cores) u;
      fm := range_agg(u) from unnest(internal.padded(cores, (r ->> 'bb')::int, (r ->> 'ba')::int)) u;
      -- бокс уночі зачинений разом з авто всередині: для нього важливі лише години самої роботи
      hm := case when stretch then (select range_agg(u) from unnest(tl.staff) u) else cm end;
      good := '[]'; nh := 0;
      for c in select e from jsonb_array_elements(r -> 'cands') with ordinality t(e, n) order by n loop
        continue when r ->> 'kind' = 'staff' and o -> 'dur' is not null and (c ->> 'dur')::int > (o ->> 'dur')::int;
        okh := p_free_hours or p_open[(c ->> 'self')::int] @> hm;
        okb := true;
        for ix in select x::int from jsonb_array_elements_text(c -> 'occ') x loop
          okh := okh and (p_free_hours or p_open[ix] @> hm);
          okb := okb and not p_busy[ix] && fm;
        end loop;
        if okh then nh := nh + 1; if okb then good := good || jsonb_build_array(c); end if; end if;
      end loop;
      if jsonb_array_length(good) < (r ->> 'qty')::int then
        if nh >= (r ->> 'qty')::int then acc.reason := 'SLOT_TAKEN';
        else acc.reason := coalesce(acc.reason, 'OUTSIDE_HOURS'); end if;
        fits := false; exit;
      end if;
      reqs := reqs || jsonb_build_array(r || jsonb_build_object('cands', good));
    end loop;
    continue when not fits;
    res := internal.pick(p_spec, p_open, p_busy, p_free_hours, p_i, st, coalesce(p_end, st), tl, (o ->> 'dur')::int, reqs,
                         0, 0, 0, null, null, '{}', acc);
    if res.ok then return res; end if;
    acc.nodes := res.nodes;
    if res.reason = 'SLOT_TAKEN' or acc.reason is null then acc.reason := res.reason; end if;
    exit options when acc.nodes > 3000;
  end loop;
  acc.ok := false;
  acc.reason := coalesce(acc.reason, 'SLOT_TAKEN');
  return acc;
end $$;

create function internal.plan(p_spec jsonb, p_open tstzmultirange[], p_busy tstzmultirange[], p_free_hours boolean,
  p_start timestamptz) returns internal.plan language sql immutable as $$
  select internal.plan_items(p_spec, p_open, p_busy, p_free_hours, 0, p_start, p_start,
    row(false, null, 0, '[]', '{}', '{}', '{}', '{}', '{}', '{}')::internal.plan)
$$;

create function internal.ctx_to(p_spec jsonb, p_start timestamptz) returns timestamptz language sql immutable as $$
  select p_start + make_interval(mins => (p_spec ->> 'minutes')::int)
       + case when (p_spec ->> 'stretch')::boolean then interval '120 days' else interval '2 days' end
$$;

-- ---------- Блокування і запис -----------------------------------------
create function internal.lock_resources(p_ids uuid[]) returns void language plpgsql as $$
begin
  -- NO KEY UPDATE сумісний із перевірками FK; ORDER BY id — сталий порядок
  perform 1 from public.resources where id = any (p_ids) order by id for no key update;
end $$;

-- Специфікація + блокування. Після очікування конфіг міг змінитись → рахуємо ще раз.
create function internal.prep_locked(p_business uuid, p_location uuid, p_items jsonb, p_public boolean,
  p_load tstzrange, p_also uuid[] default '{}') returns jsonb language plpgsql as $$
declare a uuid[]; s jsonb;
begin
  a := internal.phys(internal.prep(p_business, p_location, p_items, p_public)) || p_also;
  perform internal.lock_resources(a);
  s := internal.prep(p_business, p_location, p_items, p_public, p_load);
  if not internal.phys(s) <@ a then perform internal.fail('RETRY', 'configuration changed'); end if;
  return s;
end $$;

create function internal.lock_visit(p_visit uuid) returns public.visits language plpgsql as $$
declare v public.visits; s uuid;
begin
  select class_session_id into s from public.visits where id = p_visit;   -- незмінне поле
  if s is not null then perform 1 from public.class_sessions where id = s for no key update; end if;
  select * into v from public.visits where id = p_visit for no key update;
  return v;
end $$;

-- Доповнити відпустки шматками там, де щойно звільнилось (виклик під lock_resources).
create function internal.refill_blocks(p_ids uuid[]) returns void language plpgsql as $$
declare t record;
begin
  for t in select * from public.timeoffs where resource_id = any (p_ids) and active and upper(during) > now() - interval '1 day'
           order by resource_id, created_at, id loop
    insert into public.allocations (business_id, resource_id, during, core, kind, timeoff_id)
    select t.business_id, t.resource_id, u, u, t.kind, t.id
    from unnest(tstzmultirange(t.during) - coalesce((select range_agg(a.during) from public.allocations a
           where a.resource_id = t.resource_id and a.active and a.during && t.during), '{}')) u;
  end loop;
end $$;

create function internal.visit_resources(p_visit uuid) returns uuid[] language sql stable as $$
  select coalesce(array_agg(distinct a.resource_id), '{}') from public.allocations a
  join public.visit_items i on i.id = a.visit_item_id where i.visit_id = p_visit and a.active
$$;

create function internal.free_visit(p_visit uuid) returns void language sql as $$
  update public.allocations a set active = false from public.visit_items i
  where i.visit_id = p_visit and a.visit_item_id = i.id and a.active
$$;

create function internal.store_allocs(p_business uuid, p_spec jsonb, p_plan internal.plan, p_items uuid[], p_session uuid)
returns void language plpgsql as $$
begin
  insert into public.allocations (business_id, resource_id, during, core, kind, visit_item_id, class_session_id)
  select p_business, (internal.phys(p_spec))[ix], tstzrange(greatest(lower(f), least(pe, case when pe is not null then lower(c) end)), least(upper(f), ns)), c, 'booking',
         case when p_session is null then p_items[item + 1] end, p_session
  from (
    -- між послугами одного візиту паузу зрізаємо: ця людина й так лишається в кріслі
    select t.*, lead(lower(c)) over w as ns, lag(upper(f)) over w as pe
    from unnest(p_plan.a_item, p_plan.a_idx, p_plan.a_core, p_plan.a_full) t(item, ix, c, f)
    window w as (partition by ix order by lower(c))) q
  order by 2, 3;
  -- навіть якщо хтось увімкнув SET CONSTRAINTS ... DEFERRED, перевіряємо тут і зараз
  set constraints public.allocations_no_overlap immediate;
exception when exclusion_violation then
  perform internal.fail('SLOT_TAKEN', 'constraint');
end $$;

create function internal.store_visit(p_visit uuid, p_spec jsonb, p_plan internal.plan) returns void language plpgsql as $$
declare ids uuid[]; b uuid;
begin
  select business_id into b from public.visits where id = p_visit;
  insert into public.visit_items (business_id, visit_id, pos, service_id, service_name, price, duration_min, parallel,
                                  starts_at, ends_at, plan, segments)
  select b, p_visit, o, (e ->> 'service_id')::uuid, e ->> 'name', (e ->> 'price')::bigint, (e ->> 'dur')::int,
         (e ->> 'parallel')::boolean, (e ->> 'start')::timestamptz, (e ->> 'end')::timestamptz,
         (select jsonb_agg(jsonb_build_object('k', s ->> 'kind', 's', s -> 'staff', 'r', s -> 'room', 'e', s -> 'equipment',
                   'm', s -> 'min') order by n)
          from jsonb_array_elements(e -> 'segs') with ordinality z(s, n)),
         e -> 'segs'
  from jsonb_array_elements(p_plan.items) with ordinality t(e, o)
  on conflict (visit_id, pos) do update                    -- перенесення: лише час, знімок ціни недоторканий
    set starts_at = excluded.starts_at, ends_at = excluded.ends_at, segments = excluded.segments;
  select array_agg(id order by pos) into ids from public.visit_items where visit_id = p_visit;

  delete from public.visit_item_resources where visit_item_id = any (ids);
  insert into public.visit_item_resources (business_id, visit_item_id, requirement_id, resource_id, requested)
  select distinct b, ids[item + 1], req, log, internal.uuids(p_spec -> 'items' -> item -> 'must') @> array[log]
  from unnest(p_plan.a_item, p_plan.a_req, p_plan.a_log) t(item, req, log);

  perform internal.store_allocs(b, p_spec, p_plan, ids, null);
  update public.visits v set starts_at = q.s, ends_at = q.e, updated_at = now()
  from (select min(starts_at) s, max(ends_at) e from public.visit_items where visit_id = p_visit) q
  where v.id = p_visit and (v.starts_at, v.ends_at) is distinct from (q.s, q.e);
end $$;

-- ---------- Ідемпотентність і токени -----------------------------------
-- Повтор із тим самим ключем чекає першого (унікальний індекс) і дістає ту саму
-- відповідь. Токен не зберігаємо: він виводиться з (ключ, visit_id), тож повтор
-- відновлює його, а з бази його не дістати. Ключ має бути випадковим (uuid).
create function internal.idem_begin(p_business uuid, p_key text, p_request jsonb) returns jsonb language plpgsql as $$
declare h bytea := sha256(convert_to(p_key, 'UTF8')); rh bytea := sha256(convert_to(p_request::text, 'UTF8')); r public.idempotency_keys;
begin
  if p_key is null or length(p_key) not between 16 and 200 then
    perform internal.fail('BAD_KEY', 'random idempotency key, 16..200 chars');
  end if;
  insert into public.idempotency_keys (business_id, key_hash, request_hash) values (p_business, h, rh)
  on conflict do nothing;
  if found then return null; end if;
  select * into r from public.idempotency_keys where business_id = p_business and key_hash = h;
  if r.request_hash is distinct from rh then perform internal.fail('IDEMPOTENCY_MISMATCH'); end if;
  if r.response is null then perform internal.fail('RETRY'); end if;
  return internal.with_tokens(r.response, p_key) || '{"replayed": true}';
end $$;

create function internal.token(p_visit uuid, p_key text) returns text language sql immutable as $$
  select encode(sha256(convert_to('manage:' || p_visit || ':' || p_key, 'UTF8')), 'hex')
$$;

create function internal.with_tokens(p_response jsonb, p_key text) returns jsonb language plpgsql immutable as $$
begin
  if p_response ? 'visits' then
    return p_response || jsonb_build_object('visits', (select coalesce(jsonb_agg(internal.with_tokens(e, p_key) order by o), '[]')
      from jsonb_array_elements(p_response -> 'visits') with ordinality t(e, o)));
  end if;
  return p_response || jsonb_build_object('manage_token', internal.token((p_response ->> 'visit_id')::uuid, p_key));
end $$;

create function internal.idem_end(p_business uuid, p_key text, p_response jsonb) returns jsonb language plpgsql as $$
begin
  update public.idempotency_keys set response = p_response
  where business_id = p_business and key_hash = sha256(convert_to(p_key, 'UTF8'));
  return internal.with_tokens(p_response, p_key);
end $$;

-- ---------- Бізнес, філія, клієнт --------------------------------------
create function internal.online_ok(b public.businesses) returns void language plpgsql as $$
begin
  if b.id is null then perform internal.fail('NOT_FOUND', 'business'); end if;
  if b.status = 'suspended' then perform internal.fail('BUSINESS_SUSPENDED'); end if;
  if not b.online_enabled then perform internal.fail('ONLINE_DISABLED'); end if;
end $$;

-- Ліміт пробного тарифу: атомарний лічильник, найостанніше блокування в транзакції.
-- Скасовані теж рахуються: інакше ліміт обходять циклом «запис-скасування».
create function internal.use_quota(b public.businesses, p_n int) returns void language plpgsql as $$
begin
  if b.status <> 'trial' then return; end if;
  if p_n <= b.trial_daily_limit then
    insert into public.online_usage as u values (b.id, (now() at time zone b.tz)::date, p_n)
    on conflict (business_id, day) do update set n = u.n + p_n where u.n + p_n <= b.trial_daily_limit;
    if found then return; end if;
  end if;
  perform internal.fail('DAILY_LIMIT', b.trial_daily_limit::text);
end $$;

create function internal.pick_location(p_business uuid, p_location uuid) returns public.locations language plpgsql stable as $$
declare l public.locations; n int;
begin
  if p_location is null then
    select count(*) into n from public.locations where business_id = p_business and active;
    if n <> 1 then perform internal.fail('UNKNOWN_LOCATION', 'location_id required'); end if;
    select * into l from public.locations where business_id = p_business and active;
  else
    select * into l from public.locations where business_id = p_business and id = p_location and active;
    if l.id is null then perform internal.fail('UNKNOWN_LOCATION'); end if;
  end if;
  l.tz := coalesce(l.tz, (select tz from public.businesses where id = p_business));
  return l;
end $$;

-- p_account: картка акаунта; інакше — гостьова картка за телефоном. Ім'я наявної
-- гостьової картки не перезаписуємо: телефон не підтверджено.
create function internal.get_client(p_business uuid, p_client jsonb, p_account uuid, p_staff boolean) returns uuid
language plpgsql as $$
declare id_ uuid; nm text := nullif(btrim(p_client ->> 'name'), ''); need text;
  ph text := nullif(regexp_replace(coalesce(p_client ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
  em text := nullif(lower(btrim(p_client ->> 'email')), '');
begin
  if p_staff and p_client ? 'id' then
    select id into id_ from public.clients where business_id = p_business and id = (p_client ->> 'id')::uuid;
    if id_ is null then perform internal.fail('NOT_FOUND', 'client'); end if;
    return id_;
  end if;
  if p_staff then nm := coalesce(nm, 'Без імені'); end if;
  if nm is null or length(nm) > 120 then perform internal.fail('BAD_INPUT', 'client name'); end if;
  if ph !~ '^\+?[0-9]{7,15}$' then perform internal.fail('BAD_INPUT', 'client phone'); end if;
  if length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then perform internal.fail('BAD_INPUT', 'client email'); end if;
  if not p_staff then
    select contact_required into need from public.businesses where id = p_business;
    if (need = 'phone' and ph is null) or (need = 'email' and em is null) or (ph is null and em is null) then
      perform internal.fail('CONTACT_REQUIRED', need);
    end if;
  end if;
  if p_account is not null then
    insert into public.clients (business_id, customer_account_id, guest, name, phone, email)
    values (p_business, p_account, false, nm, ph, em) on conflict do nothing;
    select id into id_ from public.clients where business_id = p_business and customer_account_id = p_account;
  else
    insert into public.clients (business_id, name, phone, email) values (p_business, nm, ph, em)
    on conflict do nothing returning id into id_;
    if id_ is null then
      select id into id_ from public.clients where business_id = p_business and guest
        and case when ph is not null then phone = ph else phone is null and lower(email) = em end;
    end if;
  end if;
  return id_;
end $$;

-- М'яка межа проти спаму. Одночасні запити з одного контакту стають у чергу на
-- рядку клієнта (крок 5 порядку блокувань), тож обійти її паралельно не можна.
create function internal.open_limit(b public.businesses, p_client uuid, p_n int) returns void language plpgsql as $$
begin
  if b.max_open_per_client is null then return; end if;
  perform 1 from public.clients where id = p_client for no key update;
  if (select count(*) from public.visits where client_id = p_client and source = 'online' and starts_at > now()
        and status in ('confirmed', 'waitlisted', 'cancel_requested')) + p_n > b.max_open_per_client then
    perform internal.fail('TOO_MANY_BOOKINGS', b.max_open_per_client::text);
  end if;
end $$;

create function internal.my_account() returns uuid language sql stable as $$
  select id from public.customer_accounts where id = internal.uid()
$$;

-- Без staff_notes: цю форму бачить клієнт.
create function internal.visit_json(p_visit uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('visit_id', v.id, 'status', v.status, 'starts_at', v.starts_at, 'ends_at', v.ends_at,
    'local_start', to_char(v.starts_at at time zone coalesce(l.tz, b.tz), 'YYYY-MM-DD"T"HH24:MI'),
    'total', v.total, 'currency', v.currency, 'version', v.version, 'client_name', v.client_name,
    'business', b.name, 'slug', b.slug, 'location', l.name, 'address', l.address, 'client_comment', v.client_comment,
    'class_session_id', v.class_session_id,
    'seats', (select seats from public.class_seats where visit_id = v.id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('item_id', i.id, 'service_id', i.service_id, 'service', i.service_name,
        'price', i.price, 'starts_at', i.starts_at, 'ends_at', i.ends_at,
        'resources', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name) order by r.kind, r.name), '[]')
                      from public.visit_item_resources x join public.resources r on r.id = x.resource_id where x.visit_item_id = i.id))
        order by i.pos), '[]') from public.visit_items i where i.visit_id = v.id))
  from public.visits v join public.businesses b on b.id = v.business_id join public.locations l on l.id = v.location_id
  where v.id = p_visit
$$;

-- Хто звертається до візиту: 'staff' (з правом) або 'client' (токен чи власний акаунт).
-- p_read: лише перегляд. Змінювати майстер може тільки візит, де він ЄДИНИЙ майстер:
-- інакше він рухав би чужий календар. Такі візити веде адміністратор.
create function internal.access(v public.visits, p_token text, p_read boolean default false) returns text language plpgsql stable as $$
begin
  if v.id is null then perform internal.fail('NOT_FOUND'); end if;
  if p_token is not null then
    if exists (select from public.visit_tokens where visit_id = v.id and token_hash = sha256(convert_to(p_token, 'UTF8'))) then
      return 'client';
    end if;
  elsif internal.has_role(v.business_id, '{owner,admin,receptionist}') then
    return 'staff';
  elsif internal.has_role(v.business_id, '{staff}') and
        (internal.is_my_visit(v.id, v.class_session_id) or v.business_id in (select internal.wide_businesses())) then
    if p_read then return 'staff'; end if;
    if v.class_session_id is not null and internal.is_my_session(v.class_session_id) then return 'staff'; end if;
    if v.class_session_id is not null or exists (
         select from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
         join public.resources r on r.id = x.resource_id and r.kind = 'staff'
         where i.visit_id = v.id and r.id not in (select internal.my_resources()))
       or not internal.is_my_visit(v.id, null) then
      perform internal.fail('FORBIDDEN', 'own visits only');
    end if;
    return 'staff';
  elsif v.customer_account_id is not null and v.customer_account_id = internal.uid() then
    return 'client';
  end if;
  perform internal.fail('NOT_FOUND');                      -- не підказуємо, що запис існує
end $$;

create function internal.deadline(p_visit uuid) returns timestamptz language sql stable as $$
  select v.starts_at - make_interval(mins => greatest(b.cancel_deadline_min * (count(*) filter (where s.cancel_deadline_min is null) > 0)::int,
                                                      coalesce(max(s.cancel_deadline_min), 0)))
  from public.visits v join public.businesses b on b.id = v.business_id
  join public.visit_items i on i.visit_id = v.id join public.services s on s.id = i.service_id
  where v.id = p_visit group by v.starts_at, b.cancel_deadline_min
$$;

create function internal.check_time(b public.businesses, p_spec jsonb, p_tz text, p_start timestamptz) returns text
language plpgsql stable as $$
declare notice int; f jsonb := p_spec -> 'items' -> 0;
begin
  select max(coalesce((e ->> 'notice')::int, b.min_notice_min)) into notice from jsonb_array_elements(p_spec -> 'items') e;
  if p_start < now() + make_interval(mins => notice) then return 'TOO_SOON'; end if;
  if p_start > now() + make_interval(days => b.max_advance_days) then return 'TOO_FAR'; end if;
  if not internal.on_grid(p_start, p_tz, (f ->> 'step')::int, (f ->> 'offset')::int) then return 'BAD_START'; end if;
  return null;
end $$;

-- ---------- Ядро створення (один або серія) -----------------------------
create function internal.book(p_business uuid, p_location uuid, p_client jsonb, p_items jsonb, p_starts timestamptz[],
  p_key text, p_public boolean, p_free_hours boolean, p_expected bigint, p_comment text, p_staff_notes text,
  p_skip boolean) returns jsonb language plpgsql as $$
declare
  b public.businesses; l public.locations; items jsonb := internal.clean_items(p_items); spec jsonb; prev jsonb; st timestamptz;
  ctx record; pl internal.plan; plans internal.plan[] := '{}'; oks timestamptz[] := '{}'; bad jsonb := '[]'; why text;
  acct uuid; cl uuid; v uuid; ser uuid; tot bigint; ids uuid[] := '{}'; i int; res jsonb; key text := p_key; n int := cardinality(p_starts);
begin
  if n = 0 or array_position(p_starts, null) is not null then perform internal.fail('BAD_INPUT', 'start'); end if;
  select * into b from public.businesses where id = p_business;
  if p_public then perform internal.online_ok(b); acct := internal.my_account(); end if;
  if key is null and not p_public then key := gen_random_uuid()::text || gen_random_uuid(); end if;
  prev := internal.idem_begin(p_business, key, jsonb_build_array('book', p_location, p_client, items,
    (select jsonb_agg(extract(epoch from x) order by o) from unnest(p_starts) with ordinality t(x, o)), p_public, acct));
  if prev is not null then return prev; end if;

  l := internal.pick_location(p_business, p_location);
  spec := internal.prep_locked(p_business, l.id, items, p_public, tstzrange(p_starts[1] - interval '12 hours', p_starts[1] + interval '12 hours'));

  -- «Все або нічого»: спершу плануємо всі, потім пишемо. Повтори серії не
  -- перетинаються між собою, бо крок — щонайменше тиждень; якщо послуга довша
  -- за крок, це зупинить constraint.
  foreach st in array p_starts loop
    why := null;
    if p_public then why := internal.check_time(b, spec, l.tz, st); end if;
    if why is null then
      ctx := internal.load_ctx(internal.phys(spec), l.id, l.tz, st - interval '2 days', internal.ctx_to(spec, st), null);
      pl := internal.plan(spec, ctx.open, ctx.busy, p_free_hours, st);
      if not pl.ok then why := pl.reason; end if;
    end if;
    if why is null then plans := plans || pl; oks := oks || st;
    else bad := bad || jsonb_build_array(jsonb_build_object('starts_at', st, 'local', to_char(st at time zone l.tz, 'YYYY-MM-DD"T"HH24:MI'), 'reason', why));
    end if;
  end loop;
  if jsonb_array_length(bad) > 0 and (n = 1 or not p_skip) then
    if n = 1 then perform internal.fail(bad -> 0 ->> 'reason', bad -> 0 ->> 'local'); end if;
    perform internal.fail('SERIES_CONFLICT', bad::text);
  end if;

  if cardinality(oks) > 0 then
    cl := internal.get_client(p_business, p_client, acct, not p_public);
    if p_public then perform internal.open_limit(b, cl, cardinality(oks)); end if;
    if n > 1 then ser := gen_random_uuid(); end if;
    for i in 1 .. cardinality(oks) loop
      pl := plans[i];
      select sum((e ->> 'price')::bigint) into tot from jsonb_array_elements(pl.items) e;
      if p_expected is not null and tot <> p_expected then perform internal.fail('PRICE_CHANGED', tot::text); end if;
      insert into public.visits (business_id, location_id, client_id, customer_account_id, client_name, starts_at, ends_at, total,
                                 currency, source, series_id, client_comment, staff_notes)
      select p_business, l.id, cl, acct, coalesce(nullif(btrim(p_client ->> 'name'), ''), c.name), oks[i],
             (select max((e ->> 'end')::timestamptz) from jsonb_array_elements(pl.items) e),
             tot, b.currency, case when p_public then 'online' else 'staff' end, ser, left(p_comment, 1000), p_staff_notes
      from public.clients c where c.id = cl returning id into v;
      perform internal.store_visit(v, spec, pl);
      insert into public.visit_tokens values (v, sha256(convert_to(internal.token(v, key), 'UTF8')));
      ids := ids || v;
    end loop;
    if p_public then perform internal.use_quota(b, cardinality(ids)); end if;
  end if;

  if n = 1 then res := internal.visit_json(ids[1]);
  else res := jsonb_build_object('series_id', ser, 'conflicts', bad,
    'visits', (select coalesce(jsonb_agg(internal.visit_json(x) order by o), '[]') from unnest(ids) with ordinality t(x, o)));
  end if;
  return internal.idem_end(p_business, key, res);
end $$;

-- Перепланувати наявний візит у новий час / з іншими людьми. Виклик під lock_visit.
-- Ціна, тривалість і сегменти — зі знімка: обіцянка клієнту не змінюється.
create function internal.replan_items(p_visit uuid, p_swap jsonb, p_any_staff boolean) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('service_id', i.service_id, 'parallel', i.parallel,
      'snapshot', jsonb_build_object('price', i.price, 'plan', i.plan),
      'prefer', coalesce(m.old, '[]'), 'staff_ids', coalesce(m.must, '[]')) order by i.pos)
  from public.visit_items i
  left join lateral (
    select jsonb_agg(x.resource_id) old,
           jsonb_agg(coalesce(p_swap ->> x.resource_id::text, x.resource_id::text))
             filter (where (r.kind = 'staff' and not p_any_staff) or (r.kind <> 'staff' and x.requested) or p_swap ? x.resource_id::text) must
    from public.visit_item_resources x join public.resources r on r.id = x.resource_id where x.visit_item_id = i.id) m on true
  where i.visit_id = p_visit
$$;

create function internal.place(v public.visits, p_items jsonb, p_spec jsonb, p_start timestamptz, p_free_hours boolean) returns void
language plpgsql as $$
declare ctx record; pl internal.plan; tz_ text; keep jsonb;
begin
  select coalesce(l.tz, b.tz) into tz_ from public.locations l join public.businesses b on b.id = l.business_id where l.id = v.location_id;
  select jsonb_object_agg(i.pos || ':' || x.resource_id, x.requested) into keep
    from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id where i.visit_id = v.id;
  ctx := internal.load_ctx(internal.phys(p_spec), v.location_id, tz_, p_start - interval '2 days', internal.ctx_to(p_spec, p_start), null);
  pl := internal.plan(p_spec, ctx.open, ctx.busy, p_free_hours, p_start);
  if not pl.ok then perform internal.fail(pl.reason, to_char(p_start at time zone tz_, 'YYYY-MM-DD"T"HH24:MI')); end if;
  perform internal.store_visit(v.id, p_spec, pl);
  -- «клієнт обрав саме цього» переноситься зі старого призначення, а не виникає від перенесення
  update public.visit_item_resources x set requested = coalesce((keep ->> (i.pos || ':' || x.resource_id))::boolean, false)
  from public.visit_items i where i.id = x.visit_item_id and i.visit_id = v.id;
  update public.visits set version = version + 1 where id = v.id;
end $$;

-- =====================================================================
--  ПУБЛІЧНИЙ API (anon + authenticated)
-- =====================================================================
create function public.get_free_slots(p_business_id uuid, p_items jsonb, p_from date, p_to date,
  p_location_id uuid default null, p_visit_id uuid default null, p_token text default null)
returns table (starts_at timestamptz, ends_at timestamptz, local_start timestamp, total bigint, staff_ids uuid[])
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_visit_id: вільний час для ПЕРЕНЕСЕННЯ цього візиту (його власний час вважається вільним).
declare b public.businesses; l public.locations; spec jsonb; ctx record; pl internal.plan; v public.visits;
        a timestamptz; z timestamptz; st timestamptz; cover tstzmultirange; f jsonb;
begin
  select * into b from public.businesses where id = p_business_id;
  if p_visit_id is null then perform internal.online_ok(b); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then perform internal.fail('BAD_INPUT', 'range: up to 62 days'); end if;
  if p_visit_id is not null then
    select * into v from public.visits where id = p_visit_id and business_id = p_business_id;
    perform internal.access(v, p_token);
    l := internal.pick_location(p_business_id, v.location_id);
    spec := internal.prep(p_business_id, l.id, internal.replan_items(v.id, '{}', false), true);
  else
    l := internal.pick_location(p_business_id, p_location_id);
    spec := internal.prep(p_business_id, l.id, internal.clean_items(p_items), true);
  end if;
  a := greatest(p_from::timestamp at time zone l.tz, now());
  z := least((p_to + 1)::timestamp at time zone l.tz, now() + make_interval(days => b.max_advance_days + 1));
  if a >= z then return; end if;
  ctx := internal.load_ctx(internal.phys(spec), l.id, l.tz, a - interval '2 days', internal.ctx_to(spec, z), p_visit_id);
  -- дешевий відсів: початок має бути у чиїсь робочі години
  select range_agg(u) into cover from unnest(ctx.open) m, unnest(m) u;
  f := spec -> 'items' -> 0;
  for st in
    select g from generate_series(date_bin('5 minutes', a, 'epoch'), z - interval '5 minutes', interval '5 minutes') g
    where cover @> g and internal.on_grid(g, l.tz, (f ->> 'step')::int, (f ->> 'offset')::int)
  loop
    continue when internal.check_time(b, spec, l.tz, st) is not null;
    pl := internal.plan(spec, ctx.open, ctx.busy, false, st);
    if pl.ok then
      starts_at := st; local_start := st at time zone l.tz;
      select max((e ->> 'end')::timestamptz), sum((e ->> 'price')::bigint) into ends_at, total from jsonb_array_elements(pl.items) e;
      select array_agg(distinct r.id) into staff_ids from public.resources r where r.id = any (pl.a_log) and r.kind = 'staff';
      return next;
    end if;
  end loop;
end $$;

create function public.create_booking(p_business_id uuid, p_client jsonb, p_items jsonb, p_start timestamptz,
  p_idempotency_key text, p_location_id uuid default null, p_expected_total bigint default null, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_items: [{service_id, staff_ids?[], resource_ids?[], level_id?, duration_min?, parallel?}] — послідовно або parallel.
begin
  return internal.book(p_business_id, p_location_id, p_client, p_items, array[p_start], p_idempotency_key, true, false,
                       p_expected_total, p_comment, null, false);
end $$;

create function public.create_series(p_business_id uuid, p_client jsonb, p_items jsonb, p_start timestamptz, p_count int,
  p_idempotency_key text, p_every_weeks int default 1, p_skip_conflicts boolean default false, p_location_id uuid default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Повтори за МІСЦЕВИМ часом: 17:00 лишається 17:00 і після переходу на зимовий.
declare l public.locations := internal.pick_location(p_business_id, p_location_id); s timestamptz[];
        staff boolean := internal.has_role(p_business_id, '{owner,admin,receptionist}');
begin
  if p_count not between 2 and 52 or p_every_weeks not between 1 and 8 then perform internal.fail('BAD_INPUT', 'count/weeks'); end if;
  select array_agg(((p_start at time zone l.tz) + make_interval(weeks => p_every_weeks * g)) at time zone l.tz order by g)
    into s from generate_series(0, p_count - 1) g;
  return internal.book(p_business_id, l.id, p_client, p_items, s, p_idempotency_key, not staff, false, null, null, null, p_skip_conflicts);
end $$;

create function public.get_booking(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_visit_id;
  perform internal.access(v, p_token, true);
  return internal.visit_json(v.id) || jsonb_build_object('change_until', internal.deadline(v.id));
end $$;

create function public.reschedule_booking(p_visit_id uuid, p_new_start timestamptz, p_token text default null,
  p_expected_version int default null, p_any_staff boolean default false, p_allow_outside_hours boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; who text; items jsonb; spec jsonb; old uuid[]; l public.locations; b public.businesses; why text;
begin
  v := internal.lock_visit(p_visit_id);
  who := internal.access(v, p_token);
  if p_new_start is null then perform internal.fail('BAD_INPUT', 'start'); end if;
  if v.class_session_id is not null then perform internal.fail('USE_CLASS_BOOKING'); end if;
  if v.status <> 'confirmed' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.starts_at = p_new_start then return internal.visit_json(v.id); end if;     -- повторний клік
  if p_expected_version is not null and p_expected_version <> v.version then perform internal.fail('VERSION_CONFLICT', v.version::text); end if;
  if who = 'client' and now() > internal.deadline(v.id) then perform internal.fail('TOO_LATE'); end if;
  -- «будь-хто» для ролі staff вимкнено: запис не має піти в чужий календар
  if p_any_staff and who = 'staff' and not internal.has_role(v.business_id, '{owner,admin,receptionist}') then
    perform internal.fail('FORBIDDEN', 'any_staff');
  end if;
  l := internal.pick_location(v.business_id, v.location_id);
  select * into b from public.businesses where id = v.business_id;
  items := internal.replan_items(v.id, '{}', p_any_staff);
  old := internal.visit_resources(v.id);
  spec := internal.prep_locked(v.business_id, l.id, items, who = 'client', null, old);
  if who = 'client' then
    why := internal.check_time(b, spec, l.tz, p_new_start);
    if why is not null then perform internal.fail(why); end if;
  end if;
  perform internal.free_visit(v.id);
  perform internal.place(v, items, spec, p_new_start, who = 'staff' and p_allow_outside_hours);
  perform internal.refill_blocks(old);
  return internal.visit_json(v.id);
end $$;

create function internal.promote_waitlist(p_session uuid) returns uuid[] language plpgsql as $$
-- Черга чесна, але група, що не влазить, не блокує менших за собою. Виклик під блокуванням сесії.
declare s public.class_sessions; w record; r uuid[] := '{}';
begin
  select * into s from public.class_sessions where id = p_session;
  if s.status <> 'active' or s.starts_at <= now() then return r; end if;
  for w in select * from public.class_seats where session_id = p_session and status = 'waiting' order by queue_no loop
    if w.seats <= s.capacity - s.seats_taken then
      update public.class_seats set status = 'booked' where visit_id = w.visit_id;
      update public.visits set status = 'confirmed', version = version + 1, updated_at = now() where id = w.visit_id;
      s.seats_taken := s.seats_taken + w.seats;
      r := r || w.visit_id;
    end if;
  end loop;
  return r;
end $$;

create function internal.do_cancel(v public.visits, p_reason text) returns uuid[] language plpgsql as $$
declare old uuid[]; up uuid[] := '{}';
begin
  if v.class_session_id is not null then
    update public.class_seats set status = 'cancelled' where visit_id = v.id;
    up := internal.promote_waitlist(v.class_session_id);
  else
    old := internal.visit_resources(v.id);
    perform internal.lock_resources(old);
    perform internal.free_visit(v.id);
    perform internal.refill_blocks(old);
  end if;
  update public.visits set status = 'cancelled', cancelled_at = now(), cancel_reason = left(p_reason, 500),
         version = version + 1, updated_at = now() where id = v.id;
  return up;
end $$;

create function public.cancel_booking(p_visit_id uuid, p_token text default null, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- До дедлайну клієнт скасовує сам. Після — статус cancel_requested: час ЛИШАЄТЬСЯ зайнятим,
-- поки персонал не вирішить (cancel_booking або decline_cancel_request).
declare v public.visits := internal.lock_visit(p_visit_id); who text := internal.access(v, p_token); up uuid[];
begin
  if v.status = 'cancelled' then return jsonb_build_object('visit_id', v.id, 'status', v.status); end if;
  if v.status not in ('confirmed', 'waitlisted', 'cancel_requested') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if who = 'client' and v.status <> 'waitlisted' and now() > internal.deadline(v.id) then
    if v.starts_at <= now() then perform internal.fail('TOO_LATE'); end if;
    if v.status = 'confirmed' then
      update public.visits set status = 'cancel_requested', cancel_reason = left(p_reason, 500),
             version = version + 1, updated_at = now() where id = v.id;
    end if;
    return jsonb_build_object('visit_id', v.id, 'status', 'cancel_requested');
  end if;
  up := internal.do_cancel(v, p_reason);
  return jsonb_build_object('visit_id', v.id, 'status', 'cancelled')
      || case when who = 'staff' then jsonb_build_object('promoted_visits', up) else '{}' end;
end $$;

create function public.book_class_seat(p_business_id uuid, p_session_id uuid, p_client jsonb, p_idempotency_key text,
  p_seats int default 1, p_join_waitlist boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; s public.class_sessions; svc public.services; prev jsonb; cl uuid; v uuid; st text; res jsonb; key text := p_idempotency_key;
        staff boolean := internal.has_role(p_business_id, '{owner,admin,receptionist}'); acct uuid;
begin
  select * into b from public.businesses where id = p_business_id;
  if not staff then perform internal.online_ok(b); acct := internal.my_account(); end if;
  if p_seats not between 1 and 20 then perform internal.fail('BAD_INPUT', 'seats'); end if;
  prev := internal.idem_begin(p_business_id, key, jsonb_build_array('seat', p_session_id, p_client, p_seats, p_join_waitlist, acct));
  if prev is not null then return prev; end if;
  select * into s from public.class_sessions where id = p_session_id and business_id = p_business_id for no key update;
  if s.id is null then perform internal.fail('NOT_FOUND', 'session'); end if;
  select * into svc from public.services where id = s.service_id;
  if s.status <> 'active' or s.starts_at <= now() then perform internal.fail('SESSION_CLOSED'); end if;
  if not staff and (not svc.online or s.starts_at < now() + make_interval(mins => coalesce(svc.min_notice_min, b.min_notice_min))) then
    perform internal.fail('TOO_SOON');
  end if;
  cl := internal.get_client(p_business_id, p_client, acct, staff);
  if not staff then perform internal.open_limit(b, cl, 1); end if;
  if exists (select from public.class_seats where session_id = s.id and client_id = cl and status <> 'cancelled') then
    perform internal.fail('ALREADY_BOOKED');
  end if;
  if p_seats <= s.capacity - s.seats_taken then st := 'booked';
  elsif p_join_waitlist then st := 'waiting';
  else perform internal.fail('CLASS_FULL', (s.capacity - s.seats_taken)::text); end if;
  insert into public.visits (business_id, location_id, client_id, customer_account_id, client_name, status, starts_at, ends_at, total, currency, source, class_session_id)
  select p_business_id, s.location_id, cl, acct, coalesce(nullif(btrim(p_client ->> 'name'), ''), c.name),
         case st when 'booked' then 'confirmed' else 'waitlisted' end::public.visit_status,
         s.starts_at, s.ends_at, svc.price * p_seats, b.currency, case when staff then 'staff' else 'online' end, s.id
  from public.clients c where c.id = cl returning id into v;
  insert into public.visit_items (business_id, visit_id, pos, service_id, service_name, price, duration_min, starts_at, ends_at)
  values (p_business_id, v, 1, svc.id, svc.name, svc.price * p_seats, extract(epoch from s.ends_at - s.starts_at) / 60, s.starts_at, s.ends_at);
  insert into public.class_seats (visit_id, business_id, session_id, client_id, seats, status) values (v, p_business_id, s.id, cl, p_seats, st);
  insert into public.visit_tokens values (v, sha256(convert_to(internal.token(v, key), 'UTF8')));
  if not staff then perform internal.use_quota(b, 1); end if;
  res := internal.visit_json(v);
  return internal.idem_end(p_business_id, key, res);
end $$;

-- Вітрина: лише те, що можна бачити всім.
create function public.get_public_business(p_slug text) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select jsonb_build_object('id', b.id, 'name', b.name, 'tz', b.tz, 'currency', b.currency,
    'contact_required', b.contact_required, 'accepts_online', b.status <> 'suspended' and b.online_enabled,
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'address', address)), '[]')
                  from public.locations where business_id = b.id and active),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'level', l.name) order by r.sort, r.name), '[]')
              from public.resources r left join public.staff_levels l on l.id = r.level_id
              where r.business_id = b.id and r.active and r.bookable_online and r.kind = 'staff'),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'price', s.price, 'per_hour', s.price_per_hour,
                    'is_class', s.is_class, 'min_duration_min', s.min_duration_min, 'max_duration_min', s.max_duration_min,
                    'duration_min', (select sum(minutes) from public.service_segments g where g.service_id = s.id and g.kind <> 'cleanup'),
                    'staff', (select coalesce(jsonb_agg(resource_id), '[]') from public.service_staff x where x.service_id = s.id)) order by s.name), '[]')
                 from public.services s where s.business_id = b.id and s.active and s.online),
    'sessions', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'service_id', c.service_id, 'starts_at', c.starts_at, 'ends_at', c.ends_at,
                    'free', c.capacity - c.seats_taken) order by c.starts_at), '[]')
                 from public.class_sessions c where c.business_id = b.id and c.status = 'active'
                  and c.starts_at between now() and now() + interval '30 days'))
  from public.businesses b where b.slug = p_slug
$$;

-- ---------- Клієнтський акаунт -----------------------------------------
create function public.register_customer(p_name text, p_phone text default null, p_email text default null) returns uuid
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  if nullif(btrim(p_name), '') is null then perform internal.fail('BAD_INPUT', 'name'); end if;
  insert into public.customer_accounts (id, name, phone, email)
  values (internal.uid(), btrim(p_name), nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), ''), p_email)
  on conflict (id) do update set name = excluded.name, phone = coalesce(excluded.phone, customer_accounts.phone),
                                 email = coalesce(excluded.email, customer_accounts.email);
  return internal.uid();
end $$;

create function public.my_bookings(p_scope text default 'all', p_limit int default 100, p_before timestamptz default null)
returns setof jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Записи з УСІХ бізнесів, прив'язані до мого акаунта. Телефон тут не бере участі взагалі.
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  return query
    select internal.visit_json(v.id) || jsonb_build_object('change_until', internal.deadline(v.id))
    from public.visits v where v.customer_account_id = internal.uid()
      and (p_scope = 'all' or (p_scope = 'upcoming') = (v.ends_at > now() and v.status <> 'cancelled'))
      and (p_before is null or v.starts_at < p_before)
    order by v.starts_at desc limit least(greatest(p_limit, 1), 200);
end $$;

create function public.claim_booking(p_manage_token text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Прив'язує ОДИН запис: інші записи тієї ж гостьової картки не підтягуються, бо
-- картка тримається на непідтвердженому телефоні.
declare a public.customer_accounts; v public.visits; cl uuid;
begin
  select * into a from public.customer_accounts where id = internal.uid();
  if a.id is null then perform internal.fail('LOGIN_REQUIRED', 'register_customer first'); end if;
  select t.visit_id into v.id from public.visit_tokens t where t.token_hash = sha256(convert_to(coalesce(p_manage_token, ''), 'UTF8'));
  if v.id is null then perform internal.fail('NOT_FOUND'); end if;
  v := internal.lock_visit(v.id);
  if v.customer_account_id = a.id then return internal.visit_json(v.id); end if;
  if v.customer_account_id is not null then perform internal.fail('ALREADY_CLAIMED'); end if;
  cl := internal.get_client(v.business_id, jsonb_build_object('name', a.name, 'phone', coalesce(a.phone, c.phone), 'email', coalesce(a.email, c.email)), a.id, true)
        from public.clients c where c.id = v.client_id;
  if v.class_session_id is not null and exists (select from public.class_seats where session_id = v.class_session_id
       and client_id = cl and status <> 'cancelled') then
    perform internal.fail('ALREADY_BOOKED');
  end if;
  update public.class_seats set client_id = cl where visit_id = v.id;
  update public.visits set customer_account_id = a.id, client_id = cl, version = version + 1, updated_at = now() where id = v.id;
  return internal.visit_json(v.id);
end $$;

-- =====================================================================
--  БІЗНЕС І ПЕРСОНАЛ (лише authenticated; права перевіряє кожна функція)
-- =====================================================================
create function public.create_business(p_name text, p_slug text, p_tz text default 'Europe/Kyiv', p_owner_name text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b uuid; l uuid;
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  if nullif(btrim(p_name), '') is null or coalesce(p_slug, '') !~ '^[a-z0-9][a-z0-9-]{1,62}$' or not internal.is_tz(p_tz) then
    perform internal.fail('BAD_INPUT', 'name/slug/tz');
  end if;
  -- рядок користувача блокується, тож ліміт пробних бізнесів не обійти паралельними запитами
  insert into public.users (id, name) values (internal.uid(), p_owner_name)
  on conflict (id) do update set name = coalesce(excluded.name, users.name);
  if (select count(*) from public.memberships m join public.businesses x on x.id = m.business_id
      where m.user_id = internal.uid() and m.role = 'owner' and x.status = 'trial') >= 3 then
    perform internal.fail('TOO_MANY_BUSINESSES');
  end if;
  begin
    insert into public.businesses (name, slug, tz) values (btrim(p_name), p_slug, p_tz) returning id into b;
  exception when unique_violation then perform internal.fail('SLUG_TAKEN', p_slug);
  end;
  insert into public.locations (business_id, name) values (b, btrim(p_name)) returning id into l;
  insert into public.memberships (business_id, user_id, role) values (b, internal.uid(), 'owner');
  return jsonb_build_object('business_id', b, 'location_id', l, 'status', 'trial');
end $$;

-- ---------- Запрошення персоналу ----------------------------------------
create function public.invite_staff(p_business_id uuid, p_name text, p_role public.member_role default 'staff',
  p_level_id uuid default null, p_resource_id uuid default null, p_location_id uuid default null,
  p_can_see_all boolean default false, p_can_edit_schedule boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- owner запрошує будь-кого; admin — лише receptionist/staff (рівних собі й вищих роздає власник).
-- Токен повертається ОДИН раз: у базі лишається тільки хеш.
declare tok text := replace(gen_random_uuid()::text || gen_random_uuid(), '-', ''); i uuid; ex timestamptz; l uuid;
begin
  perform internal.need_role(p_business_id, '{owner,admin}');
  if p_role in ('owner', 'admin') and not internal.has_role(p_business_id, '{owner}') then
    perform internal.fail('FORBIDDEN', 'only owner invites owner/admin');
  end if;
  if nullif(btrim(p_name), '') is null or p_role is null then perform internal.fail('BAD_INPUT', 'name/role'); end if;
  if p_level_id is not null and not exists (select from public.staff_levels where id = p_level_id and business_id = p_business_id) then
    perform internal.fail('BAD_INPUT', 'level');
  end if;
  if p_resource_id is not null then
    if not exists (select from public.resources where id = p_resource_id and business_id = p_business_id and kind = 'staff') then
      perform internal.fail('UNKNOWN_RESOURCE');
    end if;
    if exists (select from public.memberships where resource_id = p_resource_id) then perform internal.fail('RESOURCE_TAKEN'); end if;
  elsif p_role = 'staff' then
    l := (internal.pick_location(p_business_id, p_location_id)).id;
  end if;
  insert into public.staff_invites (business_id, token_hash, role, name, level_id, resource_id, location_id, can_see_all, can_edit_schedule, invited_by)
  values (p_business_id, sha256(convert_to(tok, 'UTF8')), p_role, btrim(p_name), p_level_id, p_resource_id, l,
          coalesce(p_can_see_all, false), coalesce(p_can_edit_schedule, false), internal.uid())
  returning id, expires_at into i, ex;
  return jsonb_build_object('invite_id', i, 'token', tok, 'expires_at', ex);
end $$;

create function internal.invite_state(i public.staff_invites) returns text language sql stable as $$
  select case when i.id is null then 'NOT_FOUND'
    when i.status <> 'pending' then 'INVITE_USED'
    when i.expires_at <= now() then 'INVITE_EXPIRED'
    -- того, хто запросив, уже звільнили або понизили → його запрошення не діють
    when not exists (select from public.memberships m where m.business_id = i.business_id and m.user_id = i.invited_by
           and (m.role = 'owner' or (m.role = 'admin' and i.role in ('receptionist', 'staff')))) then 'INVITE_USED'
    else 'ok' end
$$;

create function public.get_invite(p_token text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare i public.staff_invites; st text;
begin
  select * into i from public.staff_invites where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  st := internal.invite_state(i);
  if st <> 'ok' then perform internal.fail(st); end if;
  return (select jsonb_build_object('business', b.name, 'slug', b.slug, 'invited_by', u.name, 'role', i.role, 'name', i.name,
            'level', (select name from public.staff_levels where id = i.level_id), 'can_see_all', i.can_see_all,
            'can_edit_schedule', i.can_edit_schedule, 'expires_at', i.expires_at)
          from public.businesses b, public.users u where b.id = i.business_id and u.id = i.invited_by);
end $$;

create function public.accept_invite(p_token text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare i public.staff_invites; st text; res uuid;
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  -- блокування рядка: з паралельних прийняттів друге дочекається й побачить accepted
  select * into i from public.staff_invites where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8')) for update;
  st := internal.invite_state(i);
  if st <> 'ok' then perform internal.fail(st); end if;
  insert into public.users (id, name) values (internal.uid(), i.name) on conflict (id) do nothing;
  res := i.resource_id;
  if res is null and i.role = 'staff' then
    insert into public.resources (business_id, location_id, kind, name, level_id)
    values (i.business_id, i.location_id, 'staff', i.name, i.level_id) returning id into res;
  elsif res is not null and i.level_id is not null then
    update public.resources set level_id = i.level_id where id = res;
  end if;
  begin
    insert into public.memberships (business_id, user_id, role, resource_id, can_see_all, can_edit_schedule)
    values (i.business_id, internal.uid(), i.role, res, i.can_see_all, i.can_edit_schedule);
  exception when unique_violation then
    -- наявну роль не перезаписуємо: інакше власник випадково понизив би себе
    if exists (select from public.memberships where business_id = i.business_id and user_id = internal.uid()) then
      perform internal.fail('ALREADY_MEMBER');
    end if;
    perform internal.fail('RESOURCE_TAKEN');
  end;
  update public.staff_invites set status = 'accepted', accepted_by = internal.uid() where id = i.id;
  return jsonb_build_object('business_id', i.business_id, 'role', i.role, 'resource_id', res);
end $$;

create function public.decline_invite(p_token text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  update public.staff_invites set status = 'declined'
  where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8')) and status = 'pending';
  if not found then perform internal.fail('INVITE_USED'); end if;
end $$;

create function public.revoke_invite(p_invite_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  update public.staff_invites i set status = 'revoked'
  where id = p_invite_id and status = 'pending' and internal.has_role(i.business_id, '{owner,admin}');
  if not found then perform internal.fail('INVITE_USED'); end if;
end $$;

create function public.set_business_status(p_business_id uuid, p_status public.business_status, p_reason text default null) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if not exists (select from public.platform_admins where user_id = internal.uid()) then perform internal.fail('FORBIDDEN'); end if;
  update public.businesses set status = p_status, status_reason = p_reason where id = p_business_id;
  if not found then perform internal.fail('NOT_FOUND'); end if;
end $$;

create function public.staff_create(p_business_id uuid, p_client jsonb, p_items jsonb, p_start timestamptz,
  p_allow_outside_hours boolean default true, p_idempotency_key text default null, p_location_id uuid default null,
  p_staff_notes text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Ручний запис: графік, крок, мінімальний час і горизонт можна порушити. Накладку — НІ.
-- «Розтягнуті» послуги (СТО) завжди йдуть за робочими годинами, інакше їх кінець не визначений.
declare mine uuid; e jsonb;
begin
  if not internal.has_role(p_business_id, '{owner,admin,receptionist}') then
    perform internal.need_role(p_business_id, '{staff}');
    select resource_id into mine from public.memberships where business_id = p_business_id and user_id = internal.uid();
    for e in select x from jsonb_array_elements(internal.clean_items(p_items)) x loop
      if mine is null or e -> 'staff_ids' is distinct from jsonb_build_array(mine)
         or (select sum(qty) from public.service_resource_requirements
             where service_id = (e ->> 'service_id')::uuid and business_id = p_business_id and kind = 'staff') > 1 then
        perform internal.fail('FORBIDDEN', 'own calendar only');
      end if;
    end loop;
    if p_client ? 'id' and not internal.sees_client(p_business_id, (p_client ->> 'id')::uuid) then
      perform internal.fail('NOT_FOUND', 'client');
    end if;
  end if;
  return internal.book(p_business_id, p_location_id, p_client, p_items, array[p_start], p_idempotency_key, false,
                       p_allow_outside_hours, null, null, p_staff_notes, false);
end $$;

create function public.set_visit_status(p_visit_id uuid, p_status public.visit_status) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- confirmed = відхилити прохання про скасування. Час у всіх цих статусах лишається зайнятим.
declare v public.visits := internal.lock_visit(p_visit_id);
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('FORBIDDEN'); end if;
  if p_status not in ('confirmed', 'completed', 'no_show') or v.status in ('cancelled', 'waitlisted') then
    perform internal.fail('WRONG_STATUS', v.status::text);
  end if;
  update public.visits set status = p_status, version = version + 1, updated_at = now() where id = v.id;
end $$;

create function internal.need_calendar(p_business uuid, p_resource uuid) returns void language plpgsql as $$
begin
  if not internal.has_role(p_business, '{owner,admin,receptionist}') and not internal.edits_own_schedule(p_resource) then
    perform internal.fail('FORBIDDEN', 'can_edit_schedule');
  end if;
end $$;

create function public.add_timeoff(p_resource_id uuid, p_from timestamptz, p_to timestamptz,
  p_kind public.alloc_kind default 'timeoff', p_reason text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Нічого не скасовує. Одразу закриває ВЕСЬ вільний час періоду і повертає візити, що
-- вже стоять усередині. Гонка з create_booking закрита спільним блокуванням ресурсу:
-- запис або встиг раніше (і буде у списку), або побачить відпустку і дістане SLOT_TAKEN.
declare r public.resources; occ uuid[]; ids uuid[]; w tstzrange;
begin
  select * into r from public.resources where id = p_resource_id;
  if r.id is null then perform internal.fail('UNKNOWN_RESOURCE'); end if;
  if not internal.has_role(r.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('UNKNOWN_RESOURCE'); end if;
  perform internal.need_calendar(r.business_id, r.id);
  if p_from is null or p_to is null or p_to <= p_from or p_kind = 'booking' then perform internal.fail('BAD_INPUT', 'range/kind'); end if;
  w := tstzrange(p_from, p_to);
  select coalesce(array_agg(child_id), array[r.id]) into occ from public.resource_components where parent_id = r.id;
  perform internal.lock_resources(occ);
  with t as (insert into public.timeoffs (business_id, resource_id, kind, during, reason)
             select r.business_id, x, p_kind, w, p_reason from unnest(occ) x returning id)
  select array_agg(id) into ids from t;
  perform internal.refill_blocks(occ);
  return jsonb_build_object('timeoff_ids', to_jsonb(ids),
    'affected_visits', (select coalesce(jsonb_agg(q.j order by q.j ->> 'starts_at'), '[]') from (
        select distinct jsonb_build_object('visit_id', v.id, 'starts_at', v.starts_at, 'ends_at', v.ends_at, 'client_name', v.client_name,
                 'phone', c.phone, 'status', v.status) j
        from public.allocations a join public.visit_items i on i.id = a.visit_item_id join public.visits v on v.id = i.visit_id
        join public.clients c on c.id = v.client_id
        where a.resource_id = any (occ) and a.active and a.during && w) q),
    'affected_sessions', (select coalesce(jsonb_agg(distinct jsonb_build_object('session_id', s.id, 'starts_at', s.starts_at, 'seats_taken', s.seats_taken)), '[]')
        from public.allocations a join public.class_sessions s on s.id = a.class_session_id
        where a.resource_id = any (occ) and a.active and a.during && w));
end $$;

create function public.remove_timeoff(p_timeoff_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare t public.timeoffs;
begin
  select * into t from public.timeoffs where id = p_timeoff_id;
  if t.id is null or not internal.has_role(t.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_calendar(t.business_id, t.resource_id);
  perform internal.lock_resources(array[t.resource_id]);
  update public.timeoffs set active = false where id = t.id;
  update public.allocations set active = false where timeoff_id = t.id and active;
  perform internal.refill_blocks(array[t.resource_id]);    -- під нею могла лежати інша відпустка
end $$;

create function public.reassign_booking(p_visit_id uuid, p_from_resource uuid, p_to_resource uuid,
  p_expected_version int default null, p_allow_outside_hours boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.lock_visit(p_visit_id); items jsonb; spec jsonb; old uuid[];
begin
  if v.id is null then perform internal.fail('NOT_FOUND'); end if;
  if not internal.has_role(v.business_id, '{owner,admin,receptionist}') then perform internal.fail('NOT_FOUND'); end if;
  if v.class_session_id is not null or v.status not in ('confirmed', 'cancel_requested') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if p_expected_version is not null and p_expected_version <> v.version then perform internal.fail('VERSION_CONFLICT', v.version::text); end if;
  if not exists (select from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                 where i.visit_id = v.id and x.resource_id = p_from_resource) then
    perform internal.fail('UNKNOWN_RESOURCE', 'not on this visit');
  end if;
  if p_from_resource = p_to_resource then return internal.visit_json(v.id); end if;
  items := internal.replan_items(v.id, jsonb_build_object(p_from_resource::text, p_to_resource), false);
  old := internal.visit_resources(v.id);
  spec := internal.prep_locked(v.business_id, v.location_id, items, false, null, old);
  perform internal.free_visit(v.id);
  perform internal.place(v, items, spec, v.starts_at, p_allow_outside_hours);
  perform internal.refill_blocks(old);
  return internal.visit_json(v.id);
end $$;

create function public.swap_visits(p_visit_a uuid, p_visit_b uuid, p_what text default 'staff', p_allow_outside_hours boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- 'staff': обмінятись майстрами, час той самий. 'time': обмінятись початком, майстри ті самі.
declare a public.visits; b public.visits; sa uuid[]; sb uuid[]; ia jsonb; ib jsonb; sp jsonb; ids uuid[]; old uuid[]; m jsonb; ta timestamptz; tb timestamptz;
begin
  if p_visit_a = p_visit_b or p_what not in ('staff', 'time') then perform internal.fail('BAD_INPUT'); end if;
  if p_visit_a < p_visit_b then a := internal.lock_visit(p_visit_a); b := internal.lock_visit(p_visit_b);
  else b := internal.lock_visit(p_visit_b); a := internal.lock_visit(p_visit_a); end if;
  if a.id is null or b.id is null or not internal.has_role(a.business_id, '{owner,admin,receptionist}')
     or a.business_id <> b.business_id then perform internal.fail('NOT_FOUND'); end if;
  if a.class_session_id is not null or b.class_session_id is not null or a.status <> 'confirmed' or b.status <> 'confirmed' then
    perform internal.fail('WRONG_STATUS');
  end if;
  m := '{}'; ta := a.starts_at; tb := b.starts_at;
  if p_what = 'staff' then
    select array_agg(distinct x.resource_id) filter (where i.visit_id = a.id), array_agg(distinct x.resource_id) filter (where i.visit_id = b.id)
      into sa, sb from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
      join public.resources r on r.id = x.resource_id and r.kind = 'staff' where i.visit_id in (a.id, b.id);
    if cardinality(sa) is distinct from 1 or cardinality(sb) is distinct from 1 then perform internal.fail('SWAP_UNSUPPORTED', 'one staff per visit'); end if;
    m := jsonb_build_object(sa[1]::text, sb[1], sb[1]::text, sa[1]);
  else
    ta := b.starts_at; tb := a.starts_at;
  end if;
  ia := internal.replan_items(a.id, m, false); ib := internal.replan_items(b.id, m, false);
  old := internal.visit_resources(a.id) || internal.visit_resources(b.id);
  -- усе, що може знадобитися обом, блокуємо ОДНИМ впорядкованим запитом
  ids := old || internal.phys(internal.prep(a.business_id, a.location_id, ia, false)) || internal.phys(internal.prep(b.business_id, b.location_id, ib, false));
  sp := internal.prep_locked(a.business_id, a.location_id, ia, false, null, ids);
  perform internal.free_visit(a.id); perform internal.free_visit(b.id);
  perform internal.place(a, ia, sp, ta, p_allow_outside_hours);
  sp := internal.prep(b.business_id, b.location_id, ib, false);
  if not internal.phys(sp) <@ ids then perform internal.fail('RETRY'); end if;
  perform internal.place(b, ib, sp, tb, p_allow_outside_hours);
  perform internal.refill_blocks(old);
  return jsonb_build_array(internal.visit_json(a.id), internal.visit_json(b.id));
end $$;

create function public.create_class_session(p_business_id uuid, p_service_id uuid, p_start timestamptz, p_capacity int,
  p_resource_ids uuid[] default '{}', p_location_id uuid default null, p_allow_outside_hours boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare l public.locations; items jsonb; spec jsonb; ctx record; pl internal.plan; s uuid;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  l := internal.pick_location(p_business_id, p_location_id);
  if not exists (select from public.services where id = p_service_id and business_id = p_business_id and is_class and active) then
    perform internal.fail('UNKNOWN_SERVICE');
  end if;
  if p_capacity is null or p_capacity < 1 or p_start is null then perform internal.fail('BAD_INPUT', 'capacity/start'); end if;
  items := jsonb_build_array(jsonb_build_object('service_id', p_service_id, 'for_class', true, 'resource_ids', to_jsonb(p_resource_ids)));
  spec := internal.prep_locked(p_business_id, l.id, items, false, null);
  ctx := internal.load_ctx(internal.phys(spec), l.id, l.tz, p_start - interval '2 days', internal.ctx_to(spec, p_start), null);
  pl := internal.plan(spec, ctx.open, ctx.busy, p_allow_outside_hours, p_start);
  if not pl.ok then perform internal.fail(pl.reason); end if;
  insert into public.class_sessions (business_id, location_id, service_id, starts_at, ends_at, capacity)
  values (p_business_id, l.id, p_service_id, p_start, (pl.items -> 0 ->> 'end')::timestamptz, p_capacity) returning id into s;
  perform internal.store_allocs(p_business_id, spec, pl, null, s);
  return jsonb_build_object('session_id', s);
end $$;

create function public.cancel_class_session(p_session_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Явна дія: скасовує заняття і ВСІ місця, повертає, кого треба повідомити.
declare s public.class_sessions; ids uuid[]; r jsonb;
begin
  select * into s from public.class_sessions where id = p_session_id for no key update;
  if s.id is null or not internal.has_role(s.business_id, '{owner,admin,receptionist}') then perform internal.fail('NOT_FOUND'); end if;
  if s.status = 'cancelled' then return jsonb_build_object('affected_visits', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('visit_id', v.id, 'client_name', v.client_name, 'phone', c.phone)), '[]') into r
  from public.visits v join public.clients c on c.id = v.client_id
  where v.class_session_id = s.id and v.status in ('confirmed', 'waitlisted', 'cancel_requested');
  update public.class_seats set status = 'cancelled' where session_id = s.id and status <> 'cancelled';
  update public.visits set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason, version = version + 1, updated_at = now()
  where class_session_id = s.id and status in ('confirmed', 'waitlisted', 'cancel_requested');
  update public.class_sessions set status = 'cancelled', version = version + 1 where id = s.id;
  select coalesce(array_agg(distinct resource_id), '{}') into ids from public.allocations where class_session_id = s.id and active;
  perform internal.lock_resources(ids);
  update public.allocations set active = false where class_session_id = s.id and active;
  perform internal.refill_blocks(ids);
  return jsonb_build_object('affected_visits', r);
end $$;

-- ---------- Права на функції --------------------------------------------
-- Supabase за замовчуванням дає EXECUTE на public усім — забираємо і видаємо явно.
-- service_role лишаємо: це ключ сервера, він і так обходить RLS.
revoke all on all functions in schema internal from public, anon, authenticated;
grant execute on function internal.is_tz(text), internal.uid(), internal.has_role(uuid, public.member_role[]),
  internal.wide_businesses(), internal.my_resources(), internal.edits_own_schedule(uuid), internal.is_my_session(uuid),
  internal.is_my_visit(uuid, uuid), internal.is_my_item(uuid, uuid), internal.sees_client(uuid, uuid) to authenticated, service_role;
do $$ declare f record;
  guest text[] := array['get_free_slots', 'create_booking', 'create_series', 'get_booking', 'reschedule_booking', 'cancel_booking',
      'book_class_seat', 'get_public_business', 'get_invite', 'decline_invite'];
  member text[] := array['register_customer', 'my_bookings', 'claim_booking', 'create_business', 'set_business_status', 'invite_staff',
      'accept_invite', 'revoke_invite', 'staff_create', 'set_visit_status', 'add_timeoff', 'remove_timeoff', 'reassign_booking',
      'swap_visits', 'create_class_session', 'cancel_class_session'];
begin
  for f in select p.oid::regprocedure s, p.proname::text n from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (guest || member) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n = any (guest) then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
end $$;
