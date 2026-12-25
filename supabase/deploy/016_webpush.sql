create table internal.web_push (
one boolean primary key default true check (one),
pub text not null check (length(pub) = 87),
priv jsonb not null,
passes jsonb not null default '{}'
);
alter table internal.web_push enable row level security;
revoke all on internal.web_push from public, anon, authenticated;
create function public.push_key() returns text
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare k text;
begin
if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
select pub into k from internal.web_push;
if k is null then perform internal.poke(); end if;
return k;
end $$;
create function public.notify_vapid(p_key text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
perform internal.notify_auth(p_key);
if p ? 'priv' then insert into internal.web_push (pub, priv) values (p ->> 'pub', p -> 'priv') on conflict do nothing; end if;
if p ? 'pass' then update internal.web_push set passes = passes || (p -> 'pass'); end if;
return (select jsonb_build_object('pub', pub, 'priv', priv, 'passes', passes) from internal.web_push);
end $$;
create or replace function public.set_push(p_token text, p_push text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
if p_push like '%://%' and p_push !~ '^https://([a-z0-9-]+[.])*(push[.]apple[.]com|fcm[.]googleapis[.]com|push[.]services[.]mozilla[.]com|notify[.]windows[.]com)/[A-Za-z0-9_./:=%?&~+-]+$' then
perform internal.fail('BAD_INPUT', 'push');
end if;
update public.news_tokens set push = null where push = p_push and token_hash <> sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
update public.news_tokens set push = nullif(p_push, '') where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
if not found then perform internal.fail('NEWS_TOKEN_INVALID'); end if;
exception when check_violation then perform internal.fail('BAD_INPUT', 'push');
end $$;
revoke all on function public.push_key(), public.notify_vapid(text, jsonb) from public, anon, authenticated;
grant execute on function public.push_key() to authenticated, service_role;
grant execute on function public.notify_vapid(text, jsonb) to service_role;
