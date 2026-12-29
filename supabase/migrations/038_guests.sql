-- 2.8.3: кілька людей одним записом, і в кожного скільки завгодно послуг. guest = чия це послуга (1, 2, 3).
-- Разом: різні люди одночасно, послуги однієї людини одна за одною. По черзі: усе підряд, guest лише каже, чия послуга
alter table public.visit_items add column guest smallint check (guest between 1 and 9);
select internal.patch('internal.clean_items(jsonb)', $p$'shift', nullif($p$, $p$'guest', (e ->> 'guest')::int, 'shift', nullif($p$);
select internal.patch('internal.clean_items(jsonb)', $p$or (e ->> 'people')::int not between 1 and 1000$p$, $p$or (e ->> 'guest')::int not between 1 and 9 or (e ->> 'people')::int not between 1 and 1000$p$);
select internal.patch('internal.prep_core(uuid, uuid, jsonb, boolean, tstzrange)', $p$'shift', it -> 'shift',$p$, $p$'shift', it -> 'shift', 'guest', it -> 'guest',$p$);
select internal.patch('internal.plan_items(jsonb, tstzmultirange[], tstzmultirange[], boolean, integer, timestamptz, timestamptz, internal.plan)', $p$st := case when p_i > 0 and (it ->> 'shift') is not null$p$,
  $p$st := case when p_i > 0 and (it ->> 'parallel')::boolean and (it ->> 'guest') is not null then coalesce((select max((e ->> 'end')::timestamptz) from jsonb_array_elements(p_acc.items) e where e ->> 'guest' = it ->> 'guest'), (p_acc.items -> 0 ->> 'start')::timestamptz) when p_i > 0 and (it ->> 'shift') is not null$p$);
select internal.patch('internal.pick(jsonb, tstzmultirange[], tstzmultirange[], boolean, integer, timestamptz, timestamptz, internal.timeline, integer, jsonb, integer, integer, integer, bigint, integer, uuid[], internal.plan)', $p$'parallel', it -> 'parallel', 'price', price$p$, $p$'parallel', it -> 'parallel', 'guest', it -> 'guest', 'price', price$p$);
select internal.patch('internal.store_visit(uuid, jsonb, internal.plan)', $p$people, beds, extras)$p$, $p$people, beds, extras, guest)$p$);
select internal.patch('internal.store_visit(uuid, jsonb, internal.plan)', $p$nullif(e -> 'extras', 'null')$p$, $p$nullif(e -> 'extras', 'null'), (e ->> 'guest')::smallint$p$);
select internal.patch('internal.replan_core(uuid, jsonb, boolean)', $p$f.pos = 1 and i.parallel),$p$, $p$f.pos = 1 and i.parallel and i.guest is null), 'guest', i.guest,$p$);
select internal.patch('internal.visit_core(uuid)', $p$'service', i.service_name,$p$, $p$'service', i.service_name, 'guest', i.guest,$p$);
select internal.patch('internal.staff_core(uuid[])', $p$'service', i.service_name,$p$, $p$'service', i.service_name, 'guest', i.guest,$p$);
-- Відсів для кількох людей разом. Якщо послузі нема виконавця у її час або ті, хто сидить одночасно, не мають стільки майстрів, повний перебір не потрібен.
-- s = частини специфікації, o = на скільки хвилин пізніше за початок візиту вони можуть починатися
create function internal.crew_probes(p_spec jsonb, out s jsonb[], out o jsonb) language plpgsql stable as $$
declare n int := jsonb_array_length(p_spec -> 'items'); it jsonb; k int; m int; at_ jsonb; z jsonb; last_ jsonb := '{}'; ends int[] := '{}'; g text; sub jsonb; ids int[]; seen text[] := '{}'; base int;
begin
  s := '{}'; o := '[]';
  for k in 0 .. n - 1 loop
    it := p_spec -> 'items' -> k; g := it ->> 'guest';
    if g is null or k > 0 and not (it ->> 'parallel')::boolean then s := null; o := null; return; end if;
    at_ := coalesce(last_ -> g, '[0]');
    select jsonb_agg(distinct x::int + extract(epoch from (internal.make_timeline(e -> 'segs', 'epoch', null)).client_end)::int / 60) into z from jsonb_array_elements_text(at_) x, jsonb_array_elements(it -> 'opts') e;
    last_ := last_ || jsonb_build_object(g, z); ends := ends || (select min(x::int) from jsonb_array_elements_text(z) x);
    s := s || (p_spec || jsonb_build_object('items', jsonb_build_array(it - 'guest'))); o := o || jsonb_build_array(at_);
  end loop;
  for m in select distinct (x -> 0)::int from jsonb_array_elements(o) x where jsonb_array_length(x) = 1 order by 1 loop
    select array_agg(q.i::int - 1 order by q.i) into ids from jsonb_array_elements(o) with ordinality q(x, i) where q.i <= n and jsonb_array_length(q.x) = 1 and (q.x -> 0)::int <= m and ends[q.i] > m;
    continue when cardinality(ids) < 2 or ids::text = any (seen); seen := seen || ids::text; base := (o -> ids[1] -> 0)::int;
    select jsonb_agg((p_spec -> 'items' -> i) - 'guest' || jsonb_build_object('parallel', true, 'shift', (o -> i -> 0)::int - base) order by i) into sub from unnest(ids) i;
    s := s || (p_spec || jsonb_build_object('items', sub)); o := o || jsonb_build_array(jsonb_build_array(base));
  end loop;
end $$;
revoke all on function internal.crew_probes(jsonb) from public, anon, authenticated, service_role;
select internal.patch('public.get_free_slots(uuid, jsonb, date, date, uuid, uuid, text)', 'for st in', $p$if jsonb_array_length(spec -> 'items') > 1 and not (spec ->> 'stretch')::boolean and exists (select from jsonb_array_elements(spec -> 'items') e where (e ->> 'parallel')::boolean and e ->> 'guest' is not null) then select x.s, x.o into singles, offs from internal.crew_probes(spec) x; end if;
for st in$p$);
