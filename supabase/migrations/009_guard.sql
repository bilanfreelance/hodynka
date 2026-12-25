-- Захист від спаму і позначки на клієнті. Позначки бачить лише заклад, самі вони нікого не блокують.
alter table public.visits add column client_moves int not null default 0,          -- скільки разів переніс сам клієнт
                          add column client_cancel boolean not null default false; -- скасував (чи попросив скасувати) клієнт
-- Запис лише після коду з пошти. За замовчуванням вимкнено: зайвий крок відлякує частину людей
alter table public.businesses add column online_verify boolean not null default false;

-- Хто зараз діє: клієнт (сторінка запису, гість за посиланням, акаунт не з команди) чи заклад
create function internal.from_client(p_business uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select internal.uid() is null
    or coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-client-info' = 'hodynka-web', false)
    or not exists (select from public.memberships m where m.business_id = p_business and m.user_id = internal.uid())
$$;

create or replace function internal.audit() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
begin
  if o is not distinct from n then return null; end if;
  insert into public.audit_log (business_id, actor, table_name, row_id, action, old_row, new_row, by_client)
  values (coalesce(r ->> 'business_id', r ->> 'id')::uuid, internal.uid(), tg_table_name,
          coalesce(r ->> 'id', r ->> 'visit_id', r ->> 'user_id'), tg_op, o, n,
          tg_table_name = 'visits' and (tg_op = 'INSERT' and n ->> 'source' = 'online' or internal.from_client((r ->> 'business_id')::uuid)));
  return null;
end $$;

create function internal.mark_client() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if new.starts_at <> old.starts_at and internal.from_client(new.business_id) then new.client_moves := old.client_moves + 1; end if;
  if new.status <> old.status then
    if new.status in ('cancelled', 'cancel_requested') then
      -- Клієнт подзвонив і попросив: заклад вибирає цю готову причину, і це теж рішення клієнта
      new.client_cancel := old.client_cancel or internal.from_client(new.business_id) or new.cancel_reason = 'Клієнт попросив' is true;
    else new.client_cancel := false; end if;
  end if;
  return new;
end $$;
create trigger mark_client before update of starts_at, status on public.visits for each row execute function internal.mark_client();

-- Те, що вже сталося. actor null = гість за посиланням, інакше людина не з команди
update public.visits v set client_moves = x.moves, client_cancel = v.status in ('cancelled', 'cancel_requested') and (x.cancelled or v.cancel_reason = 'Клієнт попросив' is true)
from (select e.row_id::uuid id, count(*) filter (where e.new_row ->> 'starts_at' <> e.old_row ->> 'starts_at' and w.cl)::int moves,
             bool_or(e.new_row ->> 'status' <> e.old_row ->> 'status' and e.new_row ->> 'status' in ('cancelled', 'cancel_requested') and w.cl) cancelled
      from public.audit_log e cross join lateral (select e.by_client or e.actor is null
        or not exists (select from public.memberships m where m.business_id = e.business_id and m.user_id = e.actor) cl) w
      where e.table_name = 'visits' and e.action = 'UPDATE' group by 1) x where x.id = v.id
  and (x.moves > 0 or x.cancelled or v.cancel_reason = 'Клієнт попросив');

-- ---------- Боти й масові записи ----------------------------------------
-- Адресу мережі зберігаємо лише як хеш із сіллю й лише добу.
create table internal.guard_salt (one boolean primary key default true check (one), salt text not null default gen_random_uuid()::text || gen_random_uuid());
insert into internal.guard_salt default values;
create table internal.guard (net bytea not null, business_id uuid not null references public.businesses on delete cascade, at timestamptz not null default now());
create index on internal.guard (net, business_id, at);
create index on internal.guard (at);
alter table internal.guard_salt enable row level security;
alter table internal.guard enable row level security;
revoke all on internal.guard_salt, internal.guard from public, anon, authenticated;

create function internal.net_hash() returns bytea
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare h jsonb := nullif(current_setting('request.headers', true), '')::jsonb; ip inet;
begin
  -- cf-connecting-ip ставить Cloudflare, його не підробити; x-forwarded-for лише запасний варіант
  ip := btrim(coalesce(h ->> 'cf-connecting-ip', split_part(h ->> 'x-forwarded-for', ',', 1)))::inet;
  if ip is null then return null; end if;
  if family(ip) = 6 then ip := network(set_masklen(ip, 64)); end if;             -- один дім = одна мережа /64
  return sha256(convert_to(host(ip) || (select salt from internal.guard_salt), 'UTF8'));
exception when others then return null;                                          -- дивна адреса не має зламати запис
end $$;

create function internal.guard_online() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Тригер, а не перевірка у функціях: так його не обійти жодним шляхом онлайн-запису.
-- Повтор того самого запиту візиту не створює, тож у ліміт не йде.
declare b public.businesses; c public.clients; h bytea;
begin
  if exists (select from public.memberships m where m.business_id = new.business_id and m.user_id = internal.uid()) then return null; end if;   -- своя команда перевіряє сторінку
  select * into b from public.businesses where id = new.business_id;
  select * into c from public.clients where id = new.client_id;
  if b.online_verify and new.customer_account_id is null then perform internal.fail('VERIFY_REQUIRED'); end if;
  if c.phone ~ '^[+]380(0|[0-9]{2}0{7}$)' then perform internal.fail('BAD_INPUT', 'client phone'); end if;                                        -- таких номерів не існує
  -- Скасовані теж рахуємо: інакше межу майбутніх записів обходять циклом «запис-скасування»
  if (select count(*) from public.visits where client_id = c.id and source = 'online' and created_at > now() - interval '24 hours') > greatest(10, 2 * coalesce(b.max_open_per_client, 25)) then
    perform internal.fail('TOO_MANY_BOOKINGS', 'day');
  end if;
  h := internal.net_hash();
  if h is not null then
    perform pg_advisory_xact_lock(hashtextextended('guard/' || encode(h, 'hex'), 0));                                                            -- паралельні запити стають у чергу
    delete from internal.guard where ctid = any (array(select g.ctid from internal.guard g where g.at < now() - interval '24 hours' limit 200 for update skip locked));
    insert into internal.guard (net, business_id) values (h, b.id);
    if (select count(*) filter (where at > now() - interval '10 minutes') > 6 or count(*) > 25 from internal.guard where net = h and business_id = b.id) then
      perform internal.fail('TOO_MANY_REQUESTS');
    end if;
  end if;
  return null;
end $$;
create trigger guard_online after insert on public.visits for each row when (new.source = 'online') execute function internal.guard_online();
revoke all on function internal.from_client(uuid), internal.mark_client(), internal.net_hash(), internal.guard_online() from public, anon, authenticated;

-- ---------- Чищення ------------------------------------------------------
-- Журнал змін за пів року і старі ключі повторів. Клієнтів і візитів тут немає і не має бути: позначки
-- (client_moves, client_cancel) живуть у самому візиті, тож від чищення журналу не губляться.
create function internal.clean() returns void
language sql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  delete from public.audit_log where at < now() - interval '6 months';
  delete from public.idempotency_keys where created_at < now() - interval '30 days';
  delete from public.online_usage where day < current_date - 30;
  delete from internal.guard where at < now() - interval '24 hours';
$$;
revoke all on function internal.clean() from public, anon, authenticated;
do $$
begin
  if exists (select from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hodynka-clean', '17 1 * * *', 'select internal.clean()');
  end if;
end $$;

-- ---------- Ті самі функції, лише з новими полями ------------------------
create or replace function public.app_clients(p_business_id uuid, p_query text default null, p_sort text default 'recent', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp set jit = off as $$
-- Майстер без can_see_all: лише свої клієнти і лише свої візити в підрахунках.
declare mine uuid := internal.only_resource(p_business_id); tz_ text := internal.loc_tz(internal.main_location(p_business_id));
        q text := lower(nullif(btrim(left(p_query, 100)), '') collate "und-x-icu"); dg text := regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g');
begin
  if coalesce(p_sort, 'recent') not in ('recent', 'name') then perform internal.fail('BAD_INPUT', 'sort'); end if;
  if length(dg) < 2 or q !~ '^[0-9 +()./-]+$' then dg := null; end if;           -- схоже на номер → шукаємо й у телефонах
  return (with st as (
      select v.client_id, count(*) filter (where v.status not in ('cancelled', 'no_show')) n, count(*) filter (where v.status = 'no_show') ns,
             sum(v.client_moves) mv, count(*) filter (where v.status = 'cancelled' and v.client_cancel) cn,
             max(v.starts_at) filter (where v.starts_at <= now() and v.status not in ('cancelled', 'no_show')) la,
             min(v.starts_at) filter (where v.starts_at > now() and v.status not in ('cancelled', 'no_show')) ne
      from public.visits v where v.business_id = p_business_id and (mine is null or v.id in (select internal.resource_visits(mine))) group by 1),
    pick as (
      select c.*, st.n, st.ns, st.mv, st.cn, st.la, st.ne, row_number() over (order by case when p_sort = 'name' then null else greatest(st.la, c.created_at) end desc nulls last,
                                                                 c.name collate "uk-x-icu", c.id) o
      from public.clients c left join st on st.client_id = c.id
      where c.business_id = p_business_id and (mine is null or st.client_id is not null)
        and (q is null or strpos(lower(c.name collate "und-x-icu"), q) > 0 or strpos(lower(c.email), q) > 0 or strpos(c.phone, dg) > 0)
      order by o limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0))
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'phone', phone, 'email', email, 'blocked', blocked, 'visits', coalesce(n, 0), 'no_shows', coalesce(ns, 0), 'moves', coalesce(mv, 0), 'cancels', coalesce(cn, 0),
             'last_local', internal.local(la, tz_), 'next_local', internal.local(ne, tz_)) order by o), '[]') from pick);
end $$;

create or replace function public.app_client(p_client_id uuid) returns jsonb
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
      'moves', coalesce(sum(v.client_moves), 0), 'cancels', count(*) filter (where v.status = 'cancelled' and v.client_cancel),
      'last_local', internal.local(max(v.starts_at) filter (where v.starts_at <= now() and v.status not in ('cancelled', 'no_show')), tz_),
      'next_local', internal.local(min(v.starts_at) filter (where v.starts_at > now() and v.status not in ('cancelled', 'no_show')), tz_),
      'history', (select coalesce(json_agg(x.j order by x.starts_at desc, x.id), '[]')
                  from internal.staff_visits(array(select h.id from public.visits h where h.id = any (ids) order by h.starts_at desc limit 200)) x))
    from public.visits v where v.id = any (ids));
end $$;

create or replace function public.app_visit(p_visit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; mine uuid;
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, null, true) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  mine := internal.only_resource(v.business_id);
  return (select x.j::jsonb from internal.staff_visits(array[v.id]) x)
    || (select jsonb_build_object('visits_count', count(*) filter (where h.status not in ('cancelled', 'no_show')), 'no_shows', count(*) filter (where h.status = 'no_show'),
          'moves', coalesce(sum(h.client_moves), 0), 'cancels', count(*) filter (where h.status = 'cancelled' and h.client_cancel))
        from public.visits h where h.client_id = v.client_id and (mine is null or h.id in (select internal.resource_visits(mine))))
    || (select jsonb_build_object('client_notes', c.staff_notes, 'client_email', c.email) from public.clients c where c.id = v.client_id);
end $$;

create or replace function public.save_business(p_business_id uuid, p jsonb) returns jsonb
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
  b.online_verify := coalesce(internal.jbool(p, 'online_verify', b.online_verify), false);
  b.min_notice_min := coalesce(internal.jint(p, 'min_notice_min', 0, 43200, b.min_notice_min), b.min_notice_min);
  b.max_advance_days := coalesce(internal.jint(p, 'max_advance_days', 1, 730, b.max_advance_days), b.max_advance_days);
  b.cancel_deadline_min := coalesce(internal.jint(p, 'cancel_deadline_min', 0, 43200, b.cancel_deadline_min), b.cancel_deadline_min);
  b.max_open_per_client := internal.jint(p, 'max_open_per_client', 1, 1000, b.max_open_per_client);
  b.cover := internal.jtext(p, 'cover', 120, b.cover);
  if b.name is null or b.slug is null or b.slug !~ '^[a-z0-9][a-z0-9-]{1,62}$' or b.contact_required is null or b.contact_required not in ('phone', 'email', 'any')
     or b.sphere is null or b.sphere not in ('beauty', 'medical', 'fitness', 'education', 'auto', 'repair', 'rooms', 'other') then
    perform internal.fail('BAD_INPUT', 'name/slug/sphere/contact_required');
  end if;
  b.logo := internal.jtext(p, 'logo', 120, b.logo);
  if p ? 'works' then
    if jsonb_typeof(p -> 'works') <> 'array' then perform internal.fail('BAD_INPUT', 'works'); end if;
    b.works := array(select x from jsonb_array_elements_text(p -> 'works') with ordinality e(x, n) order by n);
    if cardinality(b.works) > 20 then perform internal.fail('LIMIT_REACHED', 'works'); end if;
  end if;
  if not internal.cover_ok(b.id, b.cover) or not (b.logo is null or internal.photo_ok(b.id, 'logo', b.logo)) or not internal.works_ok(b.id, b.works) then
    perform internal.fail('BAD_INPUT', 'photo');
  end if;
  begin
    update public.businesses set name = b.name, slug = b.slug, phone = b.phone, sphere = b.sphere, contact_required = b.contact_required, online_enabled = b.online_enabled, online_verify = b.online_verify,
      min_notice_min = b.min_notice_min, max_advance_days = b.max_advance_days, cancel_deadline_min = b.cancel_deadline_min, max_open_per_client = b.max_open_per_client, cover = b.cover, logo = b.logo, works = b.works
    where id = b.id;
  exception when unique_violation then perform internal.fail('SLUG_TAKEN', b.slug);
  end;
  update public.locations set address = internal.jtext(p, 'address', 300, address), name = case when name = old_name then b.name else name end where id = l.id;
  return jsonb_build_object('id', b.id);
end $$;

create or replace function public.app_config(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare m public.memberships; l public.locations := internal.main_location(p_business_id); adm boolean;
begin
  select * into m from public.memberships where business_id = p_business_id and user_id = internal.uid();
  if m.user_id is null then perform internal.fail('FORBIDDEN'); end if;
  adm := m.role in ('owner', 'admin');
  return jsonb_build_object(
    'business', (select jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'status', b.status, 'sphere', b.sphere, 'phone', b.phone, 'tz', internal.loc_tz(l),
        'currency', b.currency, 'address', l.address, 'location_id', l.id, 'online_enabled', b.online_enabled, 'online_verify', b.online_verify, 'min_notice_min', b.min_notice_min,
        'max_advance_days', b.max_advance_days, 'cancel_deadline_min', b.cancel_deadline_min, 'contact_required', b.contact_required,
        'max_open_per_client', b.max_open_per_client, 'cover', b.cover, 'logo', b.logo, 'works', b.works, 'trial_daily_limit', case when b.status = 'trial' then b.trial_daily_limit end)
      from public.businesses b where b.id = p_business_id),
    'me', jsonb_build_object('role', m.role, 'resource_id', m.resource_id, 'can_see_all', m.role <> 'staff' or m.can_see_all, 'can_edit_schedule', adm or m.can_edit_schedule),
    'levels', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, name, id), '[]') from public.staff_levels where business_id = p_business_id),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'level_id', r.level_id, 'active', r.active, 'online', r.bookable_online, 'photo', r.photo, 'title', r.title,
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
    'contact_required', b.contact_required, 'verify', b.online_verify, 'accepts_online', b.status <> 'suspended' and b.online_enabled,
    'phone', b.phone, 'sphere', b.sphere, 'cover', b.cover, 'logo', b.logo, 'works', b.works, 'min_notice_min', b.min_notice_min, 'max_advance_days', b.max_advance_days, 'cancel_deadline_min', b.cancel_deadline_min,
    'address', (select address from loc), 'hours', (select internal.week(loc.id, null) from loc),
    'levels', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name) order by v.sort, v.name), '[]') from public.staff_levels v where v.business_id = b.id),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'address', address)), '[]')
                  from public.locations where business_id = b.id and active),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'level', l.name, 'level_id', r.level_id, 'photo', r.photo, 'title', r.title) order by r.sort, r.name), '[]')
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
