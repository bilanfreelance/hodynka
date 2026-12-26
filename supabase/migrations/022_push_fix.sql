-- Сповіщення в браузері та на iPhone не йшли: Supabase забороняє update і delete без where у запитах через API (safeupdate),
-- тож notify_vapid падала на збереженні перепустки. Рядок у web_push один, умова лише для цього запобіжника.
create or replace function public.notify_vapid(p_key text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.notify_auth(p_key);
  if p ? 'priv' then insert into internal.web_push (pub, priv) values (p ->> 'pub', p -> 'priv') on conflict do nothing; end if;
  if p ? 'pass' then update internal.web_push set passes = passes || (p -> 'pass') where pub is not null; end if;
  return (select jsonb_build_object('pub', pub, 'priv', priv, 'passes', passes) from internal.web_push);
end $$;
