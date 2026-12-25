-- Передоплата через WayForPay. Кожен заклад підключає СВІЙ магазин: гроші йдуть прямо йому, Hodynka їх не торкається.
-- Ключ магазину живе лише в internal.prepay_keys: його не повертає жодна функція, його немає в журналі змін і в текстах помилок.
-- Як це працює: онлайн-запис → visits.pay_until (час тримаємо) → клієнт платить → WayForPay кличе функцію pay → prepay_callback.

create table internal.prepay_keys (
  business_id uuid primary key references public.businesses on delete cascade,
  merchant text not null, secret text not null,            -- без check: помилка check показала б увесь рядок разом із ключем
  connected_at timestamptz not null default now()
);
-- Один рядок на візит, який чекав на передоплату
create table internal.prepay_holds (
  visit_id uuid primary key references public.visits on delete cascade,
  percent int not null,
  created_at timestamptz not null default now(),
  expired_at timestamptz,                                  -- скасували ми, бо час на оплату минув: такий візит можна відновити
  auto_paid boolean not null default false                 -- «оплачено» поставила передоплата 100%, а не людина
);
-- Одна спроба = одне замовлення WayForPay (номер там має бути унікальним)
create table internal.prepay_orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  visit_id uuid not null references public.visits on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  merchant text not null, amount bigint not null check (amount > 0), currency text not null,
  created_at timestamptz not null default clock_timestamp(),
  state text not null default 'open' check (state in ('open', 'pending', 'declined', 'paid')),
  pending_at timestamptz,
  paid_at timestamptz,
  late boolean not null default false,                     -- гроші прийшли, коли візиту вже не було
  returned_at timestamptz, returned_auto boolean not null default false,       -- повернуто клієнту; auto: про це сказав сам WayForPay
  kept_at timestamptz                                      -- заклад вирішив не повертати
);
create index on internal.prepay_orders (visit_id);
create index on internal.prepay_orders (business_id, paid_at) where paid_at is not null;
create index visits_pay_until on public.visits (pay_until) where pay_until is not null;
create table internal.prepay_site (one boolean primary key default true check (one), pay_url text not null, hook_url text not null, domain text not null);
insert into internal.prepay_site (pay_url, hook_url, domain)
values ('https://secure.wayforpay.com/pay', 'https://gpsupcfvroxbudeynkhv.supabase.co/functions/v1/pay', 'bilanfreelance.github.io');

do $$ declare t text; begin
  foreach t in array array['prepay_keys', 'prepay_holds', 'prepay_orders', 'prepay_site'] loop
    execute format('alter table internal.%I enable row level security', t);
    execute format('revoke all on internal.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- ---------- Підпис ------------------------------------------------------
create function internal.prepay_sign(p_secret text, variadic p_parts text[]) returns text language sql immutable as $$
  select encode(extensions.hmac(convert_to(array_to_string(p_parts, ';', ''), 'UTF8'), convert_to(p_secret, 'UTF8'), 'md5'), 'hex')
$$;
-- Порівнюємо не самі підписи, а їхні хеші з випадковою сіллю: час відповіді нічого не підказує
create function internal.prepay_same(a text, b text) returns boolean language plpgsql volatile as $$
declare salt text := gen_random_uuid()::text;
begin return sha256(convert_to(salt || coalesce(lower(a), ''), 'UTF8')) = sha256(convert_to(salt || coalesce(lower(b), '-'), 'UTF8')); end $$;
create function internal.prepay_sum(p_total bigint, p_percent int) returns bigint language sql immutable as $$
  select least(p_total, ceil(p_total * p_percent / 100.0)::bigint)
$$;

-- ---------- Візит чекає на оплату ---------------------------------------
create function internal.prepay_hold() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Тригер, а не код у create_booking: так передоплату не обійти жодним шляхом онлайн-запису.
begin
  if tg_op = 'INSERT' then
    new.pay_until := null;
    if new.source = 'online' and new.status = 'confirmed' and new.total > 0 and new.currency = 'UAH' and exists (
         select from public.businesses b join internal.prepay_keys k on k.business_id = b.id where b.id = new.business_id and b.prepay_on) then
      new.pay_until := least(now() + interval '20 minutes', greatest(new.starts_at, now() + interval '5 minutes'));
    end if;
    return new;
  end if;
  if new.pay_until is not null and (new.status not in ('confirmed', 'cancel_requested') or new.total = 0) then new.pay_until := null; end if;
  -- Не встиг заплатити: це не «клієнт скасував»
  if new.status = 'cancelled' and old.status <> 'cancelled' and old.pay_until is not null and new.cancel_reason = 'Не оплачено вчасно' then new.client_cancel := old.client_cancel; end if;
  return new;
end $$;
create trigger prepay_hold before insert or update of status, total, pay_until on public.visits for each row execute function internal.prepay_hold();

create function internal.prepay_held() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  insert into internal.prepay_holds (visit_id, percent) select new.id, prepay_percent from public.businesses where id = new.business_id;
  return null;
end $$;
create trigger prepay_held after insert on public.visits for each row when (new.pay_until is not null) execute function internal.prepay_held();

-- Видалили акаунт: ключ магазину теж зникає
create function internal.prepay_forget() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin delete from internal.prepay_keys where business_id = new.id; return null; end $$;
create trigger prepay_forget after update of status_reason on public.businesses for each row when (new.status_reason = 'owner deleted account') execute function internal.prepay_forget();

-- Стан оплати для сторінки клієнта і для закладу
create function internal.prepay_view(p_visit uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select jsonb_build_object('visit_id', v.id, 'status', v.status, 'pay_until', v.pay_until, 'prepaid', v.prepaid, 'total', v.total, 'currency', v.currency,
    'left_s', case when v.pay_until is not null then greatest(0, ceil(extract(epoch from v.pay_until - now())))::int end,
    'amount', coalesce(o.paid, internal.prepay_sum(v.total, h.percent)),
    'state', case when o.paid is not null then case when v.status = 'cancelled' then 'gone_paid' else 'paid' end
                  when o.returned then 'returned'
                  when v.pay_until is not null then case when o.pending then 'pending' when o.last = 'declined' then 'declined' else 'wait' end
                  when v.status = 'cancelled' and h.expired_at is not null then 'expired' else 'none' end)
  from public.visits v left join internal.prepay_holds h on h.visit_id = v.id
  cross join lateral (select (array_agg(x.amount order by x.paid_at, x.id) filter (where x.paid_at is not null and x.returned_at is null))[1] paid,
      coalesce(bool_or(x.returned_at is not null), false) returned, coalesce(bool_or(x.state = 'pending'), false) pending,
      (array_agg(x.state order by x.created_at desc))[1] last from internal.prepay_orders x where x.visit_id = v.id) o
  where v.id = p_visit
$$;

-- prepaid візиту = перша неповернута оплата. Друга така сама оплата зайва: її треба повернути.
create function internal.prepay_sync(p_visit uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare s bigint; v public.visits; auto boolean;
begin
  select * into v from public.visits where id = p_visit;
  select amount into s from internal.prepay_orders where visit_id = p_visit and paid_at is not null and returned_at is null order by paid_at, id limit 1;
  s := coalesce(s, 0);
  select auto_paid into auto from internal.prepay_holds where visit_id = p_visit;
  if s > 0 and s >= v.total and v.paid_at is null and v.status <> 'cancelled' then
    v.paid_at := now(); update internal.prepay_holds set auto_paid = true where visit_id = p_visit;
  elsif s = 0 and auto then
    v.paid_at := null; update internal.prepay_holds set auto_paid = false where visit_id = p_visit;
  end if;
  update public.visits set prepaid = s, paid_at = v.paid_at, pay_until = case when s > 0 then null else pay_until end, updated_at = now()
    where id = p_visit and (prepaid, paid_at, pay_until) is distinct from (s, v.paid_at, case when s > 0 then null else pay_until end);
end $$;

-- Звільнити час там, де на оплату вже не чекаємо. Після кліку «Сплатити» даємо ще 3 хвилини: відповідь банку може бути в дорозі.
create function internal.prepay_expire(p_ids uuid[] default null) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare ids uuid[]; r uuid[]; v public.visits;
begin
  if not exists (select from public.visits where pay_until <= now()) then return; end if;
  perform 1 from public.class_sessions where id in (select class_session_id from public.visits where pay_until <= now() and (p_ids is null or id = any (p_ids))) order by id for no key update;
  select array_agg(id) into ids from (
    select x.id from public.visits x where x.pay_until <= now() and (p_ids is null or x.id = any (p_ids))
      and (x.pay_until <= now() - interval '3 minutes' or not exists (select from internal.prepay_orders o where o.visit_id = x.id and o.state in ('open', 'pending')))
    order by x.id limit 100 for no key update skip locked) q;
  if ids is null then return; end if;
  -- Усі ресурси одразу й за порядком: інакше можливе взаємне блокування з новим записом
  select coalesce(array_agg(distinct a.resource_id), '{}') into r from public.allocations a join public.visit_items i on i.id = a.visit_item_id where i.visit_id = any (ids) and a.active;
  perform internal.lock_resources(r);
  for v in select * from public.visits where id = any (ids) order by id loop
    update internal.prepay_holds set expired_at = now() where visit_id = v.id;
    perform internal.do_cancel(v, 'Не оплачено вчасно');
  end loop;
end $$;
create function internal.tick_prepay() returns void language sql security definer set search_path = pg_catalog, public, internal, pg_temp as $$ select internal.prepay_expire() $$;

-- Гроші прийшли після того, як ми звільнили час: пробуємо повернути той самий запис на те саме місце
create function internal.prepay_restore(v public.visits) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare l public.locations; items jsonb; spec jsonb;
begin
  if v.class_session_id is not null or v.starts_at <= now() then return false; end if;
  l := internal.pick_location(v.business_id, v.location_id);
  items := internal.replan_items(v.id, '{}', false);
  spec := internal.prep_locked(v.business_id, l.id, items, false, null);
  perform internal.place(v, items, spec, v.starts_at, false);
  update public.visits set status = 'confirmed', cancelled_at = null, cancel_reason = null, updated_at = now() where id = v.id;
  update internal.prepay_holds set expired_at = null where visit_id = v.id;
  return true;
exception
  when deadlock_detected or serialization_failure or lock_not_available then raise;          -- не «зайнято», а «спробуй ще»: WayForPay повторить
  when others then return false;
end $$;

create or replace function internal.prepay_begin(p_visit uuid, p_token text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Час уже притримав тригер. Тут лише: знижка могла зробити запис безкоштовним; і свіжий стан для відповіді (повтор того самого запиту)
declare w jsonb;
begin
  if not exists (select from internal.prepay_holds where visit_id = p_visit) then return '{}'; end if;
  update public.visits set pay_until = null where id = p_visit and pay_until is not null and total = 0;
  w := internal.prepay_view(p_visit);
  return jsonb_build_object('pay_until', w -> 'pay_until', 'prepaid', w -> 'prepaid', 'status', w -> 'status', 'prepay_amount', w -> 'amount');
end $$;

-- ---------- Клієнт ------------------------------------------------------
create function public.prepay_state(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_visit_id;
  perform internal.access(v, p_token, true);
  if v.pay_until <= now() then perform internal.prepay_expire(array[v.id]); end if;
  return internal.prepay_view(v.id);
end $$;

create function public.prepay_form(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Готова підписана форма для сторінки WayForPay. Імʼя, телефон і посилання на керування записом туди не передаємо.
declare v public.visits := internal.lock_visit(p_visit_id); k internal.prepay_keys; s internal.prepay_site; h internal.prepay_holds;
        sum_ bigint; ref_ text := 'hdk-' || replace(gen_random_uuid()::text, '-', ''); d text := floor(extract(epoch from now()))::bigint::text; nm text; life text;
begin
  if internal.access(v, p_token, true) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  if v.pay_until is null then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until <= now() then perform internal.fail('PAY_EXPIRED'); end if;
  if exists (select from internal.prepay_orders where visit_id = v.id and state = 'pending') then perform internal.fail('PAY_PENDING'); end if;
  if (select count(*) from internal.prepay_orders where visit_id = v.id) >= 20 then perform internal.fail('TOO_MANY_REQUESTS'); end if;
  select * into k from internal.prepay_keys where business_id = v.business_id;
  if k.business_id is null then                                                 -- заклад щойно відключив оплату: просто підтверджуємо
    update public.visits set pay_until = null, updated_at = now() where id = v.id;
    return '{"free": true}';
  end if;
  select * into s from internal.prepay_site;
  select * into h from internal.prepay_holds where visit_id = v.id;
  sum_ := internal.prepay_sum(v.total, h.percent);
  insert into internal.prepay_orders (ref, visit_id, business_id, merchant, amount, currency) values (ref_, v.id, v.business_id, k.merchant, sum_, v.currency);
  select 'Передоплата за запис: ' || left(regexp_replace(name, '[[:space:];]+', ' ', 'g'), 80) into nm from public.businesses where id = v.business_id;
  life := greatest(60, ceil(extract(epoch from v.pay_until - now())))::int::text;
  return jsonb_build_object('url', s.pay_url, 'fields', jsonb_build_object('merchantAccount', k.merchant, 'merchantAuthType', 'SimpleSignature', 'merchantDomainName', s.domain,
    'merchantTransactionType', 'SALE', 'merchantTransactionSecureType', 'AUTO', 'orderReference', ref_, 'orderDate', d, 'amount', sum_::text, 'currency', v.currency,
    'productName[]', nm, 'productCount[]', '1', 'productPrice[]', sum_::text, 'orderTimeout', life, 'orderLifetime', life, 'language', 'UA',
    'serviceUrl', s.hook_url, 'returnUrl', s.hook_url || '?v=' || v.id,
    'merchantSignature', internal.prepay_sign(k.secret, k.merchant, s.domain, ref_, d, sum_::text, v.currency, nm, '1', sum_::text)));
end $$;

create function public.prepay_drop(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Клієнт передумав, поки не заплатив. Правило «скасувати не пізніше ніж за…» тут не діє: візиту ще ніхто не чекає.
declare v public.visits := internal.lock_visit(p_visit_id);
begin
  if internal.access(v, p_token, true) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  if v.status = 'cancelled' then return jsonb_build_object('visit_id', v.id, 'status', v.status); end if;
  if v.pay_until is null then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if exists (select from internal.prepay_orders where visit_id = v.id and state = 'pending') then perform internal.fail('PAY_PENDING'); end if;
  perform internal.do_cancel(v, null);
  return jsonb_build_object('visit_id', v.id, 'status', 'cancelled');
end $$;

-- ---------- Відповідь WayForPay (лише функція pay, service_role) --------
create function public.prepay_callback(p_body text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_body: тіло як є. Суму в підписі беремо рівно так, як її написано: 300, 300.0 чи 300.00.
-- Повернення: {orderReference,status,time,signature} або {error}. Повтори безпечні: кожен стан замовлення змінюється лише вперед.
declare b jsonb; o internal.prepay_orders; k internal.prepay_keys; v public.visits; h internal.prepay_holds; st text; a text; am numeric; good boolean := false; x text; t text; other boolean; nm text;
begin
  if p_body is null or length(p_body) > 20000 then return '{"error": "BAD_BODY"}'; end if;
  begin b := p_body::jsonb; exception when others then return '{"error": "BAD_BODY"}'; end;
  if jsonb_typeof(b) <> 'object' then return '{"error": "BAD_BODY"}'; end if;
  select * into o from internal.prepay_orders where ref = b ->> 'orderReference';
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  select * into k from internal.prepay_keys where business_id = o.business_id;
  if k.merchant is distinct from o.merchant or b ->> 'merchantAccount' is distinct from o.merchant then return '{"error": "WRONG_MERCHANT"}'; end if;
  a := b ->> 'amount'; am := case when a ~ '^[0-9]{1,12}([.][0-9]{1,6})?$' then a::numeric end;
  foreach x in array array[a, trim_scale(am)::text] loop
    good := internal.prepay_same(b ->> 'merchantSignature', internal.prepay_sign(k.secret, b ->> 'merchantAccount', b ->> 'orderReference', x, b ->> 'currency',
      b ->> 'authCode', b ->> 'cardPan', b ->> 'transactionStatus', b ->> 'reasonCode')) or good;
  end loop;
  if not good then return '{"error": "BAD_SIGNATURE"}'; end if;
  st := lower(b ->> 'transactionStatus');
  if am is null or b ->> 'currency' is distinct from o.currency or (am <> o.amount and st not in ('refunded', 'voided')) then return '{"error": "WRONG_AMOUNT"}'; end if;

  v := internal.lock_visit(o.visit_id);
  select * into o from internal.prepay_orders where id = o.id for update;
  select * into h from internal.prepay_holds where visit_id = v.id;
  if st = 'approved' and o.paid_at is null then
    other := exists (select from internal.prepay_orders where visit_id = v.id and paid_at is not null and returned_at is null);
    update internal.prepay_orders set state = 'paid', paid_at = clock_timestamp() where id = o.id;
    if o.returned_at is null then
      if v.status = 'cancelled' and h.expired_at is not null and not other and internal.prepay_restore(v) then v.status := 'confirmed'; end if;
      perform internal.prepay_sync(v.id);
      if v.status = 'cancelled' then update internal.prepay_orders set late = true where id = o.id; end if;
      if v.status = 'cancelled' or other then
        nm := v.client_name || ', ' || to_char(v.starts_at at time zone internal.loc_tz(internal.main_location(v.business_id)), 'DD.MM HH24:MI');
        perform internal.tell(v.business_id, true, 'card', 'Поверни клієнту ' || o.amount || ' ₴',
          case when v.status = 'cancelled' then 'Оплата прийшла, коли запису вже не було: ' else 'Клієнт заплатив двічі: ' end || nm, 'prepay');
      end if;
    end if;
  elsif st in ('inprocessing', 'pending', 'waitingauthcomplete') and o.state in ('open', 'pending') then
    update internal.prepay_orders set state = 'pending', pending_at = coalesce(pending_at, now()) where id = o.id returning * into o;
    -- Банк думає: тримаємо час довше, але не більш ніж дві години від першої такої відповіді й не довше за сам візит
    update public.visits set pay_until = greatest(pay_until, least(o.pending_at + interval '2 hours', starts_at)), updated_at = now()
      where id = v.id and pay_until < least(o.pending_at + interval '2 hours', starts_at);
  elsif st in ('declined', 'expired') and o.state in ('open', 'pending') then
    update internal.prepay_orders set state = 'declined' where id = o.id;
    if o.state = 'pending' then
      update public.visits set pay_until = now() + interval '20 minutes', updated_at = now() where id = v.id and pay_until > now() + interval '20 minutes'
        and not exists (select from internal.prepay_orders where visit_id = v.id and state = 'pending');
    end if;
  elsif st in ('refunded', 'voided') and am = o.amount and o.returned_at is null then
    update internal.prepay_orders set returned_at = now(), returned_auto = true, kept_at = null, state = case when state = 'pending' then 'declined' else state end where id = o.id;
    perform internal.prepay_sync(v.id);
  end if;
  t := floor(extract(epoch from clock_timestamp()))::bigint::text;
  return jsonb_build_object('orderReference', o.ref, 'status', 'accept', 'time', t::bigint, 'signature', internal.prepay_sign(k.secret, o.ref, 'accept', t));
end $$;

-- ---------- Заклад -------------------------------------------------------
create function internal.prepay_release(p_business uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Передоплату вимкнули: хто саме зараз платив, той просто записаний
begin
  perform 1 from public.visits where business_id = p_business and pay_until is not null order by id for no key update;
  update public.visits set pay_until = null, updated_at = now() where business_id = p_business and pay_until is not null;
end $$;

create function public.prepay_settings(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare tz_ text;
begin
  perform internal.need_role(p_business_id, '{owner}');
  tz_ := internal.loc_tz(internal.main_location(p_business_id));
  return (select jsonb_build_object('on', b.prepay_on, 'percent', b.prepay_percent, 'currency', b.currency, 'connected', k.business_id is not null, 'merchant', k.merchant,
      'key_end', right(k.secret, 4), 'test', coalesce(k.merchant ~* '^test_merch', false), 'connected_at', k.connected_at,
      'last_paid', (select internal.local(max(paid_at), tz_) from internal.prepay_orders where business_id = b.id and merchant = k.merchant and paid_at >= k.connected_at),
      'due', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'visit_id', q.visit_id, 'amount', q.amount, 'why', q.why, 'client_name', q.client_name, 'local_start', internal.local(q.starts_at, tz_)) order by q.paid_at desc), '[]')
        from (select o.id, o.visit_id, o.amount, o.paid_at, v.client_name, v.starts_at,
                case when exists (select from internal.prepay_orders e where e.visit_id = o.visit_id and e.paid_at is not null and e.returned_at is null and (e.paid_at, e.id) < (o.paid_at, o.id)) then 'double'
                     when v.status = 'cancelled' and o.late then 'late' when v.status = 'cancelled' then 'cancelled' end why
              from internal.prepay_orders o join public.visits v on v.id = o.visit_id
              where o.business_id = b.id and o.paid_at is not null and o.returned_at is null and o.kept_at is null order by o.paid_at desc limit 500) q where q.why is not null))
    from public.businesses b left join internal.prepay_keys k on k.business_id = b.id where b.id = p_business_id);
end $$;

create function public.prepay_connect(p_business_id uuid, p_merchant text, p_secret text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare m text := btrim(p_merchant, E' \t\r\n'); s text := btrim(p_secret, E' \t\r\n');
begin
  perform internal.need_role(p_business_id, '{owner}');
  if m is null or m !~ '^[A-Za-z0-9_.-]{3,100}$' then perform internal.fail('BAD_INPUT', 'merchant'); end if;
  if s is null or s !~ '^[!-~]{8,200}$' or s = m then perform internal.fail('BAD_INPUT', 'secret'); end if;
  if (select currency from public.businesses where id = p_business_id for no key update) <> 'UAH' then perform internal.fail('PREPAY_CURRENCY'); end if;
  insert into internal.prepay_keys (business_id, merchant, secret) values (p_business_id, m, s)
    on conflict (business_id) do update set merchant = excluded.merchant, secret = excluded.secret, connected_at = now();
  return public.prepay_settings(p_business_id);
end $$;

create function public.prepay_disconnect(p_business_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.need_role(p_business_id, '{owner}');
  update public.businesses set prepay_on = false where id = p_business_id;
  delete from internal.prepay_keys where business_id = p_business_id;
  perform internal.prepay_release(p_business_id);
  return public.prepay_settings(p_business_id);
end $$;

create function public.prepay_set(p_business_id uuid, p_on boolean default null, p_percent int default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses;
begin
  perform internal.need_role(p_business_id, '{owner}');
  if p_percent not between 1 and 100 then perform internal.fail('BAD_INPUT', 'percent'); end if;
  select * into b from public.businesses where id = p_business_id for no key update;
  if p_on then
    if not exists (select from internal.prepay_keys where business_id = b.id) then perform internal.fail('PREPAY_NO_KEYS'); end if;
    if b.currency <> 'UAH' then perform internal.fail('PREPAY_CURRENCY'); end if;
  end if;
  update public.businesses set prepay_on = coalesce(p_on, prepay_on), prepay_percent = coalesce(p_percent, prepay_percent) where id = b.id;
  if p_on = false then perform internal.prepay_release(b.id); end if;
  return public.prepay_settings(b.id);
end $$;

create function public.prepay_visit(p_visit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; tz_ text; desk boolean;
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, null, true) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  desk := internal.has_role(v.business_id, '{owner,admin,receptionist}'); tz_ := internal.loc_tz(internal.main_location(v.business_id));
  return internal.prepay_view(v.id) || jsonb_build_object('can', desk, 'until_local', internal.local(v.pay_until, tz_),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'ref', o.ref, 'amount', o.amount, 'at', internal.local(o.paid_at, tz_), 'late', o.late, 'returned', internal.local(o.returned_at, tz_),
        'auto', o.returned_auto, 'kept', o.kept_at is not null,
        'double', o.returned_at is null and exists (select from internal.prepay_orders e where e.visit_id = v.id and e.paid_at is not null and e.returned_at is null and (e.paid_at, e.id) < (o.paid_at, o.id))) order by o.paid_at, o.id), '[]')
      from internal.prepay_orders o where o.visit_id = v.id and o.paid_at is not null));
end $$;

create function public.prepay_waive(p_visit_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Підтвердити без передоплати: клієнт подзвонив, заплатить на місці
declare v public.visits := internal.lock_visit(p_visit_id);
begin
  if internal.access(v, null, true) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_role(v.business_id, '{owner,admin,receptionist}');
  if v.status not in ('confirmed', 'cancel_requested') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  update public.visits set pay_until = null, updated_at = now() where id = v.id and pay_until is not null;
  return jsonb_build_object('visit_id', v.id);
end $$;

create function public.prepay_return(p_id uuid, p_what text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Позначка від руки, самі гроші повертають у кабінеті WayForPay. p_what: returned | kept | none
declare o internal.prepay_orders; v uuid;
begin
  select visit_id into v from internal.prepay_orders where id = p_id;
  if v is null then perform internal.fail('NOT_FOUND'); end if;
  perform internal.lock_visit(v);
  select * into o from internal.prepay_orders where id = p_id for update;
  if not internal.has_role(o.business_id, '{owner,admin,receptionist}') then perform internal.fail('NOT_FOUND'); end if;
  if p_what is null or p_what not in ('returned', 'kept', 'none') then perform internal.fail('BAD_INPUT', 'what'); end if;
  if o.paid_at is null or o.returned_auto then perform internal.fail('WRONG_STATUS'); end if;
  update internal.prepay_orders set returned_at = case when p_what = 'returned' then coalesce(returned_at, now()) end, kept_at = case when p_what = 'kept' then coalesce(kept_at, now()) end where id = o.id;
  perform internal.prepay_sync(v);
  return jsonb_build_object('visit_id', v);
end $$;

-- ---------- Новини закладу: неоплачений запис ще не новина --------------
create function internal.visit_news(p_action text, o jsonb, n jsonb) returns text language sql immutable as $$
  select case
    when p_action = 'INSERT' then case when n ->> 'pay_until' is null then 'new' end
    when p_action <> 'UPDATE' then null
    when o ->> 'status' = 'cancelled' and n ->> 'status' = 'confirmed' then 'new'                              -- оплата встигла, запис повернувся
    when o ->> 'pay_until' is not null then case when n ->> 'pay_until' is null and n ->> 'status' <> 'cancelled' then 'new' end
    when n ->> 'status' <> o ->> 'status' and n ->> 'status' = 'cancelled' then 'cancelled'
    when n ->> 'status' <> o ->> 'status' and n ->> 'status' = 'cancel_requested' then 'cancel_request'
    when n ->> 'starts_at' <> o ->> 'starts_at' then 'moved' end
$$;

create or replace function internal.notify_event() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare k text := internal.visit_news(new.action, new.old_row, new.new_row); v uuid := new.row_id::uuid; l text;
begin
  -- Лист клієнтові. «Ви записані» після оплати; скасування неоплаченого — лише коли це зробив заклад
  l := case when k in ('moved', 'cancelled') then k when k = 'new' and new.action = 'UPDATE' then 'confirm'
            when k is null and new.action = 'UPDATE' and new.new_row ->> 'status' = 'cancelled' and new.old_row ->> 'status' <> 'cancelled' and not new.by_client then 'cancelled' end;
  if k is null and l is null then return null; end if;
  if k is not null then insert into internal.outbox (kind, visit_id, actor) values ('push', v, case when not new.by_client then new.actor end); end if;
  if l is not null and (new.new_row ->> 'starts_at')::timestamptz > now() and exists (select from internal.mail where visit_id = v) then
    delete from internal.outbox where visit_id = v and kind = 'moved' and done_at is null and tries = 0;      -- перенесли двічі поспіль: один лист
    insert into internal.outbox (kind, visit_id) values (l, v);
    update internal.mail set told_at = now() where visit_id = v;
  end if;
  perform internal.poke();
  return null;
exception when others then
  raise warning 'notify_event: %', sqlerrm;                -- запис важливіший за сповіщення
  return null;
end $$;

create or replace function public.get_news(p_token text, p_since timestamptz default null, p_more boolean default false) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Джерело — audit_log: подія не може загубитися або з'явитися без самого запису. Телефонів тут немає.
-- at — час зміни ВСЕРЕДИНІ транзакції, а видно її лише після commit, можливо вже після сусіднього
-- get_news. Тому кожного разу віддаємо й 2 хвилини до p_since (довших транзакцій не буває:
-- запит обмежено 8 с); повтори клієнт відкидає за visit_id + at. p_since null → лише now.
declare me uuid; since timestamptz := greatest(p_since - interval '2 minutes', now() - interval '7 days'); res jsonb; ev jsonb := '[]';
begin
  select user_id into me from public.news_tokens where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  if me is null then perform internal.fail('NEWS_TOKEN_INVALID'); end if;
  if p_since is null then return jsonb_build_object('now', internal.iso(now()), 'items', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', q.kind, 'visit_id', q.vid, 'at', internal.iso(q.at), 'client_name', q.new_row ->> 'client_name', 'business', q.business,
        'business_id', q.business_id, 'local_start', internal.local((q.new_row ->> 'starts_at')::timestamptz, q.tz),
        'service', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = q.vid)) order by q.at, q.id), '[]') into res
    from (
      select e.*, k.kind, b.name business, coalesce((select l.tz from public.locations l where l.id = (e.new_row ->> 'location_id')::uuid), b.tz) tz, e.row_id::uuid vid
      from public.memberships m join public.businesses b on b.id = m.business_id
      join public.audit_log e on e.business_id = m.business_id and e.table_name = 'visits' and e.at > since
      cross join lateral (select internal.visit_news(e.action, e.old_row, e.new_row) kind) k
      where m.user_id = me and k.kind is not null
        and (e.by_client or e.actor is distinct from me)                      -- свої ж дії в застосунку не новина
        and (m.role <> 'staff' or m.can_see_all or exists (select from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                                                           where i.visit_id = e.row_id::uuid and x.resource_id = m.resource_id))
      order by e.at desc, e.id desc limit 50) q;
  if p_more then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'info', 'visit_id', 'e' || q.id, 'at', internal.iso(q.at), 'icon', q.icon, 'title', q.title, 'body', q.body, 'go', q.go,
        'business', q.business, 'business_id', q.business_id) order by q.at, q.id), '[]') into ev
      from (select e.*, b.name business from public.memberships m join public.businesses b on b.id = m.business_id join internal.events e on e.business_id = m.business_id and e.at > since
            where m.user_id = me and (m.role = 'owner' or m.role in ('admin', 'receptionist') and not e.owner_only) order by e.at desc, e.id desc limit 30) q;
  end if;
  return jsonb_build_object('now', internal.iso(now()), 'items', res || ev);
end $$;

-- ---------- Права --------------------------------------------------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'internal' and (p.proname like 'prepay%' or p.proname in ('visit_news', 'tick_prepay', 'notify_event'))) or (n.nspname = 'public' and p.proname like 'prepay\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
grant execute on function public.prepay_state(uuid, text), public.prepay_form(uuid, text), public.prepay_drop(uuid, text) to anon, authenticated, service_role;
grant execute on function public.prepay_settings(uuid), public.prepay_connect(uuid, text, text), public.prepay_disconnect(uuid), public.prepay_set(uuid, boolean, int),
  public.prepay_visit(uuid), public.prepay_waive(uuid), public.prepay_return(uuid, text) to authenticated, service_role;
grant execute on function public.prepay_callback(text) to service_role;
