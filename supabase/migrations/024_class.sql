-- Версія 2.1, люди й розклад: групові заняття (щотижневі й курси), змінний графік «2 через 2», запис на кількох людей.
--
-- ЗАНЯТТЯ. Одне заняття = class_sessions, воно займає тренера й зал тими самими allocations, що й особисті записи, тож накладок немає в жоден бік.
-- План (class_plans) = розклад: «щовівторка о 18:00» або курс із фіксованою кількістю занять. Заняття створюються наперед (internal.class_fill), далі їх додає tick_class.
-- Людина на занятті = звичайний візит (class_seats): листи, оплата, абонементи, скасування працюють самі.
-- КУРС. Одна оплата за все: сума лежить у першому візиті, решта за 0. visits.pack = id першого візиту, pack_no = номер у курсі. Скасування першого знімає всі наступні.
-- Порядок блокувань: заняття (за id) → візити → ресурси, як у решті коду.

create table public.class_plans (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade,
  service_id uuid not null, kind text not null check (kind in ('weekly', 'course')), name text,
  days jsonb not null,                                     -- [{"d":2,"t":"18:00"}]: 1 = понеділок
  from_d date not null, until_d date,                      -- останній день включно; null = поки не зупинять
  lessons int check (lessons between 2 and 100),           -- лише курс
  capacity int not null check (capacity between 1 and 1000), price bigint check (price >= 0),
  resource_ids uuid[] not null default '{}', made_to date not null, stopped_at timestamptz, created_at timestamptz not null default clock_timestamp(),
  unique (business_id, id), foreign key (business_id, service_id) references public.services (business_id, id),
  check ((kind = 'course') = (lessons is not null and price is not null))
);
create index on public.class_plans (business_id);
alter table public.class_plans enable row level security;
revoke all on public.class_plans from public, anon, authenticated;
alter table public.class_sessions add column plan_id uuid references public.class_plans, add column no int;
create index on public.class_sessions (plan_id, starts_at);
alter table public.services add column seats int check (seats between 1 and 1000), add column min_people int check (min_people between 1 and 1000);
alter table public.visits add column pack uuid, add column pack_no int;
create index visits_pack on public.visits (pack) where pack is not null;

-- ---------- Послуга: особиста чи групова ----------------------------------
alter function public.save_service(uuid, jsonb) rename to save_service_core;
alter function public.save_service_core(uuid, jsonb) set schema internal;
revoke all on function internal.save_service_core(uuid, jsonb) from public, anon, authenticated, service_role;
create function public.save_service(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- is_class: групове; seats: місць зазвичай; min_people: від скількох людей варто проводити (лише підказка)
declare r jsonb := internal.save_service_core(p_business_id, p); s public.services; g boolean;
begin
  select * into s from public.services where id = (r ->> 'id')::uuid for no key update;
  g := internal.jbool(p, 'is_class', s.is_class);
  if g <> s.is_class and (exists (select from public.visit_items i join public.visits v on v.id = i.visit_id where i.service_id = s.id and v.status in ('confirmed', 'cancel_requested', 'waitlisted') and v.ends_at > now())
      or exists (select from public.class_sessions where service_id = s.id and status = 'active' and ends_at > now())) then perform internal.fail('CLASS_HAS_VISITS'); end if;
  if g and not exists (select from public.service_resource_requirements where service_id = s.id and kind = 'staff') then perform internal.fail('BAD_INPUT', 'class needs staff'); end if;
  update public.services set is_class = g, seats = case when g then coalesce(internal.jint(p, 'seats', 1, 1000, seats), 10) end, min_people = case when g then internal.jint(p, 'min_people', 1, 1000, min_people) end where id = s.id;
  return r;
end $$;

-- ---------- Одне заняття --------------------------------------------------
create function internal.class_items(p_service uuid, p_res uuid[]) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('service_id', p_service, 'for_class', true, 'resource_ids', to_jsonb(p_res))) $$;

-- Стати в час: s уже без власних allocations. Помилка = чому не можна
create function internal.class_place(p_session uuid, p_start timestamptz, p_res uuid[]) returns void language plpgsql as $$
declare s public.class_sessions; tz_ text; spec jsonb; ctx record; pl internal.plan; z timestamptz;
begin
  select * into s from public.class_sessions where id = p_session;
  select l.tz into tz_ from public.locations l where l.id = s.location_id; tz_ := coalesce(tz_, internal.unit_tz(s.business_id));
  spec := internal.prep_locked(s.business_id, s.location_id, internal.class_items(s.service_id, p_res), false, null, p_res);
  ctx := internal.load_ctx(internal.phys(spec), s.location_id, tz_, p_start - interval '2 days', internal.ctx_to(spec, p_start), null);
  pl := internal.plan(spec, ctx.open, ctx.busy, true, p_start);                     -- поза графіком можна: заклад сам так вирішив. Зайнято не можна
  if not pl.ok then perform internal.fail(pl.reason, internal.local(p_start, tz_)); end if;
  z := (pl.items -> 0 ->> 'end')::timestamptz;
  update public.class_sessions set starts_at = p_start, ends_at = z, version = version + 1 where id = s.id;
  perform internal.store_allocs(s.business_id, spec, pl, null, s.id);
end $$;

create function internal.class_new(p_plan public.class_plans, p_start timestamptz, p_no int) returns uuid language plpgsql as $$
declare s uuid := gen_random_uuid();
begin
  insert into public.class_sessions (id, business_id, location_id, service_id, starts_at, ends_at, capacity, plan_id, no)
    values (s, p_plan.business_id, (internal.main_location(p_plan.business_id)).id, p_plan.service_id, p_start, p_start + interval '1 minute', p_plan.capacity, p_plan.id, p_no);
  perform internal.class_place(s, p_start, p_plan.resource_ids);
  return s;
end $$;

-- Створити заняття плану до p_to. Повертає, що не стало: [{local_start, reason}]
create function internal.class_fill(p_plan uuid, p_to date) returns jsonb language plpgsql as $$
declare k public.class_plans; tz_ text; r record; bad jsonb := '[]'; n int; st timestamptz;
begin
  select * into k from public.class_plans where id = p_plan for no key update;
  tz_ := internal.unit_tz(k.business_id); select count(*) into n from public.class_sessions where plan_id = k.id;
  for r in select g::date d, e ->> 't' t from generate_series(k.made_to, p_to, interval '1 day') g cross join jsonb_array_elements(k.days) e
           where (e ->> 'd')::int = extract(isodow from g) and (k.until_d is null or g::date <= k.until_d) order by g, e ->> 't' loop
    exit when k.kind = 'course' and n >= k.lessons;
    st := (r.d + r.t::time) at time zone tz_;
    continue when st <= now() and k.kind = 'weekly';
    begin
      perform internal.class_new(k, st, n + 1); n := n + 1;
    exception when raise_exception then
      if sqlerrm not in ('SLOT_TAKEN', 'OUTSIDE_HOURS') then raise; end if;
      bad := bad || jsonb_build_object('local_start', internal.local(st, tz_), 'reason', sqlerrm); n := n + (k.kind = 'course')::int;
    end;
  end loop;
  update public.class_plans set made_to = greatest(made_to, p_to + 1) where id = k.id;
  return bad;
end $$;
create function internal.class_horizon(p_business uuid) returns date language sql stable as $$
  select current_date + greatest(56, least(max_advance_days, 120)) + 1 from public.businesses where id = p_business $$;

create function internal.class_days(p jsonb) returns jsonb language plpgsql immutable as $$
declare e jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) not between 1 and 21 then perform internal.fail('BAD_INPUT', 'days'); end if;
  for e in select x from jsonb_array_elements(p) x loop
    perform internal.only_keys(e, '{d,t}', 'days');
    if internal.jint(e, 'd', 1, 7, null) is null or internal.jtime(e, 't', null) is null then perform internal.fail('BAD_INPUT', 'days'); end if;
  end loop;
  return (select jsonb_agg(x order by x -> 'd', x ->> 't') from (select distinct x from jsonb_array_elements(p) x) q);
end $$;

create function public.save_class_plan(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Нове в розкладі: {service_id, kind:'weekly'|'once'|'course', days:[{d,t}], from, until?, lessons?, price?, name?, capacity?, staff_id?, room_id?, dry?}.
-- once: одне заняття (from + days[0].t). dry: лише перевірити. Відповідь: {id, made, conflicts:[{local_start, reason}]}.
-- Щотижневе створюється й тоді, коли якісь дати зайняті (їх пропущено). Курс лише цілком: інакше CLASS_CONFLICT
declare k public.class_plans; svc public.services; bad jsonb; knd text; d0 date; n int; res jsonb; x uuid; tz_ text := internal.unit_tz(p_business_id);
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}'); perform internal.need_object(p);
  perform pg_advisory_xact_lock(hashtextextended('class/' || p_business_id, 0));
  select * into svc from public.services where id = internal.juuid(p, 'service_id') and business_id = p_business_id and is_class and active;
  if svc.id is null then perform internal.fail('UNKNOWN_SERVICE'); end if;
  knd := internal.jtext(p, 'kind', 10, 'weekly'); d0 := internal.jdate(p, 'from', '2020-01-01', '2100-01-01');
  if knd not in ('weekly', 'once', 'course') or d0 is null then perform internal.fail('BAD_INPUT', 'kind/from'); end if;
  if d0 < (now() at time zone tz_)::date then perform internal.fail('PAST_DATE'); end if;
  if (select count(*) from public.class_plans where business_id = p_business_id and stopped_at is null) >= 200 then perform internal.fail('LIMIT_REACHED', 'plans'); end if;
  k.id := coalesce(internal.juuid(p, 'new_id'), gen_random_uuid());
  if exists (select from public.class_plans where id = k.id) then return jsonb_build_object('id', k.id, 'made', (select count(*) from public.class_sessions where plan_id = k.id), 'conflicts', '[]'::jsonb); end if;   -- повторне натискання
  k.business_id := p_business_id; k.service_id := svc.id; k.kind := case knd when 'course' then 'course' else 'weekly' end; k.name := internal.jtext(p, 'name', 80, null);
  k.days := internal.class_days(p -> 'days'); k.from_d := d0; k.until_d := case when coalesce(p -> 'until', 'null') <> 'null' then internal.jdate(p, 'until', '2020-01-01', '2100-01-01') end; k.capacity := coalesce(internal.jint(p, 'capacity', 1, 1000, svc.seats), 10); k.made_to := d0; k.created_at := clock_timestamp();
  if knd = 'once' then k.days := jsonb_build_array(jsonb_build_object('d', extract(isodow from d0)::int, 't', k.days -> 0 -> 't')); k.until_d := d0; end if;
  if k.until_d < d0 then perform internal.fail('BAD_INPUT', 'until'); end if;
  if knd = 'course' then
    k.lessons := internal.jint(p, 'lessons', 2, 100, null); k.price := internal.jint(p, 'price', 0, 100000000, null); k.until_d := null;
    if k.lessons is null or k.price is null then perform internal.fail('BAD_INPUT', 'lessons/price'); end if;
  end if;
  foreach x in array array[internal.juuid(p, 'staff_id'), internal.juuid(p, 'room_id')] loop
    if x is not null then
      if not exists (select from public.resources where id = x and business_id = p_business_id and active) then perform internal.fail('UNKNOWN_RESOURCE'); end if;
      k.resource_ids := coalesce(k.resource_ids, '{}') || x;
    end if;
  end loop;
  k.resource_ids := coalesce(k.resource_ids, '{}');
  begin
    insert into public.class_plans select k.*;
    bad := internal.class_fill(k.id, case when knd = 'course' then d0 + 7 * k.lessons + 7 when knd = 'once' then d0 else internal.class_horizon(p_business_id) end);
    select count(*) into n from public.class_sessions where plan_id = k.id;
    if knd = 'course' and jsonb_array_length(bad) = 0 and n < k.lessons then perform internal.fail('BAD_INPUT', 'lessons'); end if;
    if n = 0 and jsonb_array_length(bad) = 0 then perform internal.fail('PAST_DATE'); end if;
    res := jsonb_build_object('id', k.id, 'made', n, 'conflicts', bad);
    if internal.jbool(p, 'dry', false) or knd <> 'weekly' and jsonb_array_length(bad) > 0 or n = 0 then raise exception using errcode = 'HD001'; end if;
  exception when sqlstate 'HD001' then                                                -- лише перевірка або не стало: нічого не лишаємо
    if not internal.jbool(p, 'dry', false) then perform internal.fail('CLASS_CONFLICT', bad::text); end if;
  end;
  return res;
end $$;

-- Заняття, яких стосується дія: одне або воно й усі наступні того самого плану. Уже заблоковані, за id
create function internal.class_scope(p_session uuid, p_scope text) returns public.class_sessions language plpgsql as $$
declare s public.class_sessions;
begin
  select * into s from public.class_sessions where id = p_session;
  if s.id is null or not internal.has_role(s.business_id, '{owner,admin,receptionist}') then perform internal.fail('NOT_FOUND'); end if;
  if p_scope is null or p_scope not in ('one', 'next') then perform internal.fail('BAD_INPUT', 'scope'); end if;
  perform pg_advisory_xact_lock(hashtextextended('class/' || s.business_id, 0));
  perform 1 from public.class_sessions x where x.id = s.id or p_scope = 'next' and s.plan_id is not null and x.plan_id = s.plan_id and x.starts_at >= s.starts_at order by x.id for no key update;
  select * into s from public.class_sessions where id = p_session;
  if s.status <> 'active' or s.ends_at <= now() then perform internal.fail('SESSION_CLOSED'); end if;
  return s;
end $$;

create function public.class_change(p_session_id uuid, p jsonb, p_scope text default 'one') returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- {start?: '2027-01-05T18:00', capacity?, staff_id?, room_id?}. next: те саме для всіх наступних у розкладі (час зсувається на стільки ж).
-- Усе або нічого. Хто записаний, лишається записаним і дістає лист про новий час
declare s public.class_sessions := internal.class_scope(p_session_id, p_scope); tz_ text := internal.unit_tz(s.business_id); st timestamp; was timestamp; dd int; r record; ids uuid[]; old uuid[]; keep uuid[]; nres uuid[]; cap int; x uuid; nst timestamptz; had jsonb; k text;
begin
  perform internal.need_object(p); perform internal.only_keys(p, '{start,capacity,staff_id,room_id}', 'p');
  was := s.starts_at at time zone tz_; k := internal.jtext(p, 'start', 16, null);
  if k is not null then
    if k !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d$' then perform internal.fail('BAD_INPUT', 'start'); end if;
    begin st := k::timestamp; exception when others then perform internal.fail('BAD_INPUT', 'start'); end;
  end if;
  st := coalesce(st, was); dd := st::date - was::date; cap := internal.jint(p, 'capacity', 1, 1000, null);
  if st <> was and st at time zone tz_ <= now() then perform internal.fail('PAST_DATE'); end if;
  if p_scope = 'next' and abs(dd) > 6 then perform internal.fail('BAD_INPUT', 'start: week'); end if;       -- розклад тижневий: далі, ніж на 6 днів, переносять саме заняття
  select array_agg(q.id order by q.starts_at) into ids from public.class_sessions q where q.id = s.id or p_scope = 'next' and q.plan_id = s.plan_id and q.starts_at > s.starts_at and q.status = 'active'
    and extract(isodow from q.starts_at at time zone tz_) = extract(isodow from was) and (q.starts_at at time zone tz_)::time = was::time;
  if cap is not null then
    if exists (select from public.class_sessions where id = any (ids) and seats_taken > cap) then perform internal.fail('CLASS_SEATS', (select max(seats_taken) from public.class_sessions where id = any (ids))::text); end if;
    update public.class_sessions set capacity = cap, version = version + 1 where id = any (ids);
  end if;
  if st <> was or p ? 'staff_id' or p ? 'room_id' then
    select coalesce(array_agg(distinct resource_id), '{}') into old from public.allocations where class_session_id = any (ids) and active;
    perform internal.lock_resources(old || array_remove(array[internal.juuid(p, 'staff_id'), internal.juuid(p, 'room_id')], null));
    select coalesce(jsonb_object_agg(q.id, q.r), '{}') into had from (select a.class_session_id id, jsonb_agg(distinct a.resource_id) r from public.allocations a where a.class_session_id = any (ids) and a.active group by 1) q;
    update public.allocations set active = false where class_session_id = any (ids) and active;
    foreach x in array ids loop
      select coalesce(array_agg(q.id), '{}') into nres from public.resources q where coalesce(had -> x::text, '[]') ? q.id::text and not (q.kind = 'staff' and p ? 'staff_id') and not (q.kind <> 'staff' and p ? 'room_id');
      nres := nres || array_remove(array[internal.juuid(p, 'staff_id'), internal.juuid(p, 'room_id')], null);
      select (((q.starts_at at time zone tz_)::date + dd) + st::time) at time zone tz_ into nst from public.class_sessions q where q.id = x;
      perform internal.class_place(x, nst, nres);
    end loop;
    perform internal.refill_blocks(old);
    update public.visits v set starts_at = q.starts_at, ends_at = q.ends_at, version = v.version + 1, updated_at = now() from public.class_sessions q where q.id = v.class_session_id and q.id = any (ids) and v.status in ('confirmed', 'waitlisted', 'cancel_requested') and v.starts_at <> q.starts_at;
    update public.visit_items i set starts_at = v.starts_at, ends_at = v.ends_at from public.visits v where v.id = i.visit_id and v.class_session_id = any (ids) and i.starts_at <> v.starts_at;
  end if;
  if p_scope = 'next' and s.plan_id is not null then
    select array_agg(q.id) into keep from public.resources q join public.class_plans c on c.id = s.plan_id where q.id = any (c.resource_ids) and not (q.kind = 'staff' and p ? 'staff_id') and not (q.kind <> 'staff' and p ? 'room_id');
    update public.class_plans c set capacity = coalesce(cap, c.capacity), resource_ids = coalesce(keep, '{}') || array_remove(array[internal.juuid(p, 'staff_id'), internal.juuid(p, 'room_id')], null),
      days = (select jsonb_agg(distinct case when (e ->> 'd')::int = extract(isodow from was) and (e ->> 't')::time = was::time then jsonb_build_object('d', extract(isodow from st)::int, 't', internal.hm(st::time)) else e end) from jsonb_array_elements(c.days) e) where c.id = s.plan_id;
  end if;
  if cap is not null then foreach x in array ids loop perform internal.promote_waitlist(x); end loop; end if;
  return jsonb_build_object('changed', cardinality(ids));
end $$;

create function public.class_cancel(p_session_id uuid, p_scope text default 'one', p_reason text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Усім записаним іде лист. Абонементні відвідування повертаються самі. Курс: лише весь (next), бо люди заплатили за всі заняття; одне заняття курсу переносять
declare s public.class_sessions := internal.class_scope(p_session_id, p_scope); k public.class_plans; x uuid; r jsonb := '[]'; n int := 0;
begin
  select * into k from public.class_plans where id = s.plan_id;
  if k.kind = 'course' and p_scope = 'one' then perform internal.fail('COURSE_MOVE'); end if;
  if p_scope = 'next' and k.id is not null then
    update public.class_plans set until_d = greatest((s.starts_at at time zone internal.unit_tz(s.business_id))::date - 1, from_d), stopped_at = now() where id = k.id;
  end if;
  for x in select id from public.class_sessions where (id = s.id or p_scope = 'next' and plan_id = s.plan_id and starts_at >= s.starts_at) and status = 'active' order by starts_at loop
    if k.kind = 'course' and n > 0 then delete from internal.mail where visit_id in (select id from public.visits where class_session_id = x); end if;    -- про курс один лист, а не вісім
    r := r || (public.cancel_class_session(x, p_reason) -> 'affected_visits'); n := n + 1;
  end loop;
  return jsonb_build_object('cancelled', n, 'affected_visits', r);
end $$;

-- ---------- Люди на занятті ------------------------------------------------
-- Хто став із черги на місце, дістає «Ви записані»
select internal.patch('internal.promote_waitlist(uuid)', $p$r := r || w.visit_id;$p$, $p$r := r || w.visit_id; insert into internal.outbox (kind, visit_id) select 'confirm', m.visit_id from internal.mail m where m.visit_id = w.visit_id;$p$);

alter function public.book_class_seat(uuid, uuid, jsonb, text, int, boolean) rename to seat_core;
alter function public.seat_core(uuid, uuid, jsonb, text, int, boolean) set schema internal;
revoke all on function internal.seat_core(uuid, uuid, jsonb, text, int, boolean) from public, anon, authenticated, service_role;
select internal.patch('internal.seat_core(uuid,uuid,jsonb,text,integer,boolean)', $p$staff boolean := internal.has_role(p_business_id, '{owner,admin,receptionist}');$p$, $p$staff boolean := internal.class_staff(p_business_id, p_session_id);$p$);
-- Тренер веде список свого заняття сам. Сторінка запису, відкрита власником, поводиться як у гостя
create function internal.class_staff(p_business uuid, p_session uuid) returns boolean language sql stable as $$
  select not internal.from_client(p_business) and (internal.has_role(p_business, '{owner,admin,receptionist}') or internal.has_role(p_business, '{staff}') and internal.is_my_session(p_session)) $$;
create function public.book_class_seat(p_business_id uuid, p_session_id uuid, p_client jsonb, p_idempotency_key text, p_seats int default 1, p_join_waitlist boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare st boolean := internal.class_staff(p_business_id, p_session_id); r jsonb;
begin
  if exists (select from public.class_sessions s join public.class_plans k on k.id = s.plan_id where s.id = p_session_id and k.kind = 'course') and not st then perform internal.fail('USE_COURSE'); end if;
  r := internal.seat_core(p_business_id, p_session_id, p_client, p_idempotency_key, p_seats, p_join_waitlist);
  return case when st then internal.after_staff(r, p_client) else internal.after_booking(r, p_client) end;
end $$;

create function public.book_course(p_business_id uuid, p_plan_id uuid, p_client jsonb, p_idempotency_key text, p_seats int default 1, p_expected_total bigint default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Місце на всіх заняттях, що лишилися. Почався курс: ціна за ту частину, яка попереду
declare k public.class_plans; b public.businesses; st boolean; prev jsonb; r jsonb; x record; first uuid; n int := 0; left_ int; tot bigint; i int := 0; c jsonb;
begin
  select * into k from public.class_plans where id = p_plan_id and business_id = p_business_id and kind = 'course' and stopped_at is null;
  if k.id is null then perform internal.fail('NOT_FOUND', 'course'); end if;
  st := not internal.from_client(p_business_id) and internal.has_role(p_business_id, '{owner,admin,receptionist}');
  if p_idempotency_key is null or length(p_idempotency_key) < 16 then perform internal.fail('BAD_INPUT', 'idempotency_key'); end if;
  perform pg_advisory_xact_lock(hashtextextended('course/' || k.id, 0));
  -- повтор того самого запиту
  select v.id into first from public.visits v join public.visit_tokens t on t.visit_id = v.id where v.pack = v.id and v.business_id = k.business_id and v.class_session_id in (select id from public.class_sessions where plan_id = k.id)
    and t.token_hash = sha256(convert_to(internal.token(v.id, p_idempotency_key || '/1'), 'UTF8')) limit 1;
  if first is not null then return internal.visit_json(first) || jsonb_build_object('manage_token', internal.token(first, p_idempotency_key || '/1')); end if;
  perform 1 from public.class_sessions where plan_id = k.id and status = 'active' and starts_at > now() order by id for no key update;
  select count(*) into left_ from public.class_sessions where plan_id = k.id and status = 'active' and starts_at > now();
  if left_ = 0 then perform internal.fail('SESSION_CLOSED'); end if;
  if p_seats is null or p_seats not between 1 and 20 then perform internal.fail('BAD_INPUT', 'seats'); end if;
  if exists (select from public.class_sessions where plan_id = k.id and status = 'active' and starts_at > now() and capacity - seats_taken < p_seats) then perform internal.fail('CLASS_FULL'); end if;
  tot := internal.course_price(k, left_) * p_seats;
  if p_expected_total is not null and p_expected_total <> tot then perform internal.fail('PRICE_CHANGED', tot::text); end if;
  perform set_config('hodynka.course', tot::text, true); c := p_client;
  for x in select id from public.class_sessions where plan_id = k.id and status = 'active' and starts_at > now() order by starts_at loop
    i := i + 1;
    r := internal.seat_core(p_business_id, x.id, c, p_idempotency_key || '/' || i, p_seats, false);
    if first is null then
      first := (r ->> 'visit_id')::uuid; prev := r;
      -- далі той самий клієнт, навіть якщо поруч інші з таким імʼям
    end if;
    update public.visits set pack = first where id = (r ->> 'visit_id')::uuid;
    if i > 1 and p_client ->> 'email' is not null then insert into internal.mail (visit_id, email, manage) values ((r ->> 'visit_id')::uuid, lower(btrim(p_client ->> 'email')), r ->> 'manage_token') on conflict do nothing; end if;
  end loop;
  perform set_config('hodynka.course', '', true);
  r := prev || internal.visit_json(first);
  return case when st then internal.after_staff(r, p_client) else internal.after_booking(r, p_client) end;
end $$;
create function internal.course_price(k public.class_plans, p_left int) returns bigint language sql immutable as $$ select round(k.price * least(p_left, k.lessons)::numeric / k.lessons)::bigint $$;

-- Візити курсу: перший несе всю суму, решта нуль. Номер потрібен і межам проти спаму (один курс = один запис)
create function internal.course_visit() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare t text := coalesce(current_setting('hodynka.course', true), '');
begin
  if t = '' or new.class_session_id is null then return new; end if;
  if t = 'rest' then new.total := 0; new.discount := 0; new.discount_rate := null; new.pack_no := 2;
  else new.total := t::bigint; new.pack_no := 1; perform set_config('hodynka.course', 'rest', true); end if;
  return new;
end $$;
create trigger a_course_visit before insert on public.visits for each row execute function internal.course_visit();      -- «a_»: раніше за знижку клієнта й передоплату
create function internal.course_item() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  select v.total + v.discount into new.price from public.visits v where v.id = new.visit_id and v.pack_no is not null;
  return new;
end $$;
create trigger course_item before insert on public.visit_items for each row when (coalesce(current_setting('hodynka.course', true), '') <> '') execute function internal.course_item();

do $$ declare n text := 'internal.guard_online()'; begin
  perform internal.patch(n, 'declare b public.businesses; c public.clients; h bytea;' || chr(10) || 'begin', 'declare b public.businesses; c public.clients; h bytea;' || chr(10) || 'begin' || chr(10) || '  if new.pack_no > 1 then return null; end if;');
  perform internal.patch(n, $p$where client_id = c.id and source = 'online' and created_at > now() - interval '24 hours')$p$, $p$where client_id = c.id and source = 'online' and coalesce(pack_no, 1) = 1 and created_at > now() - interval '24 hours')$p$);
end $$;
select internal.patch('internal.open_limit(public.businesses,uuid,integer)', $p$source = 'online' and starts_at > now()$p$, $p$source = 'online' and coalesce(pack_no, 1) = 1 and starts_at > now()$p$);
select internal.patch('internal.open_limit(public.businesses,uuid,integer)', $p$if b.max_open_per_client is null then return; end if;$p$, $p$if b.max_open_per_client is null or current_setting('hodynka.course', true) = 'rest' then return; end if;$p$);
select internal.patch('internal.use_quota(public.businesses,integer)', $p$if b.trial_daily_limit is null then return; end if;$p$, $p$if b.trial_daily_limit is null or current_setting('hodynka.course', true) = 'rest' and coalesce((select pack_no from public.visits where business_id = b.id and created_at = now() order by pack_no desc nulls last limit 1), 1) > 1 then return; end if;$p$);

-- Новини: курс = одна подія; перенесене чи скасоване закладом заняття не сипле подіями про кожну людину
create or replace function internal.visit_news(p_action text, o jsonb, n jsonb) returns text language sql immutable as $$
  select case
    when (n ->> 'pack_no')::int > 1 and (p_action = 'INSERT' or n ->> 'status' <> o ->> 'status') then null
    when p_action = 'INSERT' then case when n ->> 'pay_until' is null then 'new' end
    when p_action <> 'UPDATE' then null
    when o ->> 'status' = 'cancelled' and n ->> 'status' = 'confirmed' then 'new'                              -- оплата встигла, запис повернувся
    when o ->> 'pay_until' is not null then case when n ->> 'pay_until' is null and n ->> 'status' <> 'cancelled' then 'new' end
    when n ->> 'status' <> o ->> 'status' and n ->> 'status' = 'cancelled' then 'cancelled'
    when n ->> 'status' <> o ->> 'status' and n ->> 'status' = 'cancel_requested' then 'cancel_request'
    when n ->> 'starts_at' <> o ->> 'starts_at' then 'moved' end
$$;
select internal.patch('internal.notify_event()', $p$if k is not null then insert into$p$, $p$if k is not null and not (new.new_row ->> 'class_session_id' is not null and not new.by_client and k in ('moved', 'cancelled')) then insert into$p$);
select internal.patch('public.get_news(text,timestamptz,boolean)', $p$where m.user_id = me and k.kind is not null$p$, $p$where m.user_id = me and k.kind is not null and not (e.new_row ->> 'class_session_id' is not null and not e.by_client and k.kind in ('moved', 'cancelled'))$p$);

-- Скасували візит курсу: знімаємо й усі наступні заняття (один лист, а не вісім). Клієнт може, доки курс не почався
alter function internal.do_cancel(public.visits, text) rename to do_cancel_core;
create function internal.do_cancel(v public.visits, p_reason text) returns uuid[] language plpgsql as $$
declare w public.visits; r uuid[] := '{}';
begin
  if v.pack is not null then
    delete from internal.mail where visit_id in (select id from public.visits where pack = v.pack and id <> v.id and starts_at > v.starts_at);
    for w in select * from public.visits where pack = v.pack and id <> v.id and starts_at > v.starts_at and status in ('confirmed', 'cancel_requested', 'waitlisted') order by class_session_id for no key update loop
      r := r || internal.do_cancel_core(w, p_reason);
    end loop;
  end if;
  return r || internal.do_cancel_core(v, p_reason);
end $$;
alter function public.cancel_booking(uuid, text, text) rename to cancel_core;
alter function public.cancel_core(uuid, text, text) set schema internal;
revoke all on function internal.cancel_core(uuid, text, text) from public, anon, authenticated, service_role;
create function public.cancel_booking(p_visit_id uuid, p_token text default null, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_visit_id;
  if v.pack is not null and p_token is not null and exists (select from public.visits where pack = v.pack and starts_at <= now()) then perform internal.access(v, p_token); perform internal.fail('COURSE_STARTED'); end if;
  return internal.cancel_core(case when v.pack is not null and p_token is not null and v.id <> v.pack then v.id else p_visit_id end, p_token, p_reason);
end $$;

-- Гроші надійшли, коли місце вже звільнили: повертаємо, якщо на заняттях ще є місця
alter function internal.prepay_restore(public.visits) rename to prepay_restore_stay;
create function internal.prepay_restore(v public.visits) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare ids uuid[]; ss uuid[];
begin
  if v.class_session_id is null then return internal.prepay_restore_stay(v); end if;
  if v.starts_at <= now() then return false; end if;
  select array_agg(id), array_agg(class_session_id) into ids, ss from public.visits where id = v.id or v.pack is not null and pack = v.pack and status = 'cancelled' and starts_at > now();
  perform 1 from public.class_sessions where id = any (ss) order by id for no key update;
  if exists (select from public.class_sessions s join public.class_seats p on p.session_id = s.id and p.visit_id = any (ids) where s.status <> 'active' or s.capacity - s.seats_taken < p.seats) then return false; end if;
  update public.class_seats set status = 'booked' where visit_id = any (ids);
  update public.visits set status = 'confirmed', cancelled_at = null, cancel_reason = null, updated_at = now() where id = any (ids);
  update internal.prepay_holds set expired_at = null where visit_id = any (ids);
  return true;
exception
  when deadlock_detected or serialization_failure or lock_not_available then raise;
  when others then return false;
end $$;

create function public.class_move(p_visit_id uuid, p_session_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Інша дата того самого заняття. Місце на старому переходить черзі
declare v public.visits; s public.class_sessions; o uuid; who text; n int;
begin
  select * into v from public.visits where id = p_visit_id; o := v.class_session_id;
  who := internal.access(v, p_token);
  if o is null or p_session_id is null then perform internal.fail('BAD_INPUT', 'session'); end if;
  if o = p_session_id then return internal.visit_json(v.id); end if;
  perform 1 from public.class_sessions where id in (o, p_session_id) order by id for no key update;
  select * into v from public.visits where id = p_visit_id for no key update; select * into s from public.class_sessions where id = p_session_id;
  if v.class_session_id <> o then perform internal.fail('RETRY'); end if;
  if v.pack is not null then perform internal.fail('USE_COURSE'); end if;
  if v.status <> 'confirmed' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until is not null then perform internal.fail('WAITS_PREPAY'); end if;
  if who = 'client' and now() > internal.deadline(v.id) then perform internal.fail('TOO_LATE'); end if;
  if s.id is null or s.business_id <> v.business_id or s.service_id <> (select service_id from public.visit_items where visit_id = v.id limit 1) then perform internal.fail('NOT_FOUND', 'session'); end if;
  if s.status <> 'active' or s.starts_at <= now() or exists (select from public.class_plans where id = s.plan_id and kind = 'course') then perform internal.fail('SESSION_CLOSED'); end if;
  if exists (select from public.class_seats where session_id = s.id and client_id = v.client_id and status <> 'cancelled') then perform internal.fail('ALREADY_BOOKED'); end if;
  select seats into n from public.class_seats where visit_id = v.id;
  if n > s.capacity - s.seats_taken then perform internal.fail('CLASS_FULL', (s.capacity - s.seats_taken)::text); end if;
  update public.class_seats set status = 'cancelled' where visit_id = v.id;
  update public.class_seats set session_id = s.id, status = 'booked' where visit_id = v.id;
  update public.visits set class_session_id = s.id, starts_at = s.starts_at, ends_at = s.ends_at, version = version + 1, updated_at = now() where id = v.id;
  update public.visit_items set starts_at = s.starts_at, ends_at = s.ends_at where visit_id = v.id;
  perform internal.promote_waitlist(o);
  return internal.visit_json(v.id);
end $$;

-- ---------- Що бачать --------------------------------------------------------
create function internal.class_json(s public.class_sessions, p_tz text, p_people boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('id', s.id, 'service_id', s.service_id, 'name', coalesce(k.name, v.name), 'local_start', internal.local(s.starts_at, p_tz), 'local_end', internal.local(s.ends_at, p_tz), 'starts_at', internal.iso(s.starts_at),
      'capacity', s.capacity, 'taken', s.seats_taken, 'plan_id', s.plan_id, 'kind', k.kind, 'no', s.no, 'of', k.lessons,
      'staff_ids', (select coalesce(jsonb_agg(distinct a.resource_id), '[]') from public.allocations a join public.resources r on r.id = a.resource_id and r.kind = 'staff' where a.class_session_id = s.id and a.active),
      'room_ids', (select coalesce(jsonb_agg(distinct a.resource_id), '[]') from public.allocations a join public.resources r on r.id = a.resource_id and r.kind <> 'staff' where a.class_session_id = s.id and a.active))
    || case when p_people then jsonb_build_object('waiting', (select coalesce(sum(seats), 0) from public.class_seats where session_id = s.id and status = 'waiting'),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('visit_id', p.visit_id, 'client_id', p.client_id, 'client_name', x.client_name, 'client_phone', c.phone, 'seats', p.seats, 'status', x.status, 'total', x.total, 'covered', x.covered, 'prepaid', x.prepaid, 'discount', x.discount,
          'paid', x.paid_at is not null, 'wait_pay', x.pay_until is not null, 'yes', x.yes_at is not null, 'pack', x.pack) order by p.status = 'waiting', case when p.status = 'waiting' then p.queue_no end, x.client_name, p.visit_id), '[]')
        from public.class_seats p join public.visits x on x.id = p.visit_id join public.clients c on c.id = p.client_id where p.session_id = s.id and p.status <> 'cancelled')) else '{}' end
  from public.services v left join public.class_plans k on k.id = s.plan_id where v.id = s.service_id $$;

create function public.app_class(p_session_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare s public.class_sessions;
begin
  select * into s from public.class_sessions where id = p_session_id;
  if s.id is null or not (internal.has_role(s.business_id, '{owner,admin,receptionist}') or internal.has_role(s.business_id, '{staff}') and (internal.is_my_session(s.id) or s.business_id in (select internal.wide_businesses()))) then perform internal.fail('NOT_FOUND'); end if;
  return internal.class_json(s, internal.unit_tz(s.business_id), true) || jsonb_build_object('status', s.status);
end $$;

-- Календар: заняття одним блоком (classes), люди з нього не стоять окремими записами
select internal.patch('public.app_calendar(uuid,date,date)', $p$and not exists (select from public.stays s where s.visit_id = v.id);$p$, $p$and v.class_session_id is null and not exists (select from public.stays s where s.visit_id = v.id);$p$);
select internal.patch('public.app_calendar(uuid,date,date)', $p$return json_build_object($p$, $p$return json_build_object('classes', (select coalesce(json_agg(internal.class_json(s, tz_, true) order by s.starts_at, s.id), '[]') from public.class_sessions s where s.business_id = p_business_id and s.status = 'active' and s.starts_at < z and s.ends_at > a
      and (mine is null or exists (select from public.allocations al where al.class_session_id = s.id and al.resource_id = mine and al.active))),$p$);

-- Шахматка оренди: місце зайняте чужою послугою (масаж у сауні) чи заняттям у залі
select internal.patch('public.app_stays(uuid,date,date)', $p$'clean', (select$p$, $p$'busy', (select coalesce(jsonb_agg(distinct jsonb_build_object('unit_id', u.id, 'visit_id', v.id, 'session_id', al.class_session_id, 'local_start', internal.local(lower(al.core), tz_), 'local_end', internal.local(upper(al.core), tz_),
            'title', coalesce(i.service_name, (select w.name from public.class_sessions q join public.services w on w.id = q.service_id where q.id = al.class_session_id)), 'client_name', case when not lim then v.client_name end)), '[]')
        from public.units u join public.allocations al on al.resource_id = u.resource_id and al.active and al.kind = 'booking' and al.during && tstzrange(a, z) left join public.visit_items i on i.id = al.visit_item_id left join public.visits v on v.id = i.visit_id
        where u.business_id = p_business_id and u.gone_at is null and not (u.mode = 'hour' and internal.pair_of(u) is not null) and (i.id is null or not exists (select from public.units w where w.service_id = i.service_id))),
    'clean', (select$p$);

create function internal.pub_class(p_business uuid) returns jsonb language plpgsql stable as $$
declare tz_ text;
begin
  if not exists (select from public.services where business_id = p_business and is_class and active and online) then return '{}'; end if;
  tz_ := internal.unit_tz(p_business);
  return jsonb_build_object('classes', jsonb_build_object(
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'price', s.price, 'duration_min', (select sum(minutes) from public.service_segments g where g.service_id = s.id and g.kind <> 'cleanup')) order by s.sort, s.name), '[]') from public.services s where s.business_id = p_business and s.is_class and s.active and s.online),
    'sessions', (select coalesce(jsonb_agg(internal.class_json(c, tz_, false) || jsonb_build_object('staff', (select string_agg(distinct r.name, ', ') from public.allocations a join public.resources r on r.id = a.resource_id and r.kind = 'staff' where a.class_session_id = c.id and a.active)) order by c.starts_at, c.id), '[]')
        from public.class_sessions c join public.services s on s.id = c.service_id and s.active and s.online join public.businesses b on b.id = c.business_id left join public.class_plans k on k.id = c.plan_id
        where c.business_id = p_business and c.status = 'active' and c.starts_at > now() + make_interval(mins => coalesce(s.min_notice_min, b.min_notice_min)) and k.kind is distinct from 'course' and c.starts_at < now() + make_interval(days => least(b.max_advance_days, 60))),
    'courses', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'service_id', k.service_id, 'name', coalesce(k.name, s.name), 'lessons', k.lessons, 'left', q.n, 'free', greatest(q.free, 0), 'price', internal.course_price(k, q.n), 'full_price', k.price, 'dates', q.dates, 'duration_min', q.mins, 'staff', q.staff) order by q.a), '[]')
        from public.class_plans k join public.services s on s.id = k.service_id and s.active and s.online
        cross join lateral (select count(*)::int n, min(c.capacity - c.seats_taken) free, min(c.starts_at) a, jsonb_agg(internal.local(c.starts_at, tz_) order by c.starts_at) dates, min(extract(epoch from c.ends_at - c.starts_at) / 60)::int mins,
            (select string_agg(distinct r.name, ', ') from public.allocations a join public.resources r on r.id = a.resource_id and r.kind = 'staff' join public.class_sessions y on y.id = a.class_session_id where y.plan_id = k.id and a.active) staff
          from public.class_sessions c where c.plan_id = k.id and c.status = 'active' and c.starts_at > now()) q
        where k.business_id = p_business and k.kind = 'course' and k.stopped_at is null and q.n > 0)));
end $$;
create or replace function internal.pub_more(p_business uuid) returns jsonb language sql stable as $$ select internal.pub_class(p_business) $$;

create or replace function internal.vis_day(p_visit uuid) returns jsonb language sql stable as $$
  select case when v.yes_at is null then '{}' else jsonb_build_object('yes', true) end || case when v.pack is null then '{}' else jsonb_build_object('course', jsonb_build_object('name', (select coalesce(k.name, w.name) from public.class_sessions s join public.class_plans k on k.id = s.plan_id join public.services w on w.id = s.service_id where s.id = v.class_session_id),
      'first', v.pack, 'lessons', (select jsonb_agg(jsonb_build_object('local_start', internal.local(x.starts_at, internal.unit_tz(x.business_id)), 'status', x.status) order by x.starts_at) from public.visits x where x.pack = v.pack))) end
  from public.visits v where v.id = p_visit $$;

create function internal.tick_class() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare k record; bad jsonb; e jsonb;
begin
  for k in select p.id, p.business_id, p.name, s.name svc, internal.class_horizon(p.business_id) z from public.class_plans p join public.services s on s.id = p.service_id join public.businesses b on b.id = p.business_id
           where p.kind = 'weekly' and p.stopped_at is null and (p.until_d is null or p.until_d >= p.made_to) and p.made_to <= internal.class_horizon(p.business_id) and b.status <> 'suspended' and s.active order by p.id limit 200 loop
    begin
      bad := internal.class_fill(k.id, k.z);
      for e in select x from jsonb_array_elements(bad) x loop
        perform internal.tell(k.business_id, false, 'cal', 'Заняття не стало в розклад', coalesce(k.name, k.svc) || ', ' || internal.day_ua((e ->> 'local_start')::timestamp::date) || ' о ' || substr(e ->> 'local_start', 12, 5) || ': цей час уже зайнятий. Додай його на інший час.', 'calendar');
      end loop;
    exception when others then raise warning 'tick_class %: %', k.id, sqlerrm;
    end;
  end loop;
end $$;
do $$ declare f text := (select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.proname = 'notify_tick'); begin
  perform internal.patch(f, $p$'tick_cash'$p$, $p$'tick_cash', 'tick_class', 'tick_flood'$p$);
end $$;

-- =====================================================================
--  ЗМІННИЙ ГРАФІК
-- =====================================================================
-- {"from":"2027-01-04","days":[[["09:00","21:00"]],[["09:00","21:00"]],[],[]]}: коло днів, що повторюється від дати from. Має перевагу над тижневим
alter table public.resources add column cycle jsonb;
create function internal.cycle_day(c jsonb, d date) returns jsonb language sql immutable as $$
  select c -> 'days' -> (((d - (c ->> 'from')::date) % jsonb_array_length(c -> 'days') + jsonb_array_length(c -> 'days')) % jsonb_array_length(c -> 'days')) $$;
select internal.patch('internal.open_hours(uuid,uuid,text,timestamptz,timestamptz)', $p$base as ($p$, $p$cyc as (select cycle c from public.resources where id = p_res),
base as ($p$);
select internal.patch('internal.open_hours(uuid,uuid,text,timestamptz,timestamptz)', $p$join public.working_hours w on w.weekday = extract(isodow from days.d)$p$, $p$join public.working_hours w on (select c is null from cyc) and w.weekday = extract(isodow from days.d)$p$);
select internal.patch('internal.open_hours(uuid,uuid,text,timestamptz,timestamptz)', $p$group by days.d),$p$, $p$group by days.d
union all select days.d, range_agg(internal.shift(days.d, (i ->> 0)::time, (i ->> 1)::time, p_tz)) from days cross join cyc cross join lateral jsonb_array_elements(internal.cycle_day(cyc.c, days.d)) i where cyc.c is not null group by days.d),$p$);

create function public.save_cycle(p_business_id uuid, p_resource_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- null = повернутися до тижневого графіка
declare ids uuid[] := internal.schedule_lock(p_business_id, p_resource_id); l public.locations := internal.main_location(p_business_id); e jsonb; d date;
begin
  if p_resource_id is null then perform internal.fail('BAD_INPUT', 'resource'); end if;
  if p = 'null' then p := null; end if;
  if p is not null then
    perform internal.only_keys(p, '{from,days}', 'cycle'); d := internal.jdate(p, 'from', '2020-01-01', '2100-01-01');
    if d is null or jsonb_typeof(p -> 'days') is distinct from 'array' or jsonb_array_length(p -> 'days') not between 2 and 31 then perform internal.fail('BAD_INPUT', 'cycle'); end if;
    for e in select x from jsonb_array_elements(p -> 'days') x loop perform internal.check_intervals(e, 'cycle'); end loop;
    if not exists (select from jsonb_array_elements(p -> 'days') x where x <> '[]') then perform internal.fail('BAD_INPUT', 'cycle: empty'); end if;
  end if;
  update public.resources set cycle = p, own_hours = case when p is not null then true else exists (select from public.working_hours where resource_id = p_resource_id) end where id = p_resource_id;
  return jsonb_build_object('conflicts', internal.conflicts(l, ids));
end $$;
select internal.patch('public.save_hours(uuid,uuid,jsonb)', $p$if p_resource_id is not null then update public.resources set own_hours = p_week is not null where id = p_resource_id and own_hours <> (p_week is not null); end if;$p$,
  $p$if p_resource_id is not null then update public.resources set own_hours = p_week is not null, cycle = null where id = p_resource_id and (own_hours <> (p_week is not null) or cycle is not null); end if;$p$);

create or replace function internal.cfg_more(p_business uuid, p_admin boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('daily_limit', b.trial_daily_limit, 'setup', b.setup, 'cycles', (select coalesce(jsonb_object_agg(r.id, r.cycle), '{}') from public.resources r where r.business_id = b.id and r.cycle is not null),
      'classes', (select coalesce(jsonb_object_agg(s.id, jsonb_build_object('seats', s.seats, 'min_people', s.min_people)), '{}') from public.services s where s.business_id = b.id and s.is_class))
  from public.businesses b where b.id = p_business $$;

-- =====================================================================
--  КІЛЬКА ЛЮДЕЙ В ОДНОМУ ЗАПИСІ
-- =====================================================================
create function public.visit_drop_item(p_visit_id uuid, p_item_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Одна людина (чи послуга) не прийде: решта лишається на своєму часі. Останню так не прибрати, для цього є скасування
declare v public.visits := internal.lock_visit(p_visit_id); who text := internal.access(v, p_token); it public.visit_items; f bigint; nf bigint; old uuid[]; nx uuid;
begin
  if exists (select from public.stays where visit_id = v.id) then perform internal.fail('USE_STAY_CHANGE'); end if;
  if v.status <> 'confirmed' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until is not null then perform internal.fail('WAITS_PREPAY'); end if;
  if who = 'client' and now() > internal.deadline(v.id) then perform internal.fail('TOO_LATE'); end if;
  select * into it from public.visit_items where id = p_item_id and visit_id = v.id;
  if it.id is null then perform internal.fail('NOT_FOUND', 'item'); end if;
  if (select count(*) from public.visit_items where visit_id = v.id) < 2 then perform internal.fail('LAST_ITEM'); end if;
  f := v.total + v.discount + v.covered; nf := f - it.price;
  if it.price > 0 and v.paid_at is not null and v.total > v.prepaid then perform internal.fail('VISIT_PAID'); end if;
  if nf < v.prepaid then perform internal.fail('PREPAID_MORE', v.prepaid::text); end if;
  old := internal.visit_resources(v.id); perform internal.lock_resources(old);
  delete from public.pass_uses where item_id = it.id;
  delete from public.allocations where visit_item_id = it.id; delete from public.visit_item_resources where visit_item_id = it.id; delete from public.visit_items where id = it.id;
  update public.visit_items set pos = -pos where visit_id = v.id and pos > it.pos; update public.visit_items set pos = -pos - 1 where visit_id = v.id and pos < 0;
  update public.visit_items set parallel = false where visit_id = v.id and pos = 1 and parallel;
  update public.visits set total = nf, discount = 0, covered = 0, starts_at = q.a, ends_at = q.z, version = version + 1, updated_at = now() from (select min(starts_at) a, max(ends_at) z from public.visit_items where visit_id = v.id) q where id = v.id;
  perform internal.reprice(v.id, v.discount_rate, v.discount);
  perform internal.refill_blocks(old);
  return case who when 'staff' then public.app_visit(v.id) else internal.visit_json(v.id) end;
end $$;

-- ---------- Права ----------------------------------------------------------
do $$ declare f record;
  guest text[] := array['book_class_seat', 'book_course', 'class_move', 'cancel_booking', 'visit_drop_item', 'get_news'];
  member text[] := array['save_service', 'save_class_plan', 'class_change', 'class_cancel', 'app_class', 'save_cycle'];
begin
  for f in select p.oid::regprocedure s, p.proname::text n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (guest || member) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n = any (guest) then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and (p.proname like 'class\_%' or p.proname in ('course_price', 'course_visit', 'course_item', 'do_cancel', 'do_cancel_core', 'prepay_restore', 'prepay_restore_stay', 'pub_class', 'tick_class', 'cycle_day')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
