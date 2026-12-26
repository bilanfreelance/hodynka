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
