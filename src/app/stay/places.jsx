// Місця для оренди: список, порядок, вибір виду, форма. Сезони, додаткове й пакети: extras.jsx.
import './places.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Screen } from '../frame.jsx'; import { Btn, Empty, Field, Icon, Round, Segmented, Sheet, Spin, cx, toast, useBack } from '../../shared/ui.jsx';
import { ApiError, files } from '../../shared/api.js'; import { photoUrl } from '../../shared/config.js'; import { cnt, dur, hm, mins, money } from '../../shared/dates.js'; import { shrink } from '../../shared/photo.jsx';
import { AddBtn, Confirm, DurChips, Go, Sec, Switch, Times, attempt, fresh, oops, rpc, say, useGuard, useLive, usePick, withCfg } from '../biz/lib.jsx'; import { BigPrice, Fold } from '../biz/services.jsx';
import { AMENITIES, BY, Chips, KINDS, PER, RULES, Step, Sum, TONE, UnitPic, iconOf, keysBy, kindOf, lastNo, nextName, nights, places, sign, stemOf, upTo, uuid, wrong } from './kit.jsx'; import { unitsOf } from './tidy.js';
import { EXTRAS } from './extras.jsx';

const admin = { can: a => a.isAdmin }, FIND = 12;
/** Повернутися до списку місць, звідки б форму не відкрили */
const toList = a => a.stack[a.stack.findIndex(e => e.k === a.cur.k) - 1]?.name === 'places' ? a.back() : a.go('places', {}, { replace: true });
const cancelText = h => h == null ? null : !h ? 'Будь-коли' : h % 24 ? dur(h * 60) : cnt(h / 24, 'доба', 'доби', 'діб');

// ---------- список ----------
const Row = ({ u, cur, open, more }) => <article class={cx('pl-row', u.hidden && 'off')}><button type="button" class="pl-main" onClick={open}><UnitPic u={u} off={u.hidden} /><span class="grow"><span class="t2 pl-name">{u.name}</span><span class="sm dim" style="display:block;margin-top:2px">{u.hidden ? <span class="pl-hid"><Icon n="lock" s={14} />Приховано</span> : upTo(u.guests)}</span></span><span class="pl-pr"><b>{money(u.price, cur)}</b><span class="xs dim">{PER[u.by]}</span></span></button><Round icon="more" s={20} label={`${u.name}: дії`} onClick={more} /></article>;

export const Places = withCfg('Місця', ({ a }) => {
  const { cfg } = a, b = cfg.business, all = unitsOf(cfg), [act, setAct] = useState(null), [find, setFind] = useState(''), [sort, setSort] = useState(false), q = find.trim().toLowerCase(), list = q ? all.filter(u => u.name.toLowerCase().includes(q)) : all;
  if (sort) return <Order a={a} onDone={() => setSort(false)} />;
  const night = all.some(u => u.by === 'night'), hour = all.some(u => u.by === 'hour');
  const group = by => { const l = list.filter(u => u.by === by); return l.length > 0 && <section key={by}><Sec right={by === list[0].by && all.length > 1 && !q && <button type="button" class="b-lnk" onClick={() => setSort(true)}>Змінити порядок</button>}>{BY[by]}</Sec><div class="pl-list">{l.map(u => <Row key={u.id} u={u} cur={b.currency} open={() => a.go('place', { id: u.id })} more={() => setAct(u)} />)}</div></section>; };
  return <Screen title="Місця" back class="ln pl" right={all.length > 0 && <AddBtn aria-label="Додати місце" onClick={() => a.go('place')} />}>
    {!all.length ? <Empty icon="cabin" title="Місць ще немає" text="Додай будиночок, кімнату чи сауну, і гості зможуть бронювати самі"><Btn icon="plus" onClick={() => a.go('place')}>Додати місце</Btn></Empty> : <>
      {all.length > FIND && <label class="pl-find"><Icon n="search" s={20} /><input type="search" value={find} placeholder={`Знайти серед ${all.length}`} aria-label="Знайти місце" onInput={e => setFind(e.currentTarget.value)} /></label>}
      {(all[0].by === 'night' ? ['night', 'hour'] : ['hour', 'night']).map(group)}{q && !list.length && <Empty icon="search" title="Нічого не знайшли" text="Спробуй іншу назву" />}
      {!q && <><Sec>Спільне для всіх місць</Sec><div class="card b-list" style="padding:4px 16px"><Go icon="sun" tone="var(--lil2)" label="Сезонні ціни" sub="Свята, літо, тихі дні" onClick={() => a.go('seasons')} />{night && <><Go icon="flame" tone="var(--lil2)" label="Додаткові послуги" sub="Сніданок, дрова, трансфер" onClick={() => a.go('addons')} /><Go icon="gift" tone="var(--lil2)" label="Пакети" sub="Проживання разом із сауною чи сніданком" onClick={() => a.go('packages')} /></>}
        <Go icon="clock" tone="var(--lil2)" label="Графік і правила" sub={[hour && 'Години роботи для місць на годину', night && `бронювання на ${cnt(b.max_advance_days, 'день', 'дні', 'днів')} уперед`].filter(Boolean).join(', ').replace(/^./, x => x.toUpperCase())} onClick={() => a.go('schedule')} /></div></>}</>}
    {act && <Actions a={a} u={act} onClose={() => setAct(null)} />}
  </Screen>;
}, admin);

/** Дії з місцем: зі списку й з форми. deep: відкрито з форми самого місця, це вихід із неї */
export function Actions({ a, u, onClose, deep }) {
  const [ask, set] = useState(null), hide = async () => { if (await attempt(async () => { await rpc('save_unit', { p_business_id: a.biz.id, p: { id: u.id, hidden: !u.hidden } }); await a.reload(); }, u.hidden ? 'Гості знову бачать це місце' : 'Місце приховано')) (deep || onClose)(); };
  if (ask) return <Remove a={a} u={u} onClose={onClose} onHide={hide} onDone={deep || onClose} />;
  return <Sheet title={u.name} onClose={onClose}><div class="card b-list" style="padding:4px 16px">
    {!deep && <Go icon="edit" label="Змінити" sub="Ціна, фото, правила, памʼятка гостю" onClick={() => { onClose(); a.go('place', { id: u.id }); }} />}
    <Go icon="copy" label="Створити схоже" sub="Таке саме місце, лише з іншою назвою" onClick={() => { onClose(); a.go('place', { from: u.id }, { replace: !!deep }); }} />
    {!deep && <Go icon={u.hidden ? 'check' : 'lock'} label={u.hidden ? 'Показати гостям' : 'Сховати від гостей'} sub={u.hidden ? 'Знову можна буде бронювати' : 'Нових бронювань не буде, наявні залишаться'} onClick={hide} />}
    <Go icon="trash" label="Видалити" sub="Назавжди" onClick={() => set(true)} /></div></Sheet>;
}
/** Видалити можна лише місце без майбутніх бронювань. Якщо вони є, пояснюємо й пропонуємо сховати */
function Remove({ a, u, onClose, onHide, onDone }) {
  const [n, setN] = useState(0);
  const go = async () => {
    try { await rpc('delete_unit', { p_id: u.id }); } catch (e) { if (e.code === 'UNIT_HAS_STAYS') return setN(+e.detail || 1); return say(e); }
    const busy = unitsOf(a.cfg).filter(x => x.id !== u.id).flatMap(x => x.photos); files.drop(u.photos.filter(p => !busy.includes(p))).catch(() => {}); toast('Місце видалено'); onDone(); await a.reload();
  };
  if (n) return <Sheet title="Поки не можна видалити" onClose={onClose} footer={u.hidden ? <Btn class="grow" onClick={onClose}>Зрозуміло</Btn> : <><Btn kind="sec" class="grow" onClick={onClose}>Лишити</Btn><Btn class="grow" icon="lock" onClick={onHide}>Сховати</Btn></>}><p style="line-height:24px">Тут ще {cnt(n, 'майбутнє бронювання', 'майбутні бронювання', 'майбутніх бронювань')}. Гості розраховують на це місце, тому воно має лишитися.</p><p class="dim" style="line-height:24px;margin-top:8px">{u.hidden ? 'Місце вже приховане, нових бронювань не буде. Видалити можна, коли останні гості виїдуть.' : 'Краще сховай його: нових бронювань не буде, а ці залишаться. Видалити можна, коли останні гості виїдуть.'}</p></Sheet>;
  return <Confirm title={`Видалити «${u.name}»?`} text="Місце, його фото й памʼятка зникнуть назавжди. Минулі бронювання й гроші за них залишаться в історії." yes="Видалити" onYes={go} onClose={onClose} />;
}

// ---------- порядок ----------
const H = 68;
/** Тягнути за ручку або натискати стрілки */
function Sorter({ list, onChange }) {
  const box = useRef(), d = useRef(null), [drag, setDrag] = useState(null), now = useRef(list); now.current = list;
  const move = (i, j) => { if (j < 0 || j >= now.current.length || i === j) return; const l = [...now.current], [x] = l.splice(i, 1); l.splice(j, 0, x); now.current = l; onChange(l); };
  const place = () => { const s = d.current; if (!s) return; const y = s.y - box.current.getBoundingClientRect().top, i = now.current.findIndex(u => u.id === s.id), j = Math.min(now.current.length - 1, Math.max(0, Math.floor(y / H))); if (i !== j) move(i, j); setDrag({ id: s.id, dy: Math.min((now.current.length - 1) * H, Math.max(0, y - H / 2)) - j * H }); };
  const tick = () => { const s = d.current; if (!s) return; const p = box.current.closest('.scr-b'), r = p.getBoundingClientRect(), v = s.y < r.top + 70 ? -9 : s.y > r.bottom - 70 ? 9 : 0; if (v) { p.scrollTop += v; place(); } s.f = requestAnimationFrame(tick); };
  const start = (e, id) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); d.current = { id, y: e.clientY }; place(); tick(); }, end = () => { cancelAnimationFrame(d.current?.f); d.current = null; setDrag(null); }; useEffect(() => end, []);
  return <div class="pl-sort" ref={box}>{list.map((u, i) => <div key={u.id} class={cx('pl-so', drag?.id === u.id && 'on')} style={drag?.id === u.id ? { transform: `translateY(${drag.dy}px)` } : undefined}><span class="pl-grip" aria-hidden="true" onPointerDown={e => start(e, u.id)} onPointerMove={e => { if (d.current) { d.current.y = e.clientY; place(); } }} onPointerUp={end} onPointerCancel={end}><i /></span><Icon n={iconOf(u)} /><span class="grow t2 cut">{u.name}</span><Round icon="down" s={20} class="pl-up" label={`${u.name}: вище`} disabled={!i} onClick={() => move(i, i - 1)} /><Round icon="down" s={20} label={`${u.name}: нижче`} disabled={i === list.length - 1} onClick={() => move(i, i + 1)} /></div>)}</div>;
}
function Order({ a, onDone }) {
  const all = unitsOf(a.cfg), first = all[0].by, [l, set] = useState(() => ({ night: all.filter(u => u.by === 'night'), hour: all.filter(u => u.by === 'hour') })), ids = [first, first === 'night' ? 'hour' : 'night'].flatMap(k => l[k].map(u => u.id));
  useBack(onDone); const save = async () => { if (await attempt(async () => { await rpc('order_units', { p_business_id: a.biz.id, p_ids: ids }); await a.reload(); }, 'Порядок збережено')) onDone(); };
  return <Screen title="Порядок місць" back={onDone} class="ln" bar={<Btn style="width:100%" onClick={save}>Зберегти порядок</Btn>}><p class="sm dim scr-s">У такому порядку місця побачать гості. Тягни за крапки або натискай стрілки.</p>{['night', 'hour'].map(k => l[k].length > 0 && <section key={k}><Sec>{BY[k]}</Sec><Sorter list={l[k]} onChange={x => set(o => ({ ...o, [k]: x }))} /></section>)}</Screen>;
}

// ---------- вид ----------
export const KindGrid = ({ by, on, onPick }) => <div class="pl-kinds">{keysBy(by).map((k, i) => { const x = KINDS[k]; return <button type="button" key={k} class="pl-k" aria-pressed={on ? on === k : undefined} style={{ animationDelay: i * 25 + 'ms' }} onClick={() => onPick(k)}><span class="av" style={{ width: 56, height: 56, background: TONE[i % 3] }}><Icon n={x[2]} s={26} /></span><span class="t2">{x[3]}</span><span class="xs dim">{x[4]}</span></button>; })}</div>;
const Kinds = ({ onPick, back }) => <Screen title="Що додаємо?" back={back} class="ln pl"><Sec>Здаєш за ніч</Sec><KindGrid by="night" onPick={onPick} /><Sec>Здаєш за годину</Sec><KindGrid by="hour" onPick={onPick} /></Screen>;

// ---------- форма ----------
const S = v => v == null ? '' : String(v), N = v => v === '' || v == null ? null : +v, Z = v => v ? String(v) : '';
const start = (u, k, units) => {
  const K = KINDS[k], hour = K[1] === 'hour', near = hour && ['sauna', 'tub', 'gazebo'].includes(k);
  if (!u) return { kind: k, name: nextName(units, K[5]), guests: K[6], price: '', count: 1, note: '', price_weekend: '', guests_in: Math.min(2, K[6]), extra_guest: '', cleaning: '', deposit: '', min_nights: 1, min_nights_weekend: null, min_hours: near ? 2 : 1, max_hours: 6, gap_min: hour ? near ? 30 : 15 : 0, check_in: '14:00', check_out: '11:00', cancel_hours: null, amenities: [], rules: { pets: false, smoking: false, kids: true, party: false, quiet: null }, photos: [], link: '', arrival: '', door_code: '', wifi_name: '', wifi_pass: '', hidden: false };
  return { kind: k, name: u.name, guests: u.guests, price: S(u.price), count: 1, note: S(u.note), price_weekend: S(u.price_weekend), guests_in: u.guests_in, extra_guest: Z(u.extra_guest), cleaning: Z(u.cleaning), deposit: Z(u.deposit), min_nights: u.min_nights, min_nights_weekend: u.min_nights_weekend, min_hours: u.min_hours, max_hours: u.max_hours, gap_min: u.gap_min, check_in: u.check_in, check_out: u.check_out, cancel_hours: u.cancel_hours, amenities: u.amenities, rules: u.rules, photos: u.photos, link: S(u.link), arrival: S(u.arrival), door_code: S(u.door_code), wifi_name: S(u.wifi_name), wifi_pass: S(u.wifi_pass), hidden: u.hidden };
};
const LINK = /^(@[A-Za-z0-9._]{1,30}|(https?:\/\/)?[^\s/?#@:"<>]+\.[^\s/?#@:"<>]{2,}(:\d{1,5})?([/?#][^\s"<>]*)?)$/i;

export const Place = withCfg('Місце', ({ a, p }) => {
  const [kind, setKind] = useState(null), src = unitsOf(a.cfg).find(u => u.id === (p.id || p.from));
  if (p.id && !src) return <Screen title="Місце" back><Empty icon="cabin" title="Місця вже немає" text="Можливо, його щойно видалили" /></Screen>;
  if (src) return <Form key={p.id || p.from} a={a} src={src} copy={!p.id} />;
  return kind ? <Form key={kind} a={a} k={kind} onKinds={() => setKind(null)} /> : <Kinds back onPick={setKind} />;
}, admin);

function Form({ a, src, copy, k, onKinds }) {
  const { cfg } = a, units = unitsOf(cfg), cur = cfg.business.currency, unit = sign(cur), old = src && !copy ? src : null, by = src ? src.by : KINDS[k][1], night = by === 'night', biz = cfg.business;
  const [init] = useState(() => { const f = start(src, src ? kindOf(src) : k, units); return copy ? { ...f, name: nextName(units, stemOf(src.name)), door_code: '', hidden: false } : f; }), [f, setF] = useState(init), [tried, setTried] = useState(false), [ok, setOk] = useState(false), [act, setAct] = useState(false), [kinds, setKinds] = useState(false), [time, setTime] = useState(null), id = useRef(uuid()), [busy, setBusy] = useState('');
  const up = x => setF(o => ({ ...o, ...x })), dirty = !ok && JSON.stringify(f) !== JSON.stringify(init), [leave, guard] = useGuard(dirty); useBack(() => onKinds(), !!onKinds && !dirty);
  const stem = stemOf(f.name), from = lastNo(units, stem), u = { ...(src || {}), kind: KINDS[f.kind][0], by, photos: f.photos }, extra = N(f.extra_guest) || 0, turn = mins(f.check_in) - mins(f.check_out);
  const E = { name: !f.name.trim() && 'Впиши назву місця', price: f.price === '' && 'Впиши ціну. Якщо безкоштовно, постав 0', link: f.link.trim() && !LINK.test(f.link.trim()) && 'Посилання не схоже на справжнє. Скопіюй його ще раз або впиши @назву з Instagram' }, bad = x => tried && E[x];
  const pics = usePhotos(a, f.photos, x => up({ photos: x }), setBusy);
  const save = async () => {
    if (busy) return toast('Зачекай, фото ще завантажується'); if (wrong(E, setTried)) return;
    const body = { ...(old ? { id: old.id } : { new_id: id.current, by }), kind: KINDS[f.kind][0], name: !old && f.count > 1 ? stem : f.name.trim(), note: f.note.trim() || null, guests: f.guests, guests_in: extra ? Math.min(f.guests_in, f.guests) : f.guests, extra_guest: night ? extra : 0, price: +f.price, price_weekend: N(f.price_weekend), cleaning: N(f.cleaning) || 0, deposit: night ? N(f.deposit) || 0 : 0,
      ...(night ? { min_nights: f.min_nights, min_nights_weekend: f.min_nights_weekend, check_in: f.check_in, check_out: f.check_out } : { min_hours: f.min_hours, max_hours: f.max_hours }), gap_min: f.gap_min, cancel_hours: f.cancel_hours, amenities: f.amenities, rules: f.rules, photos: f.photos, link: f.link.trim() || null, arrival: f.arrival.trim() || null, door_code: f.door_code.trim() || null, wifi_name: f.wifi_name.trim() || null, wifi_pass: f.wifi_pass.trim() || null, hidden: f.hidden, ...(!old && f.count > 1 && { count: f.count }) };
    if (await attempt(async () => { await rpc('save_unit', { p_business_id: a.biz.id, p: body }); pics.keep(f.photos); await a.reload(); }, old ? 'Збережено' : f.count > 1 ? `Додано ${places(f.count)}` : 'Місце додано')) { setOk(true); toList(a); }
  };
  const tag = (x, t) => x ? t : null, join = (...l) => l.filter(Boolean).join(', ');
  const sumPrice = join(tag(f.price_weekend !== '', `вихідні ${money(+f.price_weekend, cur)}`), tag(extra && night, `додатковий гість ${money(extra, cur)}`), tag(+f.cleaning, `прибирання ${money(+f.cleaning, cur)}`), tag(night && +f.deposit, `застава ${money(+f.deposit, cur)}`)) || 'Вихідні, прибирання' + (night ? ', застава' : '');
  const cancel = f.cancel_hours == null ? null : cancelText(f.cancel_hours), sumTime = night ? join(`заїзд з ${f.check_in}`, `виїзд до ${f.check_out}`, tag(f.min_nights > 1, `від ${f.min_nights} ночей`)) : join(`від ${f.min_hours} до ${f.max_hours} год`, f.gap_min ? `перерва ${dur(f.gap_min)}` : 'без перерви'), on = Object.fromEntries(AMENITIES);
  const guide = join(tag(f.arrival.trim(), 'дорога'), tag(f.door_code.trim(), 'код дверей'), tag(f.wifi_name.trim() || f.wifi_pass.trim(), 'Wi-Fi')), cap = s => s && s[0].toUpperCase() + s.slice(1), ban = join(tag(!f.rules.kids, 'без дітей'), tag(f.rules.pets, 'можна з тваринами'), tag(f.rules.quiet, `тиша з ${f.rules.quiet}`));
  return <Screen title={old ? 'Місце' : copy ? 'Схоже місце' : `Нове: ${KINDS[f.kind][3].toLowerCase()}`} back={dirty || !onKinds ? leave : onKinds} class="b-scr1 ln" right={old && <Round icon="more" s={20} label="Дії з місцем" onClick={() => dirty ? toast('Спершу збережи зміни') : setAct(true)} />} bar={<Btn style="width:100%" onClick={save}>{old ? 'Зберегти' : f.count > 1 ? `Додати ${places(f.count)}` : 'Додати місце'}</Btn>}>{pics.input}
    <section class="sv-v" aria-label="Так побачать гості"><span class="xs">Так побачать гості</span><div><UnitPic u={u} s={60} /><span class="grow"><span class={cx('t2', !f.name.trim() && 'dim')} style="display:block;overflow-wrap:anywhere">{f.name.trim() || 'Назва місця'}</span><span class="sm dim" style="display:block;margin-top:2px">{upTo(f.guests)}</span></span><span class="pl-pr"><b class={f.price === '' ? 'dim' : undefined}>{f.price === '' ? 'Ціна' : money(+f.price, cur)}</b><span class="xs dim">{PER[by]}</span></span></div></section>
    {f.hidden && <p class="b-note" style="margin-top:8px"><b style="font-weight:600">Місце приховано.</b> Гості його не бачать. Увімкни «Показувати гостям» унизу, коли все готово.</p>}
    {copy && <p class="b-note" style="margin-top:8px">Усе скопійовано з місця «{src.name}», крім коду дверей{src.map ? ' і точки на карті' : ''}. Зміни, що треба.</p>}
    <div class="col g8" style="margin-top:12px"><div data-k="name"><Field label="Назва" value={f.name} maxLength={70} placeholder="Наприклад, Сосна" error={bad('name')} onInput={v => up({ name: v })} /></div>
      <div class="card" style="padding:4px 8px 4px 16px"><Step label="Скільки гостей уміститься" value={f.guests} max={1000} onChange={v => up({ guests: v, guests_in: Math.min(v, f.guests_in) })} />
        {!old && <Step label="Скільки таких місць" sub={f.count > 1 ? `Назвемо: ${stem || 'Місце'} ${from + 1}${f.count > 2 ? ' … ' : ', '}${stem || 'Місце'} ${from + f.count}` : 'Однакові можна додати разом'} value={f.count} max={100} onChange={v => up({ count: v })} />}</div>
      <div data-k="price"><BigPrice label={`Ціна ${PER[by]}`} unit={unit} value={f.price} error={bad('price')} onInput={v => up({ price: v })} /></div></div>
    <Sec>{old ? 'Подробиці' : 'Подробиці, можна заповнити пізніше'}</Sec><div class="card b-list pl-folds" style="padding:4px 16px">
      <Fold icon="coins" label="Ціни й доплати" sub={cap(sumPrice)}><Sum label="У вихідні" sub={night ? 'Ночі на суботу й неділю' : 'Субота й неділя, за годину'} value={f.price_weekend} unit={unit} ph={f.price || 'та сама'} onInput={v => up({ price_weekend: v })} />
        {night && <><Sum label="За додаткового гостя" sub="За кожну ніч" value={f.extra_guest} unit={unit} onInput={v => up({ extra_guest: v })} />{extra > 0 && <Step label="Гостей уже в ціні" sub={f.guests_in >= f.guests ? 'Усі, тому доплати ніхто не побачить' : `Доплата з ${f.guests_in + 1}-го гостя`} value={Math.min(f.guests_in, f.guests)} max={f.guests} onChange={v => up({ guests_in: v })} />}</>}
        <Sum label="Прибирання" sub={night ? 'Один раз за проживання' : 'Один раз за бронювання'} value={f.cleaning} unit={unit} onInput={v => up({ cleaning: v })} />{night && <Sum label="Застава" sub="Береш на місці й повертаєш, у суму не входить" value={f.deposit} unit={unit} onInput={v => up({ deposit: v })} />}</Fold>
      <Fold icon="calendar" label={night ? 'Заїзд, виїзд і строки' : 'Тривалість і перерва'} sub={cap(sumTime)}>
        {night ? <><Times fields={[['check_in', 'Заїзд з', mins(f.check_in)], ['check_out', 'Виїзд до', mins(f.check_out)]]} open={time} setOpen={setTime} onChange={(x, v) => up({ [x]: hm(v) })} /><div style="height:8px" /><Step label="Найменше ночей" value={f.min_nights} max={90} onChange={v => up({ min_nights: v, ...(f.min_nights_weekend != null && { min_nights_weekend: Math.max(v, f.min_nights_weekend) }) })} />
          <h3 class="pl-h">Найменше ночей, якщо є вихідні</h3><Chips label="Найменше ночей у вихідні" value={f.min_nights_weekend} opts={[[null, 'Так само'], ...[...new Set([1, 2, 3, 4, f.min_nights_weekend])].filter(x => x && x !== f.min_nights || x && x === f.min_nights_weekend).sort((x, y) => x - y).map(x => [x, nights(x)])]} onChange={v => up({ min_nights_weekend: v })} /></>
          : <><Step label="Найменше" value={f.min_hours} max={24} text={v => `${v} год`} onChange={v => up({ min_hours: v, max_hours: Math.max(v, f.max_hours) })} /><Step label="Найбільше" value={f.max_hours} min={f.min_hours} max={24} text={v => `${v} год`} onChange={v => up({ max_hours: v })} /></>}
        <h3 class="pl-h">Перерва після гостей</h3><DurChips label="Перерва після гостей" value={f.gap_min} zero zeroText="Без перерви" max={24} quick={night ? [0, 60, 120, 180] : [0, 15, 30, 60]} onChange={v => up({ gap_min: v })} /><p class="sm dim pl-p">{!night ? 'Час, щоб прибрати й підготувати місце' : f.gap_min > turn ? 'Цього дня нові гості вже не заїдуть, лише наступного' : 'Нові гості зможуть заїхати того самого дня'}</p>
        <h3 class="pl-h">Гість може скасувати сам</h3><Chips label="Гість може скасувати сам" value={f.cancel_hours} opts={[[null, `Як усюди: ${biz.cancel_deadline_min ? `за ${dur(biz.cancel_deadline_min)}` : 'будь-коли'}`], ...[...new Set([0, 24, 48, 72, 168, 336, f.cancel_hours])].filter(x => x != null).sort((x, y) => x - y).map(x => [x, x ? `За ${cancelText(x).replace('доба', 'добу')}` : 'Будь-коли'])]} onChange={v => up({ cancel_hours: v })} /><p class="sm dim pl-p">Якщо часу лишилося менше, гість лише попросить, а вирішиш ти{cancel && f.cancel_hours ? `. Зараз: не пізніше ніж за ${cancel.replace('доба', 'добу')} до ${night ? 'заїзду' : 'початку'}` : ''}</p></Fold>
      <Fold icon="key" label="Зручності й правила" sub={cap(join(...f.amenities.slice(0, 4).map(x => on[x]), tag(f.amenities.length > 4, `ще ${f.amenities.length - 4}`), ban)) || 'Wi-Fi, парковка, тварини, діти'}>
        <h3 class="pl-h" style="margin-top:4px">Що тут є</h3><div class="pl-am" role="group" aria-label="Зручності">{AMENITIES.map(([x, t]) => { const y = f.amenities.includes(x); return <button type="button" key={x} aria-pressed={y} onClick={() => up({ amenities: y ? f.amenities.filter(z => z !== x) : [...f.amenities, x] })}><Icon n={x} s={24} /><span class="xs">{t}</span></button>; })}</div>
        <h3 class="pl-h">Що можна гостям</h3><div class="pl-ru" role="group" aria-label="Правила">{RULES.map(([x, ic, t]) => <button type="button" key={x} aria-pressed={!!f.rules[x]} onClick={() => up({ rules: { ...f.rules, [x]: !f.rules[x] } })}><Icon n={ic} s={24} /><span class="grow"><b>{t}</b><span class="xs">{f.rules[x] ? 'Можна' : 'Не можна'}</span></span></button>)}</div>
        <h3 class="pl-h">Тиша</h3><Chips label="Тиша" value={f.rules.quiet} opts={[[null, 'Без обмежень'], ...[...new Set(['21:00', '22:00', '23:00', f.rules.quiet])].filter(Boolean).sort().map(x => [x, `З ${x}`])]} onChange={v => up({ rules: { ...f.rules, quiet: v } })} /></Fold>
      <Fold icon="image" label="Фото" sub={f.photos.length ? `${f.photos.length} з 5` : 'До 5, перше буде головним'}>{pics.view}</Fold>
      <Fold icon="link" label="Опис і посилання" sub={f.note.trim() || f.link.trim() || 'Кілька слів про місце, сайт або Instagram'}><div class="col g8"><Field as="textarea" rows={3} label="Опис для гостей" value={f.note} maxLength={1000} placeholder="Наприклад, тераса над водою, камін і дві спальні" onInput={v => up({ note: v })} /><div data-k="link"><Field label="Сайт або Instagram" value={f.link} maxLength={300} autoCapitalize="none" autoCorrect="off" spellcheck={false} placeholder="@sosny.ozero або посилання" error={f.link.trim() && E.link} onInput={v => up({ link: v })} /></div></div></Fold>
      <Fold icon="lock" label="Памʼятка гостю" sub={guide ? cap(guide) : 'Дорога, код дверей, Wi-Fi'}>
        <div class="pl-who"><Icon n="lock" s={20} /><p><b>Це бачить лише той, хто забронював.</b> На сторінці закладу й у листах цього немає.</p></div>
        <h3 class="pl-h">Одразу після бронювання</h3><Field as="textarea" rows={3} label="Як доїхати" value={f.arrival} maxLength={2000} placeholder="Наприклад, після мосту праворуч, далі 300 м лісом" onInput={v => up({ arrival: v })} />
        <h3 class="pl-h">За 24 години до {night ? 'заїзду й до виїзду' : 'початку й до кінця'}</h3><div class="col g8"><Field label="Код дверей або де ключ" value={f.door_code} maxLength={60} autocomplete="off" placeholder="Наприклад, 4711#" onInput={v => up({ door_code: v })} /><Field label="Назва Wi-Fi" value={f.wifi_name} maxLength={60} autoCapitalize="none" autocomplete="off" onInput={v => up({ wifi_name: v })} /><Field label="Пароль Wi-Fi" value={f.wifi_pass} maxLength={100} autoCapitalize="none" autoCorrect="off" autocomplete="off" spellcheck={false} onInput={v => up({ wifi_pass: v })} /></div>
        <p class="sm dim pl-p">Якщо гість ще не вніс передоплату або скасував бронювання, він нічого з цього не побачить. Твоя команда бачить усе завжди.</p></Fold>
    </div>
    <div class="card b-list" style="margin-top:8px;padding:4px 16px"><Switch label="Показувати гостям" sub={f.hidden ? 'Приховано. Бронювання додаєш лише ти й команда' : 'Гості бачать місце й бронюють самі'} checked={!f.hidden} onChange={v => up({ hidden: !v })} />{(old || copy) && <Go icon={KINDS[f.kind][2]} label={KINDS[f.kind][3]} sub="Змінити вид" onClick={() => setKinds(true)} />}</div>
    {old && <p class="sm dim" style="margin:14px 16px 0;line-height:20px">Нові ціни й умови діють для нових бронювань. Уже оформлені не зміняться.</p>}
    {guard}{act && <Actions a={a} u={old} deep={() => toList(a)} onClose={() => setAct(false)} />}
    {kinds && <Sheet title="Вид місця" sub={`Можна обрати лише серед тих, що здають ${PER[by]}`} onClose={() => setKinds(false)}><KindGrid by={by} on={f.kind} onPick={x => { up({ kind: x }); setKinds(false); }} /></Sheet>}
  </Screen>;
}

// ---------- фото ----------
/** Нові файли лежать у сховищі ще до збереження: не зберегли форму, прибираємо їх. Спільні для схожих місць не чіпаємо */
function usePhotos(a, list, set, setBusy) {
  const biz = a.cfg.business.id, added = useRef([]), done = useRef(false), live = useLive(), now = useRef(list), [step, setStep] = useState(null), [big, setBig] = useState(null), was = useRef(list); now.current = list;
  useEffect(() => () => { if (!done.current && added.current.length) files.drop(added.current).catch(() => {}); }, []);
  const add = async fs => {
    const left = 5 - now.current.length, l = fs.slice(0, left); let bad = 0; if (fs.length > left) toast(`Можна ще ${left}, решту пропустимо`); setBusy('photo');
    try { for (let i = 0; i < l.length; i++) { live.current && setStep([i + 1, l.length]); try { const path = fresh(biz, 'unit'); await files.put(path, await shrink(l[i], 'unit')); if (!live.current) { files.drop([path]).catch(() => {}); return; } added.current.push(path); now.current = [...now.current, path]; set(now.current); } catch (e) { if (e.message === 'BAD_IMAGE') { bad++; continue; } throw e; } } if (bad) oops(new ApiError('BAD_IMAGE')); }
    catch (e) { oops(e); } finally { if (live.current) { setStep(null); setBusy(''); } }
  };
  const [input, pick] = usePick(add, true);
  return { input, /** зберегли: прибрати зайві файли, якими ніхто не користується */ keep: l => { done.current = true; const others = unitsOf(a.cfg).filter(u => u.id !== a.cur.p?.id).flatMap(u => u.photos), gone = [...new Set([...was.current, ...added.current])].filter(x => !l.includes(x) && !others.includes(x)); if (gone.length) files.drop(gone).catch(() => {}); },
    view: <><div class="wg pl-wg">{list.map((w, i) => <button type="button" key={w} aria-label={`Фото ${i + 1}`} onClick={() => setBig(w)}><img src={photoUrl(w)} alt="" decoding="async" />{!i && list.length > 1 && <span class="pl-top">Головне</span>}</button>)}{list.length < 5 && <button type="button" class="add" disabled={!!step} onClick={pick}>{step ? <Spin /> : <Icon n="plus" />}<span class="sm">{step ? `${step[0]} з ${step[1]}` : 'Додати'}</span></button>}</div>
      {big && <Sheet title={`Фото ${list.indexOf(big) + 1}`} onClose={() => setBig(null)} footer={<>{list[0] !== big && <Btn kind="sec" class="grow" onClick={() => { set([big, ...list.filter(x => x !== big)]); setBig(null); }}>Зробити головним</Btn>}<Btn kind="sec" class="grow red" icon="trash" onClick={() => { set(list.filter(x => x !== big)); setBig(null); }}>Прибрати</Btn></>}><img class="wbig" src={photoUrl(big)} alt="" /></Sheet>}</> };
}

export const SCREENS = { places: Places, place: Place, ...EXTRAS };
