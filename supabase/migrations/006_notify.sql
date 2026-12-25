-- Миттєві сповіщення закладу (Firebase) і листи клієнту.
-- Черга живе в базі: запис не може зламатися чи затриматися через пошту або Google. Після commit база «будить» функцію
-- notify, та забирає готові завдання, відправляє і звітує. Не вийшло: спробує ще, до 6 разів за годину.

alter table public.news_tokens add push text check (length(push) between 20 and 4096);

-- Пошта потрібна лише до візиту, тож зникає за добу після нього. manage: таємна частина посилання «Керувати записом».
create table internal.mail (
  visit_id uuid primary key references public.visits on delete cascade,
  email text not null,
  manage text not null,
  told_at timestamptz not null default now(),              -- коли клієнт востаннє дізнався час від нас
  reminded_for timestamptz                                 -- про який час уже нагадали
);
create table internal.outbox (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('push', 'confirm', 'moved', 'cancelled', 'reminder')),
  visit_id uuid not null references public.visits on delete cascade,
  actor uuid,                                              -- push: хто це зробив (йому не шлемо)
  email text,                                              -- кому пішов лист: для добового ліміту
  tries int not null default 0,
  next_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  sent boolean not null default false
);
create index outbox_due on internal.outbox (next_at) where done_at is null;
create index outbox_sent on internal.outbox (done_at) where sent and kind <> 'push';
create table internal.notify_key (one boolean primary key default true check (one), key text not null, url text not null);
insert into internal.notify_key (key, url) values (replace(gen_random_uuid()::text || gen_random_uuid(), '-', ''), 'https://gpsupcfvroxbudeynkhv.supabase.co/functions/v1/notify');
alter table internal.mail enable row level security;
alter table internal.outbox enable row level security;
alter table internal.notify_key enable row level security;
revoke all on internal.mail, internal.outbox, internal.notify_key from public, anon, authenticated;

-- Запит іде вже після commit і нікого не чекає (pg_net). Без pg_net черга просто чекає.
create function internal.poke() returns void language plpgsql security definer set search_path = pg_catalog, internal, pg_temp as $$
declare k internal.notify_key;
begin
  if to_regnamespace('net') is null then return; end if;
  select * into k from internal.notify_key;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 20000)'
    using k.url, jsonb_build_object('Content-Type', 'application/json', 'x-notify-key', k.key);
end $$;

create function internal.notify_event() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare k text; v uuid := new.row_id::uuid;
begin
  k := case when new.action = 'INSERT' then 'new'
            when new.action <> 'UPDATE' then null
            when new.new_row ->> 'status' <> new.old_row ->> 'status' and new.new_row ->> 'status' = 'cancelled' then 'cancelled'
            when new.new_row ->> 'status' <> new.old_row ->> 'status' and new.new_row ->> 'status' = 'cancel_requested' then 'cancel_request'
            when new.new_row ->> 'starts_at' <> new.old_row ->> 'starts_at' then 'moved' end;
  if k is null then return null; end if;
  insert into internal.outbox (kind, visit_id, actor) values ('push', v, new.actor);
  if k in ('moved', 'cancelled') and (new.new_row ->> 'starts_at')::timestamptz > now() and exists (select from internal.mail where visit_id = v) then
    delete from internal.outbox where visit_id = v and kind = 'moved' and done_at is null and tries = 0;      -- перенесли двічі поспіль: один лист
    insert into internal.outbox (kind, visit_id) values (k, v);
    update internal.mail set told_at = now() where visit_id = v;
  end if;
  perform internal.poke();
  return null;
exception when others then
  raise warning 'notify_event: %', sqlerrm;                -- запис важливіший за сповіщення
  return null;
end $$;
create trigger notify after insert on public.audit_log for each row when (new.table_name = 'visits') execute function internal.notify_event();

create or replace function public.create_booking(p_business_id uuid, p_client jsonb, p_items jsonb, p_start timestamptz,
  p_idempotency_key text, p_location_id uuid default null, p_expected_total bigint default null, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_items: [{service_id, staff_ids?[], resource_ids?[], level_id?, duration_min?, parallel?}] — послідовно або parallel.
declare r jsonb; em text := nullif(lower(btrim(p_client ->> 'email')), '');
begin
  r := internal.book(p_business_id, p_location_id, p_client, p_items, array[p_start], p_idempotency_key, true, false,
                     p_expected_total, p_comment, null, false);
  if em is not null and r ->> 'manage_token' is not null then
    begin
      insert into internal.mail (visit_id, email, manage) values ((r ->> 'visit_id')::uuid, em, r ->> 'manage_token') on conflict do nothing;
      if found then insert into internal.outbox (kind, visit_id) values ('confirm', (r ->> 'visit_id')::uuid); end if;
    exception when others then raise warning 'create_booking mail: %', sqlerrm;
    end;
  end if;
  return r;
end $$;

create function public.set_push(p_token text, p_push text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  -- Одна адреса = один телефон: після зміни акаунта старий власник більше нічого на ньому не бачить
  update public.news_tokens set push = null where push = p_push and token_hash <> sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  update public.news_tokens set push = nullif(p_push, '') where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  if not found then perform internal.fail('NEWS_TOKEN_INVALID'); end if;
exception when check_violation then perform internal.fail('BAD_INPUT', 'push');
end $$;

-- ---------- Лише для функції notify (service_role + ключ) ---------------
create function internal.notify_auth(p_key text) returns void language plpgsql stable security definer set search_path = pg_catalog, internal, pg_temp as $$
begin
  if not exists (select from internal.notify_key where key = p_key) then perform internal.fail('FORBIDDEN'); end if;
end $$;

create function public.notify_take(p_key text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare o internal.outbox; m internal.mail; v public.visits; res jsonb := '[]'; t jsonb; day int;
begin
  perform internal.notify_auth(p_key);
  perform pg_advisory_xact_lock(hashtextextended('notify_take', 0));
  -- Скринька дає 500 листів на добу разом із кодами входу: собі лишаємо 350
  select count(*) into day from internal.outbox where sent and kind <> 'push' and done_at > now() - interval '24 hours';
  for o in select * from internal.outbox where done_at is null and next_at <= now() order by (kind <> 'push'), id limit 30 loop
    select * into v from public.visits where id = o.visit_id;
    if o.tries >= 6 or o.created_at < now() - interval '12 hours' then
      update internal.outbox set done_at = now() where id = o.id; continue;
    end if;
    if o.kind = 'push' then
      select jsonb_agg(distinct n.push) into t from public.memberships x join public.news_tokens n on n.user_id = x.user_id
        where x.business_id = v.business_id and n.push is not null and x.user_id is distinct from o.actor
          and (x.role <> 'staff' or x.can_see_all or exists (select from public.visit_items i join public.visit_item_resources r on r.visit_item_id = i.id
                                                             where i.visit_id = v.id and r.resource_id = x.resource_id));
      if t is null or o.created_at < now() - interval '1 hour' then update internal.outbox set done_at = now() where id = o.id; continue; end if;
      res := res || jsonb_build_object('id', o.id, 'kind', 'push', 'tokens', t);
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

create function public.notify_done(p_key text, p_ok bigint[], p_dead text[] default '{}') returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.notify_auth(p_key);
  update internal.outbox set done_at = now(), sent = true where id = any (p_ok) and done_at is null;
  update public.news_tokens set push = null where push = any (p_dead);
end $$;

-- Раз на 5 хвилин: нагадування за добу, повтори невдалих спроб, прибирання
create function internal.notify_tick() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  -- Не нагадуємо, якщо клієнт дізнався час менш ніж за 26 годин до візиту: лист уже був щойно
  with due as (
    update internal.mail m set reminded_for = v.starts_at from public.visits v
    where v.id = m.visit_id and v.status = 'confirmed' and v.starts_at > now() + interval '2 hours' and v.starts_at <= now() + interval '24 hours'
      and m.told_at <= v.starts_at - interval '26 hours' and m.reminded_for is distinct from v.starts_at
    returning m.visit_id)
  insert into internal.outbox (kind, visit_id) select 'reminder', visit_id from due;
  delete from internal.mail m using public.visits v where v.id = m.visit_id and v.ends_at < now() - interval '1 day';
  delete from internal.outbox where created_at < now() - interval '3 days';
  if exists (select from internal.outbox where done_at is null and next_at <= now()) then perform internal.poke(); end if;
end $$;

revoke all on function internal.poke(), internal.notify_event(), internal.notify_auth(text), internal.notify_tick() from public, anon, authenticated;
revoke all on function public.set_push(text, text), public.notify_take(text), public.notify_done(text, bigint[], text[]) from public, anon, authenticated;
grant execute on function public.set_push(text, text) to anon, authenticated, service_role;
grant execute on function public.notify_take(text), public.notify_done(text, bigint[], text[]) to service_role;

do $$
begin
  if exists (select from pg_available_extensions where name = 'pg_net') and exists (select from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    perform cron.schedule('hodynka-notify', '*/5 * * * *', 'select internal.notify_tick()');
  end if;
end $$;
