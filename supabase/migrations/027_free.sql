-- 2.2.1: «вільно з …» на карті збігається з календарем. Між виїздом одних гостей і заїздом інших обʼєкт на кілька годин порожній,
-- але ночі там немає. Тому для подобових шукаємо першу справді вільну ніч.
create or replace function public.stay_now(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; tz_ text := internal.unit_tz(p_business_id);
begin
  select * into b from public.businesses where id = p_business_id;
  if internal.stay_public(p_business_id) then perform internal.online_ok(b); end if;
  return jsonb_build_object('free', (select coalesce(jsonb_object_agg(q.id, q.t), '{}') from (
    select u.id, case when u.mode <> 'night' then internal.local(upper(k.r), tz_) else (
        select case when d = (upper(k.r) at time zone tz_)::date then internal.local(upper(k.r), tz_) else to_char(d + u.check_in, 'YYYY-MM-DD"T"HH24:MI') end
        from (select g::date d from generate_series((upper(k.r) at time zone tz_)::date, (now() at time zone tz_)::date + 195, interval '1 day') g) n
        where not k.busy && internal.night_range(n.d, u.check_in, n.d + 1, u.check_out, u.gap_min, tz_) order by d limit 1) end t
    from public.units u
    cross join lateral (select case when u.shared then internal.crowd_busy(u.resource_id, now() - interval '1 day', now() + interval '200 days', null)
      else internal.unit_busy(u.resource_id, now() - interval '1 day', now() + interval '200 days', null) end busy) z
    cross join lateral (select z.busy, r from unnest(z.busy) r where r @> now()) k
    where u.business_id = b.id and u.gone_at is null and not u.hidden and u.access <> 'free') q where q.t is not null));
end $$;

-- Обʼєкт здавали на ніч, а тепер на години. Спільний чи окремий, хто може бронювати й для кого безкоштовно: це все про години,
-- тож зберігаємо в рядок годин, а не в рядок ночей, який саме прибираємо (через це «Перевір введені дані»).
alter function public.save_unit(uuid, jsonb) rename to save_unit_pair;
alter function public.save_unit_pair(uuid, jsonb) set schema internal;
revoke all on function internal.save_unit_pair(uuid, jsonb) from public, anon, authenticated, service_role;
create function public.save_unit(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Опис полів: internal.save_unit_pair
declare k text[] := '{shared,crowd,loungers,lounger_price,ticket,access,for_units,guest_free}'; h jsonb; u public.units; r jsonb; x uuid; w uuid;
begin
  if jsonb_typeof(p -> 'pair') is distinct from 'object' then return internal.save_unit_pair(p_business_id, p); end if;
  select * into u from public.units where id = internal.juuid(p, 'id') and business_id = p_business_id;
  if coalesce(p ->> 'by', u.mode, internal.unit_kind(p ->> 'kind') ->> 'by') = 'night' then
    select jsonb_object_agg(key, value) into h from jsonb_each(p) where key = any (k); p := p - k;
  elsif u.shared then p := p || '{"shared": false, "access": "all", "for_units": []}';   -- спільне стає на ніч: окремим
  end if;
  r := internal.save_unit_pair(p_business_id, p);
  if h is not null then
    for x in select e::uuid from jsonb_array_elements_text(r -> 'ids') e loop
      select w2.id into w from public.units u2 join public.units w2 on w2.resource_id = u2.resource_id and w2.mode = 'hour' and w2.gone_at is null where u2.id = x;
      perform internal.save_unit_core(p_business_id, h || jsonb_build_object('id', w));
    end loop;
  end if;
  return r;
end $$;
revoke all on function public.save_unit(uuid, jsonb) from public, anon;
grant execute on function public.save_unit(uuid, jsonb) to authenticated, service_role;
