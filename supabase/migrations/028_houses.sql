-- Версія 2.3.
--
-- БУДІВЛЯ (готель, корпус): сама не бронюється, вона лише збирає номери. На карті одна позначка, на дотик видно всі номери всередині.
-- ЧАН ЧИ САУНА БІЛЯ БУДИНОЧКА. Хто бронює (access, for_units) і скільки коштує (guest_free, ticket) тепер два окремі питання:
--   входить у ціну: access 'stay' + guest_free. Прив'язаний до одного житла окремо не бронюється, він просто там є; спільний для кількох бере час за 0;
--   за годину: ticket 'hour'; за добу: ticket 'day' + access 'stay'. Гість додає його на все проживання одним рядком {unit_id, whole: true},
--   ціна = кожна ніч за тарифом, вільний він має бути від заїзду до виїзду, тож двічі не продасться.
-- map.own: чан відʼєднано від будиночка на карті руками. Без own привʼязаний чан стоїть поруч сам, його x,y не важать.

create table public.houses (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade,
  name text not null check (length(name) between 1 and 80), note text, photos text[] not null default '{}' check (cardinality(photos) <= 5), map jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.houses (business_id);
alter table public.houses enable row level security;                                                    -- політик немає: лише функції
revoke all on public.houses from public, anon, authenticated;
alter table public.units add column house_id uuid references public.houses on delete set null;
create index on public.units (house_id) where house_id is not null;

create function internal.house_json(h public.houses) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', h.id, 'name', h.name, 'note', h.note, 'photos', h.photos, 'map', h.map) $$;

create function internal.map_spot(m jsonb) returns jsonb language plpgsql immutable as $$
begin
  if m is null or m = 'null' then return null; end if;
  perform internal.only_keys(m, '{x,y,m,own}', 'map');
  return jsonb_strip_nulls(jsonb_build_object('m', internal.jtext(m, 'm', 12, null), 'own', nullif(internal.jbool(m, 'own', false), false))) || jsonb_build_object('x', internal.jnum(m, 'x', 0, 100, null), 'y', internal.jnum(m, 'y', 0, 100, null));
end $$;

-- Новий номер у будівлі: чан, спільний для всіх її номерів, стає і його чаном
create function internal.house_join(p_house uuid, p_new uuid[]) returns void language plpgsql as $$
declare b uuid := (select business_id from public.houses where id = p_house); old uuid[];
begin
  old := array(select id from public.units where house_id = p_house and mode = 'night' and gone_at is null and not id = any (p_new));
  if cardinality(old) < 2 then return; end if;
  update public.units set for_units = for_units || p_new where business_id = b and gone_at is null and for_units @> old and not for_units && p_new;
end $$;

create function public.save_house(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p: {id?|new_id?, name, note?, photos?, map?, units?: [які номери всередині]}. Чого немає в p, те не змінюється
declare h public.houses; arr text[]; ids uuid[]; fresh uuid[]; isnew boolean := false;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p); perform internal.only_keys(p, '{id,new_id,name,note,photos,map,units}', 'house');
  select * into h from public.houses where id = coalesce(internal.juuid(p, 'id'), internal.juuid(p, 'new_id')) and business_id = p_business_id;
  if h.id is null then
    if internal.juuid(p, 'id') is not null then perform internal.fail('UNKNOWN_UNIT', 'house'); end if;
    if (select count(*) from public.houses where business_id = p_business_id) >= 200 then perform internal.fail('LIMIT_REACHED', 'houses'); end if;
    isnew := true; h.id := coalesce(internal.juuid(p, 'new_id'), gen_random_uuid()); h.photos := '{}';
    if exists (select from public.houses where id = h.id) then perform internal.fail('BAD_INPUT', 'new_id'); end if;
  end if;
  h.name := internal.jtext(p, 'name', 80, h.name); h.note := internal.jtext(p, 'note', 1000, h.note);
  if h.name is null then perform internal.fail('BAD_INPUT', 'name'); end if;
  if p ? 'photos' then
    if jsonb_typeof(p -> 'photos') <> 'array' or jsonb_array_length(p -> 'photos') > 5 then perform internal.fail('BAD_INPUT', 'photos'); end if;
    arr := array(select y from jsonb_array_elements_text(p -> 'photos') with ordinality q(y, o) order by o);
    if exists (select from unnest(arr) y where not internal.photo_ok(p_business_id, 'unit', y)) or (select count(distinct y) from unnest(arr) y) <> cardinality(arr) then perform internal.fail('BAD_INPUT', 'photos'); end if;
    h.photos := arr;
  end if;
  if p ? 'map' then h.map := internal.map_spot(p -> 'map'); end if;
  if isnew then insert into public.houses (id, business_id, name, note, photos, map) values (h.id, p_business_id, h.name, h.note, h.photos, h.map);
  else update public.houses set name = h.name, note = h.note, photos = h.photos, map = h.map where id = h.id; end if;
  if p ? 'units' then
    if jsonb_typeof(p -> 'units') <> 'array' then perform internal.fail('BAD_INPUT', 'units'); end if;
    ids := array(select distinct y::uuid from jsonb_array_elements_text(p -> 'units') y);
    if exists (select from unnest(ids) y where not exists (select from public.units w where w.id = y and w.business_id = p_business_id and w.gone_at is null)) then perform internal.fail('UNKNOWN_UNIT', 'units'); end if;
    fresh := array(select id from public.units where id = any (ids) and house_id is distinct from h.id and mode = 'night');
    -- Номер здають і на ніч, і на години: це два рядки одного ресурсу, у будівлі вони разом
    update public.units u set house_id = null where u.house_id = h.id and not exists (select from public.units w where w.id = any (ids) and w.resource_id = u.resource_id);
    perform internal.house_join(h.id, fresh);
    update public.units u set house_id = h.id where u.business_id = p_business_id and u.house_id is distinct from h.id and exists (select from public.units w where w.id = any (ids) and w.resource_id = u.resource_id);
  end if;
  return jsonb_build_object('id', h.id);
end $$;
create function public.delete_house(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Зникає лише будівля: номери, їхні ціни й бронювання лишаються
declare b uuid := (select business_id from public.houses where id = p_id);
begin
  if b is null then perform internal.fail('UNKNOWN_UNIT', 'house'); end if;
  perform internal.config_lock(b); delete from public.houses where id = p_id;
  return jsonb_build_object('id', p_id);
end $$;
revoke all on function public.save_house(uuid, jsonb), public.delete_house(uuid) from public, anon, authenticated;
grant execute on function public.save_house(uuid, jsonb), public.delete_house(uuid) to authenticated, service_role;

select internal.patch('internal.put_unit(public.units)', 'pet_per = u.pet_per, map = u.map,', 'pet_per = u.pet_per, map = u.map, house_id = u.house_id,');
select internal.patch('internal.sync_pair(uuid)', 'w.map := s.map;', 'w.map := s.map; w.house_id := s.house_id;');
select internal.patch('internal.unit_core(public.units, boolean)', $p$'map', u.map,$p$, $p$'map', u.map, 'house_id', u.house_id,$p$);
select internal.patch('internal.cfg_stay(uuid, boolean)', $p$'units_manual', (select$p$, $p$'houses', (select coalesce(jsonb_agg(internal.house_json(h) order by h.created_at, h.id), '[]') from public.houses h where h.business_id = p_business), 'units_manual', (select$p$);
select internal.patch('internal.pub_stay(uuid)', $p$'addons', (select$p$, $p$'houses', (select coalesce(jsonb_agg(internal.house_json(h) order by h.created_at, h.id), '[]') from public.houses h where h.business_id = p_business and exists (select from public.units u where u.house_id = h.id and u.gone_at is null and not u.hidden)), 'addons', (select$p$);

-- ---------- Обʼєкт: будівля, місце на карті, чан за добу, 1–8 годин ----------
do $do$
declare fn text := 'internal.save_unit_core(uuid, jsonb)';
begin
  perform internal.patch(fn, $p$if u.map is not null then perform internal.only_keys(u.map, '{x,y,m}', 'map'); u.map := jsonb_strip_nulls(jsonb_build_object('m', internal.jtext(u.map, 'm', 12, null))) || jsonb_build_object('x', internal.jnum(u.map, 'x', 0, 100, null), 'y', internal.jnum(u.map, 'y', 0, 100, null)); end if;$p$, $p$u.map := internal.map_spot(u.map);$p$);
  perform internal.patch(fn, $p$u.min_nights := 1; u.max_hours := 6;$p$, $p$u.min_nights := 1; u.max_hours := coalesce((t ->> 'max_hours')::int, 6);$p$);
  perform internal.patch(fn, $p$u.lounger_price := 0; u.ticket := 'hour'; end if;$p$, $p$u.lounger_price := 0; if u.access <> 'stay' or u.guest_free then u.ticket := 'hour'; end if; end if;$p$);
  perform internal.patch(fn, $p$perform set_config('hodynka.unit', 'on', true);$p$, $p$if p ? 'house_id' then
    u.house_id := internal.juuid(p, 'house_id');
    if u.house_id is not null and not exists (select from public.houses where id = u.house_id and business_id = p_business_id) then perform internal.fail('UNKNOWN_UNIT', 'house_id'); end if;
    if not isnew and u.mode = 'night' and u.house_id is distinct from (select house_id from public.units where id = u.id) then perform internal.house_join(u.house_id, array[u.id]); end if;
  end if;
  perform set_config('hodynka.unit', 'on', true);$p$);
  perform internal.patch(fn, $p$perform set_config('hodynka.unit', '', true);$p$, $p$perform set_config('hodynka.unit', '', true);
  if isnew and u.house_id is not null and u.mode = 'night' then perform internal.house_join(u.house_id, ids); end if;$p$);
  fn := 'internal.unit_kind(text)';
  perform internal.patch(fn, '"name":"Сауна","guests":6,"price":700,"min_hours":2', '"name":"Сауна","guests":6,"price":700,"min_hours":1,"max_hours":8');
  perform internal.patch(fn, '"name":"Чан","guests":6,"price":600,"min_hours":2', '"name":"Чан","guests":6,"price":600,"min_hours":1,"max_hours":8');
  perform internal.patch(fn, '"name":"Альтанка","guests":10,"price":250,"min_hours":2', '"name":"Альтанка","guests":10,"price":250,"min_hours":1,"max_hours":8');
end $do$;

-- «І так, і так» → спільний: спершу прибираємо другий спосіб, бо спільне буває лише на години
select internal.patch('public.save_unit(uuid, jsonb)', $p$if jsonb_typeof(p -> 'pair') is distinct from 'object' then return$p$, $p$if p -> 'pair' = 'null' and p -> 'shared' = 'true' and p ? 'id' then perform internal.save_unit_pair(p_business_id, jsonb_build_object('id', p -> 'id', 'pair', null)); end if;
  if jsonb_typeof(p -> 'pair') is distinct from 'object' then return$p$);

-- ---------- Чан на все проживання й чан, що входить у ціну ------------------
create function internal.whole_price(h public.units, p_from date, p_to date) returns bigint language plpgsql stable as $$
-- Доба чана: ніч за тарифом, вихідні це пʼятниця й субота, як у житла
begin
  h.mode := 'night';
  return (select sum((internal.unit_rate(h, d::date) ->> 'p')::bigint) from generate_series(p_from, p_to - 1, interval '1 day') d);
end $$;
create function internal.sole(h public.units) returns boolean language sql immutable as $$
  -- Стоїть біля одного житла й входить у його ціну: окремо часу не просить
  select h.mode = 'hour' and h.access = 'stay' and h.guest_free and not h.shared and cardinality(h.for_units) = 1 $$;
do $do$
declare fn text := 'internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)';
begin
  perform internal.patch('internal.stay_input(jsonb, text, boolean)', $p$u := internal.juuid(e, 'unit_id'); n := internal.jint(e, 'duration_min'$p$, $p$u := internal.juuid(e, 'unit_id');
      if internal.jbool(e, 'whole', false) then
        if u is null then perform internal.fail('BAD_INPUT', 'hours'); end if;
        a := a || jsonb_build_object('unit_id', u, 'whole', true); continue;
      end if;
      n := internal.jint(e, 'duration_min'$p$);
  perform internal.patch(fn, $p$left_ int := 0; raw bigint;$p$, $p$left_ int := 0; raw bigint; whole_ boolean;$p$);
  perform internal.patch(fn, $p$st := (e ->> 'start')::timestamptz; mins := (e ->> 'duration_min')::int; q := null;$p$, $p$whole_ := coalesce((e ->> 'whole')::boolean, false); st := case when whole_ then a else (e ->> 'start')::timestamptz end; mins := case when whole_ then extract(epoch from z - a)::int / 60 else (e ->> 'duration_min')::int end; q := null;$p$);
  perform internal.patch(fn, $p$if h.id is null or h.access = 'free' and q is null then perform internal.fail('UNKNOWN_UNIT', 'hours'); end if;$p$, $p$if h.id is null or h.access = 'free' and q is null then perform internal.fail('UNKNOWN_UNIT', 'hours'); end if;
    if h.shared and whole_ or q is null and p_public and not h.shared and (h.ticket = 'day') <> whole_ and not exists (select from jsonb_array_elements(coalesce(s.hours, '[]')) y where y ->> 'unit_id' = h.id::text) then perform internal.fail('BAD_INPUT', 'whole'); end if;$p$);
  perform internal.patch(fn, $p$if q is not null then raw := (q ->> 'raw')::bigint;$p$, $p$if whole_ and q is null then
      raw := internal.whole_price(h, d0, d1);
      if internal.unit_busy(h.resource_id, st, f + make_interval(mins => h.gap_min), s.visit_id) && tstzrange(st, f + make_interval(mins => h.gap_min)) then if why is null then why := 'SLOT_TAKEN'; hint := internal.local(st, tz_); end if; end if;
    elsif q is not null then raw := (q ->> 'raw')::bigint;$p$);
  perform internal.patch(fn, $p$lines := lines || jsonb_build_object('t', h.name, 'n', round(mins / 60.0, 2), 'price', case when inc = 0 then round(raw * 60.0 / mins)::bigint end,$p$, $p$lines := lines || jsonb_build_object('t', h.name, 'n', case when whole_ then n else round(mins / 60.0, 2) end, 'price', case when whole_ then case when raw % n = 0 then raw / n end when inc = 0 then round(raw * 60.0 / mins)::bigint end,$p$);
  perform internal.patch(fn, $p$'kind', case when inc = mins or raw = 0 then 'included' else 'hour' end);$p$, $p$'kind', case when inc = mins or raw = 0 then 'included' when whole_ then 'whole' else 'hour' end);$p$);
  perform internal.patch(fn, $p$'dur', mins, 'people', m, 'beds', need_beds, 'raw', raw,$p$, $p$'dur', mins, 'whole', whole_, 'people', m, 'beds', need_beds, 'raw', raw,$p$);
  perform internal.patch('public.stay_more(uuid, text)', $p$and internal.pair_of(h) is null)$p$, $p$and internal.pair_of(h) is null and not internal.sole(h) and (h.shared or h.ticket = 'hour'))$p$);
end $do$;

select internal.patch('internal.vis_stay(uuid)', $p$'duration_min', h -> 'dur',$p$, $p$'duration_min', h -> 'dur', 'whole', coalesce(h -> 'whole', 'false'),$p$);

-- ---------- Контакти закладу ------------------------------------------------
alter table internal.extra add column tg text check (tg ~ '^[A-Za-z0-9_]{4,32}$'), add column viber text check (viber ~ '^[+][0-9]{8,15}$'), add column mail text check (mail ~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+[.][^[:space:]@<>"]{2,}$' and length(mail) <= 120);
select internal.patch('internal.save_extra(uuid, jsonb)', $p$insta = internal.jtext(x, 'insta', 300, e.insta) where$p$, $p$insta = internal.jtext(x, 'insta', 300, e.insta), tg = internal.jtext(x, 'tg', 32, e.tg), viber = internal.jphone(x, 'viber', e.viber), mail = internal.jtext(x, 'mail', 120, e.mail) where$p$);
select internal.patch('internal.cfg_extra(uuid, boolean)', $p$'insta', e.insta,$p$, $p$'insta', e.insta, 'tg', e.tg, 'viber', e.viber, 'mail', e.mail,$p$);
select internal.patch('internal.pub_extra(uuid)', $p$'insta', e.insta,$p$, $p$'insta', e.insta, 'tg', e.tg, 'viber', e.viber, 'mail', e.mail,$p$);

-- ---------- Видалення з поверненням за 30 днів ------------------------------
-- Видалений бізнес нічого не втрачає: доступи команди складено в trash, сторінку закрито, посилання звільнено. Без доступів його ніде не видно
-- й нічого в ньому не змінити. Повернули: усе стоїть, як було, разом із майбутніми бронюваннями. Минуло 30 днів: internal.empty_trash стирає назавжди.
-- Видалений акаунт: те саме з усіма його бізнесами. Хто за ці 30 днів знову зайшов, того акаунт лишається.
create table internal.trash (
  business_id uuid primary key references public.businesses on delete cascade, user_id uuid not null, at timestamptz not null default now(),
  slug text not null, status public.business_status not null, reason text, online boolean not null, members jsonb not null
);
create table internal.trash_users (user_id uuid primary key, at timestamptz not null default now());
do $do$ declare t text; begin foreach t in array array['internal.trash', 'internal.trash_users'] loop
  execute format('alter table %s enable row level security', t); execute format('revoke all on %s from public, anon, authenticated', t); end loop; end $do$;

create function internal.to_trash(p_business uuid, p_user uuid) returns void language plpgsql as $$
declare b public.businesses;
begin
  select * into b from public.businesses where id = p_business for no key update;
  insert into internal.trash (business_id, user_id, slug, status, reason, online, members)
    values (b.id, p_user, b.slug, b.status, b.status_reason, b.online_enabled, (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.memberships m where m.business_id = b.id));
  update public.businesses set slug = 'deleted-' || replace(b.id::text, '-', ''), status = 'suspended', status_reason = 'in trash', online_enabled = false where id = b.id;
  update public.staff_invites set status = 'revoked' where business_id = b.id and status = 'pending';
  delete from public.memberships where business_id = b.id;
end $$;

create function internal.erase_business(b uuid) returns void language plpgsql as $$
-- Назавжди: особисті дані стерто, майбутні записи скасовано. Порядок блокувань той самий, що й в інших функціях
declare r uuid[];
begin
  perform 1 from public.businesses where id = b for no key update;
  perform 1 from public.class_sessions where business_id = b order by id for no key update;
  perform 1 from public.visits where business_id = b order by id for no key update;
  select coalesce(array_agg(id), '{}') into r from public.resources where business_id = b;
  perform internal.lock_resources(r);
  update public.class_seats set status = 'cancelled' where business_id = b and status <> 'cancelled';
  update public.class_sessions set status = 'cancelled' where business_id = b and status = 'active' and starts_at > now();
  update public.allocations set active = false where business_id = b and active and upper(during) > now();
  update public.timeoffs set active = false, reason = null where business_id = b;
  update public.visits set client_name = 'Клієнт', client_comment = null, staff_notes = null,
      cancel_reason = case when status in ('confirmed', 'waitlisted', 'cancel_requested') and starts_at > now() then 'Бізнес припинив роботу' end,
      cancelled_at = case when status in ('confirmed', 'waitlisted', 'cancel_requested') and starts_at > now() then now() else cancelled_at end,
      version = version + 1, updated_at = now(),
      status = case when status in ('confirmed', 'waitlisted', 'cancel_requested') and starts_at > now() then 'cancelled' else status end where business_id = b;
  update public.clients set name = 'Клієнт', phone = null, email = null, staff_notes = null where business_id = b;
  update public.resources set name = 'Майстер', active = false where business_id = b and kind = 'staff';
  update public.staff_invites set name = 'Майстер', status = case when status = 'pending' then 'revoked' else status end where business_id = b;
  update public.hours_exceptions set note = null where business_id = b;
  update public.locations set name = 'Видалений бізнес', address = null where business_id = b;
  delete from public.houses where business_id = b;
  -- На цю причину чекають решта частин: гроші, відгуки, картки, лист очікування самі стирають своє
  update public.businesses set name = 'Видалений бізнес', slug = 'deleted-' || replace(b::text, '-', ''), phone = null, status = 'suspended', status_reason = 'owner deleted account', online_enabled = false where id = b;
  delete from public.memberships where business_id = b;
  delete from internal.trash where business_id = b;
  delete from public.idempotency_keys where business_id = b;                  -- у відповідях є імена
  delete from public.audit_log where business_id = b;                         -- і у старих версіях рядків
end $$;
create function internal.erase_user(u uuid) returns void language plpgsql as $$
begin
  delete from public.memberships where user_id = u;
  delete from public.customer_accounts where id = u;                          -- записи лишаються в бізнесів, без зв'язку з акаунтом
  delete from public.platform_admins where user_id = u;
  delete from public.users where id = u;                                      -- разом із запрошеннями й токенами новин
  delete from internal.trash_users where user_id = u;
  delete from auth.users where id = u;                                        -- сесії й identities зникають каскадом
end $$;

create function internal.empty_trash(p_age interval default interval '30 days') returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare x record;
begin
  for x in select business_id b from internal.trash where at <= now() - p_age order by at limit 50 loop
    begin perform internal.erase_business(x.b); exception when others then raise warning 'trash %: %', x.b, sqlerrm; end;
  end loop;
  -- Акаунт стираємо, лише коли його бізнесів у кошику вже немає і людина відтоді не заходила
  for x in select t.user_id u, exists (select from auth.users a where a.id = t.user_id and a.last_sign_in_at > t.at) or exists (select from public.memberships m where m.user_id = t.user_id) back
      from internal.trash_users t where t.at <= now() - p_age and not exists (select from internal.trash z where z.user_id = t.user_id) limit 50 loop
    begin if x.back then delete from internal.trash_users where user_id = x.u; else perform internal.erase_user(x.u); end if; exception when others then raise warning 'trash user %: %', x.u, sqlerrm; end;
  end loop;
end $$;
drop function internal.clean();
create function internal.clean() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.empty_trash();
  delete from public.audit_log where at < now() - interval '6 months';
  delete from public.idempotency_keys where created_at < now() - interval '30 days';
  delete from public.online_usage where day < current_date - 30;
  delete from internal.guard where at < now() - interval '24 hours';
end $$;
revoke all on function internal.clean() from public, anon, authenticated;

create or replace function public.delete_my_account() returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Бізнеси, де я ЄДИНИЙ власник, іде в кошик разом з акаунтом: 30 днів усе можна повернути. З решти бізнесів я просто виходжу.
-- Немає бізнесів (клієнт, майстер): повертати нічого, акаунт стираємо одразу
declare u uuid := internal.uid(); b uuid; n int := 0;
begin
  if u is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  for b in select x.id from public.businesses x join public.memberships m on m.business_id = x.id where m.user_id = u and m.role = 'owner' order by x.id for no key update of x loop
    continue when exists (select from public.memberships where business_id = b and role = 'owner' and user_id <> u);
    perform internal.to_trash(b, u); n := n + 1;
  end loop;
  if exists (select from internal.trash where user_id = u) then
    delete from public.memberships where user_id = u; delete from public.news_tokens where user_id = u;
    insert into internal.trash_users (user_id) values (u) on conflict (user_id) do update set at = now();
    return jsonb_build_object('deleted', true, 'closed_businesses', n, 'until', (now() + interval '30 days')::date);
  end if;
  perform internal.erase_user(u);
  return jsonb_build_object('deleted', true, 'closed_businesses', n);
end $$;

create function public.delete_business(p_business_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.need_role(p_business_id, '{owner}'); perform internal.to_trash(p_business_id, internal.uid());
  return jsonb_build_object('id', p_business_id, 'until', (now() + interval '30 days')::date);
end $$;
create function public.restore_business(p_business_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare u uuid := internal.uid(); t internal.trash; s text; n int := 1;
begin
  if u is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  select * into t from internal.trash where business_id = p_business_id for update;
  if t.business_id is null or not internal.my_trash(t, u) then perform internal.fail('NOT_FOUND', 'business'); end if;
  s := t.slug; while exists (select from public.businesses where slug = s) loop n := n + 1; s := left(t.slug, 58) || '-' || n; end loop;      -- посилання тим часом могли зайняти
  update public.businesses set slug = s, status = t.status, status_reason = t.reason, online_enabled = t.online where id = t.business_id;
  insert into public.memberships select m.* from jsonb_populate_recordset(null::public.memberships, t.members) m join public.users x on x.id = m.user_id on conflict do nothing;
  delete from internal.trash where business_id = t.business_id; delete from internal.trash_users where user_id = u;
  return jsonb_build_object('business_id', t.business_id, 'slug', s);
end $$;
create function internal.my_trash(t internal.trash, u uuid) returns boolean language sql immutable as $$
  select exists (select from jsonb_array_elements(t.members) m where m ->> 'user_id' = u::text and m ->> 'role' = 'owner') $$;
revoke all on function internal.my_trash(internal.trash, uuid), internal.to_trash(uuid, uuid), internal.erase_business(uuid), internal.erase_user(uuid), internal.empty_trash(interval), internal.whole_price(public.units, date, date), internal.sole(public.units),
  internal.house_json(public.houses), internal.map_spot(jsonb), internal.house_join(uuid, uuid[]), public.delete_my_account(), public.delete_business(uuid), public.restore_business(uuid) from public, anon, authenticated;
grant execute on function public.delete_my_account(), public.delete_business(uuid), public.restore_business(uuid) to authenticated, service_role;
select internal.patch('public.app_me()', $p$'customer', (select$p$, $p$'deleted', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'logo', b.logo, 'until', (t.at + interval '30 days')::date,
          'ahead', (select count(*) from public.visits v where v.business_id = b.id and v.status = 'confirmed' and v.starts_at > now())) order by t.at desc, b.name), '[]') from internal.trash t join public.businesses b on b.id = t.business_id where internal.my_trash(t, internal.uid())),
    'customer', (select$p$);
-- Поки бізнес у кошику, гостям не нагадуємо про візит, якого може й не бути
select internal.patch('internal.tick_extra()', $p$where v.id = t.visit_id and v.status = 'confirmed'$p$, $p$where v.id = t.visit_id and not exists (select from internal.trash z where z.business_id = v.business_id) and v.status = 'confirmed'$p$);
select internal.patch('public.notify_take(text)', $p$if m.visit_id is null or v.starts_at < now()$p$, $p$if m.visit_id is null or o.kind <> 'cancelled' and exists (select from internal.trash z where z.business_id = v.business_id) or v.starts_at < now()$p$);
