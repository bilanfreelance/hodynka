# Hodynka: контракт між базою, застосунком і вебом

Стек: Preact 10 + hooks (без інших бібліотек), esbuild, чистий CSS. База Supabase, доступ ЛИШЕ через RPC (`POST /rest/v1/rpc/<fn>`), усі відповіді jsonb.
Гроші: цілі гривні. Час: `timestamptz` ISO; для показу беремо `local_start` / `local_end` ("YYYY-MM-DDTHH:MM" у поясі бізнесу), НЕ пояс телефону. weekday 1..7 = Пн..Нд. Хвилини цілі.
Помилка: HTTP 400 `{message:"CODE", details:"..."}`; переклад у `src/shared/api.js` (`errText`).

## Уже є (supabase/migrations/001, 002)
Гостьові: `get_public_business(p_slug)`, `get_free_slots(p_business_id,p_items,p_from,p_to,p_location_id?,p_visit_id?,p_token?)` → [{starts_at,ends_at,local_start,total,staff_ids}], `create_booking(p_business_id,p_client,p_items,p_start,p_idempotency_key,p_location_id?,p_expected_total?,p_comment?)` → visit + manage_token, `get_booking(p_visit_id,p_token)` → visit + change_until, `reschedule_booking(p_visit_id,p_new_start,p_token?,p_expected_version?,p_any_staff?,p_allow_outside_hours?)`, `cancel_booking(p_visit_id,p_token?,p_reason?)` (після дедлайну ставить cancel_requested), `get_invite(p_token)`, `decline_invite(p_token)`.
З входом: `register_customer(p_name,p_phone?,p_email?)`, `my_bookings(p_scope,p_limit?,p_before?)`, `claim_booking(p_manage_token)`, `create_business`, `invite_staff(p_business_id,p_name,p_role?,p_level_id?,p_resource_id?,p_location_id?,p_can_see_all?,p_can_edit_schedule?)` → {token,...}, `accept_invite(p_token)`, `revoke_invite(p_invite_id)`, `staff_create(p_business_id,p_client,p_items,p_start,p_allow_outside_hours?,p_idempotency_key?,p_location_id?,p_staff_notes?)`, `set_visit_status(p_visit_id,p_status)`, `add_timeoff(p_resource_id,p_from,p_to,p_kind?,p_reason?)` → {timeoff_ids,affected_visits}, `remove_timeoff(p_timeoff_id)`, `reassign_booking(p_visit_id,p_from_resource,p_to_resource,p_expected_version?,p_allow_outside_hours?)`.
item = `{service_id, staff_ids?:[uuid], resource_ids?:[uuid], duration_min?}`; без staff_ids = «будь-хто». p_client = `{name,phone,email}` або `{id}`.
visit = `{visit_id,status,starts_at,ends_at,local_start,total,currency,version,client_name,business,slug,location,address,client_comment,items:[{item_id,service_id,service,price,starts_at,ends_at,resources:[{id,kind,name}]}]}`; status: confirmed|waitlisted|cancel_requested|cancelled|completed|no_show.

## Нове (003_app.sql, робить бекенд-агент). Права перевіряє база
- `app_me()` → `{user:{id,name}, businesses:[{id,name,slug,status,role,resource_id,can_see_all,can_edit_schedule}], customer:{name,phone}|null}`
- `start_business(p_name,p_slug,p_sphere,p_owner_name,p_address,p_phone,p_owner_works bool)` → `{business_id}`: create_business + шаблон сфери. Сфери: beauty, medical, fitness, education, auto, repair, rooms, other. Шаблон: 3 рівні (Початківець, Майстер, Топ-майстер; для інших сфер доречні назви або без рівнів), 3–5 типових послуг із цінами й тривалістю, графік, для rooms: зал + погодинна послуга без майстра (1–4 год, прибирання 15 хв). Якщо власник працює: ресурс-майстер з ім'ям власника, привʼязаний до membership, виконує всі послуги.
- `app_config(p_business_id)` → 
```
{business:{id,name,slug,status,sphere,phone,tz,currency,address,location_id,online_enabled,min_notice_min,max_advance_days,cancel_deadline_min,contact_required,max_open_per_client},
 me:{role,resource_id,can_see_all,can_edit_schedule},
 levels:[{id,name}],
 staff:[{id,name,level_id,active,online,service_ids:[],member:{user_id,role,can_see_all,can_edit_schedule}|null}],
 rooms:[{id,name,active,child_ids:[],service_ids:[]}],
 services:[{id,name,active,online,price,per_hour,duration_min,buffer_after_min,step_min,min_duration_min,max_duration_min,needs_staff:bool,levels:{<level_id>:{price,duration_min}},staff:{<staff_id>:{price|null,duration_min|null}},room_ids:[],stay_free,stay_time,stay_alone:bool}],
 hours:{business:Week, resources:{<resource_id>:Week}},   // Week = {"1":[["09:00","13:00"],["14:00","19:00"]],...,"7":[]}; перерва = проміжок; resources лише якщо власний графік
 exceptions:[{id,resource_id|null,date,closed,intervals:[["10:00","15:00"]],note}],
 invites:[{id,name,role,level_id,created_at,expires_at}]}   // лише owner/admin
```
- `app_calendar(p_business_id,p_from date,p_to date)` → `{visits:[visit + {local_end,client_id,client_phone,paid,staff_ids,room_ids,source,staff_notes,created_at}], blocks:[{id,resource_id,kind,local_start,local_end,reason}]}` (майстер без can_see_all бачить лише своє; cancelled НЕ входять, no_show входять)
- `app_visit(p_visit_id)` → те саме для одного + `{visits_count,no_shows,client_notes}`
- `set_visit_paid(p_visit_id,p_paid bool)`; `set_visit_notes(p_visit_id,p_notes)`; `resolve_cancel_request(p_visit_id,p_approve bool)`
- `app_clients(p_business_id,p_query text?,p_sort 'recent'|'name',p_limit,p_offset)` → `[{id,name,phone,email,visits,no_shows,last_local|null,next_local|null}]`; `app_client(p_client_id)` → + `{notes,blocked,history:[visit]}`; `save_client(p_business_id,p_client jsonb{id?,name,phone,email,notes,blocked})` → `{id}`. Заблокований клієнт не може записатися онлайн (код CLIENT_BLOCKED, для гостя показується нейтрально).
- `save_service(p_business_id,p jsonb)` → `{id}`: та сама форма, що в services (id? = оновити), атомарно; `delete_service(p_id)` = архів (active=false).
- `save_level(p_business_id,p jsonb{id?,name})`, `delete_level(p_id)` (якщо не використовується)
- `save_staff(p_business_id,p jsonb{id?,name,level_id,active,online,service_ids})` → `{id}`; `set_member_access(p_business_id,p_user_id,p_role,p_can_see_all,p_can_edit_schedule)`; `remove_member(p_business_id,p_user_id)`
- `save_room(p_business_id,p jsonb{id?,name,active,service_ids,parts:[names]?})` → `{id}` (parts створює частини залу)
- `save_hours(p_business_id,p_resource_id uuid|null,p_week jsonb|null)` (null week для ресурсу = повернути до графіка бізнесу) ; `save_exception(p_business_id,p jsonb{resource_id|null,date,closed,intervals,note})`; `delete_exception(p_id)`. Обидві повертають `{conflicts:[{visit_id,local_start,client_name}]}`: майбутні записи поза новим графіком (нічого не скасовуємо).
- `save_business(p_business_id,p jsonb)` → часткове оновлення полів business (name, slug, phone, address, правила)
- `news_token()` → `{token}`; `get_news(p_token,p_since timestamptz)` (гостьова, без телефонів) → `{now, items:[{kind:'new'|'cancelled'|'cancel_request'|'moved',client_name,service,local_start,business,visit_id,at}]}`; `revoke_news_token(p_token)`
- `delete_my_account()`: видаляє вхід користувача, його бізнес із єдиним власником призупиняється і знеособлюється.
- `get_public_business` розширити: `phone`, `sphere`, `min_notice_min`, `cancel_deadline_min`, `address`, `hours` (Week), у services: `levels` і ціна «від» (`price_from`), `staff` з levels.

## Папки (кожен агент пише лише у своїй)
src/shared (головний), src/app (застосунок бізнесу), src/web (клієнт), supabase + dev (бекенд), android (головний).
`npm run dev` піднімає справжній PostgreSQL з усіма міграціями й сервер, що поводиться як Supabase: http://127.0.0.1:54321 (RPC + auth; код входу завжди 123456), статику dist на http://127.0.0.1:5173. `npm run build` збирає.

## Міст Android (`native`, готовий; у вебі null)
`share(JSON.stringify({title,text,url}))`, `copy(text)` (navigator.clipboard.writeText уже веде сюди), `openUrl(url)` (https, tel:, sms:, mailto:; звичайні посилання <a href="tel:"> теж працюють), `setBars(dark)`, `setNews(token)` ('' вимикає), `notificationsAllowed()` → boolean, `askNotifications()` → відповідь у `window.__notify(bool)`, `openNotificationSettings()`.
Глибокі посилання приходять у `window.__open(url)`: `hodynka://auth?code=…|error=…`, `hodynka://invite/TOKEN`, `hodynka://visit/VISIT_ID` (натиснули сповіщення; якщо запис з іншого бізнесу користувача, перемкнути бізнес або показати зрозуміле повідомлення). «Назад» викликає `window.__back()`. Відступи екрана: `--top`, `--bot` (ставить застосунок). Сповіщення: фонова перевірка раз на ~15 хв через `get_news`; на недійсний токен база має кидати `NEWS_TOKEN_INVALID` (P0001).

## Версія 1.1 (010_base.sql … 015)
Розділ «Бізнес» (`biz/hub.jsx`) веде на екрани можливостей: `src/app/{stats,money,passes,reviews,waitlist,lapsed,prepay}/index.jsx`, кожен віддає `SCREENS`. Сповіщення й підказки: `internal.tell(...)` + `go` = назва екрана.
Гроші візиту: `total` = платить клієнт за цей візит; повна вартість = `total + discount + covered`; `prepaid` = частина `total`, вже внесена онлайн; `pay_until` не null = чекаємо на передоплату.
`app_config.business`: + `waitlist_on, reviews_on, digest_on, return_days, prepay_on, prepay_percent`. `save_business` приймає `waitlist_on, reviews_on, digest_on, return_days` (не `prepay_on`).
`get_public_business`: + `waitlist, prepay_percent (null = вимкнено), reviews`. `create_booking.p_client.promo = true` = згода на пропозиції (лише разом із поштою).
visit: + `discount, covered, prepaid, pay_until, review`; `app_visit`: + `client_discount, passes`; `app_client`: + `promo, discount_pct, passes`.
`get_news(p_token, p_since, p_more)`: p_more додає `{kind:'info', visit_id:'e…', icon, title, body, go, business_id}`.
Доходи й витрати, зарплата: лише власник (`need_role '{owner}'`), сервер перевіряє сам.

### 011: аналітика й гроші
Дохід усюди однаковий (`internal.income`): візити, що відбулися (`completed` або час `confirmed`/`cancel_requested` минув) → `total` у день початку; продані `passes` без `cancelled_at` → `price` у день продажу; `prepaid` тих, хто не прийшов. `covered` удруге не рахуємо.
- `app_stats(p_business_id, p_unit 'day'|'week'|'month', p_date?)`, власник і адміністратор → `{unit,from,to,today,partial,revenue,prev,prev_from,visits,avg,new_clients,no_shows,cancelled,passes,bars:{<година|день від 0>:сума},services:[{id,name,count,sum}],staff:[{id,name,photo,active,busy_min,work_min,percent|null}],heat:[[wd,h,n]],best:{wd,h,n}|null,any}`. Поки період триває, `prev` охоплює таку саму частину попереднього.
- Лише власник (інакше `FORBIDDEN`): `app_money(p_business_id, p_month?)` → `{month,current,today,revenue,expenses,pay,profit,income:{visits,passes,kept},history:[6 місяців],list:[{id,amount,category,note,monthly,from,until,date}],staff:[{id,name,photo,active,ruled,visits,base,percent,rate,rule_from,share,fixed,bonus,fine,due,paid,left,next,now,plan,entries}]}`;
  `save_expense(p_business_id, p{amount,category,note,date,monthly,new_id?} | {id,month,scope:'month'|'on',…})`, `delete_expense(p_business_id,p_id,p_month?,p_scope? 'month'|'on'|'after')`, `save_pay_rule(p_resource_id,p{percent,fixed,month})` (місяць: цей або наступний), `add_pay_entry(p_resource_id,p{kind:'bonus'|'fine'|'payout',amount,month,date,note,new_id?})`, `delete_pay_entry(p_business_id,p_id)`.
  Категорії: rent, materials, ads, utilities, taxes, other. На цих таблицях немає аудиту навмисно: журнал бачить адміністратор.
- `internal.tick_digest()`: підсумок тижня, понеділок від 9:00 (запасний час: до 21:00 вівторка), раз на тиждень, лише власнику.

### 012: лист очікування і «Час повернутися»
- Гість: `join_waitlist(p_business_id, p_client, p_items, p_from, p_to, p_part 'any'|'morning'|'day'|'evening')`, `get_wait/leave_waitlist(p_token)` (`#w=`), `get_promo/stop_promo(p_token)` (`#u=`, відписка).
- Власник, адміністратор, рецепція: `app_waitlist(p_business_id)`, `wait_hint(p_business_id)`, `save_wait(p_business_id, p)`, `remove_wait(p_id, p_back?)`, `app_lapsed(p_business_id, p_muted?, p_limit?, p_offset?)`, `lapsed_count`, `lapsed_invite(p_business_id, p_client_id?)` (без клієнта: усім, хто погодився), `lapsed_stop`, `lapsed_mark(p_client_id, 'sms'|'undo'|'mute'|'unmute')`.
- Власник і адміністратор: `save_return_text(p_business_id, p_text)`.

### 013: абонементи, сертифікати, знижки
- Власник і адміністратор: `save_pass_type(p_business_id, p)`.
- Рецепція теж: `sell_pass(p_business_id, p)`, `cancel_pass(p_pass_id, p_cancel?)`, `app_passes(p_business_id, p_kind, p_done?, p_query?, p_limit?, p_offset?)`, `app_pass(p_pass_id)`, `use_pass(p_visit_id, p_pass_id? | p_code?, p_item_id?)`, `return_pass(p_visit_id, p_use_id)`, `set_visit_discount(p_visit_id, p_percent? | p_amount?)`, `set_client_discount(p_client_id, p_percent)`.
- Гість: `get_visit_money(p_visit_id, p_token?)`. `app_visit.passes` = `{rate,uses,fit,no}`. `total` = скільки платить клієнт; повна вартість = `total + discount + covered`.

### 014: відгуки
- Гість: `leave_review(p_visit_id, p_token, p_stars, p_text?)`. Команда: `app_reviews(p_business_id, p_filter 'all'|'offer'|'low'|'shown', p_limit?, p_offset?)`. Власник і адміністратор: `set_review(p_visit_id, p_rev, p{shown?,reply?})`.

### 015: передоплата WayForPay
- Гість: `prepay_state/prepay_form/prepay_drop(p_visit_id, p_token?)`. Поки не сплачено, запис тримає `pay_until`.
- Лише власник: `prepay_settings`, `prepay_connect(p_business_id, p_merchant, p_secret)`, `prepay_disconnect`, `prepay_set(p_business_id, p_on?, p_percent?)`. Ключ магазину назад не віддаємо, лише останні чотири знаки.
- Команда: `prepay_visit(p_visit_id)`, рецепція й вище: `prepay_waive(p_visit_id)`, `prepay_return(p_id, p_what)`.
- `prepay_callback(p_body)` лише для service_role: функція `pay` (JWT вимкнено) передає тіло як є, підпис і суму перевіряє база. Адреси в `internal.prepay_site`.

### 016: сповіщення в браузері та на iPhone
- `push_key()` → відкритий ключ. `set_push(p_token, p_push)` приймає токен FCM або адресу `https://` лише відомих служб сповіщень.
- `notify_vapid(p_key, p)` лише для service_role. Ключі створює функція `notify` під час першого запуску, вони лежать в `internal.web_push`. Сигнал порожній: дані `sw.js` бере з `get_news`.

# Версія 2.0

## Як додавати своє (017_hub)
Великі функції (`app_config`, `get_public_business`, `save_business`, `visit_json`, `staff_visits`, `create_booking`) більше НЕ переписуємо. Кожна можливість замінює лише свої заглушки `internal.cfg_X(business, is_admin)`, `pub_X(business)`, `vis_X(visit)`, `save_X(business, p)` (X = `stay`, `extra`, `cash`) і за потреби створює `internal.tick_X()`: її раз на хвилину-дві викличе `notify_tick`. `cfg_X` потрапляє в `app_config.business`, `pub_X` на верхній рівень `get_public_business`, `vis_X` у кожен візит (якщо немає чого додати, повертає `'{}'`: на 3000 візитів календар має лишатися швидшим за 150 мс). `internal.after_booking(r, p_client)` викликаємо після кожного онлайн-бронювання.
Екран: `Screen` з `back` (стрілка) або `close` (хрестик) має шапку `Bar`: одна висота й одне місце всюди. Власних рядків «назад» не робимо.

## Оренда (018_stay)
**Місце** (`public.units`) = ресурс `kind='room'` + послуга, яку створює сама база. Зайнятість тримає той самий `allocations_no_overlap`, а бронювання це звичайний візит: скасування (`cancel_booking`), листи, передоплата, знижки, гроші й аналітика працюють самі. Місць скільки завгодно, поруч зі звичайними послугами й майстрами.
**Інтерфейс мусить сам прибрати місця зі старих списків:** `services` без тих, чий `id` є серед `units[].service_id`; `rooms` без тих, чий `id` серед `units[].resource_id`. Старі `save_service`, `save_room` і `delete_service` на них відповідають `USE_UNIT`.
kind: cabin flat bed bunk dome tent (night) · sauna tub gazebo pool (hour) · other (сам обирає `by`). Назви іконок у `icons.js` ті самі. `by` після створення не змінюється.
```
unit = {id, service_id, kind, by:'night'|'hour', name, note, guests, guests_in, extra_guest, price, price_weekend|null, cleaning, deposit,
  min_nights, min_nights_weekend|null, min_hours, max_hours, gap_min, check_in "14:00", check_out "11:00", cancel_hours|null (null = як у закладу),
  amenities:[net parking pot flame grill snow tv shower washer view pool tree], rules:{pets,smoking,kids,party: bool, quiet:"22:00"|null},
  photos:[≤5], link, map:{x,y 0..100}|null, sort,   // лише команда: resource_id, hidden, arrival, door_code, wifi_name, wifi_pass, dirty }
season = {id,name,from,to (останній день включно),unit_ids:[] (порожньо = усі),price|null,percent|null (-90..500),min_nights|null}   // price і percent разом не можна
addon  = {id,name,icon,price,per:'once'|'night'|'guest'|'guest_night',max_qty,unit_ids:[],active}
package= {id,name,text,unit_ids:[],min_nights,addon_ids:[],hour_unit_id|null,hours|null,price,active}
stay   = {unit_id,unit,kind,from,to,nights,guests,kids,check_in,check_out,lines:[line],deposit,deposit_state:'none'|'held'|'returned'|'kept',state:'booked'|'in'|'out',late_out|null,
  addons:[{id,qty}],package_id|null,hours:[{unit_id,unit,start,duration_min,local_start,local_end}]}   // поле stay є в кожному візиті-проживанні
line   = {t,n,price|null,sum,kind:'night'|'weekend'|'season'|'guest'|'clean'|'package'|'included'|'addon'|'hour'|'late'}   // «t: n × price = sum»; included = входить у пакет, sum 0
```
Гість: `stay_search(p_business_id,p_from,p_to,p_guests)`, `stay_days(p_business_id,p_unit_id,p_from,p_to)`, `stay_quote(p_business_id,p)`, `create_stay(p_business_id,p_client,p,p_idempotency_key,p_expected_total,p_comment)`; погодинне місце окремо бронюється звичайним `create_booking` із `service_id`.
`p = {unit_id,from,to,guests,kids,addons:[{id,qty}],package_id,hours:[{unit_id,start,duration_min}],agree:true}`. Заставу до `total` не додаємо, показуємо окремо.
Команда: `app_stays(p_business_id,p_from,p_to)`, `save_unit`, `save_season`, `save_addon`, `save_package`, `delete_*`, `staff_stay`, `stay_change`, `stay_state`, `unit_clean`, `block_unit`.
**Карта території** (необовʼязкова, у кожного бізнесу своя): `business.territory = {on, photo|null, items:[{k,x,y,s,r}]}` (для `river` і `path` замість цього `{k, pts:[[x,y],…]}`, 2..60 точок: лінія, намальована пальцем, застосунок сам її згладжує), k: `lake river path trees parking bridge fire gate`, x,y 0..100 (відсотки поля), s масштаб .5..2.5, r кут. Тло: чисте поле в нашому стилі, на яке власник кладе своє, або фото чи план. Місця стоять за `unit.map`; без карти гість бачить звичайний список. Це не те саме, що карта розташування з адресою (019). Зберігає `save_business({territory})`, `null` прибирає; зайві поля, понад 200 елементів чи значення поза межами = `BAD_INPUT`. Малює `<Territory>` з src/shared/territory.jsx, однаково у власника й гостя.

**Екрани власника** (`src/app/stay/`): `places` (список, порядок), `place` (`{id}` змінити, `{from}` створити схоже, без нічого спершу вибір виду), `seasons/season`, `addons/addon`, `packages/package`. Вхід: розділ «Місця для оренди» в `biz/hub.jsx`.
- `store.jsx` після кожного завантаження налаштувань викликає `tidy(cfg)` (`stay/tidy.js`): у `cfg.services` і `cfg.rooms` послуг і кімнат місць уже немає ніде. Повні списки лежать у `cfg.all.{services,rooms}` (потрібні там, де за id шукають назву чи карту). `onlyRent(cfg)`: у закладі лише оренда, порожніх розділів про майстрів не показуємо.
- `cfg_stay` віддає ще `units_gone:[{service_id,resource_id,name,kind}]`: видалені місця, щоб їхні послуги не лишалися в архіві старих списків.
- `order_units(p_business_id,p_ids)`: порядок місць для власника й гостей. `start_business(…, p_units: [])` = оренда, місця додам пізніше.
- Назви однакових місць нумерує база: «Сосна 2», «Сосна 3»; після видалення номер не повторюється.
- `biz/switch.jsx`: `BizCard` (угорі «Бізнесу»: який відкрито, перемкнути, додати ще), `BizList` (список у налаштуваннях).

## Вигляд розділу «Бізнес» (2.0)
Бази не чіпає. `Screen class="ln"` (або `b-scr` на екранах із вкладками) дає контур усім карткам, чипам і кнопкам «гортати» на світлому тлі. `AddBtn` у шапці екрана акцентна, `AddBtn soft` біля підзаголовка лілова. У «Послугах» кольорова мітка показує тривалість. Назви: «Робота з клієнтами», «Усе для запису», «Хто давно не був» (екран `lapsed`), «Підсумок» у «Грошах» однаковий для плюса й мінуса.
Строк у `lapsed`: `MIN`/`MAX` повторюють межі `businesses.return_days` (7..365); якщо міняти, то в обох місцях.
## Розкладка для компʼютера (від 1100 px)

- `store.jsx`: `useApp().wide` каже, що екран широкий. `stack` спільний для всіх ширин, тому зміна ширини вікна нічого не скидає. Екрани з `PANEL` (`visit`, `new`, `client`) на компʼютері відкриваються в панелі поруч із головним, решта займає головне місце. `nav(назва)`: перехід із бічного меню, незбережену форму (`useGuard`) спершу перепитує.
- `desk.jsx`: бічне меню `Side` і `Desk`, що розкладає стос на головний екран і панелі. Кожен екран отримує свої `cur` і `go`, тож екранам не треба знати, де вони намальовані. `shown.visit` і `shown.client`: що зараз відкрито в панелі.
- Пункт меню додається в `NAV` (`frame.jsx`), він одразу є і на телефоні, і на компʼютері.
- `desk.css`: усе під `.desk`. Екран має клас `.p-назва`, його вміст лежить у `.scr-c` (на телефоні `display:contents`). Дві колонки: додай назву екрана до списків наприкінці файла, друга колонка починається з указаного за рахунком `.b-sec`.
- Календар: `day/wide.jsx` (тиждень і місяць), спільна шапка `Head` у `day/calendar.jsx`. Види перелічує `viewsOf(cfg)`, компоненти лежать у `V`: `({ s, set })`, шапку малює `Head`. Вид `places` (сітка місць) стоїть першим, коли в закладі є подобові місця.
- Адреса на компʼютері показує поточний екран: `?go=calendar&d=2026-12-28&v=week`, `?go=client&id=…`, `?visit=…`, для кількох бізнесів ще `b=`. Ці ж посилання працюють і на телефоні.
**Де що лежить.** `app_config.business`: `units, seasons, addons, packages, territory` (ключів немає, якщо в закладу немає місць). `get_public_business`: `units` (без схованих і без полів команди), `addons, packages, territory|null` (так само лише коли є видимі місця). Погодинні місця є й у публічних `services`.

**Як рахується ціна.** `guests` = усі люди разом із дітьми, `kids` = скільки з них дітей. Вихідні за ніч: ночі на суботу й на неділю (пт, сб); за годину: сб, нд. Сезон для окремих місць головніший за загальний, коротший за довший. `extra_guest`: за кожного понад `guests_in` за кожну ніч (для `by:'hour'` завжди 0). Мінімум ночей: з сезону, інакше з вихідних (якщо є така ніч), інакше звичайний. `package.price` це доплата до проживання; усередині його `addon_ids` і `hours` годин у `hour_unit_id` (час гість обирає через `p.hours`; не обрав, то домовляється із закладом). Погодинне місце: ціна × години + `cleaning`; та сама сума у `get_free_slots` і `create_booking`. Застава `deposit` у `total` не входить, показуємо окремо. Завдаток = звичайна передоплата закладу. Умови бронювання зафіксовано: нова ціна місця його вже не змінює.

**Гість** (`p = {unit_id,from,to,guests,kids,addons:[{id,qty}],package_id,hours:[{unit_id,start,duration_min}],agree:true}`; `start` = `"2026-08-01T18:00"` за часом закладу або ISO з поясом)
- `stay_search(p_business_id,p_from,p_to,p_guests=1)` → `{from,to,nights,guests,currency,units:[{unit_id,free,why,hint,near:[{from,to,total}],total,lines,deposit,min_nights,check_in,check_out,cancel_until,prepay,warn,package_min_left}]}`: лише місця за ніч, повна ціна одразу. `near`: до двох найближчих вільних дат (до й після), коли обрані не підходять. Для проживання понад 60 ночей `near` порожній.
- `stay_days(p_business_id,p_unit_id,p_from,p_to,p_visit_id?,p_token?)` → `{unit_id,check_in,check_out,days:[{d,price,kind,season,min,free}]}`; рядок = ніч, що починається цього дня. Виїхати можна й у день, коли `free:false`. До 400 днів.
- `stay_quote(p_business_id,p)` → `{ok,why,hint,warn,near,unit_id,from,to,nights,guests,kids,check_in,check_out,late_out,min_nights,lines,total,currency,deposit,cancel_until,prepay:{percent,amount}|null,package_min_left}`. Що гість може виправити, приходить у `why` разом із ціною: `DATES_TAKEN MIN_NIGHTS TOO_MANY_GUESTS KIDS_NOT_ALLOWED TOO_SOON TOO_FAR PACKAGE_NIGHTS OUTSIDE_STAY SLOT_TAKEN OUTSIDE_HOURS`; решта (`BAD_INPUT`, `UNKNOWN_UNIT`, `ADDON_UNFIT`, `PACKAGE_UNFIT`, `BAD_DURATION`) помилкою. Щоб показати ціну зміни: додай `p.visit_id` і `p.token`, решта полів лише ті, що змінюються.
- `create_stay(p_business_id,p_client,p,p_idempotency_key,p_expected_total?,p_comment?)` → візит, як у `create_booking`. Ті самі коди помилками, плюс `AGREE_REQUIRED`, `PRICE_CHANGED`. Окреме погодинне місце бронюється звичайним `create_booking` із його `service_id` і `duration_min`.
- `stay_change(p_visit_id,p,p_token?,p_expected_version?,p_expected_total?)`: у `p` лише те, що змінюється. Гість: до межі скасування. Спільна з командою; лише команді доступні `late_out:"15:00"`, `late_fee`. Коди: `TOO_LATE WAITS_PREPAY VISIT_PAID PREPAID_MORE WRONG_STATUS VERSION_CONFLICT`. `reschedule_booking`, `reassign_booking`, `swap_visits` для проживання відповідають `USE_STAY_CHANGE`.
- `stay_info(p_visit_id,p_token?)` → `{valid,places:[{unit_id,unit,kind,link,arrival,open,codes,codes_from,door_code,wifi_name,wifi_pass}]}`. **Єдине місце, де гість бачить дорогу й коди**, також для окремого запису в сауну. `arrival`: щойно бронювання дійсне (не скасоване, не чекає на передоплату). Код і Wi-Fi: за 24 години до заїзду й до виїзду (`open:true`); раніше `null`, а `codes:true` і `codes_from` кажуть, коли зʼявляться. У листах і відповідях про візит їх немає.

**Команда** (власник, адміністратор, стійка; прибиральник = роль `staff`)
- `app_stays(p_business_id,p_from,p_to)` (до 100 днів) → `{today, stays:[візит, як у app_calendar, зі stay], blocks:[{id,unit_id,local_start,local_end,reason}], hours:[{visit_id,unit_id,local_start,local_end,client_name,stay:bool}], clean:[{unit_id,unit,kind,state:'dirty'|'today',free_at,next_at,next_guests,next_kids}], cleaned:[{unit_id,at,by}]}`. `clean` і `cleaned` завжди про сьогодні. Хто бачить лише своє, дістає `stays` як `{visit_id,status,local_start,local_end,stay}` без імен і грошей.
- `app_calendar`: ночей і їхніх блокувань тут більше немає; сауна, заброньована разом із ночами, приходить у `blocks` як `{kind:'stay',visit_id,…}` (зняти не можна, відкриває візит).
- `staff_stay(p_business_id,p_client,p,p_idempotency_key?,p_expected_total?,p_staff_notes?)`: мінімум ночей, гостей і час можна порушити (`warn` у `stay_quote`), зайняті дати ні.
- `stay_state(p_visit_id,{state?,deposit_state?})`; `out` = у список на прибирання. Минув час виїзду, а ніхто не натиснув: база закриває сама. `in` знімає з місця позначку «прибрати»: якщо гості вже всередині, прибирати нема чого.
- `unit_clean(p_unit_id,p_clean=true)`: будь-хто з команди. `block_unit(p_unit_id,p_from,p_to,p_reason?)` → `{timeoff_ids,affected_visits}`: за ніч ночі `[from,to)`, за годину дні включно або `"2026-08-01T10:00"`; зняти `remove_timeoff`.
- Власник і адміністратор: `save_unit | save_season | save_addon | save_package (p_business_id,p)` → `{id}` (`save_unit` ще `ids`): без `id` створює, чого немає в `p`, те не змінює, `new_id` захищає від подвійного натискання; для нового місця досить `{kind}`, `count` до 100 однакових. `delete_unit | delete_season | delete_addon | delete_package (p_id)`. `delete_unit` відмовить (`UNIT_HAS_STAYS`), поки є майбутні бронювання: сховай через `hidden`.
- `start_business(…, p_units)`: «що у вас є» при реєстрації, `["cabin","sauna"]` або `[{kind,count,…поля unit}]`.
- Фото: місце `<business>/unit-….jpg`, план території `<business>/map-….jpg`, далі як інші фото.
- Синхронізація з Booking і Airbnb: місце лишено (`stays.channel`, `ext_ref`), самої синхронізації немає.
## Оренда в застосунку: сітка, карта, прибирання (src/app/stay)
- Без місць за ніч нічого з цього не видно. `dates.jsx`: спільне (`unitsOf`, `nights`, `hourly`, `useStays(from,to)`, `useQuote`, `DatesField`, `Lines`, `Count`, тексти). `grid.jsx`: вид календаря `places`. `visit.jsx`: проживання всередині звичайного екрана візиту. `today.jsx`: заїзди, виїзди, прибирання на «Сьогодні».
- Екрани: `go('territory')` (карта, лише адміністратор і власник), `go('clean')` (прибирання, уся команда), `go('new', { kind: 'stay', unit_id?, date?, to?, client? })`, `go('new', { kind: 'hour', roomId?, date? })`, `go('new', { kind: 'visit' })`. Без `kind` екран сам питає, що створюємо, якщо видів більше одного.
- Блок календаря з `kind:'stay'` (години в межах проживання) відкриває візит проживання.
- Карта: `save_business({territory})` і `save_unit({id,map})`. Фото має імʼя `map-…`, зайві прибирає сам екран. Незбережене захищає `useGuard`.
- `dev/shot.mjs`: дії `drag` (миша), `touch` (палець), `key`. Точки у пікселях вікна або код, що їх повертає; третій аргумент `hold` не відпускає.

## Додатково (019_extra): Telegram, друзі, сертифікат, посилання на відгуки, точка, підказки
Усе лежить під ключем `extra` в `app_config.business`, `get_public_business` і візиті. Зберігає `save_business(p.extra = {friend_on, friend_percent 1..50, google|null, insta|null, point:{lat,lng}|null})`; знижку для друзів міняє лише власник. Помилки: `BAD_LINK`, `CERT_FORMAT`, `TELEGRAM_OFF`, `NO_REWARD`.
- **Точка** належить адресі: змінили адресу, і точка ховається (`point_old:true`), доки її не поставлять знову. У візит вона потрапляє лише для листів (service_role), решта бере `business.extra.point`. У базі: `internal.point(location)`. Посилання: `routeUrl` із `shared/map.jsx`. Плитки й пошук адреси: `TILES`, `GEOCODE` у `shared/config.js`.
- **Гість**: `my_extra(p_visit_id,p_token)` → `{code,percent,ready,telegram}`, `friend_check(p_business_id,p_code)` → bool, `get_hints(p_business_id,p_mine)` → `{with,staff,reward}`, `tg_code(p_visit_id,p_token)` → `{url}`. `p_mine` це `["visit.token",…]` з цього пристрою: номер телефону нічого не доводить.
- **`create_booking.p_client`** ще приймає `cert` (код), `friend` (код друга), `me` (як `p_mine`). Відповідь для справжнього й вигаданого сертифіката однакова.
- **Команда**: `visit_extra(p_visit_id)` → `{cert:{code,kind,state,left}|null, friend, reward, desk}`, `friend_use(p_visit_id)` (рецепція й вище). Сертифікат списує звичайний `use_pass`.
- **Бот**: функція `bot` (JWT вимкнено). GET перевіряє секрет `TELEGRAM_BOT_TOKEN`, ставить webhook і вмикає кнопку; POST приймає повідомлення й звіряє `secret_token`. Черга окрема від листів: `tg_take`, `tg_done`, надсилає `notify`. Лише service_role: `bot_ready`, `bot_update`, `tg_take`, `tg_done`. Немає токена, немає кнопки.
- Локально: `dev/telegram.mjs` удає Telegram, `/dev/telegram?start=КОД` натискає Start.
## Оплата й каси (020_cash)
**Спосіб оплати один на бізнес**: `internal.prepay_keys.via` = `wfp` | `mono`. `prepay_settings` (власник): + `via, name, bad` (банк більше не приймає токен), `key_end` це останні чотири знаки. `prepay_state`: + `via, no_page`. `prepay_visit.payments[]`: + `via, refunded`.
- Підключити mono: `mono_connect(p_business_id, p_token)` → `{url, ticket}`, далі застосунок шле форму `ticket=…` на `url` (функція `pay?m=check` питає банк) → `{ok:true}` або `{ok:false, error:'MONO_TOKEN'|'MONO_BANK'}`. Доки банк не підтвердив, працює старе підключення. `prepay_disconnect`, `prepay_set` спільні.
- `prepay_form` для mono віддає `{url: 'pay?m=go', fields:{order}}`: рахунок створює функція `pay`, сума й призначення з бази.
- Функція `pay`: без `m` WayForPay, як і було; `m=go` створити рахунок і відкрити сторінку банку, `m=back` повернення клієнта, `m=hook` вебхук (підпис `X-Sign` на сирому тілі), `m=tick` звірка статусів (ключ `x-pay-key`), `m=check` перевірка токена. JWT вимкнено. `mono_*` лише для service_role, крім `mono_connect`.
- Спільні переходи обох способів: `internal.prepay_apply`. `MONO_API` в оточенні функції лише для розробки.

**Каси** `cash` (готівка) | `card` (картка), null = «не вказано». Залишок не зберігаємо, а рахуємо із записів (`internal.till_moves`), тому виправлення минулого його виправляє. Без каси гроші в залишки не входять, онлайн теж.
- `set_visit_paid(p_visit_id, p_paid, p_till?)`; візит має `till`, якщо касу вказано. `save_expense.p.till`, `add_pay_entry.p.till` (лише виплата), `sell_pass.p.till`; немає ключа `till` = каса лишається, як була. `app_money`: + `till` у `list` і `staff[].entries`.
- Лише власник: `app_cash(p_business_id, p_month?, p_till? 'cash'|'card'|'none', p_limit?)` → `{month, current, today, tills:{cash,card:{now,start,end,any,visits,passes,expenses,payouts,put,took,swap}}, list:[{kind,id,till,sum,date,name,note}], more, none:{n,in,out}, online:{got,n,back}, from:{total,cash,card,online,none,unpaid}}`; `from.total` = `app_money.revenue`.
- `save_cash_move(p_business_id, p{kind:'in'|'out'|'swap', till, amount, date, note, new_id|id})`, `delete_cash_move(p_business_id, p_id)`, `set_till(p_business_id, p_kind 'visit'|'expense'|'payout'|'pass', p_id, p_till|null)`.
- `save_expense`, `add_pay_entry`, `sell_pass`, `app_money` тепер обгортки над `internal.expense_core / pay_core / sell_core / app_money_core`: далі змінюй саме `*_core`. Екран: `src/app/cash/`, вибір каси `TillPick`, оплата візиту `VisitPay` (`cash/pick.jsx`).

## Сторінка гостя: оренда (`src/web/stay/`)
- `stay_days(…, p_guests? = 1)`: `p_unit_id null` = календар усього закладу (`free` = вільне хоч одне місце на стільки гостей; `price`, `min` = найменші серед вільних).
- Окрема частина `dist/stay-<відбиток>.js` вантажиться, лише коли `get_public_business.units` не порожній (`stay/load.jsx`: `useStay`, `StayPart`). Спільні модулі вона бере зі сторінки: `build.mjs` сам збирає їх з `import {…}` у `src/web/stay/*.jsx` (модуль `stay:host`, `globalThis.__hdk`). Стилі `stay.css` їдуть усередині. **У docs/ файл `stay-*.js` копіюйте разом зі сторінкою**, старий видаляйте.
- Імпорти в цій теці лише іменовані (`import { a, b } from`), інакше збирання не побачить модуль.
- `book.jsx`: `Flow` має `kit {title, back, pre, lead(s), more(s,on), fee(s), plain}` (місця на години й послуги поруч з орендою), `Contacts` має `stay {p, fail(e), agree}` (кличе `create_stay`) і `rent` (слова «забронювати»). `PayNote` має `stay`.
- Посилання: `?b=<slug>&u=<unit_id>&from=&to=&g=<дорослі>&k=<діти>` веде одразу до місця; `&s=<service_id>` місця на години відкриває вибір часу.
- `stay/visit.jsx` (`StayVisit {Details, Change, Arrival}`) = бронювання в `visit.jsx`. Продовження й пізній виїзд у кінці сторінки: `<StayMore>` з `qr/more.jsx`.
- `usePop` в `index.jsx`: один слухач «Назад» на весь час. Слухач, що чіпляється наново щоразу, губить подію одразу після відповіді бази.
- **Година з пакета, на яку не обрали час:** `stay.pack_left` = `{unit_id,unit,min}` або `null` (візит гостя й команди). На екрані власника це лимонне нагадування, у гостя рядок із кнопкою.
- **Лише погодинне місце (без проживання):** візит має `place` = `{unit_id,kind,cleaning}`; `cleaning` уже входить у суму. Частка прибирання запамʼятовується під час запису (`visit_items.hour_unit`, `hour_fee`, тригер `hour_item`), тож пізніша зміна ціни старі бронювання не міняє. За `stay` або `place` сторінки пишуть «Забронювати», а не «Записатися».
- `cfg.services` і `cfg.rooms` без місць оренди (`tidy.js`). Кому потрібні погодинні місця (`NewVisit only='hour'`, `columns` у календарі), беруть повні списки з `cfg.all`.
- Подвійний дотик: якщо після першого екран змінився, другий у те саме місце за 400 мс не рахується (`ui.jsx`).
- Сповіщення (`Toasts`) саме стає над нижніми кнопками: `.ft`, `.scr-f`, `.nav`, `.bar`. Нова нижня панель з іншим класом? Додайте її в `barTop()` у `ui.jsx`.
## QR у місцях і запити гостей (021)
Адреса за кодом: `BASE#q=КОД` (16 знаків, решітку на сервер не надсилаємо). Коду дверей тут немає взагалі.
**Гість.**
- `qr_open(p_code, p_mine?)` → `{unit:{id,name,kind,by,note,amenities,rules,check_in,check_out,photo}, business:{id,name,slug,phone,cover,logo,address,point}, me:null|{visit_id,here,stay,wifi:{name,pass}|null}, over}`. `p_mine`: `["візит.ключ",…]`, посилання бронювань і пропуски з пристрою. Сторонньому відповідь однакова, чи є зараз гість, чи ні. `wifi` лише поточному гостю саме цього місця. Замінений або вигаданий код: `QR_OLD`.
- `qr_confirm(p_code, p_digits)` → `{ok:true,visit_id,token}` | `{ok:false,left}` | `{ok:false,wait_min}` (не помилка, інакше спроба не записалася б). Межі: 5 невдалих за 15 хвилин і 15 за добу на місце, 30 за добу з мережі. `token` слабший за посилання: відкриває лише `qr_open` і функції нижче, діє до виїзду.
- `stay_more(p_visit_id, p_token?)` → `{visit_id,business_id,via:'link'|'qr',open,currency,online,tz,today,stay:{unit_id,unit,from,to,local_start,local_end,guests,late_out},addons:[{id,name,icon,price,per,times,left,packed}],hours:[{unit_id,service_id,name,kind,price,price_weekend,cleaning,min_hours,max_hours,photo}],extend,days:[{to,n,sum}],late:null|{from,price,options:[{at,sum,free}]},asks:[запит]}`. Імені й суми бронювання немає.
- `more_quote(p_visit_id, p, p_token?)` → `{ok,why,hint,sum,lines,title}`. `p`: `{kind:'addon',id,qty}` | `{kind:'hour',unit_id,start,duration_min}` | `{kind:'extend',to}` | `{kind:'late',at:'15:00'}`.
- `more_ask(p_visit_id, p, p_key:uuid, p_token?, p_expected?)` → як `stay_more`. Послуга й сауна додаються одразу, `extend` і `late` чекають відповіді. `more_cancel(p_visit_id, p_id, p_token?)`: лише `extend` і `late`, поки не відповіли.
- Запит: `{id,kind,state:'new'|'yes'|'no'|'gone',title,sum,lines,want,why,note,at,answered}`. `gone` рахуємо під час читання: дати вже забронювали (`DATES_TAKEN`) або умови змінилися (`CHANGED`).

**Команда.** `app_asks(p_business_id, p_visit_id?)` (рецепція+): запит + `{visit_id,client_name,phone,unit,unit_kind,local_end,via,currency,live,reach:'mail'|'telegram'|null}`. `ask_answer(p_id, p_yes, p_note?)` → `{ok,state,why}`; повтор нічого не змінює; `no` для послуги прибирає її разом із сумою. Власник і адміністратор: `app_qr(p_business_id)` → `{rules:{extend_on,late_price,late_until},codes:[{unit_id,code,made,late_own,late_price,late_until}]}`, `qr_renew(p_unit_id, p_code)`, `save_stay_rules(p_business_id, {extend_on?,late_price?,late_until?,unit_id?,late_own?})`. `late_price`: за кожну годину, `null` = не пропонуємо.

**Дати, поки власник думає,** не тримаємо: під час «так» база перевіряє ще раз під блокуванням. Ціна з запиту зберігається.
**Гроші.** Якщо сума зросла після оплати на місці, взяте лишається у своїй касі: у візиті `taken` (уже взято на місці раніше) і `settled` (решту теж оплачено). До сплати = `total − prepaid − taken`. Поля бувають і в звичайних записів (календар): коли онлайн-частину повернули після оплати на місці, готівка лишається в `taken`, а повернуте знову до сплати. Оплата на місці знімає очікування передоплати; якщо потім дійде й онлайн-оплата, у `prepay_settings.due` буде `why:'double'`. `set_visit_paid(false)` знімає останню оплату, наступний раз решту. У `app_cash.list` це `kind:'part'` з `visit_id`; `set_till` приймає `'part'`.
**Гроші.** Якщо сума зросла після оплати на місці, взяте лишається у своїй касі: у візиті `taken` (уже взято на місці раніше) і `settled` (решту теж оплачено). До сплати = `total − prepaid − taken`. `set_visit_paid(false)` знімає останню оплату, наступний раз решту. У `app_cash.list` це `kind:'part'` з `visit_id`; `set_till` приймає `'part'`.
**Пакет у замовленнях.** Те, що вже входить у пакет, вдруге не продаємо: `addons[].packed` (скільки з пакета), `left` це враховує, більше дає `ADDON_MAX`. `stay_more.pack_left` як у `stay.pack_left` нижче; перша година з пакета коштує 0.
**Нові помилки:** QR_OLD, QR_SESSION, ADDON_MAX, EXTEND_OFF, LATE_OFF, TOO_MANY_ORDERS, ASK_DONE.
**Компонент:** `<StayMore id token changed />` з `src/web/qr/more.jsx`; `token` порожній, якщо гість увійшов у кабінет.

# Версія 2.1

## Оренда подобово й погодинно (023_rent)
- `units[]` у налаштуваннях: один обʼєкт = один ресурс. Якщо він здається і на ночі, і на години, це два рядки з однаковим `resource_id` і взаємним `pair`; накласти їх неможливо. `week` свої години обʼєкта (також через північ), null = як у закладу.
- `businesses.setup` перші кроки нового закладу (null = пройдено), `daily_limit` денна межа онлайн-записів (null = без межі).
- `visit_yes(p_visit_id, p_token)` «Так, буду» з листа (`#v=<id>.<token>&y=1`); у календарі візит має `yes: true`. Перенесення часу позначку знімає.
- `app_visit` віддає `manage`: посилання клієнта для готового SMS (`visitUrl` у shared/config.js).

## Групові заняття, курси, змінний графік, кілька людей (024_class)
- Послуга з `is_class`, `seats`, `min_people`; розклад `save_class_plan(p_business_id, {service_id, kind: weekly|once|course, days: [{d,t}], from, until?, lessons?, price?, name?, capacity?, staff_id?, room_id?, dry?})`. `dry` лише показує накладки.
- `class_change(p_session_id, p, p_scope one|next)`, `class_cancel`, `app_class`, `app_calendar.classes[]`. Гість: `book_class_seat` (`waitlist` = черга), `book_course` (одна оплата за все, пізніше приєднання дешевше), `class_move`.
- `save_cycle(p_business_id, p_resource_id, {from, days: [[["09:00","21:00"]], [], …]} | null)`; у налаштуваннях `business.cycles`.
- Кілька людей: один запис, у кожного своя послуга, `parallel: true` = одночасно. `visit_drop_item` прибирає одну людину.

## Захист, заробіток, перетягування (025_guard2)
- `human_task(p_business_id)` → `{t, bits}`; розвʼязок у `p_client.human` (src/web/human.js). Перевірка діє лише для запитів ззовні (є адреса мережі).
- Хвиля записів: `business.flood`, `app_flood`, `flood_cancel`, `flood_ok`; поки вона триває, сторінка просить код із пошти.
- `my_pay` майстер бачить лише свій заробіток. `visit_drag(p_visit_id, p_new_start, p_from, p_to, p_expected_version, p_allow_outside_hours)` новий час і майстер одним кроком.
- `p_client.lang = 'en'` → `internal.mail.lang` → листи англійською.

## Карта й спільні обʼєкти (026_map)
- Обʼєкт (`save_unit`, `business.units`): `shared` (багато людей одночасно), `crowd` (null = без обмежень), `loungers`, `lounger_price`, `ticket` (`hour` | `day`, ціна з людини), `access` (`all` | `stay` лише для гостей | `free` без запису), `for_units`, `guest_free`, `stay_price` і `day_price` (за годину й за добу для тих, хто проживає; null = як `price` / за добу не беруть), `tags`. Помилки: `BEDS_TAKEN`, `UNIT_UNFIT`, `TOO_MANY_GUESTS`.
- `create_booking`, `staff_create`, `get_free_slots`: у елементі ще `people`, `beds`; `in_stay: true` = година разом із проживанням. Квиток на день не має `duration_min` і бронюється один.
- `order_units(p_business_id, p_ids)`: порожній список повертає порядок за видом. `unit_ahead(p_id)`: скільки майбутніх бронювань тримають обʼєкт.
- `stay_now(p_business_id)` → `{free: {unit_id: коли звільниться}}`. `app_stays` ще повертає `gaps` (прибирання). `unit_clean` звільняє решту часу на прибирання.
- `join_stay_wait(p_business_id, p)`: лист, коли дати звільняться; скасувати: `leave_waitlist`.
- Територія: `on, live, photo, items, osm, name, more[]` (ще до 5 карт); місце обʼєкта `map: {x, y, m}`.
- Заїзд сьогодні можна бронювати до 21:00 мінус `min_notice_min`, якщо заклад просить попередити менше ніж за 12 годин.

## Друга мова сторінки запису
`src/web/lang.js` підставляє англійський текст перед показом за словником `src/web/en.json` (окремий файл `en-<відбиток>.js`, вантажиться лише для English). Новий український рядок треба додати в en.json, інакше він лишиться українським. Для тексту, який написав заклад чи клієнт, став `translate="no"`.

## Міст Android
`pickContact()` відкриває телефонну книгу, відповідь у `window.__contact({name, phone} | null)`. Дозволів не потребує.

## 2.4: послуги й ціни для тих, хто проживає
- Послуга (`save_service`, `config.services`): `stay_free` (входить у ціну проживання), `stay_time` (гість обирає час у дні проживання; інакше домовляються на місці), `stay_alone` (у закладі з житлом можна записатися й без проживання). Для занять (`is_class`) усі три завжди false. У закладі без житла не діють.
- Проживання (`stay_quote`, `book_stay`, `staff_stay`, `stay_change`): `services: [{id, qty} | {id, start}]`, до 20. `start` у місцевому часі закладу або ISO. Рядки ціни: `{t, svc, n, price, sum, kind: 'service' | 'included', at?, staff?}`; погодинні рядки мають ще `unit` і `whole`.
- Погодинних рядків в одному проживанні до 40.
- Записатися на послугу без `stay_alone` окремо від проживання не можна: `UNKNOWN_SERVICE`.

## 2.5: прибирання, англійська, запит на сьогодні (030_team)
- Роль `cleaner` («Прибирання»): `app_config` віддає їй лише житло без цін, телефонів і грошей; каса, клієнти й бронювання відповідають `FORBIDDEN`. Екрани: Сьогодні, прибирання, новини, налаштування.
- `unit_clean(p_unit_id, p_clean)`: прибрано або повернути. `news_clean`: те саме кнопкою «Прибрано» просто в сповіщенні (телефон і браузер).
- «Хто прибирає?» (`clean_by`: `me` / `staff` / `both`) вирішує, кому приходить «Треба прибрати». Дзвіночок власника завжди показує все.
- Мова: `src/app/lang.js` і `src/shared/tr.js` перекладають готовий екран за словниками `src/app/en.json` і `src/web/en.json`; те, що ввів власник, не перекладається. Словник виходить окремим файлом `en-<хеш>.js` і вантажиться лише для англійської. Неперекладені рядки: `node dev/strings.mjs app|web -f`.
- Чан, привʼязаний до будиночка, не бронюється окремо: лише разом із проживанням.
- Заїзд сьогодні: гість каже, о котрій приїде; власник задає, до котрої години приймає бронювання на сьогодні.

## 2.6: платежі списком, догляд, копії (031_polish)
- `add_payment(p_visit_id, p_amount, p_till, p_due?)`: частина суми, решта або повернення (мінус). `visit.pays` список усіх платежів, `visit.taken` скільки отримано. Оплачене бронювання можна змінювати: доплату чи повернення база рахує сама.
- `save_more(p_business_id, {common, checklist, card})`: `common` зручності, одні на всіх; `checklist` що перевірити під час прибирання; `card` завдаток переказом (лише власник). Публічна сторінка бачить тільки `more.card.percent`; номер віддає `stay_info` тому, хто забронював, доки нічого не сплачено.
- `app_care`, `save_snag`, `save_care`, `guest_snag`: поломки й нагадування про догляд. `guest_snag` працює за посиланням бронювання або пропуском QR.
- `copies`, `copy_back(p_day, p_parts)`: копія налаштувань щоночі, 14 днів. Записи й оплати копія не чіпає.
- `territory.style`: `city topo hodynka paper above evening` або нічого (звичайний); `items` має новий вид `hill`.
- `more.shut`: дні, коли заклад зачинено (для примітки гостю).

## 2.7: кухня, повернення грошей, приїзд сам (032_kitchen)
- `meal_served(p_visit_id, p_addon_id, p_d, p_on?)`: порцію подано; відповідь як у `meals_plan`. Нагадування кухні приходять перед часом страви.
- `money_back(p_visit_id, p_how: 'kept'|'returned', p_till?)`: що зробили з оплатою скасованого візиту. `visit.in_hand` скільки грошей ще в закладі, `visit.back` що вирішили.
- `app_due(p_business_id)`: `back` скасовані з оплатою, `card` чекають на переказ.
- `guest_here(p_visit_id, p_token)`: гість сам натиснув «Ми приїхали». Приїзд і виїзд можуть позначатися самі, це вимикають у графіку.
- `class_keep(p_session_ids)`: заняття у вихідний чи поза графіком лишити й знову відкрити для запису. Доти воно `held`: у розкладі є, онлайн не продається.
- `visit_mail(p_visit_id, p_token, p_email)`: додати пошту до вже зробленого запису.
