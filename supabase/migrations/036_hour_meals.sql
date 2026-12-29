-- 2.8: сніданок чи вечеря до погодинного бронювання. Подають того самого дня о звичайній годині; кухня бачить їх разом із їжею тих, хто живе.

/* Їжа, замовлена разом із годинами: одна стрічка на страву й бронювання */
create function internal.hour_meals(p_business uuid, p_from date, p_to date) returns table (visit_id uuid, id uuid, name text, meal text, serve text, d date, n int, unit text, client text) language sql stable as $$
  select v.id, (e ->> 'id')::uuid, min(e ->> 't'), e ->> 'meal', min(e ->> 'serve'), z.d, sum((e ->> 'n')::int)::int, min(i.service_name), v.client_name
    from public.visit_items i join public.visits v on v.id = i.visit_id cross join lateral jsonb_array_elements(case when jsonb_typeof(i.extras) = 'array' then i.extras else '[]' end) e
      cross join lateral (select (i.starts_at at time zone internal.unit_tz(v.business_id))::date d) z
    where i.business_id = p_business and i.extras is not null and e ->> 'meal' is not null and v.status in ('confirmed', 'completed') and v.pay_until is null
      and i.starts_at >= p_from::timestamp - interval '1 day' and i.starts_at < p_to::timestamp + interval '2 days' and z.d between p_from and p_to
    group by v.id, e ->> 'id', e ->> 'meal', z.d, v.client_name $$;

/* Поштучне, «з гостя» або порції їжі. Будиночок здають і на ніч, і на години: привʼязане до нічного рядка діє і тут */
create or replace function internal.hour_extras(u public.units, p jsonb, p_people int, p_public boolean) returns jsonb language plpgsql stable as $$
declare e jsonb; a public.addons; q int; m int; r jsonb := '[]';
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 30 then perform internal.fail('BAD_INPUT', 'extras'); end if;
  for e in select y from jsonb_array_elements(p) y loop
    perform internal.need_object(e); select * into a from public.addons where id = internal.juuid(e, 'id') and business_id = u.business_id and (active or not p_public); q := coalesce(internal.jint(e, 'qty', 1, 999, 1), 1);
    if a.id is null or a.per not in ('once', 'guest', 'meal') or not (a.unit_ids = '{}' or u.id = any (a.unit_ids) or exists (select from public.units n where n.business_id = u.business_id and n.resource_id = u.resource_id and n.mode = 'night' and n.id = any (a.unit_ids)))
      or exists (select from jsonb_array_elements(r) y where y ->> 'id' = a.id::text) then perform internal.fail('ADDON_UNFIT'); end if;
    if q > (case when a.per = 'meal' then 99 else a.max_qty end) then perform internal.fail('ADDON_MAX', case when a.per = 'meal' then '99' else a.max_qty::text end); end if; m := q * case when a.per = 'guest' then greatest(p_people, 1) else 1 end;
    r := r || (jsonb_build_object('id', a.id, 't', a.name, 'icon', a.icon, 'piece', a.piece, 'qty', q, 'n', m, 'price', a.price, 'sum', m * a.price, 'kind', 'addon') || case when a.per = 'meal' then jsonb_build_object('meal', a.meal, 'serve', internal.hm(a.serve)) else '{}' end);
  end loop;
  return r;
end $$;

/* Гість не може замовити їжу, коли кухня вже не приймає. Нове замовлення: сповіщення кухні */
create function internal.item_meals() returns trigger language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare tz text; dt date; v public.visits; cl boolean;
begin
  tz := internal.unit_tz(new.business_id); dt := (new.starts_at at time zone tz)::date; cl := internal.from_client(new.business_id);
  if tg_when = 'BEFORE' then
    if cl and exists (select from jsonb_array_elements(new.extras) e join public.addons a on a.id = (e ->> 'id')::uuid where e ->> 'meal' is not null and internal.meal_cut(dt, internal.addon_json(a)) <= now() at time zone tz) then perform internal.fail('MEAL_LATE'); end if;
    return new;
  end if;
  select * into v from public.visits where id = new.visit_id;
  if v.status = 'confirmed' and v.pay_until is null then perform internal.tell_hour_meals(v, true, case when not cl then internal.uid() end); end if;
  return null;
end $$;
create function internal.tell_hour_meals(v public.visits, p_plus boolean, p_actor uuid) returns void language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare l text; ic text; u text; today_ boolean; td date := (now() at time zone internal.unit_tz(v.business_id))::date;
begin
  select string_agg(q.t || ', ' || internal.day_ua(q.d) || ': ' || q.n, '; ' order by q.d, q.t), min(q.meal), min(q.service_name), bool_or(q.d = td) into l, ic, u, today_ from (
    select e ->> 't' t, e ->> 'meal' meal, i.service_name, (e ->> 'n')::int n, (i.starts_at at time zone internal.unit_tz(v.business_id))::date d from public.visit_items i cross join lateral jsonb_array_elements(i.extras) e
      where i.visit_id = v.id and jsonb_typeof(i.extras) = 'array' and e ->> 'meal' is not null) q where q.d >= td;
  if l is not null then perform internal.tell_kind(v.business_id, case when today_ then 'meal_now' else 'meal' end, p_actor, null, 'meal-' || ic, case when p_plus then 'Нове замовлення на кухню: ' else 'Кухня, замовлення скасували: ' end || u, l || '. ' || v.client_name, 'kitchen'); end if;
exception when others then raise warning 'tell_hour_meals: %', sqlerrm;
end $$;
create trigger item_meals_cut before insert on public.visit_items for each row when (new.extras is not null and new.extras @> '[{"kind": "addon"}]') execute function internal.item_meals();
create trigger item_meals after insert on public.visit_items for each row when (new.extras is not null and new.extras @> '[{"kind": "addon"}]') execute function internal.item_meals();

create or replace function internal.visit_meals() returns trigger language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare s public.stays; z public.stays; a uuid; gone_ boolean := new.status in ('cancelled', 'no_show') and old.status in ('confirmed', 'cancel_requested') and old.pay_until is null; back_ boolean := new.status = 'confirmed' and new.pay_until is null and (old.pay_until is not null or old.status in ('cancelled', 'no_show'));
begin
  if not gone_ and not back_ then return null; end if; a := case when not internal.from_client(new.business_id) then internal.uid() end;
  select * into s from public.stays where visit_id = new.id; if s.visit_id is null then perform internal.tell_hour_meals(new, back_, a); return null; end if;
  if gone_ then perform internal.tell_meals(s, z, new, a); else perform internal.tell_meals(z, s, new, a); end if;
  return null;
end $$;

create or replace function public.meals_plan(p_business_id uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist,staff}');
  if p_from is null or p_to is null or p_to - p_from not between 0 and 31 then perform internal.fail('BAD_INPUT', 'range: up to 31 days'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('d', q.d, 'id', q.id, 'meal', q.meal, 'name', q.name, 'serve', q.serve, 'n', q.n, 'left', q.l, 'list', q.list) order by q.d, q.serve, q.name), '[]') from (
    select y.d, y.id, y.meal, y.name, y.serve, sum(y.n) n, coalesce(sum(y.n) filter (where z.visit_id is null), 0) l,
        jsonb_agg(jsonb_build_object('visit_id', y.visit_id, 'unit', y.unit, 'client', y.client, 'n', y.n, 'kids', y.kids, 'wish', y.wish, 'done', z.visit_id is not null) order by z.visit_id is not null, y.sort, y.unit) list
      from (select s.from_d + m.day d, m.id, m.meal, m.name, m.serve, m.n, v.id visit_id, u.name unit, v.client_name client, s.kids, m.wish, u.sort
          from public.stays s join public.visits v on v.id = s.visit_id join public.units u on u.id = s.unit_id cross join lateral internal.meal_plan(s) m
          where v.business_id = p_business_id and v.status in ('confirmed', 'completed') and v.pay_until is null and s.from_d <= p_to and s.to_d >= p_from and s.from_d + m.day between p_from and p_to
        union all select h.d, h.id, h.meal, h.name, h.serve, h.n, h.visit_id, h.unit, h.client, 0, null, 9999 from internal.hour_meals(p_business_id, p_from, p_to) h) y
      left join internal.served z on z.visit_id = y.visit_id and z.addon_id = y.id and z.d = y.d
      group by 1, 2, 3, 4, 5) q);
end $$;
do $do$ begin
  perform internal.patch('public.meal_served(uuid, uuid, date, boolean)', $p$if s.visit_id is null or not exists (select from internal.meal_plan(s) m where m.id = p_addon_id and s.from_d + m.day = p_d) then$p$,
    $p$if not (s.visit_id is not null and exists (select from internal.meal_plan(s) m where m.id = p_addon_id and s.from_d + m.day = p_d) or exists (select from internal.hour_meals(v.business_id, p_d, p_d) h where h.visit_id = v.id and h.id = p_addon_id)) then$p$);
end $do$;

create or replace function internal.tick_cook() returns void language plpgsql security definer set search_path to 'pg_catalog', 'public', 'internal', 'pg_temp' as $$
declare r record;
begin
  for r in select * from (select y.b, y.id, y.meal, min(y.nm) nm, min(y.serve) serve, sum(y.n) n, y.d, y.t from (
      select s.business_id b, m.id, m.meal, m.name nm, m.serve, m.n, l.now_::date d, l.now_::time t from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'completed') and v.pay_until is null
        cross join lateral (select now() at time zone internal.unit_tz(s.business_id) now_) l cross join lateral internal.meal_plan(s) m where s.state <> 'out' and s.from_d <= l.now_::date and s.to_d >= l.now_::date and s.from_d + m.day = l.now_::date
      union all select b.business_id, h.id, h.meal, h.name, h.serve, h.n, l.now_::date, l.now_::time from (select distinct business_id from public.addons where per = 'meal') b
        cross join lateral (select now() at time zone internal.unit_tz(b.business_id) now_) l cross join lateral internal.hour_meals(b.business_id, l.now_::date, l.now_::date) h) y group by 1, 2, 3, 7, 8) q
      where q.serve::time > q.t and q.serve::time - q.t <= interval '90 minutes' limit 500 loop
    insert into internal.cook_told values (r.b, r.id, r.d) on conflict do nothing;
    if found then perform internal.tell_kind(r.b, 'cook', null, null, 'meal-' || r.meal, 'Час готувати: ' || r.nm, 'Порцій: ' || r.n || ', подати о ' || r.serve, 'kitchen'); end if;
  end loop;
  delete from internal.cook_told where d < current_date - 3;
end $$;
revoke all on function internal.hour_meals(uuid, date, date), internal.item_meals(), internal.tell_hour_meals(public.visits, boolean, uuid) from public, anon, authenticated, service_role;
