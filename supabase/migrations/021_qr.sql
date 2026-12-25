-- Версія 2.0: QR-код у кожному місці, замовлення під час проживання, «Продовжити» і «Пізній виїзд».
--
-- ХТО СКАНУЄ. Код висить на стіні, тож сам він нічого не доводить: показує лише правила, зручності й контакт закладу.
-- Wi-Fi, замовлення й дати бачить поточний гість. Доказ один із двох: посилання свого бронювання (воно лежить на пристрої або вхід у кабінет)
-- або останні 4 цифри телефону чинного бронювання. Цифр лише 10 000, тому: спроби рахує база (qr_tries), відповідь однакова, чи є зараз гість, чи ні,
-- а сам пропуск слабший за посилання: діє до виїзду, не відкриває ні імені, ні суми, ні скасування. Кода дверей тут немає взагалі (лише stay_info).
--
-- ДАТИ, ПОКИ ВЛАСНИК ДУМАЄ. Не тримаємо їх, а перевіряємо знову під час підтвердження, під тим самим блокуванням, що й нове бронювання.
-- Чому: продати двічі не дасть allocations_no_overlap, а утримання або закривало б дати через чотири цифри зі стіни, або скінчилося б уночі,
-- поки власник спить, і перевіряти однаково довелося б. Хто забронював перший, того й дати; запит тоді одразу стає «вже зайнято», і гість це бачить.
-- Ціна, яку побачив гість, збережена в запиті (asks.terms): подорожчання, поки власник думає, її не змінює.
--
-- ГРОШІ. Замовлене додається до того самого бронювання. Якщо його вже оплатили на місці, ті гроші лишаються у своїй касі (visit_parts, «вже взято»),
-- а бронювання знову чекає лише на різницю. Онлайн доплати немає: prepaid = перша неповернута оплата, друга рахується помилковою (prepay_sync, 'double').

create table internal.unit_qr (
  unit_id uuid primary key references public.units on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  code text not null unique check (code ~ '^[A-Z2-9]{16}$'),
  made_at timestamptz not null default now(),
  late_own boolean not null default false,                 -- своя ціна пізнього виїзду замість спільної
  late_price bigint check (late_price between 0 and 10000000), late_until time
);
create index on internal.unit_qr (business_id);
create table internal.stay_rules (
  business_id uuid primary key references public.businesses on delete cascade,
  extend_on boolean not null default true,
  late_price bigint check (late_price between 0 and 10000000),   -- за кожну годину; null = пізнього виїзду не пропонуємо
  late_until time not null default '18:00'
);
create table internal.qr_pass (hash bytea primary key, visit_id uuid not null references public.visits on delete cascade, unit_id uuid not null references public.units on delete cascade, at timestamptz not null default clock_timestamp());
create index on internal.qr_pass (visit_id);
create index on internal.qr_pass (unit_id);
create table internal.qr_tries (unit_id uuid not null references public.units on delete cascade, net bytea, at timestamptz not null default now());
create index on internal.qr_tries (unit_id, at);
create index on internal.qr_tries (net, at);

-- addon, hour: додано до бронювання одразу, власник лише каже «зроблено» або прибирає. extend, late: діє після «так»
create table internal.asks (
  id uuid primary key,
  business_id uuid not null references public.businesses on delete cascade,
  visit_id uuid not null references public.visits on delete cascade,
  unit_id uuid not null,
  kind text not null check (kind in ('addon', 'hour', 'extend', 'late')),
  state text not null default 'new' check (state in ('new', 'yes', 'no', 'gone', 'off')),       -- gone: стало неможливо; off: гість передумав
  title text not null, want jsonb not null, sum bigint not null, gross bigint not null, lines jsonb not null, terms jsonb, base jsonb not null,
  via text not null check (via in ('link', 'qr')), key uuid not null, note text, why text,
  created_at timestamptz not null default clock_timestamp(), answered_at timestamptz, answered_by uuid,
  unique (visit_id, key)
);
create unique index asks_one on internal.asks (visit_id, kind) where state = 'new' and kind in ('extend', 'late');
create index asks_open on internal.asks (business_id) where state = 'new';

-- Уже взято на місці до того, як сума зросла. Сума візиту = онлайн + ці частини + те, що ще платити (або щойно оплачене)
create table internal.visit_parts (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  amount bigint not null check (amount > 0), till text check (till in ('cash', 'card')), at timestamptz not null
);
create index on internal.visit_parts (visit_id);
create index on internal.visit_parts (business_id);
do $$ declare t text; begin
  foreach t in array array['unit_qr', 'stay_rules', 'qr_pass', 'qr_tries', 'asks', 'visit_parts'] loop
    execute format('alter table internal.%I enable row level security', t);
    execute format('revoke all on internal.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- =====================================================================
--  ГРОШІ: «ВЖЕ ВЗЯТО»
-- =====================================================================
create function internal.taken(p_visit uuid) returns bigint language sql stable as $$ select coalesce(sum(amount), 0)::bigint from internal.visit_parts where visit_id = p_visit $$;

create or replace function internal.vis_cash(p_visit uuid) returns jsonb language sql stable as $$
  select coalesce((select jsonb_build_object('till', till) from internal.visit_till where visit_id = p_visit), '{}')
    || coalesce((select jsonb_build_object('taken', sum(amount), 'settled', (select paid_at is not null from public.visits where id = p_visit)) from internal.visit_parts where visit_id = p_visit having count(*) > 0), '{}')
$$;

-- Бронювання оплачене, а сума зараз зросте: оплачене відкладаємо частиною, далі чекаємо лише на різницю. Викликач тримає блок на візиті
create function internal.part_open(v public.visits) returns public.visits language plpgsql as $$
declare a bigint := v.total - v.prepaid - internal.taken(v.id);
begin
  if v.paid_at is null or a <= 0 then return v; end if;
  insert into internal.visit_parts (visit_id, business_id, amount, till, at) values (v.id, v.business_id, a, (select till from internal.visit_till where visit_id = v.id), v.paid_at);
  update public.visits set paid_at = null, updated_at = now() where id = v.id returning * into v;
  return v;
end $$;
-- Платити більше нічого: остання частина знову стає звичайною оплатою. Менше, ніж уже взяли, бути не може
create function internal.part_settle(p_visit uuid) returns void language plpgsql as $$
declare v public.visits; t bigint := internal.taken(p_visit); x internal.visit_parts;
begin
  if t = 0 then return; end if;
  select * into v from public.visits where id = p_visit;
  if v.total - v.prepaid < t then perform internal.fail('VISIT_PAID'); end if;
  if v.total - v.prepaid > t or v.paid_at is not null then return; end if;
  delete from internal.visit_parts where id = (select id from internal.visit_parts where visit_id = v.id order by at desc, id limit 1) returning * into x;
  update public.visits set paid_at = x.at, updated_at = now() where id = v.id;
  if x.till is not null then insert into internal.visit_till (visit_id, business_id, till) values (v.id, v.business_id, x.till) on conflict (visit_id) do update set till = excluded.till; end if;
end $$;

-- Онлайн-оплату повернули, а решту вже взяли на місці: у касі лежить лише та решта, повернуте клієнт винен знову.
-- Без цього «оплачено» накрило б і повернуте, і каса показала б гроші, яких у ній немає. Позначку зняли: усе стає, як було
alter function internal.prepay_sync(uuid) rename to prepay_sync_core;
create function internal.prepay_sync(p_visit uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; s bigint; t bigint;
begin
  select * into v from public.visits where id = p_visit;
  select amount into s from internal.prepay_orders where visit_id = p_visit and paid_at is not null and returned_at is null order by paid_at, id limit 1;
  if coalesce(s, 0) < v.prepaid and v.status <> 'cancelled' and v.paid_at is not null then
    if v.total > v.prepaid then perform internal.part_open(v);
    else update public.visits set paid_at = null, updated_at = now() where id = v.id; end if;              -- решту закрили знижкою чи абонементом: «оплачено» стояло саме, на місці нічого не брали
  elsif s > v.prepaid and v.status <> 'cancelled' then
    perform internal.part_open(v);                                                                         -- за все взяли на місці, а потім дійшла ще й онлайн-оплата: готівка з каси від цього не зникає
  end if;
  perform internal.prepay_sync_core(p_visit);
  t := internal.taken(p_visit); select * into v from public.visits where id = p_visit;
  if t > 0 and v.total - v.prepaid = t then perform internal.part_settle(p_visit); end if;
end $$;

-- «Уже взято» буває й у звичайного запису, не лише в проживання
create or replace function internal.staff_visits(p_ids uuid[]) returns table (id uuid, starts_at timestamptz, j json) language sql stable as $$
  select x.id, x.starts_at, case when s.visit_id is not null or exists (select from internal.visit_parts p where p.visit_id = x.id)
      or exists (select from public.visit_items i where i.visit_id = x.id and i.hour_unit is not null) then (x.j::jsonb || internal.visit_more(x.id))::json
      when t.till is not null then (rtrim(x.j::text, '}') || ', "till":' || to_json(t.till) || '}')::json else x.j end
  from internal.staff_core(p_ids) x left join public.stays s on s.visit_id = x.id left join internal.visit_till t on t.visit_id = x.id $$;

-- Знижки й сертифікати: частину грошей уже взято, тож спершу «Повернути», як і в оплаченого
create or replace function internal.money_visit(p_visit uuid) returns public.visits language plpgsql as $$
declare v public.visits := internal.lock_visit(p_visit);
begin
  if v.id is null or not internal.has_role(v.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_role(v.business_id, '{owner,admin,receptionist}');
  if v.status in ('cancelled', 'waitlisted') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until is not null then perform internal.fail('WAITS_PREPAY'); end if;
  if v.paid_at is not null and v.total > v.prepaid or internal.taken(v.id) > 0 then perform internal.fail('VISIT_PAID'); end if;
  return v;
end $$;

create or replace function public.set_visit_paid(p_visit_id uuid, p_paid boolean, p_till text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- version не росте: оплата не заважає паралельному перенесенню.
-- p_till: cash | card, куди прийшли гроші. Уже оплачено: можна виправити касу. Без p_till нічого не вигадуємо, лишається «не вказано»
-- false: спершу знімає останню оплату, а коли її вже немає, те, що взяли раніше (visit_parts)
declare v public.visits := internal.lock_visit(p_visit_id);
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  if p_paid is null then perform internal.fail('BAD_INPUT', 'paid'); end if;
  perform internal.need_till(p_till);
  if p_paid and v.status in ('cancelled', 'waitlisted') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if not p_paid and v.paid_at is null then delete from internal.visit_parts where visit_id = v.id; end if;
  -- Гроші вже взяли на місці: передоплати більше не чекаємо, інакше за кілька хвилин база скасувала б оплачений запис
  if p_paid and v.pay_until is not null then update public.visits set pay_until = null, updated_at = now() where id = v.id; end if;
  if p_paid <> (v.paid_at is not null) then update public.visits set paid_at = case when p_paid then now() end, updated_at = now() where id = v.id; end if;
  if p_paid and p_till is not null then
    insert into internal.visit_till (visit_id, business_id, till) values (v.id, v.business_id, p_till) on conflict (visit_id) do update set till = excluded.till;
  end if;
  return jsonb_build_object('visit_id', v.id, 'paid', p_paid) || internal.vis_cash(v.id);
end $$;

alter function internal.till_moves(uuid, text, date, boolean) rename to till_moves_core;
create function internal.till_moves(p_business uuid, p_tz text, p_today date, p_known boolean)
returns table (kind text, id uuid, till text, sum bigint, d date, at timestamptz, name text, note text) language sql stable as $$
  select k.kind, k.id, k.till, case when k.kind = 'visit' then k.sum - internal.taken(k.id) else k.sum end, k.d, k.at, k.name, k.note
    from internal.till_moves_core(p_business, p_tz, p_today, p_known) k
  union all
  select 'part', p.id, p.till, p.amount, (p.at at time zone p_tz)::date, p.at, v.client_name, (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = v.id)
    from internal.visit_parts p join public.visits v on v.id = p.visit_id
    where p.business_id = p_business and v.status <> 'cancelled' and (not p_known or p.till is not null)
$$;

alter function public.app_cash(uuid, date, text, int) rename to app_cash_core; alter function public.app_cash_core(uuid, date, text, int) set schema internal;
create function public.app_cash(p_business_id uuid, p_month date default null, p_till text default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Частини оплати (visit_parts) лічаться з візитами, а в «звідки дохід» переходять до своєї каси. У списку: kind 'part' і visit_id
declare r jsonb := internal.app_cash_core(p_business_id, p_month, p_till, p_limit); tz text; m date := (r ->> 'month')::date; z date := (m + interval '1 month')::date; x record;
begin
  if not exists (select from internal.visit_parts where business_id = p_business_id) then return r; end if;
  tz := internal.loc_tz(internal.main_location(p_business_id));
  for x in select k.till, sum(k.sum) s from internal.till_moves(p_business_id, tz, (r ->> 'today')::date, true) k where k.kind = 'part' and k.d >= m and k.d < z group by 1 loop
    r := jsonb_set(r, array['tills', x.till, 'visits'], to_jsonb((r #>> array['tills', x.till, 'visits'])::bigint + x.s));
  end loop;
  for x in select q.b, sum(q.s) s from (
      select coalesce(p.till, 'none') b, p.amount s, v.id from internal.income(p_business_id, m::timestamp at time zone tz, z::timestamp at time zone tz) i join public.visits v on v.id = i.visit_id join internal.visit_parts p on p.visit_id = v.id where i.kind = 'visit'
      union all
      select case when v.paid_at is null then 'unpaid' else coalesce(t.till, 'none') end, -p.amount, v.id from internal.income(p_business_id, m::timestamp at time zone tz, z::timestamp at time zone tz) i join public.visits v on v.id = i.visit_id join internal.visit_parts p on p.visit_id = v.id
        left join internal.visit_till t on t.visit_id = v.id where i.kind = 'visit') q group by 1 loop
    r := jsonb_set(r, array['from', x.b], to_jsonb((r #>> array['from', x.b])::bigint + x.s));
  end loop;
  return jsonb_set(r, '{list}', (select coalesce(jsonb_agg(case when e ->> 'kind' = 'part' then e || jsonb_build_object('visit_id', (select visit_id from internal.visit_parts where id = (e ->> 'id')::uuid)) else e end order by o), '[]') from jsonb_array_elements(r -> 'list') with ordinality t(e, o)));
end $$;

alter function public.set_till(uuid, text, uuid, text) rename to set_till_core; alter function public.set_till_core(uuid, text, uuid, text) set schema internal;
create function public.set_till(p_business_id uuid, p_kind text, p_id uuid, p_till text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if p_kind is distinct from 'part' then return internal.set_till_core(p_business_id, p_kind, p_id, p_till); end if;
  perform internal.need_role(p_business_id, '{owner}'); perform internal.need_till(p_till);
  update internal.visit_parts set till = p_till where id = p_id and business_id = p_business_id;
  if not found then perform internal.fail('NOT_FOUND'); end if;
  return jsonb_build_object('id', p_id, 'till', p_till);
end $$;

-- =====================================================================
--  ЦІНА Й ЗМІНА ПРОЖИВАННЯ
-- =====================================================================
-- Замовлене під час проживання лежить у stays.ask.extras готовими рядками {o,id,t,n,qty,price,sum}: «на ніч» тут рахує лише ночі, що лишилися.
-- Через stay_input воно не проходить, тож від браузера прийти не може
alter function internal.stay_calc(public.businesses, jsonb, boolean, public.stays) rename to stay_calc_core;
create function internal.stay_calc(b public.businesses, p jsonb, p_public boolean, s public.stays) returns jsonb language plpgsql stable as $$
declare c jsonb := internal.stay_calc_core(b, p, p_public, s); x bigint; t bigint;
begin
  if coalesce(jsonb_array_length(p -> 'extras'), 0) = 0 then return c; end if;
  select sum((e ->> 'sum')::bigint) into x from jsonb_array_elements(p -> 'extras') e; t := (c ->> 'total')::bigint + x;
  c := c || jsonb_build_object('total', t, 'lines', (c -> 'lines') || (select jsonb_agg(jsonb_build_object('t', e -> 't', 'n', e -> 'n', 'price', e -> 'price', 'sum', e -> 'sum', 'kind', 'addon') order by o) from jsonb_array_elements(p -> 'extras') with ordinality q(e, o)));
  if c -> 'prepay' <> 'null' then c := jsonb_set(c, '{prepay,amount}', to_jsonb(internal.prepay_sum(t, b.prepay_percent))); end if;
  return jsonb_set(c, '{_,items,0,price}', to_jsonb((c #>> '{_,items,0,price}')::bigint + x));
end $$;

create function internal.stay_keep(p_visit uuid, p_items jsonb) returns void language plpgsql as $$
-- Абонемент закриває певну послугу візиту. Рядки візиту переписуються за порядком, тож спершу ставимо кожен на нове місце:
-- сауна лишається сауною, хоч перед нею й додали чан. Послуги, якої вже немає, заняття повертається на абонемент
declare e jsonb; o int; x uuid;
begin
  update public.visit_items set pos = pos + 1000 where visit_id = p_visit and pos > 1;
  for e, o in select y, z from jsonb_array_elements(p_items) with ordinality q(y, z) where z > 1 order by z loop
    select i.id into x from public.visit_items i where i.visit_id = p_visit and i.pos > 1000 and i.service_id = (e ->> 'service_id')::uuid order by i.starts_at <> (e ->> 'start')::timestamptz, i.pos limit 1;
    if x is not null then update public.visit_items set pos = o where id = x; end if;
  end loop;
  delete from public.pass_uses u using public.visit_items i, public.passes p where u.visit_id = p_visit and i.id = u.item_id and i.pos = 1 and p.id = u.pass_id
    and p.service_ids <> '{}' and not (p_items #>> '{0,service_id}')::uuid = any (p.service_ids);
end $$;

create function internal.stay_put(v public.visits, s public.stays, i jsonb, c jsonb, old uuid[], p_tell boolean) returns void language plpgsql as $$
-- Записати пораховане (stay_calc) у бронювання. Блоки на візиті, проживанні й ресурсах уже є, права й гроші перевірив викликач
declare f bigint := v.total + v.discount + v.covered; nf bigint := (c ->> 'total')::bigint; items jsonb := c #> '{_,items}'; moved boolean; uses boolean := exists (select from public.pass_uses where visit_id = v.id and item_id is not null);
begin
  perform internal.free_visit(v.id);
  if uses then v := internal.part_open(v); perform internal.stay_keep(v.id, items); end if;                                             -- заняття може повернутися на абонемент, і тоді доплата зросте
  delete from public.allocations a using public.visit_items x where x.visit_id = v.id and x.pos > jsonb_array_length(items) and a.visit_item_id = x.id;
  delete from public.visit_item_resources r using public.visit_items x where x.visit_id = v.id and x.pos > jsonb_array_length(items) and r.visit_item_id = x.id;
  delete from public.visit_items where visit_id = v.id and pos > jsonb_array_length(items);
  update public.visit_items x set service_id = (e ->> 'service_id')::uuid, service_name = e ->> 'name', price = (e ->> 'price')::bigint, duration_min = (e ->> 'dur')::int, parallel = (e ->> 'parallel')::boolean
    from jsonb_array_elements(items) with ordinality t(e, o) where x.visit_id = v.id and x.pos = o;
  perform internal.stay_store(v.id, items);
  moved := (s.from_d = (c ->> 'from')::date) and (s.to_d, s.unit_id) is distinct from ((c ->> 'to')::date, (c ->> 'unit_id')::uuid);
  if s.state = 'in' and s.unit_id <> (c ->> 'unit_id')::uuid then update public.units set dirty = true where id = s.unit_id; end if;       -- переселили: у старому місці вже жили
  update public.stays set unit_id = (c ->> 'unit_id')::uuid, from_d = (c ->> 'from')::date, to_d = (c ->> 'to')::date, out_at = (c #>> '{_,out_at}')::timestamptz, guests = (c ->> 'guests')::int, kids = (c ->> 'kids')::int,
      check_in = (c ->> 'check_in')::time, check_out = (c ->> 'check_out')::time, late_out = (c ->> 'late_out')::time, ask = i, terms = c #> '{_,terms}', hours = c #> '{_,hours}', lines = c -> 'lines',
      deposit = case when deposit_state = 'none' then (c ->> 'deposit')::bigint else deposit end where visit_id = v.id;
  if nf <> f or uses then                                                                                                              -- знижка й абонементи лишаються, перераховуємо від нової вартості
    update public.visits set total = nf, discount = 0, covered = 0, paid_at = case when v.total <= v.prepaid then null else paid_at end where id = v.id;
    perform internal.reprice(v.id, v.discount_rate, v.discount);
    perform internal.part_settle(v.id);
  end if;
  update public.visits set version = version + 1, updated_at = now() where id = v.id;
  perform internal.refill_blocks(old);
  -- Про новий день заїзду лист надсилає журнал візитів; тут ті зміни, яких він не бачить
  if p_tell and moved and exists (select from internal.mail where visit_id = v.id) then
    delete from internal.outbox where visit_id = v.id and kind = 'moved' and done_at is null and tries = 0;
    insert into internal.outbox (kind, visit_id) values ('moved', v.id);
    perform internal.poke();
  end if;
end $$;

-- Та сама функція, що в 018: перевірки без змін, запис винесено в stay_put, щоб замовлення й продовження йшли тим самим шляхом
create or replace function public.stay_change(p_visit_id uuid, p jsonb, p_token text default null, p_expected_version int default null, p_expected_total bigint default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Інші дати, інше місце, гості, додаткове, години сауни, пізній виїзд (лише команда). У p лише те, що змінюється.
declare v public.visits := internal.lock_visit(p_visit_id); who text := internal.access(v, p_token); b public.businesses; s public.stays; i jsonb; c jsonb; old uuid[]; f bigint; nf bigint;
begin
  if who = 'staff' then perform internal.need_role(v.business_id, '{owner,admin,receptionist}'); end if;
  select * into s from public.stays where visit_id = v.id for no key update;
  if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  select * into b from public.businesses where id = v.business_id;
  i := s.ask || internal.stay_input(p, internal.unit_tz(b.id), who = 'staff');
  if i = s.ask then return case who when 'staff' then public.app_visit(v.id) else internal.visit_json(v.id) end; end if;            -- повторне натискання
  if v.status <> 'confirmed' or s.state = 'out' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until is not null then perform internal.fail('WAITS_PREPAY'); end if;
  if p_expected_version is not null and p_expected_version <> v.version then perform internal.fail('VERSION_CONFLICT', v.version::text); end if;
  if who = 'client' and (now() > internal.deadline(v.id) or s.state <> 'booked') then perform internal.fail('TOO_LATE'); end if;
  old := internal.visit_resources(v.id);
  perform internal.lock_resources(old || internal.stay_resources(b.id, i));
  c := internal.stay_calc(b, i, who = 'client', s);
  if c ->> 'why' is not null then perform internal.fail(c ->> 'why', c ->> 'hint'); end if;
  f := v.total + v.discount + v.covered; nf := (c ->> 'total')::bigint;
  if p_expected_total is not null and p_expected_total <> nf then perform internal.fail('PRICE_CHANGED', nf::text); end if;
  if nf <> f and v.paid_at is not null and v.total > v.prepaid then perform internal.fail('VISIT_PAID'); end if;
  if nf < v.prepaid then perform internal.fail('PREPAID_MORE', v.prepaid::text); end if;
  perform internal.stay_put(v, s, i, c, old, true);
  return case who when 'staff' then public.app_visit(v.id) else internal.visit_json(v.id) end;
end $$;

-- =====================================================================
--  ДРІБНЕ
-- =====================================================================
create function internal.qr_code() returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(b, n) % 32, 1), '') from (select sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())) b) s, generate_series(0, 15) n $$;
create function internal.day_ua(d date) returns text language sql immutable as $$
  select extract(day from d)::int || ' ' || (array['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'])[extract(month from d)::int] $$;
create function internal.nights_ua(n int) returns text language sql immutable as $$
  select n || case when n % 10 = 1 and n % 100 <> 11 then ' ніч' when n % 10 between 2 and 4 and n % 100 not between 12 and 14 then ' ночі' else ' ночей' end $$;
create function internal.sum_ua(n bigint, p_cur text) returns text language sql immutable as $$ select translate(to_char(n, 'FM999,999,999,990'), ',', ' ') || ' ' || case p_cur when 'UAH' then '₴' else p_cur end $$;

-- Гість зараз тут: заїхав (настав час або заклад позначив «Приїхали») і ще не виїхав
create function internal.is_here(v public.visits) returns boolean language sql stable as $$
  select v.status in ('confirmed', 'cancel_requested') and v.pay_until is null and coalesce(
    (select s.state <> 'out' and s.out_at > now() and (s.state = 'in' or v.starts_at <= now()) from public.stays s where s.visit_id = v.id), v.starts_at <= now() and v.ends_at > now()) $$;
create function internal.has_unit(p_visit uuid, u public.units) returns boolean language sql stable as $$ select exists (select from public.visit_items i where i.visit_id = p_visit and i.service_id = u.service_id) $$;

create function internal.late_rule(p_unit uuid) returns table (price bigint, until time) language sql stable as $$
  select case when q.late_own then q.late_price else r.late_price end, coalesce(case when q.late_own then q.late_until end, r.late_until, '18:00')
  from public.units u left join internal.unit_qr q on q.unit_id = u.id left join internal.stay_rules r on r.business_id = u.business_id where u.id = p_unit $$;

create function internal.more_gate(v public.visits, p_token text) returns text language plpgsql stable as $$
-- link: посилання бронювання або вхід у кабінет. qr: пропуск за чотирма цифрами, діє лише поки гість тут. Команді сюди не треба: у неї свій екран
begin
  if v.id is null then perform internal.fail('NOT_FOUND'); end if;
  if p_token is not null and exists (select from internal.qr_pass where hash = internal.key_hash(p_token) and visit_id = v.id) then
    if not internal.is_here(v) then perform internal.fail('QR_SESSION'); end if;
    return 'qr';
  end if;
  if internal.access(v, p_token) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  return 'link';
end $$;

-- Чи можна зараз щось замовити або просити
create function internal.more_open(v public.visits, s public.stays) returns boolean language sql stable as $$
  select v.status = 'confirmed' and v.pay_until is null and s.state <> 'out' and s.out_at > now() and (select status <> 'suspended' from public.businesses where id = v.business_id) $$;

-- =====================================================================
--  СЕРЦЕ: СКІЛЬКИ КОШТУЄ І ЧИ МОЖНА
-- =====================================================================
create function internal.more_calc(v public.visits, s public.stays, b public.businesses, p jsonb, p_id uuid) returns jsonb language plpgsql stable as $$
-- p: {kind:'addon', id, qty} | {kind:'hour', unit_id, start, duration_min} | {kind:'extend', to} | {kind:'late', at:'15:00'}
-- → {ok, why, hint, sum (скільки доплатити, уже зі знижкою), gross, lines, title, want, i, c}. Неправильні дані = помилка, решта у why
declare k text := p ->> 'kind'; tz_ text := internal.unit_tz(b.id); u public.units; h public.units; a public.addons; i jsonb; c jsonb; x jsonb; why text; hint text; n int; m int; d date; t time; t0 time; r record; l jsonb := '[]'; ttl text; w jsonb;
  f bigint := v.total + v.discount + v.covered; g bigint := 0; net bigint; rest bigint; z timestamptz;
begin
  perform internal.need_object(p);
  select * into u from public.units where id = s.unit_id;
  if k = 'addon' then
    select * into a from public.addons where id = internal.juuid(p, 'id') and business_id = b.id and active;
    if a.id is null or not (a.unit_ids = '{}' or u.id = any (a.unit_ids)) then perform internal.fail('ADDON_UNFIT'); end if;
    n := coalesce(internal.jint(p, 'qty', 1, 999, 1), 1); m := a.max_qty - internal.addon_used(s, a.id) - internal.addon_packed(s, a.id)::int;
    if n > m then why := 'ADDON_MAX'; hint := greatest(m, 0); end if;
    m := n * internal.addon_times(s, a.per, tz_);
    l := jsonb_build_array(jsonb_build_object('t', a.name, 'n', m, 'price', a.price, 'sum', m * a.price, 'kind', 'addon'));
    i := s.ask || jsonb_build_object('extras', coalesce(s.ask -> 'extras', '[]') || jsonb_build_object('o', p_id, 'id', a.id, 't', a.name, 'qty', n, 'n', m, 'price', a.price, 'sum', m * a.price));
    ttl := a.name || case when n > 1 then ' × ' || n else '' end || case when m > n then ' (' || m || ')' else '' end; w := jsonb_build_object('kind', k, 'id', a.id, 'qty', n);
    c := internal.stay_calc(b, i, false, s);
  elsif k = 'hour' then
    x := internal.stay_input(jsonb_build_object('hours', jsonb_build_array(p - 'kind')), tz_, false) -> 'hours' -> 0;
    select * into h from public.units where id = (x ->> 'unit_id')::uuid and business_id = b.id and mode = 'hour' and gone_at is null and not hidden;
    if h.id is null then perform internal.fail('UNKNOWN_UNIT', 'hours'); end if;
    w := x || jsonb_build_object('kind', k); z := (x ->> 'start')::timestamptz; m := (x ->> 'duration_min')::int;
    ttl := h.name || ', ' || internal.day_ua((z at time zone tz_)::date) || ', ' || internal.hm((z at time zone tz_)::time) || '–' || internal.hm(((z + make_interval(mins => m)) at time zone tz_)::time);
    i := s.ask || jsonb_build_object('hours', coalesce(s.ask -> 'hours', '[]') || x);
    if not b.online_enabled then why := 'ONLINE_DISABLED';
    elsif jsonb_array_length(i -> 'hours') > 9 then why := 'TOO_MANY_ORDERS';
    elsif exists (select from jsonb_array_elements(s.hours) y where y ->> 'unit_id' = h.id::text and (y ->> 'start')::timestamptz < z + make_interval(mins => m) and (y ->> 'end')::timestamptz > z) then why := 'SLOT_TAKEN'; hint := internal.local(z, tz_);
    else
      -- Правила для гостя перевіряємо лише щодо нових годин: зайвого гостя чи коротший пакет заклад уже дозволив
      c := internal.stay_calc(b, i || jsonb_build_object('guests', 1, 'kids', 0, 'package_id', null), true, s); why := c ->> 'why'; hint := c ->> 'hint';
      c := internal.stay_calc(b, i, false, s);
      select jsonb_agg(y order by o) into l from (select y, o from jsonb_array_elements(c -> 'lines') with ordinality q(y, o) where y ->> 'kind' in ('hour', 'included') and y ->> 't' = h.name order by o desc limit 1) q;
    end if;
  elsif k = 'extend' then
    d := internal.jdate(p, 'to', '2020-01-01', '2100-01-01'); n := d - s.to_d;
    if n not between 1 and 30 then perform internal.fail('BAD_INPUT', 'to'); end if;
    if not coalesce((select extend_on from internal.stay_rules where business_id = b.id), true) then perform internal.fail('EXTEND_OFF'); end if;
    i := s.ask || jsonb_build_object('to', d); c := internal.stay_calc(b, i, false, s); why := c ->> 'why'; hint := c ->> 'hint';
    ttl := 'До ' || internal.day_ua(d) || ', ще ' || internal.nights_ua(n); w := jsonb_build_object('kind', k, 'to', d);
    select coalesce(jsonb_agg(jsonb_build_object('t', case q.k when 'season' then q.s when 'weekend' then 'Ночі у вихідні' else 'Проживання' end, 'n', q.c, 'price', q.p, 'sum', q.c * q.p, 'kind', q.k) order by q.f), '[]') into l
      from (select y.v ->> 'k' k, y.v ->> 's' s, (y.v ->> 'p')::bigint p, count(*) c, min(y.k) f from jsonb_each(c #> '{_,terms,nights}') y(k, v) where y.k::date >= s.to_d group by 1, 2, 3) q;
  elsif k = 'late' then
    t := internal.jtime(p, 'at', null); t0 := coalesce(s.late_out, s.check_out); select * into r from internal.late_rule(u.id);
    if r.price is null then perform internal.fail('LATE_OFF'); end if;
    if t is null or t <= t0 or t > r.until or extract(epoch from t - t0)::int % 3600 <> 0 and t <> r.until then perform internal.fail('BAD_INPUT', 'at'); end if;
    n := ceil(extract(epoch from t - t0) / 3600.0);
    i := s.ask || jsonb_build_object('late_out', internal.hm(t), 'late_fee', coalesce((s.ask ->> 'late_fee')::bigint, 0) + n * r.price); c := internal.stay_calc(b, i, false, s); why := c ->> 'why'; hint := c ->> 'hint';
    ttl := 'Виїзд о ' || internal.hm(t) || ', ' || internal.day_ua(s.to_d); w := jsonb_build_object('kind', k, 'at', internal.hm(t));
    l := jsonb_build_array(jsonb_build_object('t', 'Пізній виїзд', 'n', n, 'price', r.price, 'sum', n * r.price, 'kind', 'late'));
  else perform internal.fail('BAD_INPUT', 'kind'); end if;

  if c is not null then
    g := (c ->> 'total')::bigint - f; net := g;
    select g - coalesce(sum((y ->> 'sum')::bigint), 0) into rest from jsonb_array_elements(coalesce(l, '[]')) y;
    if rest <> 0 and k = 'extend' then l := l || jsonb_build_object('t', 'Гості й додаткові послуги', 'n', 1, 'price', null, 'sum', rest, 'kind', 'guest'); end if;
    if v.discount_rate is not null and g > 0 then
      net := g - greatest(round((f + g) * v.discount_rate / 100.0)::bigint - v.discount, 0);
      if net <> g then l := l || jsonb_build_object('t', 'Ваша знижка ' || v.discount_rate || '%', 'n', 1, 'price', null, 'sum', net - g, 'kind', 'discount'); end if;
    end if;
  end if;
  return jsonb_build_object('ok', why is null, 'why', why, 'hint', hint, 'sum', coalesce(net, 0), 'gross', g, 'lines', coalesce(l, '[]'), 'title', ttl, 'want', w, 'i', i, 'c', c);
end $$;

create function internal.addon_used(s public.stays, p_id uuid) returns int language sql stable as $$
  select coalesce(sum((e ->> 'qty')::int), 0)::int from (select jsonb_array_elements(coalesce(s.ask -> 'addons', '[]')) e union all select jsonb_array_elements(coalesce(s.ask -> 'extras', '[]'))) q where e ->> 'id' = p_id::text $$;
-- Те, що входить у пакет, гість уже має: вдруге «або бере, або ні» не пропонуємо
create function internal.addon_packed(s public.stays, p_id uuid) returns boolean language sql stable as $$ select coalesce(s.terms #> '{pk,addon_ids}' ? p_id::text, false) $$;
-- «За ніч» посеред проживання = ночі, що лишилися (у день виїзду: один раз)
create function internal.addon_times(s public.stays, p_per text, p_tz text) returns int language sql stable as $$
  select case when p_per in ('night', 'guest_night') then greatest(s.to_d - greatest((now() at time zone p_tz)::date, s.from_d), 1) else 1 end * case when p_per in ('guest', 'guest_night') then s.guests else 1 end $$;

-- Ночі, ціну яких ми вже показали в запиті, коштують стільки ж і під час відповіді
create function internal.ask_stay(s public.stays, a internal.asks) returns public.stays language plpgsql stable as $$
begin
  if a.kind = 'extend' and a.terms is not null then s.terms := jsonb_set(s.terms, '{nights}', (a.terms -> 'nights') || (s.terms -> 'nights')); end if;
  return s;
end $$;
create function internal.ask_base(s public.stays) returns jsonb language sql stable as $$ select jsonb_build_object('unit_id', s.unit_id, 'from', s.from_d, 'to', s.to_d) $$;

-- Чи ще можна виконати запит на продовження або пізній виїзд. null = можна
create function internal.ask_why(v public.visits, s public.stays, b public.businesses, a internal.asks) returns text language plpgsql stable as $$
declare r jsonb;
begin
  if v.status <> 'confirmed' or s.state = 'out' or s.out_at <= now() then return 'OVER'; end if;
  if internal.ask_base(s) <> a.base then return 'CHANGED'; end if;
  r := internal.more_calc(v, internal.ask_stay(s, a), b, a.want, a.id);
  return case when r ->> 'why' is not null then r ->> 'why' when (r ->> 'gross')::bigint <> a.gross then 'CHANGED' end;
exception when raise_exception then return 'CHANGED';                  -- власник тим часом вимкнув пізній виїзд або змінив його ціну
end $$;

create function internal.ask_json(a internal.asks, p_why text, p_tz text) returns jsonb language sql stable as $$
  select jsonb_build_object('id', a.id, 'kind', a.kind, 'state', case when p_why is not null then 'gone' else a.state end, 'title', a.title, 'sum', a.sum, 'lines', a.lines, 'want', a.want, 'why', coalesce(p_why, a.why), 'note', a.note,
    'at', internal.local(a.created_at, p_tz), 'answered', internal.local(a.answered_at, p_tz)) $$;

-- =====================================================================
--  ГІСТЬ: СТОРІНКА ЗА QR
-- =====================================================================
create function internal.qr_unit(p_code text) returns public.units language plpgsql stable as $$
declare u public.units;
begin
  select x.* into u from internal.unit_qr q join public.units x on x.id = q.unit_id where q.code = p_code and x.gone_at is null;
  if u.id is null then perform internal.fail('QR_OLD'); end if;
  return u;
end $$;

create function public.qr_open(p_code text, p_mine jsonb default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_mine = ["візит.токен", …] з цього пристрою: посилання бронювань і пропуски за цифрами. Без доказу: лише те, що однакове для всіх.
-- Чи зайняте місце, ким і до якого числа, звідси не дізнатися. over: довів, що жив тут, але вже виїхав
declare u public.units := internal.qr_unit(p_code); b public.businesses; ids uuid[]; v public.visits; mine_ boolean := false;
begin
  select * into b from public.businesses where id = u.business_id;
  ids := internal.mine(b.id, p_mine) || array(select k.visit_id from internal.qr_pass k join (
      select split_part(t, '.', 1) i, split_part(t, '.', 2) s from jsonb_array_elements_text(case when jsonb_typeof(p_mine) = 'array' then p_mine else '[]' end) with ordinality q(t, n) where n <= 20 and t ~ '^[0-9a-f-]{36}[.][0-9a-f]{64}$') q
    on q.i = k.visit_id::text and k.hash = internal.key_hash(q.s) join public.visits x on x.id = k.visit_id and x.business_id = b.id);
  -- Гість будиночка, який стоїть біля сауни, теж свій: замовити може, а Wi-Fi сауни побачить, лише якщо вона в його бронюванні
  select x.* into v from public.visits x where x.id = any (ids) and internal.is_here(x) and (internal.has_unit(x.id, u) or exists (select from public.stays s where s.visit_id = x.id))
    order by internal.has_unit(x.id, u) desc, exists (select from public.stays s where s.visit_id = x.id) desc, x.starts_at limit 1;
  if v.id is not null then mine_ := internal.has_unit(v.id, u); end if;
  return jsonb_build_object(
    'unit', jsonb_build_object('id', u.id, 'name', u.name, 'kind', u.kind, 'by', u.mode, 'note', u.note, 'amenities', u.amenities, 'rules', '{"pets": false, "smoking": false, "kids": true, "party": false, "quiet": null}'::jsonb || u.rules,
        'check_in', case when u.mode = 'night' then internal.hm(u.check_in) end, 'check_out', case when u.mode = 'night' then internal.hm(u.check_out) end, 'photo', u.photos[1]),
    'business', jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'phone', b.phone, 'cover', b.cover, 'logo', b.logo, 'address', (internal.main_location(b.id)).address, 'point', internal.point(internal.main_location(b.id))),
    'me', case when v.id is not null then jsonb_build_object('visit_id', v.id, 'here', mine_, 'stay', exists (select from public.stays s where s.visit_id = v.id),
        'wifi', case when mine_ and num_nonnulls(u.wifi_name, u.wifi_pass) > 0 then jsonb_build_object('name', u.wifi_name, 'pass', u.wifi_pass) end) end,
    'over', v.id is null and exists (select from public.visits x left join public.stays s on s.visit_id = x.id where x.id = any (ids) and internal.has_unit(x.id, u) and x.status in ('confirmed', 'completed') and (x.ends_at <= now() or s.state = 'out' or x.status = 'completed')));
end $$;

create function public.qr_confirm(p_code text, p_digits text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- {ok:true, visit_id, token} | {ok:false, left} | {ok:false, wait_min}. Не помилкою: помилка скасувала б і запис про спробу.
-- Межі: 5 невдалих за 15 хвилин і 15 за добу на одне місце; 30 за добу з однієї мережі. 15 із 10 000 за добу = шанс 0,15 %.
-- Відповідь на неправильні цифри та сама, коли гостя тут зараз немає
declare u public.units := internal.qr_unit(p_code); net_ bytea := internal.net_hash(); q int; d int; o timestamptz; od timestamptz; nq int; no timestamptz; id_ uuid; tok text;
begin
  if p_digits is null or p_digits !~ '^[0-9]{4}$' then perform internal.fail('BAD_INPUT', 'digits'); end if;
  perform pg_advisory_xact_lock(hashtextextended('qr/' || coalesce(encode(net_, 'hex'), ''), 0)) where net_ is not null;
  perform pg_advisory_xact_lock(hashtextextended('qr/' || u.id, 0));                        -- паралельні спроби стають у чергу
  delete from internal.qr_tries where unit_id = u.id and at < now() - interval '24 hours';
  select count(*) filter (where at > now() - interval '15 minutes'), count(*), min(at) filter (where at > now() - interval '15 minutes'), min(at) into q, d, o, od from internal.qr_tries where unit_id = u.id;
  if net_ is not null then select count(*), min(at) into nq, no from internal.qr_tries where net = net_ and at > now() - interval '24 hours'; end if;
  if q >= 5 or d >= 15 or nq >= 30 then
    return jsonb_build_object('ok', false, 'wait_min', greatest(1, ceil(extract(epoch from greatest(case when q >= 5 then o + interval '15 minutes' end, case when d >= 15 then od + interval '24 hours' end, case when nq >= 30 then no + interval '24 hours' end) - now()) / 60))::int);
  end if;
  select v.id into id_ from public.visits v join public.visit_items i on i.visit_id = v.id and i.service_id = u.service_id join public.clients c on c.id = v.client_id
    where v.business_id = u.business_id and v.ends_at > now() - interval '1 day' and v.starts_at < now() + interval '2 days' and internal.is_here(v) and right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 4) = p_digits order by v.starts_at desc limit 1;
  if id_ is null then
    insert into internal.qr_tries (unit_id, net) values (u.id, net_);
    return jsonb_build_object('ok', false, 'left', least(5 - q, 15 - d) - 1);
  end if;
  tok := encode(sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())), 'hex');
  delete from internal.qr_pass where visit_id = id_ and hash not in (select hash from internal.qr_pass where visit_id = id_ order by at desc limit 19);
  insert into internal.qr_pass (hash, visit_id, unit_id) values (internal.key_hash(tok), id_, u.id);
  return jsonb_build_object('ok', true, 'visit_id', id_, 'token', tok);
end $$;

-- =====================================================================
--  ГІСТЬ: ЗАМОВИТИ, ПРОДОВЖИТИ, ВИЇХАТИ ПІЗНІШЕ
-- =====================================================================
create function public.stay_more(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Що можна зараз і в якому стані запити. Імені й загальної суми тут немає навіть для своїх: пропуск за чотирма цифрами їх не відкриває
declare v public.visits; s public.stays; b public.businesses; u public.units; via_ text; tz_ text; r record; t0 time; late jsonb; n int; go boolean; t time; q jsonb; op jsonb := '[]';
begin
  select * into v from public.visits where id = p_visit_id; via_ := internal.more_gate(v, p_token);
  select * into s from public.stays where visit_id = v.id;
  if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  select * into b from public.businesses where id = v.business_id; select * into u from public.units where id = s.unit_id; tz_ := internal.unit_tz(b.id); go := internal.more_open(v, s);
  select * into r from internal.late_rule(u.id); t0 := coalesce(s.late_out, s.check_out);
  if go and r.price is not null and t0 < r.until then
    for n in 1 .. ceil(extract(epoch from r.until - t0) / 3600.0)::int loop
      t := case when extract(epoch from t0) + n * 3600 >= extract(epoch from r.until) then r.until else t0 + make_interval(hours => n) end;
      q := internal.more_calc(v, s, b, jsonb_build_object('kind', 'late', 'at', internal.hm(t)), null);
      op := op || jsonb_build_object('at', internal.hm(t), 'sum', q -> 'sum', 'free', q -> 'ok');
      exit when not (q ->> 'ok')::boolean;                                            -- далі теж зайнято
    end loop;
    late := jsonb_build_object('from', internal.hm(t0), 'price', r.price, 'options', op);
  end if;
  return jsonb_build_object('visit_id', v.id, 'business_id', b.id, 'via', via_, 'open', go, 'currency', b.currency, 'online', b.online_enabled, 'tz', tz_, 'today', (now() at time zone tz_)::date,
    'stay', jsonb_build_object('unit_id', u.id, 'unit', u.name, 'from', s.from_d, 'to', s.to_d, 'local_start', internal.local(v.starts_at, tz_), 'local_end', internal.local(s.out_at, tz_), 'guests', s.guests, 'late_out', internal.hm(s.late_out)),
    'addons', case when go then (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'icon', a.icon, 'price', a.price, 'per', a.per, 'times', internal.addon_times(s, a.per, tz_), 'left', greatest(a.max_qty - internal.addon_used(s, a.id) - internal.addon_packed(s, a.id)::int, 0), 'packed', internal.addon_packed(s, a.id)) order by a.created_at, a.id), '[]')
        from public.addons a where a.business_id = b.id and a.active and (a.unit_ids = '{}' or u.id = any (a.unit_ids))) else '[]' end,
    'hours', case when go and b.online_enabled then (select coalesce(jsonb_agg(jsonb_build_object('unit_id', h.id, 'service_id', h.service_id, 'name', h.name, 'kind', h.kind, 'price', h.price, 'price_weekend', h.price_weekend, 'cleaning', h.cleaning, 'min_hours', h.min_hours, 'max_hours', h.max_hours, 'photo', h.photos[1]) order by h.sort, h.created_at, h.id), '[]')
        from public.units h where h.business_id = b.id and h.mode = 'hour' and h.gone_at is null and not h.hidden) else '[]' end,
    'extend', go and coalesce((select extend_on from internal.stay_rules where business_id = b.id), true),
    'days', case when go then internal.more_days(s, u, b, tz_) else '[]' end,
    'late', late, 'pack_left', internal.pack_left(s),
    'asks', (select coalesce(jsonb_agg(internal.ask_json(a, case when a.state = 'new' and a.kind in ('extend', 'late') then internal.ask_why(v, s, b, a) end, tz_) order by a.created_at desc), '[]') from internal.asks a where a.visit_id = v.id and a.state <> 'off'));
end $$;

-- До якого дня можна продовжити просто зараз: [{to, sum}], поки дати вільні підряд, не більш як 14
create function internal.more_days(s public.stays, u public.units, b public.businesses, p_tz text) returns jsonb language plpgsql stable as $$
declare v public.visits; r jsonb := '[]'; q jsonb; n int;
begin
  if not coalesce((select extend_on from internal.stay_rules where business_id = b.id), true) then return r; end if;
  select * into v from public.visits where id = s.visit_id;
  for n in 1 .. 14 loop
    q := internal.more_calc(v, s, b, jsonb_build_object('kind', 'extend', 'to', s.to_d + n), null);
    exit when not (q ->> 'ok')::boolean;
    r := r || jsonb_build_object('to', s.to_d + n, 'n', n, 'sum', q -> 'sum');
  end loop;
  return r;
end $$;

create function public.more_quote(p_visit_id uuid, p jsonb, p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; s public.stays; b public.businesses;
begin
  select * into v from public.visits where id = p_visit_id; perform internal.more_gate(v, p_token);
  select * into s from public.stays where visit_id = v.id; select * into b from public.businesses where id = v.business_id;
  if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  if not internal.more_open(v, s) then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  return internal.more_calc(v, s, b, p, null) - '{i,c,gross,want}'::text[];
end $$;

create function public.more_ask(p_visit_id uuid, p jsonb, p_key uuid, p_token text default null, p_expected bigint default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Послуга й сауна додаються одразу, продовження й пізній виїзд чекають на відповідь закладу. p_key: повторне натискання не замовить двічі
declare v public.visits := internal.lock_visit(p_visit_id); s public.stays; b public.businesses; via_ text := internal.more_gate(v, p_token); r jsonb; id_ uuid := gen_random_uuid(); k text := p ->> 'kind'; old uuid[]; nm text;
begin
  if p_key is null then perform internal.fail('BAD_KEY'); end if;
  select * into s from public.stays where visit_id = v.id for no key update;
  if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  if exists (select from internal.asks where visit_id = v.id and key = p_key) then return public.stay_more(v.id, p_token); end if;
  select * into b from public.businesses where id = v.business_id;
  if not internal.more_open(v, s) then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if (select count(*) filter (where created_at > now() - interval '1 hour') >= 12 or count(*) >= 100 from internal.asks where visit_id = v.id) then perform internal.fail('TOO_MANY_ORDERS'); end if;
  old := internal.visit_resources(v.id);
  perform internal.lock_resources(old || array(select resource_id from public.units where business_id = b.id and id::text = p ->> 'unit_id'));
  r := internal.more_calc(v, s, b, p, id_);                                              -- під блокуванням: ні час, ні ціна вже не зміняться
  if r ->> 'why' is not null then perform internal.fail(r ->> 'why', r ->> 'hint'); end if;
  if p_expected is not null and p_expected <> (r ->> 'sum')::bigint then perform internal.fail('PRICE_CHANGED', r ->> 'sum'); end if;
  if k in ('extend', 'late') then update internal.asks set state = 'off', answered_at = now() where visit_id = v.id and kind = k and state = 'new'; end if;      -- передумав: новий запит замість старого
  insert into internal.asks (id, business_id, visit_id, unit_id, kind, title, want, sum, gross, lines, terms, base, via, key)
    values (id_, b.id, v.id, s.unit_id, k, r ->> 'title', r -> 'want', (r ->> 'sum')::bigint, (r ->> 'gross')::bigint, r -> 'lines', case when k = 'extend' then jsonb_build_object('nights', r #> '{c,_,terms,nights}') end, internal.ask_base(s), via_, p_key);
  if k in ('addon', 'hour') then
    if (r ->> 'gross')::bigint <> 0 then v := internal.part_open(v); end if;
    perform internal.stay_put(v, s, r -> 'i', r -> 'c', old, false);
  end if;
  select name into nm from public.units where id = s.unit_id;
  perform internal.tell(b.id, false, case k when 'addon' then 'plus' when 'hour' then 'hourglass' when 'extend' then 'calendar' else 'clock' end,
    case k when 'extend' then 'Просять продовжити проживання' when 'late' then 'Просять виїхати пізніше' else 'Нове замовлення гостя' end || ': ' || nm,
    (r ->> 'title') || case when (r ->> 'sum')::bigint > 0 then ', ' || internal.sum_ua((r ->> 'sum')::bigint, b.currency) else '' end || '. ' || v.client_name, 'asks');
  return public.stay_more(v.id, p_token);
end $$;

create function public.more_cancel(p_visit_id uuid, p_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Гість передумав, поки заклад ще не відповів. Замовлену послугу чи сауну прибирає лише заклад: її вже могли почати готувати
declare v public.visits := internal.lock_visit(p_visit_id); a internal.asks;
begin
  perform internal.more_gate(v, p_token);
  select * into a from internal.asks where id = p_id and visit_id = v.id for update;
  if a.id is null then perform internal.fail('NOT_FOUND'); end if;
  if a.kind not in ('extend', 'late') or a.state not in ('new', 'off') then perform internal.fail('ASK_DONE'); end if;
  update internal.asks set state = 'off', answered_at = now() where id = a.id and state = 'new';
  return public.stay_more(v.id, p_token);
end $$;

-- =====================================================================
--  ВІДПОВІДЬ ГОСТЕВІ
-- =====================================================================
alter table internal.outbox drop constraint outbox_kind_check, add constraint outbox_kind_check check (kind in ('push', 'confirm', 'moved', 'cancelled', 'reminder', 'review', 'free', 'promo', 'ask'));
alter table internal.tg_out drop constraint tg_out_kind_check, add column say text, add constraint tg_out_kind_check check (kind in ('confirm', 'moved', 'cancelled', 'reminder', 'ask'));

create function internal.ask_say(a internal.asks) returns jsonb language sql stable as $$
  -- Заголовок і пояснення для листа й Telegram
  select jsonb_build_object('title', case a.state when 'yes' then case a.kind when 'extend' then 'Проживання продовжено' when 'late' then 'Виїзд пізніше підтверджено' end
        when 'gone' then case a.kind when 'extend' then 'Продовжити не вийшло' else 'Виїхати пізніше не вийде' end
        else case a.kind when 'extend' then 'Продовжити не вийде' when 'late' then 'Виїхати пізніше не вийде' else 'Замовлення не виконають' end end,
    'text', case a.state when 'yes' then 'Чекаємо на вас і далі. Доплата додалася до бронювання.'
        when 'gone' then case when a.why in ('DATES_TAKEN', 'SLOT_TAKEN') then 'Ці дати щойно забронювали інші гості.' else 'Умови бронювання змінилися, поки ми відповідали.' end || ' Ваше бронювання лишається без змін.'
        else case when a.kind in ('extend', 'late') then 'Ваше бронювання лишається без змін.' else 'Ми прибрали його з вашого бронювання, платити за нього не потрібно.' end end) $$;

create function internal.ask_tell(p_id uuid) returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Лист, якщо є пошта, і Telegram, якщо підключено. Ніколи не зупиняє того, хто викликав: відповідь гість однаково побачить на своїй сторінці
declare a internal.asks; m internal.mail; w jsonb;
begin
  select * into a from internal.asks where id = p_id; w := internal.ask_say(a);
  select * into m from internal.mail where visit_id = a.visit_id;
  if m.visit_id is not null then
    insert into internal.outbox (kind, visit_id, email, info) select 'ask', a.visit_id, m.email, w || jsonb_build_object('visit_id', a.visit_id, 'manage', m.manage, 'business', b.name, 'phone', b.phone, 'cover', b.cover, 'currency', b.currency,
      'unit', u.name, 'what', a.title, 'sum', case when a.state = 'yes' then a.sum end, 'note', a.note, 'yes', a.state = 'yes') from public.businesses b join public.units u on u.id = a.unit_id where b.id = a.business_id;
  end if;
  insert into internal.tg_out (visit_id, kind, starts_at, say) select a.visit_id, 'ask', v.starts_at,
      concat_ws(chr(10), w ->> 'title', '', b.name || ', ' || u.name, a.title || case when a.state = 'yes' and a.sum > 0 then ', ' || internal.sum_ua(a.sum, b.currency) else '' end, a.note, '', w ->> 'text')
    from internal.tg_links t join public.visits v on v.id = t.visit_id join public.businesses b on b.id = a.business_id join public.units u on u.id = a.unit_id where t.visit_id = a.visit_id;
  perform internal.poke();
exception when others then raise warning 'ask_tell: %', sqlerrm;
end $$;

-- Повідомлення про запити беремо самі: звичайні після початку візиту вже не надсилаються
alter function public.tg_take(text, text) rename to tg_take_core; alter function public.tg_take_core(text, text) set schema internal;
create function public.tg_take(p_key text, p_base text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare o record; res jsonb := '[]';
begin
  perform internal.notify_auth(p_key);
  perform pg_advisory_xact_lock(hashtextextended('tg_take', 0));
  if (select name from internal.bot) is not null then
    for o in select x.*, t.chat, t.manage from internal.tg_out x left join internal.tg_links t on t.visit_id = x.visit_id where x.kind = 'ask' and x.done_at is null and x.next_at <= now() order by x.id limit 30 loop
      if o.chat is null or o.tries >= 6 or o.created_at < now() - interval '12 hours' then update internal.tg_out set done_at = now() where id = o.id; continue; end if;
      update internal.tg_out set tries = tries + 1, next_at = now() + make_interval(mins => (2 ^ tries)::int + 1) where id = o.id;
      res := res || jsonb_build_object('id', o.id, 'body', jsonb_build_object('chat_id', o.chat, 'text', left(o.say, 4000), 'link_preview_options', jsonb_build_object('is_disabled', true))
        || case when o.manage is not null then jsonb_build_object('reply_markup', jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', 'Відкрити бронювання', 'url', p_base || '#v=' || o.visit_id || '.' || o.manage))))) else '{}' end);
    end loop;
  end if;
  return res || internal.tg_take_core(p_key, p_base);
end $$;

-- =====================================================================
--  КОМАНДА
-- =====================================================================
create function public.app_asks(p_business_id uuid, p_visit_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Без візиту: на що ще не відповіли. З візитом: усі його запити й замовлення.
-- reach: як гість дізнається відповідь (mail, telegram або null: лише на своїй сторінці)
declare tz_ text; b public.businesses;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}'); tz_ := internal.unit_tz(p_business_id); select * into b from public.businesses where id = p_business_id;
  return (select coalesce(jsonb_agg(internal.ask_json(a, case when a.state = 'new' and a.kind in ('extend', 'late') then internal.ask_why(v, s, b, a) end, tz_) || jsonb_build_object('visit_id', v.id, 'client_name', v.client_name, 'phone', c.phone, 'unit', u.name, 'unit_kind', u.kind,
        'local_end', internal.local(s.out_at, tz_), 'via', a.via, 'currency', v.currency, 'live', v.status = 'confirmed' and s.state <> 'out' and s.out_at > now(),
        'reach', case when exists (select from internal.mail m where m.visit_id = v.id) then 'mail' when exists (select from internal.tg_links t where t.visit_id = v.id) then 'telegram' end)
      order by case when p_visit_id is null then a.created_at end, a.created_at desc), '[]')
    from internal.asks a join public.visits v on v.id = a.visit_id join public.stays s on s.visit_id = v.id join public.units u on u.id = a.unit_id join public.clients c on c.id = v.client_id
    where a.business_id = p_business_id and a.state <> 'off' and case when p_visit_id is null then a.state = 'new' and v.status = 'confirmed' else a.visit_id = p_visit_id end);
end $$;

create function public.ask_answer(p_id uuid, p_yes boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- → {ok, state, why}. Дати перевіряємо ще раз під блокуванням: хто забронював раніше, того й дати. Повторна та сама відповідь нічого не змінює
declare a internal.asks; v public.visits; s public.stays; b public.businesses; r jsonb; w text; i jsonb; c jsonb; old uuid[]; order_ boolean; nt text := nullif(btrim(left(p_note, 300)), '');
begin
  select * into a from internal.asks where id = p_id;
  if a.id is null or not internal.has_role(a.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_role(a.business_id, '{owner,admin,receptionist}');
  if p_yes is null then perform internal.fail('BAD_INPUT', 'yes'); end if;
  v := internal.lock_visit(a.visit_id); select * into a from internal.asks where id = p_id for update;
  select * into s from public.stays where visit_id = v.id for no key update; select * into b from public.businesses where id = v.business_id;
  order_ := a.kind in ('addon', 'hour');
  if a.state = (case when p_yes then 'yes' else 'no' end) or a.state = 'gone' then return jsonb_build_object('ok', a.state <> 'gone', 'state', a.state, 'why', a.why); end if;
  if a.state <> 'new' and not (order_ and a.state = 'yes') then perform internal.fail('ASK_DONE', a.state); end if;

  if order_ and not p_yes then
    if v.status <> 'confirmed' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
    i := s.ask;
    if a.kind = 'addon' then i := i || jsonb_build_object('extras', (select coalesce(jsonb_agg(e order by o), '[]') from jsonb_array_elements(coalesce(i -> 'extras', '[]')) with ordinality q(e, o) where e ->> 'o' is distinct from a.id::text));
    else i := i || jsonb_build_object('hours', (select coalesce(jsonb_agg(e order by o), '[]') from jsonb_array_elements(coalesce(i -> 'hours', '[]')) with ordinality q(e, o) where not (e ->> 'unit_id' = a.want ->> 'unit_id' and (e ->> 'start')::timestamptz = (a.want ->> 'start')::timestamptz))); end if;
    if i <> s.ask then
      old := internal.visit_resources(v.id); perform internal.lock_resources(old);
      c := internal.stay_calc(b, i, false, s);
      if c ->> 'why' is not null then perform internal.fail(c ->> 'why', c ->> 'hint'); end if;
      if (c ->> 'total')::bigint < v.prepaid then perform internal.fail('PREPAID_MORE', v.prepaid::text); end if;
      if (c ->> 'total')::bigint <> v.total + v.discount + v.covered then v := internal.part_open(v); end if;               -- гроші за це вже взяли: part_settle не дасть
      perform internal.stay_put(v, s, i, c, old, false);
    end if;
  elsif not order_ and p_yes then
    old := internal.visit_resources(v.id); perform internal.lock_resources(old);
    w := internal.ask_why(v, s, b, a);
    if w is not null then
      update internal.asks set state = 'gone', why = w, answered_at = now(), answered_by = internal.uid() where id = a.id;
      if w <> 'OVER' then perform internal.ask_tell(a.id); end if;
      return jsonb_build_object('ok', false, 'state', 'gone', 'why', w);
    end if;
    s := internal.ask_stay(s, a); r := internal.more_calc(v, s, b, a.want, a.id);
    if a.gross <> 0 then v := internal.part_open(v); end if;
    perform internal.stay_put(v, s, r -> 'i', r -> 'c', old, false);
  end if;
  update internal.asks set state = case when p_yes then 'yes' else 'no' end, note = nt, answered_at = now(), answered_by = internal.uid() where id = a.id;
  if not (order_ and p_yes) then perform internal.ask_tell(a.id); end if;
  return jsonb_build_object('ok', true, 'state', case when p_yes then 'yes' else 'no' end, 'why', null);
end $$;

-- ---------- Коди: власник і адміністратор -----------------------------------
create function public.app_qr(p_business_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Код нового місця зʼявляється, щойно відкрили екран
declare u uuid; r internal.stay_rules; tz_ text;
begin
  perform internal.need_role(p_business_id, '{owner,admin}'); tz_ := internal.unit_tz(p_business_id);
  for u in select id from public.units where business_id = p_business_id and gone_at is null and id not in (select unit_id from internal.unit_qr where business_id = p_business_id) loop
    insert into internal.unit_qr (unit_id, business_id, code) values (u, p_business_id, internal.qr_code()) on conflict do nothing;
  end loop;
  select * into r from internal.stay_rules where business_id = p_business_id;
  return jsonb_build_object('rules', jsonb_build_object('extend_on', coalesce(r.extend_on, true), 'late_price', r.late_price, 'late_until', internal.hm(coalesce(r.late_until, '18:00'))),
    'codes', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', x.id, 'code', q.code, 'made', internal.local(q.made_at, tz_), 'late_own', q.late_own, 'late_price', q.late_price, 'late_until', internal.hm(coalesce(q.late_until, r.late_until, '18:00'))) order by x.sort, x.created_at, x.id), '[]')
      from internal.unit_qr q join public.units x on x.id = q.unit_id and x.gone_at is null where q.business_id = p_business_id));
end $$;

create function public.qr_renew(p_unit_id uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_code: який саме код міняємо. Подвійне натискання не зіпсує щойно надрукованого. Пропуски за цифрами, видані за старим кодом, теж зникають
declare u public.units := internal.team_unit(p_unit_id, '{owner,admin}'); q internal.unit_qr;
begin
  select * into q from internal.unit_qr where unit_id = u.id for update;
  if q.unit_id is null then perform internal.fail('NOT_FOUND'); end if;
  if q.code = p_code then
    update internal.unit_qr set code = internal.qr_code(), made_at = now() where unit_id = u.id returning * into q;
    delete from internal.qr_pass where unit_id = u.id;
  end if;
  return jsonb_build_object('unit_id', u.id, 'code', q.code);
end $$;

create function public.save_stay_rules(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- {extend_on?, late_price?: ₴ за годину | null, late_until?: '18:00'} для всіх місць; з unit_id: {late_own?, late_price?, late_until?} лише для нього
declare u uuid := internal.juuid(p, 'unit_id'); r internal.stay_rules; q internal.unit_qr;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p);
  if u is not null then
    if not exists (select from public.units where id = u and business_id = p_business_id and gone_at is null and mode = 'night') then perform internal.fail('UNKNOWN_UNIT'); end if;
    insert into internal.unit_qr (unit_id, business_id, code) values (u, p_business_id, internal.qr_code()) on conflict do nothing;
    select * into q from internal.unit_qr where unit_id = u;
    update internal.unit_qr set late_own = internal.jbool(p, 'late_own', q.late_own), late_price = internal.jint(p, 'late_price', 0, 10000000, q.late_price), late_until = internal.jtime(p, 'late_until', q.late_until) where unit_id = u;
  else
    insert into internal.stay_rules (business_id) values (p_business_id) on conflict do nothing;
    select * into r from internal.stay_rules where business_id = p_business_id;
    update internal.stay_rules set extend_on = internal.jbool(p, 'extend_on', r.extend_on), late_price = internal.jint(p, 'late_price', 0, 10000000, r.late_price), late_until = coalesce(internal.jtime(p, 'late_until', r.late_until), '18:00') where business_id = p_business_id;
  end if;
  return public.app_qr(p_business_id);
end $$;

-- =====================================================================
--  ФОНОВЕ, ВИДАЛЕННЯ, ПРАВА
-- =====================================================================
create function internal.tick_qr() returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Запит, який уже не виконати (дати забронювали, гість виїхав, бронювання скасували), закриваємо й кажемо гостеві. Замовлення тих, хто виїхав, вважаємо виконаними
declare a internal.asks; v public.visits; s public.stays; b public.businesses; w text; x uuid;
begin
  for x in select id from internal.asks where state = 'new' order by visit_id, id limit 500 loop
    select * into a from internal.asks where id = x;
    select * into v from public.visits where id = a.visit_id for no key update skip locked;
    continue when v.id is null;
    select * into a from internal.asks where id = x and state = 'new' for update; continue when a.id is null;
    select * into s from public.stays where visit_id = v.id; select * into b from public.businesses where id = v.business_id;
    if a.kind in ('addon', 'hour') then
      if v.status in ('cancelled', 'no_show') then update internal.asks set state = 'gone', why = 'OVER', answered_at = now() where id = a.id;
      elsif s.state = 'out' or s.out_at <= now() then update internal.asks set state = 'yes', answered_at = now() where id = a.id; end if;
      continue;
    end if;
    w := internal.ask_why(v, s, b, a);
    if w is not null then
      update internal.asks set state = 'gone', why = w, answered_at = now() where id = a.id;
      if w <> 'OVER' then perform internal.ask_tell(a.id); end if;
    end if;
  end loop;
  delete from internal.qr_tries where at < now() - interval '24 hours';
  delete from internal.qr_pass k using public.visits x where x.id = k.visit_id and x.ends_at < now() - interval '1 day';
end $$;

-- Той самий список, що в 017, і ще tick_qr
create or replace function internal.notify_tick() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare f text;
begin
  -- Кожна можливість має свою функцію; помилка однієї не зупиняє решту
  foreach f in array array['tick_digest', 'tick_wait', 'tick_reviews', 'tick_prepay', 'tick_stay', 'tick_extra', 'tick_cash', 'tick_qr'] loop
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

create function internal.qr_forget() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  delete from internal.unit_qr where business_id = new.id; delete from internal.stay_rules where business_id = new.id; delete from internal.asks where business_id = new.id; delete from internal.visit_parts where business_id = new.id;
  delete from internal.qr_pass k using public.visits v where v.id = k.visit_id and v.business_id = new.id;
  return null;
end $$;
create trigger qr_forget after update of status_reason on public.businesses for each row when (new.status_reason = 'owner deleted account') execute function internal.qr_forget();

do $$ declare f record;
  guest text[] := array['qr_open', 'qr_confirm', 'stay_more', 'more_quote', 'more_ask', 'more_cancel', 'stay_change'];
  member text[] := array['app_asks', 'ask_answer', 'app_qr', 'qr_renew', 'save_stay_rules', 'app_cash', 'set_till', 'set_visit_paid'];
begin
  for f in select p.oid::regprocedure s, p.proname::text n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (guest || member || array['tg_take']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    execute format('grant execute on function %s to service_role', f.s);
    if f.n <> 'tg_take' then execute format('grant execute on function %s to authenticated', f.s); end if;
    if f.n = any (guest) then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.proname = any (array['taken', 'vis_cash', 'staff_visits', 'prepay_sync', 'prepay_sync_core', 'part_open', 'part_settle', 'money_visit', 'till_moves', 'till_moves_core', 'app_cash_core', 'set_till_core', 'stay_calc', 'stay_calc_core',
      'stay_put', 'stay_keep', 'qr_code', 'day_ua', 'nights_ua', 'sum_ua', 'is_here', 'has_unit', 'late_rule', 'addon_packed', 'more_gate', 'more_open', 'more_calc', 'addon_used', 'addon_times', 'ask_stay', 'ask_base', 'ask_why', 'ask_json', 'qr_unit', 'more_days', 'ask_say', 'ask_tell', 'tg_take_core',
      'tick_qr', 'notify_tick', 'qr_forget']) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
