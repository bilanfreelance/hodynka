-- Версія 2.0: оплата через plata by mono поруч із WayForPay і каси «готівка» та «картка».
--
-- MONO. Власник обирає ОДИН спосіб: рядок у prepay_keys один на бізнес, via = 'wfp' | 'mono'. Токен мерчанта лежить там само, де ключ
-- WayForPay, і так само нікуди не повертається. База до банку не ходить: це робить функція pay (service_role), а база дає їй готове
-- замовлення (суму й призначення), звіряє відповідь і вирішує. Документація: monobank.ua/api-docs/acquiring.
--   prepay_form → {url, fields:{order}} → pay?m=go: mono_take → invoice/create → mono_made → сторінка банку
--   банк → pay?m=hook: перевірка X-Sign (ECDSA) відкритим ключем → mono_apply; клієнт повернувся → pay?m=back: статус запитом → mono_apply
--   якщо сповіщення не дійшло: tick_cash або prepay_state будять pay?m=tick → mono_jobs → статус запитом → mono_apply
--
-- КАСИ. Залишок не зберігаємо, а рахуємо з самих записів (internal.till_moves), тож виправлення минулого одразу виправляє залишок.
-- Де каси не вказано, там null: це видно як «не вказано» і в залишки не входить. Усе про гроші бачить лише власник, як і app_money;
-- решта команди лише обирає, куди прийшла оплата, коли позначає її.

-- ---------- Mono: таблиці --------------------------------------------------
alter table internal.prepay_keys                           -- і тут без check: помилка check показала б рядок із ключем
  add column via text not null default 'wfp',
  add column name text,                                    -- mono: як мерчант зветься в банку
  add column pubkey text,                                  -- mono: відкритий ключ банку, base64 від PEM
  add column pubkey_at timestamptz,                        -- коли востаннє просили новий: не частіше ніж раз на хвилину
  add column bad_at timestamptz;                           -- банк більше не приймає токен
alter table internal.prepay_orders
  add column via text not null default 'wfp' check (via in ('wfp', 'mono')),
  add column invoice text unique,                          -- invoiceId банку
  add column page_url text,
  add column until timestamptz,                            -- до якої миті діє рахунок
  add column making_at timestamptz,                        -- рахунок саме створюють: другий клік чекає на той самий
  add column mod_at timestamptz,                           -- modifiedDate останньої врахованої події: старіші не рахуємо
  add column next_at timestamptz,                          -- коли звірити статус запитом
  add column poll_at timestamptz,                          -- коли востаннє питали банк
  add column drop_at timestamptz,                          -- коли пробували скасувати рахунок
  add column dropped boolean not null default false,
  add column refunded bigint not null default 0 check (refunded >= 0);       -- повернуто частину
create index on internal.prepay_orders (next_at) where via = 'mono' and paid_at is null and invoice is not null;
alter table internal.prepay_site add column key text not null default replace(gen_random_uuid()::text || gen_random_uuid(), '-', '');
-- Токен, який банк ще не підтвердив. Старе підключення тим часом працює
create table internal.mono_new (
  business_id uuid primary key references public.businesses on delete cascade,
  token text not null, ticket uuid not null unique default gen_random_uuid(), at timestamptz not null default now()
);
alter table internal.mono_new enable row level security;
revoke all on internal.mono_new from public, anon, authenticated, service_role;

-- ---------- Спільне для обох способів: що робить подія з візитом --------------
create function internal.prepay_apply(p_order uuid, p_st text, p_full boolean) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_st: approved | pending | declined | refunded. Підпис, суму й валюту вже звірено. Повтори безпечні: стан іде лише вперед
declare o internal.prepay_orders; v public.visits; h internal.prepay_holds; other boolean; nm text;
begin
  select * into o from internal.prepay_orders where id = p_order;
  v := internal.lock_visit(o.visit_id);
  select * into o from internal.prepay_orders where id = p_order for update;
  select * into h from internal.prepay_holds where visit_id = v.id;
  if p_st = 'approved' and o.paid_at is null then
    -- Удруге: онлайн уже платили або все взяли на місці
    other := exists (select from internal.prepay_orders where visit_id = v.id and paid_at is not null and returned_at is null) or v.paid_at is not null and v.total > v.prepaid;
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
  elsif p_st = 'pending' and o.state in ('open', 'pending') then
    update internal.prepay_orders set state = 'pending', pending_at = coalesce(pending_at, now()) where id = o.id returning * into o;
    -- Банк думає: тримаємо час довше, але не більш ніж дві години від першої такої відповіді й не довше за сам візит
    update public.visits set pay_until = greatest(pay_until, least(o.pending_at + interval '2 hours', starts_at)), updated_at = now()
      where id = v.id and pay_until < least(o.pending_at + interval '2 hours', starts_at);
  elsif p_st = 'declined' and o.state in ('open', 'pending') then
    update internal.prepay_orders set state = 'declined' where id = o.id;
    if o.state = 'pending' then
      update public.visits set pay_until = now() + interval '20 minutes', updated_at = now() where id = v.id and pay_until > now() + interval '20 minutes'
        and not exists (select from internal.prepay_orders where visit_id = v.id and state = 'pending');
    end if;
  elsif p_st = 'refunded' and p_full and o.returned_at is null then
    update internal.prepay_orders set returned_at = now(), returned_auto = true, kept_at = null, state = case when state = 'pending' then 'declined' else state end where id = o.id;
    perform internal.prepay_sync(v.id);
  end if;
end $$;

-- WayForPay: та сама перевірка, що й у 015, а дії тепер у prepay_apply
create or replace function public.prepay_callback(p_body text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_body: тіло як є. Суму в підписі беремо рівно так, як її написано: 300, 300.0 чи 300.00.
-- Повернення: {orderReference,status,time,signature} або {error}. Повтори безпечні: кожен стан замовлення змінюється лише вперед.
declare b jsonb; o internal.prepay_orders; k internal.prepay_keys; st text; a text; am numeric; good boolean := false; x text; t text;
begin
  if p_body is null or length(p_body) > 20000 then return '{"error": "BAD_BODY"}'; end if;
  begin b := p_body::jsonb; exception when others then return '{"error": "BAD_BODY"}'; end;
  if jsonb_typeof(b) <> 'object' then return '{"error": "BAD_BODY"}'; end if;
  select * into o from internal.prepay_orders where ref = b ->> 'orderReference' and via = 'wfp';
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  select * into k from internal.prepay_keys where business_id = o.business_id and via = 'wfp';
  if k.merchant is distinct from o.merchant or b ->> 'merchantAccount' is distinct from o.merchant then return '{"error": "WRONG_MERCHANT"}'; end if;
  a := b ->> 'amount'; am := case when a ~ '^[0-9]{1,12}([.][0-9]{1,6})?$' then a::numeric end;
  foreach x in array array[a, trim_scale(am)::text] loop
    good := internal.prepay_same(b ->> 'merchantSignature', internal.prepay_sign(k.secret, b ->> 'merchantAccount', b ->> 'orderReference', x, b ->> 'currency',
      b ->> 'authCode', b ->> 'cardPan', b ->> 'transactionStatus', b ->> 'reasonCode')) or good;
  end loop;
  if not good then return '{"error": "BAD_SIGNATURE"}'; end if;
  st := lower(b ->> 'transactionStatus');
  if am is null or b ->> 'currency' is distinct from o.currency or (am <> o.amount and st not in ('refunded', 'voided')) then return '{"error": "WRONG_AMOUNT"}'; end if;
  perform internal.prepay_apply(o.id, case when st in ('inprocessing', 'pending', 'waitingauthcomplete') then 'pending' when st in ('declined', 'expired') then 'declined'
    when st in ('refunded', 'voided') then 'refunded' else st end, am = o.amount);
  t := floor(extract(epoch from clock_timestamp()))::bigint::text;
  return jsonb_build_object('orderReference', o.ref, 'status', 'accept', 'time', t::bigint, 'signature', internal.prepay_sign(k.secret, o.ref, 'accept', t));
end $$;

-- ---------- Стан оплати: ще й через кого -------------------------------------
create or replace function internal.prepay_view(p_visit uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select jsonb_build_object('visit_id', v.id, 'status', v.status, 'pay_until', v.pay_until, 'prepaid', v.prepaid, 'total', v.total, 'currency', v.currency,
    'left_s', case when v.pay_until is not null then greatest(0, ceil(extract(epoch from v.pay_until - now())))::int end,
    'amount', coalesce(o.paid, internal.prepay_sum(v.total, h.percent)),
    'via', coalesce((select via from internal.prepay_keys where business_id = v.business_id), 'wfp'),
    'no_page', coalesce(o.last = 'declined' and o.no_page, false),              -- сторінка банку не відкрилася: картка ні до чого
    'state', case when o.paid is not null then case when v.status = 'cancelled' then 'gone_paid' else 'paid' end
                  when o.returned then 'returned'
                  when v.pay_until is not null then case when o.pending then 'pending' when o.last = 'declined' then 'declined' else 'wait' end
                  when v.status = 'cancelled' and h.expired_at is not null then 'expired' else 'none' end)
  from public.visits v left join internal.prepay_holds h on h.visit_id = v.id
  cross join lateral (select (array_agg(x.amount order by x.paid_at, x.id) filter (where x.paid_at is not null and x.returned_at is null))[1] paid,
      coalesce(bool_or(x.returned_at is not null), false) returned, coalesce(bool_or(x.state = 'pending'), false) pending,
      (array_agg(x.state order by x.created_at desc))[1] last, (array_agg(x.via = 'mono' and x.invoice is null order by x.created_at desc))[1] no_page
      from internal.prepay_orders x where x.visit_id = v.id) o
  where v.id = p_visit
$$;

create function internal.mono_poke() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Будимо функцію pay, вона візьме справи з mono_jobs. Запит іде вже після commit і нікого не чекає
declare s internal.prepay_site;
begin
  if to_regnamespace('net') is null then return; end if;
  select * into s from internal.prepay_site;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 20000)'
    using s.hook_url || '?m=tick', jsonb_build_object('Content-Type', 'application/json', 'x-pay-key', s.key);
exception when others then raise warning 'mono_poke: %', sqlerrm;
end $$;

create or replace function public.prepay_state(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_visit_id;
  perform internal.access(v, p_token, true);
  if v.pay_until <= now() then perform internal.prepay_expire(array[v.id]); end if;
  -- Клієнт дивиться на сторінку й чекає: звіряємо з банком частіше, ніж за розкладом
  update internal.prepay_orders set next_at = now() where visit_id = v.id and via = 'mono' and state in ('open', 'pending') and invoice is not null
    and next_at > now() + interval '5 seconds' and coalesce(making_at, created_at) < now() - interval '20 seconds' and coalesce(poll_at, '-infinity') < now() - interval '20 seconds';
  if found then perform internal.mono_poke(); end if;
  return internal.prepay_view(v.id);
end $$;

create or replace function public.prepay_form(p_visit_id uuid, p_token text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- WayForPay: готова підписана форма. Mono: лише номер замовлення, рахунок у банку створить функція pay.
-- Імʼя, телефон і посилання на керування записом туди не передаємо.
declare v public.visits := internal.lock_visit(p_visit_id); k internal.prepay_keys; s internal.prepay_site; h internal.prepay_holds;
        sum_ bigint; ref_ text := 'hdk-' || replace(gen_random_uuid()::text, '-', ''); d text := floor(extract(epoch from now()))::bigint::text; nm text; life text; old text;
begin
  if internal.access(v, p_token, true) <> 'client' then perform internal.fail('NOT_FOUND'); end if;
  if v.pay_until is null then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if v.pay_until <= now() then perform internal.fail('PAY_EXPIRED'); end if;
  if exists (select from internal.prepay_orders where visit_id = v.id and state = 'pending') then perform internal.fail('PAY_PENDING'); end if;
  select * into k from internal.prepay_keys where business_id = v.business_id;
  select * into s from internal.prepay_site;
  select * into h from internal.prepay_holds where visit_id = v.id;
  sum_ := internal.prepay_sum(v.total, h.percent);
  if k.via = 'mono' then
    -- Незавершений рахунок на ту саму суму відкриваємо знову, а не створюємо ще один: так двічі не заплатити
    select ref into old from internal.prepay_orders where visit_id = v.id and via = 'mono' and merchant = k.merchant and state = 'open' and not dropped and amount = sum_
      and coalesce(until, v.pay_until) > now() + interval '15 seconds' order by created_at desc limit 1;
    if old is not null then return jsonb_build_object('url', s.hook_url || '?m=go', 'fields', jsonb_build_object('order', old)); end if;
  end if;
  if (select count(*) from internal.prepay_orders where visit_id = v.id) >= 20 then perform internal.fail('TOO_MANY_REQUESTS'); end if;
  if k.business_id is null then                                                 -- заклад щойно відключив оплату: просто підтверджуємо
    update public.visits set pay_until = null, updated_at = now() where id = v.id;
    return '{"free": true}';
  end if;
  insert into internal.prepay_orders (ref, visit_id, business_id, merchant, amount, currency, via) values (ref_, v.id, v.business_id, k.merchant, sum_, v.currency, k.via);
  if k.via = 'mono' then return jsonb_build_object('url', s.hook_url || '?m=go', 'fields', jsonb_build_object('order', ref_)); end if;
  select 'Передоплата за запис: ' || left(regexp_replace(name, '[[:space:];]+', ' ', 'g'), 80) into nm from public.businesses where id = v.business_id;
  life := greatest(60, ceil(extract(epoch from v.pay_until - now())))::int::text;
  return jsonb_build_object('url', s.pay_url, 'fields', jsonb_build_object('merchantAccount', k.merchant, 'merchantAuthType', 'SimpleSignature', 'merchantDomainName', s.domain,
    'merchantTransactionType', 'SALE', 'merchantTransactionSecureType', 'AUTO', 'orderReference', ref_, 'orderDate', d, 'amount', sum_::text, 'currency', v.currency,
    'productName[]', nm, 'productCount[]', '1', 'productPrice[]', sum_::text, 'orderTimeout', life, 'orderLifetime', life, 'language', 'UA',
    'serviceUrl', s.hook_url, 'returnUrl', s.hook_url || '?v=' || v.id,
    'merchantSignature', internal.prepay_sign(k.secret, k.merchant, s.domain, ref_, d, sum_::text, v.currency, nm, '1', sum_::text)));
end $$;

-- ---------- Mono: лише для функції pay (service_role) ---------------------------
create function public.mono_take(p_ref text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- {page} уже є; {token, body} створюй рахунок; {wait} його саме створюють; лише {visit}: платити вже нічого
declare o internal.prepay_orders; v public.visits; k internal.prepay_keys; h internal.prepay_holds; s internal.prepay_site; nm text; r jsonb; life int;
begin
  select * into o from internal.prepay_orders where ref = p_ref and via = 'mono';
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  v := internal.lock_visit(o.visit_id); r := jsonb_build_object('visit', v.id);
  select * into o from internal.prepay_orders where id = o.id for update;
  select * into k from internal.prepay_keys where business_id = o.business_id and via = 'mono';
  select * into h from internal.prepay_holds where visit_id = v.id;
  if o.state <> 'open' or o.dropped or v.pay_until is null or v.pay_until <= now() or k.merchant is distinct from o.merchant or o.amount <> internal.prepay_sum(v.total, h.percent) then return r; end if;
  if o.page_url is not null then return r || case when o.until > now() then jsonb_build_object('page', o.page_url) else '{}' end; end if;
  if o.making_at > now() - interval '15 seconds' then return r || '{"wait": true}'; end if;
  life := greatest(60, ceil(extract(epoch from v.pay_until - now())))::int;
  update internal.prepay_orders set making_at = now(), until = now() + make_interval(secs => life) where id = o.id;
  select * into s from internal.prepay_site;
  select 'Передоплата за запис: ' || left(regexp_replace(name, '[[:space:];]+', ' ', 'g'), 80) into nm from public.businesses where id = v.business_id;
  return r || jsonb_build_object('token', k.secret, 'body', jsonb_build_object('amount', o.amount * 100, 'ccy', 980, 'paymentType', 'debit', 'validity', life,
    'redirectUrl', s.hook_url || '?m=back&o=' || o.ref, 'webHookUrl', s.hook_url || '?m=hook&o=' || o.ref,
    'merchantPaymInfo', jsonb_build_object('reference', o.ref, 'destination', nm,
      'basketOrder', jsonb_build_array(jsonb_build_object('name', nm, 'qty', 1, 'sum', o.amount * 100, 'total', o.amount * 100, 'unit', 'шт.', 'code', 'prepay')))));
end $$;

create function internal.mono_bad(p_business uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Банк відхилив токен: клієнти не можуть заплатити. Кажемо власнику один раз
begin
  update internal.prepay_keys set bad_at = now() where business_id = p_business and via = 'mono' and bad_at is null;
  if found then perform internal.tell(p_business, true, 'card', 'Оплата онлайн не працює', 'monobank більше не приймає токен. Створи новий і підключи його', 'prepay'); end if;
end $$;

create function public.mono_made(p_ref text, p_invoice text, p_page text, p_code int default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_invoice null: не вийшло, p_code = відповідь банку (403: токен не діє)
declare o internal.prepay_orders;
begin
  select * into o from internal.prepay_orders where ref = p_ref and via = 'mono' for update;
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  if o.invoice is null and p_invoice is not null and length(p_invoice) between 1 and 200 and length(p_page) < 1000 and p_page ~ '^https?://[^[:space:]"<>]+$' then
    update internal.prepay_orders set invoice = p_invoice, page_url = p_page, next_at = now() + interval '1 minute' where id = o.id returning * into o;
    update internal.prepay_keys set bad_at = null where business_id = o.business_id and via = 'mono' and bad_at is not null;
    if exists (select from internal.prepay_orders where visit_id = o.visit_id and id <> o.id and via = 'mono' and paid_at is null and invoice is not null and not dropped and until > now()) then perform internal.mono_poke(); end if;
  elsif o.invoice is null then
    update internal.prepay_orders set state = 'declined' where id = o.id and state = 'open';
    if p_code = 403 then perform internal.mono_bad(o.business_id); end if;
  end if;
  return jsonb_build_object('visit', o.visit_id, 'page', o.page_url);
end $$;

create function public.mono_hook(p_ref text, p_fresh boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Чим перевірити підпис. p_fresh: збережений ключ не підійшов, можна попросити в банку новий (не частіше ніж раз на хвилину)
declare o internal.prepay_orders; k internal.prepay_keys;
begin
  select * into o from internal.prepay_orders where ref = p_ref and via = 'mono';
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  select * into k from internal.prepay_keys where business_id = o.business_id and via = 'mono';
  if k.merchant is distinct from o.merchant then return '{"error": "WRONG_MERCHANT"}'; end if;
  if not p_fresh then return jsonb_build_object('key', k.pubkey); end if;
  update internal.prepay_keys set pubkey_at = now() where business_id = k.business_id and coalesce(pubkey_at, '-infinity') < now() - interval '1 minute';
  return case when found then jsonb_build_object('token', k.secret) else '{}' end;
end $$;
create function public.mono_key(p_ref text, p_key text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9+/=]+$' or length(p_key) not between 40 and 2000 then return '{"error": "BAD_KEY"}'; end if;
  update internal.prepay_keys k set pubkey = p_key from internal.prepay_orders o where o.ref = p_ref and k.business_id = o.business_id and k.via = 'mono' and k.merchant = o.merchant;
  return '{}';
end $$;

create function internal.when_(p text) returns timestamptz language plpgsql stable as $$
begin return case when p ~ '^\d{4}-\d\d-\d\dT' then p::timestamptz end; exception when others then return null; end $$;

create function public.mono_apply(p_ref text, p_body text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Стан рахунку: тіло сповіщення (підпис уже перевірила функція pay) або відповідь invoice/status, це та сама форма.
-- Рахунок звіряємо за invoiceId, який банк дав саме нам: відкритий ключ може бути один на всіх, тож підпис сам по собі ще не доказ.
declare b jsonb; o internal.prepay_orders; k internal.prepay_keys; st text; m timestamptz; fin bigint; am bigint;
begin
  if p_body is null or length(p_body) > 20000 then return '{"error": "BAD_BODY"}'; end if;
  begin b := p_body::jsonb; exception when others then return '{"error": "BAD_BODY"}'; end;
  if jsonb_typeof(b) <> 'object' then return '{"error": "BAD_BODY"}'; end if;
  select * into o from internal.prepay_orders where ref = p_ref and via = 'mono';
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  select * into k from internal.prepay_keys where business_id = o.business_id and via = 'mono';
  if k.merchant is distinct from o.merchant then return '{"error": "WRONG_MERCHANT"}'; end if;
  perform internal.lock_visit(o.visit_id);
  select * into o from internal.prepay_orders where id = o.id for update;
  if o.invoice is null then return '{"error": "RETRY"}'; end if;                 -- сповіщення випередило відповідь на створення рахунку
  if b ->> 'invoiceId' is distinct from o.invoice or b ->> 'reference' <> o.ref then return '{"error": "WRONG_INVOICE"}'; end if;
  am := case when b ->> 'amount' ~ '^[0-9]{1,14}$' then (b ->> 'amount')::bigint end; fin := case when b ->> 'finalAmount' ~ '^[0-9]{1,14}$' then (b ->> 'finalAmount')::bigint end;
  if am is distinct from o.amount * 100 or b ->> 'ccy' is distinct from '980' then return '{"error": "WRONG_AMOUNT"}'; end if;
  st := b ->> 'status'; m := internal.when_(b ->> 'modifiedDate');
  if m < o.mod_at then return jsonb_build_object('ok', true, 'old', true, 'visit', o.visit_id); end if;      -- події приходять не за порядком
  if st in ('created', 'processing', 'hold', 'success', 'failure', 'reversed', 'expired') then
    update internal.prepay_orders set mod_at = greatest(mod_at, m) where id = o.id;
    if st in ('processing', 'hold') then perform internal.prepay_apply(o.id, 'pending', true);
    elsif st in ('failure', 'expired') then perform internal.prepay_apply(o.id, 'declined', true);
    elsif st in ('success', 'reversed') then
      if st = 'success' or fin > 0 then perform internal.prepay_apply(o.id, 'approved', true); end if;
      if st = 'reversed' and coalesce(fin, 0) = 0 then
        -- Повернення могло прийти раніше за саму оплату: лишаємо слід, що гроші були
        update internal.prepay_orders set state = 'paid', paid_at = coalesce(paid_at, now()), refunded = 0 where id = o.id;
        perform internal.prepay_apply(o.id, 'refunded', true);
        update internal.prepay_orders set returned_auto = true, kept_at = null where id = o.id;               -- людина вже поставила позначку: тепер це підтвердив банк
      elsif fin > 0 and fin <= am then update internal.prepay_orders set refunded = ceil((am - fin) / 100.0)::bigint where id = o.id and returned_at is null;
      end if;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'visit', o.visit_id);
end $$;

create function internal.mono_wait(p_created timestamptz) returns interval language sql stable as $$
  select case when p_created > now() - interval '40 minutes' then interval '1 minute' when p_created > now() - interval '3 hours' then interval '10 minutes' else interval '1 hour' end
$$;
create function public.mono_poll(p_ref text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Клієнт повернувся з оплати: чи варто зараз спитати банк про цей рахунок
declare o internal.prepay_orders; k internal.prepay_keys;
begin
  select * into o from internal.prepay_orders where ref = p_ref and via = 'mono';
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  select * into k from internal.prepay_keys where business_id = o.business_id and via = 'mono' and merchant = o.merchant;
  if k.business_id is null or o.invoice is null or o.paid_at is not null then return jsonb_build_object('visit', o.visit_id); end if;
  update internal.prepay_orders set poll_at = now(), next_at = now() + internal.mono_wait(created_at) where id = o.id and coalesce(poll_at, '-infinity') < now() - interval '3 seconds';
  return jsonb_build_object('visit', o.visit_id) || case when found then jsonb_build_object('invoice', o.invoice, 'token', k.secret) else '{}' end;
end $$;

create function internal.mono_due() returns table (id uuid, act text) language sql stable as $$
  -- drop: рахунок ще можна оплатити, а вже не треба (скасували, підтвердили без оплати, відкрили новий). Відхилений теж: раптом його сторінка ще відкрита
  select q.id, case when q.extra then 'drop' else 'poll' end from (
    select o.id, o.next_at, o.state <> 'pending' and not o.dropped and o.until > now() and coalesce(o.drop_at, '-infinity') < now() - interval '5 minutes'
        and (v.pay_until is null or exists (select from internal.prepay_orders n where n.visit_id = o.visit_id and n.created_at > o.created_at)) extra
    from internal.prepay_orders o join public.visits v on v.id = o.visit_id join internal.prepay_keys k on k.business_id = o.business_id and k.via = 'mono' and k.merchant = o.merchant
    where o.via = 'mono' and o.invoice is not null and o.paid_at is null and o.created_at > now() - interval '3 days'
      and (o.state in ('open', 'pending') or not o.dropped and o.until > now() - interval '10 minutes')) q
  where q.extra or q.next_at <= now()
$$;
create function public.mono_jobs(p_key text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb;
begin
  if not internal.prepay_same(p_key, (select key from internal.prepay_site)) then return '{"error": "FORBIDDEN"}'; end if;
  with due as (select d.* from internal.mono_due() d limit 20),
  mine as (select o.id from internal.prepay_orders o where o.id in (select id from due) order by o.id for update skip locked),
  took as (update internal.prepay_orders o set poll_at = now(), next_at = now() + internal.mono_wait(o.created_at), drop_at = case when d.act = 'drop' then now() else o.drop_at end
    from due d where d.id = o.id and o.id in (select id from mine) returning o.ref, o.invoice, o.business_id, d.act)
  select coalesce(jsonb_agg(jsonb_build_object('ref', t.ref, 'invoice', t.invoice, 'act', t.act, 'token', k.secret)), '[]') into r from took t join internal.prepay_keys k on k.business_id = t.business_id and k.via = 'mono';
  return r;
end $$;
create function public.mono_dropped(p_ref text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Банк скасував рахунок: заплатити за ним уже не можна
declare o internal.prepay_orders;
begin
  perform internal.lock_visit(visit_id) from internal.prepay_orders where ref = p_ref and via = 'mono';      -- спершу візит, потім замовлення, як усюди: інакше зчепиться зі сповіщенням банку
  update internal.prepay_orders set dropped = true where ref = p_ref and via = 'mono' and invoice is not null returning * into o;
  if o.id is null then return '{"error": "UNKNOWN_ORDER"}'; end if;
  perform internal.prepay_apply(o.id, 'declined', true);
  return '{"ok": true}';
end $$;
create function public.mono_denied(p_ref text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin perform internal.mono_bad(business_id) from internal.prepay_orders where ref = p_ref and via = 'mono'; return '{}'; end $$;

create function internal.mono_free() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin if exists (select from internal.prepay_orders where visit_id = new.id and via = 'mono' and state = 'open' and invoice is not null and not dropped) then perform internal.mono_poke(); end if; return null; end $$;
-- status і total: там pay_until стирає тригер prepay_hold, і самого «update of pay_until» не досить
create trigger mono_free after update of pay_until, status, total on public.visits for each row when (old.pay_until is not null and new.pay_until is null) execute function internal.mono_free();

create function internal.tick_cash() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  delete from internal.mono_new where at < now() - interval '1 hour';
  if exists (select from internal.mono_due()) then perform internal.mono_poke(); end if;
end $$;

-- ---------- Підключення: власник -------------------------------------------------
create or replace function public.prepay_settings(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare tz_ text;
begin
  perform internal.need_role(p_business_id, '{owner}');
  tz_ := internal.loc_tz(internal.main_location(p_business_id));
  return (select jsonb_build_object('on', b.prepay_on, 'percent', b.prepay_percent, 'currency', b.currency, 'connected', k.business_id is not null, 'merchant', k.merchant,
      'via', k.via, 'name', k.name, 'bad', k.bad_at is not null, 'key_end', right(k.secret, 4),
      'test', coalesce(case k.via when 'mono' then k.secret ~ '^u' else k.merchant ~* '^test_merch' end, false), 'connected_at', k.connected_at,
      'last_paid', (select internal.local(max(paid_at), tz_) from internal.prepay_orders where business_id = b.id and merchant = k.merchant and via = k.via and paid_at >= k.connected_at),
      'due', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'visit_id', q.visit_id, 'amount', q.amount, 'why', q.why, 'client_name', q.client_name, 'local_start', internal.local(q.starts_at, tz_)) order by q.paid_at desc), '[]')
        from (select o.id, o.visit_id, o.amount, o.paid_at, v.client_name, v.starts_at,
                case when exists (select from internal.prepay_orders e where e.visit_id = o.visit_id and e.paid_at is not null and e.returned_at is null and (e.paid_at, e.id) < (o.paid_at, o.id))
                       or v.status <> 'cancelled' and (select sum(p.amount) from internal.visit_parts p where p.visit_id = v.id) > v.total - v.prepaid then 'double'      -- 021: усе вже взяли на місці
                     when v.status = 'cancelled' and o.late then 'late' when v.status = 'cancelled' then 'cancelled' end why
              from internal.prepay_orders o join public.visits v on v.id = o.visit_id
              where o.business_id = b.id and o.paid_at is not null and o.returned_at is null and o.kept_at is null order by o.paid_at desc limit 500) q where q.why is not null))
    from public.businesses b left join internal.prepay_keys k on k.business_id = b.id where b.id = p_business_id);
end $$;

create or replace function public.prepay_connect(p_business_id uuid, p_merchant text, p_secret text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare m text := btrim(p_merchant, E' \t\r\n'); s text := btrim(p_secret, E' \t\r\n');
begin
  perform internal.need_role(p_business_id, '{owner}');
  if m is null or m !~ '^[A-Za-z0-9_.-]{3,100}$' then perform internal.fail('BAD_INPUT', 'merchant'); end if;
  if s is null or s !~ '^[!-~]{8,200}$' or s = m then perform internal.fail('BAD_INPUT', 'secret'); end if;
  if (select currency from public.businesses where id = p_business_id for no key update) <> 'UAH' then perform internal.fail('PREPAY_CURRENCY'); end if;
  insert into internal.prepay_keys (business_id, merchant, secret) values (p_business_id, m, s)
    on conflict (business_id) do update set merchant = excluded.merchant, secret = excluded.secret, connected_at = now(), via = 'wfp', name = null, pubkey = null, pubkey_at = null, bad_at = null;
  delete from internal.mono_new where business_id = p_business_id;
  return public.prepay_settings(p_business_id);
end $$;

create function public.mono_connect(p_business_id uuid, p_token text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Токен чекає, поки функція pay спитає банк, чий він. Квиток одноразовий і нічого, крім цієї перевірки, не дає
declare t text := btrim(p_token, E' \t\r\n'); k uuid := gen_random_uuid();
begin
  perform internal.need_role(p_business_id, '{owner}');
  if t is null or t !~ '^[!-~]+$' or length(t) not between 20 and 200 then perform internal.fail('BAD_INPUT', 'token'); end if;
  if (select currency from public.businesses where id = p_business_id for no key update) <> 'UAH' then perform internal.fail('PREPAY_CURRENCY'); end if;
  insert into internal.mono_new (business_id, token, ticket) values (p_business_id, t, k) on conflict (business_id) do update set token = excluded.token, ticket = excluded.ticket, at = now();
  return jsonb_build_object('url', (select hook_url || '?m=check' from internal.prepay_site), 'ticket', k);
end $$;
create function public.mono_check(p_ticket uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare t text;
begin
  select token into t from internal.mono_new where ticket = p_ticket and at > now() - interval '10 minutes';
  return case when t is null then '{"error": "NOT_FOUND"}' else jsonb_build_object('token', t) end;
end $$;
create function public.mono_checked(p_ticket uuid, p_merchant text, p_name text, p_key text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_merchant null: банк не прийняв токен, забуваємо його
declare n internal.mono_new;
begin
  -- Спершу заклад, потім квиток, як у mono_connect: власник міг натиснути «Підключити» ще раз саме зараз
  perform 1 from public.businesses where id = (select business_id from internal.mono_new where ticket = p_ticket) for no key update;
  delete from internal.mono_new where ticket = p_ticket returning * into n;
  if n.business_id is null then return '{"error": "NOT_FOUND"}'; end if;
  if nullif(p_merchant, '') is null or length(p_merchant) > 200 or p_key is null or p_key !~ '^[A-Za-z0-9+/=]+$' or length(p_key) not between 40 and 2000 then return '{"ok": false}'; end if;
  insert into internal.prepay_keys (business_id, merchant, secret, via, name, pubkey, pubkey_at) values (n.business_id, p_merchant, n.token, 'mono', left(p_name, 200), p_key, now())
    on conflict (business_id) do update set merchant = excluded.merchant, secret = excluded.secret, connected_at = now(), via = 'mono', name = excluded.name, pubkey = excluded.pubkey, pubkey_at = now(), bad_at = null;
  return '{"ok": true}';
end $$;

create or replace function public.prepay_visit(p_visit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; tz_ text; desk boolean;
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, null, true) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  desk := internal.has_role(v.business_id, '{owner,admin,receptionist}'); tz_ := internal.loc_tz(internal.main_location(v.business_id));
  return internal.prepay_view(v.id) || jsonb_build_object('can', desk, 'until_local', internal.local(v.pay_until, tz_),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'ref', o.ref, 'via', o.via, 'amount', o.amount, 'refunded', o.refunded, 'at', internal.local(o.paid_at, tz_), 'late', o.late, 'returned', internal.local(o.returned_at, tz_),
        'auto', o.returned_auto, 'kept', o.kept_at is not null,
        'double', o.returned_at is null and (coalesce((select sum(p.amount) from internal.visit_parts p where p.visit_id = v.id) > v.total - v.prepaid, false)
            or exists (select from internal.prepay_orders e where e.visit_id = v.id and e.paid_at is not null and e.returned_at is null and (e.paid_at, e.id) < (o.paid_at, o.id)))) order by o.paid_at, o.id), '[]')
      from internal.prepay_orders o where o.visit_id = v.id and o.paid_at is not null));
end $$;

-- ================= КАСИ =========================================================
-- Окремо від visits: журнал змін (audit_log) читає адміністратор, а в календарі тисячі рядків
create table internal.visit_till (
  visit_id uuid primary key references public.visits on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  till text not null check (till in ('cash', 'card'))
);
create index on internal.visit_till (business_id);
alter table public.expenses add column till text check (till in ('cash', 'card'));                -- null = не вказано
alter table public.pay_entries add column till text check (till in ('cash', 'card'));
alter table public.passes add column till text check (till in ('cash', 'card'));
create table internal.cash_moves (
  id uuid primary key,
  business_id uuid not null references public.businesses on delete cascade,
  kind text not null check (kind in ('in', 'out', 'swap')),                                       -- swap: з till до іншої каси
  till text not null check (till in ('cash', 'card')),
  amount bigint not null check (amount > 0),
  on_date date not null,
  note text check (length(note) <= 200),
  created_at timestamptz not null default clock_timestamp()
);
create index on internal.cash_moves (business_id, on_date);
do $$ declare t text; begin
  foreach t in array array['visit_till', 'cash_moves'] loop
    execute format('alter table internal.%I enable row level security', t);
    execute format('revoke all on internal.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

create function internal.cash_forget() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  delete from internal.cash_moves where business_id = new.id; delete from internal.visit_till where business_id = new.id; delete from internal.mono_new where business_id = new.id;
  return null;
end $$;
create trigger cash_forget after update of status_reason on public.businesses for each row when (new.status_reason = 'owner deleted account') execute function internal.cash_forget();

-- Оплату зняли: де були гроші, більше не важливо
create function internal.till_off() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin delete from internal.visit_till where visit_id = new.id; return null; end $$;
create trigger till_off after update of paid_at on public.visits for each row when (old.paid_at is not null and new.paid_at is null) execute function internal.till_off();

create or replace function internal.vis_cash(p_visit uuid) returns jsonb language sql stable as $$
  select coalesce((select jsonb_build_object('till', till) from internal.visit_till where visit_id = p_visit), '{}')
$$;

create function internal.need_till(p text) returns text language plpgsql immutable as $$
begin if p not in ('cash', 'card') then perform internal.fail('BAD_INPUT', 'till'); end if; return p; end $$;

drop function public.set_visit_paid(uuid, boolean);
create function public.set_visit_paid(p_visit_id uuid, p_paid boolean, p_till text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- version не росте: оплата не заважає паралельному перенесенню.
-- p_till: cash | card, куди прийшли гроші. Уже оплачено: можна виправити касу. Без p_till нічого не вигадуємо, лишається «не вказано»
declare v public.visits := internal.lock_visit(p_visit_id);
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  if p_paid is null then perform internal.fail('BAD_INPUT', 'paid'); end if;
  perform internal.need_till(p_till);
  if p_paid and v.status in ('cancelled', 'waitlisted') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  if p_paid <> (v.paid_at is not null) then update public.visits set paid_at = case when p_paid then now() end, updated_at = now() where id = v.id; end if;
  if p_paid and p_till is not null then
    insert into internal.visit_till (visit_id, business_id, till) values (v.id, v.business_id, p_till) on conflict (visit_id) do update set till = excluded.till;
  end if;
  return jsonb_build_object('visit_id', v.id, 'paid', p_paid) || internal.vis_cash(v.id);
end $$;

-- Щомісячну витрату ділять на частини: каса йде за кожною
create or replace function internal.cut_expense(p_row uuid, a date, z date) returns void language plpgsql as $$
declare e public.expenses;
begin
  select * into e from public.expenses where id = p_row;
  if z is not null and (e.to_month is null or z < e.to_month) then
    insert into public.expenses (business_id, series_id, monthly, from_month, to_month, day, amount, category, note, created_at, till)
      values (e.business_id, e.series_id, e.monthly, greatest(z, e.from_month), e.to_month, e.day, e.amount, e.category, e.note, e.created_at, e.till);
  end if;
  if e.from_month < a then update public.expenses set to_month = least(a, to_month) where id = e.id; else delete from public.expenses where id = e.id; end if;
end $$;

-- Обгортки: перевірки й блокування робить серцевина з 011 і 013, тут лише каса
alter function public.save_expense(uuid, jsonb) rename to expense_core; alter function public.expense_core(uuid, jsonb) set schema internal;
create function public.save_expense(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p.till: cash | card | null. Немає ключа: каса, як була
declare r jsonb; t text; i uuid;
begin
  perform internal.money_lock(p_business_id); perform internal.need_object(p);
  i := internal.juuid(p, 'id');
  if p ? 'till' then t := internal.need_till(internal.jtext(p, 'till', 10, null));
  else select till into t from public.expenses where id = coalesce(i, internal.juuid(p, 'new_id')) and business_id = p_business_id; end if;
  r := internal.expense_core(p_business_id, p);
  update public.expenses set till = t where id = (r ->> 'id')::uuid and business_id = p_business_id and till is distinct from t;
  return r;
end $$;
alter function public.add_pay_entry(uuid, jsonb) rename to pay_core; alter function public.pay_core(uuid, jsonb) set schema internal;
create function public.add_pay_entry(p_resource_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb := internal.pay_core(p_resource_id, p); t text := internal.need_till(internal.jtext(p, 'till', 10, null));
begin
  if t is not null then update public.pay_entries set till = t where id = (r ->> 'id')::uuid and resource_id = p_resource_id and kind = 'payout'; end if;
  return r;
end $$;
alter function public.sell_pass(uuid, jsonb) rename to sell_core; alter function public.sell_core(uuid, jsonb) set schema internal;
create function public.sell_pass(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb := internal.sell_core(p_business_id, p); t text := internal.need_till(internal.jtext(p, 'till', 10, null));
begin
  -- till is null: повтор старого натискання не перебʼє того, що власник потім виправив
  if t is not null then update public.passes set till = t where id = (r ->> 'id')::uuid and business_id = p_business_id and till is null; end if;
  return r;
end $$;

-- ---------- Рух грошей: одне джерело для залишків, підсумків і списку ----------
create function internal.till_moves(p_business uuid, p_tz text, p_today date, p_known boolean)
returns table (kind text, id uuid, till text, sum bigint, d date, at timestamptz, name text, note text) language sql stable as $$
  -- p_known: лише те, де каса вказана. Дата = коли гроші справді прийшли чи пішли; майбутнє ще не рахуємо.
  -- Скасований візит: гроші не в касі. Не прийшов, але заплатив і їх не повернули: у касі
  select 'visit', v.id, t.till, v.total - v.prepaid, (v.paid_at at time zone p_tz)::date, v.paid_at, v.client_name,
      (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = v.id)
    from public.visits v left join internal.visit_till t on t.visit_id = v.id
    where v.business_id = p_business and v.paid_at is not null and v.status <> 'cancelled' and v.total > v.prepaid and (not p_known or t.till is not null)
      and (not p_known or v.id in (select visit_id from internal.visit_till where business_id = p_business))
  union all
  select 'pass', p.id, p.till, p.price, (p.sold_at at time zone p_tz)::date, p.sold_at, coalesce(c.name, p.for_name), p.name
    from public.passes p left join public.clients c on c.id = p.client_id
    where p.business_id = p_business and p.cancelled_at is null and p.price > 0 and (not p_known or p.till is not null)
  union all
  select 'expense', e.id, e.till, -e.amount, x.d, x.d::timestamp at time zone p_tz, e.category, e.note
    from public.expenses e cross join lateral (select internal.month_day(m::date, e.day) d
      from generate_series(e.from_month::timestamp, least(coalesce(e.to_month - interval '1 month', p_today), date_trunc('month', p_today::timestamp)), interval '1 month') m) x
    where e.business_id = p_business and x.d <= p_today and (not p_known or e.till is not null)
  union all
  select 'payout', e.id, e.till, -e.amount, e.on_date, e.created_at, r.name, e.note
    from public.pay_entries e join public.resources r on r.id = e.resource_id
    where e.business_id = p_business and e.kind = 'payout' and e.on_date <= p_today and (not p_known or e.till is not null)
  union all
  select c.kind, c.id, c.till, case c.kind when 'in' then c.amount else -c.amount end, c.on_date, c.created_at, null, c.note from internal.cash_moves c where c.business_id = p_business and c.on_date <= p_today
  union all
  select 'swap', c.id, case c.till when 'cash' then 'card' else 'cash' end, c.amount, c.on_date, c.created_at, null, c.note from internal.cash_moves c where c.business_id = p_business and c.kind = 'swap' and c.on_date <= p_today
$$;

create function public.app_cash(p_business_id uuid, p_month date default null, p_till text default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_till: cash | card | none (не вказано), лише для списку. tills: залишок зараз і рух за місяць. from: звідки взялося «Заробили» з app_money
declare tz text; cur date; m date; z date; day_ date; lim int := least(greatest(coalesce(p_limit, 30), 1), 2000); r jsonb; l jsonb; t0 timestamptz; t1 timestamptz;
begin
  perform internal.need_role(p_business_id, '{owner}');
  tz := internal.loc_tz(internal.main_location(p_business_id)); day_ := (now() at time zone tz)::date; cur := date_trunc('month', day_::timestamp)::date;
  m := coalesce(date_trunc('month', p_month::timestamp)::date, cur); z := (m + interval '1 month')::date;
  if m not between '2000-01-01' and cur then perform internal.fail('BAD_INPUT', 'month'); end if;
  if p_till is not null and p_till not in ('cash', 'card', 'none') then perform internal.fail('BAD_INPUT', 'till'); end if;
  t0 := m::timestamp at time zone tz; t1 := z::timestamp at time zone tz;
  with k as materialized (select * from internal.till_moves(p_business_id, tz, day_, true))
  select jsonb_object_agg(x.t, (select jsonb_build_object('now', coalesce(sum(k.sum), 0), 'start', coalesce(sum(k.sum) filter (where k.d < m), 0), 'end', coalesce(sum(k.sum) filter (where k.d < z), 0), 'any', count(*) > 0,
      'visits', coalesce(sum(k.sum) filter (where k.kind = 'visit' and k.d >= m and k.d < z), 0), 'passes', coalesce(sum(k.sum) filter (where k.kind = 'pass' and k.d >= m and k.d < z), 0),
      'expenses', coalesce(-sum(k.sum) filter (where k.kind = 'expense' and k.d >= m and k.d < z), 0), 'payouts', coalesce(-sum(k.sum) filter (where k.kind = 'payout' and k.d >= m and k.d < z), 0),
      'put', coalesce(sum(k.sum) filter (where k.kind = 'in' and k.d >= m and k.d < z), 0), 'took', coalesce(-sum(k.sum) filter (where k.kind = 'out' and k.d >= m and k.d < z), 0),
      'swap', coalesce(sum(k.sum) filter (where k.kind = 'swap' and k.d >= m and k.d < z), 0)) from k where k.till = x.t)) into r from (values ('cash'), ('card')) x(t);
  with k as materialized (select * from internal.till_moves(p_business_id, tz, day_, false) q where q.d >= m and q.d < z),
  s as (select k.* from k where (p_till is null and not (k.kind = 'swap' and k.sum > 0)) or k.till = p_till or p_till = 'none' and k.till is null order by k.d desc, k.at desc, k.id limit lim + 1)
  select jsonb_build_object('list', (select coalesce(jsonb_agg(jsonb_build_object('kind', q.kind, 'id', q.id, 'till', q.till, 'sum', q.sum, 'date', q.d, 'name', q.name, 'note', q.note) order by q.d desc, q.at desc, q.id), '[]') from (select * from s limit lim) q),
      'more', (select count(*) > lim from s),
      'none', (select jsonb_build_object('n', count(*), 'in', coalesce(sum(k.sum) filter (where k.sum > 0), 0), 'out', coalesce(-sum(k.sum) filter (where k.sum < 0), 0)) from k where k.till is null)) into l;
  return jsonb_build_object('month', m, 'current', cur, 'today', day_, 'tills', r) || l || jsonb_build_object(
    'online', (select jsonb_build_object('got', coalesce(sum(o.amount - o.refunded) filter (where o.paid_at >= t0 and o.paid_at < t1), 0), 'n', count(*) filter (where o.paid_at >= t0 and o.paid_at < t1),
        'back', coalesce(sum(o.amount) filter (where o.returned_at >= t0 and o.returned_at < t1), 0))
      from internal.prepay_orders o where o.business_id = p_business_id and o.paid_at is not null),
    'from', (select jsonb_build_object('total', coalesce(sum(q.s), 0), 'cash', coalesce(sum(q.s) filter (where q.t = 'cash'), 0), 'card', coalesce(sum(q.s) filter (where q.t = 'card'), 0),
        'online', coalesce(sum(q.s) filter (where q.t = 'online'), 0), 'none', coalesce(sum(q.s) filter (where q.t = 'none'), 0), 'unpaid', coalesce(sum(q.s) filter (where q.t = 'unpaid'), 0))
      from (
        select 'online' t, case i.kind when 'kept' then i.sum else least(i.sum, v.prepaid) end s from internal.income(p_business_id, t0, t1) i join public.visits v on v.id = i.visit_id
        union all
        select case when v.paid_at is null then 'unpaid' else coalesce(t.till, 'none') end, greatest(i.sum - v.prepaid, 0) from internal.income(p_business_id, t0, t1) i join public.visits v on v.id = i.visit_id
          left join internal.visit_till t on t.visit_id = v.id where i.kind = 'visit'
        union all
        select coalesce(p.till, 'none'), p.price from public.passes p where p.business_id = p_business_id and p.sold_at >= t0 and p.sold_at < t1 and p.cancelled_at is null) q));
end $$;

create function public.save_cash_move(p_business_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p: {kind: in | out | swap, till, amount, date, note, new_id} нове; з id: виправити. swap: з till до іншої каси
declare c internal.cash_moves; day_ date; i uuid;
begin
  perform internal.money_lock(p_business_id); perform internal.need_object(p);
  day_ := (now() at time zone internal.loc_tz(internal.main_location(p_business_id)))::date;
  c.kind := internal.jtext(p, 'kind', 10, null); c.till := internal.need_till(internal.jtext(p, 'till', 10, null)); c.amount := internal.jint(p, 'amount', 1, 999999999, null);
  c.note := internal.jtext(p, 'note', 200, null); c.on_date := internal.jdate(p, 'date', '2000-01-01', day_); i := internal.juuid(p, 'id');
  if c.kind is null or c.kind not in ('in', 'out', 'swap') or c.till is null or c.amount is null then perform internal.fail('BAD_INPUT', 'kind/till/amount'); end if;
  if i is not null then
    update internal.cash_moves set kind = c.kind, till = c.till, amount = c.amount, on_date = c.on_date, note = c.note where id = i and business_id = p_business_id;
    if not found then perform internal.fail('NOT_FOUND'); end if;
    return jsonb_build_object('id', i);
  end if;
  i := coalesce(internal.juuid(p, 'new_id'), gen_random_uuid());                         -- повтор того самого запиту не додасть двічі
  if exists (select from internal.cash_moves where id = i) then
    if not exists (select from internal.cash_moves where id = i and business_id = p_business_id) then perform internal.fail('BAD_INPUT', 'new_id'); end if;
    return jsonb_build_object('id', i);
  end if;
  if (select count(*) from internal.cash_moves where business_id = p_business_id) >= 50000 then perform internal.fail('LIMIT_REACHED', 'moves'); end if;
  insert into internal.cash_moves (id, business_id, kind, till, amount, on_date, note) values (i, p_business_id, c.kind, c.till, c.amount, c.on_date, c.note);
  return jsonb_build_object('id', i);
end $$;
create function public.delete_cash_move(p_business_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.money_lock(p_business_id);
  delete from internal.cash_moves where id = p_id and business_id = p_business_id;
  if not found then perform internal.fail('NOT_FOUND'); end if;
  return jsonb_build_object('id', p_id);
end $$;
create function public.set_till(p_business_id uuid, p_kind text, p_id uuid, p_till text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Власник виправляє касу вже записаного. p_till null: «не вказано». Щомісячна витрата: одразу за всі місяці цього рядка
declare v public.visits; t text := internal.need_till(p_till); n int := 0;
begin
  perform internal.need_role(p_business_id, '{owner}');
  if p_kind = 'visit' then
    v := internal.lock_visit(p_id);
    if v.id is null or v.business_id <> p_business_id then perform internal.fail('NOT_FOUND'); end if;
    if v.paid_at is null or v.status = 'cancelled' then perform internal.fail('WRONG_STATUS', v.status::text); end if;
    if t is null then delete from internal.visit_till where visit_id = v.id;
    else insert into internal.visit_till (visit_id, business_id, till) values (v.id, v.business_id, t) on conflict (visit_id) do update set till = excluded.till; end if;
    n := 1;
  elsif p_kind = 'expense' then perform internal.money_lock(p_business_id); update public.expenses set till = t where id = p_id and business_id = p_business_id; get diagnostics n = row_count;
  elsif p_kind = 'payout' then perform internal.money_lock(p_business_id); update public.pay_entries set till = t where id = p_id and business_id = p_business_id and kind = 'payout'; get diagnostics n = row_count;
  elsif p_kind = 'pass' then update public.passes set till = t where id = p_id and business_id = p_business_id; get diagnostics n = row_count;
  else perform internal.fail('BAD_INPUT', 'kind'); end if;
  if n = 0 then perform internal.fail('NOT_FOUND'); end if;
  return jsonb_build_object('id', p_id, 'till', t);
end $$;

-- ---------- Гроші вже показують касу витрати й виплати --------------------------
alter function public.app_money(uuid, date) rename to app_money_core; alter function public.app_money_core(uuid, date) set schema internal;
create function public.app_money(p_business_id uuid, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb := internal.app_money_core(p_business_id, p_month);
begin
  return r || jsonb_build_object(
    'list', (select coalesce(jsonb_agg(x || jsonb_build_object('till', e.till) order by o), '[]') from jsonb_array_elements(r -> 'list') with ordinality q(x, o) join public.expenses e on e.id = (x ->> 'id')::uuid),
    'staff', (select coalesce(jsonb_agg(s || jsonb_build_object('entries', (select coalesce(jsonb_agg(x || jsonb_build_object('till', e.till) order by i), '[]')
        from jsonb_array_elements(s -> 'entries') with ordinality q(x, i) join public.pay_entries e on e.id = (x ->> 'id')::uuid)) order by o), '[]') from jsonb_array_elements(r -> 'staff') with ordinality w(s, o)));
end $$;

-- ---------- Список візитів: докладне лише там, де воно є ------------------------
-- У календарі тисячі візитів. Функції для кожного рядка кличемо тільки для проживань, касу дописуємо в готовий рядок.
create or replace function internal.staff_visits(p_ids uuid[]) returns table (id uuid, starts_at timestamptz, j json) language sql stable as $$
  select x.id, x.starts_at, case when s.visit_id is not null or exists (select from public.visit_items i where i.visit_id = x.id and i.hour_unit is not null) then (x.j::jsonb || internal.visit_more(x.id))::json
      when t.till is not null then (rtrim(x.j::text, '}') || ', "till":' || to_json(t.till) || '}')::json else x.j end
  from internal.staff_core(p_ids) x left join public.stays s on s.visit_id = x.id left join internal.visit_till t on t.visit_id = x.id $$;
revoke all on function internal.staff_visits(uuid[]) from public, anon, authenticated;

-- ---------- Права ------------------------------------------------------------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'internal' and (p.proname like 'mono%' or p.proname in ('prepay_apply', 'prepay_view', 'when_', 'tick_cash', 'cash_forget', 'till_off', 'vis_cash', 'need_till', 'cut_expense', 'till_moves', 'expense_core', 'pay_core', 'sell_core', 'app_money_core'))
       or n.nspname = 'public' and (p.proname like 'mono%' or p.proname in ('set_visit_paid', 'save_expense', 'add_pay_entry', 'sell_pass', 'app_money', 'app_cash', 'save_cash_move', 'delete_cash_move', 'set_till')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
    if f.nspname = 'public' then execute format('grant execute on function %s to service_role', f.s); end if;
    if f.nspname = 'public' and (f.proname not like 'mono%' or f.proname = 'mono_connect') then execute format('grant execute on function %s to authenticated', f.s); end if;
  end loop;
end $$;
