-- =====================================================================
--  Універсальний онлайн-запис · schema.sql  (PostgreSQL 15+, Supabase)
--
--  ГОЛОВНА ІДЕЯ
--  Увесь зайнятий час усіх ресурсів (майстри, кабінети, апарати) лежить в
--  ОДНІЙ таблиці allocations під ОДНИМ exclusion constraint. Візити, заняття,
--  відпустки й блокування — лише різні джерела відрізків. Два активні відрізки
--  одного ресурсу не можуть перетнутися фізично, хоч би який код їх писав.
--
--  ПАУЗА (BUFFER) — рішення: пауза ВКЛЮЧЕНА у відрізок ресурсу.
--    allocations.core   = реальна зайнятість,
--    allocations.during = core + пауза до/після (саме його бачить constraint).
--    Чому так: якби пауза жила окремо, constraint її не бачив би, і в гонці
--    двоє клієнтів стали б впритул. Наслідки, про які треба знати:
--    * клієнту показуємо visits.starts_at/ends_at (без паузи);
--    * паузи сусідніх візитів ДОДАЮТЬСЯ (after першого + before другого),
--      тому зазвичай задавайте лише buffer_after;
--    * між послугами ОДНОГО візиту в того самого майстра пауза зрізається;
--    * пауза може вийти за межі робочих годин (прибрати після закриття можна),
--      а от сегмент 'cleanup' — ні: він є частиною послуги.
--
--  СТАЛИЙ ПОРЯДОК БЛОКУВАНЬ (проти deadlock), однаковий у всіх функціях:
--    1) idempotency_keys → 2) class_sessions → 3) visits (за id) →
--    4) resources (за id, одним запитом) → 5) clients (не більше одного) →
--    6) online_usage (денний лічильник пробного тарифу)
--
--  АКАУНТИ. Персонал (users + memberships) і клієнти (customer_accounts) —
--  окремі таблиці; одна людина може бути в обох (той самий auth uid).
--  Телефон НЕ підтверджений, тому він нічого не доводить: запис належить
--  акаунту лише через visits.customer_account_id, який ставиться тоді, коли
--  запис створено в акаунті або пред'явлено токен керування (claim_booking).
-- =====================================================================

create schema if not exists extensions;
create schema if not exists internal;          -- НЕ додавати в "Exposed schemas" Supabase
create extension if not exists btree_gist with schema extensions;

-- Ролі Supabase (на голому PostgreSQL створюємо самі).
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

revoke create on schema public from public;
revoke all on schema internal from public;

create type public.resource_kind as enum ('staff', 'room', 'equipment');
create type public.alloc_kind    as enum ('booking', 'break', 'timeoff', 'block');
create type public.member_role   as enum ('owner', 'admin', 'receptionist', 'staff');
create type public.segment_kind  as enum ('work', 'processing', 'cleanup');
create type public.visit_status  as enum
  ('confirmed', 'waitlisted', 'cancel_requested', 'cancelled', 'completed', 'no_show');
create type public.business_status as enum ('trial', 'active', 'suspended');

create function internal.is_tz(p text) returns boolean language plpgsql stable as $$
begin
  perform now() at time zone p;
  return p is not null;
exception when others then return false;
end $$;

-- ---------- Бізнеси, філії, люди -------------------------------------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name text not null,
  tz text not null default 'Europe/Kyiv' check (internal.is_tz(tz)),
  currency char(3) not null default 'UAH',
  status public.business_status not null default 'trial',  -- змінює лише платформний адмін
  status_reason text,
  trial_daily_limit int not null default 20 check (trial_daily_limit >= 0),
  online_enabled boolean not null default true,
  min_notice_min int not null default 120 check (min_notice_min >= 0),
  max_advance_days int not null default 90 check (max_advance_days between 1 and 730),
  cancel_deadline_min int not null default 720 check (cancel_deadline_min >= 0),
  -- що обов'язково лишає клієнт в онлайн-записі: телефон | пошта | будь-що з двох
  contact_required text not null default 'phone' check (contact_required in ('phone', 'email', 'any')),
  -- проти спаму: скільки майбутніх онлайн-записів може мати один контакт (null = без межі)
  max_open_per_client int default 10 check (max_open_per_client > 0),
  created_at timestamptz not null default now()
);

-- Персонал. У Supabase: id = auth.users.id (додайте FK on delete cascade при міграції).
create table public.users (
  id uuid primary key,
  name text,
  created_at timestamptz not null default now()
);

-- Клієнтський акаунт (Google / код на пошту). id = auth uid. Один на всі бізнеси.
create table public.customer_accounts (
  id uuid primary key,
  name text not null,
  phone text check (phone ~ '^\+?[0-9]{7,15}$'),           -- довідково, НЕ доказ особи
  email text,
  created_at timestamptz not null default now()
);

create table public.platform_admins (
  user_id uuid primary key                                 -- додається вручну власником платформи
);

create table public.online_usage (
  business_id uuid not null references public.businesses,
  day date not null,                                       -- за місцевим часом бізнесу
  n int not null,
  primary key (business_id, day)
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  name text not null,
  address text,
  tz text check (tz is null or internal.is_tz(tz)),        -- null = як у бізнесу
  active boolean not null default true,
  unique (business_id, id)
);

create table public.staff_levels (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  name text not null,
  sort int not null default 0,
  unique (business_id, id)
);

-- Пул = N однакових одиниць (5 велосипедів = 5 рядків resources з одним pool_id).
-- Так «місткість N» тримає той самий constraint, без лічильників.
create table public.resource_pools (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  name text not null,
  unique (business_id, id)
);

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  location_id uuid,                                        -- null = майстер кількох філій
  kind public.resource_kind not null,
  name text not null,
  level_id uuid,
  pool_id uuid,
  sort int not null default 0,
  active boolean not null default true,
  bookable_online boolean not null default true,
  unique (business_id, id),
  foreign key (business_id, location_id) references public.locations (business_id, id),
  foreign key (business_id, level_id) references public.staff_levels (business_id, id),
  foreign key (business_id, pool_id) references public.resource_pools (business_id, id),
  check (kind = 'staff' or location_id is not null)
);
create index on public.resources (pool_id) where pool_id is not null;

-- Складений ресурс: «Зал A+B» → рядки (A+B, A), (A+B, B). Сам складений ресурс
-- відрізків НЕ має: бронювання займає складові. Вкладеність — один рівень.
create table public.resource_components (
  business_id uuid not null,
  parent_id uuid not null,
  child_id uuid not null,
  primary key (parent_id, child_id),
  foreign key (business_id, parent_id) references public.resources (business_id, id),
  foreign key (business_id, child_id) references public.resources (business_id, id),
  check (parent_id <> child_id)
);
create index on public.resource_components (child_id);

create table public.memberships (
  business_id uuid not null references public.businesses,
  user_id uuid not null references public.users on delete cascade,
  role public.member_role not null,
  resource_id uuid,                                        -- яким майстром є користувач
  -- Для ролі staff. Без них майстер бачить лише свої записи й відрізки і не
  -- змінює власний графік. Решті ролей прапорці не потрібні.
  can_see_all boolean not null default false,
  can_edit_schedule boolean not null default false,
  primary key (business_id, user_id),
  foreign key (business_id, resource_id) references public.resources (business_id, id)
);
create index on public.memberships (user_id);
create unique index memberships_one_per_resource on public.memberships (business_id, resource_id) where resource_id is not null;

-- Запрошення: одноразове, 7 днів, у базі лише sha256 токена.
create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  token_hash bytea not null unique,
  role public.member_role not null,
  name text not null,                                      -- ім'я майстра (і нового ресурсу)
  level_id uuid,
  resource_id uuid,                                        -- null + роль staff → створиться при прийнятті
  location_id uuid,                                        -- філія для нового ресурсу
  can_see_all boolean not null default false,
  can_edit_schedule boolean not null default false,
  invited_by uuid not null references public.users on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked')),
  accepted_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  foreign key (business_id, level_id) references public.staff_levels (business_id, id),
  foreign key (business_id, resource_id) references public.resources (business_id, id),
  foreign key (business_id, location_id) references public.locations (business_id, id)
);
create index on public.staff_invites (business_id, created_at);

-- ---------- Послуги ---------------------------------------------------
create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  name text not null,
  active boolean not null default true,
  online boolean not null default true,
  is_class boolean not null default false,                 -- групове: лише через class_sessions
  price bigint not null default 0 check (price >= 0),      -- у копійках
  price_per_hour boolean not null default false,           -- price = ставка за годину
  buffer_before_min int not null default 0 check (buffer_before_min between 0 and 1440),
  buffer_after_min  int not null default 10 check (buffer_after_min  between 0 and 1440),
  step_min int not null default 30 check (step_min between 5 and 1440 and step_min % 5 = 0),
  step_offset_min int not null default 0 check (step_offset_min >= 0 and step_offset_min % 5 = 0),
  -- оренда: тривалість обирає клієнт
  min_duration_min int check (min_duration_min > 0),
  max_duration_min int,
  duration_step_min int not null default 30 check (duration_step_min > 0),
  -- СТО: робота «розтягується» через неробочі години; бокс зайнятий безперервно,
  -- механік — лише у свої робочі години
  spans_closed_hours boolean not null default false,
  min_notice_min int check (min_notice_min >= 0),          -- null = як у бізнесу
  cancel_deadline_min int check (cancel_deadline_min >= 0),
  unique (business_id, id),
  check ((min_duration_min is null) = (max_duration_min is null)),
  check (max_duration_min >= min_duration_min)
);

-- Послуга = послідовність сегментів. Фарбування: work 60 → processing 40
-- (staff_busy=false: майстер вільний для іншого клієнта) → work 30.
create table public.service_segments (
  business_id uuid not null,
  service_id uuid not null,
  pos int not null,
  kind public.segment_kind not null default 'work',
  minutes int not null check (minutes between 1 and 43200),
  staff_busy boolean not null default true,
  room_busy boolean not null default true,
  equipment_busy boolean not null default true,
  primary key (service_id, pos),
  foreign key (business_id, service_id) references public.services (business_id, id) on delete cascade
);

-- Ціна/тривалість: майстер → рівень → база (перше не-null).
create table public.service_levels (
  business_id uuid not null,
  service_id uuid not null,
  level_id uuid not null,
  price bigint check (price >= 0),
  duration_min int check (duration_min > 0),
  primary key (service_id, level_id),
  foreign key (business_id, service_id) references public.services (business_id, id) on delete cascade,
  foreign key (business_id, level_id) references public.staff_levels (business_id, id)
);

-- Рядок тут = «майстер виконує послугу».
create table public.service_staff (
  business_id uuid not null,
  service_id uuid not null,
  resource_id uuid not null,
  price bigint check (price >= 0),
  duration_min int check (duration_min > 0),
  primary key (service_id, resource_id),
  foreign key (business_id, service_id) references public.services (business_id, id) on delete cascade,
  foreign key (business_id, resource_id) references public.resources (business_id, id)
);
create index on public.service_staff (resource_id);

-- Що і скільки потрібно. Парний масаж: (staff, 2) + (room, 1).
-- Кого можна взяти: pool_id та/або requirement_resources; для staff без списку —
-- усі з service_staff. Пауза: null = як у послуги.
create table public.service_resource_requirements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  service_id uuid not null,
  kind public.resource_kind not null,
  qty int not null default 1 check (qty between 1 and 20),
  pool_id uuid,
  buffer_before_min int check (buffer_before_min between 0 and 1440),
  buffer_after_min  int check (buffer_after_min  between 0 and 1440),
  sort int not null default 0,
  unique (business_id, id),
  foreign key (business_id, service_id) references public.services (business_id, id) on delete cascade,
  foreign key (business_id, pool_id) references public.resource_pools (business_id, id)
);
create index on public.service_resource_requirements (service_id);

create table public.requirement_resources (
  business_id uuid not null,
  requirement_id uuid not null,
  resource_id uuid not null,
  primary key (requirement_id, resource_id),
  foreign key (business_id, requirement_id)
    references public.service_resource_requirements (business_id, id) on delete cascade,
  foreign key (business_id, resource_id) references public.resources (business_id, id)
);

-- ---------- Графік (місцевий час) ------------------------------------
-- end_time <= start_time → зміна закінчується НАСТУПНОГО дня (20:00–04:00;
-- 00:00–00:00 = цілодобово). resource_id null = графік філії; ресурс без
-- власних рядків успадковує його. Обідня перерва = два рядки на день.
create table public.working_hours (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  location_id uuid not null,
  resource_id uuid,
  weekday int not null check (weekday between 1 and 7),    -- ISO: 1 = понеділок
  start_time time not null,
  end_time time not null,
  foreign key (business_id, location_id) references public.locations (business_id, id),
  foreign key (business_id, resource_id) references public.resources (business_id, id)
);
create index on public.working_hours (resource_id);
create index on public.working_hours (location_id) where resource_id is null;

-- Виняток на дату замінює зміну, що ПОЧИНАЄТЬСЯ цієї дати. Виняток ресурсу
-- головніший за виняток філії; виняток філії обрізає власний графік майстра.
create table public.hours_exceptions (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  location_id uuid not null,
  resource_id uuid,
  on_date date not null,
  closed boolean not null default false,
  start_time time,
  end_time time,
  note text,
  foreign key (business_id, location_id) references public.locations (business_id, id),
  foreign key (business_id, resource_id) references public.resources (business_id, id),
  check (closed or (start_time is not null and end_time is not null))
);
create index on public.hours_exceptions (location_id, on_date);
create index on public.hours_exceptions (resource_id, on_date) where resource_id is not null;

-- ---------- Клієнти і візити -----------------------------------------
-- Картка клієнта в бізнесі. Гостьова картка — одна на телефон. Акаунт має ВЛАСНУ
-- картку: якби він «підхоплював» гостьову за телефоном, будь-хто, знаючи чужий
-- номер, дістався б чужої історії. Об'єднання карток — рішення персоналу.
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses,
  customer_account_id uuid references public.customer_accounts on delete set null,
  guest boolean not null default true,
  name text not null,
  -- Онлайн контакт обов'язковий (businesses.contact_required, перевіряє get_client).
  -- Персонал може записати людину й без контакту: зайшла з вулиці.
  phone text check (phone ~ '^\+?[0-9]{7,15}$'),
  email text check (length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  staff_notes text,                                        -- клієнту не показується ніколи
  created_at timestamptz not null default now(),
  unique (business_id, id),
  check (not (guest and customer_account_id is not null))
);
create unique index clients_guest_phone on public.clients (business_id, phone) where guest;
create unique index clients_guest_email on public.clients (business_id, lower(email)) where guest and phone is null;
create unique index clients_account on public.clients (business_id, customer_account_id)
  where customer_account_id is not null;

create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  service_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity int not null check (capacity > 0),
  seats_taken int not null default 0,                      -- веде лише тригер на class_seats
  status text not null default 'active' check (status in ('active', 'cancelled')),
  version int not null default 1,
  unique (business_id, id),
  foreign key (business_id, location_id) references public.locations (business_id, id),
  foreign key (business_id, service_id) references public.services (business_id, id),
  check (ends_at > starts_at),
  constraint class_sessions_no_oversell check (seats_taken between 0 and capacity)
);
create index on public.class_sessions (business_id, starts_at);

create table public.visits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  client_id uuid not null,
  customer_account_id uuid references public.customer_accounts on delete set null,
  client_name text not null,                               -- як назвався саме цього разу
  status public.visit_status not null default 'confirmed',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  total bigint not null,
  currency char(3) not null,
  source text not null check (source in ('online', 'staff')),
  class_session_id uuid,
  series_id uuid,
  client_comment text,                                     -- написав клієнт
  staff_notes text,                                        -- внутрішнє, клієнту не віддається
  cancel_reason text,
  cancelled_at timestamptz,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, location_id) references public.locations (business_id, id),
  foreign key (business_id, client_id) references public.clients (business_id, id),
  foreign key (business_id, class_session_id) references public.class_sessions (business_id, id),
  check (ends_at > starts_at)
);
create index on public.visits (business_id, starts_at);
create index on public.visits (client_id);
create index on public.visits (customer_account_id, starts_at) where customer_account_id is not null;
create index on public.visits (class_session_id) where class_session_id is not null;

-- Знімок на момент запису: зміна прайсу не змінює вже обіцяного клієнту.
create table public.visit_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  visit_id uuid not null,
  pos int not null,
  service_id uuid not null,
  service_name text not null,
  price bigint not null,
  duration_min int not null,
  parallel boolean not null default false,                 -- одночасно з попередньою послугою
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  plan jsonb not null default '[]',                        -- сегменти у хвилинах (для перепланування)
  segments jsonb not null default '[]',                    -- сегменти в абсолютному часі
  unique (visit_id, pos),
  unique (business_id, id),
  foreign key (business_id, visit_id) references public.visits (business_id, id),
  foreign key (business_id, service_id) references public.services (business_id, id)
);

-- Хто/що призначене (логічно: може бути й «Зал A+B»).
create table public.visit_item_resources (
  business_id uuid not null,
  visit_item_id uuid not null,
  requirement_id uuid,
  resource_id uuid not null,
  requested boolean not null default false,                -- клієнт обрав саме цей ресурс
  primary key (visit_item_id, resource_id),
  foreign key (business_id, visit_item_id) references public.visit_items (business_id, id),
  foreign key (requirement_id) references public.service_resource_requirements on delete set null,
  foreign key (business_id, resource_id) references public.resources (business_id, id)
);
create index on public.visit_item_resources (resource_id);

-- Відпустка/перерва/блок — намір. В allocations він матеріалізується шматками
-- навколо візитів, що вже стоять, і доповнюється, щойно такий візит зник.
create table public.timeoffs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  resource_id uuid not null,
  kind public.alloc_kind not null default 'timeoff' check (kind <> 'booking'),
  during tstzrange not null check (not isempty(during) and not lower_inf(during) and not upper_inf(during)),
  reason text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, resource_id) references public.resources (business_id, id)
);
create index on public.timeoffs (resource_id) where active;

-- ---------- ЄДИНЕ ДЖЕРЕЛО ПРАВДИ ПРО ЗАЙНЯТИЙ ЧАС ---------------------
create table public.allocations (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  resource_id uuid not null,
  during tstzrange not null,                               -- разом із паузою, '[)'
  core tstzrange not null,                                 -- без паузи
  kind public.alloc_kind not null,
  active boolean not null default true,
  visit_item_id uuid,
  class_session_id uuid,
  timeoff_id uuid,
  created_at timestamptz not null default now(),
  foreign key (business_id, resource_id) references public.resources (business_id, id),
  foreign key (business_id, visit_item_id) references public.visit_items (business_id, id),
  foreign key (business_id, class_session_id) references public.class_sessions (business_id, id),
  foreign key (business_id, timeoff_id) references public.timeoffs (business_id, id),
  check (num_nonnulls(visit_item_id, class_session_id, timeoff_id) = 1),
  check ((kind = 'booking') = (timeoff_id is null)),
  check (not isempty(during) and lower_inc(during) and not upper_inc(during)
         and not lower_inf(during) and not upper_inf(during)),
  check (not isempty(core) and core <@ during),
  -- DEFERRABLE: одним UPDATE можна зсунути ланцюжок впритул або обміняти два
  -- відрізки місцями (перевірка в кінці оператора, а не після кожного рядка).
  -- Платня: такий constraint не можна вказати в ON CONFLICT — нам і не треба.
  constraint allocations_no_overlap
    exclude using gist (resource_id with =, during with &&) where (active)
    deferrable initially immediate
);
create index on public.allocations (visit_item_id) where visit_item_id is not null;
create index on public.allocations (class_session_id) where class_session_id is not null;
create index on public.allocations (timeoff_id) where timeoff_id is not null;

-- ---------- Місця на групових ----------------------------------------
create table public.class_seats (
  visit_id uuid primary key references public.visits,
  business_id uuid not null,
  session_id uuid not null,
  client_id uuid not null,
  seats int not null check (seats between 1 and 20),
  status text not null check (status in ('booked', 'waiting', 'cancelled')),
  queue_no bigint generated always as identity,            -- черга листа очікування
  foreign key (business_id, session_id) references public.class_sessions (business_id, id),
  foreign key (business_id, client_id) references public.clients (business_id, id)
);
create index on public.class_seats (session_id, queue_no);
create unique index class_seats_one_per_client
  on public.class_seats (session_id, client_id) where status <> 'cancelled';

-- ---------- Службове ---------------------------------------------------
-- Ключ і токен зберігаємо лише як sha256: витік бази не дає керувати візитами.
create table public.idempotency_keys (
  business_id uuid not null references public.businesses,
  key_hash bytea not null,
  request_hash bytea not null,
  response jsonb,
  created_at timestamptz not null default now(),           -- чистити cron-ом, напр. старші 7 днів
  primary key (business_id, key_hash)
);

create table public.visit_tokens (
  visit_id uuid primary key references public.visits,
  token_hash bytea not null unique
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  at timestamptz not null default clock_timestamp(),
  actor uuid,                                              -- null = гість
  table_name text not null,
  row_id text,
  action text not null,
  old_row jsonb,
  new_row jsonb
);
create index on public.audit_log (business_id, at);

-- ---------- Хто я ------------------------------------------------------
-- Те саме, що auth.uid() у Supabase: claims виставляє PostgREST.
create function internal.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;

create function internal.has_role(p_business uuid, p_roles public.member_role[]) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.memberships m
                 where m.business_id = p_business and m.user_id = internal.uid() and m.role = any (p_roles))
$$;

-- Помічники для RLS. Множини «мої бізнеси» політики читають через (select ...):
-- планувальник рахує їх ОДИН раз на запит, а не на кожен рядок.
create function internal.wide_businesses() returns setof uuid                    -- де я бачу ВСІ записи
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select business_id from public.memberships
  where user_id = internal.uid() and (role in ('owner', 'admin', 'receptionist') or can_see_all)
$$;

create function internal.my_resources() returns setof uuid
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select resource_id from public.memberships where user_id = internal.uid() and resource_id is not null
$$;

create function internal.edits_own_schedule(p_resource uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.memberships where user_id = internal.uid() and resource_id = p_resource and can_edit_schedule)
$$;

create function internal.is_my_session(p_session uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.allocations a join public.memberships m on m.resource_id = a.resource_id
                 where a.class_session_id = p_session and m.user_id = internal.uid())
$$;

create function internal.is_my_visit(p_visit uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select case when p_session is not null then internal.is_my_session(p_session) else exists (
    select from public.visit_items i join public.visit_item_resources x on x.visit_item_id = i.id
    join public.memberships m on m.resource_id = x.resource_id
    where i.visit_id = p_visit and m.user_id = internal.uid()) end
$$;

create function internal.is_my_item(p_item uuid, p_visit uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select exists (select from public.visit_item_resources x join public.memberships m on m.resource_id = x.resource_id
                 where x.visit_item_id = p_item and m.user_id = internal.uid())
      or coalesce((select internal.is_my_session(class_session_id) from public.visits
                   where id = p_visit and class_session_id is not null), false)
$$;

create function internal.sees_client(p_business uuid, p_client uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, internal, pg_temp as $$
  select p_business in (select internal.wide_businesses())
      or exists (select from public.visits v where v.client_id = p_client and internal.is_my_visit(v.id, v.class_session_id))
$$;

-- ---------- Тригери ----------------------------------------------------
create function internal.audit() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
begin
  if o is not distinct from n then return null; end if;
  insert into public.audit_log (business_id, actor, table_name, row_id, action, old_row, new_row)
  values (coalesce(r ->> 'business_id', r ->> 'id')::uuid, internal.uid(), tg_table_name,
          coalesce(r ->> 'id', r ->> 'visit_id', r ->> 'user_id'), tg_op, o, n);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['businesses', 'visits', 'timeoffs', 'class_sessions', 'class_seats', 'resources',
                           'services', 'service_staff', 'working_hours', 'hours_exceptions', 'memberships', 'staff_invites'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                    for each row execute function internal.audit()', t);
  end loop;
end $$;

create function internal.count_seats() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
declare d int := 0; s uuid;
begin
  if tg_op <> 'INSERT' then s := old.session_id; if old.status = 'booked' then d := d - old.seats; end if; end if;
  if tg_op <> 'DELETE' then s := new.session_id; if new.status = 'booked' then d := d + new.seats; end if; end if;
  if d <> 0 then
    update public.class_sessions set seats_taken = seats_taken + d where id = s;
  end if;
  return null;
end $$;
create trigger count_seats after insert or update of status, seats or delete on public.class_seats
  for each row execute function internal.count_seats();

-- Складені ресурси: один рівень, той самий тип, і не можна «зробити складеним»
-- ресурс, на якому вже є майбутні відрізки (інакше вони випали б з перевірок).
create function internal.check_component() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, internal, pg_temp as $$
begin
  perform 1 from public.resources where id in (new.parent_id, new.child_id) order by id for no key update;
  if (select count(distinct kind) from public.resources where id in (new.parent_id, new.child_id)) <> 1
     or exists (select from public.resource_components where parent_id = new.child_id or child_id = new.parent_id)
     or exists (select from public.allocations
                where resource_id = new.parent_id and active and upper(during) > now()) then
    raise exception using message = 'BAD_COMPONENT',
      detail = 'one nesting level, same kind, parent must have no future allocations';
  end if;
  return new;
end $$;
create trigger check_component before insert or update on public.resource_components
  for each row execute function internal.check_component();

-- ---------- RLS --------------------------------------------------------
-- anon не має прав на жодну таблицю: лише функції. Персонал читає СВОЇ бізнеси.
-- Майстер (роль staff) — лише рядки зі своїм resource_id, якщо немає can_see_all.
-- visits / allocations / timeoffs / class_* напряму не пише ніхто: лише функції.
-- Клієнт з акаунтом має ту саму роль authenticated, але без membership політики
-- не віддають йому жодного рядка: свої записи він бачить через my_bookings().
do $$ declare t text; begin
  -- явний перелік: чужих таблиць у public ця міграція не чіпає
  foreach t in array array['businesses', 'users', 'customer_accounts', 'platform_admins', 'online_usage',
      'locations', 'staff_levels', 'resource_pools', 'resources', 'resource_components', 'memberships',
      'services', 'service_segments', 'service_levels', 'service_staff', 'service_resource_requirements',
      'requirement_resources', 'working_hours', 'hours_exceptions', 'clients', 'class_sessions', 'visits',
      'visit_items', 'visit_item_resources', 'timeoffs', 'allocations', 'class_seats', 'idempotency_keys',
      'visit_tokens', 'audit_log', 'staff_invites'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;

  foreach t in array array['locations', 'staff_levels', 'resource_pools', 'resources', 'resource_components',
      'services', 'service_segments', 'service_levels', 'service_staff', 'service_resource_requirements',
      'requirement_resources', 'working_hours', 'hours_exceptions'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy member_read on public.%I for select to authenticated
      using (internal.has_role(business_id, '{owner,admin,receptionist,staff}'))$p$, t);
    execute format($p$create policy admin_write on public.%I for all to authenticated
      using (internal.has_role(business_id, '{owner,admin}'))
      with check (internal.has_role(business_id, '{owner,admin}'))$p$, t);
  end loop;

  foreach t in array array['visits', 'visit_items', 'visit_item_resources', 'allocations', 'timeoffs',
      'class_sessions', 'class_seats'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy wide_read on public.%I for select to authenticated
      using (business_id in (select internal.wide_businesses()))$p$, t);
  end loop;
end $$;
create policy own_read on public.visits for select to authenticated using (internal.is_my_visit(id, class_session_id));
create policy own_read on public.visit_items for select to authenticated using (internal.is_my_item(id, visit_id));
create policy own_read on public.visit_item_resources for select to authenticated using (resource_id in (select internal.my_resources()));
create policy own_read on public.allocations for select to authenticated using (resource_id in (select internal.my_resources()));
create policy own_read on public.timeoffs for select to authenticated using (resource_id in (select internal.my_resources()));
create policy own_read on public.class_seats for select to authenticated using (internal.is_my_session(session_id));
-- розклад занять (без імен клієнтів) бачить увесь персонал: він і так є на вітрині
create policy member_read on public.class_sessions for select to authenticated
  using (internal.has_role(business_id, '{owner,admin,receptionist,staff}'));

-- майстер із can_edit_schedule сам веде СВІЙ графік
create policy own_schedule on public.working_hours for all to authenticated
  using (internal.edits_own_schedule(resource_id)) with check (internal.edits_own_schedule(resource_id));
create policy own_schedule on public.hours_exceptions for all to authenticated
  using (internal.edits_own_schedule(resource_id)) with check (internal.edits_own_schedule(resource_id));

grant select on public.staff_invites to authenticated;
create policy admin_read on public.staff_invites for select to authenticated
  using (internal.has_role(business_id, '{owner,admin}'));

-- status, status_reason, trial_daily_limit власник сам змінити НЕ може (немає в переліку колонок).
grant select on public.businesses to authenticated;
grant update (slug, name, tz, currency, online_enabled, min_notice_min, max_advance_days, cancel_deadline_min,
              contact_required, max_open_per_client)
  on public.businesses to authenticated;
create policy member_read on public.businesses for select to authenticated
  using (internal.has_role(id, '{owner,admin,receptionist,staff}'));
create policy admin_update on public.businesses for update to authenticated
  using (internal.has_role(id, '{owner,admin}')) with check (internal.has_role(id, '{owner,admin}'));

grant select, insert, update on public.users to authenticated;
create policy me on public.users for all to authenticated
  using (id = internal.uid()) with check (id = internal.uid());

grant select, insert, update on public.customer_accounts to authenticated;
create policy me on public.customer_accounts for all to authenticated
  using (id = internal.uid()) with check (id = internal.uid());

grant select, insert, update, delete on public.memberships to authenticated;
create policy read_members on public.memberships for select to authenticated
  using (user_id = internal.uid() or internal.has_role(business_id, '{owner,admin}'));
create policy owner_write on public.memberships for all to authenticated
  using (internal.has_role(business_id, '{owner}')) with check (internal.has_role(business_id, '{owner}'));

-- Телефони клієнтів: майстер бачить лише тих, хто записаний саме до нього.
-- customer_account_id персонал не пише: прив'язка лише через функції.
grant select on public.clients to authenticated;
grant insert (business_id, name, phone, email, staff_notes) on public.clients to authenticated;
grant update (name, phone, email, staff_notes) on public.clients to authenticated;
create policy desk on public.clients for all to authenticated
  using (internal.has_role(business_id, '{owner,admin,receptionist}'))
  with check (internal.has_role(business_id, '{owner,admin,receptionist}'));
create policy own_clients on public.clients for select to authenticated
  using (internal.sees_client(business_id, id));

grant select on public.audit_log to authenticated;
create policy admin_read on public.audit_log for select to authenticated
  using (internal.has_role(business_id, '{owner,admin}'));
-- idempotency_keys, visit_tokens, platform_admins, online_usage: RLS увімкнено,
-- політик і прав немає — через API не бачить ніхто.

grant usage on schema public to anon, authenticated;
-- Дефолтні GRANT-и Supabase роздають anon і послідовності — забираємо й їх.
do $$ declare q text; begin
  for q in select distinct pg_get_serial_sequence(format('public.%I', t.relname), a.attname)
           from pg_class t join pg_attribute a on a.attrelid = t.oid and a.attidentity <> '' and a.attnum > 0
           where t.relnamespace = 'public'::regnamespace and t.relname in
             ('working_hours', 'hours_exceptions', 'allocations', 'class_seats', 'audit_log') loop
    execute format('revoke all on sequence %s from public, anon, authenticated', q);
  end loop;
end $$;
grant usage on schema internal to authenticated, service_role;   -- лише заради політик і CHECK-ів
revoke all on all functions in schema internal from public, anon, authenticated;
