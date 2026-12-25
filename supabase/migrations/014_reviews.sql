-- Відгуки після візиту і «Наступний візит» на екрані запису.
-- Зірки рахуємо всі й чесно; тексти на сторінку запису виводить лише власник чи адміністратор.

create table public.reviews (
  visit_id uuid primary key,
  business_id uuid not null references public.businesses on delete cascade,
  stars int not null check (stars between 1 and 5),
  text text check (length(text) between 1 and 500),
  shown boolean not null default false,                    -- текст показано на сторінці запису
  reply text check (length(reply) between 1 and 300),
  rev int not null default 1,                              -- росте, коли клієнт змінює відгук: заклад не покаже текст, якого ще не бачив
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (business_id, visit_id) references public.visits (business_id, id) on delete cascade,
  check (not shown or text is not null)
);
create index on public.reviews (business_id, created_at desc);

-- Кого вже просили: один лист про візит і не частіше, ніж раз на 30 днів одній людині
create table internal.review_asks (
  visit_id uuid primary key references public.visits on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  at timestamptz not null default now()
);
create index on internal.review_asks (business_id, at);

alter table public.reviews enable row level security;
alter table internal.review_asks enable row level security;
revoke all on public.reviews, internal.review_asks from public, anon, authenticated;

-- Коли відгуки ввімкнули: про старіші візити листів не шлемо
alter table public.businesses add column reviews_since timestamptz;
create function internal.reviews_switch() returns trigger language plpgsql set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  if new.reviews_on and (tg_op = 'INSERT' or not old.reviews_on) then new.reviews_since := now(); end if;
  return new;
end $$;
create trigger reviews_switch before insert or update of reviews_on on public.businesses for each row execute function internal.reviews_switch();
update public.businesses set reviews_since = now() where reviews_on;

-- Ключ візиту в базі лише як хеш, тож для листа після візиту (записав заклад або пошту вже стерто) потрібен ще один.
-- Перше посилання клієнта при цьому має працювати далі: тому ключів у візиту може бути кілька.
alter table public.visit_tokens drop constraint visit_tokens_pkey, add primary key (visit_id, token_hash);

-- ---------- Помічники ------------------------------------------------------
create function internal.happened(v public.visits) returns boolean language sql stable as $$
  select v.starts_at <= now() and (v.status = 'completed' or v.status = 'confirmed' and v.pay_until is null and v.ends_at <= now() - interval '2 hours')
$$;

-- «Оксана Рудь» → «Оксана Р.». Якщо замість імені телефон, пошта чи посилання, лишається «Клієнт»
create function internal.short_name(p_name text) returns text language sql immutable as $$
  select case when w[1] is null or w[1] ~ '[0-9@+/:_]|[.][a-zA-Z]' or length(w[1]) > 30 then 'Клієнт'
         else upper(left(w[1], 1)) || substr(w[1], 2) || case when w[2] ~ '^[^0-9@+/:_."''«(-]' and w[2] !~ '[0-9@]' then ' ' || upper(left(w[2], 1)) || '.' else '' end end
  from (select regexp_split_to_array(nullif(btrim(p_name), ''), '\s+') w) q
$$;

-- «від Оксани», «від Андрія»; де відмінок неочевидний, просто «, Олег»
create function internal.from_whom(p_name text) returns text language sql immutable as $$
  select case when w = 'Клієнт' then ''
              when w ~ '[аеєиіїоуюяй]я$' then ' від ' || left(w, -1) || 'ї'
              when w ~ '[бвгґдзйклмнпрстфхц]я$' then ' від ' || left(w, -1) || 'і'
              when w ~ '[жчшщ]а$' then ' від ' || left(w, -1) || 'і'
              when w ~ '[бвгґдзклмнпрстфхц]а$' then ' від ' || left(w, -1) || 'и'
              when w ~ '[аеєиіїоу]й$' then ' від ' || left(w, -1) || 'я'
              else ', ' || w end
  from (select split_part(internal.short_name(p_name), ' ', 1) w) q
$$;

create or replace function internal.visit_review(p_visit uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('stars', stars, 'text', text, 'shown', shown, 'reply', reply, 'rev', rev, 'at', created_at, 'edit_until', created_at + interval '7 days')
  from public.reviews where visit_id = p_visit
$$;

-- Вітрина. Середню показуємо з трьох оцінок і рахуємо з усіх, а не лише з вибраних
create or replace function internal.pub_reviews(p_business uuid) returns jsonb language sql stable as $$
  select case when n >= 3 or items is not null then jsonb_build_object('avg', case when n >= 3 then a end, 'count', case when n >= 3 then n end, 'items', coalesce(items, '[]')) end
  from (select (select count(*) from public.reviews where business_id = b.id) n, (select round(avg(stars), 1) from public.reviews where business_id = b.id) a,
          (select jsonb_agg(jsonb_build_object('name', internal.short_name(x.client_name), 'stars', x.stars, 'text', x.text, 'reply', x.reply, 'date', internal.local(x.created_at, b.tz)) order by x.created_at desc, x.visit_id)
           from (select r.*, v.client_name from public.reviews r join public.visits v on v.id = r.visit_id where r.business_id = b.id and r.shown order by r.created_at desc, r.visit_id limit 20) x) items
        from public.businesses b where b.id = p_business and b.reviews_on and b.status <> 'suspended') q
$$;

-- ---------- Лист «Як пройшов візит?» --------------------------------------
create function internal.tick_reviews() returns void
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare r record; room int; k text;
begin
  -- Ще не надіслане, але вже недоречне: ніч, відгук залишили, візит виправили, відгуки вимкнули.
  -- Якщо відправити ще не пробували, завтра вдень можна спитати знову
  if exists (select from internal.outbox where kind = 'review' and done_at is null) then
    with bad as (
      update internal.outbox o set done_at = now() from public.visits v join public.businesses b on b.id = v.business_id join public.locations l on l.id = v.location_id join public.clients c on c.id = v.client_id
      where o.kind = 'review' and o.done_at is null and v.id = o.visit_id
        and (not b.reviews_on or b.status = 'suspended' or c.blocked or not internal.happened(v) or exists (select from public.reviews where visit_id = v.id)
             or extract(hour from now() at time zone coalesce(l.tz, b.tz)) not between 10 and 19)
      returning o.visit_id, o.tries)
    delete from internal.review_asks a using bad where a.visit_id = bad.visit_id and bad.tries = 0;
  end if;
  if not exists (select from public.businesses where reviews_on) then return; end if;
  room := internal.mail_room('review');
  if room <= 0 then return; end if;
  for r in
    select v.id, v.client_id, v.client_name, v.business_id, v.starts_at, b.name business, b.cover, coalesce(l.tz, b.tz) tz, lower(coalesce(m.email, c.email)) email, m.manage
    from public.businesses b join public.visits v on v.business_id = b.id and v.starts_at between now() - interval '4 days' and now()
    join public.locations l on l.id = v.location_id join public.clients c on c.id = v.client_id left join internal.mail m on m.visit_id = v.id
    where b.reviews_on and b.status <> 'suspended' and v.ends_at <= now() and v.ends_at > greatest(b.reviews_since, now() - interval '3 days') and internal.happened(v)
      and not c.blocked and coalesce(m.email, c.email) is not null and extract(hour from now() at time zone coalesce(l.tz, b.tz)) between 10 and 19
      and not exists (select from public.reviews x where x.visit_id = v.id) and not exists (select from internal.review_asks x where x.visit_id = v.id)
    order by v.ends_at desc, v.id
  loop
    exit when room <= 0;
    continue when exists (select from public.clients k where k.business_id = r.business_id and k.blocked and lower(k.email) = r.email)
      or exists (select from internal.review_asks a join public.clients k on k.id = a.client_id
                 where a.business_id = r.business_id and a.at > now() - interval '30 days' and (a.client_id = r.client_id or lower(k.email) = r.email));
    insert into internal.review_asks (visit_id, business_id, client_id) values (r.id, r.business_id, r.client_id) on conflict do nothing;
    continue when not found;
    k := r.manage;
    if k is null then
      k := replace(gen_random_uuid()::text || gen_random_uuid(), '-', '');
      insert into public.visit_tokens (visit_id, token_hash) values (r.id, sha256(convert_to(k, 'UTF8')));
    end if;
    insert into internal.outbox (kind, visit_id, business_id, email, info) values ('review', r.id, r.business_id, r.email, jsonb_build_object(
      'visit_id', r.id, 'manage', k, 'business', r.business, 'cover', r.cover, 'local_start', internal.local(r.starts_at, r.tz),
      'services', (select jsonb_agg(service_name order by pos) from public.visit_items where visit_id = r.id),
      'staff', (select coalesce(jsonb_agg(distinct s.name), '[]') from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                join public.resources s on s.id = x.resource_id and s.kind = 'staff' where i.visit_id = r.id)));
    room := room - 1;
  end loop;                                                -- будить пошту сам notify_tick
end $$;

-- ---------- Клієнт ---------------------------------------------------------
create function public.leave_review(p_visit_id uuid, p_token text, p_stars int, p_text text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- За ключем візиту або зі свого кабінету. Повтор того самого нічого не змінює.
declare v public.visits; o public.reviews; t text; who text;
begin
  select * into v from public.visits where id = p_visit_id for no key update;                       -- подвійне натискання стає в чергу
  who := internal.access(v, p_token, true);
  if who <> 'client' and v.customer_account_id is distinct from internal.uid() then perform internal.fail('FORBIDDEN'); end if;   -- заклад не пише відгуків за клієнта
  if not (select reviews_on and status <> 'suspended' from public.businesses where id = v.business_id) then perform internal.fail('REVIEWS_OFF'); end if;
  if not internal.happened(v) then perform internal.fail('REVIEW_EARLY'); end if;
  t := nullif(btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[\x01-\x09\x0b-\x1f\x7f]', ' ', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n'), '');
  if p_stars is null or p_stars not between 1 and 5 then perform internal.fail('BAD_INPUT', 'stars'); end if;
  if length(t) > 500 then perform internal.fail('BAD_INPUT', 'text'); end if;
  select * into o from public.reviews where visit_id = v.id;
  if o.visit_id is null then
    insert into public.reviews (visit_id, business_id, stars, text) values (v.id, v.business_id, p_stars, t);
  elsif o.stars = p_stars and o.text is not distinct from t then
    return internal.visit_review(v.id);
  else
    if o.created_at < now() - interval '7 days' then perform internal.fail('REVIEW_LATE'); end if;
    if o.rev >= 10 then perform internal.fail('REVIEW_LIMIT'); end if;
    -- Новий текст заклад ще не бачив: зі сторінки він зникає, доки його не покажуть знову
    update public.reviews set stars = p_stars, text = t, shown = false, rev = rev + 1, updated_at = now() where visit_id = v.id;
  end if;
  perform internal.tell(v.business_id, false, 'star', case when o.visit_id is null then 'Новий відгук: ' else 'Відгук змінено: ' end
      || p_stars || case when p_stars = 1 then ' зірка' when p_stars < 5 then ' зірки' else ' зірок' end || internal.from_whom(v.client_name),
    coalesce(case when length(t) > 120 then left(t, 118) || '…' else t end, 'Без тексту. ' || coalesce((select string_agg(service_name, ', ' order by pos) from public.visit_items where visit_id = v.id), '')), 'reviews');
  return internal.visit_review(v.id);
end $$;

-- ---------- Заклад ---------------------------------------------------------
create function public.app_reviews(p_business_id uuid, p_filter text default 'all', p_limit int default 30, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p_filter: all | offer (4–5 зірок із текстом, ще не на сторінці) | low (1–3 зірки) | shown. Майстер без доступу до всього бачить лише свої візити.
declare mine uuid := internal.only_resource(p_business_id); res jsonb;
begin
  if p_filter is null or p_filter not in ('all', 'offer', 'low', 'shown') then perform internal.fail('BAD_INPUT', 'filter'); end if;
  select jsonb_build_object('count', count(*), 'avg', round(avg(stars), 1),
      'dist', jsonb_build_array(count(*) filter (where stars = 1), count(*) filter (where stars = 2), count(*) filter (where stars = 3), count(*) filter (where stars = 4), count(*) filter (where stars = 5)),
      'offer', count(*) filter (where stars >= 4 and text is not null and not shown), 'low', count(*) filter (where stars <= 3), 'shown', count(*) filter (where shown)) into res
    from public.reviews where business_id = p_business_id and (mine is null or visit_id in (select internal.resource_visits(mine)));
  return res || jsonb_build_object('items', (select coalesce(jsonb_agg(jsonb_build_object('visit_id', q.visit_id, 'stars', q.stars, 'text', q.text, 'shown', q.shown, 'reply', q.reply, 'rev', q.rev,
        'at', internal.local(q.created_at, b.tz), 'client_name', v.client_name, 'public_name', internal.short_name(v.client_name), 'client_id', v.client_id, 'phone', c.phone,
        'visit_at', internal.local(v.starts_at, b.tz), 'service', (select string_agg(i.service_name, ', ' order by i.pos) from public.visit_items i where i.visit_id = v.id),
        'staff', (select string_agg(distinct s.name, ', ') from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
                  join public.resources s on s.id = x.resource_id and s.kind = 'staff' where i.visit_id = v.id)) order by q.created_at desc, q.visit_id), '[]')
      from (select * from public.reviews r where r.business_id = p_business_id and (mine is null or r.visit_id in (select internal.resource_visits(mine)))
              and case p_filter when 'offer' then r.stars >= 4 and r.text is not null and not r.shown when 'low' then r.stars <= 3 when 'shown' then r.shown else true end
            order by r.created_at desc, r.visit_id limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) q
      join public.visits v on v.id = q.visit_id join public.clients c on c.id = v.client_id join public.businesses b on b.id = q.business_id));
end $$;

create function public.set_review(p_visit_id uuid, p_rev int, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- p: {shown?, reply?}. p_rev: яку версію відгуку людина бачила на екрані.
declare r public.reviews;
begin
  select * into r from public.reviews where visit_id = p_visit_id for update;
  if r.visit_id is null or not internal.has_role(r.business_id, '{owner,admin,receptionist,staff}') then perform internal.fail('NOT_FOUND'); end if;
  perform internal.need_role(r.business_id, '{owner,admin}');
  perform internal.need_object(p);
  if r.rev is distinct from p_rev then perform internal.fail('VERSION_CONFLICT'); end if;
  r.shown := internal.jbool(p, 'shown', r.shown);
  r.reply := internal.jtext(p, 'reply', 300, r.reply);
  if r.shown and r.text is null then perform internal.fail('BAD_INPUT', 'text'); end if;
  update public.reviews set shown = r.shown, reply = r.reply where visit_id = r.visit_id;
  return internal.visit_review(r.visit_id);
end $$;

-- ---------- Видалення даних ------------------------------------------------
create function internal.reviews_forget() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
-- delete_my_account не чіпаємо: бізнес закрили → відгуків немає; клієнт видалив кабінет → його слова більше не на сторінці.
begin
  if tg_table_name = 'businesses' then
    delete from public.reviews where business_id = new.id;
    delete from internal.review_asks where business_id = new.id;
    delete from internal.outbox where business_id = new.id and kind = 'review';
    delete from internal.events where business_id = new.id and go = 'reviews';
    return null;
  end if;
  update public.reviews set shown = false where shown and visit_id in (select id from public.visits where customer_account_id = old.id);
  return old;
end $$;
create trigger reviews_forget after update of status_reason on public.businesses for each row when (new.status_reason = 'owner deleted account') execute function internal.reviews_forget();
create trigger reviews_forget before delete on public.customer_accounts for each row execute function internal.reviews_forget();

-- ---------- Екран запису: чи є вже наступний візит -------------------------
create or replace function public.app_visit(p_visit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare v public.visits; mine uuid;
begin
  select * into v from public.visits where id = p_visit_id;
  if internal.access(v, null, true) <> 'staff' then perform internal.fail('NOT_FOUND'); end if;
  mine := internal.only_resource(v.business_id);
  return (select x.j::jsonb from internal.staff_visits(array[v.id]) x)
    || (select jsonb_build_object('visits_count', count(*) filter (where h.status not in ('cancelled', 'no_show')), 'no_shows', count(*) filter (where h.status = 'no_show'),
          'moves', coalesce(sum(h.client_moves), 0), 'cancels', count(*) filter (where h.status = 'cancelled' and h.client_cancel))
        from public.visits h where h.client_id = v.client_id and (mine is null or h.id in (select internal.resource_visits(mine))))
    || (select jsonb_build_object('client_notes', c.staff_notes, 'client_email', c.email, 'client_discount', c.discount_pct,
         'review', internal.visit_review(v.id), 'passes', internal.visit_passes(v.id)) from public.clients c where c.id = v.client_id)
    || jsonb_build_object('next_visit', (select jsonb_build_object('visit_id', h.id, 'local_start', internal.local(h.starts_at, coalesce(l.tz, b.tz)))
        from public.visits h join public.businesses b on b.id = h.business_id join public.locations l on l.id = h.location_id
        where h.client_id = v.client_id and h.id <> v.id and h.starts_at > now() and h.status in ('confirmed', 'cancel_requested', 'waitlisted')
          and (mine is null or h.id in (select internal.resource_visits(mine))) order by h.starts_at limit 1));
end $$;

revoke all on function internal.reviews_switch(), internal.happened(public.visits), internal.short_name(text), internal.from_whom(text), internal.tick_reviews(), internal.reviews_forget() from public, anon, authenticated;
revoke all on function public.leave_review(uuid, text, int, text), public.app_reviews(uuid, text, int, int), public.set_review(uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.leave_review(uuid, text, int, text) to anon, authenticated, service_role;
grant execute on function public.app_reviews(uuid, text, int, int), public.set_review(uuid, int, jsonb) to authenticated, service_role;
