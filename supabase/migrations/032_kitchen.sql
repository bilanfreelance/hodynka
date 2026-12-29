-- 2.7: кухня (своя їжа, «до котрої замовити», порції на кожен день, побажання, «Подано»), додаткове до будь-якого обʼєкта, гнучкі пакети,
-- додаткове й пакети для погодинної оренди, фото послуг, свої контакти, приїзд і виїзд самі, одна передоплата й виправлення перевірки послуг.

-- ---------- їжа ----------
alter table public.addons add column if not exists note text check (char_length(note) <= 300), add column if not exists cut_days int check (cut_days between 0 and 14), add column if not exists cut_time time;
alter table public.addons drop constraint addons_meal_check, add constraint addons_meal_check check (meal in ('breakfast', 'lunch', 'dinner', 'own'));

/* Дні, коли це подають, рахуючи від заїзду. Своя їжа дивиться на час: у день заїзду, якщо гість уже тут, і в день виїзду, якщо ще тут */
create function internal.meal_span(p_meal text, p_nights int, p_serve time, p_in time, p_out time) returns setof int language sql immutable as $$
  select k from generate_series(case p_meal when 'dinner' then 0 when 'own' then case when p_serve >= p_in then 0 else 1 end else 1 end,
    case p_meal when 'breakfast' then p_nights when 'own' then case when p_serve <= p_out then p_nights else p_nights - 1 end else p_nights - 1 end) k $$;
/* q: сама їжа (meal, serve), e: замовлення {qty, days, by: {"1": 2}}. by: порції на кожен день окремо */
create function internal.meal_rows(q jsonb, e jsonb, p_nights int, p_guests int, p_in time, p_out time) returns table (day int, n int) language sql immutable as $$
  select k, z from internal.meal_span(q ->> 'meal', p_nights, (q ->> 'serve')::time, p_in, p_out) k cross join lateral (select case when q ->> 'per' = 'guest_night' then p_guests else least(case when jsonb_typeof(e -> 'by') = 'object' then coalesce((e -> 'by' ->> k::text)::int, 0) else (e ->> 'qty')::int end, p_guests) end z) y
    where z > 0 and (nullif(e -> 'days', 'null') is null or e -> 'days' @> to_jsonb(k)) $$;
/* До котрої приймають замовлення на день d, місцевий час. Ніколи не пізніше, ніж подають */
create function internal.meal_cut(d date, q jsonb) returns timestamp language sql immutable as $$
  select least(d + (q ->> 'serve')::time, case when q ->> 'cut_time' is not null then d - coalesce((q ->> 'cut_days')::int, 0) + (q ->> 'cut_time')::time
    else case q ->> 'meal' when 'breakfast' then d - 1 + time '20:00' when 'lunch' then d + time '09:00' when 'dinner' then d + time '14:00' else d + time '10:00' end end) $$;

create or replace function internal.addon_json(a public.addons) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', a.id, 'name', a.name, 'icon', a.icon, 'price', a.price, 'per', a.per, 'max_qty', a.max_qty, 'piece', a.piece, 'meal', a.meal, 'serve', internal.hm(a.serve), 'unit_ids', a.unit_ids, 'active', a.active,
    'note', a.note, 'cut_days', a.cut_days, 'cut_time', internal.hm(a.cut_time)) $$;

create or replace function internal.days_in(e jsonb) returns jsonb language plpgsql immutable as $$
declare d jsonb := nullif(e -> 'days', 'null'); b jsonb := nullif(e -> 'by', 'null'); w text; r jsonb := '{}';
begin
  if d is not null then
    if jsonb_typeof(d) <> 'array' or jsonb_array_length(d) not between 1 and 366 or exists (select from jsonb_array_elements(d) y where jsonb_typeof(y) <> 'number' or y::text !~ '^\d{1,3}$') then perform internal.fail('BAD_INPUT', 'days'); end if;
    r := jsonb_build_object('days', (select jsonb_agg(distinct y::int order by y::int) from jsonb_array_elements_text(d) y));
  end if;
  if b is not null then
    if jsonb_typeof(b) <> 'object' or exists (select from jsonb_each(b) y where y.key !~ '^\d{1,3}$' or jsonb_typeof(y.value) <> 'number' or y.value::text !~ '^\d{1,3}$') then perform internal.fail('BAD_INPUT', 'by'); end if;
    b := (select jsonb_object_agg(y.key, y.value) from jsonb_each(b) y where y.value::text::int > 0); if b is not null then r := r || jsonb_build_object('by', b, 'days', (select jsonb_agg(y::int order by y::int) from jsonb_object_keys(b) y)); end if;
  end if;
  w := internal.jtext(e, 'wish', 200, null); if w is not null then r := r || jsonb_build_object('wish', w); end if;
  return r;
end $$;

-- ---------- пакети: одне головне й те, що до нього додають ----------
alter table public.packages add column if not exists kind text not null default 'stay' check (kind in ('stay', 'hour')), add column if not exists parts jsonb, add column if not exists percent int check (percent between 1 and 90), add column if not exists main_hours int check (main_hours between 1 and 24);
/* {hours: [{id, hours, per: 'night'?}], addons: [{id, qty}]}. Старі пакети й знімки в бронюваннях мають лише addon_ids, hour_unit_id, hours */
create function internal.pk_parts(pk jsonb) returns jsonb language sql immutable as $$
  select coalesce(nullif(pk -> 'parts', 'null'), jsonb_build_object('hours', case when pk ->> 'hour_unit_id' is not null then jsonb_build_array(jsonb_build_object('id', pk -> 'hour_unit_id', 'hours', pk -> 'hours')) else '[]' end,
    'addons', (select coalesce(jsonb_agg(jsonb_build_object('id', y)), '[]') from jsonb_array_elements_text(coalesce(nullif(pk -> 'addon_ids', 'null'), '[]')) y))) $$;
create or replace function internal.package_json(k public.packages) returns jsonb language sql stable as $$
  select jsonb_build_object('id', k.id, 'name', k.name, 'text', k.text, 'unit_ids', k.unit_ids, 'min_nights', k.min_nights, 'addon_ids', k.addon_ids, 'hour_unit_id', k.hour_unit_id, 'hours', k.hours, 'price', k.price, 'active', k.active,
    'kind', k.kind, 'percent', k.percent, 'main_hours', k.main_hours, 'parts', internal.pk_parts(jsonb_build_object('parts', k.parts, 'addon_ids', k.addon_ids, 'hour_unit_id', k.hour_unit_id, 'hours', k.hours))) $$;
/* Знімок для бронювання: назви й ціни всього, що входить, на цю мить. Відтоді зміни пакета його не торкаються */
create function internal.pk_snap(k public.packages) returns jsonb language sql stable as $$
  select j || jsonb_build_object('addons', (select coalesce(jsonb_agg(a.name order by a.created_at, a.id), '[]') from public.addons a where a.id = any (k.addon_ids)), 'parts', jsonb_build_object(
    'hours', (select coalesce(jsonb_agg(e || jsonb_build_object('t', u.name, 'p', coalesce(case when k.kind = 'stay' then case when u.guest_free then 0 else u.stay_price end end, u.price)) order by o), '[]') from jsonb_array_elements(j #> '{parts,hours}') with ordinality q(e, o) join public.units u on u.id = (e ->> 'id')::uuid and u.gone_at is null),
    'addons', (select coalesce(jsonb_agg(e || jsonb_build_object('t', a.name, 'price', a.price, 'per', a.per, 'piece', a.piece, 'meal', a.meal, 'serve', internal.hm(a.serve)) order by o), '[]') from jsonb_array_elements(j #> '{parts,addons}') with ordinality q(e, o) join public.addons a on a.id = (e ->> 'id')::uuid)))
  from (select internal.package_json(k) j) z $$;
/* Скільки одиниць цієї речі дає пакет за все проживання */
create function internal.pk_times(e jsonb, n int, g int, p_in time, p_out time) returns int language sql immutable as $$
  select case when e ->> 'meal' is not null then (select coalesce(sum(z.n), 0)::int from internal.meal_rows(e, jsonb_build_object('qty', coalesce((e ->> 'qty')::int, g)), n, g, p_in, p_out) z)
    else coalesce((e ->> 'qty')::int, 1) * case e ->> 'per' when 'night' then n when 'guest' then g when 'guest_night' then g * n else 1 end end $$;
/* Скільки те саме коштує окремо. Години за звичайною ціною дня */
create function internal.pk_worth(pk jsonb, n int, g int, p_in time, p_out time) returns bigint language sql immutable as $$
  select coalesce((select sum(internal.pk_times(e, n, g, p_in, p_out) * coalesce((e ->> 'price')::bigint, 0)) from jsonb_array_elements(internal.pk_parts(pk) -> 'addons') e), 0)::bigint
    + coalesce((select sum((e ->> 'hours')::int * case when e ->> 'per' = 'night' then n else 1 end * coalesce((e ->> 'p')::bigint, 0)) from jsonb_array_elements(internal.pk_parts(pk) -> 'hours') e), 0)::bigint $$;
create function internal.pk_min(pk jsonb, n int) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(e ->> 'id', (e ->> 'hours')::int * 60 * case when e ->> 'per' = 'night' then n else 1 end), '{}') from jsonb_array_elements(internal.pk_parts(pk) -> 'hours') e $$;
create or replace function internal.pack_left(s public.stays) returns jsonb language sql stable as $$
  select (l -> 0) || jsonb_build_object('all', l) from (select jsonb_agg(jsonb_build_object('unit_id', u.id, 'unit', u.name, 'min', q.m) order by u.sort, u.name) l from (
    select k.key id, k.value::text::int - (select coalesce(sum((h ->> 'dur')::int), 0) from jsonb_array_elements(s.hours) h where h ->> 'unit_id' = k.key)::int m from jsonb_each(internal.pk_min(nullif(s.terms -> 'pk', 'null'), s.to_d - s.from_d)) k) q join public.units u on u.id::text = q.id where q.m > 0) z where l is not null $$;

-- ---------- додаткове до будь-якого обʼєкта ----------
/* Привʼязане до житла: для нього; до чана: поки чан замовлено або він безкоштовний для цього житла */
create function internal.addon_fits(p_ids jsonb, u public.units, p_hours jsonb) returns boolean language sql stable as $$
  select p_ids = '[]' or p_ids ? u.id::text or exists (select from public.units h where h.business_id = u.business_id and h.mode = 'hour' and p_ids ? h.id::text
    and (exists (select from jsonb_array_elements(coalesce(p_hours, '[]')) y where y ->> 'unit_id' = h.id::text) or (h.guest_free or h.access = 'free') and h.gone_at is null and (h.for_units = '{}' or u.id = any (h.for_units)))) $$;

/* Новий чан сам приєднується до додаткового, де чани відмічено всі */
create function internal.unit_joins() returns trigger language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
begin
  update public.addons a set unit_ids = a.unit_ids || new.id where a.business_id = new.business_id and a.unit_ids <> '{}' and not new.id = any (a.unit_ids)
    and exists (select from public.units u where u.business_id = new.business_id and u.kind = new.kind and u.mode = new.mode and u.id <> new.id and u.gone_at is null)
    and not exists (select from public.units u where u.business_id = new.business_id and u.kind = new.kind and u.mode = new.mode and u.id <> new.id and u.gone_at is null and not u.id = any (a.unit_ids));
  return null;
end $$;
create trigger unit_joins after insert on public.units for each row execute function internal.unit_joins();

drop function internal.meal_open(public.stays, public.addons, text);
drop function internal.meal_plan(public.stays);
create function internal.meal_plan(s public.stays) returns table (id uuid, name text, meal text, serve text, day int, n int, wish text) language sql stable as $$
  with src as (
    select (e ->> 'id')::uuid id, coalesce(t ->> 'name', a.name) name, coalesce(t, internal.addon_json(a)) q, e, e ->> 'wish' wish
      from jsonb_array_elements(coalesce(s.ask -> 'addons', '[]')) e cross join lateral (select s.terms -> 'addons' -> (e ->> 'id') t) a0 left join public.addons a on a.id = (e ->> 'id')::uuid
    union all select (e ->> 'id')::uuid, e ->> 't', e, e, e ->> 'wish' from jsonb_array_elements(coalesce(s.ask -> 'extras', '[]')) e where e ->> 'meal' is not null
    union all select a.id, coalesce(e ->> 't', a.name), jsonb_build_object('meal', coalesce(e ->> 'meal', a.meal), 'serve', coalesce(e ->> 'serve', internal.hm(a.serve))), jsonb_build_object('qty', coalesce((e ->> 'qty')::int, s.guests)), null
      from jsonb_array_elements(internal.pk_parts(nullif(s.terms -> 'pk', 'null')) -> 'addons') e join public.addons a on a.id = (e ->> 'id')::uuid)
  select src.id, min(src.name), src.q ->> 'meal', min(src.q ->> 'serve'), r.day, sum(r.n)::int, string_agg(distinct src.wish, '. ') from src cross join lateral internal.meal_rows(src.q, src.e, s.to_d - s.from_d, s.guests, s.check_in, coalesce(s.late_out, s.check_out)) r where src.q ->> 'meal' is not null group by src.id, src.q ->> 'meal', r.day $$;
create function internal.meal_open(s public.stays, a public.addons, p_tz text) returns table (day int, d date, free int) language sql stable as $$
  select k, s.from_d + k, s.guests - coalesce(m.n, 0) from internal.meal_span(a.meal, s.to_d - s.from_d, a.serve, s.check_in, coalesce(s.late_out, s.check_out)) k left join internal.meal_plan(s) m on m.id = a.id and m.day = k
    where internal.meal_cut(s.from_d + k, internal.addon_json(a)) > now() at time zone p_tz and s.guests > coalesce(m.n, 0) $$;

do $do$ declare f text := 'internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)'; begin
  perform internal.patch(f, 'pw text; need_beds int;', 'pw text; need_beds int; lf jsonb := ''{}'';');
  perform internal.patch(f, $p$select internal.package_json(k) || jsonb_build_object('addons', (select coalesce(jsonb_agg(y.name order by y.created_at, y.id), '[]') from public.addons y where y.id = any (k.addon_ids)))
        into pk from public.packages k where k.id = x and k.business_id = b.id and k.active;$p$, $p$select internal.pk_snap(k) into pk from public.packages k where k.id = x and k.business_id = b.id and k.active and k.kind = 'stay';$p$);
  perform internal.patch(f, $p$v := (pk ->> 'price')::bigint; sum_ := sum_ + v; left_ := coalesce((pk ->> 'hours')::int, 0) * 60;
    lines := lines || jsonb_build_object('t', pk -> 'name', 'n', 1, 'price', v, 'sum', v, 'kind', 'package');
    for e in select y from jsonb_array_elements(pk -> 'addons') y loop lines := lines || jsonb_build_object('t', e, 'n', 1, 'price', 0, 'sum', 0, 'kind', 'included'); end loop;$p$,
    $p$v := internal.pk_worth(pk, n, g, ci, coalesce(late, co)); if pk ->> 'percent' is null then v := (pk ->> 'price')::bigint; else v := round(v * (100 - (pk ->> 'percent')::int) / 100.0)::bigint; end if; sum_ := sum_ + v; lf := internal.pk_min(pk, n);
    lines := lines || jsonb_build_object('t', pk -> 'name', 'n', 1, 'price', v, 'sum', v, 'kind', 'package', 'worth', case when pk ? 'parts' then internal.pk_worth(pk, n, g, ci, coalesce(late, co)) end);
    if jsonb_array_length(coalesce(pk #> '{parts,addons}', '[]')) > 0 then
      for e in select y from jsonb_array_elements(pk #> '{parts,addons}') y loop m := internal.pk_times(e, n, g, ci, coalesce(late, co)); lines := lines || jsonb_build_object('t', e -> 't', 'n', m, 'price', 0, 'sum', 0, 'kind', 'included', 'piece', e -> 'piece', 'meal', e -> 'meal'); end loop;
    else for e in select y from jsonb_array_elements(pk -> 'addons') y loop lines := lines || jsonb_build_object('t', e, 'n', 1, 'price', 0, 'sum', 0, 'kind', 'included'); end loop; end if;$p$);
  perform internal.patch(f, $p$if q is null or not (q -> 'unit_ids' = '[]' or q -> 'unit_ids' ? u.id::text) then perform internal.fail('ADDON_UNFIT'); end if;$p$,
    $p$continue when s.terms -> 'addons' ? (e ->> 'id') and same and not internal.addon_fits(q -> 'unit_ids', u, p -> 'hours');               -- прибрали чан: з ним іде й те, що було до нього
    if q is null or not internal.addon_fits(q -> 'unit_ids', u, p -> 'hours') then perform internal.fail('ADDON_UNFIT'); end if;$p$);
  perform internal.patch(f, $p$m := least(m, g) * (select count(*)::int from internal.meal_days(q ->> 'meal', n, e -> 'days')); ads := ads || jsonb_build_object(e ->> 'id', q);$p$,
    $p$if p_public and why is null and exists (select from internal.meal_rows(q, e, n, g, ci, coalesce(late, co)) z where internal.meal_cut(d0 + z.day, q) <= now() at time zone tz_ and z.n > coalesce((select sum(o.n) from internal.meal_plan(s) o where o.id = (e ->> 'id')::uuid and s.from_d + o.day = d0 + z.day), 0)) then why := 'MEAL_LATE'; hint := q ->> 'name'; end if;
      m := (select coalesce(sum(z.n), 0)::int from internal.meal_rows(q, e, n, g, ci, coalesce(late, co)) z); ads := ads || jsonb_build_object(e ->> 'id', q);$p$);
  perform internal.patch(f, $p$'price', q -> 'price', 'sum', v, 'kind', 'addon');$p$, $p$'price', q -> 'price', 'sum', v, 'kind', 'addon', 'id', q -> 'id', 'per', q -> 'per', 'piece', q -> 'piece', 'meal', q -> 'meal', 'tied', q -> 'unit_ids');$p$);
  perform internal.patch(f, $p$inc := case when pk ->> 'hour_unit_id' = h.id::text then least(left_, mins) else 0 end; left_ := left_ - inc;$p$, $p$left_ := coalesce((lf ->> h.id::text)::int, 0); inc := least(left_, mins); if left_ > 0 then lf := lf || jsonb_build_object(h.id::text, left_ - inc); end if;$p$);
  perform internal.patch(f, $p$'package_min_left', left_,$p$, $p$'package_min_left', coalesce((lf ->> (pk ->> 'hour_unit_id'))::int, 0), 'package_left', lf,$p$);
end $do$;
drop function internal.meal_days(text, int, jsonb);

-- ---------- замовлення під час проживання ----------
/* Після зміни дат, гостей чи годин: їжа лише в дні, що лишилися, привʼязане до чана зникає разом із чаном */
create function internal.extras_fit(i jsonb, u public.units, p_in time, p_out time) returns jsonb language sql stable as $$
  select case when jsonb_array_length(coalesce(i -> 'extras', '[]')) = 0 then i else jsonb_set(i, '{extras}', (select coalesce(jsonb_agg(case when e ->> 'meal' is null then e else e || jsonb_build_object('n', q.n, 'sum', q.n * (e ->> 'price')::bigint) end order by o), '[]')
    from jsonb_array_elements(i -> 'extras') with ordinality x(e, o) left join public.addons a on a.id = (e ->> 'id')::uuid
      cross join lateral (select case when e ->> 'meal' is null then 1 else (select coalesce(sum(z.n), 0) from internal.meal_rows(e, e, (i ->> 'to')::date - (i ->> 'from')::date, (i ->> 'guests')::int, p_in, p_out) z) end n) q
    where q.n > 0 and (a.id is null or a.unit_ids = '{}' or internal.addon_fits(to_jsonb(a.unit_ids), u, i -> 'hours')))) end $$;
/* Що зникло з бронювання: «Сніданок: 2 порції», «Чан, 5 січня о 18:00». Гостю й закладу, щоб ніщо не губилося мовчки */
create function internal.stay_lost(s public.stays, i jsonb, c jsonb) returns text language sql stable as $$
  select string_agg(t, '; ' order by k, t) from (
    select 1 k, (h ->> 'name') || case when h -> 'whole' = 'true' then '' else ', ' || internal.day_ua((h ->> 'local_start')::timestamp::date) || ' о ' || substr(h ->> 'local_start', 12, 5) end t
      from jsonb_array_elements(coalesce(s.hours, '[]')) h where not exists (select from jsonb_array_elements(c #> '{_,hours}') y where y ->> 'unit_id' = h ->> 'unit_id' and y ->> 'start' = h ->> 'start')
    union all
    select 2, q.name || ': ' || q.n || ' ' || internal.plural(q.n, 'порція', 'порції', 'порцій') from (
      select a.name, sum(a.n) - coalesce((select sum(z.n) from internal.meal_plan(jsonb_populate_record(s, jsonb_build_object('ask', i, 'terms', c #> '{_,terms}', 'from_d', c -> 'from', 'to_d', c -> 'to', 'guests', c -> 'guests', 'check_in', c -> 'check_in', 'check_out', c -> 'check_out', 'late_out', c -> 'late_out'))) z where z.id = a.id), 0) n
        from internal.meal_plan(s) a group by a.id, a.name) q where q.n > 0
    union all
    select 3, coalesce(e ->> 't', s.terms #>> array['addons', e ->> 'id', 'name']) from (select e from jsonb_array_elements(coalesce(s.ask -> 'addons', '[]')) e union all select e from jsonb_array_elements(coalesce(s.ask -> 'extras', '[]')) e) z(e)
      where coalesce(e ->> 'meal', s.terms #>> array['addons', e ->> 'id', 'meal']) is null and not (coalesce(c #> '{_,terms,addons}', '{}') ? (e ->> 'id')) and not exists (select from jsonb_array_elements(coalesce(i -> 'extras', '[]')) y where y ->> 'id' = e ->> 'id')) w $$;

do $do$ declare f text; begin
  f := 'internal.more_calc(public.visits, public.stays, public.businesses, jsonb, uuid)';
  perform internal.patch(f, $p$if a.id is null or not (a.unit_ids = '{}' or u.id = any (a.unit_ids)) then$p$, $p$if a.id is null or not internal.addon_fits(to_jsonb(a.unit_ids), u, s.hours) then$p$);
  perform internal.patch(f, $p$select min(o.free) into m from internal.meal_open(s, a, tz_) o where dd @> to_jsonb(o.day);
      if m is null or exists$p$, $p$-- «Скільки ще можна» рахуємо для дня, де місця найменше; by: порції на кожен день окремо
      select min(o.free - coalesce((p -> 'by' ->> o.day::text)::int, n)) + n into m from internal.meal_open(s, a, tz_) o where dd @> to_jsonb(o.day);
      if m is null or exists$p$);
  perform internal.patch(f, $p$m := n * case when a.per = 'meal' then jsonb_array_length(dd) else internal.addon_times(s, a.per, tz_) end;$p$,
    $p$m := case when a.per = 'meal' then (select coalesce(sum(coalesce((p -> 'by' ->> y)::int, n)), 0)::int from jsonb_array_elements_text(dd) y) else n * internal.addon_times(s, a.per, tz_) end; x := internal.days_in(p) - 'days';$p$);
  perform internal.patch(f, $p$'sum', m * a.price));
    ttl :=$p$, $p$'sum', m * a.price, 'by', x -> 'by', 'wish', x -> 'wish'));
    ttl :=$p$);
  perform internal.patch(f, $p$then jsonb_build_object('days', dd) else '{}' end;
    c :=$p$, $p$then jsonb_build_object('days', dd) else '{}' end || x; if x ->> 'wish' is not null then ttl := ttl || '. Побажання: ' || (x ->> 'wish'); end if;
    c :=$p$);

  f := 'public.stay_more(uuid, text)';
  perform internal.patch(f, $p$and a.active and (a.unit_ids = '{}' or u.id = any (a.unit_ids))) else '[]' end,$p$, $p$and a.active and internal.addon_fits(to_jsonb(a.unit_ids), u, s.hours)) else '[]' end,
    'taken', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', h -> 'unit_id', 'start', left(h ->> 'local_start', 16), 'duration_min', h -> 'dur', 'whole', coalesce(h -> 'whole', 'false'))), '[]') from jsonb_array_elements(s.hours) h),$p$);
  perform internal.patch(f, $p$'packed', internal.addon_packed(s, a.id))$p$, $p$'packed', internal.addon_packed(s, a.id), 'note', a.note, 'cut_days', a.cut_days, 'cut_time', internal.hm(a.cut_time), 'used', case when a.per = 'meal' then coalesce((select sum(o.n) from internal.meal_plan(s) o where o.id = a.id), 0) else internal.addon_used(s, a.id) end)$p$);
  perform internal.patch(f, $p$'from', s.from_d, 'to', s.to_d,$p$, $p$'kind', u.kind, 'from', s.from_d, 'to', s.to_d,$p$);

  f := 'public.stay_change(uuid, jsonb, text, integer, bigint)';
  perform internal.patch(f, 'f bigint; nf bigint;', 'f bigint; nf bigint; lost text;');
  perform internal.patch(f, $p$old := internal.visit_resources(v.id);$p$, $p$i := internal.extras_fit(i, (select u from public.units u where u.id = (i ->> 'unit_id')::uuid), s.check_in, s.check_out); old := internal.visit_resources(v.id);$p$);
  perform internal.patch(f, $p$f := v.total + v.discount + v.covered; nf :=$p$, $p$if i ? 'addons' then i := i || jsonb_build_object('addons', (select coalesce(jsonb_agg(y), '[]') from jsonb_array_elements(i -> 'addons') y where c #> '{_,terms,addons}' ? (y ->> 'id'))); end if;
  if who = 'client' or i ->> 'from' <> s.from_d::text or i ->> 'to' <> s.to_d::text then lost := internal.stay_lost(s, i, c); end if; f := v.total + v.discount + v.covered; nf :=$p$);
  perform internal.patch(f, $p$return case who when 'staff' then public.app_visit(v.id) else internal.visit_json(v.id) end;
end$p$, $p$if lost is not null then perform internal.tell_kind(v.business_id, 'visit', null, s.unit_id, 'edit', 'Після зміни бронювання прибрано: ' || (select name from public.units where id = s.unit_id), left(lost, 300) || '. ' || v.client_name, 'visit:' || v.id); end if;
  return case who when 'staff' then public.app_visit(v.id) else internal.visit_json(v.id) end;
end$p$);
  f := 'public.stay_quote(uuid, jsonb)';
  perform internal.patch(f, $p$c := internal.stay_calc(b, i, pub, s);
  return internal.stay_hinted(b, i, c, pub, s.visit_id, 3);$p$, $p$if s.visit_id is not null then i := internal.extras_fit(i, (select u from public.units u where u.id = (i ->> 'unit_id')::uuid), s.check_in, s.check_out); end if;
  c := internal.stay_calc(b, i, pub, s);
  return internal.stay_hinted(b, i, c, pub, s.visit_id, 3) || case when s.visit_id is not null then jsonb_build_object('lost', internal.stay_lost(s, i, c)) else '{}' end;$p$);

  f := 'public.save_addon(uuid, jsonb)';
  perform internal.patch(f, $p$case a.meal when 'lunch' then '13:00' when 'dinner' then '19:00' else '09:00' end::time)$p$, $p$case a.meal when 'lunch' then '13:00' when 'dinner' then '19:00' when 'own' then '16:00' else '09:00' end::time)$p$);
  perform internal.patch(f, $p$not in ('breakfast', 'lunch', 'dinner')$p$, $p$not in ('breakfast', 'lunch', 'dinner', 'own')$p$);
  perform internal.patch(f, $p$if a.name is null or a.price is null$p$, $p$a.note := internal.jtext(p, 'note', 300, a.note); if p ? 'cut_time' then a.cut_time := internal.jtime(p, 'cut_time', null); a.cut_days := coalesce(internal.jint(p, 'cut_days', 0, 14, 0), 0); end if; if a.per <> 'meal' or a.cut_time is null then a.cut_time := null; a.cut_days := null; end if;
  if a.name is null or a.price is null$p$);
  perform internal.patch(f, $p$max_qty, unit_ids, active) values$p$, $p$max_qty, unit_ids, active, note, cut_days, cut_time) values$p$);
  perform internal.patch(f, $p$a.max_qty, a.unit_ids, a.active)$p$, $p$a.max_qty, a.unit_ids, a.active, a.note, a.cut_days, a.cut_time)$p$);
  perform internal.patch(f, $p$active = excluded.active where addons$p$, $p$active = excluded.active, note = excluded.note, cut_days = excluded.cut_days, cut_time = excluded.cut_time where addons$p$);
end $do$;

/* kind stay: до проживання, unit_ids = житло; hour: на години, unit_ids = що здають погодинно, main_hours = скільки годин головного.
   parts: {hours: [{id, hours, per}], addons: [{id, qty}]}. Старий застосунок надсилає addon_ids, hour_unit_id, hours: теж приймаємо */
create or replace function public.save_package(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare k public.packages; x uuid; e jsonb; hs jsonb := '[]'; ad jsonb := '[]'; r jsonb; a public.addons;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p); x := internal.own_id(p);
  select * into k from public.packages where id = x and business_id = p_business_id;
  if k.id is null and internal.juuid(p, 'id') is not null then perform internal.fail('NOT_FOUND', 'package'); end if;
  if k.id is null and (select count(*) from public.packages where business_id = p_business_id) >= 100 then perform internal.fail('LIMIT_REACHED', 'packages'); end if;
  k.name := internal.jtext(p, 'name', 80, k.name); k.text := internal.jtext(p, 'text', 600, k.text); k.price := internal.jint(p, 'price', 0, 10000000, k.price); k.min_nights := coalesce(internal.jint(p, 'min_nights', 1, 90, coalesce(k.min_nights, 1)), 1);
  k.kind := coalesce(internal.jtext(p, 'kind', 10, k.kind), 'stay'); if k.kind not in ('stay', 'hour') then perform internal.fail('BAD_INPUT', 'kind'); end if;
  if p ? 'percent' then k.percent := internal.jint(p, 'percent', 1, 90, null); end if; if k.percent is not null then k.price := coalesce(k.price, 0); end if;
  k.main_hours := case when k.kind = 'hour' then coalesce(internal.jint(p, 'main_hours', 1, 24, k.main_hours), 1) end;
  k.unit_ids := internal.unit_ids(p_business_id, p, k.unit_ids); k.active := internal.jbool(p, 'active', coalesce(k.active, true));
  if nullif(p -> 'parts', 'null') is not null then
    r := p -> 'parts'; if jsonb_typeof(r) <> 'object' or jsonb_typeof(coalesce(r -> 'hours', '[]')) <> 'array' or jsonb_typeof(coalesce(r -> 'addons', '[]')) <> 'array' or jsonb_array_length(coalesce(r -> 'hours', '[]')) > 20 or jsonb_array_length(coalesce(r -> 'addons', '[]')) > 100 then perform internal.fail('BAD_INPUT', 'parts'); end if;
  elsif p ?| array['addon_ids', 'hour_unit_id', 'hours'] or k.parts is null then
    k.addon_ids := coalesce(internal.jids(p, 'addon_ids', 100), k.addon_ids, '{}'); if p ? 'hour_unit_id' then k.hour_unit_id := internal.juuid(p, 'hour_unit_id'); end if; k.hours := internal.jint(p, 'hours', 1, 24, k.hours); if k.hour_unit_id is null then k.hours := null; end if;
    if k.hour_unit_id is not null and k.hours is null then perform internal.fail('BAD_INPUT', 'package'); end if;
    r := internal.pk_parts(jsonb_build_object('addon_ids', k.addon_ids, 'hour_unit_id', k.hour_unit_id, 'hours', k.hours));
  else r := k.parts; end if;
  for e in select y from jsonb_array_elements(coalesce(r -> 'hours', '[]')) y loop
    perform internal.need_object(e); x := internal.juuid(e, 'id');
    if x is null or not exists (select from public.units u where u.id = x and u.business_id = p_business_id and u.mode = 'hour' and u.gone_at is null) then perform internal.fail('UNKNOWN_UNIT', 'hour_unit_id'); end if;
    if x = any (k.unit_ids) or exists (select from jsonb_array_elements(hs) y where y ->> 'id' = x::text) then perform internal.fail('BAD_INPUT', 'parts.hours'); end if;
    hs := hs || (jsonb_build_object('id', x, 'hours', coalesce(internal.jint(e, 'hours', 1, 24, null), 1)) || case when k.kind = 'stay' and e ->> 'per' = 'night' then '{"per": "night"}' else '{}' end::jsonb);
  end loop;
  for e in select y from jsonb_array_elements(coalesce(r -> 'addons', '[]')) y loop
    perform internal.need_object(e); select * into a from public.addons where id = internal.juuid(e, 'id') and business_id = p_business_id;
    if a.id is null or k.kind = 'hour' and a.per not in ('once', 'guest') or exists (select from jsonb_array_elements(ad) y where y ->> 'id' = a.id::text) then perform internal.fail('ADDON_UNFIT'); end if;
    ad := ad || (jsonb_build_object('id', a.id) || case when internal.jint(e, 'qty', 1, 999, null) is null then '{}' else jsonb_build_object('qty', internal.jint(e, 'qty', 1, 999, null)) end);
  end loop;
  if k.name is null or k.price is null or k.kind = 'hour' and exists (select from public.units u where u.id = any (k.unit_ids) and u.mode <> 'hour') then perform internal.fail('BAD_INPUT', 'package'); end if;
  k.parts := jsonb_build_object('hours', hs, 'addons', ad); k.addon_ids := array(select (y ->> 'id')::uuid from jsonb_array_elements(ad) y); k.hour_unit_id := (hs #>> '{0,id}')::uuid; k.hours := (hs #>> '{0,hours}')::int; x := internal.own_id(p);
  insert into public.packages (id, business_id, name, text, unit_ids, min_nights, addon_ids, hour_unit_id, hours, price, active, kind, parts, percent, main_hours) values (coalesce(k.id, x, gen_random_uuid()), p_business_id, k.name, k.text, k.unit_ids, k.min_nights, k.addon_ids, k.hour_unit_id, k.hours, k.price, k.active, k.kind, k.parts, k.percent, k.main_hours)
    on conflict (id) do update set name = excluded.name, text = excluded.text, unit_ids = excluded.unit_ids, min_nights = excluded.min_nights, addon_ids = excluded.addon_ids, hour_unit_id = excluded.hour_unit_id, hours = excluded.hours, price = excluded.price, active = excluded.active, kind = excluded.kind, parts = excluded.parts, percent = excluded.percent, main_hours = excluded.main_hours
      where packages.business_id = p_business_id returning id into x;
  if not found then perform internal.fail('BAD_INPUT', 'new_id'); end if;
  return jsonb_build_object('id', x);
end $$;
do $do$ begin
  perform internal.patch('internal.drop_row(text, uuid)', $p$then update public.packages set addon_ids = array_remove(addon_ids, p_id) where business_id = b and p_id = any (addon_ids); end if;$p$,
    $p$then update public.packages set addon_ids = array_remove(addon_ids, p_id), parts = case when parts is null then null else jsonb_set(parts, '{addons}', (select coalesce(jsonb_agg(y), '[]') from jsonb_array_elements(parts -> 'addons') y where y ->> 'id' <> p_id::text)) end where business_id = b and p_id = any (addon_ids); end if;$p$);
  perform internal.patch('internal.drop_mode(uuid)', 'where hour_unit_id = u.id;', $p$where hour_unit_id = u.id or parts -> 'hours' @> jsonb_build_array(jsonb_build_object('id', u.id));$p$);
end $do$;

-- ---------- погодинна оренда: додаткове й пакети ----------
alter table public.visit_items add column if not exists extras jsonb;
/* Що можна взяти до погодинного обʼєкта: поштучне або «з гостя». Ціна й назва на цю мить лишаються в записі */
create function internal.hour_extras(u public.units, p jsonb, p_people int, p_public boolean) returns jsonb language plpgsql stable as $$
declare e jsonb; a public.addons; q int; m int; r jsonb := '[]';
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 30 then perform internal.fail('BAD_INPUT', 'extras'); end if;
  for e in select y from jsonb_array_elements(p) y loop
    perform internal.need_object(e); select * into a from public.addons where id = internal.juuid(e, 'id') and business_id = u.business_id and (active or not p_public); q := coalesce(internal.jint(e, 'qty', 1, 999, 1), 1);
    if a.id is null or a.per not in ('once', 'guest') or not (a.unit_ids = '{}' or u.id = any (a.unit_ids)) or exists (select from jsonb_array_elements(r) y where y ->> 'id' = a.id::text) then perform internal.fail('ADDON_UNFIT'); end if;
    if q > a.max_qty then perform internal.fail('ADDON_MAX', a.max_qty::text); end if; m := q * case when a.per = 'guest' then greatest(p_people, 1) else 1 end;
    r := r || jsonb_build_object('id', a.id, 't', a.name, 'icon', a.icon, 'piece', a.piece, 'qty', q, 'n', m, 'price', a.price, 'sum', m * a.price, 'kind', 'addon');
  end loop;
  return r;
end $$;
do $do$ begin
  perform internal.patch('internal.clean_items(jsonb)', $p$'beds', nullif((e ->> 'beds')::int, 0),$p$, $p$'beds', nullif((e ->> 'beds')::int, 0), 'extras', case when jsonb_typeof(e -> 'extras') = 'array' and e -> 'extras' <> '[]' then e -> 'extras' end, 'package_id', (e ->> 'package_id')::uuid,$p$);
  perform internal.patch('internal.prep(uuid, uuid, jsonb, boolean, tstzrange)', 'nights boolean; n int; k int;', 'nights boolean; n int; k int; xs jsonb; pk public.packages; pj jsonb; mn int;');
  perform internal.patch('internal.prep(uuid, uuid, jsonb, boolean, tstzrange)', 'select * into u from public.units where id = w.id;', 'select * into u from public.units where id = w.id; n := 1;');
  perform internal.patch('internal.prep(uuid, uuid, jsonb, boolean, tstzrange)', $p$jsonb_build_object('tz', tz_, 'p', case$p$, $p$jsonb_build_object('u', u.id, 'tz', tz_, 'p', case$p$);
  perform internal.patch('internal.prep(uuid, uuid, jsonb, boolean, tstzrange)', $p$and (s.unit_ids <> '{}' or not nights))))) || '{"rated": true}';$p$, $p$and (s.unit_ids <> '{}' or not nights))))) || '{"rated": true}';
    if w.j ? 'extras' then
      xs := internal.hour_extras(u, w.j -> 'extras', n, p_public); r := jsonb_set(jsonb_set(r, array['items', w.k::text, 'extras'], xs), array['items', w.k::text, 'rates', 'fix'], to_jsonb(u.cleaning + (select coalesce(sum((y ->> 'sum')::bigint), 0) from jsonb_array_elements(xs) y)));
    end if;
    if w.j ? 'package_id' then
      select * into pk from public.packages where id = (w.j ->> 'package_id')::uuid and business_id = p_business and kind = 'hour' and (active or not p_public) and (unit_ids = '{}' or u.id = any (unit_ids)); mn := coalesce((w.j ->> 'duration_min')::int, u.min_hours * 60);
      if pk.id is null or r ? 'pk' or u.shared and u.ticket = 'day' then perform internal.fail('PACKAGE_UNFIT'); end if; if mn < pk.main_hours * 60 then perform internal.fail('PACKAGE_HOURS', pk.main_hours::text); end if;
      pj := internal.pk_snap(pk);
      r := r || jsonb_build_object('pk', jsonb_build_object('i', w.k, 'id', pk.id, 't', pk.name, 'price', case when pk.percent is null then pk.price end, 'percent', pk.percent, 'main', pk.main_hours * 60, 'min', internal.pk_min(pj, 1), 'incl', (select coalesce(sum(internal.pk_times(e, 1, n, null, null) * (e ->> 'price')::bigint), 0) from jsonb_array_elements(pj #> '{parts,addons}') e),
        'list', (select coalesce(jsonb_agg(jsonb_build_object('id', e -> 'id', 't', e -> 't', 'piece', e -> 'piece', 'n', internal.pk_times(e, 1, n, null, null), 'price', 0, 'sum', 0, 'kind', 'included')), '[]') from jsonb_array_elements(pj #> '{parts,addons}') e)));
    end if;$p$);
end $do$;
create or replace function internal.rate_plan(p_spec jsonb, p_plan internal.plan) returns internal.plan language plpgsql immutable as $$
declare i int; j int; t jsonb; d date; p bigint; s jsonb; pk jsonb; tot bigint; raw bigint; dur int; cov bigint; worth bigint; v bigint; m int;
begin
  if not p_plan.ok then return p_plan; end if;
  for i in 0 .. jsonb_array_length(p_plan.items) - 1 loop
    if p_spec -> 'items' -> i ? 'people' then p_plan.items := jsonb_set(p_plan.items, array[i::text], (p_plan.items -> i) || jsonb_build_object('people', p_spec -> 'items' -> i -> 'people', 'beds', p_spec -> 'items' -> i -> 'beds')); end if;
    if p_spec -> 'items' -> i ? 'extras' then p_plan.items := jsonb_set(p_plan.items, array[i::text, 'extras'], p_spec -> 'items' -> i -> 'extras'); end if;
    t := p_spec -> 'items' -> i -> 'rates'; continue when t is null; s := null;
    d := ((p_plan.items -> i ->> 'start')::timestamptz at time zone (t ->> 'tz'))::date;
    p := case when extract(isodow from d) in (6, 7) then coalesce((t ->> 'we')::bigint, (t ->> 'p')::bigint) else (t ->> 'p')::bigint end;
    select e into s from jsonb_array_elements(t -> 's') with ordinality q(e, o) where d between (e ->> 'f')::date and (e ->> 't')::date order by o limit 1;
    if s is not null then p := coalesce((s ->> 'p')::bigint, round(p * (100 + (s ->> 'pc')::int) / 100.0)::bigint); end if;
    p_plan.items := jsonb_set(p_plan.items, array[i::text, 'price'], to_jsonb(round(p * coalesce((t ->> 'n')::int, 1) * case when t -> 'day' = 'true' then 1 else (p_plan.items -> i ->> 'dur')::int / 60.0 end)::bigint + (t ->> 'fix')::bigint + coalesce((t ->> 'bed')::bigint, 0)));
  end loop;
  -- Пакет: години головного й того, що входить, замінює ціна пакета. Довше за пакет: решта за звичайною ціною
  pk := p_spec -> 'pk'; if pk is null then return p_plan; end if;
  i := (pk ->> 'i')::int; worth := (pk ->> 'incl')::bigint;
  for j in 0 .. jsonb_array_length(p_plan.items) - 1 loop
    t := p_spec -> 'items' -> j -> 'rates'; m := case when j = i then (pk ->> 'main')::int else (pk -> 'min' ->> (t ->> 'u'))::int end; continue when t is null or m is null;
    tot := (p_plan.items -> j ->> 'price')::bigint; raw := tot - (t ->> 'fix')::bigint - coalesce((t ->> 'bed')::bigint, 0); dur := (p_plan.items -> j ->> 'dur')::int; cov := round(raw * least(dur, m) / dur::numeric)::bigint; worth := worth + cov;
    p_plan.items := jsonb_set(p_plan.items, array[j::text, 'price'], to_jsonb(tot - cov));
  end loop;
  v := case when pk ->> 'percent' is null then (pk ->> 'price')::bigint else round(worth * (100 - (pk ->> 'percent')::int) / 100.0)::bigint end;
  p_plan.items := jsonb_set(jsonb_set(p_plan.items, array[i::text, 'price'], to_jsonb((p_plan.items -> i ->> 'price')::bigint + v)), array[i::text, 'extras'], jsonb_build_array(jsonb_build_object('pk', pk -> 'id', 't', pk -> 't', 'n', 1, 'price', v, 'sum', v, 'kind', 'package', 'worth', worth, 'main', pk -> 'main')) || (pk -> 'list') || coalesce(p_plan.items -> i -> 'extras', '[]'));
  return p_plan;
end $$;
do $do$ begin
  perform internal.patch('internal.store_visit(uuid, jsonb, internal.plan)', 'plan, segments, people, beds)', 'plan, segments, people, beds, extras)');
  perform internal.patch('internal.store_visit(uuid, jsonb, internal.plan)', $p$coalesce((e ->> 'beds')::int, 0)$p$, $p$coalesce((e ->> 'beds')::int, 0), nullif(e -> 'extras', 'null')$p$);
  perform internal.patch('internal.visit_core(uuid)', $p$'beds', i.beds,$p$, $p$'beds', i.beds, 'extras', i.extras,$p$);
  -- «Будь-хто» й час уручну: спершу той, хто тоді працює, і лише потім той, у кого перерва чи вихідний
  perform internal.patch('internal.book(uuid, uuid, jsonb, jsonb, timestamptz[], text, boolean, boolean, bigint, text, text, boolean)', $p$pl := internal.plan(spec, ctx.open, ctx.busy, p_free_hours, st);$p$, $p$pl := internal.plan(spec, ctx.open, ctx.busy, false, st); if not pl.ok and p_free_hours then pl := internal.plan(spec, ctx.open, ctx.busy, true, st); end if;$p$);
  -- «За скільки годин можна записатися» стосується гостей, а не команди
  perform internal.patch('public.get_free_slots(uuid, jsonb, date, date, uuid, uuid, text)', $p$a := greatest(p_from::timestamp$p$, $p$if p_token is null and not internal.from_client(p_business_id) then spec := spec || jsonb_build_object('items', (select jsonb_agg(x || '{"notice": 0}' order by q.n) from jsonb_array_elements(spec -> 'items') with ordinality q(x, n))); end if;
  a := greatest(p_from::timestamp$p$);
end $do$;

-- ---------- фото послуги ----------
alter table public.services add column if not exists photo text;

-- ---------- «Подано» ----------
create table internal.served (visit_id uuid not null references public.visits on delete cascade, addon_id uuid not null, d date not null, at timestamptz not null default now(), by_user uuid, primary key (visit_id, addon_id, d));
create or replace function public.meals_plan(p_business_id uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist,staff}');
  if p_from is null or p_to is null or p_to - p_from not between 0 and 31 then perform internal.fail('BAD_INPUT', 'range: up to 31 days'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('d', q.d, 'id', q.id, 'meal', q.meal, 'name', q.name, 'serve', q.serve, 'n', q.n, 'left', q.l, 'list', q.list) order by q.d, q.serve, q.name), '[]') from (
    select s.from_d + m.day d, m.id, m.meal, m.name, m.serve, sum(m.n) n, coalesce(sum(m.n) filter (where z.visit_id is null), 0) l,
        jsonb_agg(jsonb_build_object('visit_id', v.id, 'unit', u.name, 'client', v.client_name, 'n', m.n, 'kids', s.kids, 'wish', m.wish, 'done', z.visit_id is not null) order by z.visit_id is not null, u.sort, u.name) list
      from public.stays s join public.visits v on v.id = s.visit_id join public.units u on u.id = s.unit_id cross join lateral internal.meal_plan(s) m left join internal.served z on z.visit_id = v.id and z.addon_id = m.id and z.d = s.from_d + m.day
      where v.business_id = p_business_id and v.status in ('confirmed', 'completed') and v.pay_until is null and s.from_d <= p_to and s.to_d >= p_from and s.from_d + m.day between p_from and p_to
      group by 1, 2, 3, 4, 5) q);
end $$;
create function public.meal_served(p_visit_id uuid, p_addon_id uuid, p_d date, p_on boolean default true) returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare v public.visits; s public.stays;
begin
  select * into v from public.visits where id = p_visit_id; if v.id is null or not internal.has_role(v.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  select * into s from public.stays where visit_id = v.id; if s.visit_id is null or not exists (select from internal.meal_plan(s) m where m.id = p_addon_id and s.from_d + m.day = p_d) then perform internal.fail('NOT_FOUND', 'meal'); end if;
  if p_on then insert into internal.served (visit_id, addon_id, d, by_user) values (v.id, p_addon_id, p_d, internal.uid()) on conflict do nothing; else delete from internal.served where visit_id = v.id and addon_id = p_addon_id and d = p_d; end if;
  return public.meals_plan(v.business_id, p_d, p_d);
end $$;

-- ---------- заняття, що випадають із графіка ----------
-- held: true = онлайн на заняття вже не записують, бо цей час закрили; false = власник вирішив лишити його як є
alter table public.class_sessions add column if not exists held boolean;
create function internal.class_out(l public.locations, p_resources uuid[], p_day date default null) returns uuid[] language plpgsql stable as $$
declare tz_ text := internal.loc_tz(l); x uuid; r uuid[] := '{}'; m uuid[]; a timestamptz := now(); z timestamptz := 'infinity'; e timestamptz; op tstzmultirange;
begin
  if p_day is not null then a := greatest(a, p_day::timestamp at time zone tz_); z := (p_day + 1)::timestamp at time zone tz_; end if;
  foreach x in array p_resources loop
    continue when not exists (select from public.resources where id = x and kind = 'staff');
    select max(upper(al.core)) into e from public.allocations al where al.resource_id = x and al.class_session_id is not null and al.active and lower(al.core) >= a and lower(al.core) < z; continue when e is null;
    op := internal.open_hours(x, l.id, tz_, a, e);
    select array_agg(distinct al.class_session_id) into m from public.allocations al where al.resource_id = x and al.class_session_id is not null and al.active and lower(al.core) >= a and lower(al.core) < z
      and (not op @> al.core or exists (select from public.timeoffs t where t.resource_id = x and t.active and t.during && al.core));
    r := r || coalesce(m, '{}');
  end loop;
  return (select coalesce(array_agg(distinct q), '{}') from unnest(r) q);
end $$;
-- Що було не за графіком раніше, не чіпаємо: власник сам так поставив. Нове закриваємо для запису онлайн і показуємо власникові
create function internal.class_hold(l public.locations, p_resources uuid[], p_before uuid[], p_day date default null) returns jsonb language plpgsql as $$
declare n uuid[] := internal.class_out(l, p_resources, p_day); f uuid[]; tz_ text := internal.loc_tz(l);
begin
  select coalesce(array_agg(x), '{}') into f from unnest(n) x where x <> all (p_before);
  update public.class_sessions set held = true where id = any (f);
  update public.class_sessions s set held = null where s.held and s.business_id = l.business_id and s.id <> all (n) and s.starts_at > now() and (p_day is null or (s.starts_at at time zone tz_)::date = p_day)
    and exists (select from public.allocations a where a.class_session_id = s.id and a.active and a.resource_id = any (p_resources));
  return (select coalesce(jsonb_agg(jsonb_build_object('session_id', s.id, 'local_start', internal.local(s.starts_at, tz_), 'name', coalesce(k.name, v.name), 'taken', s.seats_taken, 'course', k.kind = 'course') order by s.starts_at), '[]')
    from public.class_sessions s join public.services v on v.id = s.service_id left join public.class_plans k on k.id = s.plan_id where s.id = any (f) and s.status = 'active');
end $$;
-- Власник лишає заняття як є: онлайн-запис на нього знову відкрито
create function public.class_keep(p_session_ids uuid[]) returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare n int;
begin
  if cardinality(coalesce(p_session_ids, '{}')) not between 1 and 500 or exists (select from unnest(p_session_ids) x left join public.class_sessions s on s.id = x where s.id is null or not internal.has_role(s.business_id, '{owner,admin,receptionist}')) then perform internal.fail('NOT_FOUND', 'session'); end if;
  update public.class_sessions set held = false where id = any (p_session_ids) and status = 'active'; get diagnostics n = row_count; return jsonb_build_object('kept', n);
end $$;
do $do$ declare f text; begin
  f := 'public.save_hours(uuid, uuid, jsonb)';
  perform internal.patch(f, 'd text;', 'd text; bf uuid[];'); perform internal.patch(f, $p$delete from public.working_hours$p$, $p$bf := internal.class_out(l, ids);
  delete from public.working_hours$p$); perform internal.patch(f, $p$internal.conflicts(l, ids))$p$, $p$internal.conflicts(l, ids), 'classes', internal.class_hold(l, ids, bf))$p$);
  f := 'public.save_cycle(uuid, uuid, jsonb)';
  perform internal.patch(f, 'd date;', 'd date; bf uuid[];'); perform internal.patch(f, $p$update public.resources set cycle$p$, $p$bf := internal.class_out(l, ids);
  update public.resources set cycle$p$); perform internal.patch(f, $p$internal.conflicts(l, ids))$p$, $p$internal.conflicts(l, ids), 'classes', internal.class_hold(l, ids, bf))$p$);
  f := 'public.save_exception(uuid, jsonb)';
  perform internal.patch(f, 'iv jsonb;', 'iv jsonb; bf uuid[];'); perform internal.patch(f, $p$if p -> 'id' <> 'null' then$p$, $p$bf := internal.class_out(l, ids, d);
  if p -> 'id' <> 'null' then$p$); perform internal.patch(f, $p$internal.conflicts(l, ids, d))$p$, $p$internal.conflicts(l, ids, d), 'classes', internal.class_hold(l, ids, bf, d))$p$);
  perform internal.patch(f, $p$and resource_id is not distinct from res;
  end if;$p$, $p$and resource_id is not distinct from res;
    if old.on_date <> d then perform internal.class_hold(l, ids, internal.class_out(l, ids, old.on_date), old.on_date); end if;
  end if;$p$);
  f := 'public.delete_exception(bigint)';
  perform internal.patch(f, 'l public.locations;', 'l public.locations; bf uuid[];'); perform internal.patch(f, $p$delete from public.hours_exceptions$p$, $p$select * into l from public.locations where id = x.location_id; bf := internal.class_out(l, ids, x.on_date);
  delete from public.hours_exceptions$p$); perform internal.patch(f, $p$internal.conflicts(l, ids, x.on_date))$p$, $p$internal.conflicts(l, ids, x.on_date), 'classes', internal.class_hold(l, ids, bf, x.on_date))$p$);
  f := 'public.add_timeoff(uuid, timestamp with time zone, timestamp with time zone, alloc_kind, text)';
  perform internal.patch(f, 'w tstzrange;', 'w tstzrange; l public.locations; bf uuid[];'); perform internal.patch(f, $p$with t as (insert$p$, $p$l := internal.main_location(r.business_id); bf := internal.class_out(l, occ);
  with t as (insert$p$); perform internal.patch(f, $p$'affected_sessions', $p$, $p$'classes', internal.class_hold(l, occ, bf), 'affected_sessions', $p$);
  f := 'public.remove_timeoff(uuid)';
  perform internal.patch(f, $p$perform internal.refill_blocks(array[t.resource_id]);$p$, $p$perform internal.refill_blocks(array[t.resource_id]);
  perform internal.class_hold(internal.main_location(t.business_id), array[t.resource_id], internal.class_out(internal.main_location(t.business_id), array[t.resource_id]));$p$);
  perform internal.patch('public.class_change(uuid, jsonb, text)', $p$foreach x in array ids loop
      select coalesce(array_agg(q.id), '{}')$p$, $p$update public.class_sessions set held = null where id = any (ids);
    foreach x in array ids loop
      select coalesce(array_agg(q.id), '{}')$p$);
  perform internal.patch('internal.seat_core(uuid, uuid, jsonb, text, integer, boolean)', $p$if not staff and (not svc.online$p$, $p$if not staff and s.held then perform internal.fail('SESSION_CLOSED'); end if;
  if not staff and (not svc.online$p$);
  perform internal.patch('public.class_move(uuid, uuid, text)', $p$or s.starts_at <= now() or exists$p$, $p$or s.starts_at <= now() or who = 'client' and s.held or exists$p$);
  perform internal.patch('internal.pub_class(uuid)', $p$c.status = 'active' and c.starts_at > now() + make$p$, $p$c.status = 'active' and c.held is not true and c.starts_at > now() + make$p$);
  perform internal.patch('internal.public_core(text)', $p$and c.status = 'active'$p$, $p$and c.status = 'active' and c.held is not true$p$);
  perform internal.patch('internal.class_json(class_sessions, text, boolean)', $p$'plan_id', s.plan_id,$p$, $p$'plan_id', s.plan_id, 'held', case when p_people then s.held end,$p$);
  perform internal.patch('internal.class_json(class_sessions, text, boolean)', $p$'staff_ids', (select$p$, $p$'photo', v.photo, 'staff_ids', (select$p$);
  -- Ведучий бачить людей свого заняття в «Клієнти» і дізнається, хто записався чи відмовився
  perform internal.patch('internal.resource_visits(uuid)', $p$where x.resource_id = p_resource$p$, $p$where x.resource_id = p_resource
  union select v.id from public.allocations a join public.visits v on v.class_session_id = a.class_session_id where a.resource_id = p_resource and a.class_session_id is not null$p$);
  perform internal.patch('public.get_news(text, timestamp with time zone, boolean, boolean)', $p$x.resource_id = m.resource_id))$p$, $p$x.resource_id = m.resource_id) or m.resource_id is not null and exists (select from public.allocations a where a.class_session_id = (e.new_row ->> 'class_session_id')::uuid and a.resource_id = m.resource_id))$p$);
  perform internal.patch('public.notify_take(text)', $p$r.resource_id = x.resource_id) end$p$, $p$r.resource_id = x.resource_id) or x.resource_id is not null and exists (select from public.allocations a where a.class_session_id = v.class_session_id and a.resource_id = x.resource_id) end$p$);
  -- Чи є куди писати клієнтові
  perform internal.patch('internal.visit_core(uuid)', $p$'class_session_id', v.class_session_id,$p$, $p$'class_session_id', v.class_session_id, 'mail', exists (select from internal.mail m where m.visit_id = v.id), 'waits', v.status = 'waitlisted',$p$);
  -- ---------- фото послуги ----------
  perform internal.patch('internal.may_add_photo(text)', '(cover|logo|work|face|unit|mini|map|snag)', '(cover|logo|work|face|unit|mini|map|snag|svc|svm)');
  perform internal.patch('internal.may_add_photo(text)', $p$when 'snag' then 60$p$, $p$when 'snag' then 60 when 'svc' then 120 when 'svm' then 120$p$);
  perform internal.patch('public.save_service(uuid, jsonb)', $p$return r;$p$, $p$if p ? 'photo' then
    if p -> 'photo' <> 'null' and not internal.photo_ok(p_business_id, 'svc', p ->> 'photo') then perform internal.fail('BAD_INPUT', 'photo'); end if;
    update public.services set photo = p ->> 'photo' where id = s.id; r := r || jsonb_build_object('old', nullif(s.photo, p ->> 'photo'));
  end if;
  return r;$p$);
  perform internal.patch('internal.config_core(uuid)', $p$'per_hour', s.price_per_hour,$p$, $p$'per_hour', s.price_per_hour, 'photo', s.photo,$p$);
  perform internal.patch('internal.public_core(text)', $p$'per_hour', s.price_per_hour,$p$, $p$'per_hour', s.price_per_hour, 'photo', s.photo,$p$);
  perform internal.patch('internal.pub_class(uuid)', $p$'name', s.name, 'price', s.price,$p$, $p$'name', s.name, 'price', s.price, 'photo', s.photo,$p$);
  perform internal.patch('internal.forget_units()', $p$return null;$p$, $p$update public.services set photo = null where business_id = new.id and photo is not null;
  return null;$p$);
  -- Обʼєкт прибрали: пакети з його годинами теж більше не пропонуємо
  perform internal.patch('internal.delete_unit_core(uuid)', 'hour_unit_id = u.id', $p$(hour_unit_id = u.id or exists (select from jsonb_array_elements(parts -> 'hours') h where h ->> 'id' = u.id::text))$p$);
end $do$;
-- Пошта після запису: у черзі на заняття або просто забули вписати
create function public.visit_mail(p_visit_id uuid, p_token text, p_email text) returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare v public.visits; em text := lower(btrim(coalesce(p_email, '')));
begin
  select * into v from public.visits where id = p_visit_id;
  if p_token is null or internal.access(v, p_token) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  if length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then perform internal.fail('BAD_INPUT', 'email'); end if;
  if v.status not in ('confirmed', 'waitlisted') or v.starts_at <= now() then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  insert into internal.mail (visit_id, email, manage) values (v.id, em, p_token) on conflict do nothing;
  if found and v.status = 'confirmed' and v.pay_until is null then insert into internal.outbox (kind, visit_id) values ('confirm', v.id); perform internal.poke(); end if;
  return internal.visit_json(v.id);
end $$;

-- ---------- приїзд і виїзд: вручну або самі ----------
-- auto: in | out = позначив застосунок, guest = сам гість, no_in | no_out = людина скасувала автоматичну відмітку, більше не чіпаємо
alter table public.stays add column if not exists auto text check (auto in ('in', 'out', 'guest', 'no_in', 'no_out')), add column if not exists pay_warned boolean not null default false;
create function internal.owes(v public.visits) returns bigint language sql stable as $$ select case when v.paid_at is not null or v.status not in ('confirmed', 'completed', 'cancel_requested') then 0 else greatest(v.total - v.prepaid - internal.taken(v.id), 0) end $$;
create or replace function internal.tick_stay() returns void language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
-- Ніхто нічого не натиснув: приїзд позначаємо ввечері в день заїзду, виїзд через годину після часу виїзду. Місце йде в список на прибирання. Скасовані й ті, хто не приїхав, просто закриваються.
-- За годину до виїзду нагадуємо про гроші, за годину до заїзду про те, що місце ще не прибране: по одному разу
declare r record;
begin
  for r in select s.visit_id, v.client_name, u.name, b.currency, internal.owes(v) due, internal.hm(coalesce(s.late_out, s.check_out)) t, s.business_id, s.unit_id from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'completed', 'cancel_requested') join public.units u on u.id = s.unit_id join public.businesses b on b.id = s.business_id
      where s.state <> 'out' and not s.pay_warned and s.out_at > now() - interval '1 hour' and s.out_at <= now() + interval '1 hour' order by s.visit_id limit 200 for update of s skip locked loop
    update public.stays set pay_warned = true where visit_id = r.visit_id;
    if r.due > 0 then perform internal.tell_kind(r.business_id, 'debt', null, r.unit_id, 'wallet', 'Не оплачено: ' || r.name, 'Лишилося ' || internal.sum_ua(r.due, r.currency) || ', виїзд о ' || r.t || '. ' || r.client_name, 'visit:' || r.visit_id); end if;
  end loop;
  for r in select s.visit_id, s.unit_id from public.stays s join public.visits v on v.id = s.visit_id and v.status = 'confirmed' and v.pay_until is null join public.businesses b on b.id = s.business_id
      where s.state = 'booked' and s.auto is distinct from 'no_in' and s.out_at > now() and b.more -> 'auto' is distinct from 'false'
        and now() >= greatest(v.starts_at, (s.from_d + time '21:00') at time zone internal.unit_tz(s.business_id), v.created_at + interval '1 hour') order by s.visit_id limit 500 for update of s skip locked loop
    update public.stays set state = 'in', auto = 'in' where visit_id = r.visit_id; update public.units set dirty = false where id = r.unit_id and dirty;
    perform internal.tell_stay(r.visit_id, 'come', null);
  end loop;
  for r in select s.visit_id, s.unit_id, v.status from public.stays s join public.visits v on v.id = s.visit_id join public.businesses b on b.id = s.business_id where s.state <> 'out' and s.auto is distinct from 'no_out'
      and case when v.status in ('confirmed', 'completed', 'cancel_requested') then s.out_at + interval '1 hour' <= now() and b.more -> 'auto' is distinct from 'false' else s.out_at <= now() end order by s.visit_id limit 500 for update of s skip locked loop
    update public.stays set state = 'out', auto = 'out' where visit_id = r.visit_id;
    if r.status in ('confirmed', 'completed', 'cancel_requested') then update public.units set dirty = true where id = r.unit_id; perform internal.tell_stay(r.visit_id, 'gone', null); perform internal.tell_clean(r.unit_id, null); end if;
  end loop;
  for r in select s.visit_id, u.id, u.name, s.business_id, v.starts_at at time zone internal.unit_tz(s.business_id) t from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'cancel_requested') join public.units u on u.id = s.unit_id
      where s.state = 'booked' and not s.clean_warned and v.starts_at > now() and v.starts_at <= now() + interval '1 hour' and u.dirty order by v.starts_at limit 200 for update of s skip locked loop
    update public.stays set clean_warned = true where visit_id = r.visit_id;
    perform internal.tell_kind(r.business_id, 'late', null, r.id, 'clock', 'Ще не прибрано: ' || r.name, 'Гості заїжджають о ' || to_char(r.t, 'HH24:MI'), 'clean');
  end loop;
end $$;
create or replace function internal.tell_stay(p_visit uuid, p_kind text, p_actor uuid) returns void language plpgsql as $$
declare s public.stays; v public.visits; n text;
begin
  if p_kind is null then return; end if;
  select * into s from public.stays where visit_id = p_visit; select * into v from public.visits where id = p_visit; select name into n from public.units where id = s.unit_id;
  perform internal.tell_kind(s.business_id, p_kind, p_actor, null, case p_kind when 'come' then 'key' else 'logout' end, case p_kind when 'come' then 'Заїхали: ' else 'Виїхали: ' end || n, v.client_name || case when s.auto in ('in', 'out') and p_actor is null then '. Позначено автоматично' when s.auto = 'guest' then '. Гість позначив сам' else '' end, 'visit:' || p_visit);
end $$;
create function public.guest_here(p_visit_id uuid, p_token text default null) returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
-- «Ми приїхали» на сторінці бронювання: лише в день заїзду або пізніше, поки не виїхали
declare v public.visits := internal.lock_visit(p_visit_id); via_ text := internal.more_gate(v, p_token); s public.stays;
begin
  select * into s from public.stays where visit_id = v.id for no key update; if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  if s.state = 'in' then return internal.visit_json(v.id); end if;
  if v.status <> 'confirmed' or v.pay_until is not null or s.state <> 'booked' or s.out_at <= now() or s.from_d > (now() at time zone internal.unit_tz(v.business_id))::date then perform internal.fail('WRONG_STATUS'); end if;
  update public.stays set state = 'in', auto = 'guest' where visit_id = v.id; update public.units set dirty = false where id = s.unit_id and dirty;
  perform internal.tell_stay(v.id, 'come', null);
  return internal.visit_json(v.id);
end $$;

-- ---------- гроші скасованих записів ----------
-- how: kept = лишили собі, returned = повернули, old = скасовано до цієї версії, у каси не вертаємо
create table internal.money_back (visit_id uuid primary key references public.visits on delete cascade, business_id uuid not null, how text not null check (how in ('kept', 'returned', 'old')), at timestamptz not null default now(), by_user uuid);
insert into internal.money_back (visit_id, business_id, how) select v.id, v.business_id, 'old' from public.visits v where v.status = 'cancelled' and (v.paid_at is not null and v.total > v.prepaid or exists (select from internal.visit_parts p where p.visit_id = v.id));
create function internal.in_hand(v public.visits) returns bigint language sql stable as $$ select greatest(case when v.paid_at is not null then v.total - v.prepaid else internal.taken(v.id) end, 0) $$;
create function public.money_back(p_visit_id uuid, p_how text, p_till text default null) returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare v public.visits := internal.lock_visit(p_visit_id); n bigint;
begin
  if v.id is null or internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if; perform internal.need_role(v.business_id, '{owner,admin,receptionist}');
  if p_how is null or p_how not in ('kept', 'returned') then perform internal.fail('BAD_INPUT', 'how'); end if; perform internal.need_till(p_till);
  if v.status <> 'cancelled' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if exists (select from internal.money_back where visit_id = v.id) then return public.app_visit(v.id); end if;
  n := internal.in_hand(v); if n = 0 then perform internal.fail('NOT_FOUND', 'money'); end if;
  insert into internal.money_back (visit_id, business_id, how, by_user) values (v.id, v.business_id, p_how, internal.uid());
  if p_how = 'returned' then
    v := internal.part_open(v);
    insert into internal.visit_parts (visit_id, business_id, amount, till, at) select v.id, v.business_id, -n, coalesce(p_till, (select p.till from internal.visit_parts p where p.visit_id = v.id and p.amount > 0 order by p.at desc limit 1)), clock_timestamp();
  end if;
  return public.app_visit(v.id);
end $$;
-- Усе, що треба зробити з грошима: повернути, перевірити переказ, отримати решту
create function public.app_due(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare tz_ text := internal.unit_tz(p_business_id);
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  return jsonb_build_object(
    'back', (select coalesce(jsonb_agg(jsonb_build_object('visit_id', v.id, 'client_name', v.client_name, 'sum', internal.in_hand(v), 'local_start', internal.local(v.starts_at, tz_), 'what', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = v.id)) order by v.cancelled_at desc), '[]')
      from public.visits v where v.business_id = p_business_id and v.status = 'cancelled' and v.cancelled_at > now() - interval '180 days' and not exists (select from internal.money_back m where m.visit_id = v.id) and internal.in_hand(v) > 0),
    'card', (select coalesce(jsonb_agg(jsonb_build_object('visit_id', v.id, 'client_name', v.client_name, 'sum', (c ->> 'sum')::bigint, 'local_start', internal.local(v.starts_at, tz_), 'since', internal.local(v.created_at, tz_), 'late', v.created_at < now() - make_interval(hours => coalesce((b.more #>> '{card,wait}')::int, 24)), 'what', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = v.id)) order by v.created_at), '[]')
      from public.businesses b join public.visits v on v.business_id = b.id and v.status = 'confirmed' and v.source = 'online' and v.paid_at is null and v.starts_at > now() - interval '1 day' cross join lateral internal.stay_card(v.id) c where b.id = p_business_id and b.more ? 'card' and c is not null and (v.party is null or v.party = v.id)),
    'unpaid', (select coalesce(jsonb_agg(jsonb_build_object('visit_id', q.id, 'client_name', q.client_name, 'sum', q.due, 'total', q.total, 'local_start', internal.local(q.starts_at, tz_), 'phase', case when q.starts_at > now() then 'before' when q.z > now() then 'now' else 'after' end, 'stay', q.stay, 'what', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = q.id)) order by q.starts_at), '[]')
      from (select v.id, v.client_name, v.total, v.starts_at, coalesce(s.out_at, v.ends_at) z, s.visit_id is not null stay, internal.owes(v) due from public.visits v left join public.stays s on s.visit_id = v.id where v.business_id = p_business_id and v.status in ('confirmed', 'completed', 'cancel_requested') and v.pay_until is null and v.paid_at is null and v.total > v.prepaid and v.starts_at > now() - interval '90 days' order by v.starts_at limit 1000) q where q.due > 0));
end $$;

do $do$ begin
  perform internal.patch('public.stay_state(uuid, jsonb)', $p$update public.stays set state = st, deposit_state = ds where visit_id = v.id;$p$, $p$update public.stays set state = st, deposit_state = ds, auto = case when st = s.state then auto when s.state = 'out' then 'no_out' when s.state = 'in' and st = 'booked' then 'no_in' end where visit_id = v.id;$p$);
  perform internal.patch('internal.vis_stay(uuid)', $p$'state', s.state,$p$, $p$'state', s.state, 'auto', case when s.auto in ('in', 'out', 'guest') then s.auto end,$p$);
  perform internal.patch('internal.vis_stay(uuid)', $p$'serve', m.serve, 'n', m.n)$p$, $p$'serve', m.serve, 'n', m.n, 'id', m.id, 'wish', m.wish, 'done', exists (select from internal.served z where z.visit_id = p_visit and z.addon_id = m.id and z.d = s.from_d + m.day))$p$);
  perform internal.patch('internal.till_moves(uuid, text, date, boolean)', $p$v.status <> 'cancelled'$p$, $p$not exists (select from internal.money_back mb where mb.visit_id = v.id and mb.how = 'old')$p$);
  perform internal.patch('internal.till_moves_core(uuid, text, date, boolean)', $p$v.status <> 'cancelled'$p$, $p$not exists (select from internal.money_back mb where mb.visit_id = v.id and mb.how = 'old')$p$);
  perform internal.patch('public.app_visit(uuid)', $p$jsonb_build_object('pays', internal.pays(p_visit_id))$p$, $p$jsonb_build_object('pays', internal.pays(p_visit_id), 'back', (select m.how from internal.money_back m where m.visit_id = p_visit_id), 'in_hand', (select internal.in_hand(v) from public.visits v where v.id = p_visit_id), 'card', internal.stay_card(p_visit_id), 'session', (select jsonb_build_object('id', c.id, 'service_id', c.service_id, 'pack', v.pack) from public.visits v join public.class_sessions c on c.id = v.class_session_id where v.id = p_visit_id))$p$);
  -- ---------- передоплата: один спосіб для всіх записів ----------
  perform internal.patch('internal.stay_card(uuid)', 'join public.stays s on', 'left join public.stays s on');
  perform internal.patch('internal.stay_card(uuid)', $p$s.state = 'booked'$p$, $p$coalesce(s.state, 'booked') = 'booked' and b.more #>> '{card,off}' is distinct from 'true' and v.class_session_id is null$p$);
  perform internal.patch('internal.pub_season(uuid)', $p$when b.more ? 'card' then$p$, $p$when b.more ? 'card' and b.more #>> '{card,off}' is distinct from 'true' then$p$);
  perform internal.patch('public.prepay_set(uuid, boolean, integer)', $p$if p_on = false then$p$, $p$if p_on then update public.businesses set more = jsonb_set(more, '{card,off}', 'true') where id = b.id and more ? 'card'; end if;
  if p_on = false then$p$);
  perform internal.patch('public.save_more(uuid, jsonb)', '{common,checklist,card}', '{common,checklist,card,auto}');
  perform internal.patch('public.save_more(uuid, jsonb)', '{number,name,percent,note}', '{number,name,percent,note,wait,off}');
  perform internal.patch('public.save_more(uuid, jsonb)', $p$'note', internal.jtext(c, 'note', 200, null)));$p$, $p$'note', internal.jtext(c, 'note', 200, null), 'wait', coalesce(internal.jint(c, 'wait', 1, 168, 24), 24)) || case when internal.jbool(c, 'off', false) then '{"off": true}' else '{}' end::jsonb);
      -- Просимо переказ на картку: онлайн-оплату вимикаємо, спосіб один
      if not internal.jbool(c, 'off', false) then update public.businesses set prepay_on = false where id = p_business_id and prepay_on; if found then perform internal.prepay_release(p_business_id); end if; end if;$p$);
  perform internal.patch('public.save_more(uuid, jsonb)', $p$update public.businesses set more = m$p$, $p$if p ? 'auto' then m := m || jsonb_build_object('auto', internal.jbool(p, 'auto', true)); end if;
  update public.businesses set more = m$p$);
end $do$;
update public.businesses set more = jsonb_set(more, '{card,off}', 'true') where prepay_on and more ? 'card';

-- ---------- свої контакти ----------
alter table internal.extra add column if not exists contacts jsonb not null default '[]';
create function internal.contacts_ok(p jsonb) returns jsonb language plpgsql immutable as $$
declare e jsonb; r jsonb := '[]'; t text; v text; k text; d text;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 30 then perform internal.fail('BAD_INPUT', 'contacts'); end if;
  for e in select x from jsonb_array_elements(p) x loop
    perform internal.need_object(e); t := internal.jtext(e, 'name', 60, null); v := internal.jtext(e, 'value', 300, null); k := e ->> 'kind'; if t is null or v is null then perform internal.fail('BAD_INPUT', 'contact'); end if;
    if k = 'phone' then d := regexp_replace(v, '[^0-9+]', '', 'g'); if d !~ '^[+]?[0-9]{5,15}$' then perform internal.fail('BAD_LINK', t); end if;
    elsif k = 'mail' then if v !~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+[.][^[:space:]@<>"]{2,}$' then perform internal.fail('BAD_LINK', t); end if;
    elsif k = 'link' then if v !~* '^https?://[^[:space:]"''<>\\]+$' then perform internal.fail('BAD_LINK', t); end if;
    elsif k is distinct from 'text' then perform internal.fail('BAD_INPUT', 'kind'); end if;
    r := r || jsonb_build_object('name', t, 'value', v, 'kind', k, 'who', case when e ->> 'who' = 'booked' then 'booked' else 'all' end);
  end loop;
  return r;
end $$;
create function internal.contacts_for(p_business uuid, p_who text) returns jsonb language sql stable as $$ select coalesce(jsonb_agg(x - 'who' order by o), '[]') from internal.extra e, jsonb_array_elements(e.contacts) with ordinality q(x, o) where e.business_id = p_business and (x ->> 'who' = p_who or p_who is null) $$;
do $do$ begin
  perform internal.patch('internal.save_extra(uuid, jsonb)', $p$if x ? 'point' then$p$, $p$if x ? 'contacts' then update internal.extra set contacts = internal.contacts_ok(x -> 'contacts') where business_id = p_business; end if;
  if x ? 'point' then$p$);
  perform internal.patch('internal.cfg_extra(uuid, boolean)', $p$'mail', e.mail,$p$, $p$'mail', e.mail, 'contacts', coalesce(e.contacts, '[]'),$p$);
  perform internal.patch('internal.pub_extra(uuid)', $p$'mail', e.mail,$p$, $p$'mail', e.mail, 'contacts', nullif(internal.contacts_for(p_business, 'all'), '[]'),$p$);
  perform internal.patch('public.get_booking(uuid, text)', $p$'change_until', internal.deadline(v.id))$p$, $p$'change_until', internal.deadline(v.id), 'contacts', internal.contacts_for(v.business_id, case when v.status in ('confirmed', 'completed', 'cancel_requested') then 'booked' else '-' end))$p$);
end $do$;

-- ---------- сповіщення кухні ----------
create table internal.cook_told (business_id uuid not null references public.businesses on delete cascade, addon_id uuid not null, d date not null, primary key (business_id, addon_id, d));
create function internal.tell_meals(p_old public.stays, p_new public.stays, p_visit public.visits, p_actor uuid) returns void language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
-- Що змінилося в замовлених стравах: одна подія на всю зміну. На сьогодні: одразу на телефон
declare td date; r record; l text := ''; k int := 0; plus boolean := false; minus boolean := false; now_ boolean := false; ic text; u text; w text;
begin
  td := (now() at time zone internal.unit_tz(p_visit.business_id))::date;
  for r in select coalesce(a.id, b.id) id, coalesce(b.name, a.name) nm, coalesce(b.meal, a.meal) meal, coalesce(a.d, b.d) d, coalesce(a.n, 0) was, coalesce(b.n, 0) n from
      (select m.id, m.name, m.meal, p_old.from_d + m.day d, sum(m.n) n from internal.meal_plan(p_old) m where p_old.visit_id is not null group by 1, 2, 3, 4) a full join
      (select m.id, m.name, m.meal, p_new.from_d + m.day d, sum(m.n) n from internal.meal_plan(p_new) m where p_new.visit_id is not null group by 1, 2, 3, 4) b on b.id = a.id and b.d = a.d
      where coalesce(a.n, 0) <> coalesce(b.n, 0) and coalesce(a.d, b.d) >= td order by 4, 2 loop
    k := k + 1; ic := coalesce(ic, r.meal); if r.n > r.was then plus := true; else minus := true; end if; now_ := now_ or r.d = td;
    if k <= 4 then l := l || case when l = '' then '' else '; ' end || r.nm || ', ' || internal.day_ua(r.d) || ': ' || case when r.n = 0 then 'не треба' else r.n::text end; end if;
  end loop;
  select name into u from public.units where id = coalesce(p_new.unit_id, p_old.unit_id);
  if k > 0 then perform internal.tell_kind(p_visit.business_id, case when now_ then 'meal_now' else 'meal' end, p_actor, null, 'meal-' || ic, case when not minus then 'Нове замовлення на кухню: ' when not plus then 'Кухня, замовлення скасували: ' else 'Кухня, замовлення змінили: ' end || u, l || case when k > 4 then ' і ще ' || k - 4 else '' end || '. ' || p_visit.client_name, 'kitchen'); end if;
  if p_new.visit_id is not null then
    select string_agg(distinct m.wish, '. ') into w from internal.meal_plan(p_new) m where m.wish is not null and not exists (select from internal.meal_plan(p_old) o where p_old.visit_id is not null and o.wish = m.wish);
    if w is not null then perform internal.tell_kind(p_visit.business_id, 'wish', p_actor, null, 'meal-wish', 'Побажання до їжі: ' || u, w, 'kitchen'); end if;
  end if;
exception when others then raise warning 'tell_meals: %', sqlerrm;
end $$;
create function internal.stay_meals() returns trigger language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare v public.visits; o public.stays;
begin
  if new.ask -> 'addons' is null and new.ask -> 'extras' is null and new.terms -> 'pk' is null and (tg_op = 'INSERT' or old.ask -> 'addons' is null and old.ask -> 'extras' is null) then return null; end if;
  select * into v from public.visits where id = new.visit_id; if v.status <> 'confirmed' or v.pay_until is not null then return null; end if;
  if tg_op = 'UPDATE' then o := old; end if; perform internal.tell_meals(o, new, v, case when not internal.from_client(v.business_id) then internal.uid() end);
  return null;
end $$;
create trigger stay_meals after insert or update of ask, terms, from_d, to_d, guests on public.stays for each row execute function internal.stay_meals();
create function internal.visit_meals() returns trigger language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare s public.stays; z public.stays; a uuid;
begin
  select * into s from public.stays where visit_id = new.id; if s.visit_id is null then return null; end if; a := case when not internal.from_client(new.business_id) then internal.uid() end;
  if new.status in ('cancelled', 'no_show') and old.status in ('confirmed', 'cancel_requested') and old.pay_until is null then perform internal.tell_meals(s, z, new, a);
  elsif new.status = 'confirmed' and new.pay_until is null and (old.pay_until is not null or old.status in ('cancelled', 'no_show')) then perform internal.tell_meals(z, s, new, a); end if;
  return null;
end $$;
create trigger visit_meals after update of status, pay_until on public.visits for each row when (old.status is distinct from new.status or old.pay_until is distinct from new.pay_until) execute function internal.visit_meals();
create function internal.tick_cook() returns void language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
-- За півтори години до подачі: скільки порцій готувати
declare r record;
begin
  for r in select * from (select s.business_id b, m.id, m.meal, min(m.name) nm, min(m.serve) serve, sum(m.n) n, l.now_::date d, l.now_::time t from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'completed') and v.pay_until is null
      cross join lateral (select now() at time zone internal.unit_tz(s.business_id) now_) l cross join lateral internal.meal_plan(s) m where s.state <> 'out' and s.from_d <= l.now_::date and s.to_d >= l.now_::date and s.from_d + m.day = l.now_::date group by 1, 2, 3, 7, 8) q
      where q.serve::time > q.t and q.serve::time - q.t <= interval '90 minutes' limit 500 loop
    insert into internal.cook_told values (r.b, r.id, r.d) on conflict do nothing;
    if found then perform internal.tell_kind(r.b, 'cook', null, null, 'meal-' || r.meal, 'Час готувати: ' || r.nm, 'Порцій: ' || r.n || ', подати о ' || r.serve, 'kitchen'); end if;
  end loop;
  delete from internal.cook_told where d < current_date - 3;
end $$;
do $do$ begin
  perform internal.patch('internal.notify_tick()', $p$'tick_care']$p$, $p$'tick_care', 'tick_cook']$p$);
  perform internal.patch('internal.news_how(memberships, text)', $p$('visit', 'cancel', 'late', 'info')$p$, $p$('visit', 'cancel', 'late', 'info', 'debt', 'meal_now', 'cook')$p$);
  perform internal.patch('internal.my_news(memberships)', $p$when internal.has_lodging(m.business_id) then '{visit,cancel,clean,late,done,come,gone,info}'$p$, $p$when internal.has_lodging(m.business_id) then '{visit,cancel,late,debt,info,clean,done,come,gone}'::text[] || case when exists (select from public.addons a where a.business_id = m.business_id and a.per = 'meal' and a.active) then '{meal_now,meal,wish,cook}'::text[] else '{}' end$p$);
  perform internal.patch('public.save_news(uuid, jsonb)', $p$'gone', 'info')$p$, $p$'gone', 'info', 'debt', 'meal_now', 'meal', 'wish', 'cook')$p$);
  -- Замовлення їжі: окреме сповіщення кухні, вдруге не пишемо
  perform internal.patch('public.more_ask(uuid, jsonb, uuid, text, bigint)', $p$perform internal.tell(b.id, false, case k$p$, $p$if k = 'addon' and exists (select from public.addons where id::text = p ->> 'id' and per = 'meal') then return public.stay_more(v.id, p_token); end if;
  perform internal.tell(b.id, false, case k$p$);
end $do$;
insert into internal.phrases (uk, en) values ('Не оплачено: {}', 'Not paid: {}'), ('Лишилося {}, виїзд о {}. {}', '{} left to pay, check-out at {}. {}'), ('{}. Позначено автоматично', '{}. Marked automatically'), ('{}. Гість позначив сам', '{}. Marked by the guest'),
  ('Нове замовлення на кухню: {}', 'New kitchen order: {}'), ('Кухня, замовлення скасували: {}', 'Kitchen, order cancelled: {}'), ('Кухня, замовлення змінили: {}', 'Kitchen, order changed: {}'), ('Побажання до їжі: {}', 'Food request: {}'), ('Час готувати: {}', 'Time to cook: {}'), ('Порцій: {}, подати о {}', 'Portions: {}, serve at {}') on conflict do nothing;

-- ---------- скільки разів людина справді була: майбутні бронювання й черга не візити ----------
do $do$ begin
  perform internal.patch('public.app_clients(uuid, text, text, integer, integer)', $p$count(*) filter (where v.status not in ('cancelled', 'no_show')) n,$p$, $p$count(*) filter (where v.status not in ('cancelled', 'no_show', 'waitlisted') and v.starts_at <= now()) n,$p$);
  perform internal.patch('public.app_client(uuid)', $p$'visits', count(*) filter (where v.status not in ('cancelled', 'no_show')),$p$, $p$'visits', count(*) filter (where v.status not in ('cancelled', 'no_show', 'waitlisted') and v.starts_at <= now()),$p$);
  perform internal.patch('internal.app_visit_core(uuid)', $p$count(*) filter (where h.status not in ('cancelled', 'no_show')),$p$, $p$count(*) filter (where h.status not in ('cancelled', 'no_show', 'waitlisted') and h.starts_at <= now()),$p$);
end $do$;

-- ---------- права ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('class_keep', 'visit_mail', 'guest_here', 'money_back', 'app_due', 'meal_served', 'meals_plan') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n in ('visit_mail', 'guest_here') then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and exists (select from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
revoke all on internal.served, internal.money_back, internal.cook_told from public, anon, authenticated, service_role;
alter table internal.served enable row level security; alter table internal.money_back enable row level security; alter table internal.cook_told enable row level security;
