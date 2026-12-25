-- 2.0: Telegram-нагадування, «Приведи друга», код сертифіката під час запису, посилання на відгуки, точка на карті, підказки.
-- Усе вимкнене, доки власник не налаштує; Telegram мовчить, доки бот не підключений (internal.bot порожня).

-- ---------- Налаштування ---------------------------------------------------
create table internal.extra (
  business_id uuid primary key references public.businesses on delete cascade,
  friend_on boolean not null default false,
  friend_percent int not null default 10 check (friend_percent between 1 and 50),
  -- Лише https і лише справжні адреси Google та Instagram. google.com/url перенаправляє куди завгодно, тому його немає
  google text check (length(google) <= 500 and google ~ '^https://((g[.]page|maps[.]app[.]goo[.]gl|share[.]google|goo[.]gl/maps)/|((www|maps|search)[.])?google[.](com|[a-z]{2}|com?[.][a-z]{2})/(maps[/?]|search[/?]|local/|[?]))[^[:space:]"''<>\\]+$'),
  insta text check (insta ~ '^https://(www[.])?instagram[.]com/[A-Za-z0-9_.]{1,30}/?([?][A-Za-z0-9_.=&%-]{0,200})?$')
);
-- Точка на карті. point_for: для якої адреси її поставили. Адресу змінили → стара точка повела б не туди, тому її не показуємо
alter table public.locations add column lat numeric(8, 6) check (lat between -85 and 85), add column lng numeric(9, 6) check (lng between -180 and 180), add column point_for text,
  add constraint point_whole check ((lat is null) = (lng is null));

create function internal.addr_key(p text) returns text language sql immutable as $$
  select regexp_replace(lower(coalesce(p, '') collate "und-x-icu"), '[[:space:].,;:/«»"''’ʼ`-]', '', 'g') $$;
create function internal.point(l public.locations) returns jsonb language sql stable as $$
  select case when l.lat is not null and internal.addr_key(l.address) = internal.addr_key(l.point_for) then jsonb_build_object('lat', l.lat::float8, 'lng', l.lng::float8) end $$;

-- ---------- Telegram: один бот на всю Hodynka ---------------------------------
-- Токена тут немає: він лише в секреті функцій TELEGRAM_BOT_TOKEN. name з'являється, коли функція bot перевірила токен
create table internal.bot (one boolean primary key default true check (one), name text check (name ~ '^[A-Za-z0-9_]{5,32}$'), at timestamptz not null default now());
insert into internal.bot default values;
create table internal.tg_codes (hash bytea primary key, visit_id uuid not null references public.visits on delete cascade, manage text, at timestamptz not null default now());
create index on internal.tg_codes (visit_id);
create table internal.tg_links (
  visit_id uuid primary key references public.visits on delete cascade,
  chat bigint not null,
  manage text,                                             -- для кнопки «Перенести чи скасувати», як у internal.mail
  told_at timestamptz not null default now(),              -- коли людина востаннє дізналася час візиту
  reminded_for timestamptz                                 -- про який час уже нагадали: повторний запуск не нагадає вдруге
);
create index on internal.tg_links (chat);
-- Окремо від outbox: там рахують денну межу листів
create table internal.tg_out (
  id bigint generated always as identity primary key,
  visit_id uuid not null references public.visits on delete cascade,
  kind text not null check (kind in ('confirm', 'moved', 'cancelled', 'reminder')),
  starts_at timestamptz not null,
  tries int not null default 0, next_at timestamptz not null default now(), created_at timestamptz not null default now(), done_at timestamptz
);
create index on internal.tg_out (next_at) where done_at is null;
create index on internal.tg_out (visit_id);
-- Telegram повторює повідомлення, якщо не дочекався відповіді. Тоді віддаємо ту саму відповідь і нічого не робимо вдруге
create table internal.tg_updates (id bigint primary key, reply jsonb, at timestamptz not null default now());

-- ---------- Друзі й сертифікати ------------------------------------------------
create table internal.friend_codes (visit_id uuid primary key references public.visits on delete cascade, code text not null unique);
create table internal.friends (
  visit_id uuid primary key references public.visits on delete cascade,        -- перший візит друга
  business_id uuid not null references public.businesses on delete cascade,
  from_visit uuid not null references public.visits on delete cascade,         -- з якого запису запросили
  percent int not null,                                                        -- скільки обіцяли тоді: пізніша зміна відсотка нічого не міняє
  used_visit uuid references public.visits on delete set null                  -- де запрошувач використав свою знижку
);
create index on internal.friends (business_id);
create index on internal.friends (from_visit);
create index on internal.friends (used_visit);
create table internal.visit_certs (visit_id uuid primary key references public.visits on delete cascade, code text not null check (code ~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$'));

do $$ declare t text; begin
  foreach t in array array['extra', 'bot', 'tg_codes', 'tg_links', 'tg_out', 'tg_updates', 'friend_codes', 'friends', 'visit_certs'] loop
    execute format('alter table internal.%I enable row level security', t);
    execute format('revoke all on internal.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- ---------- Гачки ---------------------------------------------------------------
create or replace function internal.cfg_extra(p_business uuid, p_admin boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('extra', jsonb_build_object('friend_on', coalesce(e.friend_on, false), 'friend_percent', coalesce(e.friend_percent, 10), 'google', e.google, 'insta', e.insta,
    'point', internal.point(l), 'point_old', l.lat is not null and internal.point(l) is null, 'telegram', (select name from internal.bot)))
  from internal.main_location(p_business) l left join internal.extra e on e.business_id = p_business $$;

create or replace function internal.pub_extra(p_business uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('extra', jsonb_strip_nulls(jsonb_build_object('google', e.google, 'insta', e.insta, 'point', internal.point(l), 'telegram', (select name from internal.bot),
    'friend', case when e.friend_on then e.friend_percent end,
    'cert', case when exists (select from public.passes p where p.business_id = p_business and p.kind = 'money' and p.cancelled_at is null) then true end)))
  from internal.main_location(p_business) l left join internal.extra e on e.business_id = p_business $$;

create function internal.vis_point(p_visit uuid) returns jsonb language sql stable as $$
  select coalesce((select jsonb_build_object('extra', jsonb_build_object('point', internal.point(l))) from public.visits v join public.locations l on l.id = v.location_id where v.id = p_visit and internal.point(l) is not null), '{}') $$;
create or replace function internal.vis_extra(p_visit uuid) returns jsonb language sql stable as $$
  -- Точка потрібна листам: notify_take кличе service_role. Застосунок і сторінка мають її в налаштуваннях закладу,
  -- тож календар із тисячами візитів за неї не платить: цей вираз планувальник вбудовує, і функція не викликається
  select case when current_setting('role', true) = 'service_role' then internal.vis_point(p_visit) else '{}'::jsonb end $$;

create or replace function internal.save_extra(p_business uuid, p jsonb) returns void language plpgsql as $$
-- p.extra = { friend_on?, friend_percent?, google?, insta?, point?: {lat,lng} | null }. Чого немає, те не змінюється
declare x jsonb := p -> 'extra'; e internal.extra; pt jsonb; l public.locations;
begin
  if x is null or x = 'null' then return; end if;
  perform internal.need_object(x);
  if x ? 'friend_on' or x ? 'friend_percent' then perform internal.need_role(p_business, '{owner}'); end if;
  insert into internal.extra (business_id) values (p_business) on conflict do nothing;
  select * into e from internal.extra where business_id = p_business;
  begin
    update internal.extra set friend_on = internal.jbool(x, 'friend_on', e.friend_on), friend_percent = coalesce(internal.jint(x, 'friend_percent', 1, 50, e.friend_percent), e.friend_percent),
      google = internal.jtext(x, 'google', 500, e.google), insta = internal.jtext(x, 'insta', 300, e.insta) where business_id = p_business;
  exception when check_violation then perform internal.fail('BAD_LINK');
  end;
  if x ? 'point' then
    pt := x -> 'point'; l := internal.main_location(p_business);
    if pt = 'null' then update public.locations set lat = null, lng = null, point_for = null where id = l.id;
    elsif jsonb_typeof(pt) = 'object' and jsonb_typeof(pt -> 'lat') = 'number' and jsonb_typeof(pt -> 'lng') = 'number'
        and (pt ->> 'lat')::float8 between -85 and 85 and (pt ->> 'lng')::float8 between -180 and 180 then
      update public.locations set lat = (pt ->> 'lat')::numeric, lng = (pt ->> 'lng')::numeric, point_for = address where id = l.id;
    else perform internal.fail('BAD_INPUT', 'point'); end if;
  end if;
end $$;

-- ---------- Хто це: лише доведені записи ------------------------------------------
create function internal.mine(p_business uuid, p jsonb) returns uuid[] language sql stable as $$
-- p = ["візит.токен", …] з пристрою клієнта, разом із записами його кабінету. Введений телефон нічого не доводить:
-- картку гостя знаходять за номером, тому чужий номер відкрив би чужу історію
  select coalesce(array_agg(v.id), '{}') from public.visits v where v.business_id = p_business and (
    v.customer_account_id = internal.uid()
    or exists (select from public.visit_tokens k join (
        select split_part(t, '.', 1) i, split_part(t, '.', 2) s from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]' end) with ordinality q(t, n)
        where n <= 20 and t ~ '^[0-9a-f-]{36}[.][0-9a-f]{32,128}$') q on q.i = k.visit_id::text and k.token_hash = internal.key_hash(q.s)
      where k.visit_id = v.id))
$$;

-- «0671234567» і «+380671234567» — одна людина
create function internal.phone_key(p text) returns text language sql immutable as $$ select case when length(d) >= 9 then right(d, 9) else nullif(d, '') end from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') d) x $$;
create function internal.same_person(a uuid, b uuid) returns boolean language sql stable as $$
  select a = b or exists (select from public.clients x join public.clients y on y.business_id = x.business_id where x.id = a and y.id = b
    and (internal.phone_key(x.phone) = internal.phone_key(y.phone) or lower(x.email) = lower(y.email) or x.customer_account_id = y.customer_account_id)) $$;

-- Знижки запрошувача, які можна використати: друг справді прийшов, а знижку ще не взято (або той візит не відбувся)
create function internal.rewards(p_business uuid, p_mine uuid[], p_client uuid) returns setof internal.friends language sql stable as $$
  select f.* from internal.friends f join public.visits g on g.id = f.visit_id join public.visits s on s.id = f.from_visit left join public.visits u on u.id = f.used_visit
  where f.business_id = p_business and internal.happened(g) and (u.id is null or u.status in ('cancelled', 'no_show') or u.discount = 0)
    and (f.from_visit = any (p_mine) or s.client_id = p_client or p_client is not null and internal.same_person(s.client_id, p_client))
  order by f.percent desc, g.ends_at, f.visit_id $$;

create or replace function internal.booked_extra(p_visit uuid, p_client jsonb) returns void language plpgsql as $$
-- p_client: cert (код сертифіката), friend (код запрошення), me (доведені записи з цього пристрою)
declare v public.visits; c text := nullif(btrim(p_client ->> 'cert'), ''); me uuid[]; e internal.extra; src public.visits; r internal.friends; who public.clients; full_ bigint;
begin
  select * into v from public.visits where id = p_visit;
  if v.created_at <> now() then return; end if;             -- повтор того самого запиту: усе вже зроблено
  if c is not null then
    c := internal.norm_code(left(c, 40));
    if c is null or c !~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$' then perform internal.fail('CERT_FORMAT'); end if;
    -- Чи є такий сертифікат, клієнтові не кажемо: інакше коди можна було б перебирати
    insert into internal.visit_certs values (v.id, c);
    if v.pay_until is null then insert into internal.events (business_id, owner_only, icon, title, body, go) values (v.business_id, false, 'gift', 'Клієнт має сертифікат',
      v.client_name || ', ' || internal.day_words(v.starts_at, v.location_id) || '. Код є в записі', 'calendar'); end if;
  end if;
  if v.total <= 0 then return; end if;
  me := array_remove(internal.mine(v.business_id, p_client -> 'me'), v.id);
  perform pg_advisory_xact_lock(hashtextextended('friend/' || v.business_id, 0));     -- одну знижку не взяти двічі водночас
  full_ := v.total + v.discount;
  select * into e from internal.extra where business_id = v.business_id;
  if e.friend_on and p_client ->> 'friend' ~ '^[A-Z0-9]{10}$' then
    select x.* into src from internal.friend_codes k join public.visits x on x.id = k.visit_id where k.code = p_client ->> 'friend' and x.business_id = v.business_id;
    -- Новий клієнт: ще не був і не записаний тут ні за цим номером, ні за поштою, ні з цього пристрою
    if src.id is not null and not internal.same_person(src.client_id, v.client_id) and not exists (select from public.visits x where x.id = any (me) and x.status not in ('cancelled', 'no_show'))
       and not exists (select from public.clients o join public.visits x on x.client_id = o.id where o.business_id = v.business_id and x.id <> v.id and internal.same_person(o.id, v.client_id)
                         and (x.status not in ('cancelled', 'no_show')))
       and round(full_ * e.friend_percent / 100.0) > v.discount then
      insert into internal.friends values (v.id, v.business_id, src.id, e.friend_percent, null);
      perform internal.reprice(v.id, e.friend_percent, null); return;
    end if;
  end if;
  if cardinality(me) > 0 then
    select * into r from internal.rewards(v.business_id, me, null) limit 1;
    if r.visit_id is not null and round(full_ * r.percent / 100.0) > v.discount then
      update internal.friends set used_visit = v.id where visit_id = r.visit_id; perform internal.reprice(v.id, r.percent, null);
    end if;
  end if;
end $$;

-- ---------- Приведи друга -----------------------------------------------------------
create function public.my_extra(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Сторінка запису клієнта. code: запрошення для друга; ready: знижка, що вже чекає на наступний запис; telegram: нагадування увімкнено
declare v public.visits; p int; k text; i int := 0;
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, p_token) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  select friend_percent into p from internal.extra where business_id = v.business_id and friend_on;
  if p is not null and v.status not in ('cancelled', 'no_show') and v.pay_until is null then
    loop
      select code into k from internal.friend_codes where visit_id = v.id; exit when k is not null or i > 5; i := i + 1;
      insert into internal.friend_codes values (v.id, (select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + get_byte(b, n) % 31, 1), '') from (select sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())) b) s, generate_series(0, 9) n))
      on conflict do nothing;
    end loop;
  end if;
  return jsonb_build_object('code', k, 'percent', case when k is not null then p end, 'ready', (select max(percent) from internal.rewards(v.business_id, array[v.id], null)),
    'telegram', exists (select from internal.tg_links where visit_id = v.id));
end $$;

create function public.friend_check(p_business_id uuid, p_code text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from internal.friend_codes k join public.visits v on v.id = k.visit_id join internal.extra e on e.business_id = v.business_id and e.friend_on where k.code = p_code and v.business_id = p_business_id) $$;

-- ---------- Картка запису в застосунку ------------------------------------------------
create function public.visit_extra(p_visit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; desk boolean; k text; p public.passes; r internal.friends;
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, null, true) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  desk := internal.has_role(v.business_id, '{owner,admin,receptionist}');
  select code into k from internal.visit_certs where visit_id = v.id;
  if k is not null and desk then select * into p from public.passes where business_id = v.business_id and code = k; end if;
  if desk and v.total > v.prepaid and v.status = 'confirmed' and v.pay_until is null then
    select * into r from internal.rewards(v.business_id, '{}', v.client_id) limit 1;
    if round((v.total + v.discount + v.covered) * r.percent / 100.0) <= v.discount then r := null; end if;
  end if;
  return jsonb_build_object('desk', desk,
    'cert', case when k is not null then jsonb_build_object('code', k, 'kind', p.kind,
      'state', case when not desk then 'hidden' when p.id is null then 'none' when exists (select from public.pass_uses u where u.visit_id = v.id and u.pass_id = p.id) then 'visit-used' else internal.pass_json(p) ->> 'state' end,
      'left', case when p.id is not null then (internal.pass_json(p) ->> 'left')::bigint end) end,
    'friend', (select jsonb_build_object('percent', f.percent, 'from', case when desk then s.client_name end) from internal.friends f join public.visits s on s.id = f.from_visit where f.visit_id = v.id),
    'reward', r.percent);
end $$;

create function public.friend_use(p_visit_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Запис зробив заклад або клієнт з іншого пристрою: знижку за друга застосовує рецепція
declare v public.visits := internal.money_visit(p_visit_id); r internal.friends;
begin
  perform pg_advisory_xact_lock(hashtextextended('friend/' || v.business_id, 0));
  if exists (select from internal.friends where used_visit = v.id) and v.discount > 0 then return public.app_visit(v.id); end if;
  select * into r from internal.rewards(v.business_id, '{}', v.client_id) limit 1;
  if r.visit_id is null then perform internal.fail('NO_REWARD'); end if;
  if v.total <= v.prepaid then perform internal.fail('NOTHING_TO_PAY'); end if;
  update internal.friends set used_visit = null where used_visit = v.id;
  update internal.friends set used_visit = v.id where visit_id = r.visit_id;
  perform internal.reprice(v.id, r.percent, null);
  return public.app_visit(v.id);
end $$;

-- ---------- Підказки: рахує база, імен інших клієнтів немає ------------------------------
create function public.get_hints(p_business_id uuid, p_mine jsonb default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- with: {послуга: [що беруть разом із нею]}, лише коли так зробили щонайменше 3 різні клієнти й кожен десятий візит.
-- staff: майстер останнього візиту, що відбувся; reward: знижка за друга. Обидва лише за доведеними записами (internal.mine)
declare w jsonb; m uuid; mine uuid[];
begin
  if not exists (select from public.businesses where id = p_business_id and status <> 'suspended' and online_enabled) then return jsonb_build_object('with', '{}'::jsonb, 'staff', null, 'reward', null); end if;
  with v as materialized (select id, client_id from public.visits where business_id = p_business_id and starts_at > now() - interval '1 year' and status in ('confirmed', 'completed') order by starts_at desc limit 3000),
  i as materialized (select distinct x.visit_id, v.client_id, x.service_id from v join public.visit_items x on x.visit_id = v.id join public.services s on s.id = x.service_id and s.active and s.online),
  n as (select service_id, count(*) c from i group by 1),
  p as (select a.service_id a, b.service_id b, count(*) c from i a join i b on b.visit_id = a.visit_id and b.service_id <> a.service_id group by 1, 2 having count(distinct a.client_id) >= 3),
  t as (select p.a, p.b, p.c, row_number() over (partition by p.a order by p.c desc, p.b) o from p join n on n.service_id = p.a where p.c * 10 >= n.c)
  select coalesce(jsonb_object_agg(a, l), '{}') into w from (select a, jsonb_agg(b order by o) l from t where o <= 3 group by a) q;
  mine := internal.mine(p_business_id, p_mine);
  if cardinality(mine) > 0 then
    select r.id into m from (select v.id from public.visits v where v.id = any (mine) and internal.happened(v) order by v.starts_at desc limit 1) z
      join public.visit_items i on i.visit_id = z.id join public.visit_item_resources x on x.visit_item_id = i.id
      join public.resources r on r.id = x.resource_id and r.kind = 'staff' and r.active and r.bookable_online order by i.pos limit 1;
  end if;
  return jsonb_build_object('with', w, 'staff', m, 'reward', (select max(percent) from internal.rewards(p_business_id, mine, null)));
end $$;

-- ---------- Telegram ------------------------------------------------------------------
create function internal.day_words(p timestamptz, p_location uuid) returns text language sql stable as $$
  select (array['понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота', 'неділя'])[extract(isodow from t)::int] || ', ' || extract(day from t)::int || ' '
    || (array['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'])[extract(month from t)::int] || ', ' || to_char(t, 'HH24:MI')
  from (select p at time zone internal.loc_tz(l) t from public.locations l where l.id = p_location) x $$;

create function internal.tg_when(p_told timestamptz, p_starts timestamptz) returns timestamptz language sql immutable as $$
  -- Нагадуємо за добу; хто дізнався час пізніше, тому за 2 години; записаним за лічені години не нагадуємо
  select case when p_told <= p_starts - interval '26 hours' then p_starts - interval '24 hours' when p_told <= p_starts - interval '3 hours' then p_starts - interval '2 hours' end $$;

create function internal.tg_body(p_chat bigint, p_visit uuid, p_kind text, p_manage text, p_base text) returns jsonb language plpgsql stable as $$
-- Готове тіло sendMessage. Звичайний текст без розмітки: назви й імена не можуть її зламати
declare v public.visits; b public.businesses; l public.locations; t text; w text; k jsonb := '[]'; pt jsonb; r timestamptz;
begin
  select * into v from public.visits where id = p_visit; select * into b from public.businesses where id = v.business_id; select * into l from public.locations where id = v.location_id;
  w := internal.day_words(v.starts_at, v.location_id); w := upper(left(w, 1)) || substr(w, 2); pt := internal.point(l);
  t := case p_kind when 'start' then case when v.pay_until is null then 'Готово, ви записані й нагадування увімкнено.' else 'Готово. Щойно оплата надійде, напишу, що вас записано.' end
      when 'confirm' then 'Оплату отримано, ви записані.' when 'moved' then 'Запис перенесено. Ось новий час.' when 'cancelled' then 'Запис скасовано. Цей час більше не за вами.' else 'Нагадую про ваш візит.' end
    || chr(10) || chr(10) || w || chr(10) || b.name || chr(10) || coalesce((select string_agg(service_name, ', ' order by pos) from public.visit_items where visit_id = v.id), '')
    || coalesce(chr(10) || 'Майстер: ' || (select string_agg(distinct r.name, ', ') from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id join public.resources r on r.id = x.resource_id and r.kind = 'staff' where i.visit_id = v.id), '')
    || case when p_kind <> 'cancelled' then coalesce(chr(10) || l.address, '') else '' end;
  if p_kind = 'start' then
    r := internal.tg_when(now(), v.starts_at);
    t := t || chr(10) || chr(10) || case when r is null then 'Візит уже скоро. Якщо час зміниться, напишу.' when r = v.starts_at - interval '2 hours' then 'Нагадаю за 2 години до візиту. Якщо час зміниться, теж напишу.' else 'Нагадаю за добу до візиту. Якщо час зміниться, теж напишу.' end
      || chr(10) || 'Щоб вимкнути, надішліть /stop';
  end if;
  if p_kind = 'cancelled' then k := jsonb_build_array(jsonb_build_array(jsonb_build_object('text', 'Записатися знову', 'url', p_base || '?b=' || b.slug)));
  else
    if p_manage is not null then k := k || jsonb_build_array(jsonb_build_array(jsonb_build_object('text', 'Перенести чи скасувати', 'url', p_base || '#v=' || v.id || '.' || p_manage))); end if;
    if pt is not null then k := k || jsonb_build_array(jsonb_build_array(jsonb_build_object('text', 'Маршрут', 'url', 'https://www.google.com/maps/dir/?api=1&destination=' || (pt ->> 'lat') || '%2C' || (pt ->> 'lng')))); end if;
  end if;
  return jsonb_build_object('chat_id', p_chat, 'text', left(t, 4000), 'link_preview_options', jsonb_build_object('is_disabled', true)) || case when k <> '[]' then jsonb_build_object('reply_markup', jsonb_build_object('inline_keyboard', k)) else '{}' end;
end $$;

create function public.tg_code(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Одноразове посилання на бота: діє 30 хвилин, у базі лише хеш
declare v public.visits; n text; c text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, p_token) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  select name into n from internal.bot;
  if n is null then perform internal.fail('TELEGRAM_OFF'); end if;
  if v.status not in ('confirmed', 'cancel_requested') or v.starts_at <= now() then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  perform internal.lock_visit(v.id);
  delete from internal.tg_codes where at < now() - interval '30 minutes' or visit_id = v.id and hash not in (select hash from internal.tg_codes where visit_id = v.id order by at desc limit 4);
  insert into internal.tg_codes (hash, visit_id, manage) values (internal.key_hash(c), v.id, p_token);
  return jsonb_build_object('url', 'https://t.me/' || n || '?start=' || c);
end $$;

create function public.bot_ready(p_name text) returns void
language sql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  -- Викликає функція bot: токен справжній (імʼя) або його прибрали (null)
  update internal.bot set name = p_name, at = now() where name is distinct from p_name $$;

create function public.bot_update(p jsonb, p_base text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Одне повідомлення від Telegram. Повертає готове sendMessage або null. Справжність (secret_token) уже перевірила функція
declare id_ bigint := (p ->> 'update_id')::bigint; m jsonb := p -> 'message'; chat_ bigint; t text; c internal.tg_codes; v public.visits; r jsonb; was internal.tg_updates; n int; vid uuid;
begin
  if id_ is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('tg/' || id_, 0));
  select * into was from internal.tg_updates where id = id_;
  if was.id is not null then return was.reply; end if;
  -- Людина заблокувала бота: більше не пишемо
  if p #>> '{my_chat_member,new_chat_member,status}' in ('kicked', 'left') then delete from internal.tg_links where chat = (p #>> '{my_chat_member,chat,id}')::bigint;
  elsif m #>> '{chat,type}' = 'private' then
    chat_ := (m #>> '{chat,id}')::bigint; t := btrim(coalesce(m ->> 'text', ''));
    if t ~ '^/start(@[A-Za-z0-9_]+)? +[A-Za-z0-9_-]{1,64}$' then
      -- Спершу візит, потім код, як у tg_code: людина могла натиснути кнопку на сайті ще раз саме зараз
      select visit_id into vid from internal.tg_codes where hash = internal.key_hash(regexp_replace(t, '^[^ ]+ +', ''));
      if vid is not null then
        v := internal.lock_visit(vid);
        delete from internal.tg_codes where hash = internal.key_hash(regexp_replace(t, '^[^ ]+ +', '')) and at > now() - interval '30 minutes' returning * into c;     -- одноразовий
        if c.visit_id is null then v := null; end if;
      end if;
      if v.id is null then r := jsonb_build_object('text', 'Це посилання вже не діє. Відкрийте свій запис і натисніть «Нагадати в Telegram» ще раз.');
      elsif v.status not in ('confirmed', 'cancel_requested') or v.starts_at <= now() then r := jsonb_build_object('text', 'Цей запис уже не діє, тому нагадувати немає про що.');
      else
        insert into internal.tg_links (visit_id, chat, manage) values (v.id, chat_, c.manage)
        on conflict (visit_id) do update set chat = excluded.chat, manage = coalesce(excluded.manage, tg_links.manage), told_at = now(), reminded_for = null;
        r := internal.tg_body(chat_, v.id, 'start', c.manage, p_base);
      end if;
    elsif t ~ '^/stop(@[A-Za-z0-9_]+)?$' then
      delete from internal.tg_links where chat = chat_; get diagnostics n = row_count;
      r := jsonb_build_object('text', case when n > 0 then 'Готово, більше не писатиму. Ваші записи лишаються в силі.' else 'Нагадувань і так немає.' end);
    else r := jsonb_build_object('text', 'Я нагадую про записи. Щоб почати, відкрийте свій запис і натисніть «Нагадати в Telegram». Щоб вимкнути нагадування, надішліть /stop');
    end if;
    r := jsonb_build_object('chat_id', chat_) || r;
  end if;
  insert into internal.tg_updates (id, reply) values (id_, r);
  return r;
end $$;

create function internal.tg_event() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Ті самі правила, що й для листів у notify_event
declare k text := internal.visit_news(new.action, new.old_row, new.new_row); v uuid := new.row_id::uuid; s timestamptz := (new.new_row ->> 'starts_at')::timestamptz;
begin
  k := case when k in ('moved', 'cancelled') then k when k = 'new' and new.action = 'UPDATE' then 'confirm'
            when k is null and new.action = 'UPDATE' and new.new_row ->> 'status' = 'cancelled' and new.old_row ->> 'status' <> 'cancelled' and not new.by_client then 'cancelled' end;
  if k is null or s <= now() or not exists (select from internal.tg_links where visit_id = v) then return null; end if;
  delete from internal.tg_out where visit_id = v and done_at is null and tries = 0;                -- перенесли двічі поспіль: одне повідомлення
  insert into internal.tg_out (visit_id, kind, starts_at) values (v, k, s);
  update internal.tg_links set told_at = now() where visit_id = v;
  perform internal.poke();
  return null;
exception when others then raise warning 'tg_event: %', sqlerrm; return null;                       -- запис важливіший за повідомлення
end $$;
create trigger tg_event after insert on public.audit_log for each row when (new.table_name = 'visits' and new.action = 'UPDATE') execute function internal.tg_event();

create function internal.tick_extra() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if (select name from internal.bot) is not null then
    with due as (
      update internal.tg_links t set reminded_for = v.starts_at from public.visits v
      where v.id = t.visit_id and v.status = 'confirmed' and v.pay_until is null and v.starts_at > now() + interval '10 minutes' and v.starts_at < now() + interval '25 hours'
        and internal.tg_when(t.told_at, v.starts_at) <= now() and t.reminded_for is distinct from v.starts_at
      returning t.visit_id, v.starts_at)
    insert into internal.tg_out (visit_id, kind, starts_at) select visit_id, 'reminder', starts_at from due;
    if exists (select from internal.tg_out where done_at is null and next_at <= now()) then perform internal.poke(); end if;
  end if;
  delete from internal.tg_links t using public.visits v where v.id = t.visit_id and v.ends_at < now() - interval '1 day';
  delete from internal.tg_codes where at < now() - interval '30 minutes';
  delete from internal.tg_updates where at < now() - interval '2 days';
  delete from internal.tg_out where created_at < now() - interval '3 days';
end $$;

create function public.tg_take(p_key text, p_base text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare o internal.tg_out; t internal.tg_links; v public.visits; res jsonb := '[]';
begin
  perform internal.notify_auth(p_key);
  perform pg_advisory_xact_lock(hashtextextended('tg_take', 0));
  if (select name from internal.bot) is null then return res; end if;
  for o in select * from internal.tg_out where done_at is null and next_at <= now() order by id limit 60 loop
    select * into t from internal.tg_links where visit_id = o.visit_id; select * into v from public.visits where id = o.visit_id;
    -- Поки чекало, усе могло змінитися: застаріле не надсилаємо
    if t.visit_id is null or v.starts_at <= now() or v.starts_at <> o.starts_at or o.tries >= 6 or (o.kind = 'cancelled') <> (v.status = 'cancelled') or o.kind <> 'cancelled' and v.status <> 'confirmed' then
      update internal.tg_out set done_at = now() where id = o.id; continue;
    end if;
    update internal.tg_out set tries = tries + 1, next_at = now() + make_interval(mins => (2 ^ tries)::int + 1) where id = o.id;
    res := res || jsonb_build_object('id', o.id, 'body', internal.tg_body(t.chat, v.id, o.kind, t.manage, p_base));
  end loop;
  return res;
end $$;

create function public.tg_done(p_key text, p_ok bigint[], p_gone bigint[] default '{}') returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_ok: надіслані; p_gone: чати, які бота заблокували
begin
  perform internal.notify_auth(p_key);
  update internal.tg_out set done_at = now() where id = any (p_ok);
  delete from internal.tg_links where chat = any (p_gone);
end $$;

-- ---------- Видалення даних ---------------------------------------------------------------
create function internal.extra_forget() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  delete from internal.extra where business_id = new.id;
  delete from internal.friends where business_id = new.id;
  delete from internal.friend_codes k using public.visits v where v.id = k.visit_id and v.business_id = new.id;
  delete from internal.visit_certs k using public.visits v where v.id = k.visit_id and v.business_id = new.id;
  delete from internal.tg_codes k using public.visits v where v.id = k.visit_id and v.business_id = new.id;
  delete from internal.events where business_id = new.id and icon = 'gift' and go = 'calendar';
  -- Звʼязок із чатом лишаємо на добу: людина ще має дізнатися, що запис скасовано. Далі його прибере tick_extra
  delete from internal.tg_links k using public.visits v where v.id = k.visit_id and v.business_id = new.id and not exists (select from internal.tg_out o where o.visit_id = v.id and o.done_at is null);
  update public.locations set lat = null, lng = null, point_for = null where business_id = new.id;
  return null;
end $$;
create trigger extra_forget after update of status_reason on public.businesses for each row when (new.status_reason = 'owner deleted account') execute function internal.extra_forget();

-- ---------- Права --------------------------------------------------------------------------
revoke all on function internal.addr_key(text), internal.point(public.locations), internal.cfg_extra(uuid, boolean), internal.pub_extra(uuid), internal.vis_extra(uuid), internal.vis_point(uuid), internal.save_extra(uuid, jsonb), internal.mine(uuid, jsonb),
  internal.phone_key(text), internal.same_person(uuid, uuid), internal.rewards(uuid, uuid[], uuid), internal.booked_extra(uuid, jsonb), internal.day_words(timestamptz, uuid), internal.tg_when(timestamptz, timestamptz),
  internal.tg_body(bigint, uuid, text, text, text), internal.tg_event(), internal.tick_extra(), internal.extra_forget(),
  public.my_extra(uuid, text), public.friend_check(uuid, text), public.visit_extra(uuid), public.friend_use(uuid), public.get_hints(uuid, jsonb), public.tg_code(uuid, text),
  public.bot_ready(text), public.bot_update(jsonb, text), public.tg_take(text, text), public.tg_done(text, bigint[], bigint[]) from public, anon, authenticated;
grant execute on function public.my_extra(uuid, text), public.friend_check(uuid, text), public.get_hints(uuid, jsonb), public.tg_code(uuid, text) to anon, authenticated;
grant execute on function public.visit_extra(uuid), public.friend_use(uuid) to authenticated;
grant execute on function public.bot_ready(text), public.bot_update(jsonb, text), public.tg_take(text, text), public.tg_done(text, bigint[], bigint[]) to service_role;
