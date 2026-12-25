-- 012: лист очікування («повідомте, коли звільниться») і «Час повернутися» (хто давно не був).
-- Обидві можливості нічого не роблять самі, доки заклад їх не ввімкне чи не натисне кнопку.

create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  name text not null, phone text, email text,
  items jsonb not null,                                    -- той самий вигляд, що в get_free_slots і create_booking
  service_ids uuid[] not null, services text not null, staff_id uuid,
  day_from date not null, day_to date not null,
  part text not null default 'any' check (part in ('any', 'morning', 'day', 'evening')),
  source text not null check (source in ('online', 'staff')),
  token_hash bytea not null unique,                        -- «Більше не чекаю»; сам ключ ніде не лежить
  created_at timestamptz not null default now(),
  -- base: вільне ще тоді, коли людина стала в чергу (їй це не підійшло); told: про що вже сказали; free: що звільнилося відтоді
  base timestamptz[] not null default '{}', told timestamptz[] not null default '{}', free timestamptz[] not null default '{}',
  checked_at timestamptz not null default clock_timestamp(),
  due boolean not null default false,                      -- є що сказати, але ще не час (пауза 6 годин або скінчилися листи)
  told_at timestamptz, tells int not null default 0, via text check (via in ('mail', 'desk')),
  ended_at timestamptz, ended text check (ended in ('booked', 'left', 'removed', 'expired')),
  check (phone is not null or email is not null), check (day_to between day_from and day_from + 13), check ((ended_at is null) = (ended is null))
);
create index on public.waitlist (business_id, created_at) where ended_at is null;
create index on public.waitlist (ended_at) where ended_at is not null;

-- Запрошення повернутися: одне на клієнта за 30 днів, хоч листом, хоч SMS
create table public.returns (
  client_id uuid primary key references public.clients on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  invited_at timestamptz, via text check (via in ('mail', 'sms')),
  muted_at timestamptz,                                    -- «Не турбувати»: діє до наступного візиту
  queued_at timestamptz,                                   -- лист чекає на вільне місце в добовій межі
  off_hash bytea unique                                    -- ключ відписки з листа
);
create index on public.returns (business_id);
create index on public.returns (queued_at) where queued_at is not null;
create index clients_promo on public.clients (business_id, promo_email) where promo_email is not null;
alter table public.businesses add column return_text text check (length(return_text) <= 300);

do $$ declare t text; begin
  foreach t in array array['public.waitlist', 'public.returns'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------- Спільне ------------------------------------------------------
-- Ключ для посилання в листі рахуємо щоразу з таємної солі: він той самий у кожному листі, а в базі лише його хеш
create function internal.link_key(p_kind text, p_id uuid) returns text
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select encode(sha256(convert_to(p_kind || '/' || p_id || '/' || (select salt from internal.guard_salt), 'UTF8')), 'hex')
$$;
create function internal.key_hash(p_key text) returns bytea language sql immutable as $$ select sha256(convert_to(coalesce(p_key, ''), 'UTF8')) $$;
create function internal.minus(a timestamptz[], b timestamptz[]) returns timestamptz[] language sql immutable as $$
  select array(select unnest(a) except select unnest(b) order by 1)
$$;
create function internal.both(a timestamptz[], b timestamptz[]) returns timestamptz[] language sql immutable as $$
  select array(select unnest(a) intersect select unnest(b) order by 1)
$$;

-- ---------- Лист очікування ---------------------------------------------
-- Вільний час, що підходить людині. Рахує та сама функція, що й сторінка запису, тож відповідь завжди правдива
create function internal.wait_slots(w public.waitlist) returns timestamptz[]
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare today date := (now() at time zone internal.loc_tz(internal.main_location(w.business_id)))::date;
begin
  if w.day_to < today then return '{}'; end if;
  return array(select s.starts_at from public.get_free_slots(w.business_id, w.items, greatest(w.day_from, today), w.day_to) s
    where case w.part when 'morning' then s.local_start::time < '12:00' when 'day' then s.local_start::time >= '12:00' and s.local_start::time < '17:00'
                      when 'evening' then s.local_start::time >= '17:00' else true end order by 1);
end $$;
-- Те саме зараз, без того, що було вільне ще на початку. null = порахувати не вийшло (онлайн-запис вимкнено, послугу прибрали)
create function internal.wait_now(w public.waitlist) returns timestamptz[]
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  return internal.minus(internal.wait_slots(w), w.base);
exception when others then return null;
end $$;

-- Людина вже записалася сама (або її записали, чи перенесли в ці дні): чекати більше нема на що
create function internal.wait_booked(w public.waitlist) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.visits v join public.clients c on c.id = v.client_id
    where v.business_id = w.business_id and v.starts_at > w.created_at and v.status in ('confirmed', 'completed', 'cancel_requested')
      and (c.phone = w.phone or lower(c.email) = w.email or exists (select from internal.mail m where m.visit_id = v.id and m.email = w.email))
      and exists (select from public.visit_items i where i.visit_id = v.id and i.service_id = any (w.service_ids))
      and (v.created_at > w.created_at
        or (v.starts_at at time zone internal.loc_tz(internal.main_location(w.business_id)))::date between w.day_from and w.day_to
           and exists (select from public.audit_log e where e.business_id = w.business_id and e.table_name = 'visits' and e.at > w.created_at and e.row_id = v.id::text
                       and e.action = 'UPDATE' and e.new_row ->> 'starts_at' <> e.old_row ->> 'starts_at')))
$$;
create function internal.wait_blocked(p_business uuid, p_phone text, p_email text) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.clients c where c.business_id = p_business and c.blocked and (c.phone = p_phone or lower(c.email) = p_email or c.customer_account_id = internal.uid()))
$$;

-- Послуги й майстер для посилання «?b=…&s=…&w=…»: лише те, що справді можна вибрати на сторінці
create function internal.link_items(p_items jsonb, p_staff uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select jsonb_build_object('services', coalesce(jsonb_agg(s.name order by o), '[]'),
    'items', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'min', case when s.min_duration_min is not null then (e ->> 'duration_min')::int end) order by o), '[]'),
    'staff', (select jsonb_build_object('id', r.id, 'name', r.name) from public.resources r where r.id = p_staff and r.active and r.bookable_online))
  from jsonb_array_elements(p_items) with ordinality t(e, o) join public.services s on s.id = (e ->> 'service_id')::uuid and s.active and s.online
$$;

create function internal.put_wait(b public.businesses, p_name text, p_phone text, p_email text, p_items jsonb, p_from date, p_to date, p_part text, p_source text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist; o public.waitlist; l public.locations := internal.pick_location(b.id, null); spec jsonb; today date; st uuid[];
begin
  w.items := internal.clean_items(p_items);
  spec := internal.prep(b.id, l.id, w.items, p_source = 'online');                -- чужі, приховані й неможливі послуги зупинить тут
  today := (now() at time zone l.tz)::date;
  if p_part is null or p_part not in ('any', 'morning', 'day', 'evening') then perform internal.fail('BAD_INPUT', 'part'); end if;
  if p_from is null or p_to is null or p_from < today or p_to < p_from or p_to > p_from + 13 then perform internal.fail('BAD_INPUT', 'days: up to 14'); end if;
  if p_from > today + b.max_advance_days or p_source = 'online' and p_to > today + b.max_advance_days then perform internal.fail('TOO_FAR'); end if;
  w.id := gen_random_uuid(); w.business_id := b.id; w.name := p_name; w.phone := p_phone; w.email := p_email;
  w.day_from := p_from; w.day_to := p_to; w.part := p_part; w.source := p_source;
  select array_agg(distinct (e ->> 'service_id')::uuid), string_agg(e ->> 'name', ', ' order by n) into w.service_ids, w.services from jsonb_array_elements(spec -> 'items') with ordinality t(e, n);
  select array_agg(distinct r.id) into st from jsonb_array_elements(w.items) e, unnest(internal.uuids(e -> 'staff_ids')) x join public.resources r on r.id = x and r.kind = 'staff';
  if cardinality(st) = 1 then w.staff_id := st[1]; end if;
  if p_source = 'online' then w.base := internal.wait_slots(w);
  else begin w.base := internal.wait_slots(w); exception when others then w.base := '{}'; end;            -- послуга без онлайн-запису: просто памʼятаємо людину
  end if;

  perform pg_advisory_xact_lock(hashtextextended('wait/' || b.id, 0));                                    -- подвійне натискання і два пристрої
  select * into o from public.waitlist x where x.business_id = b.id and x.ended_at is null and x.phone is not distinct from w.phone and x.email is not distinct from w.email
     and x.items = w.items and x.part = w.part and x.day_from <= w.day_to + 1 and w.day_from <= x.day_to + 1
     and greatest(x.day_to, w.day_to) - least(x.day_from, w.day_from) <= 13 order by x.created_at limit 1 for update;
  if o.id is not null then
    update public.waitlist set day_from = least(o.day_from, w.day_from), day_to = greatest(o.day_to, w.day_to), name = w.name, tells = 0,
      base = array(select unnest(o.base) union select unnest(w.base) order by 1), free = internal.minus(o.free, w.base) where id = o.id;
    return jsonb_build_object('id', o.id, 'token', null, 'merged', true);
  end if;
  if (select count(*) from public.waitlist x where x.business_id = b.id and x.ended_at is null and (x.phone = w.phone or x.email = w.email)) >= 3 then perform internal.fail('WAIT_LIMIT', '3'); end if;
  if (select count(*) from public.waitlist x where x.business_id = b.id and x.ended_at is null) >= 500 then perform internal.fail('LIMIT_REACHED', 'waitlist'); end if;
  insert into public.waitlist (id, business_id, name, phone, email, items, service_ids, services, staff_id, day_from, day_to, part, source, token_hash, base)
  values (w.id, w.business_id, w.name, w.phone, w.email, w.items, w.service_ids, w.services, w.staff_id, w.day_from, w.day_to, w.part, w.source, internal.key_hash(internal.link_key('wait', w.id)), w.base);
  return jsonb_build_object('id', w.id, 'token', internal.link_key('wait', w.id), 'merged', false);
end $$;

-- Гість: стати в чергу. Ключ повертаємо лише для нового запису: з чужим телефоном чужу чергу не скасувати
create function public.join_waitlist(p_business_id uuid, p_client jsonb, p_items jsonb, p_from date, p_to date, p_part text default 'any') returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; nm text; ph text; em text; h bytea;
begin
  select * into b from public.businesses where id = p_business_id;
  perform internal.online_ok(b);
  if not b.waitlist_on then perform internal.fail('WAITLIST_OFF'); end if;
  perform internal.need_object(p_client);
  nm := internal.jtext(p_client, 'name', 120, null); ph := internal.jphone(p_client, 'phone', null); em := lower(internal.jtext(p_client, 'email', 254, null));
  if nm is null then perform internal.fail('BAD_INPUT', 'client name'); end if;
  if ph ~ '^[+]380(0|[0-9]{2}0{7}$)' then perform internal.fail('BAD_INPUT', 'client phone'); end if;
  if em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then perform internal.fail('BAD_INPUT', 'client email'); end if;
  if ph is null and em is null then perform internal.fail('CONTACT_REQUIRED', 'any'); end if;
  if internal.wait_blocked(b.id, ph, em) then perform internal.fail('CLIENT_BLOCKED'); end if;
  -- Ті самі правила, що для запису (guard_online), але окремий лічильник: очікування не зʼїдає межу записів
  h := internal.net_hash();
  if h is not null and not internal.has_role(b.id, '{owner,admin,receptionist,staff}') then
    h := sha256(h || convert_to('wait', 'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended('guard/' || encode(h, 'hex'), 0));
    insert into internal.guard (net, business_id) values (h, b.id);
    if (select count(*) filter (where at > now() - interval '10 minutes') > 5 or count(*) > 15 from internal.guard where net = h and business_id = b.id and at > now() - interval '24 hours') then
      perform internal.fail('TOO_MANY_REQUESTS');
    end if;
  end if;
  return internal.put_wait(b, nm, ph, em, p_items, p_from, p_to, p_part, 'online') - 'id';
end $$;

create function internal.wait_by_key(p_token text) returns public.waitlist
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist;
begin
  select * into w from public.waitlist where token_hash = internal.key_hash(p_token);
  if w.id is null then perform internal.fail('NOT_FOUND'); end if;
  return w;
end $$;
create function public.get_wait(p_token text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist := internal.wait_by_key(p_token);
begin
  return (select jsonb_build_object('business', b.name, 'slug', b.slug, 'cover', b.cover, 'services', w.services, 'from', w.day_from, 'to', w.day_to, 'part', w.part,
    'active', w.ended_at is null and w.day_to >= (now() at time zone b.tz)::date) from public.businesses b where b.id = w.business_id);
end $$;
create function public.leave_waitlist(p_token text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist := internal.wait_by_key(p_token);
begin
  update public.waitlist set ended_at = now(), ended = 'left' where id = w.id and ended_at is null;
  delete from internal.outbox where kind = 'free' and done_at is null and info ->> 'token' = p_token;
  return public.get_wait(p_token);
end $$;

-- Рецепція: хто чекає. Вільний час рахуємо наживо, поки це швидко; далі показуємо останню перевірку (вона не старша за кілька хвилин)
create function public.app_waitlist(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist; f timestamptz[]; res jsonb := '[]'; tz_ text; today date; t0 timestamptz := clock_timestamp(); n int := 0;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  tz_ := internal.loc_tz(internal.main_location(p_business_id)); today := (now() at time zone tz_)::date;
  for w in select * from public.waitlist x where x.business_id = p_business_id and x.ended_at is null and x.day_to >= today order by cardinality(x.free) = 0, x.created_at loop
    if clock_timestamp() < t0 + interval '2 seconds' then
      continue when internal.wait_booked(w);
      f := internal.wait_now(w);
    else f := array(select x from unnest(w.free) x where x > now()); end if;
    n := n + 1;
    res := res || jsonb_build_object('id', w.id, 'name', w.name, 'phone', w.phone, 'email', w.email, 'services', w.services, 'staff_id', w.staff_id,
      'items', w.items, 'from', w.day_from, 'to', w.day_to, 'part', w.part, 'source', w.source, 'at', internal.local(w.created_at, tz_),
      'told', internal.local(w.told_at, tz_), 'via', w.via, 'watched', f is not null, 'free_n', coalesce(cardinality(f), 0),
      'free', (select coalesce(jsonb_agg(internal.local(x, tz_) order by x), '[]') from (select x from unnest(f) x order by 1 limit 12) q),
      'client_id', (select c.id from public.clients c where c.business_id = w.business_id and (c.phone = w.phone or lower(c.email) = w.email) order by (c.phone = w.phone) desc nulls last, c.created_at limit 1));
  end loop;
  return jsonb_build_object('items', (select coalesce(jsonb_agg(e order by (e ->> 'free_n')::int = 0, o), '[]') from jsonb_array_elements(res) with ordinality t(e, o)), 'total', n);
end $$;

create function public.save_wait(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; nm text; ph text; em text; d1 date; d2 date;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}'); perform internal.need_object(p);
  select * into b from public.businesses where id = p_business_id;
  nm := internal.jtext(p, 'name', 120, null); ph := internal.jphone(p, 'phone', null); em := lower(internal.jtext(p, 'email', 254, null));
  if nm is null or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then perform internal.fail('BAD_INPUT', 'name/email'); end if;
  if ph is null and em is null then perform internal.fail('CONTACT_REQUIRED', 'any'); end if;
  begin d1 := (p ->> 'from')::date; d2 := (p ->> 'to')::date; exception when others then perform internal.fail('BAD_INPUT', 'days'); end;
  return internal.put_wait(b, nm, ph, em, p -> 'items', d1, d2, coalesce(p ->> 'part', 'any'), 'staff') - 'token';
end $$;

create function public.remove_wait(p_id uuid, p_back boolean default false) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist;
begin
  select * into w from public.waitlist where id = p_id for update;
  if w.id is null or not internal.has_role(w.business_id, '{owner,admin,receptionist}') then perform internal.fail('NOT_FOUND'); end if;
  if p_back then update public.waitlist set ended_at = null, ended = null where id = w.id and ended = 'removed';
  else
    update public.waitlist set ended_at = now(), ended = 'removed' where id = w.id and ended_at is null;
    delete from internal.outbox where kind = 'free' and done_at is null and info ->> 'token' = internal.link_key('wait', w.id);
  end if;
end $$;

-- Підказка на «Сьогодні»: беремо знайдене останньою перевіркою і ще раз звіряємо, щоб не кликати дарма
create function public.wait_hint(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist; f timestamptz[]; one jsonb; n int := 0; i int := 0; t0 timestamptz := clock_timestamp(); tz_ text;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  if not (select waitlist_on from public.businesses where id = p_business_id) then return jsonb_build_object('n', 0); end if;
  tz_ := internal.loc_tz(internal.main_location(p_business_id));
  for w in select * from public.waitlist x where x.business_id = p_business_id and x.ended_at is null and cardinality(x.free) > 0 and x.free[cardinality(x.free)] > now() order by x.created_at limit 50 loop
    i := i + 1;
    if i <= 5 and clock_timestamp() < t0 + interval '1 second' then continue when internal.wait_booked(w); f := internal.wait_now(w); else f := w.free; end if;
    continue when coalesce(cardinality(f), 0) = 0;
    n := n + 1; one := coalesce(one, jsonb_build_object('name', w.name, 'services', w.services, 'local', internal.local((select min(x) from unnest(f) x where x > now()), tz_)));
  end loop;
  return jsonb_build_object('n', n, 'first', one);
end $$;

-- Щохвилини. Дешево: дивимося лише на тих, у чиєму закладі щось змінилося після останньої перевірки (журнал змін має індекс за закладом і часом),
-- і раз на 3 години на решту. Не більше 40 людей і двох секунд за раз; хто не встиг, буде першим наступного разу.
create function internal.tick_wait() returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w public.waitlist; b public.businesses; cur timestamptz[]; fresh timestamptz[]; free_ timestamptz[]; told_ timestamptz[]; t0 timestamptz := clock_timestamp(); tz_ text; d date; how text;
        calls jsonb := '{}'; k text; x uuid; why text;
begin
  update public.waitlist y set ended_at = now(), ended = 'expired' from public.businesses z where z.id = y.business_id and y.ended_at is null and y.day_to < (now() at time zone z.tz)::date;
  delete from public.waitlist where ended_at < now() - interval '7 days';                                 -- імена й телефони не тримаємо довше, ніж треба
  for w in select y.* from public.waitlist y join public.businesses z on z.id = y.business_id and z.waitlist_on and z.status <> 'suspended'
           left join lateral (select e.at from public.audit_log e where e.business_id = z.id order by e.at desc limit 1) ch on true
           where y.ended_at is null and (ch.at > y.checked_at - interval '10 seconds' or y.checked_at < now() - interval '3 hours'
             or y.due and y.checked_at < now() - interval '10 minutes' and coalesce(y.told_at, '-infinity') < now() - interval '6 hours')
           order by y.checked_at, y.created_at limit 40 for update of y skip locked loop
    exit when clock_timestamp() > t0 + interval '2 seconds';
    why := case when internal.wait_booked(w) then 'booked' when internal.wait_blocked(w.business_id, w.phone, w.email) then 'removed' end;
    if why is not null then update public.waitlist set ended_at = now(), ended = why where id = w.id; continue; end if;
    begin cur := internal.wait_slots(w); exception when others then cur := null; end;
    if cur is null then update public.waitlist set checked_at = clock_timestamp(), free = '{}', due = false where id = w.id; continue; end if;
    w.base := internal.both(w.base, cur); told_ := internal.both(w.told, cur);                            -- зайняли й знову звільнили = знову новина
    free_ := internal.minus(cur, w.base); fresh := internal.minus(free_, told_); how := null;
    if cardinality(fresh) > 0 and w.tells < 3 and coalesce(w.told_at, '-infinity') < now() - interval '6 hours' then
      if w.email is not null and internal.mail_room('free') > 0
         and (select count(*) from internal.outbox where kind = 'free' and email = w.email and created_at > now() - interval '24 hours') < 4 then how := 'mail';
      elsif w.phone is not null then how := 'desk'; end if;
    end if;
    if how is not null then
      select * into b from public.businesses where id = w.business_id;
      tz_ := internal.loc_tz(internal.main_location(b.id)); d := (fresh[1] at time zone tz_)::date;
      if how = 'mail' then
        insert into internal.outbox (kind, business_id, email, info) values ('free', b.id, w.email, internal.link_items(w.items, w.staff_id) || jsonb_build_object(
          'business', b.name, 'slug', b.slug, 'phone', b.phone, 'cover', b.cover, 'day', d, 'last', w.tells = 2, 'token', internal.link_key('wait', w.id),
          'times', (select jsonb_agg(to_char(q at time zone tz_, 'HH24:MI') order by q) from (select q from unnest(fresh) q where (q at time zone tz_)::date = d order by 1 limit 8) t),
          'more', (select greatest(count(*) - 8, 0) from unnest(fresh) q where (q at time zone tz_)::date = d),
          'days', (select coalesce(jsonb_agg(g order by g), '[]') from (select distinct (q at time zone tz_)::date g from unnest(fresh) q where (q at time zone tz_)::date > d order by 1 limit 4) t)));
      else
        calls := jsonb_set(calls, array[b.id::text], coalesce(calls -> b.id::text, '[]') || jsonb_build_object('name', w.name, 'text', format('%s чекає на «%s». Вільно %s о %s. Подзвони й запиши',
          w.name, w.services, to_char(d, 'DD.MM'), (select string_agg(to_char(q at time zone tz_, 'HH24:MI'), ', ' order by q) from (select q from unnest(fresh) q where (q at time zone tz_)::date = d order by 1 limit 3) t))));
      end if;
      told_ := free_;
    end if;
    update public.waitlist set base = w.base, told = told_, free = free_, checked_at = clock_timestamp(), due = how is null and cardinality(fresh) > 0 and w.tells < 3,
      told_at = case when how is null then told_at else now() end, tells = tells + (how is not null)::int, via = coalesce(how, via) where id = w.id;
  end loop;
  for k in select jsonb_object_keys(calls) loop
    if jsonb_array_length(calls -> k) = 1 then perform internal.tell(k::uuid, false, 'hourglass', 'Звільнився час', calls -> k -> 0 ->> 'text', 'waitlist');
    else perform internal.tell(k::uuid, false, 'hourglass', 'Звільнився час', 'Кому подзвонити: ' || (select string_agg(e ->> 'name', ', ') from (select e from jsonb_array_elements(calls -> k) e limit 5) q)
      || case when jsonb_array_length(calls -> k) > 5 then ' і ще ' || (jsonb_array_length(calls -> k) - 5) else '' end, 'waitlist'); end if;
  end loop;
  -- Запрошення, що вчора не вмістилися в добову межу. Лише вдень за годинником закладу
  update public.returns r set queued_at = now(), invited_at = null, via = null from internal.outbox o                  -- лист прострочився в черзі, так і не пішовши
    where o.kind = 'promo' and o.done_at is not null and not o.sent and o.tries = 0 and (o.info ->> 'client_id')::uuid = r.client_id and r.queued_at is null and r.invited_at = o.created_at;
  for x in select r.business_id from public.returns r join public.businesses z on z.id = r.business_id
           where r.queued_at is not null and extract(hour from now() at time zone z.tz) between 9 and 19 group by 1 order by min(r.queued_at) limit 10 loop
    exit when internal.mail_room('promo') = 0;
    perform internal.promo_drain(x);
  end loop;
end $$;

-- ---------- Час повернутися ---------------------------------------------
-- Останній візит, що відбувся, давніший за return_days, і попереду нічого немає
create function internal.lapsed(p_business uuid) returns table (client_id uuid, visit_id uuid, last_at timestamptz, n int, spent bigint)
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select q.client_id, q.ids[1], q.last_at, q.n, q.spent from (
    select v.client_id, max(v.starts_at) filter (where h.ok) last_at, (array_agg(v.id order by v.starts_at desc) filter (where h.ok)) ids, (count(*) filter (where h.ok))::int n,
           (coalesce(sum(v.total) filter (where h.ok), 0))::bigint spent, bool_or(v.starts_at > now() and v.status in ('confirmed', 'waitlisted', 'cancel_requested')) soon
    from public.visits v cross join lateral (select v.starts_at <= now() and v.status in ('confirmed', 'completed', 'cancel_requested') ok) h
    where v.business_id = p_business group by 1) q
  join public.clients c on c.id = q.client_id and not c.blocked and (c.phone is not null or c.promo_at is not null and c.promo_email is not null)
  where not q.soon and q.last_at < now() - make_interval(days => (select return_days from public.businesses where id = p_business))
$$;
create function internal.muted(r public.returns, p_last timestamptz) returns boolean language sql immutable as $$ select coalesce(r.muted_at > p_last, false) $$;
-- Чи можна надіслати лист саме зараз: сам погодився, не просив не турбувати, 30 днів ніхто не писав (ні йому, ні на цю ж адресу з іншої картки)
create function internal.promo_ok(c public.clients, p_last timestamptz) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select c.promo_at is not null and c.promo_email is not null and not c.blocked
    and not exists (select from public.returns r where r.client_id = c.id and (internal.muted(r, p_last) or r.invited_at > now() - interval '30 days'))
    and not exists (select from public.clients o join public.returns r on r.client_id = o.id where o.business_id = c.business_id and o.promo_email = c.promo_email and o.id <> c.id
                    and r.via = 'mail' and r.invited_at > now() - interval '30 days')
$$;

create function public.app_lapsed(p_business_id uuid, p_muted boolean default false, p_limit int default 30, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp set jit = off as $$
declare tz_ text := internal.loc_tz(internal.main_location(p_business_id)); b public.businesses;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  select * into b from public.businesses where id = p_business_id;
  return (with a as materialized (
      select l.*, c.name, c.phone, r.invited_at, r.via, r.queued_at is not null queued, coalesce(internal.muted(r, l.last_at), false) muted, c.promo_email,
             c.promo_at is not null and c.promo_email is not null promo, coalesce(r.invited_at > now() - interval '30 days', false) recent, internal.promo_ok(c, l.last_at) can
      from internal.lapsed(p_business_id) l join public.clients c on c.id = l.client_id left join public.returns r on r.client_id = l.client_id),
    -- Угорі ті, хто ходив найчастіше і зник недавно: що три місяці паузи шанс повернутися вдвічі менший
    pick as (select a.*, row_number() over (order by recent or queued, n * power(0.5, least(extract(epoch from now() - last_at) / 86400 / 90, 60)) desc, spent desc, client_id) o
             from a where muted = coalesce(p_muted, false) order by o limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0))
    select jsonb_build_object('days', b.return_days, 'text', b.return_text, 'total', (select count(*) from a where muted = coalesce(p_muted, false)), 'muted', (select count(*) from a where muted),
      'mail', (select count(distinct promo_email) from a where can and not queued and not muted), 'queued', (select count(*) from a where queued),
      'today', (select count(*) from internal.outbox where kind = 'promo' and business_id = p_business_id and created_at > now() - interval '24 hours'),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', p.client_id, 'name', p.name, 'phone', p.phone, 'visits', p.n, 'last_local', internal.local(p.last_at, tz_),
          'promo', p.promo, 'can_mail', p.can and not p.queued, 'queued', p.queued, 'invited', case when p.recent then internal.local(p.invited_at, tz_) end, 'via', case when p.recent then p.via end,
          'services', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = p.visit_id),
          'service_ids', (select jsonb_agg(i.service_id order by i.pos) from public.visit_items i where i.visit_id = p.visit_id),
          'staff', (select jsonb_build_object('id', r.id, 'name', r.name) from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                    join public.resources r on r.id = x.resource_id and r.kind = 'staff' where i.visit_id = p.visit_id order by i.pos limit 1)) order by p.o), '[]') from pick p)));
end $$;
create function public.lapsed_count(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp set jit = off as $$
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  return (select jsonb_build_object('n', count(*)) from internal.lapsed(p_business_id) l left join public.returns r on r.client_id = l.client_id where not coalesce(internal.muted(r, l.last_at), false));
end $$;

-- Поставити в чергу листи з черги запрошень. Кожного ще раз перевіряємо: міг записатися, відписатися чи попросити не турбувати
create function internal.promo_drain(p_business uuid) returns int
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare room int; sent int := 0; q record; c public.clients; b public.businesses; v uuid; its jsonb; st uuid[]; key text;
begin
  perform pg_advisory_xact_lock(hashtextextended('promo_mail', 0));                                       -- добова межа спільна для всіх закладів
  select * into b from public.businesses where id = p_business;
  if b.status = 'suspended' then return 0; end if;
  room := least(internal.mail_room('promo'), 60 - (select count(*) from internal.outbox where kind = 'promo' and business_id = b.id and created_at > now() - interval '24 hours')::int);
  if room <= 0 then return 0; end if;
  for q in select r.client_id, l.visit_id, l.last_at from public.returns r left join internal.lapsed(b.id) l on l.client_id = r.client_id
           where r.business_id = b.id and r.queued_at is not null order by r.queued_at, l.n desc nulls last, r.client_id loop
    select * into c from public.clients where id = q.client_id for no key update;
    if q.visit_id is null or not internal.promo_ok(c, q.last_at) then update public.returns set queued_at = null where client_id = c.id; continue; end if;
    exit when sent >= room;
    -- Послугу називаємо з останнього візиту; якщо пошта в картці інша, то лише з того візиту, під час якого цю пошту вказали
    v := q.visit_id;
    if lower(c.email) is distinct from c.promo_email then select x.id into v from public.visits x where x.client_id = c.id and x.created_at = c.promo_at limit 1; end if;
    select jsonb_agg(jsonb_build_object('service_id', i.service_id, 'duration_min', i.duration_min) order by i.pos) into its from public.visit_items i where i.visit_id = v;
    select array_agg(distinct x.resource_id) into st from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id join public.resources r on r.id = x.resource_id and r.kind = 'staff' where i.visit_id = v;
    key := internal.link_key('promo', c.id);
    insert into internal.outbox (kind, business_id, email, info) values ('promo', b.id, c.promo_email, internal.link_items(coalesce(its, '[]'), case when cardinality(st) = 1 then st[1] end)
      || jsonb_build_object('client_id', c.id, 'business', b.name, 'slug', b.slug, 'phone', b.phone, 'cover', b.cover, 'text', b.return_text, 'token', key));
    update public.returns set invited_at = now(), via = 'mail', queued_at = null, off_hash = internal.key_hash(key) where client_id = c.id;
    sent := sent + 1;
  end loop;
  if sent > 0 then perform internal.poke(); end if;
  return sent;
end $$;

-- p_client_id порожній = усім, хто погодився на листи
create function public.lapsed_invite(p_business_id uuid, p_client_id uuid default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare c public.clients; la timestamptz; n int; sent int;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  if (select status = 'suspended' from public.businesses where id = p_business_id) then perform internal.fail('BUSINESS_SUSPENDED'); end if;
  perform pg_advisory_xact_lock(hashtextextended('promo_mail', 0));                                       -- два натискання поспіль: друге побачить уже запрошених
  if p_client_id is not null then
    select * into c from public.clients where id = p_client_id and business_id = p_business_id;
    if c.id is null then perform internal.fail('NOT_FOUND', 'client'); end if;
    if c.promo_at is null or c.promo_email is null then perform internal.fail('NO_CONSENT'); end if;
    select last_at into la from internal.lapsed(p_business_id) where client_id = c.id;
    if la is null then perform internal.fail('NOT_LAPSED'); end if;
    if not internal.promo_ok(c, la) then perform internal.fail('INVITED_RECENTLY'); end if;
  end if;
  insert into public.returns as r (client_id, business_id, queued_at)
    select distinct on (x.promo_email) x.id, p_business_id, now() from internal.lapsed(p_business_id) l join public.clients x on x.id = l.client_id
    where (p_client_id is null or x.id = p_client_id) and internal.promo_ok(x, l.last_at) order by x.promo_email, l.last_at desc
    on conflict (client_id) do update set queued_at = coalesce(r.queued_at, now());
  get diagnostics n = row_count;
  sent := internal.promo_drain(p_business_id);
  return jsonb_build_object('sent', sent, 'later', (select count(*) from public.returns where business_id = p_business_id and queued_at is not null));
end $$;
-- Передумали: ті, кому ще не надіслали, листа не дістануть
create function public.lapsed_stop(p_business_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare n int;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  update public.returns set queued_at = null where business_id = p_business_id and queued_at is not null; get diagnostics n = row_count;
  return jsonb_build_object('n', n);
end $$;

-- sms: написали зі свого телефону; undo: насправді не написали; mute / unmute: «Не турбувати»
create function public.lapsed_mark(p_client_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare c public.clients; r public.returns;
begin
  select * into c from public.clients where id = p_client_id;
  if c.id is null or not internal.has_role(c.business_id, '{owner,admin,receptionist}') then perform internal.fail('NOT_FOUND'); end if;
  if p_kind is null or p_kind not in ('sms', 'undo', 'mute', 'unmute') then perform internal.fail('BAD_INPUT', 'kind'); end if;
  insert into public.returns (client_id, business_id) values (c.id, c.business_id) on conflict do nothing;
  select * into r from public.returns where client_id = c.id for update;
  if p_kind = 'sms' then
    if r.invited_at > now() - interval '30 days' then perform internal.fail('INVITED_RECENTLY'); end if;
    update public.returns set invited_at = now(), via = 'sms', queued_at = null where client_id = c.id;
  elsif p_kind = 'undo' then update public.returns set invited_at = null, via = null where client_id = c.id and via = 'sms';
  elsif p_kind = 'mute' then update public.returns set muted_at = now(), queued_at = null where client_id = c.id;
  else update public.returns set muted_at = null where client_id = c.id; end if;
end $$;
create function public.save_return_text(p_business_id uuid, p_text text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.config_lock(p_business_id);
  if length(btrim(p_text, E' \t\r\n')) > 300 then perform internal.fail('BAD_INPUT', 'text'); end if;
  update public.businesses set return_text = nullif(btrim(p_text, E' \t\r\n'), '') where id = p_business_id;
end $$;

-- Відписка: сторінка лише показує, від кого листи; відписує кнопка (окремий запит), а не саме відкриття посилання
create function public.get_promo(p_token text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare j jsonb;
begin
  select jsonb_build_object('business', b.name, 'slug', b.slug, 'on', c.promo_at is not null) into j from public.returns r join public.clients c on c.id = r.client_id join public.businesses b on b.id = r.business_id
    where r.off_hash = internal.key_hash(p_token);
  if j is null then perform internal.fail('NOT_FOUND'); end if;
  return j;
end $$;
create function public.stop_promo(p_token text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare c public.clients;
begin
  select x.* into c from public.returns r join public.clients x on x.id = r.client_id where r.off_hash = internal.key_hash(p_token);
  if c.id is null then perform internal.fail('NOT_FOUND'); end if;
  if c.promo_email is not null then
    -- Та сама адреса могла бути і в іншій картці цього закладу. Листи, що ще не пішли, теж прибираємо
    update public.returns r set queued_at = null from public.clients x where x.id = r.client_id and x.business_id = c.business_id and x.promo_email = c.promo_email;
    delete from internal.outbox where kind = 'promo' and business_id = c.business_id and email = c.promo_email and done_at is null;
    update public.clients set promo_at = null, promo_email = null where business_id = c.business_id and promo_email = c.promo_email;
  end if;
  return public.get_promo(p_token);
end $$;

-- Власник видалив акаунт: delete_my_account знеособлює бізнес, а тут зникає те, що додала ця міграція (і контакти в черзі листів)
create function internal.wipe_wait() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  delete from public.waitlist where business_id = new.id; delete from public.returns where business_id = new.id;
  update public.clients set promo_at = null, promo_email = null where business_id = new.id and (promo_at is not null or promo_email is not null);
  update public.businesses set return_text = null where id = new.id and return_text is not null;
  delete from internal.outbox where business_id = new.id; delete from internal.events where business_id = new.id;
  return null;
end $$;
create trigger wipe_wait after update of status on public.businesses for each row when (new.status = 'suspended' and new.status_reason = 'owner deleted account') execute function internal.wipe_wait();

do $$ declare f record; guest text[] := '{join_waitlist,get_wait,leave_waitlist,get_promo,stop_promo}'; member text[] := '{app_waitlist,save_wait,remove_wait,wait_hint,app_lapsed,lapsed_count,lapsed_invite,lapsed_stop,lapsed_mark,save_return_text}';
  inner_ text[] := '{link_key,key_hash,minus,both,wait_slots,wait_now,wait_booked,wait_blocked,link_items,put_wait,wait_by_key,promo_drain,tick_wait,lapsed,muted,promo_ok,wipe_wait}';
begin
  for f in select p.oid::regprocedure s, p.proname::text n, p.pronamespace = 'public'::regnamespace pub from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (guest || member) or p.pronamespace = 'internal'::regnamespace and p.proname = any (inner_) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    if f.pub then execute format('grant execute on function %s to authenticated, service_role', f.s); end if;
    if f.n = any (guest) then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
end $$;
