-- 2.8: правила для «Ще не знаю, коли» і передоплата переказом, яка тримає місце до оплати.
-- more.later_ahead: за скільки годин гість має обрати час (0..72). more.later_back: чи повертає заклад гроші за невикористані години.
-- more.card.hold: з якого моменту бронювання без переказу звільняються самі (лише ті, що створені пізніше)
alter table public.stays add column later_told boolean not null default false, add column later_warned boolean not null default false;
create table internal.card_told (visit_id uuid primary key references public.visits (id) on delete cascade, at timestamptz not null default now());

/* Скільки разів година p_min ще вміщується у вільний час обʼєкта */
create function internal.later_fit(b public.businesses, h public.units, p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz, p_min int, p_skip uuid) returns int language plpgsql stable as $$
declare spec jsonb; ctx record; o tstzmultirange; r tstzrange; n int := 0; k int;
begin
  p_from := greatest(p_from, now() + make_interval(hours => coalesce((b.more ->> 'later_ahead')::int, 0))); if p_from >= p_to then return 0; end if;
  spec := internal.prep(b.id, p_loc, jsonb_build_array(jsonb_build_object('service_id', h.service_id, 'duration_min', p_min, 'in_stay', true)), true);
  ctx := internal.load_ctx(internal.phys(spec), p_loc, p_tz, p_from, p_to, p_skip); o := tstzmultirange(tstzrange(p_from, p_to));
  for k in 1 .. cardinality(ctx.open) loop o := o * ctx.open[k] - ctx.busy[k]; end loop;
  for r in select unnest(o) loop n := n + floor((extract(epoch from upper(r) - lower(r)) / 60 + h.gap_min) / (p_min + h.gap_min))::int; end loop;
  return n;
end $$;
/* Скільки таких вікон уже обіцяно іншим гостям цих днів */
create function internal.later_need(p_business uuid, p_unit uuid, p_tz text, p_from timestamptz, p_to timestamptz, p_min int, p_skip uuid) returns int language sql stable as $$
  select coalesce(sum(ceil((y ->> 'min')::int / p_min::numeric)), 0)::int from public.stays s join public.visits v on v.id = s.visit_id and v.status = 'confirmed' cross join lateral jsonb_array_elements(internal.pack_left(s) -> 'all') y
    where s.business_id = p_business and s.state <> 'out' and s.visit_id is distinct from p_skip and s.from_d <= (p_to at time zone p_tz)::date and s.to_d >= (p_from at time zone p_tz)::date and y ->> 'unit_id' = p_unit::text $$;
create or replace function internal.later_room(b public.businesses, h public.units, p_loc uuid, p_tz text, p_from timestamptz, p_to timestamptz, p_min int, p_skip uuid) returns boolean language sql stable as $$
  select internal.later_fit(b, h, p_loc, p_tz, p_from, p_to, p_min, p_skip) > internal.later_need(b.id, h.id, p_tz, p_from, p_to, p_min, p_skip) $$;

/* Звичайне бронювання не забирає останній час, обіцяний гостям, які оберуть його пізніше. Власника це не обмежує */
create function internal.later_guard() returns trigger language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare w record; g record; b public.businesses; h public.units; l uuid; tz_ text; need int; k int;
begin
  for w in select v.id, v.business_id, n.resource_id, min(lower(n.during)) a, max(upper(n.during)) z from fresh n join public.visit_items i on i.id = n.visit_item_id join public.visits v on v.id = i.visit_id
      where n.active and n.kind = 'booking' and v.source = 'online' group by 1, 2, 3 loop
    select * into h from public.units where resource_id = w.resource_id and mode = 'hour' and not shared and gone_at is null limit 1; continue when h.id is null;
    continue when not exists (select from public.stays s where s.business_id = w.business_id and s.state <> 'out' and s.visit_id <> w.id and s.out_at > w.a and s.from_d <= (w.z + interval '1 day')::date and (s.terms -> 'later' ? h.id::text or s.terms -> 'pk' is not null));
    continue when internal.has_role(w.business_id, '{owner,admin,receptionist}');
    select * into b from public.businesses where id = w.business_id; select location_id into l from public.resources where id = h.resource_id; tz_ := internal.unit_tz(b.id);
    for g in select v.starts_at, v.ends_at, (y ->> 'min')::int m from public.stays s join public.visits v on v.id = s.visit_id and v.status = 'confirmed' cross join lateral jsonb_array_elements(internal.pack_left(s) -> 'all') y
        where s.business_id = b.id and s.state <> 'out' and s.visit_id <> w.id and v.starts_at < w.z and v.ends_at > w.a and y ->> 'unit_id' = h.id::text loop
      need := internal.later_need(b.id, h.id, tz_, g.starts_at, g.ends_at, g.m, w.id); k := internal.later_fit(b, h, l, tz_, g.starts_at, g.ends_at, g.m, null);
      if k < need and k < internal.later_fit(b, h, l, tz_, g.starts_at, g.ends_at, g.m, w.id) then perform internal.fail('LATER_KEPT', h.name); end if;
    end loop;
  end loop;
  return null;
end $$;
create trigger later_guard after insert on public.allocations referencing new table as fresh for each statement execute function internal.later_guard();

do $do$ declare f text := 'internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)'; begin
  perform internal.patch(f, $p$inc2 := least(inc, greatest(inc - (left_ - coalesce((lu ->> h.id::text)::int, 0)), 0));$p$, $p$inc2 := least(inc, greatest(inc - (left_ - coalesce((lu ->> h.id::text)::int, 0)), 0));
    if inc2 > 0 and not q ? 'raw' and p_public and why is null and s.visit_id is not null and st < now() + make_interval(hours => coalesce((b.more ->> 'later_ahead')::int, 0)) then why := 'LATER_SOON'; hint := b.more ->> 'later_ahead'; end if;$p$);
  perform internal.patch('public.save_more(uuid, jsonb)', $p${common,checklist,card,auto,later}$p$, $p${common,checklist,card,auto,later,later_ahead,later_back}$p$);
  perform internal.patch('public.save_more(uuid, jsonb)', $p$if p ? 'later' then$p$, $p$if p ? 'later_ahead' then m := m || jsonb_build_object('later_ahead', internal.jint(p, 'later_ahead', 0, 72, 0)); end if;
  if p ? 'later_back' then m := m || jsonb_build_object('later_back', internal.jbool(p, 'later_back', false)); end if;
  if p ? 'later' then$p$);
  perform internal.patch('internal.pub_season(uuid)', $p$'later', b.more -> 'later',$p$, $p$'later', b.more -> 'later', 'later_ahead', b.more -> 'later_ahead', 'later_back', b.more -> 'later_back',$p$);
  -- hold: true або вже збережений момент. Момент лишається, поки не змінили час очікування
  perform internal.patch('public.save_more(uuid, jsonb)', $p${number,name,percent,note,wait,off}$p$, $p${number,name,percent,note,wait,off,hold}$p$);
  perform internal.patch('public.save_more(uuid, jsonb)', $p$|| case when internal.jbool(c, 'off', false) then$p$, $p$|| case when coalesce(c ->> 'hold', 'false') <> 'false' then jsonb_build_object('hold', case when m #>> '{card,hold}' is not null and m #>> '{card,wait}' = c ->> 'wait' and m #>> '{card,off}' is not distinct from c ->> 'off' then m #>> '{card,hold}' else internal.iso(now()) end) else '{}' end || case when internal.jbool(c, 'off', false) then$p$);
  perform internal.patch('internal.notify_tick()', $p$'tick_qr',$p$, $p$'tick_qr', 'tick_later', 'tick_card',$p$);
end $do$;

/* До коли тримаємо місце: null, якщо правило вимкнене, бронювання старіше за нього або заїзд настане раніше */
create function internal.card_until(v public.visits, b public.businesses) returns timestamptz language sql stable as $$
  select t from (select v.created_at + make_interval(hours => (b.more #>> '{card,wait}')::int) t) q where b.more #>> '{card,hold}' is not null and b.more #>> '{card,off}' is distinct from 'true' and v.created_at >= (b.more #>> '{card,hold}')::timestamptz and t < v.starts_at $$;
alter function internal.stay_card(uuid) rename to stay_card_core;
create function internal.stay_card(p_visit uuid) returns jsonb language sql stable as $$
  select internal.stay_card_core(p_visit) - 'hold' || jsonb_build_object('until', case when t.at is null then internal.iso(internal.card_until(v, b)) end, 'told', t.at is not null) from public.visits v join public.businesses b on b.id = v.business_id left join internal.card_told t on t.visit_id = coalesce(v.party, v.id) where v.id = p_visit $$;

/* Гість: «Я переказав». Місце більше не звільниться саме, а заклад отримає сигнал перевірити */
create function public.card_told(p_visit_id uuid, p_token text default null) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; c jsonb;
begin
  select * into v from public.visits where id = p_visit_id for no key update; perform internal.access(v, p_token);
  c := internal.stay_card(v.id); if c is null then perform internal.fail('BAD_STATUS'); end if;
  insert into internal.card_told (visit_id) values (coalesce(v.party, v.id)) on conflict do nothing;
  if found then perform internal.tell(v.business_id, false, 'card', 'Кажуть, що переказали передоплату', concat_ws(', ', (select name from public.clients where id = v.client_id), internal.sum_ua((c ->> 'sum')::bigint, v.currency)) || '. Перевір і познач оплату', 'visit:' || v.id); end if;
  return internal.stay_card(v.id);
end $$;
revoke all on function public.card_told(uuid, text) from public; grant execute on function public.card_told(uuid, text) to anon, authenticated;

create function internal.tick_card() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare ids uuid[]; r uuid[]; v public.visits;
begin
  select array_agg(id) into ids from (select x.id from public.businesses b join public.visits x on x.business_id = b.id and x.status = 'confirmed' and x.source = 'online' and x.starts_at > now()
      where b.more #>> '{card,hold}' is not null and internal.card_until(x, b) <= now() and internal.stay_card_core(x.id) is not null and not exists (select from internal.card_told t where t.visit_id = coalesce(x.party, x.id))
        and not exists (select from public.visits y where x.party is not null and y.party = x.party and y.status = 'confirmed' and (y.paid_at is not null or y.prepaid > 0 or internal.taken(y.id) > 0))
      order by x.id limit 100 for no key update of x skip locked) q;
  if ids is null then return; end if;
  select coalesce(array_agg(distinct a.resource_id), '{}') into r from public.allocations a join public.visit_items i on i.id = a.visit_item_id where i.visit_id = any (ids) and a.active; perform internal.lock_resources(r);
  for v in select * from public.visits where id = any (ids) order by id loop
    perform internal.do_cancel(v, 'Не оплачено вчасно'); update public.visits set client_cancel = v.client_cancel where id = v.id and client_cancel is distinct from v.client_cancel;
  end loop;
end $$;

/* Час «на потім» ще не обрано: гостеві нагадуємо вранці в день заїзду, закладу кажемо тоді ж, а перед виїздом, якщо гроші повертають, ще раз */
create function internal.tick_later() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare x record; what text; m internal.mail; tt text := 'Оберіть час, поки він вільний'; tx text; tz_ text; ah int; sm bigint;
begin
  for x in select s.*, v.client_id, v.starts_at, v.currency, b.name bn, b.phone bp, b.cover bc, b.more, u.name un, c.name cn, internal.pack_left(s) -> 'all' l from public.stays s join public.visits v on v.id = s.visit_id and v.status = 'confirmed' join public.businesses b on b.id = s.business_id join public.units u on u.id = s.unit_id left join public.clients c on c.id = v.client_id
      where s.state <> 'out' and s.out_at > now() and s.from_d <= current_date + 1 and (s.terms -> 'later' <> '{}' or nullif(s.terms -> 'pk', 'null') is not null) and (not s.later_told or not s.later_warned) and v.created_at < now() - interval '1 hour' order by s.visit_id limit 300 loop
    continue when x.l is null; tz_ := internal.unit_tz(x.business_id);
    select string_agg((y ->> 'unit') || ', ' || replace(round((y ->> 'min')::int / 60.0, 1)::text, '.0', '') || ' год', '; '), sum((y #>> '{later,sum}')::bigint) into what, sm from jsonb_array_elements(x.l) y;
    if not x.later_told and now() >= (x.from_d + time '10:00') at time zone tz_ then
      update public.stays set later_told = true where visit_id = x.visit_id; ah := coalesce((x.more ->> 'later_ahead')::int, 0);
      tx := 'Ви вже взяли ці години, лишилося сказати, коли вам зручно.' || case when ah > 0 then ' Час обирають щонайменше за ' || ah || ' год.' else '' end; select * into m from internal.mail where visit_id = x.visit_id;
      if m.visit_id is not null then insert into internal.outbox (kind, visit_id, email, info) values ('ask', x.visit_id, m.email, jsonb_build_object('title', tt, 'text', tx, 'visit_id', x.visit_id, 'manage', m.manage, 'business', x.bn, 'phone', x.bp, 'cover', x.bc, 'currency', x.currency, 'unit', x.un, 'what', what, 'yes', true, 'label', 'Взято', 'btn', 'Обрати час', 'foot', 'Лист надіслано, бо у вашому бронюванні ще не обрано час.')); end if;
      insert into internal.tg_out (visit_id, kind, starts_at, say) select x.visit_id, 'ask', x.starts_at, concat_ws(chr(10), tt, '', x.bn || ', ' || x.un, what, '', tx) from internal.tg_links t where t.visit_id = x.visit_id;
      perform internal.tell(x.business_id, false, 'clock', 'Гість ще не обрав час', concat_ws(', ', x.un, x.cn) || ': ' || what, 'visit:' || x.visit_id);
    end if;
    if not x.later_warned and x.out_at < now() + interval '2 hours' then
      update public.stays set later_warned = true where visit_id = x.visit_id;
      if x.more -> 'later_back' = 'true' and sm > 0 then perform internal.tell(x.business_id, false, 'coins', 'Години не використано, гроші треба повернути', concat_ws(', ', x.un, x.cn) || ': ' || what || ', ' || internal.sum_ua(sm, x.currency), 'visit:' || x.visit_id); end if;
    end if;
  end loop;
end $$;
do $do$ declare f text; begin for f in select oid::regprocedure::text from pg_proc where pronamespace = 'internal'::regnamespace and proname in ('later_fit', 'later_need', 'later_room', 'later_guard', 'card_until', 'stay_card', 'stay_card_core', 'tick_card', 'tick_later') loop execute 'revoke all on function ' || f || ' from public, anon, authenticated, service_role'; end loop; end $do$;
revoke all on internal.card_told from public, anon, authenticated, service_role;

/* Кілька житл одним бронюванням: скасували одне, а сауна чи альтанка для всієї компанії переходить до іншого. Не вийшло, то скасування все одно проходить */
create function internal.hand_over(p_visit uuid) returns void language plpgsql as $$
declare v public.visits; s public.stays; w public.visits; t public.stays; b public.businesses; u public.units; x jsonb; r jsonb; old uuid[];
begin
  select * into v from public.visits where id = p_visit; select * into s from public.stays where visit_id = p_visit; if v.party is null or s.visit_id is null then return; end if;
  select * into b from public.businesses where id = v.business_id;
  for x in select y from jsonb_array_elements(coalesce(s.ask -> 'hours', '[]')) y loop
    select * into u from public.units where id = (x ->> 'unit_id')::uuid; continue when u.id is null or u.for_units = array[s.unit_id] or (x ->> 'start') is not null and (x ->> 'start')::timestamptz <= now();
    for w in select * from public.visits where party = v.party and id <> v.id and status = 'confirmed' and pay_until is null order by id loop
      begin
        select * into w from public.visits where id = w.id for no key update; select * into t from public.stays where visit_id = w.id for no key update; continue when w.status <> 'confirmed' or t.state = 'out';
        old := internal.visit_resources(w.id); perform internal.lock_resources(old || u.resource_id);
        r := internal.more_calc(w, t, b, x || '{"kind": "hour"}', gen_random_uuid()); continue when r ->> 'why' is not null;
        if (r ->> 'gross')::bigint <> 0 then w := internal.part_open(w); end if;
        perform internal.stay_put(w, t, r -> 'i', r -> 'c', old, false); exit;
      exception when others then null; end;
    end loop;
  end loop;
end $$;
revoke all on function internal.hand_over(uuid) from public, anon, authenticated, service_role;
do $do$ begin perform internal.patch('internal.do_cancel_core(public.visits, text)', $p$updated_at = now() where id = v.id;$p$, $p$updated_at = now() where id = v.id;
  if v.party is not null then perform internal.hand_over(v.id); end if;$p$); end $do$;
