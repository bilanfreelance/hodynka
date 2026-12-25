-- Версія 1.1: аналітика (власник і адміністратор), підсумок тижня, гроші (ЛИШЕ власник).
--
-- ПРАВИЛО ДОХОДУ, одне для всіх екранів (internal.income):
--   візит, що відбувся: статус completed, або confirmed / cancel_requested, а його час уже минув → visits.total у день початку;
--   продаж абонемента чи сертифіката, якщо його не скасовано → ціна в день продажу;
--   передоплата того, хто не прийшов → visits.prepaid у день візиту.
--   Оплачене абонементом (covered) удруге не рахуємо: ці гроші вже враховано в день продажу.
--
-- Витрати, правила оплати й нарахування бачить лише власник. На цих таблицях навмисно НЕМАЄ тригера audit:
-- audit_log читає адміністратор. З тієї ж причини нічого з цього немає в app_config.

-- ---------- Таблиці ------------------------------------------------------
-- Рядок діє в місяцях [from_month, to_month). Звичайна витрата: рівно один місяць. Щомісячна: поки не зупинили (to_month null).
-- Зміна «з такого-то місяця» ділить рядок на два, тому минуле не переписується. series_id тримає частини разом.
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  series_id uuid not null,
  monthly boolean not null,
  from_month date not null check (extract(day from from_month) = 1),
  to_month date check (to_month > from_month and extract(day from to_month) = 1),
  day int not null check (day between 1 and 31),           -- 31 у короткому місяці = останній день
  amount bigint not null check (amount > 0),
  category text not null check (category in ('rent', 'materials', 'ads', 'utilities', 'taxes', 'other')),
  note text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  check (monthly or to_month = (from_month + interval '1 month')::date)
);
create index on public.expenses (business_id, from_month);
create index on public.expenses (series_id);

-- Діє найновіше правило з from_month <= місяць. 0 і 0 = «більше не нараховуємо».
create table public.pay_rules (
  business_id uuid not null references public.businesses on delete cascade,
  resource_id uuid not null,
  from_month date not null check (extract(day from from_month) = 1),
  percent int not null check (percent between 0 and 100),
  fixed bigint not null check (fixed >= 0),
  primary key (resource_id, from_month),
  foreign key (business_id, resource_id) references public.resources (business_id, id) on delete cascade
);
create index on public.pay_rules (business_id);

-- month: за який місяць це нарахування. Зарплату за грудень часто видають у січні, тому on_date окремо.
create table public.pay_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  resource_id uuid not null,
  kind text not null check (kind in ('bonus', 'fine', 'payout')),
  month date not null check (extract(day from month) = 1),
  on_date date not null,
  amount bigint not null check (amount > 0),
  note text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  foreign key (business_id, resource_id) references public.resources (business_id, id) on delete cascade
);
create index on public.pay_entries (business_id, month);

-- Коли людини не було в команді: оклад за місяці [off_from, on_from) не нараховуємо.
create table internal.staff_off (
  resource_id uuid not null references public.resources on delete cascade,
  off_from date not null,
  on_from date,
  primary key (resource_id, off_from)
);
create table internal.digests (
  business_id uuid primary key references public.businesses on delete cascade,
  week date not null                                       -- понеділок, у який підсумок уже надіслано (або нічого було казати)
);

do $$ declare t text; begin
  foreach t in array array['public.expenses', 'public.pay_rules', 'public.pay_entries', 'internal.staff_off', 'internal.digests'] loop
    execute format('alter table %s enable row level security', t);                       -- політик немає: лише функції
    execute format('revoke all on %s from public, anon, authenticated', t);
  end loop;
end $$;
insert into internal.staff_off (resource_id, off_from) select id, date_trunc('month', now())::date from public.resources where kind = 'staff' and not active;

create function internal.staff_off() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Пішов: цей місяць ще рахуємо повністю, з наступного ні. Повернувся: рахуємо з місяця повернення.
declare m date := date_trunc('month', now() at time zone internal.loc_tz(internal.main_location(new.business_id)))::date;
begin
  if new.active then
    update internal.staff_off set on_from = m where resource_id = new.id and on_from is null and off_from < m;
    delete from internal.staff_off where resource_id = new.id and on_from is null;
  else
    insert into internal.staff_off (resource_id, off_from) values (new.id, (m + interval '1 month')::date)
      on conflict (resource_id, off_from) do update set on_from = null;
  end if;
  return null;
end $$;
create trigger staff_off after update of active on public.resources for each row
  when (new.kind = 'staff' and old.active is distinct from new.active) execute function internal.staff_off();

create function internal.forget_money() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Власник видалив акаунт (delete_my_account): його фінанси зникають разом із рештою особистого
begin
  delete from public.expenses where business_id = new.id;
  delete from public.pay_entries where business_id = new.id;
  delete from public.pay_rules where business_id = new.id;
  return null;
end $$;
create trigger forget_money after update of status_reason on public.businesses for each row
  when (new.status_reason = 'owner deleted account' and old.status_reason is distinct from new.status_reason) execute function internal.forget_money();

-- ---------- Дохід --------------------------------------------------------
create function internal.happened(p_status public.visit_status, p_ends timestamptz) returns boolean language sql stable as $$
  select p_status = 'completed' or p_status in ('confirmed', 'cancel_requested') and p_ends <= now()
$$;

-- at: до якого дня належать гроші; done: коли вони стали справжніми (щоб порівнювати незавершені періоди чесно)
create function internal.income(p_business uuid, p_from timestamptz, p_to timestamptz)
returns table (at timestamptz, done timestamptz, kind text, sum bigint, visit_id uuid) language sql stable as $$
  select v.starts_at, v.ends_at, 'visit', v.total, v.id from public.visits v
    where v.business_id = p_business and v.starts_at >= p_from and v.starts_at < p_to and internal.happened(v.status, v.ends_at)
  union all
  select v.starts_at, v.starts_at, 'kept', v.prepaid, v.id from public.visits v
    where v.business_id = p_business and v.starts_at >= p_from and v.starts_at < p_to and v.status = 'no_show' and v.prepaid > 0
  union all
  select p.sold_at, p.sold_at, 'pass', p.price, null from public.passes p
    where p.business_id = p_business and p.sold_at >= p_from and p.sold_at < p_to and p.cancelled_at is null
$$;

-- Скільки насправді коштувала кожна послуга візиту: (total + covered), поділене пропорційно до цін послуг.
-- Ділимо наростаючим підсумком, тому частини завжди складаються рівно в ціле.
create function internal.item_worth(p_business uuid, p_from timestamptz, p_to timestamptz)
returns table (visit_id uuid, class_session_id uuid, at timestamptz, item_id uuid, service_id uuid, starts_at timestamptz, ends_at timestamptz, worth bigint) language sql stable as $$
  select q.id, q.class_session_id, q.at, q.item_id, q.service_id, q.starts_at, q.ends_at,
    (case when q.p > 0 then div(q.w * q.c, q.p) - div(q.w * (q.c - q.price), q.p) else div(q.w * q.rn, q.n) - div(q.w * (q.rn - 1), q.n) end)::bigint
  from (
    select v.id, v.class_session_id, v.starts_at at, i.id item_id, i.service_id, i.starts_at, i.ends_at, (v.total + v.covered)::numeric w, i.price::numeric price,
           sum(i.price) over (partition by v.id order by i.pos) c, sum(i.price) over (partition by v.id) p,
           row_number() over (partition by v.id order by i.pos) rn, count(*) over (partition by v.id) n
    from public.visits v join public.visit_items i on i.visit_id = v.id
    where v.business_id = p_business and v.starts_at >= p_from and v.starts_at < p_to and internal.happened(v.status, v.ends_at)) q
$$;

-- Те саме, поділене порівну між майстрами послуги. У групових занять майстра знає лише сесія (allocations).
create function internal.staff_worth(p_business uuid, p_from timestamptz, p_to timestamptz)
returns table (visit_id uuid, resource_id uuid, at timestamptz, starts_at timestamptz, ends_at timestamptz, worth bigint) language sql stable as $$
  with w as materialized (select * from internal.item_worth(p_business, p_from, p_to)),
  who as (
    select w.item_id, r.id, r.sort from w join public.visit_item_resources x on x.visit_item_id = w.item_id join public.resources r on r.id = x.resource_id and r.kind = 'staff'
    union
    select w.item_id, r.id, r.sort from w join public.allocations a on a.class_session_id = w.class_session_id and a.active join public.resources r on r.id = a.resource_id and r.kind = 'staff'
      where w.class_session_id is not null),
  n as (select item_id, id, row_number() over (partition by item_id order by sort, id) rn, count(*) over (partition by item_id) k from who)
  select w.visit_id, n.id, w.at, w.starts_at, w.ends_at, w.worth * n.rn / n.k - w.worth * (n.rn - 1) / n.k from w join n on n.item_id = w.item_id
$$;

create function internal.range_minutes(p tstzmultirange) returns int language sql immutable as $$
  select coalesce(round(sum(extract(epoch from upper(r) - lower(r))) / 60), 0)::int from unnest(p) r
$$;

-- Робочий час за графіком мінус відпустки й перерви, у проміжку
create function internal.work_time(p_resource uuid, p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz) returns tstzmultirange language sql stable as $$
  select case when p_to <= p_from then '{}'::tstzmultirange else
    internal.open_hours(p_resource, p_loc, p_tz, p_from, p_to) * tstzmultirange(tstzrange(p_from, p_to))
    - coalesce((select range_agg(during) from public.timeoffs where resource_id = p_resource and active and during && tstzrange(p_from, p_to)), '{}') end
$$;

-- ---------- Аналітика -----------------------------------------------------
create function public.app_stats(p_business_id uuid, p_unit text, p_date date default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Період із днем p_date. prev: попередній такий самий період; поки цей триває, у prev входить лише така сама його частина.
declare l public.locations; tz text; loc_now timestamp; d date; a date; z date; pa date; pz date; t0 timestamptz; t1 timestamptz; p0 timestamptz; pcut timestamptz; cut timestamptz;
  partial boolean; step interval; rev bigint; prev bigint; vis int; worth bigint; bars jsonb; heat jsonb; top jsonb; staff jsonb; w0 timestamptz;
begin
  perform internal.need_role(p_business_id, '{owner,admin}');
  l := internal.main_location(p_business_id); tz := internal.loc_tz(l); loc_now := now() at time zone tz; d := coalesce(p_date, loc_now::date);
  if p_unit is null or p_unit not in ('day', 'week', 'month') or d not between '2000-01-01' and loc_now::date + 400 then perform internal.fail('BAD_INPUT', 'unit/date'); end if;
  step := ('1 ' || p_unit)::interval; a := date_trunc(p_unit, d::timestamp)::date; z := (a + step)::date; pa := (a - step)::date; pz := a;
  t0 := a::timestamp at time zone tz; t1 := z::timestamp at time zone tz; p0 := pa::timestamp at time zone tz;
  partial := now() >= t0 and now() < t1; cut := least(now(), t1);
  pcut := case when partial then least(pa + (loc_now - a::timestamp), pz::timestamp) at time zone tz else t0 end;

  select coalesce(sum(sum), 0), count(*) filter (where kind = 'visit') into rev, vis from internal.income(p_business_id, t0, t1);
  select coalesce(sum(sum), 0) into prev from internal.income(p_business_id, p0, t0) where not partial or done <= pcut;
  select coalesce(jsonb_object_agg(k, s), '{}') into bars from (
    select case p_unit when 'day' then extract(hour from at at time zone tz)::int else ((at at time zone tz)::date - a) end k, sum(sum) s
    from internal.income(p_business_id, t0, t1) group by 1 having sum(sum) > 0) q;

  -- Коли записуються: вісім повних тижнів до цієї миті, разом із тими, хто потім не прийшов
  w0 := (loc_now::date - 56)::timestamp at time zone tz;
  with h as materialized (
    select extract(isodow from v.starts_at at time zone tz)::int wd, extract(hour from v.starts_at at time zone tz)::int h, count(*)::int n
    from public.visits v where v.business_id = p_business_id and v.starts_at >= w0 and v.starts_at < now() and v.status not in ('cancelled', 'waitlisted') group by 1, 2)
  select coalesce(jsonb_agg(jsonb_build_array(h.wd, h.h, h.n) order by h.wd, h.h), '[]'), (select jsonb_build_object('wd', x.wd, 'h', x.h, 'n', x.n) from h x order by x.n desc, x.wd, x.h limit 1) into heat, top from h;

  with busy as materialized (
    select s.resource_id, range_agg(tstzrange(s.starts_at, s.ends_at)) * tstzmultirange(tstzrange(t0, greatest(cut, t0))) r
    from internal.staff_worth(p_business_id, t0, t1) s where s.ends_at > s.starts_at group by 1),
  t as materialized (
    select r.id, r.name, r.photo, r.active, r.sort, coalesce(b.r, '{}'::tstzmultirange) b,
           case when r.active then internal.work_time(r.id, coalesce(r.location_id, l.id), tz, t0, cut) else '{}'::tstzmultirange end w
    from public.resources r left join busy b on b.resource_id = r.id where r.business_id = p_business_id and r.kind = 'staff' and (r.active or b.resource_id is not null)),
  -- вийшов поза графіком: цей час теж робочий, тому більше за 100% не буває
  m as (select t.*, internal.range_minutes(t.b) busy, internal.range_minutes(t.w + t.b) work from t)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'photo', photo, 'active', active, 'busy_min', busy, 'work_min', work,
           'percent', case when work > 0 then round(busy * 100.0 / work)::int end) order by sort, name, id), '[]') into staff from m;

  return jsonb_build_object('unit', p_unit, 'from', a, 'to', z - 1, 'today', loc_now::date, 'partial', partial, 'revenue', rev, 'prev', prev, 'prev_from', pa, 'visits', vis, 'bars', bars,
    'passes', (select coalesce(sum(sum), 0) from internal.income(p_business_id, t0, t1) where kind = 'pass'),
    'avg', case when vis > 0 then (select round(sum(v.total + v.covered)::numeric / vis)::bigint from public.visits v
        where v.business_id = p_business_id and v.starts_at >= t0 and v.starts_at < t1 and internal.happened(v.status, v.ends_at)) end,
    'new_clients', (select count(*) from (select distinct v.client_id from public.visits v where v.business_id = p_business_id and v.starts_at >= t0 and v.starts_at < t1 and internal.happened(v.status, v.ends_at)) c
        where not exists (select from public.visits o where o.client_id = c.client_id and o.business_id = p_business_id and o.starts_at < t0 and internal.happened(o.status, o.ends_at))),
    'no_shows', (select count(*) from public.visits v where v.business_id = p_business_id and v.starts_at >= t0 and v.starts_at < t1 and v.status = 'no_show'),
    'cancelled', (select count(*) from public.visits v where v.business_id = p_business_id and v.starts_at >= t0 and v.starts_at < t1 and v.status = 'cancelled'),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', q.service_id, 'name', s.name, 'count', q.n, 'sum', q.sum) order by q.n desc, q.sum desc, s.name), '[]')
        from (select service_id, count(*) n, sum(i.worth) sum from internal.item_worth(p_business_id, t0, t1) i group by 1 order by 2 desc, 3 desc, 1 limit 5) q join public.services s on s.id = q.service_id),
    'staff', staff, 'heat', heat, 'best', top,
    'any', exists (select from public.visits v where v.business_id = p_business_id and internal.happened(v.status, v.ends_at)) or exists (select from public.passes where business_id = p_business_id and cancelled_at is null));
end $$;

-- ---------- Підсумок тижня -------------------------------------------------
create function internal.plural(n bigint, one text, few text, many text) returns text language sql immutable as $$
  select case when n % 10 = 1 and n % 100 <> 11 then one when n % 10 between 2 and 4 and n % 100 not between 12 and 14 then few else many end
$$;
create function internal.money(n bigint, p_currency text) returns text language sql immutable as $$
  select replace(btrim(to_char(n, 'FM999,999,999,999,999')), ',', chr(160)) || chr(160) || case p_currency when 'UAH' then '₴' when 'PLN' then 'zł' when 'EUR' then '€' when 'USD' then '$' else p_currency end
$$;
-- «На 12% більше, ніж тижнем раніше»; null, якщо порівняти ні з чим
create function internal.versus(p_now bigint, p_was bigint, p_than text) returns text language sql immutable as $$
  select case when p_was <= 0 or p_now <= 0 then null
    when round(p_now * 100.0 / p_was) = 100 then 'Стільки ж, як ' || p_than
    when p_now >= p_was * 3 then (select format('У %s %s більше, ніж %s', x, internal.plural(x, 'раз', 'рази', 'разів'), p_than) from (select round(p_now::numeric / p_was)::bigint x) q)
    when p_now > p_was then format('На %s%% більше, ніж %s', round(p_now * 100.0 / p_was) - 100, p_than)
    else format('На %s%% менше, ніж %s', least(99, 100 - round(p_now * 100.0 / p_was)), p_than) end
$$;

create function internal.tick_digest() returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Понеділок від 09:00 за місцевим часом. Якщо того дня не вийшло, то до 21:00 вівторка; пізніше це вже не новина.
-- Рядок у digests ставимо першим: два одночасні запуски не надішлють двічі.
declare b record; mon date; t0 timestamptz; p0 timestamptz; t1 timestamptz; n int; rev bigint; prev bigint; top text;
begin
  if extract(isodow from now() at time zone 'UTC') not in (7, 1, 2, 3) then return; end if;
  for b in
    select * from (
      select x.id, x.currency, internal.loc_tz(internal.main_location(x.id)) tz from public.businesses x where x.digest_on and x.status <> 'suspended'
        and not exists (select from internal.digests g where g.business_id = x.id and g.week > (now() at time zone 'UTC')::date - 4)) q
    cross join lateral (select now() at time zone q.tz n) c
    where extract(isodow from c.n) in (1, 2) and extract(hour from c.n) between 9 and 20 limit 200 loop
    begin
      mon := date_trunc('week', now() at time zone b.tz)::date;
      insert into internal.digests (business_id, week) values (b.id, mon) on conflict (business_id) do update set week = excluded.week where digests.week < excluded.week;
      continue when not found;
      t1 := mon::timestamp at time zone b.tz; t0 := (mon - 7)::timestamp at time zone b.tz; p0 := (mon - 14)::timestamp at time zone b.tz;
      select count(*) filter (where kind = 'visit'), coalesce(sum(sum), 0) into n, rev from internal.income(b.id, t0, t1);
      continue when n = 0;
      select coalesce(sum(sum), 0) into prev from internal.income(b.id, p0, t0);
      select s.name into top from internal.item_worth(b.id, t0, t1) i join public.services s on s.id = i.service_id group by s.id, s.name order by count(*) desc, sum(i.worth) desc, s.name limit 1;
      perform internal.tell(b.id, true, 'chart', format('Минулого тижня %s %s', n, internal.plural(n, 'запис', 'записи', 'записів')) || case when rev > 0 then ', ' || internal.money(rev, b.currency) else '' end,
        concat_ws('. ', internal.versus(rev, prev, 'тижнем раніше'), 'Найпопулярніше: ' || top), 'stats');
    exception when others then raise warning 'tick_digest %: %', b.id, sqlerrm;
    end;
  end loop;
end $$;

-- ---------- Гроші: лише власник --------------------------------------------
create function internal.money_lock(p_business uuid) returns date language plpgsql as $$
-- Права, черга змін (подвійне натискання, два телефони) і поточний місяць бізнесу
begin
  perform internal.need_role(p_business, '{owner}');
  perform 1 from public.businesses where id = p_business for no key update;
  return date_trunc('month', now() at time zone internal.loc_tz(internal.main_location(p_business)))::date;
end $$;

create function internal.jdate(p jsonb, k text, p_lo date, p_hi date) returns date language plpgsql immutable as $$
declare d date;
begin
  if jsonb_typeof(p -> k) is distinct from 'string' or p ->> k !~ '^\d{4}-\d{2}-\d{2}$' then perform internal.fail('BAD_INPUT', k); end if;
  d := (p ->> k)::date;
  if d not between p_lo and p_hi then perform internal.fail('BAD_INPUT', format('%s: %s..%s', k, p_lo, p_hi)); end if;
  return d;
exception when datetime_field_overflow or invalid_datetime_format then perform internal.fail('BAD_INPUT', k);
end $$;

-- Нарахування за місяцями [m0, m1]
create function internal.pay_months(p_business uuid, p_tz text, m0 date, m1 date)
returns table (month date, resource_id uuid, visits int, base bigint, ruled boolean, rule_from date, percent int, rate bigint, share bigint, fixed bigint, bonus bigint, fine bigint, paid bigint) language sql stable as $$
  with w as materialized (
    select date_trunc('month', s.at at time zone p_tz)::date m, s.resource_id r, count(distinct s.visit_id)::int visits, sum(s.worth)::bigint base
    from internal.staff_worth(p_business, m0::timestamp at time zone p_tz, (m1 + interval '1 month') at time zone p_tz) s group by 1, 2),
  e as materialized (
    select x.month m, x.resource_id r, coalesce(sum(amount) filter (where kind = 'bonus'), 0)::bigint bonus, coalesce(sum(amount) filter (where kind = 'fine'), 0)::bigint fine, coalesce(sum(amount) filter (where kind = 'payout'), 0)::bigint paid
    from public.pay_entries x where x.business_id = p_business and x.month between m0 and m1 group by 1, 2)
  select g.m, r.id, coalesce(w.visits, 0), coalesce(w.base, 0), coalesce(u.percent + u.fixed, 0) > 0, u.from_month, coalesce(u.percent, 0), coalesce(u.fixed, 0),
    coalesce(round(w.base * u.percent / 100.0), 0)::bigint,
    case when exists (select from internal.staff_off o where o.resource_id = r.id and o.off_from <= g.m and (o.on_from is null or g.m < o.on_from)) then 0 else coalesce(u.fixed, 0) end,
    coalesce(e.bonus, 0), coalesce(e.fine, 0), coalesce(e.paid, 0)
  from (select x::date m from generate_series(m0::timestamp, m1::timestamp, interval '1 month') x) g
  cross join (select id from public.resources where business_id = p_business and kind = 'staff') r
  left join lateral (select * from public.pay_rules p where p.resource_id = r.id and p.from_month <= g.m order by p.from_month desc limit 1) u on true
  left join w on w.m = g.m and w.r = r.id left join e on e.m = g.m and e.r = r.id
$$;

create function public.app_money(p_business_id uuid, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare tz text; cur date; m date; h0 date; h1 date; hist jsonb; staff jsonb; me jsonb;
begin
  perform internal.need_role(p_business_id, '{owner}');
  tz := internal.loc_tz(internal.main_location(p_business_id)); cur := date_trunc('month', now() at time zone tz)::date; m := coalesce(date_trunc('month', p_month::timestamp)::date, cur);
  if m not between '2000-01-01' and cur then perform internal.fail('BAD_INPUT', 'month'); end if;
  -- шість місяців графіка стоять на місці, поки гортаєш у їхніх межах
  h1 := case when m >= cur - interval '5 months' then cur else m end; h0 := (h1 - interval '5 months')::date;
  with pay as materialized (select * from internal.pay_months(p_business_id, tz, h0, h1)),
  inc as materialized (select date_trunc('month', at at time zone tz)::date mm, kind, sum(sum)::bigint s from internal.income(p_business_id, h0::timestamp at time zone tz, (h1 + interval '1 month') at time zone tz) group by 1, 2),
  g as (select x::date mm from generate_series(h0::timestamp, h1::timestamp, interval '1 month') x),
  t as (select g.mm, coalesce((select sum(s) from inc where inc.mm = g.mm), 0) rev,
          coalesce((select sum(e.amount) from public.expenses e where e.business_id = p_business_id and e.from_month <= g.mm and (e.to_month is null or g.mm < e.to_month)), 0) exp,
          coalesce((select sum(p.share + p.fixed + p.bonus - p.fine) from pay p where p.month = g.mm), 0) pay from g)
  select (select jsonb_agg(jsonb_build_object('month', mm, 'revenue', rev, 'expenses', exp, 'pay', pay, 'profit', rev - exp - pay) order by mm) from t),
    (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'photo', r.photo, 'active', r.active, 'ruled', p.ruled, 'visits', p.visits, 'base', p.base, 'percent', p.percent, 'rate', p.rate, 'rule_from', p.rule_from,
        'share', p.share, 'fixed', p.fixed, 'bonus', p.bonus, 'fine', p.fine, 'due', p.share + p.fixed + p.bonus - p.fine, 'paid', p.paid, 'left', p.share + p.fixed + p.bonus - p.fine - p.paid,
        'next', (select jsonb_build_object('from', x.from_month, 'percent', x.percent, 'fixed', x.fixed) from public.pay_rules x where x.resource_id = r.id and x.from_month > m order by x.from_month limit 1),
        -- now: правило поточного місяця, plan: що вже заплановано далі. Їх править екран, навіть коли дивишся минуле
        'now', (select jsonb_build_object('from', x.from_month, 'percent', x.percent, 'fixed', x.fixed) from public.pay_rules x where x.resource_id = r.id and x.from_month <= cur order by x.from_month desc limit 1),
        'plan', (select jsonb_build_object('from', x.from_month, 'percent', x.percent, 'fixed', x.fixed) from public.pay_rules x where x.resource_id = r.id and x.from_month > cur order by x.from_month limit 1),
        'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'amount', e.amount, 'date', e.on_date, 'note', e.note) order by e.on_date desc, e.created_at desc, e.id), '[]') from public.pay_entries e where e.resource_id = r.id and e.month = m))
        order by r.active desc, r.sort, r.name, r.id), '[]')
      from pay p join public.resources r on r.id = p.resource_id where p.month = m and (r.active or p.base <> 0 or p.visits > 0 or p.fixed <> 0 or p.bonus <> 0 or p.fine <> 0 or p.paid <> 0)),
    (select jsonb_build_object('visits', coalesce(sum(s) filter (where kind = 'visit'), 0), 'passes', coalesce(sum(s) filter (where kind = 'pass'), 0), 'kept', coalesce(sum(s) filter (where kind = 'kept'), 0)) from inc where mm = m)
    into hist, staff, me;
  return (select x - 'month' from jsonb_array_elements(hist) x where x ->> 'month' = m::text)
    || jsonb_build_object('month', m, 'current', cur, 'today', (now() at time zone tz)::date, 'income', me, 'history', hist, 'staff', staff,
      'list', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'amount', e.amount, 'category', e.category, 'note', e.note, 'monthly', e.monthly, 'from', e.from_month, 'until', case when e.monthly then (e.to_month - interval '1 month')::date end,
            'date', internal.month_day(m, e.day)) order by internal.month_day(m, e.day) desc, e.created_at desc, e.id), '[]')
          from public.expenses e where e.business_id = p_business_id and e.from_month <= m and (e.to_month is null or m < e.to_month)));
end $$;
create function internal.month_day(m date, p_day int) returns date language sql immutable as $$ select least(m + p_day - 1, (m + interval '1 month')::date - 1) $$;

-- Прибрати витрату з місяців [a, z) (z null = до кінця). Рештки лишаються на своїх місцях.
create function internal.cut_expense(p_row uuid, a date, z date) returns void language plpgsql as $$
declare e public.expenses;
begin
  select * into e from public.expenses where id = p_row;
  if z is not null and (e.to_month is null or z < e.to_month) then
    insert into public.expenses (business_id, series_id, monthly, from_month, to_month, day, amount, category, note, created_at)
      values (e.business_id, e.series_id, e.monthly, greatest(z, e.from_month), e.to_month, e.day, e.amount, e.category, e.note, e.created_at);
  end if;
  if e.from_month < a then update public.expenses set to_month = least(a, to_month) where id = e.id; else delete from public.expenses where id = e.id; end if;
end $$;

create function public.save_expense(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p: {amount, category, note, date, monthly, new_id?} нова; {id, month, scope: 'month' | 'on', …} зміна.
-- scope має значення лише для щомісячної: 'month' = тільки цей місяць, 'on' = цей і всі наступні. Минуле не змінюється ніколи.
declare cur date := internal.money_lock(p_business_id); e public.expenses; o public.expenses; m date; d date; hi date := (cur + interval '1 month')::date - 1; id_ uuid; ok text := p ->> 'scope'; x uuid; until date;
begin
  perform internal.need_object(p);
  e.amount := internal.jint(p, 'amount', 1, 999999999, null); e.category := internal.jtext(p, 'category', 20, null); e.note := internal.jtext(p, 'note', 200, null);
  e.monthly := internal.jbool(p, 'monthly', false); d := internal.jdate(p, 'date', '2000-01-01', hi); id_ := internal.juuid(p, 'id');
  if e.amount is null or e.category is null or e.category not in ('rent', 'materials', 'ads', 'utilities', 'taxes', 'other') then perform internal.fail('BAD_INPUT', 'amount/category'); end if;
  if id_ is null then
    id_ := coalesce(internal.juuid(p, 'new_id'), gen_random_uuid());                      -- повтор того самого запиту не додасть двічі
    if exists (select from public.expenses where id = id_) then
      if not exists (select from public.expenses where id = id_ and business_id = p_business_id) then perform internal.fail('BAD_INPUT', 'new_id'); end if;
      return jsonb_build_object('id', id_);
    end if;
    if (select count(*) from public.expenses where business_id = p_business_id) >= 20000 then perform internal.fail('LIMIT_REACHED', 'expenses'); end if;
    m := date_trunc('month', d::timestamp)::date;
    insert into public.expenses (id, business_id, series_id, monthly, from_month, to_month, day, amount, category, note)
      values (id_, p_business_id, id_, e.monthly, m, case when not e.monthly then m + interval '1 month' end, extract(day from d), e.amount, e.category, e.note);
    return jsonb_build_object('id', id_);
  end if;
  select * into o from public.expenses where id = id_ and business_id = p_business_id;
  if o.id is null then perform internal.fail('NOT_FOUND'); end if;
  if not o.monthly and not e.monthly then                                                 -- звичайна лишається звичайною, її можна й перенести
    m := date_trunc('month', d::timestamp)::date;
    update public.expenses set from_month = m, to_month = m + interval '1 month', day = extract(day from d), amount = e.amount, category = e.category, note = e.note where id = o.id;
    return jsonb_build_object('id', o.id);
  end if;
  m := case when o.monthly then internal.jdate(p, 'month', '2000-01-01', cur) else o.from_month end;
  if extract(day from m) <> 1 or m < o.from_month or m >= o.to_month then perform internal.fail('NOT_FOUND', 'month'); end if;
  if date_trunc('month', d::timestamp)::date <> m then perform internal.fail('BAD_INPUT', 'date'); end if;
  if o.monthly and (ok is null or ok not in ('month', 'on')) then perform internal.fail('BAD_INPUT', 'scope'); end if;
  e.day := case when d = internal.month_day(m, o.day) then o.day else extract(day from d) end;   -- 31 число в лютому показано як 28: не втрачаємо 31
  if o.monthly and ok = 'month' then
    perform internal.cut_expense(o.id, m, (m + interval '1 month')::date);
    until := m + interval '1 month'; e.monthly := false;
  else
    select case when bool_or(s.to_month is null) then null else max(s.to_month) end into until from public.expenses s where s.series_id = o.series_id and s.business_id = p_business_id and s.monthly;
    if not o.monthly then until := null; end if;                                          -- звичайну зробили щомісячною
    for x in select s.id from public.expenses s where s.series_id = o.series_id and s.business_id = p_business_id and (s.to_month is null or s.to_month > m) loop perform internal.cut_expense(x, m, null); end loop;
    e.monthly := true;
  end if;
  insert into public.expenses (business_id, series_id, monthly, from_month, to_month, day, amount, category, note, created_at)
    values (p_business_id, o.series_id, e.monthly, m, until, e.day, e.amount, e.category, e.note, o.created_at) returning id into id_;
  return jsonb_build_object('id', id_);
end $$;

create function public.delete_expense(p_business_id uuid, p_id uuid, p_month date default null, p_scope text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Щомісячна: 'month' = лише за цей місяць; 'on' = цей і всі наступні; 'after' = цей лишити, наступних не буде.
declare cur date := internal.money_lock(p_business_id); o public.expenses; a date; x uuid;
begin
  select * into o from public.expenses where id = p_id and business_id = p_business_id;
  if o.id is null then perform internal.fail('NOT_FOUND'); end if;
  if not o.monthly then delete from public.expenses where id = o.id; return jsonb_build_object('id', o.id); end if;
  if p_scope is null or p_scope not in ('month', 'on', 'after') or p_month is null or extract(day from p_month) <> 1 then perform internal.fail('BAD_INPUT', 'scope/month'); end if;
  if p_month > cur or p_month < o.from_month or p_month >= o.to_month then perform internal.fail('NOT_FOUND', 'month'); end if;
  if p_scope = 'month' then perform internal.cut_expense(o.id, p_month, (p_month + interval '1 month')::date);
  else
    a := case p_scope when 'on' then p_month else p_month + interval '1 month' end;
    for x in select s.id from public.expenses s where s.series_id = o.series_id and s.business_id = p_business_id and (s.to_month is null or s.to_month > a) loop perform internal.cut_expense(x, a, null); end loop;
  end if;
  return jsonb_build_object('id', o.id);
end $$;

create function internal.pay_staff(p_resource uuid) returns uuid language sql stable as $$ select business_id from public.resources where id = p_resource and kind = 'staff' $$;

create function public.save_pay_rule(p_resource_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p: {percent 0..100, fixed, month}; month = цей або наступний місяць. Минулі місяці завжди рахуються за своїм старим правилом.
declare b uuid := internal.pay_staff(p_resource_id); cur date := internal.money_lock(b); m date; pc int; fx bigint;
begin
  perform internal.need_object(p);
  pc := internal.jint(p, 'percent', 0, 100, null); fx := internal.jint(p, 'fixed', 0, 999999999, null); m := internal.jdate(p, 'month', cur, (cur + interval '1 month')::date);
  if pc is null or fx is null or extract(day from m) <> 1 then perform internal.fail('BAD_INPUT', 'percent/fixed/month'); end if;
  delete from public.pay_rules where resource_id = p_resource_id and from_month >= m;
  if pc + fx > 0 or exists (select from public.pay_rules where resource_id = p_resource_id) then
    insert into public.pay_rules (business_id, resource_id, from_month, percent, fixed) values (b, p_resource_id, m, pc, fx);
  end if;
  return jsonb_build_object('from', m);
end $$;

create function public.add_pay_entry(p_resource_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p: {kind: bonus | fine | payout, amount, month, date, note, new_id?}. Премія і штраф мають дату свого місяця; виплата за місяць буває й раніше, й пізніше.
declare b uuid := internal.pay_staff(p_resource_id); cur date := internal.money_lock(b); m date; d date; k text; am bigint; nt text; i uuid;
begin
  perform internal.need_object(p);
  k := internal.jtext(p, 'kind', 10, null); am := internal.jint(p, 'amount', 1, 999999999, null); nt := internal.jtext(p, 'note', 200, null);
  m := internal.jdate(p, 'month', '2000-01-01', cur); d := internal.jdate(p, 'date', '2000-01-01', (cur + interval '1 month')::date - 1); i := coalesce(internal.juuid(p, 'new_id'), gen_random_uuid());
  if k is null or k not in ('bonus', 'fine', 'payout') or am is null or extract(day from m) <> 1 or (k <> 'payout' and date_trunc('month', d::timestamp)::date <> m) then perform internal.fail('BAD_INPUT', 'kind/amount/month'); end if;
  if exists (select from public.pay_entries where id = i) then
    if not exists (select from public.pay_entries where id = i and business_id = b and resource_id = p_resource_id) then perform internal.fail('BAD_INPUT', 'new_id'); end if;
    return jsonb_build_object('id', i);
  end if;
  if (select count(*) from public.pay_entries where business_id = b and month = m) >= 5000 then perform internal.fail('LIMIT_REACHED', 'entries'); end if;
  insert into public.pay_entries (id, business_id, resource_id, kind, month, on_date, amount, note) values (i, b, p_resource_id, k, m, d, am, nt);
  return jsonb_build_object('id', i);
end $$;

create function public.delete_pay_entry(p_business_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.money_lock(p_business_id);
  delete from public.pay_entries where id = p_id and business_id = p_business_id;
  if not found then perform internal.fail('NOT_FOUND'); end if;
  return jsonb_build_object('id', p_id);
end $$;

-- ---------- Права на функції ------------------------------------------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'internal' and p.proname in ('staff_off', 'forget_money', 'happened', 'income', 'item_worth', 'staff_worth', 'range_minutes', 'work_time', 'plural', 'money', 'versus', 'tick_digest', 'money_lock', 'jdate', 'pay_months', 'month_day', 'cut_expense', 'pay_staff')
       or n.nspname = 'public' and p.proname in ('app_stats', 'app_money', 'save_expense', 'delete_expense', 'save_pay_rule', 'add_pay_entry', 'delete_pay_entry') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated, service_role', f.s); end if;
  end loop;
end $$;
