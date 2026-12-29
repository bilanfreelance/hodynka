-- Версія 2.6: платежі списком (доплата, частина, повернення), вільно від сьогоднішнього заїзду, дати в рядках ціни, стилі карти й пагорби,
-- спільні зручності, список прибирання, поломки, догляд, завдаток на картку, щоденні копії.

-- ---------- гроші ----------
alter table internal.visit_parts drop constraint visit_parts_amount_check, add constraint visit_parts_amount_check check (amount <> 0);
-- Платежі одного запису, від першого до останнього. back: гроші повернули гостю
create function internal.pays(p_visit uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'sum', q.amount, 'till', q.till, 'at', internal.local(q.at, internal.unit_tz(q.business_id))) order by q.at, q.amount desc), '[]')
  from (select p.id::text, p.amount, p.till, p.at, p.business_id from internal.visit_parts p where p.visit_id = p_visit
    union all select 'last', v.total - v.prepaid - internal.taken(v.id), t.till, v.paid_at, v.business_id from public.visits v left join internal.visit_till t on t.visit_id = v.id where v.id = p_visit and v.paid_at is not null and v.total - v.prepaid <> internal.taken(v.id)) q $$;

-- Ціна зменшилась після оплати: різницю записуємо як повернення. Дозволяє це лише дія команди (hodynka.refund)
create or replace function internal.part_settle(p_visit uuid) returns void language plpgsql as $$
declare v public.visits; t bigint := internal.taken(p_visit); x internal.visit_parts;
begin
  if not exists (select from internal.visit_parts where visit_id = p_visit) then return; end if;
  select * into v from public.visits where id = p_visit;
  if v.total - v.prepaid < t then
    if coalesce(current_setting('hodynka.refund', true), '') <> 'on' then perform internal.fail('VISIT_PAID'); end if;
    insert into internal.visit_parts (visit_id, business_id, amount, till, at) select v.id, v.business_id, v.total - v.prepaid - t, (select p.till from internal.visit_parts p where p.visit_id = v.id and p.amount > 0 order by p.at desc limit 1), clock_timestamp();
    t := v.total - v.prepaid;
  end if;
  if v.total - v.prepaid > t or v.paid_at is not null or v.total <= v.prepaid then return; end if;
  delete from internal.visit_parts where id = (select id from internal.visit_parts where visit_id = v.id and amount > 0 order by at desc, id limit 1) returning * into x;
  if x.id is null then return; end if;
  update public.visits set paid_at = x.at, updated_at = now() where id = v.id;
  if x.till is not null then insert into internal.visit_till (visit_id, business_id, till) values (v.id, v.business_id, x.till) on conflict (visit_id) do update set till = excluded.till; end if;
end $$;

-- p_amount > 0: гість заплатив частину або решту; < 0: гроші повернули. p_due: скільки, на думку застосунку, лишилося; застаріле не записуємо
create function public.add_payment(p_visit_id uuid, p_amount bigint, p_till text, p_due bigint default null) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.lock_visit(p_visit_id); due bigint; got bigint;
begin
  if internal.access(v, null) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_role(v.business_id, '{owner,admin,receptionist}');
  if p_till is null then perform internal.fail('BAD_INPUT', 'till'); end if; perform internal.need_till(p_till);
  if v.status in ('cancelled', 'waitlisted') then perform internal.fail('WRONG_STATUS', v.status::text); end if;
  got := internal.taken(v.id) + case when v.paid_at is not null then v.total - v.prepaid - internal.taken(v.id) else 0 end; due := v.total - v.prepaid - got;
  if p_due is not null and p_due <> due then perform internal.fail('VERSION_CONFLICT', due::text); end if;
  if coalesce(p_amount, 0) = 0 or p_amount > due or p_amount < 0 and -p_amount > got then perform internal.fail('BAD_INPUT', 'amount'); end if;
  if p_amount > 0 and v.pay_until is not null then update public.visits set pay_until = null, updated_at = now() where id = v.id; end if;
  if v.paid_at is not null then v := internal.part_open(v); end if;
  insert into internal.visit_parts (visit_id, business_id, amount, till, at) values (v.id, v.business_id, p_amount, p_till, clock_timestamp());
  if p_amount > 0 then perform internal.part_settle(v.id); end if;
  return public.app_visit(v.id);
end $$;
select internal.patch('public.app_visit(uuid)', $p$select to_jsonb(q.r) ||$p$, $p$select to_jsonb(q.r) || jsonb_build_object('pays', internal.pays(p_visit_id)) ||$p$);

-- Оплачене бронювання команда змінює вільно: дорожче = лишається доплата, дешевше = різницю записано як повернення
select internal.patch('public.stay_change(uuid, jsonb, text, integer, bigint)', $p$if nf <> f and v.paid_at is not null and v.total > v.prepaid then perform internal.fail('VISIT_PAID'); end if;$p$,
  $p$if nf <> f and (v.paid_at is not null and v.total > v.prepaid or internal.taken(v.id) <> 0) then
    if who = 'client' and nf < f then perform internal.fail('VISIT_PAID'); end if;
    if who = 'staff' then perform set_config('hodynka.refund', 'on', true); end if; v := internal.part_open(v);
  end if;$p$);
-- Гість прибрав сауну чи сніданок: заклад бачить це в «Що нового». Новий день заїзду має власне повідомлення
select internal.patch('public.stay_change(uuid, jsonb, text, integer, bigint)', $p$perform internal.stay_put(v, s, i, c, old, true);$p$,
  $p$perform internal.stay_put(v, s, i, c, old, true);
  if who = 'client' and (c ->> 'from')::date = s.from_d then perform internal.tell_kind(v.business_id, 'visit', null, s.unit_id, 'edit', 'Гість змінив бронювання: ' || (select name from public.units where id = s.unit_id), v.client_name || case when nf <> f then ', було ' || internal.sum_ua(f, b.currency) || ', стало ' || internal.sum_ua(nf, b.currency) else '' end, 'visit:' || v.id); end if;$p$);
select internal.patch('public.visit_drop_item(uuid, uuid, text)', $p$if it.price > 0 and v.paid_at is not null and v.total > v.prepaid then perform internal.fail('VISIT_PAID'); end if;$p$,
  $p$if it.price > 0 and (v.paid_at is not null and v.total > v.prepaid or internal.taken(v.id) <> 0) then if who = 'client' then perform internal.fail('VISIT_PAID'); end if; perform set_config('hodynka.refund', 'on', true); v := internal.part_open(v); end if;$p$);
select internal.patch('public.visit_drop_item(uuid, uuid, text)', $p$perform internal.reprice(v.id, v.discount_rate, v.discount);$p$,
  $p$perform internal.reprice(v.id, v.discount_rate, v.discount); perform internal.part_settle(v.id);
  if who = 'client' then perform internal.tell_kind(v.business_id, 'cancel', null, null, 'edit', 'Гість прибрав із запису: ' || it.service_name, v.client_name || case when nf <> f then ', було ' || internal.sum_ua(f, (select currency from public.businesses where id = v.business_id)) || ', стало ' || internal.sum_ua(nf, (select currency from public.businesses where id = v.business_id)) else '' end, 'visit:' || v.id); end if;$p$);

-- Гості виїхали раніше й проживання завершене: виручка вже є, хоч останній день за бронюванням ще попереду
create or replace function internal.income(p_business uuid, p_from timestamptz, p_to timestamptz) returns table (at timestamptz, done timestamptz, kind text, sum bigint, visit_id uuid) language sql stable as $$
  select v.starts_at, least(v.ends_at, s.left_at), 'visit', v.total, v.id from public.visits v left join public.stays s on s.visit_id = v.id and s.state = 'out'
    where v.business_id = p_business and v.starts_at >= p_from and v.starts_at < p_to and internal.happened(v.status, least(v.ends_at, s.left_at))
  union all
  select v.starts_at, v.starts_at, 'kept', v.prepaid, v.id from public.visits v
    where v.business_id = p_business and v.starts_at >= p_from and v.starts_at < p_to and v.status = 'no_show' and v.prepaid > 0
  union all
  select p.sold_at, p.sold_at, 'pass', p.price, null from public.passes p
    where p.business_id = p_business and p.sold_at >= p_from and p.sold_at < p_to and p.cancelled_at is null $$;

-- ---------- гість бачить правду ----------
-- Заїзд сьогодні: місце вже не вільне, хоч гості ще в дорозі
select internal.patch('public.stay_now(uuid)', 'from unnest(z.busy) r where r @> now()) k', $p$from unnest(z.busy) r where r @> now() or u.mode = 'night' and r @> ((((now() at time zone tz_)::date + u.check_in) at time zone tz_) + interval '1 minute') order by upper(r) desc limit 1) k$p$);
-- Дні в рядках ціни: d0 і d1, коли ночі йдуть поспіль
select internal.patch('internal.stay_calc_core(businesses, jsonb, boolean, stays)', $p$'sum', y.c * y.p, 'kind', y.k) order by y.f), '[]') into lines$p$, $p$'sum', y.c * y.p, 'kind', y.k) || case when y.z::date - y.f::date + 1 = y.c then jsonb_build_object('d0', y.f, 'd1', y.z) else '{}' end order by y.f), '[]') into lines$p$);
select internal.patch('internal.stay_calc_core(businesses, jsonb, boolean, stays)', $p$count(*) c, min(e2 ->> 'd') f from$p$, $p$count(*) c, min(e2 ->> 'd') f, max(e2 ->> 'd') z from$p$);
select internal.patch('internal.stay_calc_core(businesses, jsonb, boolean, stays)', $p$'price', ex, 'sum', v, 'kind', 'guest')$p$, $p$'price', ex, 'sum', v, 'kind', 'guest', 'g', extra, 'k', n)$p$);
select internal.patch('internal.hour_note(units, timestamptz, integer, integer, integer, bigint, text)', $p$|| case when fee > 0 then jsonb_build_object('fee', fee) else '{}' end$p$,
  $p$|| case when s.price is null and h.stay_price is null and extract(isodow from d) in (6, 7) and coalesce(h.price_weekend, h.price) <> h.price then '{"we": true}' else '{}' end::jsonb || case when fee > 0 then jsonb_build_object('fee', fee) else '{}' end$p$);

-- ---------- карта ----------
select internal.patch('internal.territory(uuid, jsonb)', $p$'{on,photo,items,live,osm,name,more}'$p$, $p$'{on,photo,items,live,osm,name,more,style}'$p$);
select internal.patch('internal.territory(uuid, jsonb)', $p$'more', more);$p$, $p$'more', more, 'style', case when t ->> 'style' in ('city', 'topo', 'hodynka', 'paper', 'above', 'evening') then t ->> 'style' end);$p$);
select internal.patch('internal.territory_items(jsonb)', $p$k in ('wood', 'water', 'sand')$p$, $p$k in ('wood', 'water', 'sand', 'hill')$p$);

-- ---------- дрібні налаштування одним мішком ----------
-- common: зручності, які одні на всіх (грилі, басейн); checklist: що перевірити під час прибирання; card: завдаток переказом на картку
alter table public.businesses add column more jsonb not null default '{}';
create function public.save_more(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare m jsonb; c jsonb; n text;
begin
  perform internal.config_lock(p_business_id); perform internal.need_object(p); perform internal.only_keys(p, '{common,checklist,card}', 'more');
  select more into m from public.businesses where id = p_business_id;
  if p ? 'common' then
    if jsonb_typeof(p -> 'common') <> 'array' or exists (select from jsonb_array_elements(p -> 'common') y where jsonb_typeof(y) <> 'string' or y #>> '{}' !~ '^[a-z]{2,12}$') then perform internal.fail('BAD_INPUT', 'common'); end if;
    m := m || jsonb_build_object('common', (select coalesce(jsonb_agg(distinct y), '[]') from jsonb_array_elements(p -> 'common') y));
  end if;
  if p ? 'checklist' then
    if jsonb_typeof(p -> 'checklist') <> 'array' or jsonb_array_length(p -> 'checklist') > 20 or exists (select from jsonb_array_elements(p -> 'checklist') y where jsonb_typeof(y) <> 'string' or length(btrim(y #>> '{}')) not between 1 and 80) then perform internal.fail('BAD_INPUT', 'checklist'); end if;
    m := m || jsonb_build_object('checklist', p -> 'checklist');
  end if;
  if p ? 'card' then
    perform internal.need_role(p_business_id, '{owner}'); c := p -> 'card';
    if c = 'null' then m := m - 'card';
    else
      perform internal.only_keys(c, '{number,name,percent,note}', 'card'); n := regexp_replace(coalesce(c ->> 'number', ''), '\s', '', 'g');
      if n !~ '^(\d{16}|UA\d{27})$' then perform internal.fail('BAD_INPUT', 'number'); end if;
      m := m || jsonb_build_object('card', jsonb_build_object('number', n, 'name', internal.jtext(c, 'name', 60, null), 'percent', coalesce(internal.jint(c, 'percent', 1, 100, 30), 30), 'note', internal.jtext(c, 'note', 200, null)));
    end if;
  end if;
  update public.businesses set more = m where id = p_business_id; return m;
end $$;
select internal.patch('public.app_config(uuid)', $p$|| internal.cfg_more(p_business_id, adm));$p$, $p$|| internal.cfg_more(p_business_id, adm) || jsonb_build_object('more', (select more from public.businesses where id = p_business_id)));$p$);
select internal.patch('internal.cleaner_config(uuid)', $p$'clean_by', b.clean_by)$p$, $p$'clean_by', b.clean_by, 'more', jsonb_build_object('checklist', b.more -> 'checklist'))$p$);
create function internal.pub_season(p_business uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('more', jsonb_strip_nulls(jsonb_build_object('common', b.more -> 'common', 'card', case when b.more ? 'card' then jsonb_build_object('percent', b.more -> 'card' -> 'percent') end)) || jsonb_build_object('shut', (select coalesce(jsonb_agg(distinct x.on_date order by x.on_date), '[]') from public.hours_exceptions x where x.business_id = b.id and x.resource_id is null and x.closed and x.on_date >= current_date - 1)), 'seasons', (select coalesce(jsonb_agg(internal.season_json(s) - 'min_nights' order by s.unit_ids = '{}', s.to_d - s.from_d, s.created_at desc, s.id), '[]') from public.seasons s
    where s.business_id = b.id and s.to_d >= current_date - 1 and num_nonnulls(s.price, s.percent) > 0)) from public.businesses b where b.id = p_business $$;
select internal.patch('public.get_public_business(text)', $p$|| internal.pub_more(b);$p$, $p$|| internal.pub_more(b) || coalesce(internal.pub_season(b), '{}');$p$);

-- Номер картки для завдатку: лише тому, хто вже забронював, і лише поки нічого не сплачено. sum: за все бронювання разом, якщо обʼєктів кілька
create function internal.stay_card(p_visit uuid) returns jsonb language sql stable as $$
  select b.more -> 'card' || jsonb_build_object('sum', q.sum, 'rest', q.total - q.sum) from public.visits v join public.stays s on s.visit_id = v.id join public.businesses b on b.id = v.business_id
    cross join lateral (select sum(y.total) total, sum(case when p.pct >= 100 then y.total else least(y.total, ceil(y.total * p.pct / 1000.0) * 10) end)::bigint sum from public.visits y cross join (select coalesce((b.more -> 'card' ->> 'percent')::int, 30) pct) p
      where (y.id = v.id or v.party is not null and y.party = v.party) and y.status = 'confirmed' and y.paid_at is null and y.prepaid = 0 and internal.taken(y.id) = 0) q
    where v.id = p_visit and b.more ? 'card' and v.status = 'confirmed' and v.source = 'online' and v.pay_until is null and v.paid_at is null and v.prepaid = 0 and internal.taken(v.id) = 0 and s.state = 'booked' and v.starts_at > now() - interval '1 day' and q.sum > 0 $$;
select internal.patch('public.stay_info(uuid, text)', $p$return jsonb_build_object('valid', good, $p$, $p$return jsonb_build_object('valid', good, 'card', internal.stay_card(v.id), $p$);

-- ---------- лапки в назвах ----------
create function internal.quotes() returns trigger language plpgsql as $$ begin if new.name like '%"%"%' then new.name := regexp_replace(new.name, '"([^"]+)"', '«\1»', 'g'); end if; return new; end $$;
create trigger quotes before insert or update of name on public.businesses for each row execute function internal.quotes();
create trigger quotes before insert or update of name on public.units for each row execute function internal.quotes();
create trigger quotes before insert or update of name on public.services for each row execute function internal.quotes();
update public.businesses set name = name where name like '%"%"%';
update public.units set name = name where name like '%"%"%';
update public.services set name = name where name like '%"%"%';

-- ---------- поломки й догляд ----------
create table internal.snags (id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses on delete cascade, unit_id uuid, visit_id uuid, text text not null, photo text, who text, guest boolean not null default false, at timestamptz not null default clock_timestamp(), done_at timestamptz);
create index snags_open on internal.snags (business_id, at desc);
create table internal.cares (id uuid primary key, business_id uuid not null references public.businesses on delete cascade, unit_id uuid, name text not null, every int not null check (every between 1 and 1100), last_on date not null, told date, created_at timestamptz not null default clock_timestamp());
create index cares_biz on internal.cares (business_id);
alter table internal.snags enable row level security; alter table internal.cares enable row level security;

create function public.app_care(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare cl boolean := internal.is_cleaner(p_business_id); tz_ text := internal.unit_tz(p_business_id);
begin
  if not cl then perform internal.need_role(p_business_id, '{owner,admin,receptionist}'); end if;
  return jsonb_build_object('snags', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'unit_id', q.unit_id, 'unit', q.name, 'text', q.text, 'photo', q.photo, 'who', q.who, 'guest', q.guest, 'visit_id', case when not cl then q.visit_id end, 'at', internal.local(q.at, tz_), 'done', q.done_at is not null) order by q.done_at is not null, q.at desc), '[]')
      from (select s.*, u.name from internal.snags s left join public.units u on u.id = s.unit_id where s.business_id = p_business_id and (s.done_at is null or s.done_at > now() - interval '14 days') order by s.done_at is not null, s.at desc limit 100) q),
    'cares', case when cl then '[]' else (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'unit_id', c.unit_id, 'unit', u.name, 'name', c.name, 'every', c.every, 'last', c.last_on, 'next', c.last_on + c.every) order by c.last_on + c.every, c.created_at), '[]') from internal.cares c left join public.units u on u.id = c.unit_id where c.business_id = p_business_id and (u.id is null or u.gone_at is null)) end);
end $$;
create function public.save_snag(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare u uuid := internal.juuid(p, 'unit_id'); d uuid := internal.juuid(p, 'done'); t text; ph text; n text; me text;
begin
  if not internal.is_cleaner(p_business_id) then perform internal.need_role(p_business_id, '{owner,admin,receptionist}'); end if;
  if d is not null then update internal.snags set done_at = case when internal.jbool(p, 'undo', false) then null else now() end where id = d and business_id = p_business_id; return public.app_care(p_business_id); end if;
  select name into n from public.units where id = u and business_id = p_business_id and gone_at is null; if n is null then perform internal.fail('UNKNOWN_UNIT'); end if;
  t := internal.jtext(p, 'text', 300, null); ph := internal.jtext(p, 'photo', 120, null); if t is null and ph is null then perform internal.fail('BAD_INPUT', 'text'); end if;
  if ph is not null and not internal.photo_ok(p_business_id, 'snag', ph) then perform internal.fail('BAD_INPUT', 'photo'); end if;
  if (select count(*) from internal.snags where business_id = p_business_id and done_at is null) >= 100 then perform internal.fail('LIMIT_REACHED', 'snags'); end if;
  select name into me from public.users where id = internal.uid();
  insert into internal.snags (business_id, unit_id, text, photo, who) values (p_business_id, u, coalesce(t, 'Дивись фото'), ph, me);
  perform internal.tell_kind(p_business_id, 'info', internal.uid(), u, 'bell', 'Щось зламано: ' || n, coalesce(t, 'Дивись фото'), 'care');
  return public.app_care(p_business_id);
end $$;
create function public.save_care(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare i uuid := internal.juuid(p, 'id'); u uuid; c internal.cares; today date := (now() at time zone internal.unit_tz(p_business_id))::date;
begin
  perform internal.need_role(p_business_id, '{owner,admin,receptionist}'); if i is null then perform internal.fail('BAD_INPUT', 'id'); end if;
  if internal.jbool(p, 'drop', false) then delete from internal.cares where id = i and business_id = p_business_id; return public.app_care(p_business_id); end if;
  if internal.jbool(p, 'did', false) then update internal.cares set last_on = today where id = i and business_id = p_business_id; return public.app_care(p_business_id); end if;
  select * into c from internal.cares where id = i; if c.id is not null and c.business_id <> p_business_id then perform internal.fail('NOT_FOUND'); end if;
  if c.id is null and (select count(*) from internal.cares where business_id = p_business_id) >= 100 then perform internal.fail('LIMIT_REACHED', 'cares'); end if;
  u := internal.juuid(p, 'unit_id'); if u is not null and not exists (select from public.units where id = u and business_id = p_business_id and gone_at is null) then perform internal.fail('UNKNOWN_UNIT'); end if;
  c.name := internal.jtext(p, 'name', 80, c.name); c.every := internal.jint(p, 'every', 1, 1100, c.every); c.last_on := case when p ? 'last' then internal.jdate(p, 'last', '2020-01-01', '2100-01-01') else coalesce(c.last_on, today) end;
  if c.name is null or c.every is null or c.last_on > today then perform internal.fail('BAD_INPUT', 'name/every/last'); end if;
  insert into internal.cares (id, business_id, unit_id, name, every, last_on) values (i, p_business_id, u, c.name, c.every, c.last_on) on conflict (id) do update set unit_id = excluded.unit_id, name = excluded.name, every = excluded.every, last_on = excluded.last_on;
  return public.app_care(p_business_id);
end $$;
-- О девʼятій ранку того дня, коли час подбати: одне нагадування
create function internal.tick_care() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare c record;
begin
  for c in update internal.cares k set told = l.d from (select b.id, (now() at time zone b.tz)::date d, extract(hour from now() at time zone b.tz) h from public.businesses b) l
    where l.id = k.business_id and l.h between 9 and 20 and k.last_on + k.every = l.d and k.told is distinct from l.d returning k.* loop
    perform internal.tell_kind(c.business_id, 'info', null, c.unit_id, 'clock', 'Час подбати: ' || c.name, (select name from public.units where id = c.unit_id), 'care');
  end loop;
end $$;
select internal.patch('internal.notify_tick()', $p$'tick_qr']$p$, $p$'tick_qr', 'tick_care']$p$);
-- «Що нового» розрізняє бронювання житла й погодинні записи
select internal.patch('public.get_news(text, timestamptz, boolean, boolean)', $p$'business_id', q.business_id, 'local_start',$p$, $p$'business_id', q.business_id, 'stay', (select jsonb_build_object('unit', u.name, 'kind', u.kind, 'from', s.from_d, 'to', s.to_d) from public.stays s join public.units u on u.id = s.unit_id where s.visit_id = q.vid), 'local_start',$p$);
insert into internal.phrases (uk, en) values ('Щось зламано: {}', 'Something is broken: {}'), ('Гість просить допомоги: {}', 'A guest needs help: {}'), ('Час подбати: {}', 'Time to take care: {}'), ('Гість змінив бронювання: {}', 'The guest changed the booking: {}'), ('Гість прибрав із запису: {}', 'The guest removed from the visit: {}'), ('{}, було {}, стало {}', '{}, was {}, now {}'), ('Дивись фото', 'See the photo') on conflict do nothing;
-- Гість із QR-сторінки або зі свого бронювання: «Щось не так»
create function public.guest_snag(p_visit_id uuid, p_text text, p_token text default null) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits := internal.lock_visit(p_visit_id); via_ text := internal.more_gate(v, p_token); s public.stays; t text := left(btrim(coalesce(p_text, '')), 300); n text;
begin
  select * into s from public.stays where visit_id = v.id; if s.visit_id is null then perform internal.fail('NOT_FOUND', 'stay'); end if;
  if v.status not in ('confirmed', 'completed') or s.state = 'out' or v.ends_at < now() then perform internal.fail('WRONG_STATUS'); end if;
  if length(t) < 2 then perform internal.fail('BAD_INPUT', 'text'); end if;
  if (select count(*) from internal.snags where visit_id = v.id) >= 10 then perform internal.fail('TOO_MANY_ORDERS'); end if;
  select name into n from public.units where id = s.unit_id;
  insert into internal.snags (business_id, unit_id, visit_id, text, who, guest) values (v.business_id, s.unit_id, v.id, t, v.client_name, true);
  perform internal.tell_kind(v.business_id, 'info', null, s.unit_id, 'bell', 'Гість просить допомоги: ' || n, t, 'care');
  return jsonb_build_object('ok', true);
end $$;
select internal.patch('internal.may_add_photo(text)', '(cover|logo|work|face|unit|map)', '(cover|logo|work|face|unit|mini|map|snag)');
select internal.patch('internal.may_add_photo(text)', $p$when 'face' then 60$p$, $p$when 'face' then 60 when 'snag' then 60$p$);
select internal.patch('internal.may_add_photo(text)', $p$case k when 'work'$p$, $p$case case k when 'mini' then 'unit' else k end when 'work'$p$);
select internal.patch('internal.my_photo(text)', $p$(m.role in ('owner', 'admin') or$p$, $p$(m.role in ('owner', 'admin') or split_part(p_name, '/', 2) like 'snag-%' and (m.role = 'receptionist' or m.cleaner) or$p$);

-- ---------- щоденні копії ----------
-- Раз на ніч, лише коли щось змінилося. Тримаємо 14 останніх; записи гостей база й так ніколи не видаляє, тому тут налаштування й гості
create table internal.copies (business_id uuid not null references public.businesses on delete cascade, day date not null, data jsonb not null, primary key (business_id, day));
alter table internal.copies enable row level security;
create function internal.copy_of(p_business uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('territory', (select territory from public.businesses where id = p_business),
    'units', (select coalesce(jsonb_agg(to_jsonb(u) - '{dirty,cleaned_at,cleaned_by}'::text[] order by u.id), '[]') from public.units u where business_id = p_business and gone_at is null),
    'houses', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.houses x where business_id = p_business), 'seasons', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.seasons x where business_id = p_business),
    'addons', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.addons x where business_id = p_business), 'packages', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.packages x where business_id = p_business),
    'clients', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.clients x where business_id = p_business)) $$;
create function internal.copy_all() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b uuid; d jsonb;
begin
  for b in select x.id from public.businesses x where not exists (select from internal.trash t where t.business_id = x.id) loop
    begin
      d := internal.copy_of(b); if d = (select c.data from internal.copies c where c.business_id = b order by c.day desc limit 1) then continue; end if;
      insert into internal.copies (business_id, day, data) values (b, current_date, d) on conflict (business_id, day) do update set data = excluded.data;
      delete from internal.copies c where c.business_id = b and c.day not in (select day from internal.copies where business_id = b order by day desc limit 14);
    exception when others then raise warning 'copy_all %: %', b, sqlerrm; end;
  end loop;
end $$;
select internal.patch('internal.clean()', 'perform internal.empty_trash();', 'perform internal.empty_trash(); perform internal.copy_all();');
-- Перелік копій: день і скільки чого в ній
create function public.copies(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.need_role(p_business_id, '{owner}');
  return (select coalesce(jsonb_agg(jsonb_build_object('day', c.day, 'units', jsonb_array_length(c.data -> 'units'), 'clients', jsonb_array_length(c.data -> 'clients'), 'extras', jsonb_array_length(c.data -> 'seasons') + jsonb_array_length(c.data -> 'addons') + jsonb_array_length(c.data -> 'packages'), 'map', coalesce(jsonb_typeof(c.data -> 'territory') = 'object', false)) order by c.day desc), '[]') from internal.copies c where c.business_id = p_business_id);
end $$;
-- parts: map | units | extras | clients. Нове, чого в копії не було, лишається; бронювання не змінюються
create function public.copy_back(p_business_id uuid, p_day date, p_parts text[]) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare d jsonb; u public.units; w public.units; n int := 0; k int; now_ jsonb;
begin
  perform internal.config_lock(p_business_id); perform internal.need_role(p_business_id, '{owner}');
  select data into d from internal.copies where business_id = p_business_id and day = p_day; if d is null then perform internal.fail('NOT_FOUND', 'copy'); end if;
  if p_parts is null or p_parts = '{}' or not p_parts <@ '{map,units,extras,clients}'::text[] then perform internal.fail('BAD_INPUT', 'parts'); end if;
  now_ := internal.copy_of(p_business_id);                                                              -- на випадок «повернув не те»: сьогоднішній стан теж стає копією
  if p_day <> current_date then insert into internal.copies (business_id, day, data) values (p_business_id, current_date, now_) on conflict (business_id, day) do update set data = excluded.data; end if;
  if 'units' = any (p_parts) or 'map' = any (p_parts) then
    insert into public.houses select x.* from jsonb_populate_recordset(null::public.houses, d -> 'houses') x where x.business_id = p_business_id on conflict (id) do nothing; get diagnostics k = row_count; n := n + k;
  end if;
  if 'map' = any (p_parts) then update public.businesses set territory = nullif(d -> 'territory', 'null') where id = p_business_id; end if;
  perform set_config('hodynka.unit', 'on', true);
  for w in select x.* from jsonb_populate_recordset(null::public.units, d -> 'units') x where x.business_id = p_business_id loop
    select * into u from public.units where id = w.id and business_id = p_business_id for update; continue when u.id is null;
    if 'units' = any (p_parts) then
      if u.gone_at is not null then
        update public.units set gone_at = null where id = u.id; update public.resources set active = true where id = u.resource_id; update public.services set active = true where id = u.service_id; n := n + 1;
      elsif to_jsonb(u) - '{dirty,cleaned_at,cleaned_by,map}'::text[] <> to_jsonb(w) - '{dirty,cleaned_at,cleaned_by,map}'::text[] then n := n + 1; end if;
      if not 'map' = any (p_parts) then w.map := u.map; end if; if w.house_id is not null and not exists (select from public.houses where id = w.house_id) then w.house_id := null; end if;
      perform internal.put_unit(w);
    elsif 'map' = any (p_parts) and u.gone_at is null then update public.units set map = w.map where id = u.id; end if;
  end loop;
  perform set_config('hodynka.unit', '', true);
  if 'extras' = any (p_parts) then
    insert into public.seasons select x.* from jsonb_populate_recordset(null::public.seasons, d -> 'seasons') x where x.business_id = p_business_id on conflict (id) do nothing; get diagnostics k = row_count; n := n + k;
    insert into public.addons select x.* from jsonb_populate_recordset(null::public.addons, d -> 'addons') x where x.business_id = p_business_id on conflict (id) do nothing; get diagnostics k = row_count; n := n + k;
    insert into public.packages select x.* from jsonb_populate_recordset(null::public.packages, d -> 'packages') x where x.business_id = p_business_id and (x.hour_unit_id is null or exists (select from public.units where id = x.hour_unit_id)) on conflict (id) do nothing; get diagnostics k = row_count; n := n + k;
  end if;
  if 'clients' = any (p_parts) then
    insert into public.clients select x.* from jsonb_populate_recordset(null::public.clients, d -> 'clients') x where x.business_id = p_business_id and (x.customer_account_id is null or exists (select from public.customer_accounts a where a.id = x.customer_account_id)) on conflict do nothing; get diagnostics k = row_count; n := n + k;
  end if;
  return jsonb_build_object('back', n);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure s, p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('add_payment', 'save_more', 'app_care', 'save_snag', 'save_care', 'guest_snag', 'copies', 'copy_back') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n = 'guest_snag' then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.proname in ('pays', 'part_settle', 'income', 'pub_season', 'stay_card', 'copy_of', 'copy_all', 'quotes', 'tick_care') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;
revoke all on internal.snags, internal.cares, internal.copies from public, anon, authenticated, service_role;
