-- =====================================================================
--  app.sql — функції застосунку бізнесу. Після schema.sql і functions.sql.
--
--  Додаткові коди помилок:
--   CLIENT_BLOCKED        клієнта заблоковано (лише онлайн-запис)
--   LEVEL_IN_USE          рівень має хтось із майстрів або чинне запрошення
--   LAST_OWNER            останнього власника не понизити й не прибрати
--   PHONE_TAKEN / EMAIL_TAKEN   картка з таким контактом уже є (DETAIL = її id)
--   ALREADY_LINKED        me:true, але мій вхід уже прив'язано до іншого майстра
--   LIMIT_REACHED         забагато послуг / майстрів / кабінетів / рівнів
--   NEWS_TOKEN_INVALID    токен новин недійсний або відкликаний
--
--  Гроші тут і далі — цілі гривні: база зберігає те саме число, що надсилає застосунок.
--
--  БЛОКУВАННЯ. Кожна зміна налаштувань спершу бере рядок businesses (NO KEY UPDATE),
--  потім, якщо треба, resources (за id). Записи клієнтів торкаються businesses лише
--  через FK (KEY SHARE), тож із налаштуваннями не конфліктують.
-- =====================================================================

-- ---------- Нові колонки і таблиця --------------------------------------
alter table public.businesses
  add column sphere text not null default 'other'
    check (sphere in ('beauty', 'medical', 'fitness', 'education', 'auto', 'repair', 'rooms', 'other')),
  add column phone text check (phone ~ '^\+?[0-9]{7,15}$');
alter table public.visits add column paid_at timestamptz;                       -- null = не оплачено
alter table public.services add column sort int not null default 0;
alter table public.clients add column blocked boolean not null default false;
-- true + жодного рядка working_hours = «власний графік без робочих днів», а не «як у бізнесу»
alter table public.resources add column own_hours boolean not null default false;

-- Доступ телефона до новин без входу: у базі лише sha256 токена. Права власника
-- токена перевіряються під час КОЖНОГО читання: звільнений майстер нічого не дістане.
create table public.news_tokens (
  token_hash bytea primary key,
  user_id uuid not null references public.users on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.news_tokens (user_id, created_at);
alter table public.news_tokens enable row level security;                       -- політик немає: лише функції
revoke all on public.news_tokens from public, anon, authenticated;
create index on public.audit_log (business_id, at) where table_name = 'visits';

-- ---------- Розбір вхідних даних ----------------------------------------
-- Немає ключа → p_dflt; null → null; не той тип або поза межами → BAD_INPUT з назвою поля.
create function internal.jint(p jsonb, k text, p_lo bigint, p_hi bigint, p_dflt bigint) returns bigint language plpgsql immutable as $$
declare t text := p ->> k; r bigint;
begin
  if not p ? k then return p_dflt; end if;
  if t is null then return null; end if;
  if jsonb_typeof(p -> k) not in ('number', 'string') or t !~ '^[0-9]{1,12}$' then perform internal.fail('BAD_INPUT', k); end if;
  r := t::bigint;
  if r not between p_lo and p_hi then perform internal.fail('BAD_INPUT', format('%s: %s..%s', k, p_lo, p_hi)); end if;
  return r;
end $$;

create function internal.jtext(p jsonb, k text, p_max int, p_dflt text) returns text language plpgsql immutable as $$
declare t text := nullif(btrim(p ->> k, E' \t\r\n'), '');
begin
  if not p ? k then return p_dflt; end if;
  if jsonb_typeof(p -> k) not in ('string', 'null') or length(t) > p_max then perform internal.fail('BAD_INPUT', k); end if;
  return t;
end $$;

create function internal.jbool(p jsonb, k text, p_dflt boolean) returns boolean language plpgsql immutable as $$
begin
  if p -> k is null or p -> k = 'null' then return p_dflt; end if;
  if jsonb_typeof(p -> k) <> 'boolean' then perform internal.fail('BAD_INPUT', k); end if;
  return (p ->> k)::boolean;
end $$;

create function internal.juuid(p jsonb, k text) returns uuid language plpgsql immutable as $$
begin
  if p -> k is null or p -> k = 'null' then return null; end if;
  return (p ->> k)::uuid;
exception when invalid_text_representation then perform internal.fail('BAD_INPUT', k);
end $$;

-- Немає ключа або null → null (не змінювати); інакше унікальні id
create function internal.jids(p jsonb, k text, p_max int) returns uuid[] language plpgsql immutable as $$
begin
  if p -> k is null or p -> k = 'null' then return null; end if;
  if jsonb_typeof(p -> k) <> 'array' or jsonb_array_length(p -> k) > p_max then perform internal.fail('BAD_INPUT', k); end if;
  return (select coalesce(array_agg(distinct x::uuid), '{}') from jsonb_array_elements_text(p -> k) x);
exception when invalid_text_representation then perform internal.fail('BAD_INPUT', k);
end $$;

create function internal.need_object(p jsonb) returns void language plpgsql immutable as $$
begin
  if jsonb_typeof(p) is distinct from 'object' or length(p::text) > 60000 then perform internal.fail('BAD_INPUT', 'object expected'); end if;
end $$;

-- 067 123-45-67 і 380671234567 → +380671234567, щоб картка і блокування не залежали від запису номера
create function internal.norm_phone(p text) returns text language sql immutable as $$
  select nullif(case when d ~ '^0[0-9]{9}$' then '+38' || d when d ~ '^380[0-9]{9}$' then '+' || d else d end, '')
  from (select regexp_replace(coalesce(p, ''), '[^0-9+]', '', 'g') d) x
$$;

create function internal.jphone(p jsonb, k text, p_dflt text) returns text language plpgsql immutable as $$
declare ph text;
begin
  if not p ? k then return p_dflt; end if;
  ph := internal.norm_phone(internal.jtext(p, k, 40, null));
  if ph !~ '^\+?[0-9]{7,15}$' or (ph is null and nullif(btrim(p ->> k), '') is not null) then perform internal.fail('BAD_INPUT', k); end if;
  return ph;
end $$;

-- ---------- Спільне -----------------------------------------------------
create function internal.config_lock(p_business uuid) returns void language plpgsql as $$
begin
  perform internal.need_role(p_business, '{owner,admin}');
  perform 1 from public.businesses where id = p_business for no key update;
end $$;

create function internal.main_location(p_business uuid) returns public.locations language sql stable as $$
  select l from public.locations l where l.business_id = p_business order by l.active desc, l.id limit 1
$$;

create function internal.loc_tz(l public.locations) returns text language sql stable as $$
  select coalesce(l.tz, (select tz from public.businesses where id = l.business_id))
$$;

create function internal.local(p timestamptz, p_tz text) returns text language sql stable as $$
  select to_char(p at time zone p_tz, 'YYYY-MM-DD"T"HH24:MI')
$$;

-- Майстер, якому видно лише своє: його ресурс (або 0-uuid, якщо не прив'язаний). null = бачить усе.
create function internal.only_resource(p_business uuid) returns uuid language plpgsql stable as $$
declare m public.memberships;
begin
  select * into m from public.memberships where business_id = p_business and user_id = internal.uid();
  if m.user_id is null then perform internal.fail('FORBIDDEN'); end if;
  if m.role <> 'staff' or m.can_see_all then return null; end if;
  return coalesce(m.resource_id, '00000000-0000-0000-0000-000000000000');
end $$;

-- Та сама зміна, що в functions.sql, плюс ознака own_hours.
create function internal.has_own_hours(p_resource uuid) returns boolean language sql stable as $$
  select coalesce((select own_hours from public.resources where id = p_resource), false)
      or exists (select from public.working_hours where resource_id = p_resource)
$$;

-- Дні, на які ресурс має ВЛАСНИЙ виняток (апарат на повірці): тут вирішує лише він.
create function internal.own_days(p_res uuid, p_loc uuid, p_tz text) returns tstzmultirange language sql stable as $$
  select coalesce(range_agg(tstzrange(on_date::timestamp at time zone p_tz, (on_date + 1)::timestamp at time zone p_tz)), '{}')
  from public.hours_exceptions where resource_id = p_res and location_id = p_loc
$$;

create or replace function internal.open_hours(p_res uuid, p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz)
returns tstzmultirange language plpgsql stable as $$
-- plpgsql, а не sql: план запиту кешується на з'єднання, інакше він будувався б щоразу
begin return (
  with
  days as (select g::date d from generate_series((p_from at time zone p_tz)::date - 1,
                                                 (p_to at time zone p_tz)::date + 1, interval '1 day') g),
  own as (select coalesce((select own_hours from public.resources where id = p_res), false)
               or exists (select from public.working_hours where resource_id = p_res) o),
  home as (select coalesce((select location_id = p_loc from public.resources where id = p_res), false) h),
  base as (
    select days.d, range_agg(internal.shift(days.d, w.start_time, w.end_time, p_tz)) r
    from days cross join own cross join home
    join public.working_hours w on w.weekday = extract(isodow from days.d) and w.location_id = p_loc
     and ((own.o and w.resource_id = p_res) or (not own.o and home.h and w.resource_id is null))
    group by days.d),
  ex as (
    select x.on_date d, x.resource_id is not null is_res,
           coalesce(range_agg(internal.shift(x.on_date, x.start_time, x.end_time, p_tz))
                      filter (where not x.closed), '{}'::tstzmultirange) r
    from public.hours_exceptions x
    where x.location_id = p_loc and (x.resource_id = p_res or x.resource_id is null)
      and x.on_date between (p_from at time zone p_tz)::date - 1 and (p_to at time zone p_tz)::date + 1
    group by 1, 2),
  per_day as (
    select case
        when re.d is not null then re.r
        when le.d is not null and own.o then coalesce(base.r, '{}') * le.r
        when le.d is not null and home.h then le.r
        else coalesce(base.r, '{}') end r
    from days cross join own cross join home
    left join base on base.d = days.d
    left join ex re on re.d = days.d and re.is_res
    left join ex le on le.d = days.d and not le.is_res)
  select coalesce(range_agg(u), '{}'::tstzmultirange) from per_day, unnest(per_day.r) u);
end $$;

-- Те саме, що в functions.sql, плюс одне правило: кабінет чи апарат БЕЗ власного графіка відчинено і тоді,
-- коли працює хтось із майстрів, які можуть виконати цю послугу. Інакше майстер, що вийшов у неділю або
-- працює довше за салон, не мав би жодного вільного часу в послугах із кабінетом. Власний виняток кабінету головніший.
create or replace function internal.load_ctx(p_phys uuid[], p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz,
  p_skip_visit uuid, out open tstzmultirange[], out busy tstzmultirange[]) language plpgsql stable as $$
declare x uuid; m tstzmultirange; w tstzrange := tstzrange(p_from, p_to); staff tstzmultirange; k public.resource_kind; i int;
begin
  open := '{}'; busy := '{}';
  foreach x in array p_phys loop
    open := open || internal.open_hours(x, p_loc, p_tz, p_from, p_to);
    if exists (select from public.resources where id = x and active) then
      select coalesce(range_agg(d), '{}') into m from (
        select a.during d from public.allocations a left join public.visit_items i on i.id = a.visit_item_id
        where a.resource_id = x and a.active and a.during && w
          and (p_skip_visit is null or i.visit_id is distinct from p_skip_visit)
        union all
        -- відпустка діє і там, де її шматок ще «перекритий» візитом, який зараз переносять
        select t.during from public.timeoffs t where t.resource_id = x and t.active and t.during && w) q;
    else
      m := '{(,)}';
    end if;
    busy := busy || m;
  end loop;
  select range_agg(u) into staff from unnest(p_phys, open) t(id, o) join public.resources r on r.id = t.id and r.kind = 'staff', unnest(t.o) u;
  if staff is not null then
    for i in 1 .. cardinality(p_phys) loop
      select kind into k from public.resources where id = p_phys[i];
      if k <> 'staff' and not internal.has_own_hours(p_phys[i]) then open[i] := open[i] + (staff - internal.own_days(p_phys[i], p_loc, p_tz)); end if;
    end loop;
  end if;
end $$;

create or replace function internal.get_client(p_business uuid, p_client jsonb, p_account uuid, p_staff boolean) returns uuid
language plpgsql as $$
declare id_ uuid; nm text := nullif(btrim(p_client ->> 'name'), ''); need text;
  ph text := internal.norm_phone(p_client ->> 'phone');
  em text := nullif(lower(btrim(p_client ->> 'email')), '');
begin
  if p_staff and p_client ? 'id' then
    select id into id_ from public.clients where business_id = p_business and id = (p_client ->> 'id')::uuid;
    if id_ is null then perform internal.fail('NOT_FOUND', 'client'); end if;
    return id_;
  end if;
  if p_staff then nm := coalesce(nm, 'Без імені'); end if;
  if nm is null or length(nm) > 120 then perform internal.fail('BAD_INPUT', 'client name'); end if;
  if ph !~ '^\+?[0-9]{7,15}$' then perform internal.fail('BAD_INPUT', 'client phone'); end if;
  if length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then perform internal.fail('BAD_INPUT', 'client email'); end if;
  if not p_staff then
    select contact_required into need from public.businesses where id = p_business;
    if (need = 'phone' and ph is null) or (need = 'email' and em is null) or (ph is null and em is null) then
      perform internal.fail('CONTACT_REQUIRED', need);
    end if;
    -- блок діє на людину, а не на картку: акаунт з тим самим телефоном чи поштою теж не пройде
    if exists (select from public.clients c where c.business_id = p_business and c.blocked
               and (c.phone = ph or lower(c.email) = em or c.customer_account_id = p_account)) then
      perform internal.fail('CLIENT_BLOCKED');
    end if;
  end if;
  if p_account is not null then
    insert into public.clients (business_id, customer_account_id, guest, name, phone, email)
    values (p_business, p_account, false, nm, ph, em) on conflict do nothing;
    select id into id_ from public.clients where business_id = p_business and customer_account_id = p_account;
  else
    insert into public.clients (business_id, name, phone, email) values (p_business, nm, ph, em)
    on conflict do nothing returning id into id_;
    if id_ is null then
      select id into id_ from public.clients where business_id = p_business and guest
        and case when ph is not null then phone = ph else phone is null and lower(email) = em end;
    end if;
  end if;
  return id_;
end $$;

-- Той самий результат, що у functions.sql, але в кілька разів швидше для двох і більше послуг.
create or replace function public.get_free_slots(p_business_id uuid, p_items jsonb, p_from date, p_to date,
  p_location_id uuid default null, p_visit_id uuid default null, p_token text default null)
returns table (starts_at timestamptz, ends_at timestamptz, local_start timestamp, total bigint, staff_ids uuid[])
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_visit_id: вільний час для ПЕРЕНЕСЕННЯ цього візиту (його власний час вважається вільним).
declare b public.businesses; l public.locations; spec jsonb; ctx record; pl internal.plan; v public.visits;
        a timestamptz; z timestamptz; st timestamptz; cover tstzmultirange; f jsonb;
        singles jsonb[]; offs jsonb; k int; o int; hit boolean;
begin
  select * into b from public.businesses where id = p_business_id;
  if p_visit_id is null then perform internal.online_ok(b); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then perform internal.fail('BAD_INPUT', 'range: up to 62 days'); end if;
  if p_visit_id is not null then
    select * into v from public.visits where id = p_visit_id and business_id = p_business_id;
    perform internal.access(v, p_token);
    l := internal.pick_location(p_business_id, v.location_id);
    spec := internal.prep(p_business_id, l.id, internal.replan_items(v.id, '{}', false), true);
  else
    l := internal.pick_location(p_business_id, p_location_id);
    spec := internal.prep(p_business_id, l.id, internal.clean_items(p_items), true);
  end if;
  a := greatest(p_from::timestamp at time zone l.tz, now());
  z := least((p_to + 1)::timestamp at time zone l.tz, now() + make_interval(days => b.max_advance_days + 1));
  if a >= z then return; end if;
  ctx := internal.load_ctx(internal.phys(spec), l.id, l.tz, a - interval '2 days', internal.ctx_to(spec, z), p_visit_id);
  -- дешевий відсів: початок має бути у чиїсь робочі години
  select range_agg(u) into cover from unnest(ctx.open) m, unnest(m) u;
  f := spec -> 'items' -> 0;
  -- Кілька послуг поспіль: друга починається в наперед відомий час (по одному на кожну можливу тривалість
  -- попередніх). Якщо її тоді нема кому виконати, час не підходить, хоч би кого взяли на першу, і перебирати
  -- всі пари «майстер × кабінет» не треба. Лише відсів: відповідь дає той самий планувальник.
  if jsonb_array_length(spec -> 'items') > 1 and not (spec ->> 'stretch')::boolean
     and not exists (select from jsonb_array_elements(spec -> 'items') e where (e ->> 'parallel')::boolean) then
    offs := '[[0]]';
    for k in 0 .. jsonb_array_length(spec -> 'items') - 1 loop
      singles := singles || (spec || jsonb_build_object('items', jsonb_build_array(spec -> 'items' -> k)));
      offs := offs || jsonb_build_array((select jsonb_agg(distinct x::int + extract(epoch from (internal.make_timeline(e -> 'segs', 'epoch', null)).client_end)::int / 60)
        from jsonb_array_elements_text(offs -> k) x, jsonb_array_elements(spec -> 'items' -> k -> 'opts') e));
    end loop;
  end if;
  for st in
    select g from generate_series(date_bin('5 minutes', a, 'epoch'), z - interval '5 minutes', interval '5 minutes') g
    where cover @> g and internal.on_grid(g, l.tz, (f ->> 'step')::int, (f ->> 'offset')::int)
  loop
    continue when internal.check_time(b, spec, l.tz, st) is not null;
    hit := true;
    for k in 2 .. coalesce(cardinality(singles), 0) loop
      hit := false;
      for o in select x::int from jsonb_array_elements_text(offs -> (k - 1)) x loop
        hit := (internal.plan(singles[k], ctx.open, ctx.busy, false, st + make_interval(mins => o))).ok;
        exit when hit;
      end loop;
      exit when not hit;
    end loop;
    continue when not hit;
    pl := internal.plan(spec, ctx.open, ctx.busy, false, st);
    if pl.ok then
      starts_at := st; local_start := st at time zone l.tz;
      select max((e ->> 'end')::timestamptz), sum((e ->> 'price')::bigint) into ends_at, total from jsonb_array_elements(pl.items) e;
      select array_agg(distinct r.id) into staff_ids from public.resources r where r.id = any (pl.a_log) and r.kind = 'staff';
      return next;
    end if;
  end loop;
end $$;

-- Візит, як його бачить персонал. Множиною, а не поштучно: місяць на 3000 записів — один прохід.
-- json, а не jsonb: на 3000 записів це удвічі швидше, у відповіді різниці немає.
create function internal.staff_visits(p_ids uuid[]) returns table (id uuid, starts_at timestamptz, j json)
language sql stable as $$
  with r as materialized (
    select x.visit_item_id, i.visit_id,
           json_agg(json_build_object('id', r.id, 'kind', r.kind, 'name', r.name) order by r.kind, r.name) res,
           array_agg(r.id) filter (where r.kind = 'staff') staff, array_agg(r.id) filter (where r.kind = 'room') rooms
    from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
    join public.resources r on r.id = x.resource_id where i.visit_id = any (p_ids) group by 1, 2),
  who as materialized (
    select visit_id, coalesce(jsonb_agg(distinct u) filter (where s), '[]') staff_ids, coalesce(jsonb_agg(distinct u) filter (where not s), '[]') room_ids
    from (select visit_id, true s, unnest(staff) u from r union all select visit_id, false, unnest(rooms) from r) q group by 1),
  it as materialized (
    select i.visit_id, json_agg(json_build_object('item_id', i.id, 'service_id', i.service_id, 'service', i.service_name, 'price', i.price,
             'starts_at', i.starts_at, 'ends_at', i.ends_at, 'local_start', internal.local(i.starts_at, z.tz),
             'local_end', internal.local(i.ends_at, z.tz), 'resources', coalesce(r.res, '[]')) order by i.pos) items
    from public.visit_items i join public.visits v on v.id = i.visit_id left join r on r.visit_item_id = i.id
    join lateral (select coalesce(l.tz, b.tz) tz from public.locations l join public.businesses b on b.id = l.business_id where l.id = v.location_id) z on true
    where i.visit_id = any (p_ids) group by 1)
  select v.id, v.starts_at, json_build_object('visit_id', v.id, 'status', v.status, 'starts_at', v.starts_at, 'ends_at', v.ends_at,
      'local_start', internal.local(v.starts_at, coalesce(l.tz, b.tz)), 'local_end', internal.local(v.ends_at, coalesce(l.tz, b.tz)),
      'total', v.total, 'currency', v.currency, 'version', v.version, 'client_name', v.client_name,
      'business', b.name, 'slug', b.slug, 'location', l.name, 'address', l.address, 'client_comment', v.client_comment,
      'items', coalesce(it.items, '[]'), 'client_id', v.client_id, 'client_phone', c.phone, 'client_blocked', c.blocked,
      'paid', v.paid_at is not null, 'staff_ids', coalesce(who.staff_ids, '[]'), 'room_ids', coalesce(who.room_ids, '[]'),
      'source', v.source, 'staff_notes', v.staff_notes, 'cancel_reason', v.cancel_reason, 'created_at', v.created_at)
  from public.visits v join public.businesses b on b.id = v.business_id join public.locations l on l.id = v.location_id
  join public.clients c on c.id = v.client_id left join it on it.visit_id = v.id left join who on who.visit_id = v.id
  where v.id = any (p_ids)
$$;

create function internal.resource_visits(p_resource uuid) returns setof uuid language sql stable as $$
  select distinct i.visit_id from public.visit_item_resources x join public.visit_items i on i.id = x.visit_item_id where x.resource_id = p_resource
$$;

-- ---------- Графік: читання, запис, конфлікти ----------------------------
create function internal.week(p_loc uuid, p_resource uuid) returns jsonb language sql stable as $$
  select jsonb_object_agg(d::text, coalesce((
      select jsonb_agg(jsonb_build_array(to_char(w.start_time, 'HH24:MI'), to_char(w.end_time, 'HH24:MI')) order by w.start_time)
      from public.working_hours w where w.location_id = p_loc and w.weekday = d and w.resource_id is not distinct from p_resource), '[]'))
  from generate_series(1, 7) d
$$;

-- [["09:00","13:00"],["14:00","19:00"]]: за зростанням, без накладок. Кінець ≤ початку (зміна
-- до наступного дня) дозволено лише останньому; 00:00–00:00 = цілодобово.
create function internal.check_intervals(j jsonb, p_field text) returns void language plpgsql immutable as $$
declare e jsonb; a text; b text; prev text := ''; closed boolean := false;
begin
  if jsonb_typeof(j) is distinct from 'array' or jsonb_array_length(j) > 8 then perform internal.fail('BAD_INPUT', p_field); end if;
  for e in select x from jsonb_array_elements(j) with ordinality t(x, o) order by o loop
    if jsonb_typeof(e) <> 'array' or jsonb_array_length(e) <> 2 then perform internal.fail('BAD_INPUT', p_field); end if;
    a := e ->> 0; b := e ->> 1;
    if a is null or b is null or a !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or b !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
       or closed or a < prev or (a = b and a <> '00:00') then
      perform internal.fail('BAD_INPUT', p_field);
    end if;
    closed := b <= a; prev := b;
  end loop;
end $$;

-- Майбутні записи, що не влазять у чинний графік. Викликати під lock_resources.
create function internal.conflicts(l public.locations, p_resources uuid[], p_day date default null) returns jsonb language plpgsql stable as $$
declare tz_ text := internal.loc_tz(l); x uuid; ids uuid[] := '{}'; a timestamptz := now(); z timestamptz := 'infinity'; m timestamptz; op tstzmultirange; own tstzmultirange; more uuid[];
begin
  if p_day is not null then
    a := greatest(a, p_day::timestamp at time zone tz_); z := (p_day + 1)::timestamp at time zone tz_;
  end if;
  foreach x in array p_resources loop
    -- складений зал сам відрізків не має: дивимось на його частини
    select max(upper(al.core)), array_agg(distinct i.visit_id) into m, more
      from public.visit_item_resources r join public.visit_items i on i.id = r.visit_item_id join public.allocations al on al.visit_item_id = i.id
      where r.resource_id = x and al.active and lower(al.core) >= a and lower(al.core) < z
        and (al.resource_id = x or al.resource_id in (select child_id from public.resource_components where parent_id = x));
    continue when m is null;
    op := internal.open_hours(x, l.id, tz_, a, m); own := internal.own_days(x, l.id, tz_);
    select array_agg(distinct i.visit_id) into more
      from public.visit_item_resources r join public.visit_items i on i.id = r.visit_item_id join public.allocations al on al.visit_item_id = i.id
      join public.services s on s.id = i.service_id join public.resources rs on rs.id = x
      where r.resource_id = x and al.active and lower(al.core) >= a and lower(al.core) < z and not op @> al.core
        and (al.resource_id = x or al.resource_id in (select child_id from public.resource_components where parent_id = x))
        and not (rs.kind <> 'staff' and (s.spans_closed_hours            -- бокс уночі зачинений разом з авто всередині
          or not internal.has_own_hours(x) and not own && al.core and exists (                  -- кабінет без свого графіка відчинено, коли працює майстер
            select from public.visit_item_resources r2 join public.resources y on y.id = r2.resource_id and y.kind = 'staff' where r2.visit_item_id = i.id)));
    ids := ids || coalesce(more, '{}');
  end loop;
  return (select coalesce(jsonb_agg(j order by s), '[]') from (
    select v.starts_at s, jsonb_build_object('visit_id', v.id, 'local_start', internal.local(v.starts_at, tz_), 'client_name', v.client_name) j
    from public.visits v where v.id = any (ids) order by v.starts_at limit 200) q);
end $$;

-- Хто міняє графік: власник і адмін — будь-чий, майстер із can_edit_schedule — свій.
-- Повертає ресурси, яких це стосується, уже заблоковані (запис клієнта або встиг раніше, або побачить новий графік).
create function internal.schedule_lock(p_business uuid, p_resource uuid) returns uuid[] language plpgsql as $$
declare ids uuid[];
begin
  if not internal.has_role(p_business, '{owner,admin}') and not (p_resource is not null
       and internal.has_role(p_business, '{staff,receptionist}') and internal.edits_own_schedule(p_resource)) then
    perform internal.fail('FORBIDDEN');
  end if;
  perform 1 from public.businesses where id = p_business for no key update;
  if p_resource is not null then
    if not exists (select from public.resources where id = p_resource and business_id = p_business) then perform internal.fail('UNKNOWN_RESOURCE'); end if;
    select array_agg(child_id) || p_resource into ids from public.resource_components where parent_id = p_resource;
    ids := coalesce(ids, array[p_resource]);
  else
    select coalesce(array_agg(id), '{}') into ids from public.resources where business_id = p_business;
  end if;
  perform internal.lock_resources(ids);
  return case when p_resource is not null then array[p_resource] else ids end;
end $$;

-- =====================================================================
--  ХТО Я, НАЛАШТУВАННЯ
-- =====================================================================
create function public.app_me() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  return jsonb_build_object(
    'user', jsonb_build_object('id', internal.uid(), 'name', coalesce((select name from public.users where id = internal.uid()),
                                                                     (select name from public.customer_accounts where id = internal.uid()))),
    'businesses', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'status', b.status, 'role', m.role,
          'resource_id', m.resource_id, 'can_see_all', m.role <> 'staff' or m.can_see_all, 'can_edit_schedule', m.role in ('owner', 'admin') or m.can_edit_schedule)
          order by b.created_at, b.id), '[]')
        from public.memberships m join public.businesses b on b.id = m.business_id where m.user_id = internal.uid()),
    'customer', (select jsonb_build_object('name', name, 'phone', phone) from public.customer_accounts where id = internal.uid()));
end $$;

create function public.app_config(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare m public.memberships; l public.locations := internal.main_location(p_business_id); adm boolean;
begin
  select * into m from public.memberships where business_id = p_business_id and user_id = internal.uid();
  if m.user_id is null then perform internal.fail('FORBIDDEN'); end if;
  adm := m.role in ('owner', 'admin');
  return jsonb_build_object(
    'business', (select jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'status', b.status, 'sphere', b.sphere, 'phone', b.phone, 'tz', internal.loc_tz(l),
        'currency', b.currency, 'address', l.address, 'location_id', l.id, 'online_enabled', b.online_enabled, 'min_notice_min', b.min_notice_min,
        'max_advance_days', b.max_advance_days, 'cancel_deadline_min', b.cancel_deadline_min, 'contact_required', b.contact_required,
        'max_open_per_client', b.max_open_per_client, 'trial_daily_limit', case when b.status = 'trial' then b.trial_daily_limit end)
      from public.businesses b where b.id = p_business_id),
    'me', jsonb_build_object('role', m.role, 'resource_id', m.resource_id, 'can_see_all', m.role <> 'staff' or m.can_see_all, 'can_edit_schedule', adm or m.can_edit_schedule),
    'levels', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, name, id), '[]') from public.staff_levels where business_id = p_business_id),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'level_id', r.level_id, 'active', r.active, 'online', r.bookable_online,
          'service_ids', (select coalesce(jsonb_agg(ss.service_id), '[]') from public.service_staff ss where ss.resource_id = r.id),
          'member', (select jsonb_build_object('user_id', x.user_id, 'role', x.role, 'can_see_all', x.role <> 'staff' or x.can_see_all, 'can_edit_schedule', x.role in ('owner', 'admin') or x.can_edit_schedule)
                     from public.memberships x where x.business_id = p_business_id and x.resource_id = r.id and (adm or x.user_id = m.user_id)))
          order by r.sort, r.name, r.id), '[]')
        from public.resources r where r.business_id = p_business_id and r.kind = 'staff'),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'active', r.active,
          'child_ids', (select coalesce(jsonb_agg(c.child_id order by ch.sort, ch.name), '[]') from public.resource_components c join public.resources ch on ch.id = c.child_id where c.parent_id = r.id),
          'service_ids', (select coalesce(jsonb_agg(distinct q.service_id), '[]') from public.service_resource_requirements q
                          left join public.requirement_resources rr on rr.requirement_id = q.id
                          where q.business_id = p_business_id and q.kind = 'room' and (rr.resource_id = r.id or q.pool_id = r.pool_id)))
          order by r.sort, r.name, r.id), '[]')
        from public.resources r where r.business_id = p_business_id and r.kind = 'room'),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'active', s.active, 'online', s.online, 'price', s.price, 'per_hour', s.price_per_hour,
          'duration_min', (select coalesce(sum(g.minutes), 0) from public.service_segments g where g.service_id = s.id and g.kind <> 'cleanup'),
          'buffer_after_min', s.buffer_after_min, 'step_min', s.step_min, 'min_duration_min', s.min_duration_min, 'max_duration_min', s.max_duration_min,
          'duration_step_min', s.duration_step_min,
          'needs_staff', exists (select from public.service_resource_requirements q where q.service_id = s.id and q.kind = 'staff'),
          'levels', (select coalesce(jsonb_object_agg(sl.level_id, jsonb_build_object('price', sl.price, 'duration_min', sl.duration_min)), '{}') from public.service_levels sl where sl.service_id = s.id),
          'staff', (select coalesce(jsonb_object_agg(ss.resource_id, jsonb_build_object('price', ss.price, 'duration_min', ss.duration_min)), '{}') from public.service_staff ss where ss.service_id = s.id),
          'room_ids', to_jsonb(internal.service_rooms(s.id)))
          order by s.sort, s.name, s.id), '[]')
        from public.services s where s.business_id = p_business_id),
    'hours', jsonb_build_object('business', internal.week(l.id, null),
        'resources', (select coalesce(jsonb_object_agg(r.id, internal.week(l.id, r.id)), '{}') from public.resources r
                      where r.business_id = p_business_id and (r.own_hours or exists (select from public.working_hours w where w.resource_id = r.id)))),
    'exceptions', (select coalesce(jsonb_agg(j order by d, i), '[]') from (
          select x.on_date d, min(x.id) i, jsonb_build_object('id', min(x.id), 'resource_id', x.resource_id, 'date', x.on_date, 'closed', bool_and(x.closed), 'note', max(x.note),
                 'intervals', coalesce(jsonb_agg(jsonb_build_array(to_char(x.start_time, 'HH24:MI'), to_char(x.end_time, 'HH24:MI')) order by x.start_time) filter (where not x.closed), '[]')) j
          from public.hours_exceptions x where x.business_id = p_business_id and x.location_id = l.id and x.on_date >= current_date - 45
          group by x.resource_id, x.on_date) q),
    -- повний перелік людей з доступом (у staff видно лише тих, хто є майстром)
    'members', case when adm then (select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', coalesce(u.name, r.name), 'role', x.role, 'resource_id', x.resource_id,
          'can_see_all', x.role <> 'staff' or x.can_see_all, 'can_edit_schedule', x.role in ('owner', 'admin') or x.can_edit_schedule) order by x.role, u.name, u.id), '[]')
        from public.memberships x join public.users u on u.id = x.user_id left join public.resources r on r.id = x.resource_id where x.business_id = p_business_id) else '[]' end,
    'invites', case when adm then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role, 'level_id', level_id, 'resource_id', resource_id, 'created_at', created_at, 'expires_at', expires_at)
          order by created_at desc), '[]')
        from public.staff_invites where business_id = p_business_id and status = 'pending' and expires_at > now() - interval '7 days') else '[]' end);
end $$;

-- ---------- Бізнес ------------------------------------------------------
create function public.save_business(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Часткове оновлення: чого немає в p, те не змінюється. status, tz і currency тут не міняються.
declare b public.businesses; l public.locations; old_name text;
begin
  perform internal.config_lock(p_business_id);
  perform internal.need_object(p);
  select * into b from public.businesses where id = p_business_id;
  l := internal.main_location(p_business_id);
  old_name := b.name;
  b.name := internal.jtext(p, 'name', 120, b.name);
  b.slug := lower(internal.jtext(p, 'slug', 63, b.slug));
  b.phone := internal.jphone(p, 'phone', b.phone);
  b.sphere := internal.jtext(p, 'sphere', 20, b.sphere);
  b.contact_required := internal.jtext(p, 'contact_required', 10, b.contact_required);
  b.online_enabled := internal.jbool(p, 'online_enabled', b.online_enabled);
  b.min_notice_min := coalesce(internal.jint(p, 'min_notice_min', 0, 43200, b.min_notice_min), b.min_notice_min);
  b.max_advance_days := coalesce(internal.jint(p, 'max_advance_days', 1, 730, b.max_advance_days), b.max_advance_days);
  b.cancel_deadline_min := coalesce(internal.jint(p, 'cancel_deadline_min', 0, 43200, b.cancel_deadline_min), b.cancel_deadline_min);
  b.max_open_per_client := internal.jint(p, 'max_open_per_client', 1, 1000, b.max_open_per_client);
  if b.name is null or b.slug is null or b.slug !~ '^[a-z0-9][a-z0-9-]{1,62}$' or b.contact_required is null or b.contact_required not in ('phone', 'email', 'any')
     or b.sphere is null or b.sphere not in ('beauty', 'medical', 'fitness', 'education', 'auto', 'repair', 'rooms', 'other') then
    perform internal.fail('BAD_INPUT', 'name/slug/sphere/contact_required');
  end if;
  begin
    update public.businesses set name = b.name, slug = b.slug, phone = b.phone, sphere = b.sphere, contact_required = b.contact_required, online_enabled = b.online_enabled,
      min_notice_min = b.min_notice_min, max_advance_days = b.max_advance_days, cancel_deadline_min = b.cancel_deadline_min, max_open_per_client = b.max_open_per_client
    where id = b.id;
  exception when unique_violation then perform internal.fail('SLUG_TAKEN', b.slug);
  end;
  update public.locations set address = internal.jtext(p, 'address', 300, address), name = case when name = old_name then b.name else name end where id = l.id;
  return jsonb_build_object('id', b.id);
end $$;

-- ---------- Послуги -----------------------------------------------------
create function internal.service_rooms(p_service uuid) returns uuid[] language sql stable as $$
  select coalesce(array_agg(distinct r.id order by r.id), '{}') from public.service_resource_requirements q
  left join public.requirement_resources rr on rr.requirement_id = q.id
  join public.resources r on r.id = rr.resource_id or r.pool_id = q.pool_id
  where q.service_id = p_service and q.kind = 'room'
$$;

-- {<id>: {price|null, duration_min|null}} → рядки, з перевіркою належності бізнесу
create function internal.overrides(p_business uuid, p jsonb, k text, p_staff boolean) returns table (id uuid, price bigint, duration_min int)
language plpgsql stable as $$
declare n int;
begin
  if jsonb_typeof(p -> k) <> 'object' or (select count(*) from jsonb_object_keys(p -> k)) > 200
     or exists (select from jsonb_each(p -> k) e where jsonb_typeof(e.value) not in ('object', 'null')) then
    perform internal.fail('BAD_INPUT', k);
  end if;
  begin
    return query select e.key::uuid, internal.jint(e.value, 'price', 0, 100000000, null), internal.jint(e.value, 'duration_min', 1, 10080, null)::int
      from jsonb_each(case when p -> k = '{}' then '{}' else (select jsonb_object_agg(x.key, case when x.value = 'null' then '{}' else x.value end) from jsonb_each(p -> k) x) end) e;
  exception when invalid_text_representation then perform internal.fail('BAD_INPUT', k);
  end;
  select count(*) into n from jsonb_object_keys(p -> k) x
  where case when p_staff then not exists (select from public.resources r where r.id = x::uuid and r.business_id = p_business and r.kind = 'staff')
             else not exists (select from public.staff_levels r where r.id = x::uuid and r.business_id = p_business) end;
  if n > 0 then perform internal.fail(case when p_staff then 'UNKNOWN_RESOURCE' else 'BAD_INPUT' end, k); end if;
end $$;

create function public.save_service(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Приймає форму services з app_config; ключі, яких немає, лишаються як були. Сегменти з витримкою,
-- парні майстри, апарати, налаштовані не через застосунок, зберігаються: міняється лише потрібне.
-- Наявні записи не змінюються: ціна, тривалість і сегменти у них — знімок.
declare s public.services; v uuid; isnew boolean; segs jsonb; base int; want int; staffed boolean; rooms uuid[]; rq uuid; e record; n int;
begin
  perform internal.config_lock(p_business_id);
  perform internal.need_object(p);
  v := internal.juuid(p, 'id'); isnew := v is null;
  if isnew then
    if (select count(*) from public.services where business_id = p_business_id) >= 500 then perform internal.fail('LIMIT_REACHED', 'services'); end if;
    s.id := gen_random_uuid(); s.active := true; s.online := true; s.price := 0; s.price_per_hour := false; s.buffer_after_min := 0; s.step_min := 30; s.duration_step_min := 30;
    base := 60; staffed := coalesce(jsonb_array_length(case jsonb_typeof(p -> 'room_ids') when 'array' then p -> 'room_ids' end), 0) = 0;
  else
    select * into s from public.services where id = v and business_id = p_business_id for no key update;
    if s.id is null then perform internal.fail('UNKNOWN_SERVICE'); end if;
    select jsonb_agg(jsonb_build_object('k', kind, 'm', minutes) order by pos), sum(minutes) filter (where kind <> 'cleanup')
      into segs, base from public.service_segments where service_id = s.id;
    staffed := exists (select from public.service_resource_requirements where service_id = s.id and kind = 'staff');
  end if;

  s.name := internal.jtext(p, 'name', 120, s.name);
  if s.name is null then perform internal.fail('BAD_INPUT', 'name'); end if;
  s.active := internal.jbool(p, 'active', s.active);
  s.online := internal.jbool(p, 'online', s.online);
  s.price := coalesce(internal.jint(p, 'price', 0, 100000000, s.price), 0);
  s.price_per_hour := internal.jbool(p, 'per_hour', s.price_per_hour);
  s.buffer_after_min := coalesce(internal.jint(p, 'buffer_after_min', 0, 1440, s.buffer_after_min), 0);
  s.step_min := coalesce(internal.jint(p, 'step_min', 5, 1440, s.step_min), 30);
  s.duration_step_min := coalesce(internal.jint(p, 'duration_step_min', 5, 1440, s.duration_step_min), 30);
  s.min_duration_min := internal.jint(p, 'min_duration_min', 5, 10080, s.min_duration_min);
  s.max_duration_min := internal.jint(p, 'max_duration_min', 5, 10080, s.max_duration_min);
  if s.step_min % 5 <> 0 then perform internal.fail('BAD_INPUT', 'step_min'); end if;
  if (s.min_duration_min is null) <> (s.max_duration_min is null) or s.max_duration_min < s.min_duration_min then
    perform internal.fail('BAD_INPUT', 'min_duration_min/max_duration_min');
  end if;
  -- оренда: тривалість обирає клієнт, базою стає найкоротша
  want := coalesce(s.min_duration_min, internal.jint(p, 'duration_min', 1, 10080, base)::int, base, 60);
  staffed := internal.jbool(p, 'needs_staff', staffed);
  rooms := internal.jids(p, 'room_ids', 200);
  if exists (select from unnest(rooms) x where not exists (select from public.resources r where r.id = x and r.business_id = p_business_id and r.kind = 'room')) then
    perform internal.fail('UNKNOWN_RESOURCE', 'room_ids');
  end if;
  if s.active and not staffed and cardinality(coalesce(rooms, internal.service_rooms(s.id))) = 0
     and not exists (select from public.service_resource_requirements where service_id = s.id and kind = 'equipment') then
    perform internal.fail('BAD_INPUT', 'needs_staff/room_ids');                -- нема ні майстра, ні кабінету: записатися неможливо
  end if;

  insert into public.services (id, business_id, name, active, online, price, price_per_hour, buffer_after_min, step_min, duration_step_min, min_duration_min, max_duration_min, sort)
  values (s.id, p_business_id, s.name, s.active, s.online, s.price, s.price_per_hour, s.buffer_after_min, s.step_min, s.duration_step_min, s.min_duration_min, s.max_duration_min,
          (select coalesce(max(sort), 0) + 1 from public.services where business_id = p_business_id))
  on conflict (id) do update set name = excluded.name, active = excluded.active, online = excluded.online, price = excluded.price, price_per_hour = excluded.price_per_hour,
    buffer_after_min = excluded.buffer_after_min, step_min = excluded.step_min, duration_step_min = excluded.duration_step_min,
    min_duration_min = excluded.min_duration_min, max_duration_min = excluded.max_duration_min;

  if segs is null then
    insert into public.service_segments (business_id, service_id, pos, minutes) values (p_business_id, s.id, 0, want);
    segs := jsonb_build_array(jsonb_build_object('k', 'work', 'm', want));
  elsif base is distinct from want then
    segs := internal.fit_segments(segs, want);                               -- витримка й прибирання не масштабуються
    update public.service_segments g set minutes = q.m
    from (select (x ->> 'm')::int m, o from jsonb_array_elements(segs) with ordinality t(x, o)) q,
         (select pos, row_number() over (order by pos) o from public.service_segments where service_id = s.id) z
    where g.service_id = s.id and z.pos = g.pos and z.o = q.o and g.minutes <> q.m;
  end if;

  if p -> 'levels' <> 'null' then
    delete from public.service_levels sl where sl.service_id = s.id
      and not exists (select from internal.overrides(p_business_id, p, 'levels', false) o where o.id = sl.level_id and num_nonnulls(o.price, o.duration_min) > 0);
    insert into public.service_levels as t (business_id, service_id, level_id, price, duration_min)
      select p_business_id, s.id, o.id, o.price, o.duration_min from internal.overrides(p_business_id, p, 'levels', false) o where num_nonnulls(o.price, o.duration_min) > 0
      on conflict (service_id, level_id) do update set price = excluded.price, duration_min = excluded.duration_min;
  end if;
  if not staffed then
    delete from public.service_staff where service_id = s.id;
    delete from public.service_resource_requirements where service_id = s.id and kind = 'staff';
  else
    if p -> 'staff' <> 'null' then
      delete from public.service_staff ss where ss.service_id = s.id and not exists (select from internal.overrides(p_business_id, p, 'staff', true) o where o.id = ss.resource_id);
      insert into public.service_staff as t (business_id, service_id, resource_id, price, duration_min)
        select p_business_id, s.id, o.id, o.price, o.duration_min from internal.overrides(p_business_id, p, 'staff', true) o
        on conflict (service_id, resource_id) do update set price = excluded.price, duration_min = excluded.duration_min;
    end if;
    if not exists (select from public.service_resource_requirements where service_id = s.id and kind = 'staff') then
      insert into public.service_resource_requirements (business_id, service_id, kind, qty) values (p_business_id, s.id, 'staff', 1);
    end if;
  end if;
  if rooms is not null and (select array_agg(x order by x) from unnest(rooms) x) is distinct from nullif(internal.service_rooms(s.id), '{}') then
    delete from public.service_resource_requirements where service_id = s.id and kind = 'room';
    if cardinality(rooms) > 0 then
      insert into public.service_resource_requirements (business_id, service_id, kind, qty, sort) values (p_business_id, s.id, 'room', 1, 1) returning id into rq;
      insert into public.requirement_resources (business_id, requirement_id, resource_id) select p_business_id, rq, x from unnest(rooms) x;
    end if;
  end if;
  -- власна тривалість майстра чи рівня має вміститися в сегменти
  for e in select duration_min d from public.service_levels where service_id = s.id and duration_min is not null
           union select duration_min from public.service_staff where service_id = s.id and duration_min is not null loop
    perform internal.fit_segments(segs, e.d);
  end loop;
  return jsonb_build_object('id', s.id);
end $$;

create function public.delete_service(p_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Архів: старі записи посилаються на послугу. Повернути: save_service з active = true.
declare b uuid;
begin
  select business_id into b from public.services where id = p_id;
  if b is null or not internal.has_role(b, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.config_lock(b);
  update public.services set active = false where id = p_id;
  return jsonb_build_object('id', p_id);
end $$;

-- ---------- Рівні і майстри ----------------------------------------------
create function public.save_level(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v uuid; nm text;
begin
  perform internal.config_lock(p_business_id);
  perform internal.need_object(p);
  v := internal.juuid(p, 'id'); nm := internal.jtext(p, 'name', 60, null);
  if nm is null then perform internal.fail('BAD_INPUT', 'name'); end if;
  if v is null then
    if (select count(*) from public.staff_levels where business_id = p_business_id) >= 30 then perform internal.fail('LIMIT_REACHED', 'levels'); end if;
    insert into public.staff_levels (business_id, name, sort)
    values (p_business_id, nm, (select coalesce(max(sort), 0) + 1 from public.staff_levels where business_id = p_business_id)) returning id into v;
  else
    update public.staff_levels set name = nm where id = v and business_id = p_business_id;
    if not found then perform internal.fail('NOT_FOUND', 'level'); end if;
  end if;
  return jsonb_build_object('id', v);
end $$;

create function public.delete_level(p_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b uuid;
begin
  select business_id into b from public.staff_levels where id = p_id;
  if b is null or not internal.has_role(b, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.config_lock(b);
  if exists (select from public.resources where business_id = b and level_id = p_id and active)
     or exists (select from public.staff_invites where business_id = b and level_id = p_id and status = 'pending' and expires_at > now()) then
    perform internal.fail('LEVEL_IN_USE');
  end if;
  update public.resources set level_id = null where business_id = b and level_id = p_id;      -- лишились тільки архівні
  update public.staff_invites set level_id = null where business_id = b and level_id = p_id;
  delete from public.service_levels where business_id = b and level_id = p_id;
  delete from public.staff_levels where id = p_id;
  return jsonb_build_object('id', p_id);
end $$;

create function public.save_staff(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- me = true: цей майстер — я сам (власник чи адмін). Роль не змінюється; config_lock робить перевірку безпечною в гонці.
declare r public.resources; svc uuid[]; mine uuid;
begin
  perform internal.config_lock(p_business_id);
  perform internal.need_object(p);
  r.id := internal.juuid(p, 'id');
  if r.id is null then
    if (select count(*) from public.resources where business_id = p_business_id) >= 300 then perform internal.fail('LIMIT_REACHED', 'resources'); end if;
    r.active := true; r.bookable_online := true;
  else
    select * into r from public.resources where id = r.id and business_id = p_business_id and kind = 'staff' for no key update;
    if r.id is null then perform internal.fail('UNKNOWN_RESOURCE'); end if;
  end if;
  r.name := internal.jtext(p, 'name', 120, r.name);
  if r.name is null then perform internal.fail('BAD_INPUT', 'name'); end if;
  if p ? 'level_id' then r.level_id := internal.juuid(p, 'level_id'); end if;
  if r.level_id is not null and not exists (select from public.staff_levels where id = r.level_id and business_id = p_business_id) then perform internal.fail('BAD_INPUT', 'level_id'); end if;
  r.active := internal.jbool(p, 'active', r.active);
  r.bookable_online := internal.jbool(p, 'online', r.bookable_online);
  svc := internal.jids(p, 'service_ids', 500);
  if exists (select from unnest(svc) x where not exists (select from public.services s where s.id = x and s.business_id = p_business_id)) then perform internal.fail('UNKNOWN_SERVICE'); end if;
  if r.id is null then
    insert into public.resources (business_id, location_id, kind, name, level_id, active, bookable_online, sort)
    values (p_business_id, (internal.main_location(p_business_id)).id, 'staff', r.name, r.level_id, r.active, r.bookable_online,
            (select coalesce(max(sort), 0) + 1 from public.resources where business_id = p_business_id and kind = 'staff')) returning id into r.id;
  else
    update public.resources set name = r.name, level_id = r.level_id, active = r.active, bookable_online = r.bookable_online where id = r.id;
  end if;
  if svc is not null then
    delete from public.service_staff where resource_id = r.id and not service_id = any (svc);
    insert into public.service_staff (business_id, service_id, resource_id)        -- власна ціна наявних рядків не губиться
      select p_business_id, x, r.id from unnest(svc) x
      where exists (select from public.service_resource_requirements q where q.service_id = x and q.kind = 'staff')
      on conflict do nothing;
  end if;
  if internal.jbool(p, 'me', false) then
    select resource_id into mine from public.memberships where business_id = p_business_id and user_id = internal.uid() for no key update;
    if mine is not null and mine <> r.id then perform internal.fail('ALREADY_LINKED', mine::text); end if;
    begin
      update public.memberships set resource_id = r.id where business_id = p_business_id and user_id = internal.uid() and resource_id is null;
    exception when unique_violation then perform internal.fail('RESOURCE_TAKEN');
    end;
  end if;
  return jsonb_build_object('id', r.id, 'future_visits', (select count(distinct i.visit_id) from public.allocations a join public.visit_items i on i.id = a.visit_item_id
    where a.resource_id = r.id and a.active and lower(a.core) > now()));
end $$;

create function internal.member_lock(p_business uuid, p_user uuid) returns public.memberships language plpgsql as $$
-- admin керує лише receptionist/staff; кожен може піти сам; останній власник лишається
declare m public.memberships; me public.memberships;
begin
  perform 1 from public.businesses where id = p_business for no key update;
  select * into me from public.memberships where business_id = p_business and user_id = internal.uid();
  if me.user_id is null then perform internal.fail('FORBIDDEN'); end if;
  if me.role not in ('owner', 'admin') and p_user is distinct from me.user_id then perform internal.fail('FORBIDDEN'); end if;
  select * into m from public.memberships where business_id = p_business and user_id = p_user for update;
  if m.user_id is null then perform internal.fail('NOT_FOUND', 'member'); end if;
  if me.role = 'admin' and m.role in ('owner', 'admin') and m.user_id <> me.user_id then perform internal.fail('FORBIDDEN', 'only owner'); end if;
  return m;
end $$;

create function internal.need_other_owner(p_business uuid, p_user uuid) returns void language plpgsql as $$
begin
  if not exists (select from public.memberships where business_id = p_business and role = 'owner' and user_id <> p_user) then perform internal.fail('LAST_OWNER'); end if;
end $$;

create function public.set_member_access(p_business_id uuid, p_user_id uuid, p_role public.member_role, p_can_see_all boolean default false,
  p_can_edit_schedule boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare m public.memberships := internal.member_lock(p_business_id, p_user_id);
begin
  perform internal.need_role(p_business_id, '{owner,admin}');
  if p_role is null then perform internal.fail('BAD_INPUT', 'role'); end if;
  if p_role <> m.role and not internal.has_role(p_business_id, '{owner}') and (p_role in ('owner', 'admin') or m.role in ('owner', 'admin')) then
    perform internal.fail('FORBIDDEN', 'only owner');
  end if;
  if m.role = 'owner' and p_role <> 'owner' then perform internal.need_other_owner(p_business_id, p_user_id); end if;
  update public.memberships set role = p_role, can_see_all = coalesce(p_can_see_all, false), can_edit_schedule = coalesce(p_can_edit_schedule, false)
  where business_id = p_business_id and user_id = p_user_id;
  return jsonb_build_object('user_id', p_user_id, 'role', p_role);
end $$;

create function public.remove_member(p_business_id uuid, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Забирає доступ. Майстер як ресурс і його записи лишаються в календарі.
declare m public.memberships := internal.member_lock(p_business_id, p_user_id);
begin
  if m.role = 'owner' then perform internal.need_other_owner(p_business_id, p_user_id); end if;
  delete from public.memberships where business_id = p_business_id and user_id = p_user_id;
  return jsonb_build_object('user_id', p_user_id);
end $$;

-- ---------- Кабінети ----------------------------------------------------
create function public.save_room(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- parts: назви частин залу. Наявні (за назвою) лишаються, нові додаються, відсутні в списку не чіпаємо.
-- Частини не дістають послуг автоматично: ціна половини залу зазвичай інша.
declare r public.resources; svc uuid[]; parts text[]; x text; c uuid; s uuid; rq uuid; l uuid := (internal.main_location(p_business_id)).id;
begin
  perform internal.config_lock(p_business_id);
  perform internal.need_object(p);
  r.id := internal.juuid(p, 'id');
  if r.id is null then
    r.active := true;
  else
    select * into r from public.resources where id = r.id and business_id = p_business_id and kind = 'room' for no key update;
    if r.id is null then perform internal.fail('UNKNOWN_RESOURCE'); end if;
  end if;
  r.name := internal.jtext(p, 'name', 120, r.name);
  if r.name is null then perform internal.fail('BAD_INPUT', 'name'); end if;
  r.active := internal.jbool(p, 'active', r.active);
  svc := internal.jids(p, 'service_ids', 500);
  if exists (select from unnest(svc) y where not exists (select from public.services z where z.id = y and z.business_id = p_business_id)) then perform internal.fail('UNKNOWN_SERVICE'); end if;
  if p -> 'parts' <> 'null' then
    if jsonb_typeof(p -> 'parts') <> 'array' or jsonb_array_length(p -> 'parts') > 10
       or exists (select from jsonb_array_elements(p -> 'parts') e where jsonb_typeof(e) <> 'string' or length(btrim(e #>> '{}')) not between 1 and 120) then
      perform internal.fail('BAD_INPUT', 'parts');
    end if;
    select array_agg(n order by o) into parts from (select btrim(e) n, min(o) o from jsonb_array_elements_text(p -> 'parts') with ordinality t(e, o) group by 1) q;
  end if;
  if (select count(*) from public.resources where business_id = p_business_id) + coalesce(cardinality(parts), 0) >= 300 and (r.kind is null or parts is not null) then
    perform internal.fail('LIMIT_REACHED', 'resources');
  end if;
  if r.id is null then
    insert into public.resources (business_id, location_id, kind, name, active, sort)
    values (p_business_id, l, 'room', r.name, r.active, (select coalesce(max(sort), 0) + 1 from public.resources where business_id = p_business_id and kind = 'room')) returning id into r.id;
  else
    update public.resources set name = r.name, active = r.active where id = r.id;
  end if;
  foreach x in array coalesce(parts, '{}') loop
    continue when exists (select from public.resource_components k join public.resources z on z.id = k.child_id where k.parent_id = r.id and z.name = x);
    insert into public.resources (business_id, location_id, kind, name, sort)
    values (p_business_id, l, 'room', x, (select max(sort) + 1 from public.resources where business_id = p_business_id and kind = 'room')) returning id into c;
    insert into public.resource_components (business_id, parent_id, child_id) values (p_business_id, r.id, c);
  end loop;
  if svc is not null then
    delete from public.requirement_resources rr using public.service_resource_requirements q
      where q.id = rr.requirement_id and q.kind = 'room' and rr.resource_id = r.id and not q.service_id = any (svc);
    -- вимога без жодного кабінету зробила б послугу недоступною назавжди
    delete from public.service_resource_requirements q where q.business_id = p_business_id and q.kind = 'room' and q.pool_id is null
      and not q.service_id = any (svc) and not exists (select from public.requirement_resources rr where rr.requirement_id = q.id);
    foreach s in array svc loop
      continue when r.id = any (internal.service_rooms(s));
      rq := null;
      select id into rq from public.service_resource_requirements where service_id = s and kind = 'room' order by sort, id limit 1;
      if rq is null then insert into public.service_resource_requirements (business_id, service_id, kind, sort) values (p_business_id, s, 'room', 1) returning id into rq; end if;
      insert into public.requirement_resources (business_id, requirement_id, resource_id) values (p_business_id, rq, r.id);
    end loop;
  end if;
  return jsonb_build_object('id', r.id);
end $$;

-- ---------- Графік -------------------------------------------------------
create function public.save_hours(p_business_id uuid, p_resource_id uuid, p_week jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_resource_id null = графік бізнесу; p_week null для ресурсу = працювати, як бізнес.
declare ids uuid[] := internal.schedule_lock(p_business_id, p_resource_id); l public.locations := internal.main_location(p_business_id); d text;
begin
  if p_week = 'null' then p_week := null; end if;
  if p_week is null and p_resource_id is null then perform internal.fail('BAD_INPUT', 'week'); end if;
  if p_week is not null then
    perform internal.need_object(p_week);
    for d in select jsonb_object_keys(p_week) loop
      if d !~ '^[1-7]$' then perform internal.fail('BAD_INPUT', 'weekday 1..7'); end if;
      perform internal.check_intervals(p_week -> d, 'day ' || d);
    end loop;
  end if;
  delete from public.working_hours where business_id = p_business_id and location_id = l.id and resource_id is not distinct from p_resource_id;
  insert into public.working_hours (business_id, location_id, resource_id, weekday, start_time, end_time)
    select p_business_id, l.id, p_resource_id, k.key::int, (i ->> 0)::time, (i ->> 1)::time
    from jsonb_each(coalesce(p_week, '{}')) k, jsonb_array_elements(k.value) i;
  if p_resource_id is not null then update public.resources set own_hours = p_week is not null where id = p_resource_id and own_hours <> (p_week is not null); end if;
  return jsonb_build_object('conflicts', internal.conflicts(l, ids));
end $$;

create function public.save_exception(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Один виняток = (кому, дата). Повторне збереження тієї ж дати замінює його; p.id — перенести на іншу дату.
declare res uuid; ids uuid[]; l public.locations := internal.main_location(p_business_id); d date; cl boolean; nt text; old public.hours_exceptions; r bigint; iv jsonb;
begin
  perform internal.need_object(p);
  res := internal.juuid(p, 'resource_id');
  ids := internal.schedule_lock(p_business_id, res);
  if coalesce(p ->> 'date', '') !~ '^20[0-9]{2}-[01][0-9]-[0-3][0-9]$' then perform internal.fail('BAD_INPUT', 'date'); end if;
  begin d := (p ->> 'date')::date; exception when datetime_field_overflow then perform internal.fail('BAD_INPUT', 'date'); end;
  cl := internal.jbool(p, 'closed', false); nt := internal.jtext(p, 'note', 300, null);
  iv := coalesce(nullif(p -> 'intervals', 'null'), '[]');
  perform internal.check_intervals(iv, 'intervals');
  if not cl and jsonb_array_length(iv) = 0 then perform internal.fail('BAD_INPUT', 'intervals'); end if;
  if p -> 'id' <> 'null' then
    select * into old from public.hours_exceptions where id = internal.jint(p, 'id', 1, 999999999999, null) and business_id = p_business_id;
    if old.id is null or old.resource_id is distinct from res then perform internal.fail('NOT_FOUND', 'exception'); end if;
    delete from public.hours_exceptions where business_id = p_business_id and location_id = old.location_id and on_date = old.on_date and resource_id is not distinct from res;
  end if;
  delete from public.hours_exceptions where business_id = p_business_id and location_id = l.id and on_date = d and resource_id is not distinct from res;
  if (select count(*) from public.hours_exceptions where business_id = p_business_id and on_date >= current_date) >= 3000 then perform internal.fail('LIMIT_REACHED', 'exceptions'); end if;
  if cl then
    insert into public.hours_exceptions (business_id, location_id, resource_id, on_date, closed, note) values (p_business_id, l.id, res, d, true, nt) returning id into r;
  else
    with n as (insert into public.hours_exceptions (business_id, location_id, resource_id, on_date, start_time, end_time, note)
      select p_business_id, l.id, res, d, (i ->> 0)::time, (i ->> 1)::time, nt from jsonb_array_elements(iv) i returning id) select min(id) into r from n;
  end if;
  return jsonb_build_object('id', r, 'conflicts', internal.conflicts(l, ids, d));
end $$;

create function public.delete_exception(p_id bigint) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare x public.hours_exceptions; ids uuid[]; l public.locations;
begin
  select * into x from public.hours_exceptions where id = p_id;
  if x.id is null or not internal.has_role(x.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  ids := internal.schedule_lock(x.business_id, x.resource_id);
  delete from public.hours_exceptions where business_id = x.business_id and location_id = x.location_id and on_date = x.on_date and resource_id is not distinct from x.resource_id;
  select * into l from public.locations where id = x.location_id;
  return jsonb_build_object('conflicts', internal.conflicts(l, ids, x.on_date));    -- міг зникнути додатковий робочий день
end $$;

-- =====================================================================
--  КАЛЕНДАР І ЗАПИСИ
-- =====================================================================
create function public.app_calendar(p_business_id uuid, p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp set jit = off as $$
declare mine uuid := internal.only_resource(p_business_id); tz_ text := internal.loc_tz(internal.main_location(p_business_id)); a timestamptz; z timestamptz; ids uuid[];
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 100 then perform internal.fail('BAD_INPUT', 'range: up to 100 days'); end if;
  a := p_from::timestamp at time zone tz_; z := (p_to + 1)::timestamp at time zone tz_;
  select coalesce(array_agg(v.id), '{}') into ids from public.visits v
    where v.business_id = p_business_id and v.starts_at < z and v.starts_at > a - interval '60 days' and v.ends_at > a and v.status <> 'cancelled'
      and (mine is null or v.id in (select internal.resource_visits(mine)));
  return json_build_object(
    'visits', (select coalesce(json_agg(x.j order by x.starts_at, x.id), '[]') from internal.staff_visits(ids) x),
    'blocks', (select coalesce(json_agg(json_build_object('id', t.id, 'resource_id', t.resource_id, 'kind', t.kind, 'local_start', internal.local(lower(t.during), tz_),
                  'local_end', internal.local(upper(t.during), tz_), 'reason', t.reason) order by lower(t.during), t.id), '[]')
               from public.timeoffs t join public.resources r on r.id = t.resource_id
               where r.business_id = p_business_id and t.active and t.during && tstzrange(a, z) and (mine is null or t.resource_id = mine)));
end $$;

create function public.app_visit(p_visit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; mine uuid;
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, null, true) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  mine := internal.only_resource(v.business_id);
  return (select x.j::jsonb from internal.staff_visits(array[v.id]) x)
    || (select jsonb_build_object('visits_count', count(*) filter (where h.status not in ('cancelled', 'no_show')), 'no_shows', count(*) filter (where h.status = 'no_show'))
        from public.visits h where h.client_id = v.client_id and (mine is null or h.id in (select internal.resource_visits(mine))))
    || (select jsonb_build_object('client_notes', c.staff_notes, 'client_email', c.email) from public.clients c where c.id = v.client_id);
end $$;

create function public.set_visit_paid(p_visit_id uuid, p_paid boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- version не росте: оплата не заважає паралельному перенесенню
declare v public.visits := internal.lock_visit(p_visit_id);
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  if p_paid is null then perform internal.fail('BAD_INPUT', 'paid'); end if;
  if p_paid and v.status in ('cancelled', 'waitlisted') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if p_paid <> (v.paid_at is not null) then update public.visits set paid_at = case when p_paid then now() end, updated_at = now() where id = v.id; end if;
  return jsonb_build_object('visit_id', v.id, 'paid', p_paid);
end $$;

create function public.set_visit_notes(p_visit_id uuid, p_notes text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.lock_visit(p_visit_id); n text := nullif(btrim(p_notes, E' \t\r\n'), '');
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  if length(n) > 2000 then perform internal.fail('BAD_INPUT', 'notes'); end if;
  update public.visits set staff_notes = n, updated_at = now() where id = v.id;
  return jsonb_build_object('visit_id', v.id, 'staff_notes', n);
end $$;

create function public.resolve_cancel_request(p_visit_id uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.lock_visit(p_visit_id); st text := case when p_approve then 'cancelled' else 'confirmed' end;
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  if p_approve is null then perform internal.fail('BAD_INPUT', 'approve'); end if;
  if v.status <> 'cancel_requested' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if p_approve then perform internal.do_cancel(v, v.cancel_reason);
  else update public.visits set status = 'confirmed', cancel_reason = null, version = version + 1, updated_at = now() where id = v.id; end if;
  return jsonb_build_object('visit_id', v.id, 'status', st);
end $$;

-- ---------- Клієнти -----------------------------------------------------
create function public.app_clients(p_business_id uuid, p_query text default null, p_sort text default 'recent', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp set jit = off as $$
-- Майстер без can_see_all: лише свої клієнти і лише свої візити в підрахунках.
declare mine uuid := internal.only_resource(p_business_id); tz_ text := internal.loc_tz(internal.main_location(p_business_id));
        q text := lower(nullif(btrim(left(p_query, 100)), '') collate "und-x-icu"); dg text := regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g');
begin
  if coalesce(p_sort, 'recent') not in ('recent', 'name') then perform internal.fail('BAD_INPUT', 'sort'); end if;
  if length(dg) < 2 or q !~ '^[0-9 +()./-]+$' then dg := null; end if;           -- схоже на номер → шукаємо й у телефонах
  return (with st as (
      select v.client_id, count(*) filter (where v.status not in ('cancelled', 'no_show')) n, count(*) filter (where v.status = 'no_show') ns,
             max(v.starts_at) filter (where v.starts_at <= now() and v.status not in ('cancelled', 'no_show')) la,
             min(v.starts_at) filter (where v.starts_at > now() and v.status not in ('cancelled', 'no_show')) ne
      from public.visits v where v.business_id = p_business_id and (mine is null or v.id in (select internal.resource_visits(mine))) group by 1),
    pick as (
      select c.*, st.n, st.ns, st.la, st.ne, row_number() over (order by case when p_sort = 'name' then null else greatest(st.la, c.created_at) end desc nulls last,
                                                                 c.name collate "uk-x-icu", c.id) o
      from public.clients c left join st on st.client_id = c.id
      where c.business_id = p_business_id and (mine is null or st.client_id is not null)
        and (q is null or strpos(lower(c.name collate "und-x-icu"), q) > 0 or strpos(lower(c.email), q) > 0 or strpos(c.phone, dg) > 0)
      order by o limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0))
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'phone', phone, 'email', email, 'blocked', blocked, 'visits', coalesce(n, 0), 'no_shows', coalesce(ns, 0),
             'last_local', internal.local(la, tz_), 'next_local', internal.local(ne, tz_)) order by o), '[]') from pick);
end $$;

create function public.app_client(p_client_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare c public.clients; mine uuid; tz_ text; ids uuid[];
begin
  select * into c from public.clients where id = p_client_id;
  if c.id is null or not internal.has_role(c.business_id, '{owner,admin,receptionist,staff}') or not internal.sees_client(c.business_id, c.id) then
    perform internal.fail('NOT_FOUND');
  end if;
  mine := internal.only_resource(c.business_id); tz_ := internal.loc_tz(internal.main_location(c.business_id));
  select coalesce(array_agg(id), '{}') into ids from public.visits v where v.client_id = c.id and (mine is null or v.id in (select internal.resource_visits(mine)));
  return (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'notes', c.staff_notes, 'blocked', c.blocked,
      'visits', count(*) filter (where v.status not in ('cancelled', 'no_show')), 'no_shows', count(*) filter (where v.status = 'no_show'),
      'last_local', internal.local(max(v.starts_at) filter (where v.starts_at <= now() and v.status not in ('cancelled', 'no_show')), tz_),
      'next_local', internal.local(min(v.starts_at) filter (where v.starts_at > now() and v.status not in ('cancelled', 'no_show')), tz_),
      'history', (select coalesce(json_agg(x.j order by x.starts_at desc, x.id), '[]')
                  from internal.staff_visits(array(select h.id from public.visits h where h.id = any (ids) order by h.starts_at desc limit 200)) x))
    from public.visits v where v.id = any (ids));
end $$;

create function public.save_client(p_business_id uuid, p_client jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare c public.clients; other uuid;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  perform internal.need_object(p_client);
  c.id := internal.juuid(p_client, 'id');
  if c.id is not null then
    select * into c from public.clients where id = c.id and business_id = p_business_id for no key update;
    if c.id is null then perform internal.fail('NOT_FOUND', 'client'); end if;
  else
    c.guest := true; c.blocked := false;
  end if;
  c.name := internal.jtext(p_client, 'name', 120, c.name);
  c.phone := internal.jphone(p_client, 'phone', c.phone);
  c.email := lower(internal.jtext(p_client, 'email', 254, c.email));
  c.staff_notes := internal.jtext(p_client, 'notes', 2000, c.staff_notes);
  c.blocked := internal.jbool(p_client, 'blocked', c.blocked);
  if c.name is null or c.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then perform internal.fail('BAD_INPUT', 'name/email'); end if;
  begin
    if c.id is null then
      insert into public.clients (business_id, name, phone, email, staff_notes, blocked) values (p_business_id, c.name, c.phone, c.email, c.staff_notes, c.blocked) returning id into c.id;
    else
      update public.clients set name = c.name, phone = c.phone, email = c.email, staff_notes = c.staff_notes, blocked = c.blocked where id = c.id;
    end if;
  exception when unique_violation then
    select id into other from public.clients where business_id = p_business_id and guest and id is distinct from c.id
      and case when c.phone is not null then phone = c.phone else phone is null and lower(email) = c.email end;
    perform internal.fail(case when c.phone is not null then 'PHONE_TAKEN' else 'EMAIL_TAKEN' end, other::text);
  end;
  return jsonb_build_object('id', c.id);
end $$;

-- =====================================================================
--  НОВИНИ (фонова перевірка телефона, без входу)
-- =====================================================================
create function public.news_token() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Токен видно ОДИН раз. Чинні лише 10 останніх на людину.
declare tok text := replace(gen_random_uuid()::text || gen_random_uuid(), '-', '');
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  insert into public.users (id) values (internal.uid()) on conflict do nothing;
  perform 1 from public.users where id = internal.uid() for no key update;
  insert into public.news_tokens (token_hash, user_id, created_at) values (sha256(convert_to(tok, 'UTF8')), internal.uid(), clock_timestamp());
  delete from public.news_tokens where user_id = internal.uid() and token_hash not in (
    select token_hash from public.news_tokens where user_id = internal.uid() order by created_at desc limit 10);
  return jsonb_build_object('token', tok);
end $$;

create function public.revoke_news_token(p_token text) returns void
language sql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  delete from public.news_tokens where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
$$;

create function public.get_news(p_token text, p_since timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Джерело — audit_log: подія не може загубитися або з'явитися без самого запису. Телефонів тут немає.
-- at — час зміни ВСЕРЕДИНІ транзакції, а видно її лише після commit, можливо вже після сусіднього
-- get_news. Тому кожного разу віддаємо й 2 хвилини до p_since (довших транзакцій не буває:
-- запит обмежено 8 с); повтори клієнт відкидає за visit_id + at. p_since null → лише now.
declare me uuid; since timestamptz := greatest(p_since - interval '2 minutes', now() - interval '7 days');
begin
  select user_id into me from public.news_tokens where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  if me is null then perform internal.fail('NEWS_TOKEN_INVALID'); end if;
  if p_since is null then return jsonb_build_object('now', internal.iso(now()), 'items', '[]'::jsonb); end if;
  return jsonb_build_object('now', internal.iso(now()), 'items', (
    select coalesce(jsonb_agg(jsonb_build_object('kind', q.kind, 'visit_id', q.vid, 'at', internal.iso(q.at), 'client_name', q.new_row ->> 'client_name', 'business', q.business,
        'business_id', q.business_id, 'local_start', internal.local((q.new_row ->> 'starts_at')::timestamptz, q.tz),
        'service', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = q.vid)) order by q.at, q.id), '[]')
    from (
      select e.*, k.kind, b.name business, coalesce((select l.tz from public.locations l where l.id = (e.new_row ->> 'location_id')::uuid), b.tz) tz, e.row_id::uuid vid
      from public.memberships m join public.businesses b on b.id = m.business_id
      join public.audit_log e on e.business_id = m.business_id and e.table_name = 'visits' and e.at > since
      cross join lateral (select case
          when e.action = 'INSERT' then 'new'
          when e.action <> 'UPDATE' then null
          when e.new_row ->> 'status' <> e.old_row ->> 'status' and e.new_row ->> 'status' = 'cancelled' then 'cancelled'
          when e.new_row ->> 'status' <> e.old_row ->> 'status' and e.new_row ->> 'status' = 'cancel_requested' then 'cancel_request'
          when e.new_row ->> 'starts_at' <> e.old_row ->> 'starts_at' then 'moved' end kind) k
      where m.user_id = me and k.kind is not null
        and e.actor is distinct from me                                       -- свої ж дії не новина
        and (m.role <> 'staff' or m.can_see_all or exists (select from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                                                           where i.visit_id = e.row_id::uuid and x.resource_id = m.resource_id))
      order by e.at desc, e.id desc limit 50) q));
end $$;

create function internal.iso(p timestamptz) returns text language sql stable as $$
  select to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;

-- =====================================================================
--  ПЕРШИЙ ЗАПУСК
-- =====================================================================
-- lv: рівні за зростанням; sv: [назва, хвилини, [ціна за рівнями]]; wk: будні / субота / неділя
create function internal.template(p_sphere text) returns jsonb language sql immutable as $$
  select case p_sphere
    when 'beauty' then '{"lv":["Початківець","Майстер","Топ-майстер"],"wk":["09:00","19:00","10:00","16:00",null,null],
      "sv":[["Манікюр з покриттям",90,[450,600,750]],["Манікюр з дизайном",120,[600,780,950]],["Педикюр",90,[550,700,850]],["Оформлення брів",60,[300,380,450]]]}'
    when 'medical' then '{"lv":["Лікар","Лікар першої категорії","Лікар вищої категорії"],"wk":["08:00","18:00","09:00","14:00",null,null],
      "sv":[["Первинна консультація",45,[600,800,1000]],["Повторний прийом",30,[400,550,700]],["Огляд і план лікування",60,[700,900,1200]],["Процедура",30,[350,450,550]]]}'
    when 'fitness' then '{"lv":["Тренер","Старший тренер","Майстер-тренер"],"wk":["08:00","21:00","09:00","18:00","10:00","16:00"],
      "sv":[["Пробне тренування",60,[200,250,300]],["Персональне тренування",60,[400,550,700]],["Тренування для двох",60,[600,800,1000]],["Розтяжка",45,[300,400,500]]]}'
    when 'education' then '{"lv":["Викладач","Досвідчений викладач","Експерт"],"wk":["09:00","20:00","10:00","16:00",null,null],
      "sv":[["Пробний урок",30,[150,200,250]],["Індивідуальний урок",60,[350,500,700]],["Урок для двох",60,[500,700,900]],["Підготовка до іспиту",90,[550,750,1000]]]}'
    when 'auto' then '{"lv":[],"wk":["08:00","18:00","09:00","15:00",null,null],
      "sv":[["Діагностика авто",60,[500]],["Заміна оливи і фільтрів",60,[450]],["Шиномонтаж, 4 колеса",60,[800]],["Огляд ходової",45,[400]],["Заміна гальмівних колодок",90,[700]]]}'
    when 'repair' then '{"lv":[],"wk":["09:00","18:00","10:00","15:00",null,null],
      "sv":[["Діагностика",30,[200]],["Дрібний ремонт",60,[400]],["Складний ремонт",120,[900]],["Чищення і обслуговування",60,[500]]]}'
    when 'other' then '{"lv":[],"wk":["09:00","18:00","10:00","15:00",null,null],
      "sv":[["Консультація",30,[300]],["Послуга",60,[500]],["Розширена послуга",90,[700]]]}'
    when 'rooms' then '{"lv":[],"wk":["09:00","22:00","09:00","22:00","09:00","22:00"],"sv":[]}' end::jsonb
$$;

create function public.start_business(p_name text, p_slug text, p_sphere text, p_owner_name text default null, p_address text default null,
  p_phone text default null, p_owner_works boolean default true) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare t jsonb := internal.template(p_sphere); b uuid; l uuid; me uuid; lv uuid[] := '{}'; x text; s jsonb; res uuid; nm text := nullif(btrim(p_owner_name), ''); room uuid; d int; a int;
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  if t is null then perform internal.fail('BAD_INPUT', 'sphere'); end if;
  if length(p_name) > 120 or length(nm) > 120 or length(p_address) > 300 then perform internal.fail('BAD_INPUT', 'too long'); end if;
  s := public.create_business(p_name, lower(btrim(p_slug)), 'Europe/Kyiv', nm);
  b := (s ->> 'business_id')::uuid; l := (s ->> 'location_id')::uuid;
  update public.businesses set sphere = p_sphere, phone = internal.jphone(jsonb_build_object('phone', p_phone), 'phone', null) where id = b;
  update public.locations set address = nullif(btrim(p_address), '') where id = l;

  for d in 1 .. 7 loop
    a := case d when 6 then 2 when 7 then 4 else 0 end;
    continue when t -> 'wk' ->> a is null;
    insert into public.working_hours (business_id, location_id, weekday, start_time, end_time) values (b, l, d, (t -> 'wk' ->> a)::time, (t -> 'wk' ->> (a + 1))::time);
  end loop;
  for x in select e from jsonb_array_elements_text(t -> 'lv') with ordinality q(e, o) order by o loop
    lv := lv || (public.save_level(b, jsonb_build_object('name', x)) ->> 'id')::uuid;
  end loop;
  if coalesce(p_owner_works, false) then
    me := (public.save_staff(b, jsonb_build_object('name', coalesce(nm, (select name from public.users where id = internal.uid()), btrim(p_name)), 'level_id', lv[cardinality(lv)])) ->> 'id')::uuid;
    update public.memberships set resource_id = me where business_id = b and user_id = internal.uid();
  end if;
  for s in select e from jsonb_array_elements(t -> 'sv') with ordinality q(e, o) order by o loop
    perform public.save_service(b, jsonb_build_object('name', s -> 0, 'duration_min', s -> 1, 'price', s -> 2 -> 0, 'needs_staff', true,
      'levels', (select coalesce(jsonb_object_agg(u, jsonb_build_object('price', s -> 2 -> (o::int - 1))), '{}') from unnest(lv) with ordinality q(u, o)),
      'staff', case when me is null then '{}' else jsonb_build_object(me, '{}'::jsonb) end));
  end loop;
  if p_sphere = 'rooms' then
    room := (public.save_room(b, '{"name":"Зал"}') ->> 'id')::uuid;
    perform public.save_service(b, jsonb_build_object('name', 'Оренда залу', 'price', 400, 'per_hour', true, 'min_duration_min', 60, 'max_duration_min', 240,
      'duration_step_min', 60, 'buffer_after_min', 15, 'step_min', 30, 'needs_staff', false, 'room_ids', jsonb_build_array(room)));
  end if;
  return jsonb_build_object('business_id', b);
end $$;

-- =====================================================================
--  ВИДАЛЕННЯ АКАУНТА
-- =====================================================================
create function public.delete_my_account() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Бізнес, де я ЄДИНИЙ власник: призупинено, особисті дані власника, майстрів і клієнтів стерто,
-- майбутні записи скасовано (нікому їх виконувати). Решта бізнесів лишаються: я просто виходжу.
-- На Supabase функція належить postgres, який має DELETE на auth.users; сесії й identities
-- зникають каскадом.
declare u uuid := internal.uid(); b uuid; closed uuid[] := '{}'; r uuid[];
begin
  if u is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  for b in select x.id from public.businesses x join public.memberships m on m.business_id = x.id
           where m.user_id = u and m.role = 'owner' order by x.id for no key update of x loop
    continue when exists (select from public.memberships where business_id = b and role = 'owner' and user_id <> u);
    closed := closed || b;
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
    update public.businesses set name = 'Видалений бізнес', slug = 'deleted-' || replace(b::text, '-', ''), phone = null, status = 'suspended',
        status_reason = 'owner deleted account', online_enabled = false where id = b;
    delete from public.memberships where business_id = b;
  end loop;
  delete from public.memberships where user_id = u;
  delete from public.customer_accounts where id = u;                          -- записи лишаються в бізнесів, без зв'язку з акаунтом
  delete from public.platform_admins where user_id = u;
  delete from public.users where id = u;                                      -- разом із запрошеннями й токенами новин
  delete from public.idempotency_keys where business_id = any (closed);       -- у відповідях є імена
  delete from public.audit_log where business_id = any (closed);              -- і у старих версіях рядків
  delete from auth.users where id = u;
  return jsonb_build_object('deleted', true, 'closed_businesses', cardinality(closed));
end $$;

-- =====================================================================
--  ВІТРИНА, розширена
-- =====================================================================
create or replace function public.get_public_business(p_slug text) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  with b as materialized (select x.* from public.businesses x where x.slug = lower(p_slug)),
  loc as materialized (select l.* from b, internal.main_location(b.id) l),
  -- фактична ціна й тривалість кожного, хто робить послугу онлайн
  who as materialized (
    select ss.service_id, r.id, coalesce(ss.price, sl.price, s.price) price, coalesce(ss.duration_min, sl.duration_min) dur
    from b join public.services s on s.business_id = b.id join public.service_staff ss on ss.service_id = s.id
    join public.resources r on r.id = ss.resource_id and r.active and r.bookable_online
    left join public.service_levels sl on sl.service_id = s.id and sl.level_id = r.level_id)
  select jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'tz', b.tz, 'currency', b.currency,
    'contact_required', b.contact_required, 'accepts_online', b.status <> 'suspended' and b.online_enabled,
    'phone', b.phone, 'sphere', b.sphere, 'min_notice_min', b.min_notice_min, 'max_advance_days', b.max_advance_days, 'cancel_deadline_min', b.cancel_deadline_min,
    'address', (select address from loc), 'hours', (select internal.week(loc.id, null) from loc),
    'levels', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name) order by v.sort, v.name), '[]') from public.staff_levels v where v.business_id = b.id),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'address', address)), '[]')
                  from public.locations where business_id = b.id and active),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'level', l.name, 'level_id', r.level_id) order by r.sort, r.name), '[]')
              from public.resources r left join public.staff_levels l on l.id = r.level_id
              where r.business_id = b.id and r.active and r.bookable_online and r.kind = 'staff'),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'price', s.price, 'per_hour', s.price_per_hour,
                    'is_class', s.is_class, 'min_duration_min', s.min_duration_min, 'max_duration_min', s.max_duration_min, 'duration_step_min', s.duration_step_min,
                    'duration_min', (select sum(minutes) from public.service_segments g where g.service_id = s.id and g.kind <> 'cleanup'),
                    'step_min', s.step_min, 'needs_staff', n.staffed,
                    'price_from', case when n.staffed then coalesce(w.lo, s.price) else s.price end,
                    'price_to', case when n.staffed then coalesce(w.hi, s.price) else s.price end,
                    'levels', (select coalesce(jsonb_object_agg(sl.level_id, jsonb_build_object('price', sl.price, 'duration_min', sl.duration_min)), '{}')
                               from public.service_levels sl where sl.service_id = s.id),
                    'staff', coalesce(w.ids, '[]'), 'staff_prices', coalesce(w.prices, '{}')) order by s.sort, s.name), '[]')
                 from public.services s
                 cross join lateral (select exists (select from public.service_resource_requirements q where q.service_id = s.id and q.kind = 'staff') staffed,
                                            exists (select from public.service_resource_requirements q where q.service_id = s.id) any_) n
                 left join lateral (select min(x.price) lo, max(x.price) hi, jsonb_agg(x.id) ids,
                                           jsonb_object_agg(x.id, jsonb_build_object('price', x.price, 'duration_min', x.dur)) prices from who x where x.service_id = s.id) w on true
                 -- послугу, яку зараз нема кому виконати, клієнту не показуємо
                 where s.business_id = b.id and s.active and s.online and (s.is_class or (n.any_ and (not n.staffed or w.ids is not null)))),
    'sessions', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'service_id', c.service_id, 'starts_at', c.starts_at, 'ends_at', c.ends_at,
                    'free', c.capacity - c.seats_taken) order by c.starts_at), '[]')
                 from public.class_sessions c where c.business_id = b.id and c.status = 'active'
                  and c.starts_at between now() and now() + interval '30 days'))
  from b
$$;

-- ---------- Права --------------------------------------------------------
revoke all on all functions in schema internal from public, anon, authenticated;
grant execute on function internal.is_tz(text), internal.uid(), internal.has_role(uuid, public.member_role[]),
  internal.wide_businesses(), internal.my_resources(), internal.edits_own_schedule(uuid), internal.is_my_session(uuid),
  internal.is_my_visit(uuid, uuid), internal.is_my_item(uuid, uuid), internal.sees_client(uuid, uuid) to authenticated, service_role;
do $$ declare f record;
  guest text[] := array['get_public_business', 'get_news', 'revoke_news_token'];
  member text[] := array['app_me', 'start_business', 'app_config', 'app_calendar', 'app_visit', 'set_visit_paid', 'set_visit_notes', 'resolve_cancel_request',
      'app_clients', 'app_client', 'save_client', 'save_service', 'delete_service', 'save_level', 'delete_level', 'save_staff', 'set_member_access', 'remove_member',
      'save_room', 'save_hours', 'save_exception', 'delete_exception', 'save_business', 'news_token', 'delete_my_account'];
begin
  for f in select p.oid::regprocedure s, p.proname::text n from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (guest || member) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n = any (guest) then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
end $$;
