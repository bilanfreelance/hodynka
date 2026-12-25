-- Версія 2.0, спільна основа: місця, куди окремі можливості додають своє, не переписуючи великих функцій.
-- 018 оренда (stay), 019 Telegram, друзі, сертифікат, карта (extra), 020 каси й оплата mono (cash), 021 QR-коди й продовження.
-- Кожна можливість замінює лише СВОЇ заглушки: cfg_X, pub_X, vis_X, save_X, tick_X (tick_X створює сама).

create function internal.cfg_stay(p_business uuid, p_admin boolean) returns jsonb language sql stable as $$ select '{}'::jsonb $$;   -- додати до app_config.business
create function internal.pub_stay(p_business uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;                       -- додати до get_public_business
create function internal.vis_stay(p_visit uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;                          -- додати до кожного візиту
create function internal.save_stay(p_business uuid, p jsonb) returns void language sql volatile as $$ select null::void $$;            -- свої поля в save_business
create function internal.cfg_extra(p_business uuid, p_admin boolean) returns jsonb language sql stable as $$ select '{}'::jsonb $$;   -- додати до app_config.business
create function internal.pub_extra(p_business uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;                       -- додати до get_public_business
create function internal.vis_extra(p_visit uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;                          -- додати до кожного візиту
create function internal.save_extra(p_business uuid, p jsonb) returns void language sql volatile as $$ select null::void $$;            -- свої поля в save_business
create function internal.cfg_cash(p_business uuid, p_admin boolean) returns jsonb language sql stable as $$ select '{}'::jsonb $$;   -- додати до app_config.business
create function internal.pub_cash(p_business uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;                       -- додати до get_public_business
create function internal.vis_cash(p_visit uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;                          -- додати до кожного візиту
create function internal.save_cash(p_business uuid, p jsonb) returns void language sql volatile as $$ select null::void $$;            -- свої поля в save_business
-- Одразу після онлайн-запису, ще до передоплати: знижка за друга, код сертифіката. Повтор того самого запиту теж приходить сюди
create function internal.booked_extra(p_visit uuid, p_client jsonb) returns void language sql volatile as $$ select null::void $$;
create function internal.visit_more(p_visit uuid) returns jsonb language sql stable as $$
  select internal.vis_stay(p_visit) || internal.vis_extra(p_visit) || internal.vis_cash(p_visit) $$;

-- ---------- Обгортки: серцевина лишається такою, як у 1.1 -----------------
alter function public.app_config(uuid) rename to config_core;
alter function public.config_core(uuid) set schema internal;
revoke all on function internal.config_core(uuid) from public, anon, authenticated, service_role;
create function public.app_config(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb := internal.config_core(p_business_id); adm boolean := r #>> '{me,role}' in ('owner', 'admin');
begin
  return jsonb_set(r, '{business}', (r -> 'business') || internal.cfg_stay(p_business_id, adm) || internal.cfg_extra(p_business_id, adm) || internal.cfg_cash(p_business_id, adm));
end $$;
alter function public.get_public_business(text) rename to public_core;
alter function public.public_core(text) set schema internal;
revoke all on function internal.public_core(text) from public, anon, authenticated, service_role;
create function public.get_public_business(p_slug text) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb := internal.public_core(p_slug); b uuid := (r ->> 'id')::uuid;
begin
  return r || internal.pub_stay(b) || internal.pub_extra(b) || internal.pub_cash(b);
end $$;
alter function public.save_business(uuid, jsonb) rename to save_core;
alter function public.save_core(uuid, jsonb) set schema internal;
revoke all on function internal.save_core(uuid, jsonb) from public, anon, authenticated, service_role;
create function public.save_business(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb := internal.save_core(p_business_id, p);                  -- права й блокування вже перевірено тут
begin
  perform internal.save_stay(p_business_id, p); perform internal.save_extra(p_business_id, p); perform internal.save_cash(p_business_id, p);
  return r;
end $$;
revoke all on function public.app_config(uuid), public.save_business(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.app_config(uuid), public.save_business(uuid, jsonb) to authenticated;
revoke all on function public.get_public_business(text) from public, anon, authenticated;
grant execute on function public.get_public_business(text) to anon, authenticated;

alter function internal.visit_json(uuid) rename to visit_core;
create function internal.visit_json(p_visit uuid) returns jsonb language sql stable as $$ select internal.visit_core(p_visit) || internal.visit_more(p_visit) $$;
alter function internal.staff_visits(uuid[]) rename to staff_core;
create function internal.staff_visits(p_ids uuid[]) returns table (id uuid, starts_at timestamptz, j json) language sql stable as $$
  -- порожнє не зливаємо: у календарі тисячі візитів, і зайве перетворення помітне
  select x.id, x.starts_at, case when m.j = '{}' then x.j else (x.j::jsonb || m.j)::json end
  from internal.staff_core(p_ids) x cross join lateral (select internal.visit_more(x.id) j offset 0) m $$;

-- ---------- Після запису: спільне для послуг і для проживання --------------
create function internal.after_booking(r jsonb, p_client jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- r = відповідь internal.book. Знижки → передоплата → лист із підтвердженням. Безпечно повторювати.
declare em text := nullif(lower(btrim(p_client ->> 'email')), ''); v uuid := (r ->> 'visit_id')::uuid; tok text := r ->> 'manage_token';
begin
  perform internal.booked_extra(v, p_client);
  r := r || internal.visit_json(v) || internal.prepay_begin(v, tok);
  if em is not null and tok is not null then
    begin
      insert into internal.mail (visit_id, email, manage) values (v, em, tok) on conflict do nothing;
      -- Чекаємо на передоплату: «Ви записані» піде, коли гроші надійдуть
      if found and (select pay_until is null from public.visits where id = v) then insert into internal.outbox (kind, visit_id) values ('confirm', v); end if;
      if p_client -> 'promo' = 'true' then
        update public.clients c set promo_at = now(), promo_email = em from public.visits x where x.id = v and c.id = x.client_id and c.promo_at is null;
      end if;
    exception when others then raise warning 'after_booking mail: %', sqlerrm;
    end;
  end if;
  return r;
end $$;

create or replace function public.create_booking(p_business_id uuid, p_client jsonb, p_items jsonb, p_start timestamptz,
  p_idempotency_key text, p_location_id uuid default null, p_expected_total bigint default null, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_items: [{service_id, staff_ids?[], resource_ids?[], level_id?, duration_min?, parallel?}] — послідовно або parallel.
-- p_client.promo = true: клієнт сам поставив позначку «хочу отримувати запрошення»; діє лише разом із поштою.
begin
  return internal.after_booking(internal.book(p_business_id, p_location_id, p_client, p_items, array[p_start], p_idempotency_key, true, false,
                                              p_expected_total, p_comment, null, false), p_client);
end $$;

create or replace function internal.notify_tick() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare f text;
begin
  -- Кожна можливість має свою функцію; помилка однієї не зупиняє решту
  foreach f in array array['tick_digest', 'tick_wait', 'tick_reviews', 'tick_prepay', 'tick_stay', 'tick_extra', 'tick_cash'] loop
    begin
      if to_regprocedure('internal.' || f || '()') is not null then execute 'select internal.' || f || '()'; end if;
    exception when others then raise warning '%: %', f, sqlerrm;
    end;
  end loop;
  -- Не нагадуємо, якщо клієнт дізнався час менш ніж за 26 годин до візиту: лист уже був щойно
  with due as (
    update internal.mail m set reminded_for = v.starts_at from public.visits v
    where v.id = m.visit_id and v.status = 'confirmed' and v.starts_at > now() + interval '2 hours' and v.starts_at <= now() + interval '24 hours'
      and m.told_at <= v.starts_at - interval '26 hours' and m.reminded_for is distinct from v.starts_at
    returning m.visit_id)
  insert into internal.outbox (kind, visit_id) select 'reminder', visit_id from due;
  delete from internal.mail m using public.visits v where v.id = m.visit_id and v.ends_at < now() - interval '1 day';
  delete from internal.outbox where created_at < now() - interval '3 days';
  delete from internal.events where at < now() - interval '30 days';
  if exists (select from internal.outbox where done_at is null and next_at <= now()) then perform internal.poke(); end if;
end $$;


do $$ declare f text; begin
  foreach f in array array['stay', 'extra', 'cash'] loop
    execute format('revoke all on function internal.cfg_%1$s(uuid, boolean), internal.pub_%1$s(uuid), internal.vis_%1$s(uuid), internal.save_%1$s(uuid, jsonb) from public, anon, authenticated', f);
  end loop;
end $$;
revoke all on function internal.booked_extra(uuid, jsonb), internal.visit_more(uuid), internal.visit_json(uuid), internal.staff_visits(uuid[]), internal.after_booking(jsonb, jsonb) from public, anon, authenticated;
