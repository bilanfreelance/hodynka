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
 services:[{id,name,active,online,price,per_hour,duration_min,buffer_after_min,step_min,min_duration_min,max_duration_min,needs_staff:bool,levels:{<level_id>:{price,duration_min}},staff:{<staff_id>:{price|null,duration_min|null}},room_ids:[]}],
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
**Місце** (`public.units`) = ресурс `kind='room'` + послуга, яку створює сама база (`service_id`, у звичайних списках послуг її не показуємо). `by`: `night` | `hour`. Тому зайнятість тримає той самий `allocations_no_overlap`, а бронювання це звичайний візит: скасування, листи, передоплата, знижки, гроші й аналітика працюють самі.
kind: cabin flat bed bunk dome tent (night) · sauna tub gazebo pool (hour) · other. Назви іконок у `icons.js` ті самі.
```
unit = {id, service_id, kind, by, name, note, guests, guests_in, extra_guest, price, price_weekend|null, cleaning, deposit,
  min_nights, min_nights_weekend|null, min_hours, max_hours, gap_min, check_in "14:00", check_out "11:00",
  amenities:[net parking pot flame grill snow tv shower washer view pool tree], rules:{pets,smoking,kids,party: bool, quiet:"22:00"|null},
  photos:[≤5], link, map:{x,y 0..100}|null, hidden, sort,   // лише команда: arrival, door_code, wifi_name, wifi_pass, dirty
  }
season = {id,name,from,to,unit_ids:[] (порожньо = усі),price|null,percent|null,min_nights|null}
addon  = {id,name,icon,price,per:'once'|'night'|'guest'|'guest_night',max_qty,unit_ids:[],active}
package= {id,name,text,unit_ids:[],min_nights,addon_ids:[],hour_unit_id|null,hours|null,price,active}
stay   = {unit_id,unit,kind,from,to,nights,guests,kids,check_in,check_out,lines:[{t,n,sum,kind}],deposit,deposit_state:'none'|'held'|'returned'|'kept',state:'booked'|'in'|'out',late_out|null}
```
Гість: `stay_search(p_business_id,p_from,p_to,p_guests)`, `stay_days(p_business_id,p_unit_id,p_from,p_to)`, `stay_quote(p_business_id,p)`, `create_stay(p_business_id,p_client,p,p_idempotency_key,p_expected_total,p_comment)`; погодинне місце окремо бронюється звичайним `create_booking` із `service_id`.
`p = {unit_id,from,to,guests,kids,addons:[{id,qty}],package_id,hours:[{unit_id,start,duration_min}],agree:true}`. Заставу до `total` не додаємо, показуємо окремо.
Команда: `app_stays(p_business_id,p_from,p_to)`, `save_unit`, `save_season`, `save_addon`, `save_package`, `delete_*`, `staff_stay`, `stay_change`, `stay_state`, `unit_clean`, `block_unit`.
**Карта території** (необовʼязкова, у кожного бізнесу своя): `business.territory = {on, photo|null, items:[{k,x,y,s,r}]}`, k: `lake river path trees parking bridge fire gate`, x,y 0..100 (відсотки поля), s масштаб .5..2.5, r кут. Тло: чисте поле в нашому стилі, на яке власник кладе своє, або фото чи план. Місця стоять за `unit.map`; без карти гість бачить звичайний список. Це не те саме, що карта розташування з адресою (019).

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
