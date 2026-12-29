-- 2.8.4: людей більше, ніж вільних майстрів. wait = цю людину візьмуть, щойно звільниться майстер: пробуємо початок візиту, а далі кінець кожної вже розставленої послуги.
-- Гість бачить години кожного (crew_plan) і записується вже з точним зсувом (shift у першої послуги людини), тож показане й записане збігаються
select internal.patch('internal.clean_items(jsonb)', $p$'guest', (e ->> 'guest')::int,$p$, $p$'guest', (e ->> 'guest')::int, 'wait', nullif((e ->> 'wait')::boolean, false),$p$);
select internal.patch('internal.clean_items(jsonb)', $p$(e ->> 'shift')::int % 5 <> 0$p$, $p$(e ->> 'shift')::int % 5 <> 0 and not e ? 'guest'$p$);
select internal.patch('internal.prep_core(uuid, uuid, jsonb, boolean, tstzrange)', $p$'guest', it -> 'guest',$p$, $p$'guest', it -> 'guest', 'wait', it -> 'wait',$p$);
select internal.patch('internal.plan_items(jsonb, tstzmultirange[], tstzmultirange[], boolean, integer, timestamptz, timestamptz, internal.plan)', $p$it ->> 'guest'), (p_acc.items -> 0 ->> 'start')::timestamptz)$p$,
  $p$it ->> 'guest'), (p_acc.items -> 0 ->> 'start')::timestamptz + make_interval(mins => coalesce((it ->> 'shift')::int, 0)))$p$);
select internal.patch('internal.plan_items(jsonb, tstzmultirange[], tstzmultirange[], boolean, integer, timestamptz, timestamptz, internal.plan)', $p$stretch := (it ->> 'stretch')::boolean;$p$,
  $p$if p_i > 0 and (it ->> 'wait')::boolean and not exists (select from jsonb_array_elements(p_acc.items) e where e ->> 'guest' = it ->> 'guest') then
    for nh in select 0 union select extract(epoch from (e ->> 'end')::timestamptz - (p_acc.items -> 0 ->> 'start')::timestamptz)::int / 60 from jsonb_array_elements(p_acc.items) e order by 1 loop
      res := internal.plan_items(jsonb_set(p_spec, array['items', p_i::text], it - 'wait' || jsonb_build_object('shift', nh)), p_open, p_busy, p_free_hours, p_i, p_start, p_end, acc);
      if res.ok then return res; end if;
      acc.nodes := res.nodes;
      if res.reason = 'SLOT_TAKEN' or acc.reason is null then acc.reason := res.reason; end if;
      exit when acc.nodes > 3000;
    end loop;
    return acc;
  end if;
  stretch := (it ->> 'stretch')::boolean;$p$);
-- Перенесення: хто починав пізніше, той і далі на стільки ж пізніше. Якщо перша послуга вже не найраніша (когось прибрали), розставляємо людей заново
select internal.patch('internal.replan_core(uuid, jsonb, boolean)', $p$'guest', i.guest,$p$, $p$'guest', i.guest) || (select case when i.guest is null or not i.parallel or g.pos <> i.pos then '{}' when f.starts_at > g.first_ then '{"wait": true}' when i.starts_at > f.starts_at then jsonb_build_object('shift', extract(epoch from i.starts_at - f.starts_at)::int / 60) else '{}' end::jsonb
      from public.visit_items f, (select min(x.starts_at) first_, min(x.pos) filter (where x.guest = i.guest) pos from public.visit_items x where x.visit_id = i.visit_id) g where f.visit_id = i.visit_id and f.pos = 1) || jsonb_build_object($p$);
create or replace function internal.crew_probes(p_spec jsonb, out s jsonb[], out o jsonb) language plpgsql stable as $$
declare n int := jsonb_array_length(p_spec -> 'items'); it jsonb; k int; m int; at_ jsonb; z jsonb; last_ jsonb := '{}'; every_ jsonb := '[0]'; ends int[] := '{}'; g text; sub jsonb; ids int[]; seen text[] := '{}'; base int;
begin
  s := '{}'; o := '[]';
  for k in 0 .. n - 1 loop
    it := p_spec -> 'items' -> k; g := it ->> 'guest';
    if g is null or k > 0 and not (it ->> 'parallel')::boolean then s := null; o := null; return; end if;
    at_ := coalesce(last_ -> g, case when k > 0 and (it ->> 'wait')::boolean then every_ else jsonb_build_array(coalesce((it ->> 'shift')::int, 0)) end);
    select jsonb_agg(distinct x::int + extract(epoch from (internal.make_timeline(e -> 'segs', 'epoch', null)).client_end)::int / 60) into z from jsonb_array_elements_text(at_) x, jsonb_array_elements(it -> 'opts') e;
    last_ := last_ || jsonb_build_object(g, z); ends := ends || (select min(x::int) from jsonb_array_elements_text(z) x);
    select jsonb_agg(distinct x::int order by x::int) into every_ from jsonb_array_elements_text(every_ || z) x;
    s := s || (p_spec || jsonb_build_object('items', jsonb_build_array(it - 'guest' - 'wait'))); o := o || jsonb_build_array(at_);
  end loop;
  for m in select distinct (x -> 0)::int from jsonb_array_elements(o) x where jsonb_array_length(x) = 1 order by 1 loop
    select array_agg(q.i::int - 1 order by q.i) into ids from jsonb_array_elements(o) with ordinality q(x, i) where q.i <= n and jsonb_array_length(q.x) = 1 and (q.x -> 0)::int <= m and ends[q.i] > m;
    continue when cardinality(ids) < 2 or ids::text = any (seen); seen := seen || ids::text; base := (o -> ids[1] -> 0)::int;
    select jsonb_agg((p_spec -> 'items' -> i) - 'guest' - 'wait' || jsonb_build_object('parallel', true, 'shift', (o -> i -> 0)::int - base) order by i) into sub from unnest(ids) i;
    s := s || (p_spec || jsonb_build_object('items', sub)); o := o || jsonb_build_array(jsonb_build_array(base));
  end loop;
end $$;
-- Хто з людей коли починає, якщо прийти о p_start. Нічого не записує
create function public.crew_plan(p_business_id uuid, p_items jsonb, p_start timestamptz) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare b public.businesses; l public.locations; spec jsonb; ctx record; pl internal.plan; why text;
begin
  select * into b from public.businesses where id = p_business_id; perform internal.online_ok(b);
  if p_start is null then perform internal.fail('BAD_INPUT', 'start'); end if;
  l := internal.pick_location(p_business_id, null);
  spec := internal.prep(p_business_id, l.id, internal.clean_items(p_items), true);
  why := internal.check_time(b, spec, l.tz, p_start);
  if why is null then
    ctx := internal.load_ctx(internal.phys(spec), l.id, l.tz, p_start - interval '2 days', internal.ctx_to(spec, p_start), null);
    pl := internal.plan(spec, ctx.open, ctx.busy, false, p_start);
    if not pl.ok then why := pl.reason; end if;
  end if;
  if why is not null then perform internal.fail(why, to_char(p_start at time zone l.tz, 'YYYY-MM-DD"T"HH24:MI')); end if;
  return (select jsonb_agg(jsonb_build_object('guest', e -> 'guest', 'from', extract(epoch from (e ->> 'start')::timestamptz - p_start)::int / 60, 'to', extract(epoch from (e ->> 'end')::timestamptz - p_start)::int / 60) order by n) from jsonb_array_elements(pl.items) with ordinality q(e, n));
end $$;
revoke all on function public.crew_plan(uuid, jsonb, timestamptz) from public;
grant execute on function public.crew_plan(uuid, jsonb, timestamptz) to anon, authenticated;
