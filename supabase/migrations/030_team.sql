-- Версія 2.5: логіка чанів, які належать будиночкам; звільнені ночі після дострокового виїзду; сповіщення про прибирання, заїзд і виїзд;
-- роль «Прибирання»; мова кожної людини в команді.

-- ---------- чан, який належить проживанню ----------
-- access = stay: лише для тих, хто живе. Окремо, без проживання, його не бронює ніхто, навіть власник: години додають у проживання гостя.
-- Перенести вже наявний окремий запис (snapshot) можна. Якщо житла в закладі вже немає, обмеження не діє
select internal.patch('internal.prep(uuid, uuid, jsonb, boolean, tstzrange)', $p$    tz_ := coalesce(tz_, internal.unit_tz(p_business)); o := internal.pair_of(u);$p$,
  $p$    if not p_public and u.access = 'stay' and not w.j ? 'in_stay' and exists (select from public.units where business_id = p_business and mode = 'night' and gone_at is null) then perform internal.fail('STAY_ONLY', u.name); end if;
    tz_ := coalesce(tz_, internal.unit_tz(p_business)); o := internal.pair_of(u);$p$);

-- Чан біля іншого будиночка: ні додати, ні забрати з собою під час переселення
select internal.patch('internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)',
  $p$if q is null and h.access = 'stay' and h.for_units <> '{}' and not u.id = any (h.for_units) then if p_public then why := coalesce(why, 'UNIT_UNFIT'); else warn := warn || 'UNIT_UNFIT'::text; end if; end if;$p$,
  $p$if (q is null or not same) and h.access = 'stay' and h.for_units <> '{}' and not u.id = any (h.for_units) then why := coalesce(why, 'UNIT_UNFIT'); hint := coalesce(hint, h.name); end if;$p$);

-- З чого склалася ціна години: коли, скільки за годину, свята, прибирання. Лише якщо все сходиться до копійки
create function internal.hour_note(h public.units, p_start timestamptz, p_min int, p_people int, p_beds int, p_raw bigint, p_tz text) returns jsonb language plpgsql stable as $$
declare d date := (p_start at time zone p_tz)::date; base bigint; s record; pc int := 0; fee bigint := h.cleaning; bed bigint := case when h.shared then p_beds * h.lounger_price else 0 end; n int := case when h.shared then coalesce(p_people, 1) else 1 end; v numeric; r jsonb := '{}';
begin
  if h.guest_free then return case when bed > 0 then jsonb_build_object('beds', p_beds, 'bed', h.lounger_price) else r end; end if;
  base := case when h.stay_price is not null then h.stay_price when extract(isodow from d) in (6, 7) then coalesce(h.price_weekend, h.price) else h.price end;
  select z.price, z.percent, z.name into s from public.seasons z where z.business_id = h.business_id and d between z.from_d and z.to_d and (z.unit_ids = '{}' or h.id = any (z.unit_ids)) and (z.percent is not null or z.price is not null and z.unit_ids <> '{}')
    order by z.unit_ids = '{}', z.to_d - z.from_d, z.created_at desc, z.id limit 1;
  if s.price is not null then base := s.price; elsif s.percent is not null then pc := s.percent; end if;
  v := base * n * (100 + pc) / 100.0 * case when h.shared and h.ticket = 'day' then 1 else p_min / 60.0 end;
  if abs(v + fee + bed - p_raw) <= 1 then r := jsonb_build_object('base', base) || case when pc <> 0 then jsonb_build_object('pct', pc, 'season', s.name) else '{}' end || case when fee > 0 then jsonb_build_object('fee', fee) else '{}' end; end if;
  return r || case when bed > 0 then jsonb_build_object('beds', p_beds, 'bed', h.lounger_price) else '{}' end;
end $$;
select internal.patch('internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)', $p$'sum', v, 'people', m, 'kind', case when inc = mins$p$,
  $p$'sum', v, 'people', m, 'min', mins, 'note', coalesce(q -> 'note', '{}'), 'at', internal.local(st, tz_), 'till', internal.local(f, tz_), 'kind', case when inc = mins$p$);
select internal.patch('internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)', $p$'whole', whole_, 'people', m, 'beds', need_beds, 'raw', raw,$p$, $p$'whole', whole_, 'people', m, 'beds', need_beds, 'raw', raw, 'note', q -> 'note',$p$);
select internal.patch('internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)', $p$    inc := case when pk ->> 'hour_unit_id'$p$,
  $p$    if q is null or not q ? 'note' or q -> 'note' = 'null' then q := coalesce(q, '{}') || jsonb_build_object('note', case when whole_ then '{}' else internal.hour_note(h, st, mins, m, need_beds, raw, tz_) end); end if;
    inc := case when pk ->> 'hour_unit_id'$p$);

-- ---------- заїзд сьогодні ввечері ----------
-- «Заїзд з 14:00» означає будь-коли після 14:00. До котрої години беруть бронювання на сьогодні, вирішує власник; null = до закриття закладу цього дня (немає годин: до 21:00)
alter table public.businesses add column today_until time;
create function internal.today_until(b public.businesses, p_day date) returns time language sql stable as $$
  select coalesce(b.today_until, (select max(case when w.end_time <= w.start_time then '23:59' else w.end_time end) from public.working_hours w where w.location_id = (internal.main_location(b.id)).id and w.resource_id is null and w.weekday = extract(isodow from p_day)), '21:00') $$;
create function internal.stay_soon(b public.businesses, a timestamptz, p_tz text) returns boolean language sql stable as $$
  select case when b.min_notice_min >= 720 or (a at time zone p_tz)::date <> (now() at time zone p_tz)::date then a < now() + make_interval(mins => b.min_notice_min)
    else greatest(a, ((a at time zone p_tz)::date + internal.today_until(b, (a at time zone p_tz)::date)) at time zone p_tz) <= now() end $$;
do $do$ declare f text; d text; begin
  foreach f in array array['internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)', 'public.stay_days(uuid, uuid, date, date, uuid, text, integer)', 'internal.stay_near(public.businesses, jsonb, integer, boolean, uuid, integer)'] loop
    d := pg_get_functiondef(f::regprocedure); if d !~ 'stay_soon\(' then raise exception 'stay_soon: %', f; end if;
    execute regexp_replace(d, 'internal\.stay_soon\((a|lower\([^()]*\)|lower\(k\.w\)), b\.min_notice_min, tz_\)', 'internal.stay_soon(b, \1, tz_)', 'g');
    if pg_get_functiondef(f::regprocedure) ~ 'stay_soon\([^b]' then raise exception 'stay_soon лишився: %', f; end if;
  end loop; end $do$;
drop function internal.stay_soon(timestamptz, integer, text);
create function public.save_today_until(p_business_id uuid, p_time text) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.need_role(p_business_id, '{owner,admin}');
  update public.businesses set today_until = internal.jtime(jsonb_build_object('t', p_time), 't', null) where id = p_business_id; return jsonb_build_object('today_until', p_time);
end $$;
select internal.patch('internal.cfg_stay(uuid, boolean)', $p$jsonb_build_object('territory', t,$p$, $p$jsonb_build_object('territory', t, 'today_until', (select internal.hm(today_until) from public.businesses where id = p_business),$p$);
-- О котрій приблизно приїдуть: гість каже сам, власник бачить
select internal.patch('internal.stay_input(jsonb, text, boolean)', $p$  if p ? 'services' then$p$, $p$  if p ? 'arrive' then r := r || jsonb_build_object('arrive', internal.hm(internal.jtime(p, 'arrive', null))); end if;
  if p ? 'services' then$p$);
select internal.patch('internal.vis_stay(uuid)', $p$'late_out', internal.hm(s.late_out),$p$, $p$'late_out', internal.hm(s.late_out), 'arrive', s.ask -> 'arrive',$p$);
-- ready: сьогодні вже можна заїхати, тобто місце прибране й попередні гості виїхали
select internal.patch('internal.stay_calc_core(public.businesses, jsonb, boolean, public.stays)', $p$    'min_nights', need,$p$, $p$    'ready', case when d0 = (now() at time zone tz_)::date then a <= now() and not u.dirty end, 'min_nights', need,$p$);

-- ---------- виїхали раніше або не приїхали: решта ночей знову вільна ----------
alter table public.stays add column left_at timestamptz, add column held jsonb, add column clean_warned boolean not null default false;
-- held: якими були проміжки, щоб «Повернути» відновило все як було. Гроші не змінюються: про них власник домовляється сам
create function internal.stay_free(p_visit uuid, p_all boolean) returns void language plpgsql as $$
declare s public.stays; u public.units; d date; z timestamptz; h jsonb;
begin
  select * into s from public.stays where visit_id = p_visit; select * into u from public.units where id = s.unit_id;
  d := (now() at time zone internal.unit_tz(s.business_id))::date; z := least(now(), (d + u.check_in) at time zone internal.unit_tz(s.business_id));      -- нових гостей можна заселити вже сьогодні
  select jsonb_agg(jsonb_build_object('id', a.id, 'a', lower(a.during), 'z', upper(a.during), 'c', upper(a.core))) into h from public.allocations a join public.visit_items i on i.id = a.visit_item_id where i.visit_id = p_visit and a.active and upper(a.during) > z;
  update public.allocations a set active = false from public.visit_items i where i.id = a.visit_item_id and i.visit_id = p_visit and a.active and (lower(a.during) >= z or p_all and a.resource_id = u.resource_id);
  update public.allocations a set during = tstzrange(lower(a.during), least(w.z, upper(a.during))), core = tstzrange(lower(a.core), greatest(least(w.z, upper(a.core)), lower(a.core) + interval '1 minute')) from (select u.resource_id id, z union all select null, now()) w,  public.visit_items i
    where i.id = a.visit_item_id and i.visit_id = p_visit and a.active and upper(a.during) > w.z and lower(a.during) < w.z and (a.resource_id = u.resource_id) = (w.id is not null);
  update public.stays set left_at = now(), held = coalesce(h, '[]') where visit_id = p_visit;
end $$;
create function internal.stay_unfree(p_visit uuid) returns void language plpgsql as $$
declare s public.stays; r record;
begin
  select * into s from public.stays where visit_id = p_visit; if s.held is null then return; end if;
  for r in select (y ->> 'id')::bigint id, tstzrange((y ->> 'a')::timestamptz, (y ->> 'z')::timestamptz) d, (y ->> 'c')::timestamptz c from jsonb_array_elements(s.held) y loop
    if exists (select from public.timeoffs t join public.allocations a on a.id = r.id and a.resource_id = t.resource_id where t.active and t.during && tstzrange(greatest(now(), lower(r.d)), greatest(now(), upper(r.d)))) then perform internal.fail('DATES_TAKEN'); end if;
    update public.allocations set active = true, during = r.d, core = tstzrange(lower(core), r.c) where id = r.id;
  end loop;
  update public.stays set left_at = null, held = null where visit_id = p_visit;
exception when exclusion_violation then perform internal.fail('DATES_TAKEN');
end $$;
create function internal.stay_lock(p_visit uuid) returns void language plpgsql as $$
begin perform internal.lock_resources(coalesce((select array_agg(distinct a.resource_id) from public.allocations a join public.visit_items i on i.id = a.visit_item_id where i.visit_id = p_visit), '{}')); end $$;

select internal.patch('public.stay_state(uuid, jsonb)', $p$  update public.stays set state = st, deposit_state = ds where visit_id = v.id;$p$,
  $p$  if st <> 'out' and s.held is not null then perform internal.stay_lock(v.id); perform internal.stay_unfree(v.id); end if;
  update public.stays set state = st, deposit_state = ds where visit_id = v.id;
  if st = 'out' and s.state <> 'out' and s.held is null and s.to_d > (now() at time zone internal.unit_tz(v.business_id))::date and v.starts_at < now() then perform internal.stay_lock(v.id); perform internal.stay_free(v.id, false); end if;
  if st <> s.state then perform internal.tell_stay(v.id, case when st = 'in' then 'come' when st = 'out' then 'gone' end, internal.uid()); end if;$p$);
select internal.patch('public.stay_state(uuid, jsonb)', $p$then update public.units set dirty = true where id = s.unit_id; end if;$p$, $p$then update public.units set dirty = true where id = s.unit_id; perform internal.tell_clean(s.unit_id, internal.uid()); end if;$p$);
select internal.patch('public.set_visit_status(uuid, visit_status)', $p$  update public.visits set status = p_status,$p$,
  $p$  if p_status = 'no_show' and v.status <> 'no_show' and exists (select from public.stays s where s.visit_id = v.id and s.state = 'booked' and s.held is null and s.out_at > now()) then perform internal.stay_lock(v.id); perform internal.stay_free(v.id, true);
  elsif p_status <> 'no_show' and v.status = 'no_show' and exists (select from public.stays s where s.visit_id = v.id and s.held is not null) then perform internal.stay_lock(v.id); perform internal.stay_unfree(v.id); end if;
  update public.visits set status = p_status,$p$);
-- Змінили бронювання тих, хто вже виїхав: ночі лишаються вільними
select internal.patch('internal.stay_put(public.visits, public.stays, jsonb, jsonb, uuid[], boolean)', $p$  update public.visits set version = version + 1, updated_at = now() where id = v.id;$p$,
  $p$  if s.held is not null then perform internal.stay_free(v.id, v.status = 'no_show'); end if;
  update public.stays set clean_warned = false where visit_id = v.id and clean_warned;
  update public.visits set version = version + 1, updated_at = now() where id = v.id;$p$);
select internal.patch('internal.stay_put(public.visits, public.stays, jsonb, jsonb, uuid[], boolean)', $p$then update public.units set dirty = true where id = s.unit_id; end if;$p$, $p$then update public.units set dirty = true where id = s.unit_id; perform internal.tell_clean(s.unit_id, internal.uid()); end if;$p$);
select internal.patch('internal.vis_stay(uuid)', $p$'state', s.state,$p$, $p$'state', s.state, 'left', internal.local(s.left_at, internal.unit_tz(s.business_id)),$p$);

-- ---------- хто прибирає; роль «Прибирання»; хто що отримує ----------
alter table public.businesses add column clean_by text not null default 'me' check (clean_by in ('me', 'staff', 'both'));
alter table public.memberships add column cleaner boolean not null default false, add column news jsonb not null default '{}',
  add constraint cleaner_only check (not cleaner or role = 'staff' and resource_id is null and not can_see_all and not can_edit_schedule);
alter table public.staff_invites add column cleaner boolean not null default false;
alter table public.users add column lang text not null default 'uk' check (lang in ('uk', 'en'));
alter table internal.events add column kind text not null default 'info', add column actor uuid, add column unit_id uuid;
alter table internal.outbox add column news text;

-- Прибиральник не має жодної звичної ролі: усе, що питає роль, йому відмовляє. Дозволене перелічено явно: app_config (урізаний), clean_list, unit_clean, сповіщення
create or replace function internal.has_role(p_business uuid, p_roles public.member_role[]) returns boolean language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.memberships m where m.business_id = p_business and m.user_id = internal.uid() and m.role = any (p_roles) and not m.cleaner) $$;
create function internal.is_cleaner(p_business uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.memberships m where m.business_id = p_business and m.user_id = internal.uid() and m.cleaner) $$;
select internal.patch('internal.only_resource(uuid)', $p$if m.user_id is null then$p$, $p$if m.user_id is null or m.cleaner then$p$);
select internal.patch('public.unit_clean(uuid, boolean)', $p$declare u public.units := internal.team_unit(p_unit_id, '{owner,admin,receptionist,staff}');$p$, $p$declare u public.units; was boolean;$p$);
select internal.patch('public.unit_clean(uuid, boolean)', $p$  if p_clean is null then$p$, $p$  select * into u from public.units where id = p_unit_id and gone_at is null;
  if u.id is null or not internal.is_cleaner(u.business_id) then u := internal.team_unit(p_unit_id, '{owner,admin,receptionist,staff}'); end if;
  if p_clean is null then$p$);
create function internal.clean_put(u public.units, p_clean boolean, p_who uuid) returns void language plpgsql as $$
declare was boolean;
begin
  perform internal.lock_resources(array[u.resource_id]);
  select dirty into was from public.units where id = u.id;
  update public.units set dirty = not p_clean, cleaned_at = case when p_clean then now() else cleaned_at end, cleaned_by = case when p_clean then p_who else cleaned_by end where id = u.id and dirty = p_clean;
  if p_clean then update public.allocations set during = tstzrange(lower(during), greatest(date_trunc('minute', now()), upper(core))) where resource_id = u.resource_id and active and kind = 'booking' and upper(core) <= now() and upper(during) > now(); end if;
  if p_clean and was then perform internal.tell_kind(u.business_id, 'done', p_who, u.id, 'check', 'Прибрано: ' || u.name, coalesce((select nullif(name, '') from public.users where id = p_who), 'Команда') || ' о ' || to_char(now() at time zone internal.unit_tz(u.business_id), 'HH24:MI'), 'clean');
  elsif not p_clean and not was then perform internal.tell_clean(u.id, p_who); end if;
end $$;
do $do$ declare d text := pg_get_functiondef('public.unit_clean(uuid, boolean)'::regprocedure); a int := strpos(d, '  perform internal.lock_resources(array[u.resource_id]);'); z int := strpos(d, '  return jsonb_build_object(''id'''); begin
  if a = 0 or z < a then raise exception 'unit_clean'; end if; execute left(d, a - 1) || '  perform internal.clean_put(u, p_clean, internal.uid());' || chr(10) || substr(d, z); end $do$;

-- Види: visit (записи й перенесення), cancel, clean (треба прибрати), late (не прибрано за годину до заїзду), done (прибрано), come, gone, info (решта)
create function internal.news_how(m public.memberships, p_kind text) returns text language sql stable as $$
  select case when m.cleaner then case when p_kind in ('clean', 'late') then coalesce(m.news ->> p_kind, case when p_kind = 'clean' and b.clean_by = 'me' then 'app' else 'phone' end) else 'off' end
    when m.role = 'staff' and p_kind not in ('visit', 'cancel') then 'off'
    when m.role = 'owner' and m.news ->> p_kind = 'off' then 'app'
    else coalesce(m.news ->> p_kind, case when p_kind in ('visit', 'cancel', 'late', 'info') then 'phone' when p_kind = 'clean' and m.role = 'owner' and (b.clean_by <> 'staff' or not exists (select from public.memberships x where x.business_id = m.business_id and x.cleaner)) then 'phone' else 'app' end) end
  from public.businesses b where b.id = m.business_id $$;

create function internal.tell_kind(p_business uuid, p_kind text, p_actor uuid, p_unit uuid, p_icon text, p_title text, p_body text, p_go text) returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  insert into internal.events (business_id, owner_only, icon, title, body, go, kind, actor, unit_id) values (p_business, false, p_icon, p_title, p_body, p_go, p_kind, p_actor, p_unit);
  if exists (select from public.memberships m where m.business_id = p_business and m.user_id is distinct from p_actor and internal.news_how(m, p_kind) = 'phone') then
    insert into internal.outbox (kind, business_id, owner_only, actor, news) values ('push', p_business, false, p_actor, p_kind); perform internal.poke();
  end if;
exception when others then raise warning 'tell_kind: %', sqlerrm;
end $$;
create function internal.when_ua(t timestamp, p_today date) returns text language sql immutable as $$
  select case t::date - p_today when 0 then 'сьогодні' when 1 then 'завтра' else internal.day_ua(t::date) end || ' о ' || to_char(t, 'HH24:MI') $$;
-- Прибиральникові імен і телефонів не показуємо: у цій події їх немає
create function internal.tell_clean(p_unit uuid, p_actor uuid) returns void language plpgsql as $$
declare u public.units; tz_ text; nx timestamptz;
begin
  select * into u from public.units where id = p_unit; tz_ := internal.unit_tz(u.business_id);
  select v.starts_at into nx from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'cancel_requested') where s.unit_id = u.id and s.state = 'booked' and v.starts_at > now() - interval '12 hours' order by v.starts_at limit 1;
  perform internal.tell_kind(u.business_id, 'clean', p_actor, u.id, 'broom', 'Треба прибрати: ' || u.name, case when nx is null then 'Нових заїздів поки немає' else 'Наступні гості ' || internal.when_ua(nx at time zone tz_, (now() at time zone tz_)::date) end, 'clean');
end $$;
create function internal.tell_stay(p_visit uuid, p_kind text, p_actor uuid) returns void language plpgsql as $$
declare s public.stays; v public.visits; n text;
begin
  if p_kind is null then return; end if;
  select * into s from public.stays where visit_id = p_visit; select * into v from public.visits where id = p_visit; select name into n from public.units where id = s.unit_id;
  perform internal.tell_kind(s.business_id, p_kind, p_actor, null, case p_kind when 'come' then 'key' else 'logout' end, case p_kind when 'come' then 'Заїхали: ' else 'Виїхали: ' end || n, v.client_name, 'visit:' || p_visit);
end $$;

create or replace function internal.tick_stay() returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- Час виїзду минув, а «Виїхали» ніхто не натиснув: закриваємо самі, місце йде в список на прибирання. Скасовані й ті, хто не приїхав, просто закриваються.
-- За годину до заїзду місце ще не прибране: кажемо про це один раз
declare r record;
begin
  for r in select s.visit_id, s.unit_id, v.status from public.stays s join public.visits v on v.id = s.visit_id where s.state <> 'out' and s.out_at <= now() order by s.visit_id limit 500 for update of s skip locked loop
    update public.stays set state = 'out' where visit_id = r.visit_id;
    if r.status in ('confirmed', 'completed', 'cancel_requested') then update public.units set dirty = true where id = r.unit_id; perform internal.tell_stay(r.visit_id, 'gone', null); perform internal.tell_clean(r.unit_id, null); end if;
  end loop;
  for r in select s.visit_id, u.id, u.name, s.business_id, v.starts_at at time zone internal.unit_tz(s.business_id) t from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'cancel_requested') join public.units u on u.id = s.unit_id
      where s.state = 'booked' and not s.clean_warned and v.starts_at > now() and v.starts_at <= now() + interval '1 hour' and u.dirty order by v.starts_at limit 200 for update of s skip locked loop
    update public.stays set clean_warned = true where visit_id = r.visit_id;
    perform internal.tell_kind(r.business_id, 'late', null, r.id, 'clock', 'Ще не прибрано: ' || r.name, 'Гості заїжджають о ' || to_char(r.t, 'HH24:MI'), 'clean');
  end loop;
end $$;

-- ---------- запрошення прибиральника, налаштування ----------
create function public.invite_cleaner(p_business_id uuid, p_name text) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r jsonb := public.invite_staff(p_business_id, p_name, 'staff');
begin update public.staff_invites set cleaner = true where id = (r ->> 'invite_id')::uuid; return r; end $$;
select internal.patch('public.accept_invite(text)', $p$if res is null and i.role = 'staff' then$p$, $p$if res is null and i.role = 'staff' and not i.cleaner then$p$);
select internal.patch('public.accept_invite(text)', $p$resource_id, can_see_all, can_edit_schedule)$p$, $p$resource_id, can_see_all, can_edit_schedule, cleaner)$p$);
select internal.patch('public.accept_invite(text)', $p$i.can_see_all, i.can_edit_schedule);$p$, $p$i.can_see_all, i.can_edit_schedule, i.cleaner);
    if i.cleaner then update public.businesses set clean_by = 'staff' where id = i.business_id and clean_by = 'me'; end if;                   -- запросили працівника: тепер прибирає він$p$);
select internal.patch('public.accept_invite(text)', $p$'role', i.role,$p$, $p$'role', case when i.cleaner then 'cleaner' else i.role::text end,$p$);
select internal.patch('public.set_member_access(uuid, uuid, member_role, boolean, boolean)', $p$  if p_role <> m.role and$p$, $p$  if m.cleaner then perform internal.fail('BAD_INPUT', 'cleaner'); end if;                       -- інша роль = нове запрошення
  if p_role <> m.role and$p$);
create function public.save_clean_by(p_business_id uuid, p_who text) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform internal.need_role(p_business_id, '{owner,admin}');
  if p_who is null or p_who not in ('me', 'staff', 'both') then perform internal.fail('BAD_INPUT', 'who'); end if;
  update public.businesses set clean_by = p_who where id = p_business_id; return jsonb_build_object('clean_by', p_who);
end $$;
-- {clean: 'phone' | 'app' | 'off' | null, …}; null = як задумано для ролі
create function public.save_news(p_business_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare m public.memberships; k text; x jsonb;
begin
  perform internal.need_object(p);
  select * into m from public.memberships where business_id = p_business_id and user_id = internal.uid() for no key update;
  if m.user_id is null then perform internal.fail('FORBIDDEN'); end if;
  for k, x in select * from jsonb_each(p) loop
    if k not in ('visit', 'cancel', 'clean', 'late', 'done', 'come', 'gone', 'info') or x not in ('"phone"', '"app"', '"off"', 'null') then perform internal.fail('BAD_INPUT', k); end if;
    m.news := case when x = 'null' then m.news - k else m.news || jsonb_build_object(k, x) end;
  end loop;
  update public.memberships set news = m.news where business_id = p_business_id and user_id = m.user_id;
  return internal.my_news(m);
end $$;
create function internal.my_news(m public.memberships) returns jsonb language sql stable as $$
  select jsonb_object_agg(k, internal.news_how(m, k)) from unnest(case when m.cleaner then '{clean,late}'::text[] when m.role = 'staff' then '{visit,cancel}' when internal.has_lodging(m.business_id) then '{visit,cancel,clean,late,done,come,gone,info}' else '{visit,cancel,info}' end) k $$;
create function public.save_lang(p_lang text) returns void language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if internal.uid() is null then perform internal.fail('LOGIN_REQUIRED'); end if;
  if p_lang is null or p_lang not in ('uk', 'en') then perform internal.fail('BAD_INPUT', 'lang'); end if;
  insert into public.users (id, lang) values (internal.uid(), p_lang) on conflict (id) do update set lang = excluded.lang;
end $$;
select internal.patch('public.app_me()', $p$'user', jsonb_build_object('id', internal.uid(),$p$, $p$'user', jsonb_build_object('id', internal.uid(), 'lang', coalesce((select lang from public.users where id = internal.uid()), 'uk'),$p$);
select internal.patch('public.app_me()', $p$'role', m.role,$p$, $p$'role', case when m.cleaner then 'cleaner' else m.role::text end,$p$);
select internal.patch('internal.config_core(uuid)', $p$'resource_id', x.resource_id,
          'can_see_all', x.role <> 'staff'$p$, $p$'resource_id', x.resource_id, 'cleaner', x.cleaner,
          'can_see_all', x.role <> 'staff'$p$);
select internal.patch('internal.config_core(uuid)', $p$'name', name, 'role', role, 'level_id', level_id,$p$, $p$'name', name, 'role', role, 'cleaner', cleaner, 'level_id', level_id,$p$);

-- Прибиральник бачить лише місця: без цін, послуг, клієнтів і команди
create function internal.cleaner_config(p_business uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('business', jsonb_build_object('id', b.id, 'name', b.name, 'slug', b.slug, 'status', b.status, 'sphere', b.sphere, 'tz', internal.loc_tz(internal.main_location(b.id)), 'currency', b.currency, 'logo', b.logo, 'cover', b.cover, 'phone', b.phone, 'clean_by', b.clean_by),
      'me', jsonb_build_object('role', 'cleaner', 'resource_id', null, 'can_see_all', false, 'can_edit_schedule', false, 'news', internal.my_news(m)),
      'levels', '[]'::jsonb, 'staff', '[]'::jsonb, 'rooms', '[]'::jsonb, 'services', '[]'::jsonb, 'hours', '{"business":[],"resources":{}}'::jsonb, 'exceptions', '[]'::jsonb, 'members', '[]'::jsonb, 'invites', '[]'::jsonb)
    from public.businesses b join public.memberships m on m.business_id = b.id and m.user_id = internal.uid() where b.id = p_business $$;
select internal.patch('public.app_config(uuid)', $p$declare r jsonb := internal.config_core(p_business_id); adm boolean := r #>> '{me,role}' in ('owner', 'admin');
begin$p$, $p$declare r jsonb; adm boolean; m public.memberships;
begin
  if internal.is_cleaner(p_business_id) then return internal.cleaner_config(p_business_id); end if;
  r := internal.config_core(p_business_id); adm := r #>> '{me,role}' in ('owner', 'admin');
  select * into m from public.memberships where business_id = p_business_id and user_id = internal.uid();
  r := jsonb_set(r, '{me,news}', internal.my_news(m)); r := jsonb_set(r, '{business,clean_by}', (select to_jsonb(clean_by) from public.businesses where id = p_business_id));$p$);

-- Що прибрати: зараз, сьогодні після виїзду й на тиждень уперед. Без імен, телефонів і грошей
create function public.clean_list(p_business_id uuid) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare tz_ text; d date;
begin
  if not internal.is_cleaner(p_business_id) then perform internal.need_role(p_business_id, '{owner,admin,receptionist,staff}'); end if;
  tz_ := internal.unit_tz(p_business_id); d := (now() at time zone tz_)::date;
  return jsonb_build_object('today', d,
    'clean', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', u.id, 'unit', u.name, 'kind', u.kind, 'state', case when u.dirty then 'dirty' else 'today' end, 'free_at', internal.local(o.out_at, tz_), 'next_at', internal.local(nx.at, tz_), 'next_guests', nx.guests, 'next_kids', nx.kids) order by not u.dirty, nx.at nulls last, u.sort, u.id), '[]')
      from public.units u
      left join lateral (select s.out_at from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'completed', 'cancel_requested') where s.unit_id = u.id and s.to_d = d and s.state <> 'out' order by s.out_at limit 1) o on true
      left join lateral (select v.starts_at at, s.guests, s.kids from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'cancel_requested') where s.unit_id = u.id and s.from_d >= d and s.state = 'booked' order by v.starts_at limit 1) nx on true
      where u.business_id = p_business_id and u.gone_at is null and (u.dirty or o.out_at is not null)),
    'soon', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', u.id, 'unit', u.name, 'kind', u.kind, 'free_at', internal.local(s.out_at, tz_), 'next_at', (select internal.local(min(w.starts_at), tz_) from public.stays x join public.visits w on w.id = x.visit_id and w.status in ('confirmed', 'cancel_requested') where x.unit_id = u.id and w.starts_at >= s.out_at)) order by s.out_at, u.sort), '[]')
      from public.stays s join public.visits v on v.id = s.visit_id and v.status in ('confirmed', 'completed', 'cancel_requested') join public.units u on u.id = s.unit_id and u.gone_at is null where s.business_id = p_business_id and s.state <> 'out' and s.to_d > d and s.to_d <= d + 7),
    'cleaned', (select coalesce(jsonb_agg(jsonb_build_object('unit_id', u.id, 'unit', u.name, 'at', internal.local(u.cleaned_at, tz_), 'by', (select w.name from public.users w where w.id = u.cleaned_by)) order by u.cleaned_at desc), '[]')
      from public.units u where u.business_id = p_business_id and u.gone_at is null and not u.dirty and u.cleaned_at >= d::timestamp at time zone tz_));
end $$;

-- ---------- сповіщення: кожному своє, його мовою ----------
create table internal.phrases (uk text primary key, en text not null);
alter table internal.phrases enable row level security; revoke all on internal.phrases from public, anon, authenticated;
insert into internal.phrases values
  ('Треба прибрати: {}', 'Needs cleaning: {}'), ('Ще не прибрано: {}', 'Not cleaned yet: {}'), ('Прибрано: {}', 'Cleaned: {}'), ('Заїхали: {}', 'Arrived: {}'), ('Виїхали: {}', 'Left: {}'),
  ('Нових заїздів поки немає', 'No new arrivals yet'), ('Наступні гості сьогодні о {}', 'Next guests today at {}'), ('Наступні гості завтра о {}', 'Next guests tomorrow at {}'), ('Наступні гості {} о {}', 'Next guests {} at {}'), ('Гості заїжджають о {}', 'Guests arrive at {}'), ('Команда о {}', 'The team at {}'),
  ('Звільнився час', 'A time has opened up'), ('Кому подзвонити: {}', 'Who to call: {}'), ('Незвично багато записів', 'Unusually many bookings'), ('Оплата онлайн не працює', 'Online payment is not working'),
  ('monobank більше не приймає токен. Створи новий і підключи його', 'monobank no longer accepts the token. Create a new one and connect it'), ('Денну межу записів вичерпано', 'Daily booking limit reached'),
  ('Сьогодні вже {} онлайн-записів. До завтра сторінка запису нових не прийме. Межу можна змінити.', '{} online bookings today already. The booking page takes no new ones until tomorrow. You can change the limit.'),
  ('{} записів за годину. Поки що сторінка просить клієнтів підтвердити пошту. Переглянь записи: підозрілі можна скасувати разом.', '{} bookings in an hour. For now the page asks clients to confirm their email. Check the bookings: you can cancel suspicious ones together.'),
  ('Заняття не стало в розклад', 'A class did not fit the schedule'), ('Заняття не додалося в розклад', 'A class did not fit the schedule'), ('{}, {} о {}: цей час уже зайнятий. Додай його на інший час.', '{}, {} at {}: this time is already taken. Add it at another time.'),
  ('Новий відгук: {}', 'New review: {}'), ('Відгук змінено: {}', 'Review changed: {}'), ('Клієнт має сертифікат', 'The client has a gift certificate'), ('{} о {}', '{} at {}');
create function internal.en(p text) returns text language plpgsql stable set search_path = pg_catalog, public, internal, pg_temp as $$
declare r record; m text[]; o text; i int;
begin
  if p is null then return null; end if;
  for r in select uk, en from internal.phrases order by length(replace(uk, '{}', '')) desc loop
    m := regexp_match(p, '^' || replace(regexp_replace(r.uk, '([.?*+^$()\[\]|\\])', '\\\1', 'g'), '{}', '(.+?)') || '$');
    if m is not null then o := r.en; for i in 1 .. cardinality(m) loop exit when strpos(r.uk, '{}') = 0; o := overlay(o placing m[i] from strpos(o, '{}') for 2); end loop; exit; end if;
  end loop;
  o := coalesce(o, p);
  if o ~ '\d (січня|лютого|березня|квітня|травня|червня|липня|серпня|вересня|жовтня|листопада|грудня)' then
    for i in 1 .. 12 loop o := regexp_replace(o, '(\d) ' || (array['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'])[i], '\1 ' || (array['January','February','March','April','May','June','July','August','September','October','November','December'])[i]); end loop;
  end if;
  return o;
end $$;

-- p_all просить лише сам застосунок (список «Що нового»): quiet = не для телефона. Без нього, тобто телефонові, віддаємо тільки те, що людина хоче чути
do $do$ declare d text := pg_get_functiondef('public.get_news(text, timestamptz, boolean)'::regprocedure); n int; r text[]; begin
  foreach r slice 1 in array array[
    ['p_more boolean DEFAULT false)', 'p_more boolean DEFAULT false, p_all boolean DEFAULT false)'],
    ['declare me uuid;', 'declare me uuid; lang_ text;'],
    ['if p_since is null then return', $r$select coalesce(u.lang, 'uk') into lang_ from public.users u where u.id = me;
  if p_since is null then return$r$],
    [$r$jsonb_build_object('kind', q.kind, 'visit_id', q.vid,$r$, $r$jsonb_build_object('kind', q.kind, 'quiet', q.how <> 'phone', 'visit_id', q.vid,$r$],
    ['select e.*, k.kind, b.name business, coalesce(', 'select e.*, k.kind, w.how, b.name business, coalesce('],
    ['      where m.user_id = me and k.kind is not null', $r$      cross join lateral (select internal.news_how(m, case when k.kind in ('cancelled', 'cancel_request') then 'cancel' else 'visit' end) how) w
      where m.user_id = me and not m.cleaner and k.kind is not null and (w.how = 'phone' or p_all and w.how = 'app')$r$],
    [$r$'icon', q.icon, 'title', q.title, 'body', q.body, 'go', q.go,$r$, $r$'icon', q.icon, 'title', case when lang_ = 'en' then internal.en(q.title) else q.title end, 'body', case when lang_ = 'en' then internal.en(q.body) else q.body end, 'go', q.go,
        'news', q.kind, 'unit_id', q.unit_id, 'dirty', (select u.dirty from public.units u where u.id = q.unit_id), 'quiet', q.how <> 'phone',$r$],
    ['from (select e.*, b.name business from public.memberships m join public.businesses b on b.id = m.business_id join internal.events e on e.business_id = m.business_id and e.at > since', 'from (select e.*, w.how, b.name business from public.memberships m join public.businesses b on b.id = m.business_id join internal.events e on e.business_id = m.business_id and e.at > since cross join lateral (select internal.news_how(m, e.kind) how) w'],
    [$r$where m.user_id = me and (m.role = 'owner' or m.role in ('admin', 'receptionist') and not e.owner_only)$r$, $r$where m.user_id = me and (m.role = 'owner' or not e.owner_only) and e.actor is distinct from me and (w.how = 'phone' or p_all and w.how = 'app')$r$],
    [$r$return jsonb_build_object('now', internal.iso(now()), 'items', res || ev);$r$, $r$return jsonb_build_object('now', internal.iso(now()), 'lang', lang_, 'items', res || ev);$r$]] loop
    n := (length(d) - length(replace(d, r[1], ''))) / length(r[1]); if n <> 1 then raise exception 'get_news: % разів: %', n, r[1]; end if; d := replace(d, r[1], r[2]);
  end loop;
  drop function public.get_news(text, timestamptz, boolean); execute d; end $do$;

select internal.patch('internal.notify_event()', $p$insert into internal.outbox (kind, visit_id, actor) values ('push', v, case when not new.by_client then new.actor end);$p$,
  $p$insert into internal.outbox (kind, visit_id, actor, news) values ('push', v, case when not new.by_client then new.actor end, case when k in ('cancelled', 'cancel_request') then 'cancel' else 'visit' end);$p$);
select internal.patch('public.notify_take(text)', $p$and n.push is not null and x.user_id is distinct from o.actor$p$, $p$and n.push is not null and x.user_id is distinct from o.actor and internal.news_how(x, coalesce(o.news, case when o.visit_id is null then 'info' else 'visit' end)) = 'phone'$p$);
select internal.patch('public.notify_take(text)', $p$x.role = 'owner' or x.role in ('admin', 'receptionist') and not o.owner_only$p$, $p$x.role = 'owner' or (x.role in ('admin', 'receptionist') or x.cleaner) and not o.owner_only$p$);
-- Кнопка «Прибрано» просто в сповіщенні: телефон має лише ключ новин
create function public.news_clean(p_token text, p_unit_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare me uuid; u public.units;
begin
  select user_id into me from public.news_tokens where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8')); if me is null then perform internal.fail('NEWS_TOKEN_INVALID'); end if;
  select * into u from public.units where id = p_unit_id and gone_at is null;
  if u.id is null or not exists (select from public.memberships m where m.business_id = u.business_id and m.user_id = me and internal.news_how(m, 'clean') <> 'off') then perform internal.fail('UNKNOWN_UNIT'); end if;
  perform internal.clean_put(u, true, me); return jsonb_build_object('id', u.id, 'dirty', false);
end $$;

do $$ declare f record; guest text[] := '{get_news,news_clean}'; begin
  for f in select p.oid::regprocedure s, p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('get_news', 'news_clean', 'save_news', 'save_lang', 'save_clean_by', 'save_today_until', 'invite_cleaner', 'clean_list') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); execute format('grant execute on function %s to authenticated, service_role', f.s);
    if f.n = any (guest) then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
  for f in select p.oid::regprocedure s from pg_proc p where p.pronamespace = 'internal'::regnamespace and p.proname in ('hour_note', 'stay_soon', 'today_until', 'stay_free', 'stay_unfree', 'stay_lock', 'is_cleaner', 'clean_put', 'news_how', 'tell_kind', 'when_ua', 'tell_clean', 'tell_stay', 'my_news', 'cleaner_config', 'en') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.s);
  end loop;
end $$;

-- Форма обʼєкта, який здають і на ніч, і на години, надсилає всі умови годин. Такі ціни для окремого житла не діють, але зберегти не заважають
select internal.patch('internal.put_pair(uuid, jsonb)', '{price,price_weekend,', '{price,stay_price,day_price,price_weekend,');
