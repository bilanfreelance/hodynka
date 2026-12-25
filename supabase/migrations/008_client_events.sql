-- Власник чи майстер теж може записатися на сторінці запису під своїм акаунтом: перевіряє її або записує знайомих.
-- Такий запис для бізнесу новий, тож про нього треба сповістити всіх, і того, хто ввійшов, теж.
-- by_client: зміну зроблено зі сторінки клієнта (онлайн-запис, перенесення чи скасування там), а не в застосунку закладу.
alter table public.audit_log add column by_client boolean not null default false;
update public.audit_log set by_client = true where table_name = 'visits' and action = 'INSERT' and new_row ->> 'source' = 'online';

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
          tg_table_name = 'visits' and (tg_op = 'INSERT' and n ->> 'source' = 'online'
            or coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-client-info' = 'hodynka-web', false)));
  return null;
end $$;

create or replace function public.get_news(p_token text, p_since timestamptz default null) returns jsonb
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
        and (e.by_client or e.actor is distinct from me)                      -- свої ж дії в застосунку не новина
        and (m.role <> 'staff' or m.can_see_all or exists (select from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                                                           where i.visit_id = e.row_id::uuid and x.resource_id = m.resource_id))
      order by e.at desc, e.id desc limit 50) q));
end $$;

create or replace function internal.notify_event() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare k text; v uuid := new.row_id::uuid;
begin
  k := case when new.action = 'INSERT' then 'new'
            when new.action <> 'UPDATE' then null
            when new.new_row ->> 'status' <> new.old_row ->> 'status' and new.new_row ->> 'status' = 'cancelled' then 'cancelled'
            when new.new_row ->> 'status' <> new.old_row ->> 'status' and new.new_row ->> 'status' = 'cancel_requested' then 'cancel_request'
            when new.new_row ->> 'starts_at' <> new.old_row ->> 'starts_at' then 'moved' end;
  if k is null then return null; end if;
  insert into internal.outbox (kind, visit_id, actor) values ('push', v, case when not new.by_client then new.actor end);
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
