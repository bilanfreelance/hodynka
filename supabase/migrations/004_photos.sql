-- Фото бізнесу: обкладинка сторінки запису, логотип і портфоліо.
-- У базі лише назви файлів («<id бізнесу>/cover-….jpg»), самі файли у сховищі photos.
-- cover: null = лілова квітка, назва кольору = квітка в іншому кольорі, або фото. works: до 20 фото, порядок як на сторінці.
create function internal.photo_ok(p_business uuid, p_kind text, p_name text) returns boolean language sql immutable as $$
  select coalesce(p_name ~ ('^' || p_business || '/' || p_kind || '-[a-z0-9]{8,40}[.]jpg$'), false)
$$;
create function internal.cover_ok(p_business uuid, p_cover text) returns boolean language sql immutable set search_path = pg_catalog, internal, pg_temp as $$
  select p_cover is null or p_cover in ('rose', 'peach', 'lemon', 'mint', 'sky', 'night') or internal.photo_ok(p_business, 'cover', p_cover)
$$;
create function internal.works_ok(p_business uuid, p_works text[]) returns boolean language sql immutable set search_path = pg_catalog, internal, pg_temp as $$
  select cardinality(p_works) <= 20 and count(distinct x) = cardinality(p_works) and coalesce(bool_and(internal.photo_ok(p_business, 'work', x)), true) from unnest(p_works) x
$$;
alter table public.businesses add column cover text, add column logo text, add column works text[] not null default '{}';
alter table public.businesses add constraint businesses_cover_check check (internal.cover_ok(id, cover)),
  add constraint businesses_logo_check check (logo is null or internal.photo_ok(id, 'logo', logo)),
  add constraint businesses_works_check check (internal.works_ok(id, works));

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
    update public.businesses set name = b.name, slug = b.slug, phone = b.phone, sphere = b.sphere, contact_required = b.contact_required, online_enabled = b.online_enabled,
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
        'currency', b.currency, 'address', l.address, 'location_id', l.id, 'online_enabled', b.online_enabled, 'min_notice_min', b.min_notice_min,
        'max_advance_days', b.max_advance_days, 'cancel_deadline_min', b.cancel_deadline_min, 'contact_required', b.contact_required,
        'max_open_per_client', b.max_open_per_client, 'cover', b.cover, 'logo', b.logo, 'works', b.works, 'trial_daily_limit', case when b.status = 'trial' then b.trial_daily_limit end)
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
    'phone', b.phone, 'sphere', b.sphere, 'cover', b.cover, 'logo', b.logo, 'works', b.works, 'min_notice_min', b.min_notice_min, 'max_advance_days', b.max_advance_days, 'cancel_deadline_min', b.cancel_deadline_min,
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

create or replace function public.app_me() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  return jsonb_build_object(
    'user', jsonb_build_object('id', internal.uid(), 'name', coalesce((select name from public.users where id = internal.uid()),
                                                                     (select name from public.customer_accounts where id = internal.uid()))),
    'businesses', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'logo', b.logo, 'status', b.status, 'role', m.role,
          'resource_id', m.resource_id, 'can_see_all', m.role <> 'staff' or m.can_see_all, 'can_edit_schedule', m.role in ('owner', 'admin') or m.can_edit_schedule)
          order by b.created_at, b.id), '[]')
        from public.memberships m join public.businesses b on b.id = m.business_id where m.user_id = internal.uid()),
    'customer', (select jsonb_build_object('name', name, 'phone', phone) from public.customer_accounts where id = internal.uid()));
end $$;

-- ---------- Сховище фото ------------------------------------------------
-- Читають усі за адресою файлу; кладе й прибирає лише власник або адміністратор, лише в теку свого бізнесу.
-- Файл до 600 КБ і не більш як 20 робіт, 3 обкладинки, 3 логотипи: один бізнес ніколи не займе понад 16 МБ.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('photos', 'photos', true, 614400, array['image/jpeg']);

create function internal.my_photo(p_name text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.memberships m where m.user_id = internal.uid() and m.role in ('owner', 'admin') and m.business_id::text = split_part(p_name, '/', 1))
$$;
create function internal.may_add_photo(p_name text) returns boolean
language plpgsql volatile security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare folder text := split_part(p_name, '/', 1); k text := substring(p_name from '^[0-9a-f-]{36}/(cover|logo|work)-[a-z0-9]{8,40}[.]jpg$');
begin
  if k is null or not internal.my_photo(p_name) then return false; end if;
  -- Черга: кілька фото водночас не проскочать повз ліміт
  perform pg_advisory_xact_lock(hashtextextended('photos/' || folder, 0));
  return (select count(*) from storage.objects o where o.bucket_id = 'photos' and o.name like folder || '/' || k || '-%') < case k when 'work' then 20 else 3 end;
end $$;
revoke all on function internal.photo_ok(uuid, text, text), internal.cover_ok(uuid, text), internal.works_ok(uuid, text[]), internal.my_photo(text), internal.may_add_photo(text) from public, anon, authenticated;
grant execute on function internal.my_photo(text), internal.may_add_photo(text) to authenticated;
create policy photos_read on storage.objects for select to authenticated using (bucket_id = 'photos' and internal.my_photo(name));
create policy photos_add on storage.objects for insert to authenticated with check (bucket_id = 'photos' and internal.may_add_photo(name));
create policy photos_drop on storage.objects for delete to authenticated using (bucket_id = 'photos' and internal.my_photo(name));
