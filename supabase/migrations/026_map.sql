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
