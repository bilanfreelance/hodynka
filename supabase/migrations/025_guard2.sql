-- Версія 2.1: захист від ботів без жодної дії людини, хвиля підозрілих записів, свій заробіток майстрові, мова листа.
--
-- ПЕРЕВІРКА. Сторінка просить завдання (human_task), браузер за частку секунди знаходить число, хеш якого починається з потрібної кількості нулів, і додає його до запису (p_client.human).
-- Людина цього не помічає, а тисяча записів коштує боту годин роботи процесора. Сторонні сервіси, ключі й куки не потрібні. Кожен розвʼязок годиться на один запис.
-- ХВИЛЯ. Незвично багато онлайн-записів за годину: сторінка сама починає просити код із пошти, власник дістає подію й екран «скасувати підозрілі». Запис не закривається ніколи.

create table internal.human_used (h bytea primary key, visit_id uuid not null, at timestamptz not null default now());
create index on internal.human_used (at);
create table internal.flood (business_id uuid primary key references public.businesses on delete cascade, since timestamptz not null, until timestamptz not null, quiet_until timestamptz);
alter table internal.human_used enable row level security;
alter table internal.flood enable row level security;
revoke all on internal.human_used, internal.flood from public, anon, authenticated;

create function internal.flood_on(p_business uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from internal.flood where business_id = p_business and until > now() and coalesce(quiet_until, '-infinity') < now()) $$;
create function internal.human_mac(p_text text) returns text language sql stable as $$
  select substr(encode(sha256(convert_to(p_text || (select salt from internal.guard_salt), 'UTF8')), 'hex'), 1, 32) $$;

create function public.human_task(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare t text := (case when internal.flood_on(p_business_id) then 18 else 15 end) || '.' || floor(extract(epoch from now()))::bigint || '.' || replace(gen_random_uuid()::text, '-', '');
begin return jsonb_build_object('t', t || '.' || internal.human_mac(t || p_business_id), 'bits', split_part(t, '.', 1)::int); end $$;

create function internal.human_ok(p_business uuid, p_visit uuid, p_proof text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Адреси мережі немає лише в тестах і прямих зверненнях до бази. Повтор того самого запису несе той самий розвʼязок
declare p text[] := string_to_array(p_proof, '.'); hh bytea; was uuid; n int;
begin
  if internal.net_hash() is null then return; end if;
  if coalesce(cardinality(p), 0) <> 5 or length(p_proof) > 120 or p[1] !~ '^\d{2}$' or p[2] !~ '^\d{10}$' then perform internal.fail('HUMAN', 'none'); end if;
  hh := sha256(convert_to(p_proof, 'UTF8')); n := p[1]::int;
  select visit_id into was from internal.human_used where h = hh;
  if was = p_visit then return; end if;
  if was is not null or p[4] <> internal.human_mac(p[1] || '.' || p[2] || '.' || p[3] || p_business) or p[2]::bigint not between extract(epoch from now()) - 10800 and extract(epoch from now()) + 60
     or ('x' || encode(substring(hh from 1 for 4), 'hex'))::bit(32)::bigint >> (32 - n) <> 0 then perform internal.fail('HUMAN', 'bad'); end if;
  insert into internal.human_used values (hh, p_visit) on conflict do nothing;
  if not found then perform internal.fail('HUMAN', 'used'); end if;
end $$;

create function internal.flood_check(p_business uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare n int; usual numeric; f internal.flood;
begin
  select count(*) into n from public.visits where business_id = p_business and source = 'online' and coalesce(pack_no, 1) = 1 and created_at > now() - interval '1 hour';
  if n < 15 then return; end if;
  select count(*) / 30.0 into usual from public.visits where business_id = p_business and source = 'online' and coalesce(pack_no, 1) = 1 and created_at between now() - interval '31 days' and now() - interval '1 day';
  if n < usual * 1.5 then return; end if;
  select * into f from internal.flood where business_id = p_business;
  if f.quiet_until > now() then return; end if;
  if f.until > now() then update internal.flood set until = now() + interval '3 hours' where business_id = p_business; return; end if;
  insert into internal.flood (business_id, since, until) values (p_business, now() - interval '1 hour', now() + interval '3 hours') on conflict (business_id) do update set since = excluded.since, until = excluded.until, quiet_until = null;
  perform internal.tell(p_business, false, 'shield', 'Незвично багато записів', n || ' записів за годину. Поки що сторінка просить клієнтів підтвердити пошту. Переглянь записи: підозрілі можна скасувати разом.', 'flood');
exception when others then raise warning 'flood_check: %', sqlerrm;
end $$;

create function internal.flood_list(p_business uuid) returns table (visit_id uuid, created_at timestamptz) language sql stable as $$
  -- Нові гості без входу, які прийшли разом із хвилею й раніше тут не бували
  select v.id, v.created_at from internal.flood f join public.visits v on v.business_id = f.business_id and v.source = 'online' and v.created_at >= f.since and v.customer_account_id is null and v.starts_at > now() and v.status in ('confirmed', 'cancel_requested') and coalesce(v.pack_no, 1) = 1 and v.prepaid = 0
  where f.business_id = p_business and not exists (select from public.visits o where o.client_id = v.client_id and o.created_at < f.since) $$;

create function public.app_flood(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  return jsonb_build_object('on', internal.flood_on(p_business_id), 'list', (select coalesce(jsonb_agg(jsonb_build_object('visit_id', v.id, 'client_name', v.client_name, 'phone', c.phone, 'email', c.email, 'local_start', internal.local(v.starts_at, internal.unit_tz(v.business_id)),
      'created', internal.local(v.created_at, internal.unit_tz(v.business_id)), 'service', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = v.id)) order by l.created_at desc), '[]')
    from internal.flood_list(p_business_id) l join public.visits v on v.id = l.visit_id join public.clients c on c.id = v.client_id));
end $$;
create function public.flood_cancel(p_business_id uuid, p_ids uuid[]) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare x uuid; v public.visits; n int := 0;
begin
  perform internal.need_role(p_business_id, '{owner,admin}');
  if p_ids is null or cardinality(p_ids) > 500 then perform internal.fail('BAD_INPUT', 'ids'); end if;
  for x in select visit_id from internal.flood_list(p_business_id) where visit_id = any (p_ids) order by visit_id loop
    v := internal.lock_visit(x); continue when v.status not in ('confirmed', 'cancel_requested');
    perform internal.do_cancel(v, 'Схоже на масовий запис. Якщо це помилка, запишись ще раз або зателефонуй нам'); n := n + 1;
  end loop;
  return jsonb_build_object('cancelled', n);
end $$;
create function public.flood_ok(p_business_id uuid) returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- «Це справжні клієнти»: код більше не просимо й добу не турбуємо
begin
  perform internal.need_role(p_business_id, '{owner,admin}');
  update internal.flood set until = now(), quiet_until = now() + interval '24 hours' where business_id = p_business_id;
end $$;
create function internal.tick_flood() returns void language sql security definer set search_path = pg_catalog, public, internal, pg_temp as $$ delete from internal.human_used where at < now() - interval '4 hours' $$;

select internal.patch('internal.guard_online()', $p$if b.online_verify and new.customer_account_id is null$p$, $p$if (b.online_verify or internal.flood_on(b.id)) and new.customer_account_id is null$p$);
alter table internal.mail add column lang text;
alter function internal.after_booking(jsonb, jsonb) rename to after_booking_core;
create function internal.after_booking(r jsonb, p_client jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; x jsonb;
begin
  select * into v from public.visits where id = (r ->> 'visit_id')::uuid;
  -- своя команда зі сторінки запису теж проходить перевірку: для браузера різниці немає
  perform internal.human_ok(v.business_id, v.id, p_client ->> 'human');
  x := internal.after_booking_core(r, p_client);
  if p_client ->> 'lang' = 'en' then update internal.mail set lang = 'en' where visit_id = v.id or visit_id in (select id from public.visits where pack = v.id); end if;
  if v.created_at = now() and internal.net_hash() is not null then perform internal.flood_check(v.business_id); end if;
  return x;
end $$;
select internal.patch('public.notify_take(text)', $p$'email', m.email, 'manage', m.manage,$p$, $p$'email', m.email, 'manage', m.manage, 'lang', m.lang,$p$);

-- Серії сторінка запису не пропонує: ззовні цей шлях закрито, щоб ним не обходили перевірку
do $$ declare f text := (select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_series'); begin
  perform internal.patch(f, 'return internal.book(p_business_id, l.id', 'if not staff and internal.net_hash() is not null then perform internal.fail(''HUMAN'', ''series''); end if;' || chr(10) || 'return internal.book(p_business_id, l.id');
end $$;
select internal.patch('internal.cfg_more(uuid,boolean)', $p$'cycles', ($p$, $p$'flood', p_admin and internal.flood_on(b.id), 'cycles', ($p$);
create or replace function internal.pub_more(p_business uuid) returns jsonb language sql stable as $$
  select internal.pub_class(p_business) || case when internal.flood_on(p_business) then '{"verify": true}' else '{}' end::jsonb $$;

-- ---------- Перетягнути запис мишкою: новий час і новий майстер одним кроком
create function public.visit_drag(p_visit_id uuid, p_new_start timestamptz, p_from uuid default null, p_to uuid default null, p_expected_version int default null, p_allow_outside_hours boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.lock_visit(p_visit_id); items jsonb; spec jsonb; old uuid[];
begin
  if v.id is null or internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  if p_to is null or p_from is null or p_to = p_from then return public.reschedule_booking(p_visit_id, p_new_start, null, p_expected_version, false, p_allow_outside_hours); end if;
  if not internal.has_role(v.business_id, '{owner,admin,receptionist}') then perform internal.fail('FORBIDDEN'); end if;
  if p_new_start is null then perform internal.fail('BAD_INPUT', 'start'); end if;
  if v.class_session_id is not null then perform internal.fail('USE_CLASS_BOOKING'); end if;
  if v.status <> 'confirmed' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if p_expected_version is not null and p_expected_version <> v.version then perform internal.fail('VERSION_CONFLICT', v.version::text); end if;
  if not p_from = any (internal.visit_resources(v.id)) then perform internal.fail('UNKNOWN_RESOURCE', 'not on this visit'); end if;
  items := internal.replan_items(v.id, jsonb_build_object(p_from::text, p_to), false);
  old := internal.visit_resources(v.id);
  spec := internal.prep_locked(v.business_id, v.location_id, items, false, null, old);
  perform internal.free_visit(v.id);
  perform internal.place(v, items, spec, p_new_start, p_allow_outside_hours);
  perform internal.refill_blocks(old);
  return internal.visit_json(v.id);
end $$;

-- ---------- Мій заробіток: майстер бачить лише свій ------------------------
create function public.my_pay(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r uuid; tz_ text := internal.unit_tz(p_business_id); m date := date_trunc('month', now() at time zone tz_)::date;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist,staff}');
  select resource_id into r from public.memberships where business_id = p_business_id and user_id = internal.uid();
  if r is null then return '{"months": []}'; end if;
  return jsonb_build_object('months', (select coalesce(jsonb_agg(jsonb_build_object('month', p.month, 'visits', p.visits, 'ruled', p.ruled, 'percent', p.percent, 'share', p.share, 'fixed', p.fixed, 'bonus', p.bonus, 'fine', p.fine, 'due', p.share + p.fixed + p.bonus - p.fine, 'paid', p.paid, 'left', p.share + p.fixed + p.bonus - p.fine - p.paid) order by p.month desc), '[]')
    from internal.pay_months(p_business_id, tz_, (m - interval '2 months')::date, m) p where p.resource_id = r));
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname::text n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('human_task', 'app_flood', 'flood_cancel', 'flood_ok', 'my_pay', 'visit_drag') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n = 'human_task' then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.proname in ('flood_on', 'human_mac', 'human_ok', 'flood_check', 'flood_list', 'tick_flood', 'after_booking', 'after_booking_core') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
