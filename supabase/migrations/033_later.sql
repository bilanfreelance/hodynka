-- Hodynka 2.8: «Ще не знаю, коли». Гість бере години чана, сауни чи альтанки й платить одразу, а день і час обирає пізніше.
-- ask.later = [{unit_id, duration_min}]: усі такі години обʼєкта. terms.later = {unit: {min, sum}}: обіцяна ціна. Обраний потім час береться з цих годин, дорожчий день показує доплату.

/* Найнижча ціна години за дні проживання: стільки гість платить, поки не обрав дня */
create function internal.later_rate(h public.units, p_from date, p_to date) returns bigint language sql stable as $$
  select min(case when s.price is not null then s.price else round(b.p * (100 + coalesce(s.percent, 0)) / 100.0)::bigint end) from generate_series(p_from, p_to, interval '1 day') g
    cross join lateral (select case when h.stay_price is not null then h.stay_price when extract(isodow from g) in (6, 7) then coalesce(h.price_weekend, h.price) else h.price end p) b
    left join lateral (select z.price, z.percent from public.seasons z where z.business_id = h.business_id and g::date between z.from_d and z.to_d and (z.unit_ids = '{}' or h.id = any (z.unit_ids)) and (z.percent is not null or z.price is not null and z.unit_ids <> '{}')
      order by z.unit_ids = '{}', z.to_d - z.from_d, z.created_at desc, z.id limit 1) s on true $$;
/* Скільки годин іще не обрано: з пакета й узятих «на потім» */
create or replace function internal.pack_left(s public.stays) returns jsonb language sql stable as $$
  select (l -> 0) || jsonb_build_object('all', l) from (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('unit_id', u.id, 'unit', u.name, 'min', q.m, 'later', s.terms -> 'later' -> q.id)) order by u.sort, u.name) l from (
    select k.id, sum(k.n)::int - (select coalesce(sum((h ->> 'dur')::int), 0) from jsonb_array_elements(s.hours) h where h ->> 'unit_id' = k.id)::int m from (
      select key id, value::text::int n from jsonb_each(internal.pk_min(nullif(s.terms -> 'pk', 'null'), s.to_d - s.from_d)) union all select key, (value ->> 'min')::int from jsonb_each(coalesce(s.terms -> 'later', '{}'))) k group by k.id) q join public.units u on u.id::text = q.id where q.m > 0) z where l is not null $$;
/* Чи вистачить вільного часу: на ці години й на все, що інші гості цих днів уже взяли «на потім» */
create function internal.later_room(b public.businesses, h public.units, p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz, p_min int, p_skip uuid) returns boolean language plpgsql stable as $$
declare spec jsonb; ctx record; o tstzmultirange; r tstzrange; n int := 0; k int;
begin
  spec := internal.prep(b.id, p_loc, jsonb_build_array(jsonb_build_object('service_id', h.service_id, 'duration_min', p_min, 'in_stay', true)), true);
  p_from := greatest(p_from, now()); if p_from >= p_to then return false; end if;
  ctx := internal.load_ctx(internal.phys(spec), p_loc, p_tz, p_from, p_to, p_skip); o := tstzmultirange(tstzrange(p_from, p_to));
  for k in 1 .. cardinality(ctx.open) loop o := o * ctx.open[k] - ctx.busy[k]; end loop;
  for r in select unnest(o) loop n := n + floor((extract(epoch from upper(r) - lower(r)) / 60 + h.gap_min) / (p_min + h.gap_min))::int; end loop;
  select coalesce(sum(ceil((y ->> 'min')::int / p_min::numeric)), 0)::int into k from public.stays s join public.visits v on v.id = s.visit_id and v.status = 'confirmed' cross join lateral jsonb_array_elements(internal.pack_left(s) -> 'all') y
    where s.business_id = b.id and s.state <> 'out' and s.visit_id is distinct from p_skip and s.from_d <= (p_to at time zone p_tz)::date and s.to_d >= (p_from at time zone p_tz)::date and y ->> 'unit_id' = h.id::text;
  return n > k;
end $$;

do $do$ declare f text := 'internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)'; begin
  perform internal.patch('internal.stay_input(jsonb, text, boolean)', $p$if p ? 'arrive' then$p$, $p$if p ? 'later' then
    a := '[]'; e := coalesce(nullif(p -> 'later', 'null'), '[]');
    if jsonb_typeof(e) <> 'array' or jsonb_array_length(e) > 20 then perform internal.fail('BAD_INPUT', 'later'); end if;
    for e in select y from jsonb_array_elements(e) y loop
      if jsonb_typeof(e) <> 'object' then perform internal.fail('BAD_INPUT', 'later'); end if;
      u := internal.juuid(e, 'unit_id'); n := internal.jint(e, 'duration_min', 30, 1440, null);
      if u is null or n is null or exists (select from jsonb_array_elements(a) y where y ->> 'unit_id' = u::text) then perform internal.fail('BAD_INPUT', 'later'); end if;
      a := a || jsonb_build_object('unit_id', u, 'duration_min', n);
    end loop;
    r := r || jsonb_build_object('later', (select coalesce(jsonb_agg(y order by y ->> 'unit_id'), '[]') from jsonb_array_elements(a) y));
  end if;
  if p ? 'arrive' then$p$);
  perform internal.patch('internal.stay_resources(uuid, jsonb)', $p$jsonb_array_elements(coalesce(p -> 'hours', '[]')) h$p$, $p$jsonb_array_elements(coalesce(p -> 'hours', '[]') || coalesce(p -> 'later', '[]')) h$p$);
  perform internal.patch(f, $p$lf jsonb := '{}';$p$, $p$lf jsonb := '{}'; lt jsonb := '{}'; lu jsonb := '{}'; inc2 int;$p$);
  perform internal.patch(f, $p$select location_id into l from public.resources where id = u.resource_id;$p$, $p$select location_id into l from public.resources where id = u.resource_id;
  for e in select y from jsonb_array_elements(coalesce(p -> 'later', '[]')) y loop
    q := s.terms -> 'later' -> (e ->> 'unit_id'); mins := (e ->> 'duration_min')::int;
    select * into h from public.units where id = (e ->> 'unit_id')::uuid and business_id = b.id and gone_at is null and mode = 'hour' and (not hidden or not p_public or q is not null);
    continue when s.visit_id is not null and (h.id is null or h.access = 'stay' and h.for_units <> '{}' and not u.id = any (h.for_units));
    if h.id is null or q is null and (h.access = 'free' or h.shared or h.ticket = 'day' or internal.sole(h) or p_public and b.more -> 'later' = 'false') then perform internal.fail('UNKNOWN_UNIT', 'later'); end if;
    if h.access = 'stay' and h.for_units <> '{}' and not u.id = any (h.for_units) then why := coalesce(why, 'UNIT_UNFIT'); hint := coalesce(hint, h.name); end if;
    if q is null or (q ->> 'min')::int <> mins then
      if p_public and mins not between h.min_hours * 60 and h.max_hours * 60 then perform internal.fail('BAD_INPUT', 'later'); end if;
      if h.guest_free and (h.for_units = '{}' or u.id = any (h.for_units)) then q := jsonb_build_object('min', mins, 'sum', 0);
      else v := internal.later_rate(h, d0, d1); q := jsonb_build_object('min', mins, 'sum', round(v * mins / 60.0)::bigint + h.cleaning, 'note', jsonb_build_object('base', v) || case when h.cleaning > 0 then jsonb_build_object('fee', h.cleaning) else '{}' end); end if;
      if p_public and why is null and not internal.later_room(b, h, l, tz_, a, z, mins, s.visit_id) then why := 'LATER_FULL'; hint := h.name; end if;
    end if;
    raw := (q ->> 'sum')::bigint; sum_ := sum_ + raw; lt := lt || jsonb_build_object(h.id::text, q); lu := lu || jsonb_build_object(h.id::text, mins); lf := lf || jsonb_build_object(h.id::text, coalesce((lf ->> h.id::text)::int, 0) + mins);
    lines := lines || jsonb_build_object('t', h.name, 'unit', h.id, 'later', true, 'n', round(mins / 60.0, 2), 'min', mins, 'price', null, 'sum', raw, 'note', coalesce(q -> 'note', '{}'), 'kind', case when raw = 0 then 'included' else 'hour' end);
  end loop;$p$);
  perform internal.patch(f, $p$v := raw - round(raw * inc / mins::numeric)::bigint;$p$, $p$inc2 := least(inc, greatest(inc - (left_ - coalesce((lu ->> h.id::text)::int, 0)), 0));
    v := raw - round(raw * (inc - inc2) / mins::numeric)::bigint;
    if inc2 > 0 then lu := lu || jsonb_build_object(h.id::text, (lu ->> h.id::text)::int - inc2); q := q || jsonb_build_object('note', '{}'::jsonb); v := v - least(round(raw * inc2 / mins::numeric), round((lt #>> array[h.id::text, 'sum'])::bigint * inc2 / (lt #>> array[h.id::text, 'min'])::numeric))::bigint; end if;$p$);
  perform internal.patch(f, $p$'kind', case when inc = mins or raw = 0$p$, $p$'from_later', inc2 > 0, 'kind', case when inc = mins and v = 0 or raw = 0$p$);
  perform internal.patch(f, $p$'pk', pk)));$p$, $p$'pk', pk, 'later', lt)));$p$);

  perform internal.patch('public.save_more(uuid, jsonb)', $p${common,checklist,card,auto}$p$, $p${common,checklist,card,auto,later}$p$);
  perform internal.patch('public.save_more(uuid, jsonb)', $p$if p ? 'auto' then$p$, $p$if p ? 'later' then m := m || jsonb_build_object('later', internal.jbool(p, 'later', true)); end if;
  if p ? 'auto' then$p$);
  perform internal.patch('internal.pub_season(uuid)', $p$'common', b.more -> 'common',$p$, $p$'common', b.more -> 'common', 'later', b.more -> 'later',$p$);
end $do$;
revoke all on function internal.later_rate(public.units, date, date), internal.later_room(public.businesses, public.units, uuid, text, timestamptz, timestamptz, int, uuid) from public, anon, authenticated, service_role;
