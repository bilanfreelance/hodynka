-- Версія 2.1, оренда: одне місце і на ночі, і на години; власні години місця; без денної межі записів; листи й посилання для записів, які зробив заклад.
--
-- НОЧІ Й ГОДИНИ. Обʼєкт = ресурс. Рядків units у нього один або два: «ночі» й «години», кожен зі своєю послугою, ціною й правилами.
-- Зайнятість тримає спільний ресурс, тож ніч і години не перетнуться НІКОЛИ, хоч хто й звідки записує (allocations_no_overlap).
-- Спільне (назва, фото, правила, карта, коди…) однакове в обох рядках: за цим стежить save_unit. pair у відповідях = інший рядок того самого обʼєкта.

-- Дрібна правка великої функції: замінюємо рівно один відомий шматок. Не знайшли або знайшли двічі = міграція зупиниться
create function internal.patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn::regprocedure); n int := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
begin
  if n <> 1 then raise exception 'patch %: знайдено % разів: %', p_fn, n, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.units'::regclass and (contype = 'c' and pg_get_constraintdef(oid) like '%kind%' or contype = 'u' and pg_get_constraintdef(oid) = 'UNIQUE (resource_id)') loop
    execute format('alter table public.units drop constraint %I', c);
  end loop;
end $$;
alter table public.units add constraint units_kind_check check (kind in ('cabin', 'flat', 'bed', 'bunk', 'dome', 'tent', 'sauna', 'tub', 'gazebo', 'pool', 'hall', 'studio', 'office', 'court', 'other'));
create unique index units_resource_mode on public.units (resource_id, mode);

create function internal.pair_of(u public.units) returns uuid language sql stable as $$
  select w.id from public.units w where w.resource_id = u.resource_id and w.mode <> u.mode and w.gone_at is null $$;

create or replace function internal.unit_kind(p_kind text) returns jsonb language sql immutable as $$
  select case p_kind when 'cabin' then '{"by":"night","name":"Будиночок","guests":4,"price":2000}' when 'flat' then '{"by":"night","name":"Квартира","guests":4,"price":1500}'
    when 'bed' then '{"by":"night","name":"Номер","guests":2,"price":1000}' when 'bunk' then '{"by":"night","name":"Ліжко","guests":1,"price":400}' when 'dome' then '{"by":"night","name":"Купол","guests":2,"price":2500}'
    when 'tent' then '{"by":"night","name":"Намет","guests":2,"price":500}' when 'sauna' then '{"by":"hour","name":"Сауна","guests":6,"price":700,"min_hours":2,"gap_min":30}' when 'tub' then '{"by":"hour","name":"Чан","guests":6,"price":600,"min_hours":2,"gap_min":30}'
    when 'gazebo' then '{"by":"hour","name":"Альтанка","guests":10,"price":250,"min_hours":2,"gap_min":30}' when 'pool' then '{"by":"hour","name":"Басейн","guests":10,"price":500,"gap_min":15}'
    when 'hall' then '{"by":"hour","name":"Зал","guests":20,"price":400}' when 'studio' then '{"by":"hour","name":"Студія","guests":8,"price":500}' when 'office' then '{"by":"hour","name":"Кабінет","guests":3,"price":150}'
    when 'court' then '{"by":"hour","name":"Корт","guests":4,"price":300}' when 'other' then '{"by":"night","name":"Обʼєкт","guests":2,"price":1000}' end::jsonb
$$;

alter function internal.unit_json(public.units, boolean) rename to unit_core;
create function internal.unit_json(u public.units, p_team boolean) returns jsonb language sql stable as $$
  select internal.unit_core(u, p_team) || jsonb_build_object('pair', internal.pair_of(u),
    'week', case when r.own_hours then internal.week(r.location_id, r.id) end)               -- власні години; null = як у закладу
  from public.resources r where r.id = u.resource_id $$;

-- ---------- Збереження обʼєкта -------------------------------------------
alter function public.save_unit(uuid, jsonb) rename to save_unit_core;
alter function public.save_unit_core(uuid, jsonb) set schema internal;
revoke all on function internal.save_unit_core(uuid, jsonb) from public, anon, authenticated, service_role;
select internal.patch('internal.save_unit_core(uuid,jsonb)', $p$if u.kind = 'other' then u.mode := internal.jtext(p, 'by', 5, u.mode); end if;$p$, $p$u.mode := internal.jtext(p, 'by', 5, u.mode);$p$);
select internal.patch('internal.save_unit_core(uuid,jsonb)', $p$if internal.unit_kind(u.kind) is null or u.kind <> 'other' and internal.unit_kind(u.kind) ->> 'by' <> u.mode then$p$, $p$if internal.unit_kind(u.kind) is null then$p$);

-- Спільне з рядка p_from у його пару
create function internal.sync_pair(p_from uuid) returns void language plpgsql as $$
declare s public.units; w public.units;
begin
  select * into s from public.units where id = p_from;
  select * into w from public.units where id = internal.pair_of(s);
  if w.id is null then return; end if;
  w.kind := s.kind; w.name := s.name; w.note := s.note; w.guests := s.guests; w.guests_in := least(case when w.mode = 'hour' then s.guests else w.guests_in end, s.guests); w.cancel_hours := s.cancel_hours; w.amenities := s.amenities; w.rules := s.rules;
  w.photos := s.photos; w.link := s.link; w.map := s.map; w.hidden := s.hidden; w.sort := s.sort; w.arrival := s.arrival; w.door_code := s.door_code; w.wifi_name := s.wifi_name; w.wifi_pass := s.wifi_pass;
  perform set_config('hodynka.unit', 'on', true);
  perform internal.put_unit(w);
  perform set_config('hodynka.unit', '', true);
end $$;

-- Одне з двох більше не здаємо. Чинні бронювання треба спершу перенести чи скасувати
create function internal.drop_mode(p_unit uuid) returns void language plpgsql as $$
declare u public.units; n int;
begin
  select * into u from public.units where id = p_unit;
  select count(distinct i.visit_id) into n from public.allocations a join public.visit_items i on i.id = a.visit_item_id where a.resource_id = u.resource_id and i.service_id = u.service_id and a.active and upper(a.core) > now();
  if n > 0 then perform internal.fail('UNIT_HAS_STAYS', n::text); end if;
  perform set_config('hodynka.unit', 'on', true);
  update public.units set gone_at = now(), dirty = false where id = u.id;
  update public.services set active = false, online = false where id = u.service_id;
  update public.packages set active = false where hour_unit_id = u.id;
  perform set_config('hodynka.unit', '', true);
end $$;

create function internal.put_pair(p_unit uuid, p jsonb) returns void language plpgsql as $$
declare u public.units; w public.units; rq uuid; t jsonb;
begin
  perform internal.only_keys(p, '{price,price_weekend,cleaning,deposit,extra_guest,guests_in,min_nights,min_nights_weekend,min_hours,max_hours,gap_min,check_in,check_out}', 'pair');
  select * into u from public.units where id = p_unit;
  select * into w from public.units where resource_id = u.resource_id and mode <> u.mode;
  perform set_config('hodynka.unit', 'on', true);
  if w.id is null then
    w := u; w.id := gen_random_uuid(); w.service_id := gen_random_uuid(); w.mode := case u.mode when 'night' then 'hour' else 'night' end; w.created_at := clock_timestamp();
    insert into public.services (id, business_id, name, online, sort) values (w.service_id, u.business_id, u.name, false, 100000 + u.sort);
    insert into public.service_segments (business_id, service_id, pos, minutes, staff_busy, equipment_busy) values (u.business_id, w.service_id, 0, 60, false, false);
    insert into public.service_resource_requirements (business_id, service_id, kind, qty) values (u.business_id, w.service_id, 'room', 1) returning id into rq;
    insert into public.requirement_resources (business_id, requirement_id, resource_id) values (u.business_id, rq, u.resource_id);
    insert into public.units (id, business_id, resource_id, service_id, kind, mode, name, guests, guests_in, price, sort, gap_min, created_at)
      values (w.id, u.business_id, u.resource_id, w.service_id, u.kind, w.mode, u.name, u.guests, u.guests, coalesce(internal.jint(p, 'price', 0, 10000000, null), 0), u.sort, u.gap_min, w.created_at);
    if not p ? 'price' then perform internal.fail('BAD_INPUT', 'pair.price'); end if;
  elsif w.gone_at is not null then
    update public.units set gone_at = null where id = w.id;
    update public.services set active = true where id = w.service_id;
  end if;
  perform set_config('hodynka.unit', '', true);
  perform internal.save_unit_core(u.business_id, p || jsonb_build_object('id', w.id));
end $$;

create function public.save_unit(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- pair: {price, …} = здаю також інакше (ночі ↔ години) з цими умовами; null = більше не здаю. drop: true = лишити тільки pair, а цей рядок прибрати.
-- week: власні години роботи обʼєкта або null (як у закладу); немає week = не чіпати. Немає pair = не чіпати. Спільні поля завжди однакові в обох.
declare r jsonb := internal.save_unit_core(p_business_id, p - '{pair,drop,week}'::text[]); x uuid; w uuid; u public.units;
begin
  for x in select e::uuid from jsonb_array_elements_text(r -> 'ids') e loop
    select * into u from public.units where id = x;
    if p ? 'pair' then
      w := internal.pair_of(u);
      if p -> 'pair' = 'null' then
        if w is not null then perform internal.drop_mode(w); end if;
      else perform internal.put_pair(x, p -> 'pair'); end if;
    end if;
    perform internal.sync_pair(x);
    if p ? 'week' then r := r || public.save_hours(p_business_id, u.resource_id, p -> 'week'); end if;
    if internal.jbool(p, 'drop', false) then
      if internal.pair_of(u) is null then perform internal.fail('BAD_INPUT', 'drop'); end if;
      perform internal.drop_mode(x);
    end if;
  end loop;
  return r;
end $$;

alter function public.delete_unit(uuid) rename to delete_unit_core;
alter function public.delete_unit_core(uuid) set schema internal;
revoke all on function internal.delete_unit_core(uuid) from public, anon, authenticated, service_role;
create function public.delete_unit(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Обʼєкт зникає весь: і ночі, і години. Чинних бронювань не має бути в жодному з рядків (ресурс спільний, тож перевірка одна)
declare u public.units := internal.team_unit(p_id, '{owner,admin}'); w uuid := internal.pair_of(u); r jsonb := internal.delete_unit_core(p_id);
begin
  if w is not null then
    perform internal.drop_mode(w);
    update public.units set door_code = null, wifi_name = null, wifi_pass = null, arrival = null, photos = '{}', hidden = true where id = w;
  end if;
  return r;
end $$;

alter function public.order_units(uuid, uuid[]) rename to order_units_core;
alter function public.order_units_core(uuid, uuid[]) set schema internal;
revoke all on function internal.order_units_core(uuid, uuid[]) from public, anon, authenticated, service_role;
create function public.order_units(p_business_id uuid, p_ids uuid[]) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Досить одного id на обʼєкт: пара стає поруч
declare r jsonb := internal.order_units_core(p_business_id, p_ids);
begin
  update public.units w set sort = u.sort from public.units u where u.business_id = p_business_id and u.id = any (p_ids) and w.resource_id = u.resource_id and w.id <> u.id and not w.id = any (p_ids);
  return r;
end $$;

-- ---------- Ціна погодинного: сезони -------------------------------------
create or replace function internal.prep(p_business uuid, p_location uuid, p_items jsonb, p_public boolean, p_load tstzrange default null) returns jsonb language plpgsql stable as $$
-- Сезонна ЦІНА (не відсоток) для «усіх» задумана за ніч: на погодинні вона переходить, лише коли ночей у закладі немає або місце названо прямо.
-- В обʼєкта, який здають і так, і так, сезон вибирають один раз; години беруть із нього відсоток
declare r jsonb := internal.prep_core(p_business, p_location, p_items, p_public, p_load); w record; u public.units; tz_ text; o uuid; nights boolean;
begin
  for w in select x.id, e.o::int - 1 k from jsonb_array_elements(p_items) with ordinality e(j, o) join public.units x on x.service_id = (e.j ->> 'service_id')::uuid and x.mode = 'hour' where not e.j ? 'snapshot' loop
    select * into u from public.units where id = w.id;
    tz_ := coalesce(tz_, internal.unit_tz(p_business)); o := internal.pair_of(u);
    nights := coalesce(nights, exists (select from public.units where business_id = p_business and mode = 'night' and gone_at is null));
    r := jsonb_set(r, array['items', w.k::text, 'rates'], jsonb_build_object('tz', tz_, 'p', u.price, 'we', u.price_weekend, 'fix', u.cleaning,
      's', (select coalesce(jsonb_agg(jsonb_build_object('f', s.from_d, 't', s.to_d, 'p', s.price, 'pc', s.percent) order by s.unit_ids = '{}', s.to_d - s.from_d, s.created_at desc, s.id), '[]')
            from public.seasons s where s.business_id = p_business and s.to_d >= current_date - 1 and (s.unit_ids = '{}' or u.id = any (s.unit_ids) or o = any (s.unit_ids))
              and (s.percent is not null or s.price is not null and o is null and (s.unit_ids <> '{}' or not nights))))) || '{"rated": true}';
  end loop;
  return r;
end $$;

-- ---------- Екрани закладу: спільний ресурс рахуємо один раз --------------
select internal.patch('public.app_stays(uuid,date,date)', $p$and u.gone_at is null and t.active and t.during && tstzrange(a, z)),$p$, $p$and u.gone_at is null and not (u.mode = 'hour' and internal.pair_of(u) is not null) and t.active and t.during && tstzrange(a, z)),$p$);
select internal.patch('public.app_stays(uuid,date,date)', $p$and u.mode = 'hour'),$p$, $p$and u.mode = 'hour' and i.service_id = u.service_id),$p$);
select internal.patch('public.app_calendar(uuid,date,date)', $p$where u.resource_id = t.resource_id and u.mode = 'night')$p$, $p$where u.resource_id = t.resource_id and u.mode = 'night' and internal.pair_of(u) is null)$p$);
select internal.patch('public.app_calendar(uuid,date,date)', $p$i.visit_id = v.id and i.pos > 1$p$, $p$i.visit_id = v.id and (i.pos > 1 or exists (select from public.units h where h.service_id = i.service_id and internal.pair_of(h) is not null))$p$);
select internal.patch('public.app_qr(uuid)', $p$x.gone_at is null where q.business_id = p_business_id));$p$, $p$x.gone_at is null where q.business_id = p_business_id and not (x.mode = 'hour' and internal.pair_of(x) is not null)));$p$);
create or replace function internal.has_unit(p_visit uuid, u public.units) returns boolean language sql stable as $$
  select exists (select from public.visit_items i join public.units w on w.service_id = i.service_id where i.visit_id = p_visit and w.resource_id = u.resource_id) $$;
do $$ declare f text; n int := 0; begin                                         -- під час проживання той самий будиночок ще й на години не пропонуємо
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc like '%h.mode = ''hour'' and h.gone_at is null and not h.hidden) else%' loop
    perform internal.patch(f, $p$h.mode = 'hour' and h.gone_at is null and not h.hidden) else$p$, $p$h.mode = 'hour' and h.gone_at is null and not h.hidden and internal.pair_of(h) is null) else$p$); n := n + 1;
  end loop;
  if n <> 1 then raise exception 'qr hours: %', n; end if;
end $$;
select internal.patch('public.start_business(text,text,text,text,text,text,boolean,jsonb)', 'jsonb_array_length(p_units) > 30', 'jsonb_array_length(p_units) > 300');

-- ---------- Без денної межі ----------------------------------------------
-- Було: 20 онлайн-записів на добу кожному новому закладу. Тепер межі немає, доки власник сам її не поставить
alter table public.businesses alter column trial_daily_limit drop not null, alter column trial_daily_limit drop default;
update public.businesses set trial_daily_limit = null where trial_daily_limit = 20;
create or replace function internal.use_quota(b public.businesses, p_n int) returns void language plpgsql as $$
declare k int;
begin
  if b.trial_daily_limit is null then return; end if;
  if p_n <= b.trial_daily_limit then
    insert into public.online_usage as u values (b.id, (now() at time zone b.tz)::date, p_n)
    on conflict (business_id, day) do update set n = u.n + p_n where u.n + p_n <= b.trial_daily_limit returning u.n into k;
    if k = b.trial_daily_limit then
      perform internal.tell(b.id, true, 'bell', 'Денну межу записів вичерпано', 'Сьогодні вже ' || k || ' онлайн-записів. До завтра сторінка запису нових не прийме. Межу можна змінити.', 'biz.settings');
    end if;
    if k is not null then return; end if;
  end if;
  perform internal.fail('DAILY_LIMIT', b.trial_daily_limit::text);
end $$;

-- ---------- Місця для 2.1: додати до налаштувань, сторінки запису й візиту -
-- setup: перші кроки нового закладу, що вже перевірено, наприклад {"prices": true}; null = кроки пройдено
alter table public.businesses add column setup jsonb check (setup is null or jsonb_typeof(setup) = 'object' and length(setup::text) < 300);
create function internal.cfg_more(p_business uuid, p_admin boolean) returns jsonb language sql stable as $$
  select jsonb_build_object('daily_limit', b.trial_daily_limit, 'setup', b.setup) from public.businesses b where b.id = p_business $$;
create function internal.pub_more(p_business uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function internal.save_more(p_business uuid, p jsonb) returns void language plpgsql volatile as $$
begin
  if p ? 'daily_limit' then update public.businesses set trial_daily_limit = internal.jint(p, 'daily_limit', 1, 100000, null) where id = p_business; end if;
  if p ? 'setup' then
    if jsonb_typeof(p -> 'setup') not in ('object', 'null') or length(p ->> 'setup') > 299 then perform internal.fail('BAD_INPUT', 'setup'); end if;
    update public.businesses set setup = nullif(p -> 'setup', 'null') where id = p_business;
  end if;
end $$;
select internal.patch('public.app_config(uuid)', $p$|| internal.cfg_cash(p_business_id, adm)$p$, $p$|| internal.cfg_cash(p_business_id, adm) || internal.cfg_more(p_business_id, adm)$p$);
select internal.patch('public.get_public_business(text)', $p$|| internal.pub_cash(b)$p$, $p$|| internal.pub_cash(b) || internal.pub_more(b)$p$);
select internal.patch('public.save_business(uuid,jsonb)', $p$perform internal.save_cash(p_business_id, p);$p$, $p$perform internal.save_cash(p_business_id, p); perform internal.save_more(p_business_id, p);$p$);

-- ---------- Записав заклад: клієнт теж дістає лист, а в SMS є посилання ----
create table internal.links (visit_id uuid primary key references public.visits on delete cascade, manage text not null);
alter table internal.links enable row level security;
revoke all on internal.links from public, anon, authenticated;
create function internal.after_staff(r jsonb, p_client jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v uuid := (r ->> 'visit_id')::uuid; tok text := r ->> 'manage_token'; em text;
begin
  if tok is null then return r; end if;
  insert into internal.links values (v, tok) on conflict do nothing;
  select coalesce(nullif(lower(btrim(p_client ->> 'email')), ''), c.email) into em from public.visits x join public.clients c on c.id = x.client_id where x.id = v and x.starts_at > now();
  if em is not null then
    insert into internal.mail (visit_id, email, manage) values (v, em, tok) on conflict do nothing;
    if found then insert into internal.outbox (kind, visit_id) values ('confirm', v); perform internal.poke(); end if;
  end if;
  return r;
exception when others then raise warning 'after_staff: %', sqlerrm; return r;        -- запис важливіший за лист
end $$;
alter function public.staff_create(uuid, jsonb, jsonb, timestamptz, boolean, text, uuid, text) rename to staff_create_core;
alter function public.staff_create_core(uuid, jsonb, jsonb, timestamptz, boolean, text, uuid, text) set schema internal;
revoke all on function internal.staff_create_core(uuid, jsonb, jsonb, timestamptz, boolean, text, uuid, text) from public, anon, authenticated, service_role;
create function public.staff_create(p_business_id uuid, p_client jsonb, p_items jsonb, p_start timestamptz, p_allow_outside_hours boolean default true, p_idempotency_key text default null, p_location_id uuid default null,
  p_staff_notes text default null) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin return internal.after_staff(internal.staff_create_core(p_business_id, p_client, p_items, p_start, p_allow_outside_hours, p_idempotency_key, p_location_id, p_staff_notes), p_client); end $$;
select internal.patch('public.staff_stay(uuid,jsonb,jsonb,text,bigint,text)', 'return internal.put_stay(p_business_id, p_client, p, p_idempotency_key, false, p_expected_total, null, p_staff_notes);',
  'return internal.after_staff(internal.put_stay(p_business_id, p_client, p, p_idempotency_key, false, p_expected_total, null, p_staff_notes), p_client);');

-- «Так, буду»: клієнт підтвердив у листі. Мовчання нічого не скасовує
alter table public.visits add column yes_at timestamptz;
create function internal.yes_reset() returns trigger language plpgsql as $$ begin new.yes_at := null; return new; end $$;
create trigger yes_reset before update of starts_at on public.visits for each row when (new.starts_at <> old.starts_at) execute function internal.yes_reset();
create function public.visit_yes(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.lock_visit(p_visit_id);
begin
  if internal.access(v, p_token) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  if v.status <> 'confirmed' or v.starts_at <= now() then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  update public.visits set yes_at = now() where id = v.id and yes_at is null;
  return internal.visit_json(v.id);
end $$;
revoke all on function public.visit_yes(uuid, text) from public, anon, authenticated;
grant execute on function public.visit_yes(uuid, text) to anon, authenticated, service_role;

create function internal.vis_day(p_visit uuid) returns jsonb language sql stable as $$
  select case when v.yes_at is null then '{}' else jsonb_build_object('yes', true) end from public.visits v where v.id = p_visit $$;
create or replace function internal.visit_more(p_visit uuid) returns jsonb language sql stable as $$
  select internal.vis_stay(p_visit) || internal.vis_extra(p_visit) || internal.vis_cash(p_visit) || internal.vis_day(p_visit) $$;
create or replace function internal.staff_visits(p_ids uuid[]) returns table (id uuid, starts_at timestamptz, j json) language sql stable as $$
  select x.id, x.starts_at, case when s.visit_id is not null or v.yes_at is not null or exists (select from internal.visit_parts p where p.visit_id = x.id)
      or exists (select from public.visit_items i where i.visit_id = x.id and i.hour_unit is not null) then (x.j::jsonb || internal.visit_more(x.id))::json
      when t.till is not null then (rtrim(x.j::text, '}') || ', "till":' || to_json(t.till) || '}')::json else x.j end
  from internal.staff_core(p_ids) x join public.visits v on v.id = x.id left join public.stays s on s.visit_id = x.id left join internal.visit_till t on t.visit_id = x.id $$;

-- Картка запису: посилання для клієнта (його вставляємо в готове SMS)
alter function public.app_visit(uuid) rename to app_visit_core;
alter function public.app_visit_core(uuid) set schema internal;
revoke all on function internal.app_visit_core(uuid) from public, anon, authenticated, service_role;
create function public.app_visit(p_visit_id uuid) returns jsonb language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select to_jsonb(q.r) || jsonb_build_object('manage', coalesce((select manage from internal.links where visit_id = p_visit_id), (select manage from internal.mail where visit_id = p_visit_id)))
  from (select internal.app_visit_core(p_visit_id) r) q $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('save_unit', 'delete_unit', 'order_units', 'app_visit', 'staff_create') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); execute format('grant execute on function %s to authenticated, service_role', f.s);
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.proname in ('patch', 'pair_of', 'unit_core', 'unit_json', 'sync_pair', 'drop_mode', 'put_pair', 'cfg_more', 'pub_more', 'save_more', 'after_staff', 'yes_reset', 'vis_day') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
