-- Версія 1.1, спільна основа: налаштування нових можливостей, гроші візиту, абонементи й сертифікати (таблиці), події та листи.
-- Самі можливості: 011 аналітика й гроші, 012 лист очікування і «Час повернутися», 013 абонементи й знижки, 014 відгуки, 015 передоплата.

alter table public.businesses
  add column waitlist_on boolean not null default false,
  add column reviews_on boolean not null default false,
  add column digest_on boolean not null default true,
  add column return_days int not null default 45 check (return_days between 7 and 365),
  add column prepay_on boolean not null default false,
  add column prepay_percent int not null default 30 check (prepay_percent between 1 and 100);

-- visits.total = скільки клієнт платить ЗА ЦЕЙ візит. Повна вартість = total + discount + covered.
--   discount  подарували;  covered  оплачено раніше: абонемент чи сертифікат;  prepaid  частина total, яку вже внесли онлайн.
--   pay_until not null = час тримаємо до цієї миті й чекаємо на передоплату.
alter table public.visits
  add column discount bigint not null default 0 check (discount >= 0),
  add column covered bigint not null default 0 check (covered >= 0),
  add column prepaid bigint not null default 0 check (prepaid >= 0),
  add column pay_until timestamptz;

-- promo_at: коли клієнт сам погодився на запрошення й знижки; promo_email: адреса, з якою він погодився
alter table public.clients
  add column promo_at timestamptz,
  add column promo_email text,
  add column discount_pct int not null default 0 check (discount_pct between 0 and 100);

-- ---------- Абонементи (visits) і сертифікати (money) ----------------------
create table public.passes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  kind text not null check (kind in ('visits', 'money')),
  client_id uuid,                                          -- у сертифіката може бути порожнім: ним платить будь-хто з кодом
  name text not null,
  code text,                                               -- лише сертифікат
  service_ids uuid[] not null default '{}',                -- порожньо = будь-яка послуга
  visits int check (visits between 1 and 1000),
  amount bigint check (amount > 0),
  price bigint not null check (price >= 0),                -- за скільки продали: це і є дохід дня продажу
  sold_at timestamptz not null default now(),
  expires_on date,                                         -- останній день дії
  note text,
  cancelled_at timestamptz,                                -- продаж скасовано: у дохід не входить, платити ним не можна
  created_at timestamptz not null default now(),
  foreign key (business_id, client_id) references public.clients (business_id, id),
  check ((kind = 'visits') = (visits is not null) and (kind = 'money') = (amount is not null and code is not null)),
  check (kind = 'money' or client_id is not null)
);
create index on public.passes (business_id, sold_at);
create index on public.passes (client_id);
create unique index passes_code on public.passes (business_id, code) where code is not null;
-- Залишок не зберігаємо, а рахуємо з використань: так він не розійдеться
create table public.pass_uses (
  id bigint generated always as identity primary key,
  pass_id uuid not null references public.passes on delete cascade,
  visit_id uuid not null references public.visits on delete cascade,
  item_id uuid references public.visit_items on delete cascade,      -- абонемент: яку саме послугу візиту закрив
  amount bigint not null check (amount >= 0),              -- на скільки зменшив total (і збільшив covered)
  at timestamptz not null default now()
);
create index on public.pass_uses (pass_id);
create index on public.pass_uses (visit_id);

-- ---------- Події без запису (підсумок тижня, новий відгук…) ---------------
-- Текст готовий одразу: застосунок і телефон показують його як є, тож нові види подій не потребують нового APK.
create table internal.events (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses on delete cascade,
  owner_only boolean not null,                             -- інакше: власник, адміністратор, рецепція
  icon text not null, title text not null, body text not null,
  go text not null,                                        -- екран застосунку, який відкриє натискання
  at timestamptz not null default clock_timestamp()
);
create index on internal.events (business_id, at);

alter table internal.outbox drop constraint outbox_kind_check, alter column visit_id drop not null,
  add column business_id uuid references public.businesses on delete cascade,
  add column owner_only boolean not null default false,
  add column info jsonb,                                   -- листи не про конкретний візит: усе, що треба для тексту
  add constraint outbox_kind_check check (kind in ('push', 'confirm', 'moved', 'cancelled', 'reminder', 'review', 'free', 'promo')),
  add constraint outbox_about check (visit_id is not null or business_id is not null);

do $$ declare t text; begin
  foreach t in array array['public.passes', 'public.pass_uses', 'internal.events'] loop
    execute format('alter table %s enable row level security', t);                       -- політик немає: лише функції
    execute format('revoke all on %s from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.pass_uses_id_seq from public, anon, authenticated;

create function internal.tell(p_business uuid, p_owner_only boolean, p_icon text, p_title text, p_body text, p_go text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Подія в «Подіях» і миттєвий сигнал на телефони. Ніколи не зупиняє того, хто викликав.
begin
  insert into internal.events (business_id, owner_only, icon, title, body, go) values (p_business, p_owner_only, p_icon, p_title, p_body, p_go);
  insert into internal.outbox (kind, business_id, owner_only) values ('push', p_business, p_owner_only);
  perform internal.poke();
exception when others then raise warning 'tell: %', sqlerrm;
end $$;

-- Скільки листів цього виду ще можна надіслати сьогодні. Скринька дає 500 на добу разом із кодами входу.
create function internal.mail_room(p_kind text) returns int
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select greatest(0, case p_kind when 'promo' then 200 when 'review' then 250 when 'free' then 330 else 350 end
    - (select count(*) from internal.outbox where kind <> 'push' and (sent and done_at > now() - interval '24 hours' or done_at is null and kind in ('promo', 'review', 'free')))::int)
$$;

-- ---------- Місця для окремих можливостей: їх заповнюють наступні міграції --
create function internal.pub_reviews(p_business uuid) returns jsonb language sql stable as $$ select null::jsonb $$;
create function internal.visit_review(p_visit uuid) returns jsonb language sql stable as $$ select null::jsonb $$;
create function internal.visit_passes(p_visit uuid) returns jsonb language sql stable as $$ select '[]'::jsonb $$;
create function internal.client_passes(p_client uuid) returns jsonb language sql stable as $$ select '[]'::jsonb $$;
-- Викликається після кожного онлайн-запису, також після повтору того самого запиту. Повертає, що додати до відповіді
create function internal.prepay_begin(p_visit uuid, p_token text) returns jsonb language sql volatile as $$ select '{}'::jsonb $$;

-- ---------- Ті самі функції, лише з новими полями ------------------------
create or replace function internal.staff_visits(p_ids uuid[]) returns table (id uuid, starts_at timestamptz, j json)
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
      'total', v.total, 'discount', v.discount, 'covered', v.covered, 'prepaid', v.prepaid, 'pay_until', v.pay_until, 'currency', v.currency, 'version', v.version, 'client_name', v.client_name,
      'business', b.name, 'slug', b.slug, 'location', l.name, 'address', l.address, 'client_comment', v.client_comment,
      'items', coalesce(it.items, '[]'), 'client_id', v.client_id, 'client_phone', c.phone, 'client_blocked', c.blocked,
      'paid', v.paid_at is not null, 'staff_ids', coalesce(who.staff_ids, '[]'), 'room_ids', coalesce(who.room_ids, '[]'),
      'source', v.source, 'staff_notes', v.staff_notes, 'cancel_reason', v.cancel_reason, 'created_at', v.created_at)
  from public.visits v join public.businesses b on b.id = v.business_id join public.locations l on l.id = v.location_id
  join public.clients c on c.id = v.client_id left join it on it.visit_id = v.id left join who on who.visit_id = v.id
  where v.id = any (p_ids)
$$;

create or replace function internal.visit_json(p_visit uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('visit_id', v.id, 'status', v.status, 'starts_at', v.starts_at, 'ends_at', v.ends_at,
    'local_start', to_char(v.starts_at at time zone coalesce(l.tz, b.tz), 'YYYY-MM-DD"T"HH24:MI'),
    'total', v.total, 'discount', v.discount, 'covered', v.covered, 'prepaid', v.prepaid, 'pay_until', v.pay_until, 'reviews_on', b.reviews_on,
    'review', internal.visit_review(v.id), 'currency', v.currency, 'version', v.version, 'client_name', v.client_name,
    'business', b.name, 'slug', b.slug, 'location', l.name, 'address', l.address, 'client_comment', v.client_comment,
    'class_session_id', v.class_session_id,
    'seats', (select seats from public.class_seats where visit_id = v.id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('item_id', i.id, 'service_id', i.service_id, 'service', i.service_name,
        'price', i.price, 'starts_at', i.starts_at, 'ends_at', i.ends_at,
        'resources', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name) order by r.kind, r.name), '[]')
                      from public.visit_item_resources x join public.resources r on r.id = x.resource_id where x.visit_item_id = i.id))
        order by i.pos), '[]') from public.visit_items i where i.visit_id = v.id))
  from public.visits v join public.businesses b on b.id = v.business_id join public.locations l on l.id = v.location_id
  where v.id = p_visit
$$;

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
    || (select jsonb_build_object('client_notes', c.staff_notes, 'client_email', c.email, 'client_discount', c.discount_pct,
         'review', internal.visit_review(v.id), 'passes', internal.visit_passes(v.id)) from public.clients c where c.id = v.client_id);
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
  return (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'notes', c.staff_notes, 'blocked', c.blocked, 'promo', c.promo_at is not null, 'discount_pct', c.discount_pct,
      'passes', case when mine is null then internal.client_passes(c.id) else '[]' end,
      'visits', count(*) filter (where v.status not in ('cancelled', 'no_show')), 'no_shows', count(*) filter (where v.status = 'no_show'),
      'moves', coalesce(sum(v.client_moves), 0), 'cancels', count(*) filter (where v.status = 'cancelled' and v.client_cancel),
      'last_local', internal.local(max(v.starts_at) filter (where v.starts_at <= now() and v.status not in ('cancelled', 'no_show')), tz_),
      'next_local', internal.local(min(v.starts_at) filter (where v.starts_at > now() and v.status not in ('cancelled', 'no_show')), tz_),
      'history', (select coalesce(json_agg(x.j order by x.starts_at desc, x.id), '[]')
                  from internal.staff_visits(array(select h.id from public.visits h where h.id = any (ids) order by h.starts_at desc limit 200)) x))
    from public.visits v where v.id = any (ids));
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
        'max_open_per_client', b.max_open_per_client, 'cover', b.cover, 'logo', b.logo, 'works', b.works, 'waitlist_on', b.waitlist_on, 'reviews_on', b.reviews_on, 'digest_on', b.digest_on, 'return_days', b.return_days,
        'prepay_on', b.prepay_on, 'prepay_percent', b.prepay_percent, 'trial_daily_limit', case when b.status = 'trial' then b.trial_daily_limit end)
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
    'waitlist', b.waitlist_on, 'prepay_percent', case when b.prepay_on then b.prepay_percent end, 'reviews', internal.pub_reviews(b.id),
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
  b.waitlist_on := coalesce(internal.jbool(p, 'waitlist_on', b.waitlist_on), false);
  b.reviews_on := coalesce(internal.jbool(p, 'reviews_on', b.reviews_on), false);
  b.digest_on := coalesce(internal.jbool(p, 'digest_on', b.digest_on), true);
  b.return_days := coalesce(internal.jint(p, 'return_days', 7, 365, b.return_days), b.return_days);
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
      waitlist_on = b.waitlist_on, reviews_on = b.reviews_on, digest_on = b.digest_on, return_days = b.return_days,
      min_notice_min = b.min_notice_min, max_advance_days = b.max_advance_days, cancel_deadline_min = b.cancel_deadline_min, max_open_per_client = b.max_open_per_client, cover = b.cover, logo = b.logo, works = b.works
    where id = b.id;
  exception when unique_violation then perform internal.fail('SLUG_TAKEN', b.slug);
  end;
  update public.locations set address = internal.jtext(p, 'address', 300, address), name = case when name = old_name then b.name else name end where id = l.id;
  return jsonb_build_object('id', b.id);
end $$;

create or replace function internal.notify_tick() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare f text;
begin
  -- Кожна можливість має свою функцію; помилка однієї не зупиняє решту
  foreach f in array array['tick_digest', 'tick_wait', 'tick_reviews', 'tick_prepay'] loop
    begin
      if to_regprocedure('internal.' || f || '()') is not null then execute 'select internal.' || f || '()'; end if;
    exception when others then raise warning '%: %', f, sqlerrm;
    end;
  end loop;
  -- Не нагадуємо, якщо клієнт дізнався час менш ніж за 26 годин до візиту: лист уже був щойно
  with due as (
    update internal.mail m set reminded_for = v.starts_at from public.visits v
    where v.id = m.visit_id and v.status = 'confirmed' and v.starts_at > now() + interval '2 hours' and v.starts_at <= now() + interval '24 hours'
      and m.told_at <= v.starts_at - interval '26 hours' and m.reminded_for is distinct from v.starts_at
    returning m.visit_id)
  insert into internal.outbox (kind, visit_id) select 'reminder', visit_id from due;
  delete from internal.mail m using public.visits v where v.id = m.visit_id and v.ends_at < now() - interval '1 day';
  delete from internal.outbox where created_at < now() - interval '3 days';
  delete from internal.events where at < now() - interval '30 days';
  if exists (select from internal.outbox where done_at is null and next_at <= now()) then perform internal.poke(); end if;
end $$;

create or replace function public.create_booking(p_business_id uuid, p_client jsonb, p_items jsonb, p_start timestamptz,
  p_idempotency_key text, p_location_id uuid default null, p_expected_total bigint default null, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_items: [{service_id, staff_ids?[], resource_ids?[], level_id?, duration_min?, parallel?}] — послідовно або parallel.
-- p_client.promo = true: клієнт сам поставив позначку «хочу отримувати запрошення»; діє лише разом із поштою.
declare r jsonb; em text := nullif(lower(btrim(p_client ->> 'email')), ''); v uuid;
begin
  r := internal.book(p_business_id, p_location_id, p_client, p_items, array[p_start], p_idempotency_key, true, false,
                     p_expected_total, p_comment, null, false);
  v := (r ->> 'visit_id')::uuid;
  r := r || internal.prepay_begin(v, r ->> 'manage_token');
  if em is not null and r ->> 'manage_token' is not null then
    begin
      insert into internal.mail (visit_id, email, manage) values (v, em, r ->> 'manage_token') on conflict do nothing;
      -- Чекаємо на передоплату: «Ви записані» піде, коли гроші надійдуть
      if found and (select pay_until is null from public.visits where id = v) then insert into internal.outbox (kind, visit_id) values ('confirm', v); end if;
      if p_client -> 'promo' = 'true' then
        update public.clients c set promo_at = now(), promo_email = em from public.visits x where x.id = v and c.id = x.client_id and c.promo_at is null;
      end if;
    exception when others then raise warning 'create_booking mail: %', sqlerrm;
    end;
  end if;
  return r;
end $$;

-- p_more: застосунок уміє показувати події без запису. Старі версії його не передають і нічого зайвого не дістають.
drop function public.get_news(text, timestamptz);
create function public.get_news(p_token text, p_since timestamptz default null, p_more boolean default false) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Джерело — audit_log: подія не може загубитися або з'явитися без самого запису. Телефонів тут немає.
-- at — час зміни ВСЕРЕДИНІ транзакції, а видно її лише після commit, можливо вже після сусіднього
-- get_news. Тому кожного разу віддаємо й 2 хвилини до p_since (довших транзакцій не буває:
-- запит обмежено 8 с); повтори клієнт відкидає за visit_id + at. p_since null → лише now.
declare me uuid; since timestamptz := greatest(p_since - interval '2 minutes', now() - interval '7 days'); res jsonb; ev jsonb := '[]';
begin
  select user_id into me from public.news_tokens where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  if me is null then perform internal.fail('NEWS_TOKEN_INVALID'); end if;
  if p_since is null then return jsonb_build_object('now', internal.iso(now()), 'items', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', q.kind, 'visit_id', q.vid, 'at', internal.iso(q.at), 'client_name', q.new_row ->> 'client_name', 'business', q.business,
        'business_id', q.business_id, 'local_start', internal.local((q.new_row ->> 'starts_at')::timestamptz, q.tz),
        'service', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = q.vid)) order by q.at, q.id), '[]') into res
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
        and (e.by_client or e.actor is distinct from me)                      -- свої ж дії в застосунку не новина
        and (m.role <> 'staff' or m.can_see_all or exists (select from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                                                           where i.visit_id = e.row_id::uuid and x.resource_id = m.resource_id))
      order by e.at desc, e.id desc limit 50) q;
  if p_more then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'info', 'visit_id', 'e' || q.id, 'at', internal.iso(q.at), 'icon', q.icon, 'title', q.title, 'body', q.body, 'go', q.go,
        'business', q.business, 'business_id', q.business_id) order by q.at, q.id), '[]') into ev
      from (select e.*, b.name business from public.memberships m join public.businesses b on b.id = m.business_id join internal.events e on e.business_id = m.business_id and e.at > since
            where m.user_id = me and (m.role = 'owner' or m.role in ('admin', 'receptionist') and not e.owner_only) order by e.at desc, e.id desc limit 30) q;
  end if;
  return jsonb_build_object('now', internal.iso(now()), 'items', res || ev);
end $$;

create or replace function public.notify_take(p_key text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare o internal.outbox; m internal.mail; v public.visits; res jsonb := '[]'; t jsonb; day int;
begin
  perform internal.notify_auth(p_key);
  perform pg_advisory_xact_lock(hashtextextended('notify_take', 0));
  -- Скринька дає 500 листів на добу разом із кодами входу: собі лишаємо 350. Листи про записи йдуть перші,
  -- а для запрошень і відгуків межа нижча (internal.mail_room), щоб вони ніколи не з'їли підтвердження.
  select count(*) into day from internal.outbox where sent and kind <> 'push' and done_at > now() - interval '24 hours';
  for o in select * from internal.outbox where done_at is null and next_at <= now()
           order by case when kind = 'push' then 0 when visit_id is not null and info is null then 1 when kind = 'free' then 2 else 3 end, id limit 30 loop
    v := null;
    if o.visit_id is not null then select * into v from public.visits where id = o.visit_id; end if;
    if o.tries >= 6 or o.created_at < now() - interval '12 hours' then
      update internal.outbox set done_at = now() where id = o.id; continue;
    end if;
    if o.kind = 'push' then
      select jsonb_agg(distinct n.push) into t from public.memberships x join public.news_tokens n on n.user_id = x.user_id
        where x.business_id = coalesce(v.business_id, o.business_id) and n.push is not null and x.user_id is distinct from o.actor
          and case when o.visit_id is null then x.role = 'owner' or x.role in ('admin', 'receptionist') and not o.owner_only
              else x.role <> 'staff' or x.can_see_all or exists (select from public.visit_items i join public.visit_item_resources r on r.visit_item_id = i.id
                                                             where i.visit_id = v.id and r.resource_id = x.resource_id) end;
      if t is null or o.created_at < now() - interval '1 hour' then update internal.outbox set done_at = now() where id = o.id; continue; end if;
      res := res || jsonb_build_object('id', o.id, 'kind', 'push', 'tokens', t);
    elsif o.info is not null then                                                 -- лист із готовими даними: відгук, вільне місце, запрошення
      if o.email is null then update internal.outbox set done_at = now() where id = o.id; continue; end if;
      if day >= (case o.kind when 'promo' then 200 when 'review' then 250 else 330 end) then update internal.outbox set next_at = now() + interval '30 minutes' where id = o.id; continue; end if;
      day := day + 1;
      res := res || jsonb_build_object('id', o.id, 'kind', o.kind, 'email', o.email, 'info', o.info);
    else
      select * into m from internal.mail where visit_id = v.id;
      if m.visit_id is null or v.starts_at < now() or (o.kind <> 'cancelled' and v.status <> 'confirmed') or (o.kind = 'cancelled' and v.status <> 'cancelled')
         or (select count(*) from internal.outbox where sent and email = m.email and done_at > now() - interval '24 hours') >= 8 then
        update internal.outbox set done_at = now() where id = o.id; continue;
      end if;
      if day >= 350 then update internal.outbox set next_at = now() + interval '30 minutes' where id = o.id; continue; end if;
      day := day + 1;
      update internal.outbox set email = m.email where id = o.id;
      res := res || jsonb_build_object('id', o.id, 'kind', o.kind, 'email', m.email, 'manage', m.manage,
        'visit', internal.visit_json(v.id) || (select jsonb_build_object('phone', b.phone, 'cover', b.cover,
            'local_end', to_char(v.ends_at at time zone coalesce(l.tz, b.tz), 'YYYY-MM-DD"T"HH24:MI'))
          from public.businesses b join public.locations l on l.id = v.location_id where b.id = v.business_id));
    end if;
    update internal.outbox set tries = tries + 1, next_at = now() + make_interval(mins => (2 ^ tries)::int + 1) where id = o.id;
  end loop;
  return res;
end $$;

revoke all on function internal.tell(uuid, boolean, text, text, text, text), internal.mail_room(text), internal.pub_reviews(uuid), internal.visit_review(uuid),
  internal.visit_passes(uuid), internal.client_passes(uuid), internal.prepay_begin(uuid, text) from public, anon, authenticated;
revoke all on function public.get_news(text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.get_news(text, timestamptz, boolean) to anon, authenticated, service_role;
