-- 2.8.2: переказ на картку також для групових занять і курсів; клієнт бачить, скільки часу тримають місце і чому його звільнили
-- Місце з черги: час на переказ рахуємо від миті, коли воно дісталося людині, а не від запису в чергу
create table internal.card_start (visit_id uuid primary key references public.visits(id) on delete cascade, at timestamptz not null default now());
revoke all on internal.card_start from public, anon, authenticated, service_role;
create function internal.card_begin() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  insert into internal.card_start (visit_id) values (new.id) on conflict (visit_id) do update set at = excluded.at;
  return null;
end $$;
create trigger card_begin after update of status on public.visits for each row when (old.status = 'waitlisted' and new.status = 'confirmed') execute function internal.card_begin();
create function internal.card_at(v public.visits) returns timestamptz language sql stable as $$ select coalesce((select c.at from internal.card_start c where c.visit_id = v.id), v.created_at) $$;

do $do$ begin
  perform internal.patch('internal.stay_card_core(uuid)', $p$ and v.class_session_id is null$p$, '');
  perform internal.patch('internal.card_until(public.visits, public.businesses)', $p$(select v.created_at + make_interval$p$, $p$(select internal.card_at(v) + make_interval$p$);
  perform internal.patch('public.app_due(uuid)', $p$'since', internal.local(v.created_at, tz_), 'late', v.created_at < now()$p$, $p$'since', internal.local(internal.card_at(v), tz_), 'late', internal.card_at(v) < now()$p$);
  perform internal.patch('internal.pub_season(uuid)', $p$'percent', b.more -> 'card' -> 'percent'$p$, $p$'percent', b.more -> 'card' -> 'percent', 'wait', case when b.more #>> '{card,hold}' is not null then b.more -> 'card' -> 'wait' end$p$);
  perform internal.patch('internal.visit_core(uuid)', $p$'waits', v.status = 'waitlisted',$p$, $p$'waits', v.status = 'waitlisted', 'unpaid', v.status = 'cancelled' and v.cancel_reason is not distinct from 'Не оплачено вчасно',$p$);
end $do$;
do $do$ declare f text; begin for f in select oid::regprocedure::text from pg_proc where pronamespace = 'internal'::regnamespace and proname in ('card_begin', 'card_at') loop execute 'revoke all on function ' || f || ' from public, anon, authenticated, service_role'; end loop; end $do$;
