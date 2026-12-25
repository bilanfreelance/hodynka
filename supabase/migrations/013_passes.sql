-- Абонементи, подарункові сертифікати й знижки.
-- Повна вартість візиту F = total + discount + covered і після створення візиту ніколи не змінюється (перенесення та
-- зміна майстра тримають знімок ціни). Усе інше щоразу рахує одна функція internal.reprice:
--   1) знижка: відсоток від F або сума;  2) абонементи: кожен закриває свою послугу за ціною вже ЗІ знижкою;
--   3) сертифікати: решта, скільки є на сертифікаті;  4) total = те, що лишилося. total ніколи не менший за prepaid.
-- Порядок блокувань: візит, потім абонементи за id. Тому двоє телефонів не спишуть останнє відвідування двічі.

alter table public.visits add column discount_rate int check (discount_rate between 1 and 100);   -- null = знижка сумою або її немає
alter table public.passes
  add column for_name text,                                -- сертифікат: для кого, словами
  add column sale_key uuid;                                -- повторне натискання «Продати» не продає вдруге
create unique index passes_sale_key on public.passes (business_id, sale_key) where sale_key is not null;
alter table public.pass_uses add column visits int not null default 1 check (visits > 0);        -- групове заняття на 2 місця = 2 відвідування
create unique index pass_uses_item on public.pass_uses (visit_id, item_id) where item_id is not null;
create unique index pass_uses_money on public.pass_uses (visit_id, pass_id) where item_id is null;

-- Що продаємо. Проданий абонемент зберігає свою копію умов: зміна тут його не чіпає
create table public.pass_types (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  name text not null,
  visits int not null check (visits between 1 and 1000),
  service_ids uuid[] not null default '{}',                -- порожньо = будь-яка послуга
  price bigint not null check (price >= 0),
  months int check (months between 1 and 120),             -- null = без обмеження
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.pass_types (business_id);
alter table public.pass_types enable row level security;
revoke all on public.pass_types from public, anon, authenticated;

-- ---------- Дрібне ------------------------------------------------------
-- Без літер і цифр, які плутають (0/O, 1/I/L, 2/Z, 5/S, 8/B, U/V, Q): 23^8, приблизно 78 мільярдів кодів
create function internal.pass_code() returns text language sql volatile as $$
  select string_agg(substr('ACDEFGHJKMNPRTUWXY34679', 1 + get_byte(h, i) % 23, 1) || case when i = 3 then '-' else '' end, '' order by i)
  from (select sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())) h) r, generate_series(0, 7) i
$$;
-- Як не введи: малими, з пробілами, без риски чи українською розкладкою
create function internal.norm_code(p text) returns text language sql immutable as $$
  select case when length(c) = 8 then left(c, 4) || '-' || right(c, 4) else nullif(c, '') end
  from (select regexp_replace(translate(upper(p collate "und-x-icu"), 'АСЕНКМРТУХ', 'ACEHKMPTYX'), '[^A-Z0-9]', '', 'g') c) x
$$;

create function internal.pass_used(p_pass uuid, p_but_visit uuid default null) returns bigint language sql stable as $$
  select coalesce(sum(case when u.item_id is not null then u.visits else u.amount end), 0)::bigint
  from public.pass_uses u where u.pass_id = p_pass and u.visit_id is distinct from p_but_visit
$$;

create function internal.biz_day(p timestamptz, p_business uuid) returns date language sql stable as $$
  select (p at time zone b.tz)::date from public.businesses b where b.id = p_business
$$;

-- Та сама людина: одна картка або однаковий телефон (гість і його ж кабінет мають дві картки)
create function internal.same_client(a uuid, b uuid) returns boolean language sql stable as $$
  select a = b or exists (select from public.clients x join public.clients y on y.business_id = x.business_id and y.phone = x.phone where x.id = a and y.id = b)
$$;

create function internal.pass_json(p public.passes) returns jsonb language sql stable as $$
  select jsonb_build_object('id', p.id, 'kind', p.kind, 'name', p.name, 'client_id', p.client_id, 'client_name', c.name, 'client_phone', c.phone, 'for_name', p.for_name, 'code', p.code,
    'service_ids', p.service_ids, 'visits', p.visits, 'amount', p.amount, 'price', p.price, 'used', u.n, 'left', coalesce(p.visits, p.amount) - u.n,
    'sold_on', internal.biz_day(p.sold_at, p.business_id), 'expires_on', p.expires_on, 'note', p.note,
    'state', case when p.cancelled_at is not null then 'cancelled' when u.n >= coalesce(p.visits, p.amount) then 'used'
                  when p.expires_on < internal.biz_day(now(), p.business_id) then 'expired' else 'active' end)
  from (select internal.pass_used(p.id) n) u left join public.clients c on c.id = p.client_id
$$;

-- Ціна кожної послуги візиту зі знижкою. Округлення наростаюче, тож сума рядків точно дорівнює F − знижка
create function internal.item_nets(p_visit uuid, p_net bigint) returns table (item_id uuid, pos int, net bigint) language sql stable as $$
  select id, t.pos, case when s = 0 then 0 else (round(c * p_net / s) - round((c - price) * p_net / s))::bigint end
  from (select i.id, i.pos, i.price, sum(i.price) over (order by i.pos, i.id) c, sum(i.price) over () s from public.visit_items i where i.visit_id = p_visit) t
$$;

-- ---------- Серце: перерахувати візит. Викликач уже тримає блок на візиті -
create function internal.reprice(p_visit uuid, p_rate int, p_fixed bigint) returns void language plpgsql as $$
declare v public.visits; f bigint; d bigint; rest bigint; u record; a bigint; day date; was_auto boolean;
begin
  select * into v from public.visits where id = p_visit;
  f := v.total + v.discount + v.covered;
  was_auto := v.total <= v.prepaid;                                               -- платити не було чого: «оплачено» поставила ця функція, а не людина
  d := least(case when p_rate is not null then round(f * p_rate / 100.0) else coalesce(p_fixed, 0) end, f - v.prepaid);
  rest := f - d - v.prepaid;
  day := internal.biz_day(v.starts_at, v.business_id);
  perform 1 from public.passes where id in (select pass_id from public.pass_uses where visit_id = v.id) order by id for no key update;
  for u in select x.id, x.amount, x.pass_id, x.item_id, n.net, p.amount face, p.cancelled_at is null and coalesce(p.expires_on >= day, true) alive
           from public.pass_uses x join public.passes p on p.id = x.pass_id left join internal.item_nets(v.id, f - d) n on n.item_id = x.item_id
           where x.visit_id = v.id order by x.item_id is null, n.pos, x.id loop
    if u.item_id is not null then a := least(u.net, rest);
    else
      a := least(u.face - internal.pass_used(u.pass_id, v.id), rest);
      if not u.alive then a := least(a, u.amount); end if;                         -- нічого нового з простроченого
    end if;
    if a > 0 then update public.pass_uses set amount = a where id = u.id and amount <> a;
    else delete from public.pass_uses where id = u.id; end if;                    -- закривати нічого: повертаємо на абонемент
    rest := rest - greatest(a, 0);
  end loop;
  update public.visits set discount = d, discount_rate = case when d > 0 then p_rate end, covered = f - d - v.prepaid - rest, total = v.prepaid + rest,
    paid_at = case when f > 0 and rest = 0 then coalesce(paid_at, now()) when was_auto then null else paid_at end, updated_at = now()
  where id = v.id;
end $$;

-- Візит для зміни грошей: лише власник, адміністратор, рецепція
create function internal.money_visit(p_visit uuid) returns public.visits language plpgsql as $$
declare v public.visits := internal.lock_visit(p_visit);
begin
  if v.id is null or not internal.has_role(v.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_role(v.business_id, '{owner,admin,receptionist}');
  if v.status in ('cancelled', 'waitlisted') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until is not null then perform internal.fail('WAITS_PREPAY'); end if;
  if v.paid_at is not null and v.total > v.prepaid then perform internal.fail('VISIT_PAID'); end if;    -- гроші вже взяли: спершу «Повернути»
  return v;
end $$;

-- ---------- Візит: знижка, списання, повернення -------------------------
create function public.set_visit_discount(p_visit_id uuid, p_percent int default null, p_amount bigint default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Обидва порожні або 0 = прибрати знижку
declare v public.visits := internal.money_visit(p_visit_id); f bigint := v.total + v.discount + v.covered; r int := nullif(p_percent, 0); s bigint := nullif(p_amount, 0);
begin
  if r is not null and s is not null or r not between 1 and 100 or s < 0 then perform internal.fail('BAD_INPUT', 'discount'); end if;
  if s > f - v.prepaid then perform internal.fail('DISCOUNT_TOO_BIG', (f - v.prepaid)::text); end if;
  if (r is not null or s is not null) and f - v.prepaid <= 0 then perform internal.fail('NOTHING_TO_PAY'); end if;
  perform internal.reprice(v.id, r, s);
  return public.app_visit(v.id);
end $$;

create function public.use_pass(p_visit_id uuid, p_pass_id uuid default null, p_code text default null, p_item_id uuid default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.money_visit(p_visit_id); p public.passes; id_ uuid; it uuid; n int; left_ bigint;
begin
  if (p_pass_id is null) = (p_code is null) then perform internal.fail('BAD_INPUT', 'pass'); end if;
  if p_code is not null then select id into id_ from public.passes where business_id = v.business_id and code = internal.norm_code(p_code);
  else select id into id_ from public.passes where business_id = v.business_id and id = p_pass_id; end if;
  if id_ is null then perform internal.fail('PASS_NOT_FOUND'); end if;
  -- Блокуємо цей і всі вже списані на візит разом, за id: зустрічні списання не зчепляться
  perform 1 from public.passes where id = id_ or id in (select pass_id from public.pass_uses where visit_id = v.id) order by id for no key update;
  select * into p from public.passes where id = id_;
  -- Подвійне натискання чи повтор після обриву звʼязку: уже зроблено
  if exists (select from public.pass_uses where visit_id = v.id and pass_id = p.id and (p.kind = 'money' or item_id = p_item_id)) then return public.app_visit(v.id); end if;
  if p.cancelled_at is not null then perform internal.fail('PASS_CANCELLED'); end if;
  if p.kind = 'visits' and not internal.same_client(p.client_id, v.client_id) then perform internal.fail('PASS_OTHER_CLIENT'); end if;
  left_ := coalesce(p.visits, p.amount) - internal.pass_used(p.id);
  if left_ <= 0 then perform internal.fail('PASS_EMPTY'); end if;
  if p.expires_on < internal.biz_day(v.starts_at, v.business_id) then perform internal.fail('PASS_EXPIRED', p.expires_on::text); end if;
  if p.kind = 'money' then
    if v.total <= v.prepaid then perform internal.fail('NOTHING_TO_PAY'); end if;
    insert into public.pass_uses (pass_id, visit_id, amount) values (p.id, v.id, 0);
  else
    if v.total <= v.prepaid and not exists (select from public.pass_uses u where u.visit_id = v.id and u.item_id is null) then perform internal.fail('NOTHING_TO_PAY'); end if;
    if p_item_id is not null and not exists (select from public.visit_items where id = p_item_id and visit_id = v.id) then perform internal.fail('NOT_FOUND', 'item'); end if;
    if exists (select from public.pass_uses where visit_id = v.id and item_id = p_item_id) then perform internal.fail('ITEM_COVERED'); end if;
    select i.id into it from public.visit_items i where i.visit_id = v.id and i.price > 0 and (p_item_id is null or i.id = p_item_id)
        and (p.service_ids = '{}' or i.service_id = any (p.service_ids)) and not exists (select from public.pass_uses u where u.item_id = i.id)
      order by i.price desc, i.pos limit 1;
    if it is null then perform internal.fail('PASS_OTHER_SERVICE'); end if;
    n := coalesce((select seats from public.class_seats where visit_id = v.id), 1);
    if n > left_ then perform internal.fail('PASS_EMPTY', left_::text); end if;
    insert into public.pass_uses (pass_id, visit_id, item_id, amount, visits) values (p.id, v.id, it, 0, n);
  end if;
  perform internal.reprice(v.id, v.discount_rate, v.discount);
  if not exists (select from public.pass_uses where visit_id = v.id and pass_id = p.id and item_id is not distinct from it) then perform internal.fail('NOTHING_TO_PAY'); end if;
  return public.app_visit(v.id);
end $$;

create function public.return_pass(p_visit_id uuid, p_use_id bigint) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.money_visit(p_visit_id);
begin
  delete from public.pass_uses where id = p_use_id and visit_id = v.id;
  if found then perform internal.reprice(v.id, v.discount_rate, v.discount); end if;                 -- повторне натискання: уже повернуто
  return public.app_visit(v.id);
end $$;

-- Скасований візит сам повертає все на абонементи й сертифікати, хто б і як його не скасував
create function internal.return_uses() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if old.covered > 0 then
    delete from public.pass_uses where visit_id = new.id;
    if old.total <= old.prepaid then new.paid_at := null; end if;
    new.total := old.total + old.covered; new.covered := 0;
  end if;
  return new;
end $$;
create trigger return_uses before update of status on public.visits for each row
  when (new.status = 'cancelled' and old.status <> 'cancelled') execute function internal.return_uses();

-- Постійна знижка клієнта. Тригер спрацьовує після звірки p_expected_total, тож на сторінці запису ціна до запису звичайна
-- і PRICE_CHANGED не виникає, а чужий телефон у формі нічого не видає: знижку видно лише в уже створеному записі.
create function internal.client_discount() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r int; d bigint;
begin
  select discount_pct into r from public.clients where id = new.client_id;
  if coalesce(r, 0) = 0 then return new; end if;
  d := round(new.total * r / 100.0);
  if d > 0 then new.discount := d; new.discount_rate := r; new.total := new.total - d; end if;
  if new.total = 0 then new.paid_at := now(); end if;
  return new;
end $$;
create trigger client_discount before insert on public.visits for each row
  when (new.total > 0 and new.discount = 0 and new.covered = 0) execute function internal.client_discount();

create function public.set_client_discount(p_client_id uuid, p_percent int) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Діє на нові записи. Уже створені не міняємо: їхню суму могли назвати клієнту
declare b uuid;
begin
  select business_id into b from public.clients where id = p_client_id;
  if b is null or not internal.has_role(b, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND', 'client'); end if;
  perform internal.need_role(b, '{owner,admin,receptionist}');
  if p_percent is null or p_percent not between 0 and 100 then perform internal.fail('BAD_INPUT', 'percent'); end if;
  update public.clients set discount_pct = p_percent where id = p_client_id;
  return jsonb_build_object('id', p_client_id, 'discount_pct', p_percent);
end $$;

-- ---------- Види абонементів і продаж -----------------------------------
create function public.save_pass_type(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- active: false = в архів. Чого немає в p, те не змінюється
declare t public.pass_types;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p);
  t.id := internal.juuid(p, 'id');
  if t.id is not null then
    select * into t from public.pass_types where id = t.id and business_id = p_business_id;
    if t.id is null then perform internal.fail('NOT_FOUND', 'type'); end if;
  elsif (select count(*) from public.pass_types where business_id = p_business_id) >= 200 then perform internal.fail('LIMIT_REACHED');
  end if;
  t.name := internal.jtext(p, 'name', 80, t.name);
  t.visits := internal.jint(p, 'visits', 1, 1000, t.visits);
  t.price := internal.jint(p, 'price', 0, 9999999, t.price);
  t.months := internal.jint(p, 'months', 1, 120, t.months);
  t.service_ids := coalesce(internal.jids(p, 'service_ids', 500), t.service_ids, '{}');
  t.active := internal.jbool(p, 'active', coalesce(t.active, true));
  if t.name is null or t.visits is null or t.price is null then perform internal.fail('BAD_INPUT', 'name, visits, price'); end if;
  if exists (select from unnest(t.service_ids) x where not exists (select from public.services s where s.id = x and s.business_id = p_business_id)) then perform internal.fail('UNKNOWN_SERVICE'); end if;
  if t.id is null then insert into public.pass_types (business_id, name, visits, service_ids, price, months, active) values (p_business_id, t.name, t.visits, t.service_ids, t.price, t.months, t.active) returning id into t.id;
  else update public.pass_types set name = t.name, visits = t.visits, service_ids = t.service_ids, price = t.price, months = t.months, active = t.active where id = t.id; end if;
  return jsonb_build_object('id', t.id);
end $$;

create function public.sell_pass(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- {kind:'visits', type_id, client_id | client:{name,phone}, price?, date?, note?, key}
-- {kind:'money', amount, price?, months?, client_id?, for_name?, date?, note?, key}
declare r public.passes; t public.pass_types; k uuid; d date; now_ date; m int;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}'); perform internal.need_object(p);
  k := internal.juuid(p, 'key');
  if k is null then perform internal.fail('BAD_INPUT', 'key'); end if;
  perform pg_advisory_xact_lock(hashtextextended('sell/' || p_business_id || k, 0));
  select * into r from public.passes where business_id = p_business_id and sale_key = k;
  if r.id is not null then return internal.pass_json(r); end if;
  now_ := internal.biz_day(now(), p_business_id); d := now_;
  if internal.jtext(p, 'date', 10, null) is not null then
    begin d := (p ->> 'date')::date; exception when others then perform internal.fail('BAD_INPUT', 'date'); end;
    if d > now_ or d < now_ - 1100 then perform internal.fail('BAD_INPUT', 'date'); end if;
  end if;
  r.kind := p ->> 'kind'; r.note := internal.jtext(p, 'note', 500, null); r.client_id := internal.juuid(p, 'client_id');
  if r.client_id is not null and not exists (select from public.clients where id = r.client_id and business_id = p_business_id) then perform internal.fail('NOT_FOUND', 'client'); end if;
  if r.kind = 'visits' then
    select * into t from public.pass_types where id = internal.juuid(p, 'type_id') and business_id = p_business_id for share;
    if t.id is null then perform internal.fail('NOT_FOUND', 'type'); end if;
    if not t.active then perform internal.fail('TYPE_ARCHIVED'); end if;
    if r.client_id is null then
      if internal.jtext(coalesce(p -> 'client', '{}'), 'name', 120, null) is null then perform internal.fail('BAD_INPUT', 'client name'); end if;
      r.client_id := internal.get_client(p_business_id, jsonb_build_object('name', p -> 'client' ->> 'name', 'phone', p -> 'client' ->> 'phone'), null, true);
    end if;
    r.name := t.name; r.visits := t.visits; r.service_ids := t.service_ids; r.price := coalesce(internal.jint(p, 'price', 0, 9999999, t.price), t.price); m := t.months;
  elsif r.kind = 'money' then
    r.name := 'Подарунковий сертифікат'; r.amount := internal.jint(p, 'amount', 1, 9999999, null); r.for_name := internal.jtext(p, 'for_name', 120, null);
    if r.amount is null then perform internal.fail('BAD_INPUT', 'amount'); end if;
    r.price := coalesce(internal.jint(p, 'price', 0, 9999999, r.amount), r.amount); m := internal.jint(p, 'months', 1, 120, null);
    loop r.code := internal.pass_code(); exit when not exists (select from public.passes where business_id = p_business_id and code = r.code); end loop;
  else perform internal.fail('BAD_INPUT', 'kind'); end if;
  insert into public.passes (business_id, kind, client_id, name, code, service_ids, visits, amount, price, sold_at, expires_on, note, for_name, sale_key)
  select p_business_id, r.kind, r.client_id, r.name, r.code, coalesce(r.service_ids, '{}'), r.visits, r.amount, r.price,
         case when d = now_ then now() else (d + time '12:00') at time zone b.tz end, (d + make_interval(months => m))::date, r.note, r.for_name, k
  from public.businesses b where b.id = p_business_id returning * into r;
  return internal.pass_json(r);
end $$;

create function internal.desk_pass(p_pass uuid) returns public.passes language plpgsql as $$
declare p public.passes;
begin
  select * into p from public.passes where id = p_pass;
  if p.id is null or not internal.has_role(p.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('PASS_NOT_FOUND'); end if;
  perform internal.need_role(p.business_id, '{owner,admin,receptionist}');
  return p;
end $$;

create function public.cancel_pass(p_pass_id uuid, p_cancel boolean default true) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Скасувати продаж можна, лише поки нічого не списано: інакше зник би дохід за надані послуги. false = повернути продаж
declare p public.passes := internal.desk_pass(p_pass_id); n int;
begin
  select * into p from public.passes where id = p.id for no key update;
  if p_cancel then
    select count(*) into n from public.pass_uses where pass_id = p.id;
    if n > 0 then perform internal.fail('PASS_USED', n::text); end if;
  end if;
  update public.passes set cancelled_at = case when p_cancel then coalesce(cancelled_at, now()) end where id = p.id returning * into p;
  return internal.pass_json(p);
end $$;

create function public.app_passes(p_business_id uuid, p_kind text, p_done boolean default false, p_query text default null, p_limit int default 30, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_done: використані, прострочені, скасовані. Шукає за імʼям, телефоном і кодом
declare q text := lower(nullif(btrim(p_query), '') collate "und-x-icu"); lim int := least(greatest(coalesce(p_limit, 30), 1), 100); day date; dig text; r jsonb;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}');
  day := internal.biz_day(now(), p_business_id);
  if length(q) > 100 then perform internal.fail('BAD_INPUT', 'query'); end if;
  dig := regexp_replace(regexp_replace(q, '[^0-9]', '', 'g'), '^(38)?0', '');
  select coalesce(jsonb_agg(j order by o), '[]') into r from (
    select internal.pass_json(p) j, row_number() over (order by p.sold_at desc, p.id) o
    from public.passes p left join public.clients c on c.id = p.client_id
    where p.business_id = p_business_id and p.kind = p_kind
      and p_done = (p.cancelled_at is not null or p.expires_on is not null and p.expires_on < day or internal.pass_used(p.id) >= coalesce(p.visits, p.amount))
      and (q is null or strpos(lower(c.name collate "und-x-icu"), q) > 0 or strpos(lower(p.for_name collate "und-x-icu"), q) > 0 or strpos(lower(p.note collate "und-x-icu"), q) > 0 or replace(p.code, '-', '') like '%' || replace(internal.norm_code(q), '-', '') || '%' or length(dig) >= 4 and c.phone like '%' || dig || '%')
    order by p.sold_at desc, p.id limit lim + 1 offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('items', case when jsonb_array_length(r) > lim then r - lim else r end, 'more', jsonb_array_length(r) > lim,
    'any', exists (select from public.passes where business_id = p_business_id and kind = p_kind),
    'types', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'visits', t.visits, 'service_ids', t.service_ids, 'price', t.price, 'months', t.months, 'active', t.active) order by t.created_at, t.id), '[]')
              from public.pass_types t where t.business_id = p_business_id));
end $$;

create function public.app_pass(p_pass_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare p public.passes := internal.desk_pass(p_pass_id);
begin
  return internal.pass_json(p) || jsonb_build_object('uses', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'visit_id', v.id, 'local_start', internal.local(v.starts_at, b.tz), 'client_name', v.client_name,
      'status', v.status, 'amount', u.amount, 'visits', u.visits, 'service', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = v.id and (u.item_id is null or i.id = u.item_id))) order by v.starts_at desc, u.id), '[]')
    from public.pass_uses u join public.visits v on v.id = u.visit_id join public.businesses b on b.id = v.business_id where u.pass_id = p.id));
end $$;

-- ---------- Що бачать екран запису й картка клієнта ----------------------
-- {rate, uses:[{id,pass_id,kind,name,service,amount,visits,left,code}], fit:[{pass_id,kind,name,item_id,service,amount,left}], no:[{name,why,until}]}
-- fit.left: скільки лишиться після списання. Майстрам без прав рецепції лише uses і без кодів
create or replace function internal.visit_passes(p_visit uuid) returns jsonb language sql stable as $$
  with v as materialized (select x.*, internal.biz_day(x.starts_at, x.business_id) as day, internal.has_role(x.business_id, '{owner,admin,receptionist}') desk,
      (select count(*) from public.visit_items i where i.visit_id = x.id) items, coalesce((select seats from public.class_seats s where s.visit_id = x.id), 1) seats
    from public.visits x where x.id = p_visit),
  nets as materialized (select n.*, i.service_id, i.service_name, i.price from v cross join lateral internal.item_nets(v.id, v.total + v.covered) n join public.visit_items i on i.id = n.item_id),
  -- абонемент важливіший за сертифікат, тож «вільне» для нього = несплачене плюс те, що зараз закрив сертифікат
  own as materialized (select p.id, p.kind, p.name, p.code, p.expires_on, p.sold_at, p.client_id, coalesce(p.visits, p.amount) - internal.pass_used(p.id) lft, it.item_id, it.service_name, v.items, v.seats, v.day,
      v.total - v.prepaid rest, least(it.net, v.total - v.prepaid + coalesce((select sum(u.amount) from public.pass_uses u where u.visit_id = v.id and u.item_id is null), 0))::bigint cover, it.net,
      exists (select from public.pass_uses u where u.visit_id = v.id and u.pass_id = p.id) here
    from v join public.passes p on p.business_id = v.business_id and p.cancelled_at is null and p.client_id in (select v.client_id union select c.id from public.clients c join public.clients me on me.id = v.client_id and c.phone = me.phone and c.business_id = me.business_id)
    left join lateral (select n.* from nets n where p.kind = 'visits' and n.price > 0 and (p.service_ids = '{}' or n.service_id = any (p.service_ids))
      and not exists (select from public.pass_uses u where u.item_id = n.item_id) order by n.price desc, n.pos limit 1) it on true
    where v.desk and v.status not in ('cancelled', 'waitlisted') and v.pay_until is null)
  select jsonb_build_object('rate', v.discount_rate,
    'uses', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'pass_id', case when v.desk then p.id end, 'kind', p.kind, 'name', p.name, 'service', case when v.items > 1 then i.service_name end, 'amount', u.amount, 'visits', u.visits,
          'left', coalesce(p.visits, p.amount) - internal.pass_used(p.id), 'code', case when v.desk then p.code end) order by u.item_id is null, i.pos, u.id), '[]')
        from public.pass_uses u join public.passes p on p.id = u.pass_id left join public.visit_items i on i.id = u.item_id where u.visit_id = v.id),
    'fit', (select coalesce(jsonb_agg(jsonb_build_object('pass_id', o.id, 'kind', o.kind, 'name', o.name, 'code', o.code, 'item_id', o.item_id, 'service', case when o.items > 1 then o.service_name end,
          'amount', case o.kind when 'visits' then o.cover else least(o.lft, o.rest) end, 'left', case o.kind when 'visits' then o.lft - o.seats else o.lft - least(o.lft, o.rest) end) order by o.kind desc, o.expires_on, o.sold_at, o.id), '[]')
        from own o where coalesce(o.expires_on >= o.day, true) and case o.kind when 'visits' then o.item_id is not null and o.lft >= o.seats and o.cover > 0 else o.lft > 0 and o.rest > 0 and not o.here end),
    'no', (select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'why', case when o.expires_on < o.day then 'expired' else 'service' end, 'until', o.expires_on) order by o.sold_at desc), '[]')
        from own o where o.kind = 'visits' and o.lft > 0 and not o.here and (o.expires_on < o.day and o.day - o.expires_on < 60 or o.item_id is null and coalesce(o.expires_on >= o.day, true))))
  from v
$$;

create or replace function internal.client_passes(p_client uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(case when internal.has_role(p.business_id, '{owner,admin,receptionist}') then j else j - 'code' end order by j ->> 'state' <> 'active', p.sold_at desc, p.id), '[]')
  from public.clients me join public.passes p on p.business_id = me.business_id and p.cancelled_at is null
    and p.client_id in (select me.id union select c.id from public.clients c where c.business_id = me.business_id and c.phone = me.phone)
  cross join lateral internal.pass_json(p) j where me.id = p_client
$$;

-- Сторінка клієнта: чим закрито візит. Ті самі права, що й у get_booking
create function public.get_visit_money(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_visit_id;
  perform internal.access(v, p_token, true);
  return jsonb_build_object('total', v.total, 'discount', v.discount, 'covered', v.covered, 'prepaid', v.prepaid, 'rate', v.discount_rate,
    'uses', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'name', p.name, 'amount', u.amount, 'left', coalesce(p.visits, p.amount) - internal.pass_used(p.id)) order by u.item_id is null, u.id), '[]')
             from public.pass_uses u join public.passes p on p.id = u.pass_id where u.visit_id = v.id));
end $$;

-- Власник видалив акаунт: імена й примітки в продажах теж стираємо (delete_my_account не чіпаємо)
create function internal.forget_passes() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  update public.passes set for_name = null, note = null where business_id = new.id;
  return null;
end $$;
create trigger forget_passes after update of status_reason on public.businesses for each row
  when (new.status_reason = 'owner deleted account') execute function internal.forget_passes();

revoke all on function internal.pass_code(), internal.norm_code(text), internal.pass_used(uuid, uuid), internal.biz_day(timestamptz, uuid), internal.same_client(uuid, uuid), internal.pass_json(public.passes),
  internal.item_nets(uuid, bigint), internal.reprice(uuid, int, bigint), internal.money_visit(uuid), internal.return_uses(), internal.client_discount(), internal.desk_pass(uuid), internal.forget_passes(),
  internal.visit_passes(uuid), internal.client_passes(uuid),
  public.set_visit_discount(uuid, int, bigint), public.use_pass(uuid, uuid, text, uuid), public.return_pass(uuid, bigint), public.set_client_discount(uuid, int), public.save_pass_type(uuid, jsonb), public.sell_pass(uuid, jsonb),
  public.cancel_pass(uuid, boolean), public.app_passes(uuid, text, boolean, text, int, int), public.app_pass(uuid), public.get_visit_money(uuid, text) from public, anon, authenticated;
grant execute on function public.set_visit_discount(uuid, int, bigint), public.use_pass(uuid, uuid, text, uuid), public.return_pass(uuid, bigint), public.set_client_discount(uuid, int), public.save_pass_type(uuid, jsonb),
  public.sell_pass(uuid, jsonb), public.cancel_pass(uuid, boolean), public.app_passes(uuid, text, boolean, text, int, int), public.app_pass(uuid), public.get_visit_money(uuid, text) to authenticated, service_role;
grant execute on function public.get_visit_money(uuid, text) to anon;
