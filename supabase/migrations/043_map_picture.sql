-- Збережена карта: готові картинки (день і вечір, висока й широка), опади на карті, погода
-- pic: {k: відбиток малюнка, d: [висока, широка] вдень, n: те саме ввечері, at: [широта, довгота], щоб знати захід сонця}
create function internal.territory_pic(p_business uuid, p jsonb) returns jsonb language plpgsql immutable as $$
declare k text; x text;
begin
  if p is null or p = 'null' then return null; end if;
  perform internal.only_keys(p, '{k,d,n,at}', 'territory.pic');
  if internal.jtext(p, 'k', 24, null) is null or not (p ? 'd' or p ? 'n') then perform internal.fail('BAD_INPUT', 'territory.pic'); end if;
  foreach k in array array['d', 'n'] loop
    if p ? k then
      if jsonb_typeof(p -> k) <> 'array' or jsonb_array_length(p -> k) <> 2 then perform internal.fail('BAD_INPUT', 'territory.pic'); end if;
      for x in select jsonb_array_elements_text(p -> k) loop if x is null or not internal.photo_ok(p_business, 'map', x) then perform internal.fail('BAD_INPUT', 'territory.pic'); end if; end loop;
    end if;
  end loop;
  if p ? 'at' and (jsonb_typeof(p -> 'at') <> 'array' or jsonb_array_length(p -> 'at') <> 2 or jsonb_typeof(p #> '{at,0}') <> 'number' or jsonb_typeof(p #> '{at,1}') <> 'number') then perform internal.fail('BAD_INPUT', 'territory.pic'); end if;
  return p;
end $$;
select internal.patch('internal.territory(uuid, jsonb)', $p$more,style,season,hour}'$p$, $p$more,style,season,hour,fall,pic}'$p$);
select internal.patch('internal.territory(uuid, jsonb)', $p$'{id,name,photo,items,osm}'$p$, $p$'{id,name,photo,items,osm,pic}'$p$);
select internal.patch('internal.territory(uuid, jsonb)', $p$more := more || jsonb_build_object('id', mid, 'name', nm, 'photo', e -> 'photo', 'items', internal.territory_items(e -> 'items'), 'osm', internal.jbool(e, 'osm', false));$p$, $p$more := more || (jsonb_build_object('id', mid, 'name', nm, 'photo', e -> 'photo', 'items', internal.territory_items(e -> 'items'), 'osm', internal.jbool(e, 'osm', false)) || jsonb_strip_nulls(jsonb_build_object('pic', internal.territory_pic(p_business, e -> 'pic'))));$p$);
select internal.patch('internal.territory(uuid, jsonb)', $p$then t ->> 'hour' end));$p$, $p$then t ->> 'hour' end, 'fall', case when t ->> 'fall' in ('none', 'snow', 'rain') then t ->> 'fall' end, 'pic', internal.territory_pic(p_business, t -> 'pic')));$p$);
-- до шести територій, по чотири картинки, старі й нові разом, поки зберігаємо
select internal.patch('internal.may_add_photo(text)', $p$when 'face' then 60$p$, $p$when 'map' then 60 when 'face' then 60$p$);

-- ---------- погода: MET Norway, CC BY 4.0. Питаємо раз на місце (до десятих градуса, це близько десяти кілометрів) і не частіше, ніж дозволяє служба ----------
create table internal.weather (spot text primary key, hours jsonb, until timestamptz, asked_at timestamptz not null default now(), req bigint);
alter table internal.weather enable row level security;
revoke all on internal.weather from public, anon, authenticated;
create function internal.weather_hours(p jsonb) returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_array(x ->> 'time', round((x #>> '{data,instant,details,air_temperature}')::numeric), coalesce(x #>> '{data,next_1_hours,summary,symbol_code}', x #>> '{data,next_6_hours,summary,symbol_code}')) order by o)
  from jsonb_array_elements(p #> '{properties,timeseries}') with ordinality q(x, o) where o <= 30 $$;
-- {t: градуси, s: код погоди} | {wait: true}: відповідь ще в дорозі | {}: місця на карті світу немає або служба мовчить
create function public.weather_now(p_business_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare pt jsonb; k text; w internal.weather; r record; h jsonb;
begin
  select internal.point(l) into pt from public.locations l where l.business_id = p_business_id and internal.point(l) is not null limit 1;
  if pt is null or to_regnamespace('net') is null then return '{}'; end if;
  k := round((pt ->> 'lat')::numeric, 1) || ',' || round((pt ->> 'lng')::numeric, 1);
  insert into internal.weather (spot) values (k) on conflict do nothing;
  select * into w from internal.weather where spot = k for update;
  if w.req is not null then
    execute 'select status_code, content, headers from net._http_response where id = $1' into r using w.req;
    if r.status_code = 200 then
      begin
        h := internal.weather_hours(r.content::jsonb);
        w.hours := coalesce(h, w.hours); w.until := now() + interval '40 minutes';
        w.until := least(greatest(w.until, coalesce(r.headers ->> 'expires', r.headers ->> 'Expires')::timestamptz), now() + interval '3 hours');
      exception when others then w.until := coalesce(w.until, now() + interval '40 minutes'); end;
      w.req := null;
    elsif r.status_code is not null or w.asked_at < now() - interval '1 minute' then w.req := null; w.until := now() + interval '40 minutes';
    end if;
  end if;
  if w.req is null and (w.until is null or w.until < now()) then
    execute 'select net.http_get(url := $1, headers := $2, timeout_milliseconds := 8000)' into w.req
      using 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' || split_part(k, ',', 1) || '&lon=' || split_part(k, ',', 2), '{"User-Agent": "Hodynka/2.8 https://bilanfreelance.github.io/hodynka/"}'::jsonb;
    w.asked_at := now(); delete from internal.weather where asked_at < now() - interval '30 days' and spot <> k;
  end if;
  update internal.weather set hours = w.hours, until = w.until, asked_at = w.asked_at, req = w.req where spot = k;
  select x into h from jsonb_array_elements(w.hours) x where (x ->> 0)::timestamptz <= now() + interval '30 minutes' and (x ->> 0)::timestamptz > now() - interval '3 hours' order by (x ->> 0)::timestamptz desc limit 1;
  return case when h is not null then jsonb_build_object('t', h -> 1, 's', h -> 2) when w.req is not null then '{"wait": true}' else '{}' end;
end $$;
revoke all on function public.weather_now(uuid) from public, anon, authenticated;
grant execute on function public.weather_now(uuid) to anon, authenticated, service_role;
