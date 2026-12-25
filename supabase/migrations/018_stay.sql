-- Версія 2.0: оренда. Місця за ніч (будиночок, квартира, номер, хостел, купол, намет) і за годину (сауна, чан, альтанка, басейн).
--
-- ГОЛОВНЕ. Місце = ресурс kind 'room' + прихована послуга, тож зайнятість тримає той самий allocations_no_overlap,
-- а перебування = звичайний візит: скасування, листи, передоплата, знижки, гроші й аналітика працюють самі.
--   * За годину: звичайна послуга без майстра. Її бронює create_booking, вільний час дає get_free_slots, ціну вихідних і сезонів додає
--     internal.plan, тому показана й записана суми не розходяться.
--   * За ніч: послуга з spans_closed_hours і без майстра. Звичайний планувальник її не приймає (CONFIG_ERROR), тож повз create_stay не записатися,
--     а графік роботи закладу на ночі не впливає (internal.conflicts такі послуги пропускає). Перенесення: лише stay_change.
-- Ціну завжди рахує internal.stay_calc: і підрахунок, і бронювання, і зміна. Умови на момент бронювання лежать у stays.terms:
-- подорожчання не змінює того, що вже обіцяли гостю.
-- Блокування: ключ повтору → візит → ресурси (за id, одним запитом) → клієнт, як усюди.
-- Коди дверей і Wi-Fi: лише internal.unit_json(…, true) для команди і stay_info для гостя. Таблиця units навмисно без журналу змін.
-- Місце для Booking і Airbnb: stays.channel + ext_ref (бронювання ззовні), а зайняті ними дати можна класти звичайним блокуванням (timeoffs).

create table public.units (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  resource_id uuid not null unique, service_id uuid not null unique,
  kind text not null check (kind in ('cabin', 'flat', 'bed', 'bunk', 'dome', 'tent', 'sauna', 'tub', 'gazebo', 'pool', 'other')),
  mode text not null check (mode in ('night', 'hour')),
  name text not null, note text,
  guests int not null check (guests between 1 and 1000), guests_in int not null check (guests_in between 1 and guests),
  extra_guest bigint not null default 0 check (extra_guest >= 0),
  price bigint not null check (price >= 0), price_weekend bigint check (price_weekend >= 0),
  cleaning bigint not null default 0 check (cleaning >= 0), deposit bigint not null default 0 check (deposit >= 0),
  min_nights int not null default 1 check (min_nights between 1 and 90), min_nights_weekend int check (min_nights_weekend between 1 and 90),
  min_hours int not null default 1 check (min_hours between 1 and 24), max_hours int not null default 6 check (max_hours between min_hours and 24),
  gap_min int not null default 0 check (gap_min between 0 and 1440),
  check_in time not null default '14:00', check_out time not null default '11:00',
  cancel_hours int check (cancel_hours between 0 and 8760),                      -- null = як у закладу
  amenities text[] not null default '{}', rules jsonb not null default '{}', photos text[] not null default '{}' check (cardinality(photos) <= 5),
  link text, map jsonb, hidden boolean not null default false, sort int not null default 0,
  arrival text, door_code text, wifi_name text, wifi_pass text,
  dirty boolean not null default false, cleaned_at timestamptz, cleaned_by uuid,
  gone_at timestamptz,                                                           -- прибрали зовсім; старі бронювання лишаються
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, resource_id) references public.resources (business_id, id),
  foreign key (business_id, service_id) references public.services (business_id, id),
  check (case when kind in ('cabin', 'flat', 'bed', 'bunk', 'dome', 'tent') then mode = 'night' when kind in ('sauna', 'tub', 'gazebo', 'pool') then mode = 'hour' else true end)
);
create index on public.units (business_id);

-- unit_ids порожній = усі місця. to_d включно: остання ніч (або останній день) сезону
create table public.seasons (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade,
  name text not null, from_d date not null, to_d date not null, unit_ids uuid[] not null default '{}',
  price bigint check (price >= 0), percent int check (percent between -90 and 500), min_nights int check (min_nights between 1 and 90),
  created_at timestamptz not null default clock_timestamp(), check (to_d >= from_d), check (price is null or percent is null)
);
create index on public.seasons (business_id, to_d);
create table public.addons (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade,
  name text not null, icon text, price bigint not null check (price >= 0), per text not null check (per in ('once', 'night', 'guest', 'guest_night')),
  max_qty int not null default 1 check (max_qty between 1 and 999), unit_ids uuid[] not null default '{}', active boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.addons (business_id);
create table public.packages (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade,
  name text not null, text text, unit_ids uuid[] not null default '{}', min_nights int not null default 1 check (min_nights between 1 and 90),
  addon_ids uuid[] not null default '{}', hour_unit_id uuid, hours int check (hours between 1 and 24), price bigint not null check (price >= 0),
  active boolean not null default true, created_at timestamptz not null default clock_timestamp(),
  check ((hour_unit_id is null) = (hours is null)),
  foreign key (business_id, hour_unit_id) references public.units (business_id, id)
);
create index on public.packages (business_id);

create table public.stays (
  visit_id uuid primary key references public.visits on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  unit_id uuid not null,
  from_d date not null, to_d date not null, out_at timestamptz not null,
  guests int not null, kids int not null default 0,
  check_in time not null, check_out time not null, late_out time,
  ask jsonb not null,                                      -- що обрав гість (форма p, перевірена)
  terms jsonb not null,                                    -- ціни й умови на момент бронювання
  hours jsonb not null default '[]', lines jsonb not null, deposit bigint not null default 0,
  deposit_state text not null default 'none' check (deposit_state in ('none', 'held', 'returned', 'kept')),
  state text not null default 'booked' check (state in ('booked', 'in', 'out')),
  channel text not null default 'own', ext_ref text,       -- майбутня синхронізація: 'booking', 'airbnb' і номер бронювання там
  foreign key (business_id, unit_id) references public.units (business_id, id),
  check (to_d > from_d), check (kids between 0 and guests)
);
create index on public.stays (business_id, to_d);
create index on public.stays (unit_id, to_d);
create index stays_open on public.stays (out_at) where state <> 'out';
create unique index stays_ext on public.stays (unit_id, channel, ext_ref) where ext_ref is not null;

-- Окремий запис у сауну чи чан: яке це місце і яка частина суми прибирання. Запамʼятовуємо одразу: ціни місця потім зміняться, а бронювання ні
alter table public.visit_items add column hour_unit uuid, add column hour_fee bigint not null default 0;
create index visit_items_hour on public.visit_items (visit_id) where hour_unit is not null;
create function internal.hour_item() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  select u.id, least(u.cleaning, new.price) into new.hour_unit, new.hour_fee from public.units u where u.service_id = new.service_id and u.mode = 'hour';
  new.hour_fee := coalesce(new.hour_fee, 0);
  return new;
end $$;
create trigger hour_item before insert on public.visit_items for each row execute function internal.hour_item();

alter table public.businesses add column territory jsonb;                        -- {on, photo, items}: карта території, у кожного своя

do $$ declare t text; begin
  foreach t in array array['units', 'seasons', 'addons', 'packages', 'stays'] loop
    execute format('alter table public.%I enable row level security', t);                -- політик немає: лише функції
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- =====================================================================
--  ДРІБНЕ
-- =====================================================================
create function internal.hm(t time) returns text language sql immutable as $$ select to_char(t, 'HH24:MI') $$;

create function internal.jtime(p jsonb, k text, p_dflt time) returns time language plpgsql immutable as $$
begin
  if not p ? k then return p_dflt; end if;
  if p -> k = 'null' then return null; end if;
  if jsonb_typeof(p -> k) <> 'string' or p ->> k !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then perform internal.fail('BAD_INPUT', k); end if;
  return (p ->> k)::time;
end $$;

-- Число з карти: лише справжнє число в межах, не довше двох знаків після коми
create function internal.jnum(p jsonb, k text, p_lo numeric, p_hi numeric, p_dflt numeric) returns numeric language plpgsql immutable as $$
declare r numeric;
begin
  if not p ? k then
    if p_dflt is null then perform internal.fail('BAD_INPUT', k); end if;
    return p_dflt;
  end if;
  if jsonb_typeof(p -> k) <> 'number' then perform internal.fail('BAD_INPUT', k); end if;
  r := (p ->> k)::numeric;
  if r not between p_lo and p_hi then perform internal.fail('BAD_INPUT', format('%s: %s..%s', k, p_lo, p_hi)); end if;
  return trim_scale(round(r, 2));
end $$;

create function internal.only_keys(p jsonb, p_keys text[], p_field text) returns void language plpgsql immutable as $$
begin
  if jsonb_typeof(p) is distinct from 'object' or exists (select from jsonb_object_keys(p) k where not k = any (p_keys)) then perform internal.fail('BAD_INPUT', p_field); end if;
end $$;

create function internal.unit_tz(p_business uuid) returns text language sql stable as $$ select internal.loc_tz(internal.main_location(p_business)) $$;

-- Чи може персонал за стійкою; сторінка запису, відкрита власником, поводиться як у гостя
create function internal.stay_public(p_business uuid) returns boolean language sql stable as $$
  select internal.from_client(p_business) or not internal.has_role(p_business, '{owner,admin,receptionist}')
$$;

-- Таблиці цін і власні послуги місць міняє лише save_unit: інакше «Послуги» чи «Кабінети» старої версії зламали б місце
create function internal.unit_guard() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare o jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end); hit boolean;
begin
  if coalesce(current_setting('hodynka.unit', true), '') <> 'on' then
    hit := case tg_table_name
      when 'services' then exists (select from public.units where service_id = (o ->> 'id')::uuid)
      when 'resources' then exists (select from public.units where resource_id = (o ->> 'id')::uuid)
      when 'resource_components' then exists (select from public.units where resource_id = (o ->> 'parent_id')::uuid)
      when 'requirement_resources' then exists (select from public.units u join public.service_resource_requirements q on q.service_id = u.service_id where q.id = (o ->> 'requirement_id')::uuid)
      else exists (select from public.units where service_id = (o ->> 'service_id')::uuid) end;
    if hit then perform internal.fail('USE_UNIT'); end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger unit_guard before update or delete on public.services for each row execute function internal.unit_guard();
create trigger unit_guard before update of name, active, kind, bookable_online, location_id, pool_id on public.resources for each row
  when ((old.name, old.active, old.kind, old.bookable_online, old.location_id, old.pool_id) is distinct from (new.name, new.active, new.kind, new.bookable_online, new.location_id, new.pool_id)) execute function internal.unit_guard();
create trigger unit_guard_drop before delete on public.resources for each row execute function internal.unit_guard();
create trigger unit_guard before insert on public.resource_components for each row execute function internal.unit_guard();
create trigger unit_guard before insert or update or delete on public.service_segments for each row execute function internal.unit_guard();
create trigger unit_guard before insert or update or delete on public.service_resource_requirements for each row execute function internal.unit_guard();
create trigger unit_guard before insert or update or delete on public.requirement_resources for each row execute function internal.unit_guard();
create trigger unit_guard before insert or update on public.service_staff for each row execute function internal.unit_guard();
create trigger unit_guard before insert or update on public.service_levels for each row execute function internal.unit_guard();

-- Власник видалив акаунт: коди, адреси й фото зникають разом із рештою особистого
create function internal.forget_units() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  update public.units set note = null, arrival = null, door_code = null, wifi_name = null, wifi_pass = null, link = null, photos = '{}', hidden = true where business_id = new.id;
  update public.businesses set territory = null where id = new.id and territory is not null;
  return null;
end $$;
create trigger forget_units after update of status_reason on public.businesses for each row
  when (new.status_reason = 'owner deleted account' and old.status_reason is distinct from new.status_reason) execute function internal.forget_units();

-- Ті самі правила сховища, плюс фото місць (unit-…) і план території (map-…)
create or replace function internal.may_add_photo(p_name text) returns boolean
language plpgsql volatile security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare folder text := split_part(p_name, '/', 1); k text := substring(p_name from '^[0-9a-f-]{36}/(cover|logo|work|face|unit|map)-[a-z0-9]{8,40}[.]jpg$');
begin
  if k is null or not internal.my_photo(p_name) then return false; end if;
  -- Черга: кілька фото водночас не проскочать повз ліміт
  perform pg_advisory_xact_lock(hashtextextended('photos/' || folder, 0));
  return (select count(*) from storage.objects o where o.bucket_id = 'photos' and o.name like folder || '/' || k || '-%')
    < case k when 'work' then 20 when 'face' then 60 when 'unit' then 20 + 5 * (select count(*) from public.units u where u.business_id = folder::uuid and u.gone_at is null) else 3 end;
end $$;

-- =====================================================================
--  ФОРМА ВІДПОВІДЕЙ
-- =====================================================================
create function internal.unit_json(u public.units, p_team boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('id', u.id, 'service_id', u.service_id, 'kind', u.kind, 'by', u.mode, 'name', u.name, 'note', u.note, 'guests', u.guests, 'guests_in', u.guests_in, 'extra_guest', u.extra_guest,
      'price', u.price, 'price_weekend', u.price_weekend, 'cleaning', u.cleaning, 'deposit', u.deposit, 'min_nights', u.min_nights, 'min_nights_weekend', u.min_nights_weekend, 'min_hours', u.min_hours, 'max_hours', u.max_hours,
      'gap_min', u.gap_min, 'check_in', internal.hm(u.check_in), 'check_out', internal.hm(u.check_out), 'cancel_hours', u.cancel_hours, 'amenities', u.amenities,
      'rules', '{"pets": false, "smoking": false, "kids": true, "party": false, "quiet": null}'::jsonb || u.rules, 'photos', u.photos, 'link', u.link, 'map', u.map, 'sort', u.sort)
    || case when p_team then jsonb_build_object('hidden', u.hidden, 'resource_id', u.resource_id, 'arrival', u.arrival, 'door_code', u.door_code, 'wifi_name', u.wifi_name, 'wifi_pass', u.wifi_pass, 'dirty', u.dirty) else '{}' end
$$;
create function internal.season_json(s public.seasons) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'from', s.from_d, 'to', s.to_d, 'unit_ids', s.unit_ids, 'price', s.price, 'percent', s.percent, 'min_nights', s.min_nights) $$;
create function internal.addon_json(a public.addons) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', a.id, 'name', a.name, 'icon', a.icon, 'price', a.price, 'per', a.per, 'max_qty', a.max_qty, 'unit_ids', a.unit_ids, 'active', a.active) $$;
create function internal.package_json(k public.packages) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', k.id, 'name', k.name, 'text', k.text, 'unit_ids', k.unit_ids, 'min_nights', k.min_nights, 'addon_ids', k.addon_ids, 'hour_unit_id', k.hour_unit_id, 'hours', k.hours, 'price', k.price, 'active', k.active) $$;

create or replace function internal.cfg_stay(p_business uuid, p_admin boolean) returns jsonb language plpgsql stable as $$
-- Немає оренди = немає й ключів: решта закладів нічого не помічає. units_gone: видалені місця, їхні послуги й кімнати застосунок теж має прибрати зі старих списків
declare t jsonb := (select territory from public.businesses where id = p_business); g jsonb;
begin
  select jsonb_build_object('units_gone', jsonb_agg(jsonb_build_object('service_id', u.service_id, 'resource_id', u.resource_id, 'name', u.name, 'kind', u.kind) order by u.gone_at, u.id)) into g
    from public.units u where u.business_id = p_business and u.gone_at is not null having count(*) > 0;
  if t is null and not exists (select from public.units where business_id = p_business and gone_at is null) then return coalesce(g, '{}'); end if;
  return coalesce(g, '{}') || jsonb_build_object('territory', t,
    'units', (select coalesce(jsonb_agg(internal.unit_json(u, true) order by u.sort, u.created_at, u.id), '[]') from public.units u where u.business_id = p_business and u.gone_at is null),
    'seasons', (select coalesce(jsonb_agg(internal.season_json(s) order by s.from_d, s.id), '[]') from public.seasons s where s.business_id = p_business),
    'addons', (select coalesce(jsonb_agg(internal.addon_json(a) order by a.created_at, a.id), '[]') from public.addons a where a.business_id = p_business),
    'packages', (select coalesce(jsonb_agg(internal.package_json(k) order by k.created_at, k.id), '[]') from public.packages k where k.business_id = p_business));
end $$;

create or replace function internal.pub_stay(p_business uuid) returns jsonb language plpgsql stable as $$
begin
  if not exists (select from public.units where business_id = p_business and gone_at is null and not hidden) then return '{}'; end if;
  return jsonb_build_object('territory', (select case when territory -> 'on' = 'true' then territory end from public.businesses where id = p_business),
    'units', (select coalesce(jsonb_agg(internal.unit_json(u, false) order by u.sort, u.created_at, u.id), '[]') from public.units u where u.business_id = p_business and u.gone_at is null and not u.hidden),
    'addons', (select coalesce(jsonb_agg(internal.addon_json(a) order by a.created_at, a.id), '[]') from public.addons a where a.business_id = p_business and a.active),
    'packages', (select coalesce(jsonb_agg(internal.package_json(k) order by k.created_at, k.id), '[]') from public.packages k where k.business_id = p_business and k.active
        and (k.hour_unit_id is null or exists (select from public.units h where h.id = k.hour_unit_id and h.gone_at is null and not h.hidden))));
end $$;

-- Години з пакета, час яких ще не обрали: {unit_id, unit, min}. null = обрано все або їх не було
create function internal.pack_left(s public.stays) returns jsonb language sql stable as $$
  select jsonb_build_object('unit_id', q.id, 'unit', q.name, 'min', q.m) from (
    select u.id, u.name, (s.terms #>> '{pk,hours}')::int * 60 - (select coalesce(sum((h ->> 'dur')::int), 0) from jsonb_array_elements(s.hours) h where h ->> 'unit_id' = u.id::text) m
    from public.units u where s.terms #>> '{pk,hours}' is not null and u.id = (s.terms #>> '{pk,hour_unit_id}')::uuid) q where q.m > 0 $$;
create or replace function internal.vis_stay(p_visit uuid) returns jsonb language plpgsql stable as $$
declare s public.stays;
begin
  select * into s from public.stays where visit_id = p_visit;
  if s.visit_id is null then
    return coalesce((select jsonb_build_object('place', jsonb_build_object('unit_id', i.hour_unit, 'kind', u.kind, 'cleaning', i.hour_fee)) from public.visit_items i join public.units u on u.id = i.hour_unit where i.visit_id = p_visit and i.hour_unit is not null order by i.pos limit 1), '{}');
  end if;
  return (select jsonb_build_object('stay', jsonb_build_object('unit_id', s.unit_id, 'unit', u.name, 'kind', u.kind, 'from', s.from_d, 'to', s.to_d, 'nights', s.to_d - s.from_d, 'guests', s.guests, 'kids', s.kids,
      'check_in', internal.hm(s.check_in), 'check_out', internal.hm(s.check_out), 'lines', s.lines, 'deposit', s.deposit, 'deposit_state', s.deposit_state, 'state', s.state, 'late_out', internal.hm(s.late_out),
      'addons', coalesce(s.ask -> 'addons', '[]'), 'package_id', s.ask -> 'package_id', 'pack_left', internal.pack_left(s),
      'hours', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', h -> 'unit_id', 'unit', h -> 'name', 'start', h -> 'start', 'duration_min', h -> 'dur', 'local_start', h -> 'local_start', 'local_end', h -> 'local_end') order by h ->> 'start'), '[]')
                from jsonb_array_elements(s.hours) h)))
    from public.units u where u.id = s.unit_id);
end $$;

-- ---------- Карта території ----------------------------------------------
create function internal.territory(p_business uuid, t jsonb) returns jsonb language plpgsql stable as $$
declare e jsonb; items jsonb := '[]'; ph text; ln boolean; pts jsonb;
begin
  if t is null or t = 'null' then return null; end if;
  perform internal.only_keys(t, '{on,photo,items}', 'territory');
  ph := internal.jtext(t, 'photo', 120, null);
  if ph is not null and not internal.photo_ok(p_business, 'map', ph) then perform internal.fail('BAD_INPUT', 'territory.photo'); end if;
  if jsonb_typeof(coalesce(t -> 'items', '[]')) <> 'array' or jsonb_array_length(coalesce(t -> 'items', '[]')) > 200 then perform internal.fail('BAD_INPUT', 'territory.items'); end if;
  for e in select x from jsonb_array_elements(coalesce(t -> 'items', '[]')) with ordinality q(x, o) order by o loop
    ln := e ->> 'k' in ('river', 'path');                                     -- лінія, намальована пальцем: лише точки
    perform internal.only_keys(e, (case when ln then '{k,pts}' else '{k,x,y,s,r}' end)::text[], 'territory.items');
    if e ->> 'k' is null or jsonb_typeof(e -> 'k') <> 'string' or e ->> 'k' not in ('lake', 'river', 'path', 'trees', 'parking', 'bridge', 'fire', 'gate') then perform internal.fail('BAD_INPUT', 'territory.k'); end if;
    if ln then
      if jsonb_typeof(e -> 'pts') is distinct from 'array' or jsonb_array_length(e -> 'pts') not between 2 and 60 then perform internal.fail('BAD_INPUT', 'territory.pts'); end if;
      if exists (select from jsonb_array_elements(e -> 'pts') p where jsonb_typeof(p) <> 'array') or exists (select from jsonb_array_elements(e -> 'pts') p where jsonb_array_length(p) <> 2
          or jsonb_typeof(p -> 0) <> 'number' or jsonb_typeof(p -> 1) <> 'number') then perform internal.fail('BAD_INPUT', 'territory.pts'); end if;
      select jsonb_agg(jsonb_build_array(round(x, 1), round(y, 1)) order by o) into pts from (select (p ->> 0)::numeric x, (p ->> 1)::numeric y, o from jsonb_array_elements(e -> 'pts') with ordinality q(p, o)) z where x between 0 and 100 and y between 0 and 100;
      if coalesce(jsonb_array_length(pts), 0) <> jsonb_array_length(e -> 'pts') then perform internal.fail('BAD_INPUT', 'territory.pts'); end if;
      items := items || jsonb_build_object('k', e -> 'k', 'pts', pts); continue;
    end if;
    items := items || jsonb_build_object('k', e -> 'k', 'x', internal.jnum(e, 'x', 0, 100, null), 'y', internal.jnum(e, 'y', 0, 100, null), 's', internal.jnum(e, 's', 0.5, 2.5, 1), 'r', internal.jnum(e, 'r', -360, 360, 0));
  end loop;
  return jsonb_build_object('on', internal.jbool(t, 'on', false), 'photo', ph, 'items', items);
end $$;

create or replace function internal.save_stay(p_business uuid, p jsonb) returns void language plpgsql volatile as $$
begin
  if p ? 'territory' then update public.businesses set territory = internal.territory(p_business, p -> 'territory') where id = p_business; end if;
end $$;

-- =====================================================================
--  ЦІНА Й ЗАЙНЯТІСТЬ
-- =====================================================================
-- Ціна ночі (або години цього дня). Вихідні: ночі на суботу й на неділю; для погодинних місць самі субота й неділя.
-- Сезон для окремих місць головніший за загальний, коротший за довший, новіший за старший.
create function internal.unit_rate(u public.units, d date) returns jsonb language plpgsql stable as $$
declare p bigint := u.price; k text := 'night'; s public.seasons; wd int := extract(isodow from d);
begin
  if u.price_weekend is not null and wd in (case u.mode when 'night' then 5 else 7 end, 6) then p := u.price_weekend; k := 'weekend'; end if;
  select x.* into s from public.seasons x where x.business_id = u.business_id and d between x.from_d and x.to_d and (x.unit_ids = '{}' or u.id = any (x.unit_ids)) and num_nonnulls(x.price, x.percent) > 0
    order by x.unit_ids = '{}', x.to_d - x.from_d, x.created_at desc, x.id limit 1;
  if s.id is not null then p := coalesce(s.price, round(p * (100 + s.percent) / 100.0)::bigint); k := 'season'; end if;
  return jsonb_build_object('p', p, 'k', k, 's', s.name);
end $$;

-- Мінімум ночей: сезон, якщо він його задає хоч для однієї ночі; інакше вихідні, якщо в перебуванні є ніч на суботу чи неділю; інакше звичайний
create function internal.stay_min(u public.units, p_from date, p_to date) returns int language sql stable as $$
  select coalesce(
    (select max(m.n) from generate_series(p_from, p_to - 1, interval '1 day') g cross join lateral (
       select x.min_nights n from public.seasons x where x.business_id = u.business_id and x.min_nights is not null and g::date between x.from_d and x.to_d and (x.unit_ids = '{}' or u.id = any (x.unit_ids))
       order by x.unit_ids = '{}', x.to_d - x.from_d, x.created_at desc, x.id limit 1) m),
    case when exists (select from generate_series(p_from, p_to - 1, interval '1 day') g where extract(isodow from g) in (5, 6)) then u.min_nights_weekend end, u.min_nights)
$$;

create function internal.unit_busy(p_resource uuid, p_from timestamptz, p_to timestamptz, p_skip uuid) returns tstzmultirange language sql stable as $$
  select coalesce(range_agg(d), '{}') from (
    select a.during d from public.allocations a left join public.visit_items i on i.id = a.visit_item_id
      where a.resource_id = p_resource and a.active and a.during && tstzrange(p_from, p_to) and (p_skip is null or i.visit_id is distinct from p_skip)
    union all select t.during from public.timeoffs t where t.resource_id = p_resource and t.active and t.during && tstzrange(p_from, p_to)) q
$$;

-- Від заїзду до виїзду разом із перервою після гостей. Усе за місцевим годинником, тож перехід на літній час нічого не зсуває
create function internal.night_range(p_from date, p_in time, p_to date, p_out time, p_gap int, p_tz text) returns tstzrange language sql immutable as $$
  select tstzrange((p_from + p_in) at time zone p_tz, (p_to + p_out + make_interval(mins => p_gap)) at time zone p_tz)
$$;

-- ---------- Погодинні місця: вихідні, сезони й прибирання в планувальнику ----
alter function internal.prep(uuid, uuid, jsonb, boolean, tstzrange) rename to prep_core;
create function internal.prep(p_business uuid, p_location uuid, p_items jsonb, p_public boolean, p_load tstzrange default null) returns jsonb language plpgsql stable as $$
declare r jsonb := internal.prep_core(p_business, p_location, p_items, p_public, p_load); w record; u public.units; tz_ text;
begin
  for w in select x.id, e.o::int - 1 k from jsonb_array_elements(p_items) with ordinality e(j, o) join public.units x on x.service_id = (e.j ->> 'service_id')::uuid and x.mode = 'hour' where not e.j ? 'snapshot' loop
    select * into u from public.units where id = w.id;
    tz_ := coalesce(tz_, internal.unit_tz(p_business));
    r := jsonb_set(r, array['items', w.k::text, 'rates'], jsonb_build_object('tz', tz_, 'p', u.price, 'we', u.price_weekend, 'fix', u.cleaning,
      's', (select coalesce(jsonb_agg(jsonb_build_object('f', s.from_d, 't', s.to_d, 'p', s.price, 'pc', s.percent) order by s.unit_ids = '{}', s.to_d - s.from_d, s.created_at desc, s.id), '[]')
            from public.seasons s where s.business_id = p_business and s.to_d >= current_date - 1 and (s.unit_ids = '{}' or u.id = any (s.unit_ids)) and num_nonnulls(s.price, s.percent) > 0))) || '{"rated": true}';
  end loop;
  return r;
end $$;

create function internal.rate_plan(p_spec jsonb, p_plan internal.plan) returns internal.plan language plpgsql immutable as $$
declare i int; t jsonb; d date; p bigint; s jsonb;
begin
  if not p_plan.ok then return p_plan; end if;
  for i in 0 .. jsonb_array_length(p_plan.items) - 1 loop
    t := p_spec -> 'items' -> i -> 'rates'; continue when t is null;
    d := ((p_plan.items -> i ->> 'start')::timestamptz at time zone (t ->> 'tz'))::date;
    p := case when extract(isodow from d) in (6, 7) then coalesce((t ->> 'we')::bigint, (t ->> 'p')::bigint) else (t ->> 'p')::bigint end;
    select e into s from jsonb_array_elements(t -> 's') with ordinality q(e, o) where d between (e ->> 'f')::date and (e ->> 't')::date order by o limit 1;
    if s is not null then p := coalesce((s ->> 'p')::bigint, round(p * (100 + (s ->> 'pc')::int) / 100.0)::bigint); end if;
    p_plan.items := jsonb_set(p_plan.items, array[i::text, 'price'], to_jsonb(round(p * (p_plan.items -> i ->> 'dur')::int / 60.0)::bigint + (t ->> 'fix')::bigint));
  end loop;
  return p_plan;
end $$;

create or replace function internal.plan(p_spec jsonb, p_open tstzmultirange[], p_busy tstzmultirange[], p_free_hours boolean, p_start timestamptz) returns internal.plan language sql immutable as $$
  select case when p_spec ? 'rated' then internal.rate_plan(p_spec, internal.plan_items(p_spec, p_open, p_busy, p_free_hours, 0, p_start, p_start, row(false, null, 0, '[]', '{}', '{}', '{}', '{}', '{}', '{}')::internal.plan))
    else internal.plan_items(p_spec, p_open, p_busy, p_free_hours, 0, p_start, p_start, row(false, null, 0, '[]', '{}', '{}', '{}', '{}', '{}', '{}')::internal.plan) end
$$;

-- ---------- Що обрав гість -------------------------------------------------
-- Лише відомі поля у сталій формі; яких немає в p, тих немає й тут (для часткової зміни). Ціни від браузера не читаємо взагалі.
create function internal.stay_input(p jsonb, p_tz text, p_staff boolean) returns jsonb language plpgsql stable as $$
declare r jsonb := '{}'; e jsonb; a jsonb; k text; x text; t timestamptz; n int; u uuid;
begin
  perform internal.need_object(p);
  if p ? 'unit_id' then r := r || jsonb_build_object('unit_id', internal.juuid(p, 'unit_id')); end if;
  foreach k in array array['from', 'to'] loop
    if p ? k then r := r || jsonb_build_object(k, internal.jdate(p, k, '2020-01-01', '2100-01-01')); end if;
  end loop;
  if p ? 'guests' then
    n := internal.jint(p, 'guests', 1, 1000, null); if n is null then perform internal.fail('BAD_INPUT', 'guests'); end if;
    r := r || jsonb_build_object('guests', n);
  end if;
  if p ? 'kids' then r := r || jsonb_build_object('kids', coalesce(internal.jint(p, 'kids', 0, 1000, 0), 0)); end if;
  if p ? 'package_id' then r := r || jsonb_build_object('package_id', internal.juuid(p, 'package_id')); end if;
  if p ? 'addons' then
    a := '[]'; e := coalesce(nullif(p -> 'addons', 'null'), '[]');
    if jsonb_typeof(e) <> 'array' or jsonb_array_length(e) > 100 then perform internal.fail('BAD_INPUT', 'addons'); end if;
    for e in select y from jsonb_array_elements(e) y loop
      if jsonb_typeof(e) <> 'object' then perform internal.fail('BAD_INPUT', 'addons'); end if;
      u := internal.juuid(e, 'id'); n := coalesce(internal.jint(e, 'qty', 0, 999, 1), 1);
      if u is null or exists (select from jsonb_array_elements(a) y where y ->> 'id' = u::text) then perform internal.fail('BAD_INPUT', 'addons'); end if;
      if n > 0 then a := a || jsonb_build_object('id', u, 'qty', n); end if;
    end loop;
    r := r || jsonb_build_object('addons', (select coalesce(jsonb_agg(y order by y ->> 'id'), '[]') from jsonb_array_elements(a) y));
  end if;
  if p ? 'hours' then
    a := '[]'; e := coalesce(nullif(p -> 'hours', 'null'), '[]');
    if jsonb_typeof(e) <> 'array' or jsonb_array_length(e) > 9 then perform internal.fail('BAD_INPUT', 'hours'); end if;
    for e in select y from jsonb_array_elements(e) y loop
      if jsonb_typeof(e) <> 'object' then perform internal.fail('BAD_INPUT', 'hours'); end if;
      u := internal.juuid(e, 'unit_id'); n := internal.jint(e, 'duration_min', 5, 1440, null); x := internal.jtext(e, 'start', 40, null);
      if u is null or n is null or x is null or x !~ '^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)?$' then perform internal.fail('BAD_INPUT', 'hours'); end if;
      begin t := case when x ~ '(Z|[+-]\d\d(:?\d\d)?)$' and x ~ 'T.*(Z|[+-])|:.*(Z|[+-])' then x::timestamptz else x::timestamp at time zone p_tz end;
      exception when others then perform internal.fail('BAD_INPUT', 'hours'); end;
      if extract(second from t) <> 0 then perform internal.fail('BAD_INPUT', 'hours'); end if;
      a := a || jsonb_build_object('unit_id', u, 'start', internal.iso(t), 'duration_min', n);
    end loop;
    r := r || jsonb_build_object('hours', (select coalesce(jsonb_agg(y order by y ->> 'start', y ->> 'unit_id'), '[]') from jsonb_array_elements(a) y));
  end if;
  if p_staff then
    if p ? 'late_out' then r := r || jsonb_build_object('late_out', internal.hm(internal.jtime(p, 'late_out', null))); end if;
    if p ? 'late_fee' then r := r || jsonb_build_object('late_fee', coalesce(internal.jint(p, 'late_fee', 0, 10000000, 0), 0)); end if;
  end if;
  return r;
end $$;

-- ---------- Серце: повна ціна й перевірка ------------------------------------
create function internal.stay_calc(b public.businesses, p jsonb, p_public boolean, s public.stays) returns jsonb language plpgsql stable as $$
-- p: з internal.stay_input. s: перебування, яке змінюємо (або порожнє): його власний час вільний, а вже обіцяні ціни лишаються.
-- Неправильні дані = помилка. Те, що гість може виправити сам (дати, гості, час сауни), повертаємо в why: екран покаже ціну й підказку.
declare
  u public.units; h public.units; tz_ text := internal.unit_tz(b.id); d0 date := (p ->> 'from')::date; d1 date := (p ->> 'to')::date; n int; same boolean; t jsonb := '{}'; nt jsonb;
  g int := coalesce((p ->> 'guests')::int, 1); kd int := coalesce((p ->> 'kids')::int, 0); ci time; co time; late time := (p ->> 'late_out')::time; a timestamptz; z timestamptz; full_ tstzrange; own tstzmultirange := '{}';
  why text; hint text; warn text[] := '{}'; need int; nights jsonb := '[]'; lines jsonb := '[]'; items jsonb := '[]'; hrs jsonb := '[]'; ads jsonb := '{}'; pk jsonb; e jsonb; q jsonb; x uuid; extra int; sum_ bigint := 0; v bigint; tot bigint;
  st timestamptz; mins int; inc int; left_ int := 0; raw bigint; spec jsonb; ctx record; pl internal.plan; l uuid; gin int; ex bigint; cl bigint; dep bigint; cancel_ int; m int; f timestamptz;
begin
  select * into u from public.units where id = (p ->> 'unit_id')::uuid and business_id = b.id and gone_at is null and (not hidden or not p_public or id = s.unit_id);
  if u.id is null then perform internal.fail('UNKNOWN_UNIT'); end if;
  if u.mode <> 'night' then perform internal.fail('BAD_INPUT', 'unit_id'); end if;
  n := d1 - d0;
  if n is null or n not between 1 and 365 then perform internal.fail('BAD_INPUT', 'from/to'); end if;
  if kd >= g and kd > 0 then perform internal.fail('BAD_INPUT', 'kids'); end if;                     -- має бути хоч один дорослий
  same := coalesce(s.unit_id = u.id, false);
  if same then t := s.terms; end if;
  ci := case when same then s.check_in else u.check_in end; co := case when same then s.check_out else u.check_out end;
  if late <= co then perform internal.fail('BAD_INPUT', 'late_out'); end if;
  full_ := internal.night_range(d0, ci, d1, coalesce(late, co), u.gap_min, tz_);
  a := lower(full_); z := (d1 + coalesce(late, co)) at time zone tz_;
  if z <= a then perform internal.fail('BAD_INPUT', 'from/to'); end if;

  if p_public and (s.visit_id is null or s.from_d <> d0) then
    if a < now() + make_interval(mins => b.min_notice_min) then why := 'TOO_SOON';
    elsif a > now() + make_interval(days => b.max_advance_days) then why := 'TOO_FAR'; end if;
  end if;
  if g > u.guests then if p_public then why := coalesce(why, 'TOO_MANY_GUESTS'); hint := u.guests; else warn := warn || 'TOO_MANY_GUESTS'::text; end if; end if;
  if kd > 0 and u.rules -> 'kids' = 'false' then if p_public then why := coalesce(why, 'KIDS_NOT_ALLOWED'); else warn := warn || 'KIDS_NOT_ALLOWED'::text; end if; end if;
  -- Те, що перебування займає вже зараз, не перевіряємо: власник міг пізніше закрити ті самі дати
  if s.visit_id is not null then
    select coalesce(range_agg(al.during), '{}') into own from public.allocations al join public.visit_items i on i.id = al.visit_item_id where i.visit_id = s.visit_id and al.active and al.resource_id = u.resource_id;
  end if;
  if (tstzmultirange(full_) - own) && internal.unit_busy(u.resource_id, lower(full_), upper(full_), s.visit_id) then why := coalesce(why, 'DATES_TAKEN'); end if;
  need := internal.stay_min(u, d0, d1);
  if n < need and not (same and s.from_d = d0 and s.to_d = d1) then
    if p_public then if why is null then why := 'MIN_NIGHTS'; hint := need; end if; else warn := warn || 'MIN_NIGHTS'::text; end if;
  end if;

  -- Ночі. Ціна тих, що вже були в бронюванні, не змінюється
  select jsonb_agg(y.r || jsonb_build_object('d', y.d) order by y.d), sum((y.r ->> 'p')::bigint) into nights, sum_
    from (select d0 + k d, coalesce(t -> 'nights' -> (d0 + k)::text, internal.unit_rate(u, d0 + k)) r from generate_series(0, n - 1) k offset 0) y;      -- одним запитом: рік по одній ночі гальмував пошук
  select coalesce(jsonb_agg(jsonb_build_object('t', case y.k when 'season' then y.s when 'weekend' then 'Ночі у вихідні' else 'Проживання' end, 'n', y.c, 'price', y.p, 'sum', y.c * y.p, 'kind', y.k) order by y.f), '[]') into lines
    from (select e2 ->> 'k' k, e2 ->> 's' s, (e2 ->> 'p')::bigint p, count(*) c, min(e2 ->> 'd') f from jsonb_array_elements(nights) e2 group by 1, 2, 3) y;
  gin := coalesce((t ->> 'guests_in')::int, u.guests_in); ex := coalesce((t ->> 'extra')::bigint, u.extra_guest); cl := coalesce((t ->> 'cleaning')::bigint, u.cleaning); dep := coalesce((t ->> 'deposit')::bigint, u.deposit);
  extra := greatest(g - gin, 0);
  if extra > 0 and ex > 0 then v := extra * n * ex; sum_ := sum_ + v; lines := lines || jsonb_build_object('t', 'Додаткові гості', 'n', extra * n, 'price', ex, 'sum', v, 'kind', 'guest'); end if;
  if cl > 0 then sum_ := sum_ + cl; lines := lines || jsonb_build_object('t', 'Прибирання', 'n', 1, 'price', cl, 'sum', cl, 'kind', 'clean'); end if;

  -- Пакет: price = доплата до проживання за все перебування; усередині додаткові послуги й години без окремої оплати
  x := (p ->> 'package_id')::uuid;
  if x is not null then
    pk := case when s.terms #>> '{pk,id}' = x::text then s.terms -> 'pk' end;
    if pk is null then
      select internal.package_json(k) || jsonb_build_object('addons', (select coalesce(jsonb_agg(y.name order by y.created_at, y.id), '[]') from public.addons y where y.id = any (k.addon_ids)))
        into pk from public.packages k where k.id = x and k.business_id = b.id and k.active;
    end if;
    if pk is null or not (pk -> 'unit_ids' = '[]' or pk -> 'unit_ids' ? u.id::text) then perform internal.fail('PACKAGE_UNFIT'); end if;
    if n < (pk ->> 'min_nights')::int then
      if p_public then if why is null then why := 'PACKAGE_NIGHTS'; hint := pk ->> 'min_nights'; end if; else warn := warn || 'PACKAGE_NIGHTS'::text; end if;
    end if;
    v := (pk ->> 'price')::bigint; sum_ := sum_ + v; left_ := coalesce((pk ->> 'hours')::int, 0) * 60;
    lines := lines || jsonb_build_object('t', pk -> 'name', 'n', 1, 'price', v, 'sum', v, 'kind', 'package');
    for e in select y from jsonb_array_elements(pk -> 'addons') y loop lines := lines || jsonb_build_object('t', e, 'n', 1, 'price', 0, 'sum', 0, 'kind', 'included'); end loop;
  end if;

  for e in select y from jsonb_array_elements(coalesce(p -> 'addons', '[]')) y loop
    q := s.terms -> 'addons' -> (e ->> 'id');
    if q is null then select internal.addon_json(y) into q from public.addons y where y.id = (e ->> 'id')::uuid and y.business_id = b.id and (y.active or not p_public); end if;
    if q is null or not (q -> 'unit_ids' = '[]' or q -> 'unit_ids' ? u.id::text) then perform internal.fail('ADDON_UNFIT'); end if;
    m := (e ->> 'qty')::int;
    if m > (q ->> 'max_qty')::int then perform internal.fail('BAD_INPUT', 'qty: ' || (q ->> 'max_qty')); end if;
    m := m * case q ->> 'per' when 'once' then 1 when 'night' then n when 'guest' then g else g * n end;
    v := m * (q ->> 'price')::bigint; sum_ := sum_ + v; ads := ads || jsonb_build_object(e ->> 'id', q);
    lines := lines || jsonb_build_object('t', q -> 'name', 'n', m, 'price', q -> 'price', 'sum', v, 'kind', 'addon');
  end loop;
  v := coalesce((p ->> 'late_fee')::bigint, 0);
  if late is not null and v > 0 then sum_ := sum_ + v; lines := lines || jsonb_build_object('t', 'Пізній виїзд', 'n', 1, 'price', v, 'sum', v, 'kind', 'late'); end if;

  select location_id into l from public.resources where id = u.resource_id;
  items := jsonb_build_array(jsonb_build_object('service_id', u.service_id, 'name', u.name, 'parallel', false, 'price', sum_, 'dur', n * 1440, 'start', a, 'end', z, 'full_end', upper(full_), 'res', u.resource_id));
  tot := sum_; cancel_ := coalesce(u.cancel_hours * 60, b.cancel_deadline_min);

  -- Сауна чи чан під час перебування: той самий планувальник, що й для окремого запису
  for e in select y from jsonb_array_elements(coalesce(p -> 'hours', '[]')) y loop
    st := (e ->> 'start')::timestamptz; mins := (e ->> 'duration_min')::int; q := null;
    select y into q from jsonb_array_elements(coalesce(s.hours, '[]')) y where y ->> 'unit_id' = e ->> 'unit_id' and (y ->> 'start')::timestamptz = st and (y ->> 'dur')::int = mins;
    select * into h from public.units where id = (e ->> 'unit_id')::uuid and business_id = b.id and gone_at is null and mode = 'hour' and (not hidden or not p_public or q is not null);
    if h.id is null then perform internal.fail('UNKNOWN_UNIT', 'hours'); end if;
    f := st + make_interval(mins => mins);
    if st < a or f > z then if p_public then why := coalesce(why, 'OUTSIDE_STAY'); hint := coalesce(hint, internal.local(st, tz_)); else warn := warn || 'OUTSIDE_STAY'::text; end if; end if;
    if exists (select from jsonb_array_elements(hrs) y where y ->> 'unit_id' = h.id::text and (y ->> 'start')::timestamptz < f and (y ->> 'end')::timestamptz > st) then perform internal.fail('BAD_INPUT', 'hours overlap'); end if;
    if q is not null then raw := (q ->> 'raw')::bigint;                                          -- уже заброньовано: ні ціна, ні час не змінилися
    else
      spec := internal.prep(b.id, l, jsonb_build_array(jsonb_build_object('service_id', h.service_id, 'duration_min', mins)), p_public);
      ctx := internal.load_ctx(internal.phys(spec), l, tz_, st - interval '2 days', internal.ctx_to(spec, st), s.visit_id);
      pl := internal.plan(spec, ctx.open, ctx.busy, not p_public, st);
      if not pl.ok then
        if why is null then why := pl.reason; hint := internal.local(st, tz_); end if;
        raw := (internal.plan(spec, array_fill('{(,)}'::tstzmultirange, array[cardinality(ctx.open)]), array_fill('{}'::tstzmultirange, array[cardinality(ctx.open)]), true, st)).items -> 0 ->> 'price';
      else
        raw := (pl.items -> 0 ->> 'price')::bigint;
        if p_public and why is null then why := internal.check_time(b, spec, tz_, st); hint := case when why is not null then internal.local(st, tz_) end; end if;
      end if;
    end if;
    inc := case when pk ->> 'hour_unit_id' = h.id::text then least(left_, mins) else 0 end; left_ := left_ - inc;
    v := raw - round(raw * inc / mins::numeric)::bigint; tot := tot + v;
    lines := lines || jsonb_build_object('t', h.name, 'n', round(mins / 60.0, 2), 'price', case when inc = 0 then round(raw * 60.0 / mins)::bigint end, 'sum', v, 'kind', case when inc = mins then 'included' else 'hour' end);
    hrs := hrs || jsonb_build_object('unit_id', h.id, 'name', h.name, 'start', internal.iso(st), 'end', internal.iso(f), 'dur', mins, 'raw', raw, 'local_start', internal.local(st, tz_), 'local_end', internal.local(f, tz_));
    items := items || jsonb_build_object('service_id', h.service_id, 'name', h.name, 'parallel', true, 'price', v, 'dur', mins, 'start', st, 'end', f, 'full_end', f + make_interval(mins => h.gap_min), 'res', h.resource_id);
    cancel_ := greatest(cancel_, coalesce(h.cancel_hours * 60, b.cancel_deadline_min));
  end loop;

  select jsonb_object_agg(y ->> 'd', y - 'd') into nt from jsonb_array_elements(nights) y;
  return jsonb_build_object('ok', why is null, 'why', why, 'hint', hint, 'warn', to_jsonb(array(select distinct w from unnest(warn) w order by 1)),
    'unit_id', u.id, 'from', d0, 'to', d1, 'nights', n, 'guests', g, 'kids', kd, 'check_in', internal.hm(ci), 'check_out', internal.hm(co), 'late_out', internal.hm(late),
    'min_nights', need, 'lines', lines, 'total', tot, 'currency', b.currency, 'deposit', dep, 'package_min_left', left_,
    'cancel_until', internal.local(a - make_interval(mins => cancel_), tz_),
    'prepay', case when b.prepay_on then jsonb_build_object('percent', b.prepay_percent, 'amount', internal.prepay_sum(tot, b.prepay_percent)) end,
    '_', jsonb_build_object('items', items, 'hours', hrs, 'out_at', z, 'location', l,
      'terms', jsonb_build_object('nights', nt, 'guests_in', gin, 'extra', ex, 'cleaning', cl, 'deposit', dep, 'addons', ads, 'pk', pk)));
end $$;

-- Найближчі вільні дати на стільки ж ночей: спершу по одній до й після обраних, далі ближчі. [{from,to,total}], до p_max, за датою
create function internal.stay_near(b public.businesses, p jsonb, p_nights int, p_public boolean, p_skip uuid, p_max int) returns jsonb language plpgsql stable as $$
declare u public.units; tz_ text := internal.unit_tz(b.id); d0 date := (p ->> 'from')::date; today date := (now() at time zone tz_)::date; d date; busy tstzmultirange; r tstzrange; lo date[] := '{}'; hi date[] := '{}'; s public.stays;
begin
  select * into u from public.units where id = (p ->> 'unit_id')::uuid;
  d0 := greatest(d0, today);
  busy := internal.unit_busy(u.resource_id, (greatest(d0 - 30, today) - 2)::timestamp at time zone tz_, (d0 + 92 + p_nights)::timestamp at time zone tz_, p_skip);
  for d in select g::date from generate_series(greatest(d0 - 30, today), d0 + 90, interval '1 day') g order by abs(g::date - d0), g loop
    continue when cardinality(case when d < d0 then lo else hi end) >= p_max;
    r := internal.night_range(d, u.check_in, d + p_nights, u.check_out, u.gap_min, tz_);
    continue when busy && r or p_public and (lower(r) < now() + make_interval(mins => b.min_notice_min) or lower(r) > now() + make_interval(days => b.max_advance_days)) or internal.stay_min(u, d, d + p_nights) > p_nights;
    if d < d0 then lo := lo || d; else hi := hi || d; end if;
    exit when lo <> '{}' and hi <> '{}' and cardinality(lo) + cardinality(hi) >= p_max;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('from', q.x, 'to', q.x + p_nights, 'total', internal.stay_calc(b, (p - '{addons,hours,package_id,late_out,late_fee}'::text[]) || jsonb_build_object('from', q.x, 'to', q.x + p_nights), p_public, s) -> 'total') order by q.x), '[]')
    from (select y.x from (select x, o from unnest(lo) with ordinality t(x, o) union all select x, o from unnest(hi) with ordinality t(x, o)) y order by y.o > 1, abs(y.x - d0), y.x limit p_max) q);
end $$;

create function internal.stay_hinted(b public.businesses, p jsonb, c jsonb, p_public boolean, p_skip uuid, p_max int) returns jsonb language sql stable as $$
  select (c - '_') || jsonb_build_object('near', case when c ->> 'why' in ('DATES_TAKEN', 'MIN_NIGHTS', 'TOO_SOON') then internal.stay_near(b, p, greatest((c ->> 'nights')::int, (c ->> 'min_nights')::int), p_public, p_skip, p_max) else '[]' end)
$$;

-- =====================================================================
--  ГІСТЬ
-- =====================================================================
-- Візит, який змінюють: для підрахунку нової ціни й вільних дат. Права ті самі, що й у самої зміни
create function internal.stay_of(p_business uuid, p_visit uuid, p_token text) returns public.stays language plpgsql stable as $$
declare v public.visits; s public.stays;
begin
  if p_visit is null then return s; end if;
  select * into v from public.visits where id = p_visit and business_id = p_business;
  perform internal.access(v, p_token);
  select * into s from public.stays where visit_id = v.id;
  if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  return s;
end $$;

create function public.stay_search(p_business_id uuid, p_from date, p_to date, p_guests int default 1) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; pub boolean := internal.stay_public(p_business_id); u public.units; p jsonb; c jsonb; res jsonb := '[]'; s public.stays;
begin
  select * into b from public.businesses where id = p_business_id;
  if pub then perform internal.online_ok(b); end if;
  if p_from is null or p_to is null or p_to - p_from not between 1 and 365 or coalesce(p_guests, 0) not between 1 and 1000 then perform internal.fail('BAD_INPUT', 'from/to/guests'); end if;
  for u in select * from public.units where business_id = b.id and mode = 'night' and gone_at is null and (not hidden or not pub) order by sort, created_at, id loop
    p := jsonb_build_object('unit_id', u.id, 'from', p_from, 'to', p_to, 'guests', p_guests);
    c := internal.stay_calc(b, p, pub, s);
    -- Понад два місяці сусідніх дат не шукаємо: сто номерів на рік наперед займали б базу надовго
    res := res || (case when p_to - p_from > 60 then (c - '_') || '{"near": []}' else internal.stay_hinted(b, p, c, pub, null, 2) end - '{ok,from,to,nights,guests,kids,late_out,currency}'::text[] || jsonb_build_object('free', c -> 'ok'));
  end loop;
  return jsonb_build_object('from', p_from, 'to', p_to, 'nights', p_to - p_from, 'guests', p_guests, 'currency', b.currency, 'units', res);
end $$;

create function public.stay_days(p_business_id uuid, p_unit_id uuid, p_from date, p_to date, p_visit_id uuid default null, p_token text default null, p_guests int default 1) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Один рядок = одна ніч, що починається цього дня. free: ніч вільна. Виїхати можна й у день, коли ніч уже зайнята.
-- Без p_unit_id: календар усього закладу. free: вільне хоч одне місце на стільки гостей; price і min: найменші серед вільних (рахуємо пʼять найдешевших, тож сотня номерів не гальмує).
declare b public.businesses; pub boolean := internal.stay_public(p_business_id); u public.units; tz_ text := internal.unit_tz(p_business_id); busy tstzmultirange; s public.stays;
begin
  select * into b from public.businesses where id = p_business_id;
  if p_visit_id is not null then s := internal.stay_of(p_business_id, p_visit_id, p_token); elsif pub then perform internal.online_ok(b); end if;
  if p_from is null or p_to is null or p_to - p_from not between 0 and 400 then perform internal.fail('BAD_INPUT', 'range: up to 400 days'); end if;
  if p_unit_id is null then
    return jsonb_build_object('unit_id', null, 'days', (
      with un as materialized (select x as r, internal.unit_busy(x.resource_id, (p_from - 2)::timestamp at time zone tz_, (p_to + 3)::timestamp at time zone tz_, null) as taken
        from public.units x where x.business_id = b.id and x.mode = 'night' and x.gone_at is null and (not x.hidden or not pub) and x.guests >= coalesce(p_guests, 1))
      select coalesce(jsonb_agg(jsonb_build_object('d', q.d, 'price', z.price, 'min', z.need, 'free', z.n > 0) order by q.d), '[]')
      from (select g::date d from generate_series(p_from, p_to, interval '1 day') g) q
      cross join lateral (select count(*) n, min((internal.unit_rate(y.r, q.d) ->> 'p')::bigint) price, min(internal.stay_min(y.r, q.d, q.d + 1)) need from (
          select un.r from un cross join lateral (select internal.night_range(q.d, (un.r).check_in, q.d + 1, (un.r).check_out, (un.r).gap_min, tz_) w) k
            where not un.taken && k.w and (not pub or lower(k.w) >= now() + make_interval(mins => b.min_notice_min) and lower(k.w) <= now() + make_interval(days => b.max_advance_days))
            order by least((un.r).price, (un.r).price_weekend), (un.r).id limit 5) y) z));
  end if;
  select * into u from public.units where id = p_unit_id and business_id = b.id and mode = 'night' and gone_at is null and (not hidden or not pub or id = s.unit_id);
  if u.id is null then perform internal.fail('UNKNOWN_UNIT'); end if;
  busy := internal.unit_busy(u.resource_id, (p_from - 2)::timestamp at time zone tz_, (p_to + 3)::timestamp at time zone tz_, p_visit_id);
  return jsonb_build_object('unit_id', u.id, 'check_in', internal.hm(u.check_in), 'check_out', internal.hm(u.check_out), 'days', (
    select coalesce(jsonb_agg(jsonb_build_object('d', d, 'price', r -> 'p', 'kind', r -> 'k', 'season', r -> 's', 'min', internal.stay_min(u, d, d + 1),
        'free', not busy && w and (not pub or lower(w) >= now() + make_interval(mins => b.min_notice_min) and lower(w) <= now() + make_interval(days => b.max_advance_days) or s.visit_id is not null and d >= s.from_d and d < s.to_d)) order by d), '[]')
    from (select g::date d from generate_series(p_from, p_to, interval '1 day') g) q
    cross join lateral (select internal.unit_rate(u, q.d) r, internal.night_range(q.d, u.check_in, q.d + 1, u.check_out, u.gap_min, tz_) w) z));
end $$;

create function public.stay_quote(p_business_id uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p.visit_id + p.token: порахувати зміну наявного перебування; тоді p може містити лише те, що змінюється
declare b public.businesses; pub boolean := internal.stay_public(p_business_id); s public.stays; i jsonb; c jsonb;
begin
  select * into b from public.businesses where id = p_business_id;
  perform internal.need_object(p);
  if p ? 'visit_id' then
    s := internal.stay_of(p_business_id, internal.juuid(p, 'visit_id'), p ->> 'token'); pub := pub or p ->> 'token' is not null;
  elsif pub then perform internal.online_ok(b); end if;
  i := coalesce(s.ask, '{}') || internal.stay_input(p, internal.unit_tz(b.id), not pub);
  c := internal.stay_calc(b, i, pub, s);
  return internal.stay_hinted(b, i, c, pub, s.visit_id, 3);
end $$;

-- Записати відрізки: ночі й години одним планом через той самий store_visit
create function internal.stay_store(p_visit uuid, p_items jsonb) returns void language plpgsql as $$
declare spec jsonb; pl internal.plan; ph uuid[];
begin
  select array_agg(distinct (e ->> 'res')::uuid) into ph from jsonb_array_elements(p_items) e;
  select jsonb_build_object('phys', to_jsonb(ph), 'items', jsonb_agg(jsonb_build_object('must', jsonb_build_array(e -> 'res')) order by o)) into spec from jsonb_array_elements(p_items) with ordinality t(e, o);
  pl.ok := true;
  select jsonb_agg((e - '{res,full_end}'::text[]) || jsonb_build_object('segs', jsonb_build_array(jsonb_build_object('kind', 'work', 'min', e -> 'dur', 'start', e -> 'start', 'end', e -> 'end', 'staff', false, 'room', true, 'equipment', false))) order by o),
      array_agg(o::int - 1 order by o), array_agg((select q.id from public.service_resource_requirements q where q.service_id = (e ->> 'service_id')::uuid order by q.sort, q.id limit 1) order by o),
      array_agg((e ->> 'res')::uuid order by o), array_agg(array_position(ph, (e ->> 'res')::uuid) order by o),
      array_agg(tstzrange((e ->> 'start')::timestamptz, (e ->> 'end')::timestamptz) order by o), array_agg(tstzrange((e ->> 'start')::timestamptz, (e ->> 'full_end')::timestamptz) order by o)
    into pl.items, pl.a_item, pl.a_req, pl.a_log, pl.a_idx, pl.a_core, pl.a_full from jsonb_array_elements(p_items) with ordinality t(e, o);
  perform internal.store_visit(p_visit, spec, pl);
end $$;

create function internal.stay_resources(p_business uuid, p jsonb) returns uuid[] language sql stable as $$
  select coalesce(array_agg(u.resource_id), '{}') from public.units u where u.business_id = p_business
    and (u.id::text = p ->> 'unit_id' or exists (select from jsonb_array_elements(coalesce(p -> 'hours', '[]')) h where h ->> 'unit_id' = u.id::text))
$$;

create function internal.put_stay(p_business uuid, p_client jsonb, p jsonb, p_key text, p_public boolean, p_expected bigint, p_comment text, p_notes text) returns jsonb language plpgsql as $$
declare b public.businesses; i jsonb; prev jsonb; c jsonb; acct uuid; cl uuid; v uuid; s public.stays; key text := p_key;
begin
  select * into b from public.businesses where id = p_business;
  if p_public then perform internal.online_ok(b); acct := internal.my_account(); end if;
  i := internal.stay_input(p, internal.unit_tz(b.id), not p_public);
  if i ->> 'unit_id' is null then perform internal.fail('UNKNOWN_UNIT'); end if;
  if p_public and p -> 'agree' is distinct from 'true' then perform internal.fail('AGREE_REQUIRED'); end if;
  if key is null and not p_public then key := gen_random_uuid()::text || gen_random_uuid(); end if;
  prev := internal.idem_begin(b.id, key, jsonb_build_array('stay', p_client, i, p_public, acct));
  if prev is not null then return prev; end if;
  perform internal.lock_resources(internal.stay_resources(b.id, i));
  c := internal.stay_calc(b, i, p_public, s);                                      -- під блокуванням: ні дати, ні ціна вже не зміняться
  if c ->> 'why' is not null then perform internal.fail(c ->> 'why', c ->> 'hint'); end if;
  if p_expected is not null and p_expected <> (c ->> 'total')::bigint then perform internal.fail('PRICE_CHANGED', c ->> 'total'); end if;
  cl := internal.get_client(b.id, p_client, acct, not p_public);
  if p_public then perform internal.open_limit(b, cl, 1); end if;
  insert into public.visits (business_id, location_id, client_id, customer_account_id, client_name, starts_at, ends_at, total, currency, source, client_comment, staff_notes)
    select b.id, (c #>> '{_,location}')::uuid, cl, acct, coalesce(nullif(btrim(p_client ->> 'name'), ''), x.name), (c #>> '{_,items,0,start}')::timestamptz, (c #>> '{_,out_at}')::timestamptz,
      (c ->> 'total')::bigint, b.currency, case when p_public then 'online' else 'staff' end, left(p_comment, 1000), left(p_notes, 2000) from public.clients x where x.id = cl returning id into v;
  perform internal.stay_store(v, c #> '{_,items}');
  insert into public.stays (visit_id, business_id, unit_id, from_d, to_d, out_at, guests, kids, check_in, check_out, late_out, ask, terms, hours, lines, deposit)
    values (v, b.id, (c ->> 'unit_id')::uuid, (c ->> 'from')::date, (c ->> 'to')::date, (c #>> '{_,out_at}')::timestamptz, (c ->> 'guests')::int, (c ->> 'kids')::int, (c ->> 'check_in')::time, (c ->> 'check_out')::time,
      (c ->> 'late_out')::time, i, c #> '{_,terms}', c #> '{_,hours}', c -> 'lines', (c ->> 'deposit')::bigint);
  insert into public.visit_tokens values (v, sha256(convert_to(internal.token(v, key), 'UTF8')));
  if p_public then perform internal.use_quota(b, 1); end if;
  return internal.idem_end(b.id, key, internal.visit_json(v));
end $$;

create function public.create_stay(p_business_id uuid, p_client jsonb, p jsonb, p_idempotency_key text, p_expected_total bigint default null, p_comment text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  return internal.after_booking(internal.put_stay(p_business_id, p_client, p, p_idempotency_key, true, p_expected_total, p_comment, null), p_client);
end $$;

create function public.stay_info(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- ЄДИНЕ місце, де гість бачить дорогу, код дверей і Wi-Fi. Дорога: щойно бронювання дійсне. Коди: за 24 години до заїзду і до виїзду.
-- Окрема функція, а не поле візиту: відповіді про візит зберігаються для повторів і йдуть у листи.
declare v public.visits; s public.stays; tz_ text; good boolean;
begin
  select * into v from public.visits where id = p_visit_id;
  perform internal.access(v, p_token, true);
  select * into s from public.stays where visit_id = v.id;
  tz_ := internal.unit_tz(v.business_id); good := v.status in ('confirmed', 'completed', 'cancel_requested') and v.pay_until is null;
  return jsonb_build_object('valid', good, 'places', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', q.id, 'unit', q.name, 'kind', q.kind, 'link', q.link,
        'arrival', case when good and now() < q.z then q.arrival end, 'open', q.open, 'codes', num_nonnulls(q.door_code, q.wifi_name, q.wifi_pass) > 0, 'codes_from', internal.local(q.a - interval '24 hours', tz_),
        'door_code', case when q.open then q.door_code end, 'wifi_name', case when q.open then q.wifi_name end, 'wifi_pass', case when q.open then q.wifi_pass end) order by q.pos), '[]')
      from (select u.*, x.pos, x.a, x.z, good and now() >= x.a - interval '24 hours' and now() < x.z and not (u.id is not distinct from s.unit_id and coalesce(s.state, '') = 'out') as open
            from (select i.service_id, min(i.pos) pos, min(i.starts_at) a, max(i.ends_at) z from public.visit_items i where i.visit_id = v.id group by 1) x join public.units u on u.service_id = x.service_id) q));
end $$;

-- =====================================================================
--  КОМАНДА
-- =====================================================================
create function public.staff_stay(p_business_id uuid, p_client jsonb, p jsonb, p_idempotency_key text default null, p_expected_total bigint default null, p_staff_notes text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Мінімум ночей, кількість гостей і «не пізніше ніж за…» можна порушити. Зайняті дати НІ.
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  return internal.put_stay(p_business_id, p_client, p, p_idempotency_key, false, p_expected_total, null, p_staff_notes);
end $$;

create function public.stay_change(p_visit_id uuid, p jsonb, p_token text default null, p_expected_version int default null, p_expected_total bigint default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Інші дати, інше місце, гості, додаткове, години сауни, пізній виїзд (лише команда). У p лише те, що змінюється.
declare v public.visits := internal.lock_visit(p_visit_id); who text := internal.access(v, p_token); b public.businesses; s public.stays; i jsonb; c jsonb; old uuid[]; f bigint; nf bigint; items jsonb; moved boolean;
begin
  if who = 'staff' then perform internal.need_role(v.business_id, '{owner,admin,receptionist}'); end if;
  select * into s from public.stays where visit_id = v.id for no key update;
  if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  select * into b from public.businesses where id = v.business_id;
  i := s.ask || internal.stay_input(p, internal.unit_tz(b.id), who = 'staff');
  if i = s.ask then return case who when 'staff' then public.app_visit(v.id) else internal.visit_json(v.id) end; end if;            -- повторне натискання
  if v.status <> 'confirmed' or s.state = 'out' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until is not null then perform internal.fail('WAITS_PREPAY'); end if;
  if p_expected_version is not null and p_expected_version <> v.version then perform internal.fail('VERSION_CONFLICT', v.version::text); end if;
  if who = 'client' and (now() > internal.deadline(v.id) or s.state <> 'booked') then perform internal.fail('TOO_LATE'); end if;
  old := internal.visit_resources(v.id);
  perform internal.lock_resources(old || internal.stay_resources(b.id, i));
  c := internal.stay_calc(b, i, who = 'client', s);
  if c ->> 'why' is not null then perform internal.fail(c ->> 'why', c ->> 'hint'); end if;
  f := v.total + v.discount + v.covered; nf := (c ->> 'total')::bigint; items := c #> '{_,items}';
  if p_expected_total is not null and p_expected_total <> nf then perform internal.fail('PRICE_CHANGED', nf::text); end if;
  if nf <> f and v.paid_at is not null and v.total > v.prepaid then perform internal.fail('VISIT_PAID'); end if;
  if nf < v.prepaid then perform internal.fail('PREPAID_MORE', v.prepaid::text); end if;

  perform internal.free_visit(v.id);
  delete from public.allocations a using public.visit_items x where x.visit_id = v.id and x.pos > jsonb_array_length(items) and a.visit_item_id = x.id;
  delete from public.visit_item_resources r using public.visit_items x where x.visit_id = v.id and x.pos > jsonb_array_length(items) and r.visit_item_id = x.id;
  delete from public.visit_items where visit_id = v.id and pos > jsonb_array_length(items);
  update public.visit_items x set service_id = (e ->> 'service_id')::uuid, service_name = e ->> 'name', price = (e ->> 'price')::bigint, duration_min = (e ->> 'dur')::int, parallel = (e ->> 'parallel')::boolean
    from jsonb_array_elements(items) with ordinality t(e, o) where x.visit_id = v.id and x.pos = o;
  perform internal.stay_store(v.id, items);
  moved := (s.from_d = (c ->> 'from')::date) and (s.to_d, s.unit_id) is distinct from ((c ->> 'to')::date, (c ->> 'unit_id')::uuid);
  if s.state = 'in' and s.unit_id <> (c ->> 'unit_id')::uuid then update public.units set dirty = true where id = s.unit_id; end if;       -- переселили: у старому місці вже жили
  update public.stays set unit_id = (c ->> 'unit_id')::uuid, from_d = (c ->> 'from')::date, to_d = (c ->> 'to')::date, out_at = (c #>> '{_,out_at}')::timestamptz, guests = (c ->> 'guests')::int, kids = (c ->> 'kids')::int,
      check_in = (c ->> 'check_in')::time, check_out = (c ->> 'check_out')::time, late_out = (c ->> 'late_out')::time, ask = i, terms = c #> '{_,terms}', hours = c #> '{_,hours}', lines = c -> 'lines',
      deposit = case when deposit_state = 'none' then (c ->> 'deposit')::bigint else deposit end where visit_id = v.id;
  if nf <> f then                                                                                                                      -- знижка й абонементи лишаються, перераховуємо від нової вартості
    update public.visits set total = nf, discount = 0, covered = 0, paid_at = case when v.total <= v.prepaid then null else paid_at end where id = v.id;
    perform internal.reprice(v.id, v.discount_rate, v.discount);
  end if;
  update public.visits set version = version + 1, updated_at = now() where id = v.id;
  perform internal.refill_blocks(old);
  -- Про новий день заїзду лист надсилає журнал візитів; тут ті зміни, яких він не бачить
  if moved and exists (select from internal.mail where visit_id = v.id) then
    delete from internal.outbox where visit_id = v.id and kind = 'moved' and done_at is null and tries = 0;
    insert into internal.outbox (kind, visit_id) values ('moved', v.id);
    perform internal.poke();
  end if;
  return case who when 'staff' then public.app_visit(v.id) else internal.visit_json(v.id) end;
end $$;

create function public.stay_state(p_visit_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- {state:'booked'|'in'|'out', deposit_state:'none'|'held'|'returned'|'kept'}. Виїхали: місце одразу в списку на прибирання
declare v public.visits := internal.lock_visit(p_visit_id); s public.stays; st text; ds text;
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_role(v.business_id, '{owner,admin,receptionist}'); perform internal.need_object(p);
  select * into s from public.stays where visit_id = v.id for no key update;
  if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  st := internal.jtext(p, 'state', 10, s.state); ds := internal.jtext(p, 'deposit_state', 10, s.deposit_state);
  if st is null or st not in ('booked', 'in', 'out') or ds is null or ds not in ('none', 'held', 'returned', 'kept') then perform internal.fail('BAD_INPUT', 'state'); end if;
  if st <> s.state and v.status not in ('confirmed', 'completed') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if ds <> 'none' and s.deposit = 0 then perform internal.fail('BAD_INPUT', 'deposit_state'); end if;
  update public.stays set state = st, deposit_state = ds where visit_id = v.id;
  if st = 'out' and s.state <> 'out' then update public.units set dirty = true where id = s.unit_id; end if;
  if st = 'in' and s.state <> 'in' then update public.units set dirty = false where id = s.unit_id and dirty; end if;                       -- гості вже всередині: прибирати нема чого, хоч «Готово» й забули натиснути
  return public.app_visit(v.id);
end $$;

create function internal.team_unit(p_unit uuid, p_roles public.member_role[]) returns public.units language plpgsql stable as $$
declare u public.units;
begin
  select * into u from public.units where id = p_unit and gone_at is null;
  if u.id is null or not internal.has_role(u.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('UNKNOWN_UNIT'); end if;
  perform internal.need_role(u.business_id, p_roles);
  return u;
end $$;

create function public.unit_clean(p_unit_id uuid, p_clean boolean default true) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Будь-хто з команди: прибиральник має звичайну роль майстра. false = «треба прибрати»
declare u public.units := internal.team_unit(p_unit_id, '{owner,admin,receptionist,staff}');
begin
  if p_clean is null then perform internal.fail('BAD_INPUT', 'clean'); end if;
  update public.units set dirty = not p_clean, cleaned_at = case when p_clean then now() else cleaned_at end, cleaned_by = case when p_clean then internal.uid() else cleaned_by end where id = u.id and dirty = p_clean;
  return jsonb_build_object('id', u.id, 'dirty', not p_clean);
end $$;

create function public.block_unit(p_unit_id uuid, p_from text, p_to text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- За ніч: ночі [from, to), як у бронюванні. За годину: дні включно («2026-08-01») або точний час («2026-08-01T10:00»).
-- Нічого не скасовує: affected_visits = хто вже стоїть у цих датах. Зняти: remove_timeoff(id)
declare u public.units := internal.team_unit(p_unit_id, '{owner,admin,receptionist}'); tz_ text := internal.unit_tz(u.business_id); a timestamptz; z timestamptz; day boolean := p_from ~ '^\d{4}-\d\d-\d\d$' and p_to ~ '^\d{4}-\d\d-\d\d$';
begin
  if p_from is null or p_to is null or length(p_reason) > 200 or not (day or u.mode = 'hour' and p_from ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d$' and p_to ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d$') then perform internal.fail('BAD_INPUT', 'from/to'); end if;
  begin
    if not day then a := p_from::timestamp at time zone tz_; z := p_to::timestamp at time zone tz_;
    elsif u.mode = 'hour' then a := p_from::date::timestamp at time zone tz_; z := (p_to::date + 1)::timestamp at time zone tz_;
    elsif p_to::date > p_from::date then a := (p_from::date + u.check_in) at time zone tz_; z := (p_to::date + u.check_out) at time zone tz_; end if;
  exception when datetime_field_overflow or invalid_datetime_format then perform internal.fail('BAD_INPUT', 'from/to');
  end;
  if a is null or z is null or z <= a or z - a > interval '1100 days' then perform internal.fail('BAD_INPUT', 'from/to'); end if;
  return public.add_timeoff(u.resource_id, a, z, 'block', nullif(btrim(p_reason), ''));
end $$;

create function public.app_stays(p_business_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp set jit = off as $$
-- Шахматка, заїзди й виїзди, прибирання. Хто бачить лише своє (прибиральник), дістає дати й гостей без імен, телефонів і грошей
declare lim boolean := internal.only_resource(p_business_id) is not null; tz_ text := internal.unit_tz(p_business_id); today date := (now() at time zone tz_)::date; a timestamptz; z timestamptz; ids uuid[];
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 100 then perform internal.fail('BAD_INPUT', 'range: up to 100 days'); end if;
  a := p_from::timestamp at time zone tz_; z := (p_to + 1)::timestamp at time zone tz_;
  select coalesce(array_agg(s.visit_id), '{}') into ids from public.stays s join public.visits v on v.id = s.visit_id where s.business_id = p_business_id and s.to_d >= p_from and s.from_d <= p_to and v.status <> 'cancelled';
  return jsonb_build_object('today', today,
    'stays', case when lim then (select coalesce(jsonb_agg(jsonb_build_object('visit_id', v.id, 'status', v.status, 'local_start', internal.local(v.starts_at, tz_), 'local_end', internal.local(v.ends_at, tz_),
            'stay', (internal.vis_stay(v.id) -> 'stay') - '{lines,deposit,deposit_state,package_id,pack_left}'::text[]) order by v.starts_at, v.id), '[]') from public.visits v where v.id = any (ids))
        else (select coalesce(jsonb_agg(x.j::jsonb order by x.starts_at, x.id), '[]') from internal.staff_visits(ids) x) end,
    'blocks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'unit_id', u.id, 'local_start', internal.local(lower(t.during), tz_), 'local_end', internal.local(upper(t.during), tz_), 'reason', t.reason) order by lower(t.during), t.id), '[]')
        from public.units u join public.timeoffs t on t.resource_id = u.resource_id where u.business_id = p_business_id and u.gone_at is null and t.active and t.during && tstzrange(a, z)),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('visit_id', v.id, 'unit_id', u.id, 'local_start', internal.local(lower(al.core), tz_), 'local_end', internal.local(upper(al.core), tz_),
            'client_name', case when not lim then v.client_name end, 'stay', exists (select from public.stays s where s.visit_id = v.id)) order by lower(al.core), v.id), '[]')
        from public.units u join public.allocations al on al.resource_id = u.resource_id and al.active and al.kind = 'booking' and al.during && tstzrange(a, z) join public.visit_items i on i.id = al.visit_item_id join public.visits v on v.id = i.visit_id
        where u.business_id = p_business_id and u.mode = 'hour'),
    -- Прибирання завжди про сьогодні, хоч які дати на екрані. dirty: гості вже виїхали; today: виїзд сьогодні, ще не виїхали
    'clean', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', u.id, 'unit', u.name, 'kind', u.kind, 'state', case when u.dirty then 'dirty' else 'today' end, 'free_at', internal.local(o.out_at, tz_),
            'next_at', internal.local(nx.at, tz_), 'next_guests', nx.guests, 'next_kids', nx.kids) order by not u.dirty, nx.at nulls last, u.sort, u.id), '[]')
        from public.units u
        left join lateral (select s.out_at from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'completed', 'cancel_requested') where s.unit_id = u.id and s.to_d = today and s.state <> 'out' order by s.out_at limit 1) o on true
        left join lateral (select v.starts_at at, s.guests, s.kids from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'cancel_requested') where s.unit_id = u.id and s.from_d >= today and s.state = 'booked' order by v.starts_at limit 1) nx on true
        where u.business_id = p_business_id and u.gone_at is null and (u.dirty or o.out_at is not null)),
    'cleaned', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', u.id, 'at', internal.local(u.cleaned_at, tz_), 'by', (select w.name from public.users w where w.id = u.cleaned_by)) order by u.cleaned_at desc), '[]')
        from public.units u where u.business_id = p_business_id and u.gone_at is null and not u.dirty and u.cleaned_at >= today::timestamp at time zone tz_));
end $$;

create function internal.tick_stay() returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Час виїзду минув, а «Виїхали» ніхто не натиснув: закриваємо самі, місце йде в список на прибирання. Скасовані й ті, хто не приїхав, просто закриваються
declare r record;
begin
  for r in select s.visit_id, s.unit_id, v.status from public.stays s join public.visits v on v.id = s.visit_id where s.state <> 'out' and s.out_at <= now() order by s.visit_id limit 500 for update of s skip locked loop
    update public.stays set state = 'out' where visit_id = r.visit_id;
    if r.status in ('confirmed', 'completed', 'cancel_requested') then update public.units set dirty = true where id = r.unit_id; end if;
  end loop;
end $$;

-- =====================================================================
--  НАЛАШТУВАННЯ МІСЦЬ
-- =====================================================================
create function internal.unit_kind(p_kind text) returns jsonb language sql immutable as $$
  select case p_kind when 'cabin' then '{"by":"night","name":"Будиночок","guests":4,"price":2000}' when 'flat' then '{"by":"night","name":"Квартира","guests":4,"price":1500}'
    when 'bed' then '{"by":"night","name":"Номер","guests":2,"price":1000}' when 'bunk' then '{"by":"night","name":"Ліжко","guests":1,"price":400}' when 'dome' then '{"by":"night","name":"Купол","guests":2,"price":2500}'
    when 'tent' then '{"by":"night","name":"Намет","guests":2,"price":500}' when 'sauna' then '{"by":"hour","name":"Сауна","guests":6,"price":700,"min_hours":2,"gap_min":30}' when 'tub' then '{"by":"hour","name":"Чан","guests":6,"price":600,"min_hours":2,"gap_min":30}'
    when 'gazebo' then '{"by":"hour","name":"Альтанка","guests":10,"price":250,"min_hours":2,"gap_min":30}' when 'pool' then '{"by":"hour","name":"Басейн","guests":10,"price":500,"gap_min":15}' when 'other' then '{"by":"night","name":"Місце","guests":2,"price":1000}' end::jsonb
$$;

-- Від якого числа нумерувати нові «Номер 1, Номер 2…»: видалене чи перейменоване місце не дає двох однакових назв
create function internal.unit_base(p_business uuid, p_name text) returns int language sql stable as $$
  select greatest(coalesce(max(case when starts_with(u.name, p_name || ' ') and substr(u.name, length(p_name) + 2) ~ '^[0-9]{1,6}$' then substr(u.name, length(p_name) + 2)::int end), 0), coalesce(max((u.name = p_name)::int), 0))
  from public.units u where u.business_id = p_business and u.gone_at is null
$$;

create function public.save_unit(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Форма unit з API.md; чого немає в p, те не змінюється. Нове: досить {kind}; count = скільки однакових одразу.
-- new_id (uuid від застосунку): повторне натискання не створить друге місце. Наявні бронювання зберігають свої ціни.
declare u public.units; t jsonb; isnew boolean := false; n int; i int; e text; arr text[]; r jsonb; ids uuid[] := '{}'; rq uuid; l uuid; nm text; base int := 0;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p);
  u.id := coalesce(internal.juuid(p, 'id'), internal.juuid(p, 'new_id'));
  select * into u from public.units where id = u.id and business_id = p_business_id and gone_at is null;
  if u.id is null then
    if internal.juuid(p, 'id') is not null then perform internal.fail('UNKNOWN_UNIT'); end if;
    isnew := true; u.kind := internal.jtext(p, 'kind', 10, null); t := internal.unit_kind(u.kind);
    if t is null then perform internal.fail('BAD_INPUT', 'kind'); end if;
    u.mode := t ->> 'by'; u.guests := (t ->> 'guests')::int; u.price := (t ->> 'price')::bigint; u.min_hours := coalesce((t ->> 'min_hours')::int, 1); u.gap_min := coalesce((t ->> 'gap_min')::int, 0);
    u.extra_guest := 0; u.cleaning := 0; u.deposit := 0; u.min_nights := 1; u.max_hours := 6; u.check_in := '14:00'; u.check_out := '11:00'; u.amenities := '{}'; u.photos := '{}'; u.rules := '{}'; u.hidden := false; u.dirty := false;
    select coalesce(max(sort), 0) + 1 into u.sort from public.units where business_id = p_business_id;
    if u.kind = 'other' then u.mode := internal.jtext(p, 'by', 5, u.mode); end if;
    if u.mode is null or u.mode not in ('night', 'hour') then perform internal.fail('BAD_INPUT', 'by'); end if;
  else
    perform internal.lock_resources(array[u.resource_id]);
    select * into u from public.units where id = u.id;
    u.kind := internal.jtext(p, 'kind', 10, u.kind);
    if internal.unit_kind(u.kind) is null or u.kind <> 'other' and internal.unit_kind(u.kind) ->> 'by' <> u.mode then perform internal.fail('BAD_INPUT', 'kind'); end if;
  end if;
  if p ? 'by' and p ->> 'by' is distinct from u.mode then perform internal.fail('BAD_INPUT', 'by'); end if;             -- ночі на години не перемикаємо: на місці вже можуть бути бронювання
  u.name := internal.jtext(p, 'name', 80, u.name);
  u.note := internal.jtext(p, 'note', 1000, u.note);
  u.guests := coalesce(internal.jint(p, 'guests', 1, 1000, u.guests), u.guests);
  u.guests_in := least(coalesce(internal.jint(p, 'guests_in', 1, 1000, u.guests_in), u.guests), u.guests);
  u.price := coalesce(internal.jint(p, 'price', 0, 10000000, u.price), u.price);
  u.price_weekend := internal.jint(p, 'price_weekend', 0, 10000000, u.price_weekend);
  u.extra_guest := coalesce(internal.jint(p, 'extra_guest', 0, 10000000, u.extra_guest), 0);
  u.cleaning := coalesce(internal.jint(p, 'cleaning', 0, 10000000, u.cleaning), 0);
  u.deposit := coalesce(internal.jint(p, 'deposit', 0, 10000000, u.deposit), 0);
  u.min_nights := coalesce(internal.jint(p, 'min_nights', 1, 90, u.min_nights), 1);
  u.min_nights_weekend := internal.jint(p, 'min_nights_weekend', 1, 90, u.min_nights_weekend);
  u.min_hours := coalesce(internal.jint(p, 'min_hours', 1, 24, u.min_hours), 1);
  u.max_hours := coalesce(internal.jint(p, 'max_hours', 1, 24, greatest(u.max_hours, u.min_hours)), greatest(6, u.min_hours));
  u.gap_min := coalesce(internal.jint(p, 'gap_min', 0, 1440, u.gap_min), 0);
  u.check_in := coalesce(internal.jtime(p, 'check_in', u.check_in), '14:00'); u.check_out := coalesce(internal.jtime(p, 'check_out', u.check_out), '11:00');
  u.cancel_hours := internal.jint(p, 'cancel_hours', 0, 8760, u.cancel_hours);
  u.hidden := internal.jbool(p, 'hidden', u.hidden); u.sort := coalesce(internal.jint(p, 'sort', 0, 1000000, u.sort), u.sort);
  u.arrival := internal.jtext(p, 'arrival', 2000, u.arrival); u.door_code := internal.jtext(p, 'door_code', 60, u.door_code); u.wifi_name := internal.jtext(p, 'wifi_name', 60, u.wifi_name); u.wifi_pass := internal.jtext(p, 'wifi_pass', 100, u.wifi_pass);
  if u.max_hours < u.min_hours then perform internal.fail('BAD_INPUT', 'max_hours'); end if;
  if u.mode = 'hour' and u.extra_guest > 0 then perform internal.fail('BAD_INPUT', 'extra_guest'); end if;              -- погодинний запис не питає, скільки гостей
  if p ? 'amenities' then
    if jsonb_typeof(p -> 'amenities') <> 'array' or exists (select from jsonb_array_elements(p -> 'amenities') y where jsonb_typeof(y) <> 'string'
         or y #>> '{}' not in ('net', 'parking', 'pot', 'flame', 'grill', 'snow', 'tv', 'shower', 'washer', 'view', 'pool', 'tree')) then perform internal.fail('BAD_INPUT', 'amenities'); end if;
    u.amenities := array(select y from jsonb_array_elements_text(p -> 'amenities') with ordinality q(y, o) group by y order by min(o));
  end if;
  if p ? 'rules' then
    r := coalesce(nullif(p -> 'rules', 'null'), '{}'); perform internal.only_keys(r, '{pets,smoking,kids,party,quiet}', 'rules');
    foreach e in array array['pets', 'smoking', 'kids', 'party'] loop if r ? e then u.rules := u.rules || jsonb_build_object(e, internal.jbool(r, e, e = 'kids')); end if; end loop;
    if r ? 'quiet' then u.rules := u.rules || jsonb_build_object('quiet', internal.hm(internal.jtime(r, 'quiet', null))); end if;
  end if;
  if p ? 'photos' then
    if jsonb_typeof(p -> 'photos') <> 'array' or jsonb_array_length(p -> 'photos') > 5 then perform internal.fail('BAD_INPUT', 'photos'); end if;
    arr := array(select y from jsonb_array_elements_text(p -> 'photos') with ordinality q(y, o) order by o);
    if exists (select from unnest(arr) y where not internal.photo_ok(p_business_id, 'unit', y)) or (select count(distinct y) from unnest(arr) y) <> cardinality(arr) then perform internal.fail('BAD_INPUT', 'photos'); end if;
    u.photos := arr;
  end if;
  if p ? 'link' then
    e := internal.jtext(p, 'link', 300, null);
    if e ~ '^@[A-Za-z0-9._]{1,30}$' then e := 'https://instagram.com/' || substr(e, 2); elsif e !~* '^https?://' then e := 'https://' || e; end if;
    if e !~* '^https?://[^[:space:]/?#@:"<>]+\.[^[:space:]/?#@:"<>]{2,}(:[0-9]{1,5})?([/?#][^[:space:]"<>]*)?$' then perform internal.fail('BAD_INPUT', 'link'); end if;
    u.link := e;
  end if;
  if p ? 'map' then
    u.map := nullif(p -> 'map', 'null');
    if u.map is not null then perform internal.only_keys(u.map, '{x,y}', 'map'); u.map := jsonb_build_object('x', internal.jnum(u.map, 'x', 0, 100, null), 'y', internal.jnum(u.map, 'y', 0, 100, null)); end if;
  end if;

  perform set_config('hodynka.unit', 'on', true);
  if isnew then
    n := coalesce(internal.jint(p, 'count', 1, 100, 1), 1);
    if (select count(*) from public.units where business_id = p_business_id) + n > 5000 then perform internal.fail('LIMIT_REACHED', 'units'); end if;      -- лише запобіжник від зациклення
    l := (internal.main_location(p_business_id)).id; nm := u.name;
    if nm is null then
      nm := t ->> 'name'; base := internal.unit_base(p_business_id, nm);
    elsif n > 1 then base := internal.unit_base(p_business_id, nm); end if;
    for i in 1 .. n loop
      u.id := case when i = 1 then coalesce(internal.juuid(p, 'new_id'), gen_random_uuid()) else gen_random_uuid() end;
      if exists (select from public.units where id = u.id) then perform internal.fail('BAD_INPUT', 'new_id'); end if;
      u.name := case when n = 1 and base = 0 then nm else nm || ' ' || (base + i) end; u.resource_id := gen_random_uuid(); u.service_id := gen_random_uuid(); u.created_at := clock_timestamp();
      insert into public.resources (id, business_id, location_id, kind, name, sort) values (u.resource_id, p_business_id, l, 'room', u.name, 1000 + u.sort);
      insert into public.services (id, business_id, name, online, sort) values (u.service_id, p_business_id, u.name, false, 100000 + u.sort);
      insert into public.service_segments (business_id, service_id, pos, minutes, staff_busy, equipment_busy) values (p_business_id, u.service_id, 0, 60, false, false);
      insert into public.service_resource_requirements (business_id, service_id, kind, qty) values (p_business_id, u.service_id, 'room', 1) returning id into rq;
      insert into public.requirement_resources (business_id, requirement_id, resource_id) values (p_business_id, rq, u.resource_id);
      insert into public.units (id, business_id, resource_id, service_id, kind, mode, name, guests, guests_in, price, sort, created_at) values (u.id, p_business_id, u.resource_id, u.service_id, u.kind, u.mode, u.name, u.guests, u.guests_in, u.price, u.sort, u.created_at);
      perform internal.put_unit(u); ids := ids || u.id; u.sort := u.sort + 1;
    end loop;
  else
    if u.name is null then perform internal.fail('BAD_INPUT', 'name'); end if;
    perform internal.put_unit(u); ids := array[u.id];
  end if;
  perform set_config('hodynka.unit', '', true);
  return jsonb_build_object('id', ids[1], 'ids', to_jsonb(ids));
end $$;

create function internal.put_unit(u public.units) returns void language plpgsql as $$
-- Місце, його ресурс і його послуга завжди змінюються разом
begin
  update public.units set kind = u.kind, name = u.name, note = u.note, guests = u.guests, guests_in = u.guests_in, extra_guest = u.extra_guest, price = u.price, price_weekend = u.price_weekend, cleaning = u.cleaning, deposit = u.deposit,
    min_nights = u.min_nights, min_nights_weekend = u.min_nights_weekend, min_hours = u.min_hours, max_hours = u.max_hours, gap_min = u.gap_min, check_in = u.check_in, check_out = u.check_out, cancel_hours = u.cancel_hours,
    amenities = u.amenities, rules = u.rules, photos = u.photos, link = u.link, map = u.map, hidden = u.hidden, sort = u.sort, arrival = u.arrival, door_code = u.door_code, wifi_name = u.wifi_name, wifi_pass = u.wifi_pass where id = u.id;
  update public.resources set name = u.name where id = u.resource_id and name <> u.name;
  update public.services set name = u.name, online = u.mode = 'hour' and not u.hidden, price = u.price, price_per_hour = u.mode = 'hour', buffer_after_min = u.gap_min, step_min = 30, duration_step_min = 60,
    min_duration_min = case when u.mode = 'hour' then u.min_hours * 60 end, max_duration_min = case when u.mode = 'hour' then u.max_hours * 60 end, spans_closed_hours = u.mode = 'night', cancel_deadline_min = u.cancel_hours * 60 where id = u.service_id;
  update public.service_segments set minutes = case when u.mode = 'hour' then u.min_hours * 60 else 1440 end where service_id = u.service_id;
end $$;

create function public.order_units(p_business_id uuid, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Порядок у списку й на сторінці гостя, одним запитом. Місця, яких немає в p_ids (щойно додав хтось інший), лишаються в кінці
declare n int;
begin
  perform internal.config_lock(p_business_id);
  if p_ids is null or cardinality(p_ids) > 5000 or exists (select from unnest(p_ids) x group by x having count(*) > 1 or x is null) then perform internal.fail('BAD_INPUT', 'ids'); end if;
  if exists (select from unnest(p_ids) x where not exists (select from public.units u where u.id = x and u.business_id = p_business_id and u.gone_at is null)) then perform internal.fail('UNKNOWN_UNIT', 'ids'); end if;
  update public.units u set sort = q.k from (select w.id, row_number() over (order by array_position(p_ids, w.id) nulls last, w.sort, w.created_at, w.id) k from public.units w where w.business_id = p_business_id and w.gone_at is null) q
    where u.id = q.id and u.sort <> q.k;
  get diagnostics n = row_count;
  return jsonb_build_object('moved', n);
end $$;

create function public.delete_unit(p_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Прибрати назавжди можна, лише коли попереду немає бронювань; інакше сховати (hidden). Історія й гроші лишаються
declare u public.units := internal.team_unit(p_id, '{owner,admin}'); n int;
begin
  perform internal.config_lock(u.business_id); perform internal.lock_resources(array[u.resource_id]);
  select count(distinct i.visit_id) into n from public.allocations a join public.visit_items i on i.id = a.visit_item_id where a.resource_id = u.resource_id and a.active and upper(a.core) > now();
  if n > 0 then perform internal.fail('UNIT_HAS_STAYS', n::text); end if;
  perform set_config('hodynka.unit', 'on', true);
  update public.units set gone_at = now(), hidden = true, dirty = false, door_code = null, wifi_name = null, wifi_pass = null, arrival = null, photos = '{}' where id = u.id;
  update public.resources set active = false where id = u.resource_id;
  update public.services set active = false, online = false where id = u.service_id;
  update public.packages set active = false where hour_unit_id = u.id;
  perform set_config('hodynka.unit', '', true);
  return jsonb_build_object('id', u.id);
end $$;

-- null = ключа немає (не змінювати); порожній = усі місця
create function internal.unit_ids(p_business uuid, p jsonb, p_dflt uuid[]) returns uuid[] language plpgsql stable as $$
declare r uuid[] := coalesce(internal.jids(p, 'unit_ids', 5000), p_dflt, '{}');
begin
  if exists (select from unnest(r) x where not exists (select from public.units u where u.id = x and u.business_id = p_business)) then perform internal.fail('UNKNOWN_UNIT', 'unit_ids'); end if;
  return r;
end $$;
create function internal.own_id(p jsonb) returns uuid language sql immutable as $$ select coalesce(internal.juuid(p, 'id'), internal.juuid(p, 'new_id')) $$;

create function public.save_season(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare s public.seasons; x uuid; t text;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p); x := internal.own_id(p);
  select * into s from public.seasons where id = x and business_id = p_business_id;
  if s.id is null and internal.juuid(p, 'id') is not null then perform internal.fail('NOT_FOUND', 'season'); end if;
  if s.id is null and (select count(*) from public.seasons where business_id = p_business_id) >= 300 then perform internal.fail('LIMIT_REACHED', 'seasons'); end if;
  s.name := internal.jtext(p, 'name', 60, s.name);
  if p ? 'from' then s.from_d := internal.jdate(p, 'from', '2020-01-01', '2100-01-01'); end if;
  if p ? 'to' then s.to_d := internal.jdate(p, 'to', '2020-01-01', '2100-01-01'); end if;
  s.unit_ids := internal.unit_ids(p_business_id, p, s.unit_ids); s.price := internal.jint(p, 'price', 0, 10000000, s.price); s.min_nights := internal.jint(p, 'min_nights', 1, 90, s.min_nights);
  if p ? 'percent' then
    t := p ->> 'percent';
    if t !~ '^-?[0-9]{1,3}$' or t::int not between -90 and 500 then perform internal.fail('BAD_INPUT', 'percent: -90..500'); end if;
    s.percent := nullif(t::int, 0);
  end if;
  if s.name is null or s.from_d is null or s.to_d is null or s.to_d < s.from_d or num_nonnulls(s.price, s.percent) = 2 or num_nonnulls(s.price, s.percent, s.min_nights) = 0 then perform internal.fail('BAD_INPUT', 'season'); end if;
  begin
    insert into public.seasons (id, business_id, name, from_d, to_d, unit_ids, price, percent, min_nights) values (coalesce(s.id, x, gen_random_uuid()), p_business_id, s.name, s.from_d, s.to_d, s.unit_ids, s.price, s.percent, s.min_nights)
      on conflict (id) do update set name = excluded.name, from_d = excluded.from_d, to_d = excluded.to_d, unit_ids = excluded.unit_ids, price = excluded.price, percent = excluded.percent, min_nights = excluded.min_nights where seasons.business_id = p_business_id returning id into x;
  end;
  if not found then perform internal.fail('BAD_INPUT', 'new_id'); end if;
  return jsonb_build_object('id', x);
end $$;

create function public.save_addon(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare a public.addons; x uuid;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p); x := internal.own_id(p);
  select * into a from public.addons where id = x and business_id = p_business_id;
  if a.id is null and internal.juuid(p, 'id') is not null then perform internal.fail('NOT_FOUND', 'addon'); end if;
  if a.id is null and (select count(*) from public.addons where business_id = p_business_id) >= 100 then perform internal.fail('LIMIT_REACHED', 'addons'); end if;
  a.name := internal.jtext(p, 'name', 80, a.name); a.icon := internal.jtext(p, 'icon', 20, a.icon); a.price := internal.jint(p, 'price', 0, 10000000, a.price); a.per := internal.jtext(p, 'per', 12, coalesce(a.per, 'once'));
  a.max_qty := coalesce(internal.jint(p, 'max_qty', 1, 999, coalesce(a.max_qty, 1)), 1); a.unit_ids := internal.unit_ids(p_business_id, p, a.unit_ids); a.active := internal.jbool(p, 'active', coalesce(a.active, true));
  if a.name is null or a.price is null or a.per is null or a.per not in ('once', 'night', 'guest', 'guest_night') or a.icon !~ '^[a-z][a-zA-Z0-9]*$' then perform internal.fail('BAD_INPUT', 'addon'); end if;
  insert into public.addons (id, business_id, name, icon, price, per, max_qty, unit_ids, active) values (coalesce(a.id, x, gen_random_uuid()), p_business_id, a.name, a.icon, a.price, a.per, a.max_qty, a.unit_ids, a.active)
    on conflict (id) do update set name = excluded.name, icon = excluded.icon, price = excluded.price, per = excluded.per, max_qty = excluded.max_qty, unit_ids = excluded.unit_ids, active = excluded.active where addons.business_id = p_business_id returning id into x;
  if not found then perform internal.fail('BAD_INPUT', 'new_id'); end if;
  return jsonb_build_object('id', x);
end $$;

create function public.save_package(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare k public.packages; x uuid;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p); x := internal.own_id(p);
  select * into k from public.packages where id = x and business_id = p_business_id;
  if k.id is null and internal.juuid(p, 'id') is not null then perform internal.fail('NOT_FOUND', 'package'); end if;
  if k.id is null and (select count(*) from public.packages where business_id = p_business_id) >= 100 then perform internal.fail('LIMIT_REACHED', 'packages'); end if;
  k.name := internal.jtext(p, 'name', 80, k.name); k.text := internal.jtext(p, 'text', 600, k.text); k.price := internal.jint(p, 'price', 0, 10000000, k.price); k.min_nights := coalesce(internal.jint(p, 'min_nights', 1, 90, coalesce(k.min_nights, 1)), 1);
  k.unit_ids := internal.unit_ids(p_business_id, p, k.unit_ids); k.addon_ids := coalesce(internal.jids(p, 'addon_ids', 100), k.addon_ids, '{}'); k.active := internal.jbool(p, 'active', coalesce(k.active, true));
  if p ? 'hour_unit_id' then k.hour_unit_id := internal.juuid(p, 'hour_unit_id'); end if;
  k.hours := internal.jint(p, 'hours', 1, 24, k.hours);
  if k.hour_unit_id is null then k.hours := null; end if;
  if k.name is null or k.price is null or k.hour_unit_id is not null and k.hours is null then perform internal.fail('BAD_INPUT', 'package'); end if;
  if exists (select from unnest(k.addon_ids) y where not exists (select from public.addons a where a.id = y and a.business_id = p_business_id)) then perform internal.fail('ADDON_UNFIT'); end if;
  if k.hour_unit_id is not null and not exists (select from public.units u where u.id = k.hour_unit_id and u.business_id = p_business_id and u.mode = 'hour' and u.gone_at is null) then perform internal.fail('UNKNOWN_UNIT', 'hour_unit_id'); end if;
  insert into public.packages (id, business_id, name, text, unit_ids, min_nights, addon_ids, hour_unit_id, hours, price, active) values (coalesce(k.id, x, gen_random_uuid()), p_business_id, k.name, k.text, k.unit_ids, k.min_nights, k.addon_ids, k.hour_unit_id, k.hours, k.price, k.active)
    on conflict (id) do update set name = excluded.name, text = excluded.text, unit_ids = excluded.unit_ids, min_nights = excluded.min_nights, addon_ids = excluded.addon_ids, hour_unit_id = excluded.hour_unit_id, hours = excluded.hours, price = excluded.price, active = excluded.active
      where packages.business_id = p_business_id returning id into x;
  if not found then perform internal.fail('BAD_INPUT', 'new_id'); end if;
  return jsonb_build_object('id', x);
end $$;

-- Видалення не чіпає бронювань: умови, назви й ціни в них свої
create function internal.drop_row(p_table text, p_id uuid) returns jsonb language plpgsql as $$
declare b uuid;
begin
  execute format('select business_id from public.%I where id = $1', p_table) into b using p_id;
  if b is null or not internal.has_role(b, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.config_lock(b);
  execute format('delete from public.%I where id = $1', p_table) using p_id;
  if p_table = 'addons' then update public.packages set addon_ids = array_remove(addon_ids, p_id) where business_id = b and p_id = any (addon_ids); end if;
  return jsonb_build_object('id', p_id);
end $$;
create function public.delete_season(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$ begin return internal.drop_row('seasons', p_id); end $$;
create function public.delete_addon(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$ begin return internal.drop_row('addons', p_id); end $$;
create function public.delete_package(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$ begin return internal.drop_row('packages', p_id); end $$;

-- ---------- Перший запуск: «що у вас є» --------------------------------------
alter function public.start_business(text, text, text, text, text, text, boolean) rename to start_core;
alter function public.start_core(text, text, text, text, text, text, boolean) set schema internal;
create function public.start_business(p_name text, p_slug text, p_sphere text, p_owner_name text default null, p_address text default null, p_phone text default null, p_owner_works boolean default true, p_units jsonb default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_units: [{kind:'cabin', count:3, …поля save_unit}] або просто ["cabin","sauna"]. Порожній список: «здаю, але місця додам пізніше». Послуги спеціалістів за сферою створюються, як і раніше
declare r jsonb; b uuid; e jsonb; svc uuid;
begin
  if coalesce(jsonb_typeof(p_units), 'null') not in ('array', 'null') or jsonb_typeof(p_units) = 'array' and jsonb_array_length(p_units) > 30 then perform internal.fail('BAD_INPUT', 'units'); end if;
  r := internal.start_core(p_name, p_slug, p_sphere, p_owner_name, p_address, p_phone, p_owner_works); b := (r ->> 'business_id')::uuid;
  if coalesce(jsonb_typeof(p_units), 'null') = 'null' then return r; end if;
  if p_sphere = 'rooms' then                                                       -- зразковий «Зал» потрібен лише тим, хто не сказав, що саме здає
    for svc in select id from public.services where business_id = b loop delete from public.services where id = svc; end loop;
    delete from public.resources where business_id = b and kind = 'room';
  end if;
  for e in select x from jsonb_array_elements(p_units) with ordinality t(x, o) order by o loop
    if jsonb_typeof(e) = 'string' then e := jsonb_build_object('kind', e); end if;
    if jsonb_typeof(e) <> 'object' or e ? 'id' then perform internal.fail('BAD_INPUT', 'units'); end if;
    perform public.save_unit(b, e);
  end loop;
  update public.businesses set max_advance_days = 365 where id = b and exists (select from public.units where business_id = b and mode = 'night');       -- відпустку планують заздалегідь
  return r;
end $$;

-- =====================================================================
--  ЗВʼЯЗОК ІЗ РЕШТОЮ
-- =====================================================================
-- Перебування не можна перенести, як погодинний запис: одна перевірка закриває reschedule_booking, get_free_slots для перенесення, reassign_booking і swap_visits
alter function internal.replan_items(uuid, jsonb, boolean) rename to replan_core;
create function internal.replan_items(p_visit uuid, p_swap jsonb, p_any_staff boolean) returns jsonb language plpgsql stable as $$
begin
  if exists (select from public.stays where visit_id = p_visit) then perform internal.fail('USE_STAY_CHANGE'); end if;
  return internal.replan_core(p_visit, p_swap, p_any_staff);
end $$;

-- Гроші прийшли після того, як ми звільнили дати: повертаємо те саме перебування, якщо дати ще вільні
alter function internal.prepay_restore(public.visits) rename to prepay_restore_core;
create function internal.prepay_restore(v public.visits) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare s public.stays; items jsonb; tz_ text;
begin
  select * into s from public.stays where visit_id = v.id;
  if s.visit_id is null then return internal.prepay_restore_core(v); end if;
  if v.starts_at <= now() then return false; end if;
  tz_ := internal.unit_tz(v.business_id);
  perform internal.lock_resources(array(select distinct x.resource_id from public.visit_item_resources x join public.visit_items i on i.id = x.visit_item_id where i.visit_id = v.id));
  select jsonb_agg(jsonb_build_object('service_id', i.service_id, 'name', i.service_name, 'parallel', i.parallel, 'price', i.price, 'dur', i.duration_min, 'start', i.starts_at, 'end', i.ends_at, 'res', u.resource_id,
      'full_end', case when u.mode = 'night' then ((i.ends_at at time zone tz_) + make_interval(mins => u.gap_min)) at time zone tz_ else i.ends_at + make_interval(mins => u.gap_min) end) order by i.pos)
    into items from public.visit_items i join public.units u on u.service_id = i.service_id and u.gone_at is null where i.visit_id = v.id;
  if jsonb_array_length(items) is distinct from (select count(*)::int from public.visit_items where visit_id = v.id) then return false; end if;
  perform internal.stay_store(v.id, items);
  update public.visits set status = 'confirmed', cancelled_at = null, cancel_reason = null, version = version + 1, updated_at = now() where id = v.id;
  update internal.prepay_holds set expired_at = null where visit_id = v.id;
  return true;
exception
  when deadlock_detected or serialization_failure or lock_not_available then raise;
  when others then return false;
end $$;

create or replace function public.app_calendar(p_business_id uuid, p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp set jit = off as $$
-- Перебування за ніч сюди не входять (для них app_stays): інакше вони закривали б увесь день. Години сауни, заброньовані разом із ночами,
-- видно як зайнятий час: blocks[].kind = 'stay' і visit_id.
declare mine uuid := internal.only_resource(p_business_id); tz_ text := internal.loc_tz(internal.main_location(p_business_id)); a timestamptz; z timestamptz; ids uuid[];
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 100 then perform internal.fail('BAD_INPUT', 'range: up to 100 days'); end if;
  a := p_from::timestamp at time zone tz_; z := (p_to + 1)::timestamp at time zone tz_;
  select coalesce(array_agg(v.id), '{}') into ids from public.visits v
    where v.business_id = p_business_id and v.starts_at < z and v.starts_at > a - interval '60 days' and v.ends_at > a and v.status <> 'cancelled'
      and (mine is null or v.id in (select internal.resource_visits(mine))) and not exists (select from public.stays s where s.visit_id = v.id);
  return json_build_object(
    'visits', (select coalesce(json_agg(x.j order by x.starts_at, x.id), '[]') from internal.staff_visits(ids) x),
    'blocks', (select coalesce(json_agg(q.j order by q.s, q.id), '[]') from (
        select lower(t.during) s, t.id, json_build_object('id', t.id, 'resource_id', t.resource_id, 'kind', t.kind, 'local_start', internal.local(lower(t.during), tz_), 'local_end', internal.local(upper(t.during), tz_), 'reason', t.reason) j
        from public.timeoffs t join public.resources r on r.id = t.resource_id
        where r.business_id = p_business_id and t.active and t.during && tstzrange(a, z) and (mine is null or t.resource_id = mine) and not exists (select from public.units u where u.resource_id = t.resource_id and u.mode = 'night')
        union all
        select lower(al.core), i.id, json_build_object('id', i.id, 'resource_id', al.resource_id, 'kind', 'stay', 'visit_id', v.id, 'local_start', internal.local(lower(al.core), tz_), 'local_end', internal.local(upper(al.core), tz_), 'reason', v.client_name)
        from public.stays s join public.visits v on v.id = s.visit_id join public.visit_items i on i.visit_id = v.id and i.pos > 1 join public.allocations al on al.visit_item_id = i.id and al.active
        where mine is null and s.business_id = p_business_id and s.to_d >= p_from and s.from_d <= p_to and al.core && tstzrange(a, z)) q));
end $$;

-- ---------- Права ----------------------------------------------------------
do $$ declare f record;
  guest text[] := array['stay_search', 'stay_days', 'stay_quote', 'create_stay', 'stay_info', 'stay_change'];
  member text[] := array['app_stays', 'save_unit', 'order_units', 'delete_unit', 'save_season', 'delete_season', 'save_addon', 'delete_addon', 'save_package', 'delete_package', 'staff_stay', 'stay_state', 'unit_clean', 'block_unit', 'start_business', 'app_calendar'];
begin
  for f in select p.oid::regprocedure s, p.proname::text n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (guest || member) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n = any (guest) then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.proname = any (array['hm', 'jtime', 'jnum', 'only_keys', 'unit_tz', 'stay_public', 'unit_guard', 'forget_units', 'unit_json', 'season_json', 'addon_json',
      'package_json', 'cfg_stay', 'pub_stay', 'vis_stay', 'pack_left', 'hour_item', 'save_stay', 'tick_stay', 'territory', 'unit_rate', 'stay_min', 'unit_busy', 'night_range', 'prep', 'prep_core', 'rate_plan', 'plan', 'stay_input', 'stay_calc', 'stay_near', 'stay_hinted', 'stay_of',
      'stay_store', 'stay_resources', 'put_stay', 'team_unit', 'unit_kind', 'unit_base', 'put_unit', 'unit_ids', 'own_id', 'drop_row', 'start_core', 'replan_items', 'replan_core', 'prepay_restore', 'prepay_restore_core']) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
