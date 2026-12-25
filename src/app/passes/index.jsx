// Абонементи й подарункові сертифікати: види, продаж, список проданого.
import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc, uid } from '../../shared/api.js'; import { cnt, money } from '../../shared/dates.js'; import { phoneHint, phoneNorm } from '../../shared/phone.jsx';
import { Btn, Empty, Field, Icon, Round, Segmented, Sheet, Skeleton, cx, toast } from '../../shared/ui.jsx';
import { useApp, useMaps } from '../store.jsx'; import { Screen } from '../frame.jsx'; import { AddBtn, Confirm, Fail, Sec, attempt, digits, useGuard, withCfg } from '../biz/lib.jsx'; import { MonthSheet } from '../day/util.jsx';
import { TillPick } from '../cash/pick.jsx'; import { CertActions, CertCard, ClientPick, PassRow, PassSheet, day, monthsN, scope, until, visitsN } from './shared.jsx';
const desk = { can: a => a.isDesk }, keep = { kind: 'visits' };
const KINDS = [['visits', 'Абонементи'], ['money', 'Сертифікати']], uuid = () => { const h = uid(); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const lasts = (m, w = 'Діє') => m ? `${w} ${monthsN(m)}` : 'Без терміну';

// ---------- список ----------
const List = withCfg('Абонементи', ({ a }) => {
  const { biz, go, isAdmin, cfg } = a, m = useMaps(), [kind, setK] = useState(keep.kind), [done, setDone] = useState(false), [q, setQ] = useState(''), [d, set] = useState(), [e, setE] = useState(), [open, setOpen] = useState(), [arc, setArc] = useState(false), n = useRef(0), gift = kind === 'money', c$ = cfg.business.currency;
  const get = off => rpc('app_passes', { p_business_id: biz.id, p_kind: kind, p_done: done, p_query: q.trim() || null, p_limit: 30, p_offset: off });
  const load = async () => { const id = ++n.current; setE(null); try { const r = await get(0); if (id === n.current) set({ ...r, kind }); } catch (x) { if (id === n.current) { setE(x); set(null); } } };
  useEffect(() => { const t = setTimeout(load, q.trim() ? 250 : 0); return () => { clearTimeout(t); n.current++; }; }, [kind, done, q]);
  const pick = k => { keep.kind = k; setK(k); setDone(false); setQ(''); set(null); }, live = d?.types.filter(t => t.active) || [], old = d?.types.filter(t => !t.active) || [];
  const restore = async t => { if (await attempt(() => rpc('save_pass_type', { p_business_id: biz.id, p: { id: t.id, active: true } }), 'Абонемент повернуто')) { setArc(false); load(); } };
  const ready = d && (gift || live.length > 0);
  return <Screen back class="ln" title={gift ? 'Подарункові сертифікати' : 'Абонементи'} bar={ready && <Btn icon={gift ? 'gift' : 'ticket'} style="width:100%" onClick={() => go('passsell', { kind })}>{gift ? 'Продати сертифікат' : 'Продати абонемент'}</Btn>}>
    <Segmented label="Що показати" value={kind} options={KINDS} onChange={pick} />
    {d && <How key={kind} gift={gift} first={gift ? !d.any : !live.length && !old.length} />}
    {!d ? <div style="margin-top:16px">{e ? <Fail e={e} retry={load} /> : <Skeleton h={76} n={5} />}</div> : <div class="in" key={kind}>
      {!gift && (live.length || old.length ? <><Sec right={isAdmin && <AddBtn soft aria-label="Додати абонемент" onClick={() => go('passtype')} />}>Твої абонементи</Sec>
        <div class="col g8">{live.map(t => { const T = isAdmin ? 'button' : 'div'; return <T key={t.id} {...(isAdmin && { type: 'button', 'aria-label': `Змінити: ${t.name}`, onClick: () => go('passtype', { type: t }) })} class="ps-type"><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{t.name}</span><span class="sm dim" style="display:block;margin-top:2px">{visitsN(t.visits)}, {lasts(t.months).toLowerCase()}</span><span class="sm dim cut" style="display:block">{scope(t.service_ids, m)}</span></span><span class="t2" style="white-space:nowrap">{money(t.price, c$)}</span>{isAdmin && <Icon n="edit" s={18} />}</T>; })}{!live.length && <p class="sm dim" style="padding:0 16px">Усі абонементи в архіві.</p>}</div>
        {isAdmin && old.length > 0 && <Btn kind="sec" size="xs" style="margin:12px auto 0" onClick={() => setArc(true)}>{`В архіві: ${old.length}`}</Btn>}</>
        : <Empty icon="ticket" title="Абонементів ще немає" text={isAdmin ? 'Почни з одного, наприклад «10 манікюрів» зі знижкою' : 'Абонементи створює власник бізнесу. Щойно зʼявиться перший, ти зможеш його продати'}>{isAdmin && <Btn icon="plus" onClick={() => go('passtype')}>Створити абонемент</Btn>}</Empty>)}
      {d.any && <>
        <Sec>{gift ? 'Продані сертифікати' : 'Продані абонементи'}</Sec>
        <div class="row g8" role="group" aria-label="Які показати"><button type="button" class="chip" aria-pressed={!done} onClick={() => setDone(false)}>Діють</button><button type="button" class="chip" aria-pressed={done} onClick={() => setDone(true)}>Завершені</button></div>
        <label class="ps-find"><Icon n="search" s={20} /><input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" aria-label="Пошук серед проданих" placeholder={gift ? 'Код або імʼя' : 'Імʼя або телефон'} value={q} onInput={x => setQ(x.currentTarget.value)} />{q && <Round icon="x" label="Очистити пошук" onClick={() => setQ('')} style="width:44px;height:44px" />}</label>
        {d.items.length ? <div class="col g8" style="margin-top:8px">{d.items.map(p => <PassRow key={p.id} p={p} onClick={() => setOpen(p.id)} />)}</div> : <p class="dim" role="status" style="padding:16px 4px">{q.trim() ? 'Нічого не знайшли. Перевір написання або глянь в іншій групі.' : done ? 'Завершених ще немає.' : 'Зараз жоден не діє.'}</p>}
        {d.more && <Btn kind="card" size="s" style="width:100%;margin-top:8px" onClick={async () => { const r = await attempt(() => get(d.items.length)); if (r?.items) set({ ...r, kind, items: [...d.items, ...r.items.filter(x => !d.items.some(y => y.id === x.id))] }); }}>Показати ще</Btn>}</>}
    </div>}
    {open && <PassSheet id={open} onClose={() => setOpen(null)} onChange={load} />}
    {arc && <Sheet title="Архів абонементів" sub="Продані з них діють і далі" onClose={() => setArc(false)}><div class="card b-list" style="padding:4px 16px">{old.map(t => <div class="b-line" key={t.id}><span class="grow t2">{t.name}</span><Btn kind="sec" size="xs" onClick={() => restore(t)}>Повернути</Btn></div>)}</div></Sheet>}
  </Screen>;
}, desk);

/** Як цим користуватися: три кроки. Поки нічого не продано, відкрито; далі ховається під заголовок */
const HOW = {
  money: ['Як працює сертифікат', [['Продай', 'Натисни «Продати сертифікат» і впиши суму. Застосунок створить код.'], ['Віддай код', 'Надішли його покупцеві або тому, хто отримає подарунок.'], ['Прийми замість грошей', 'Коли людина прийде, відкрий її запис, натисни «Сертифікат» і введи код. Або вона сама впише код, коли записуватиметься онлайн.']], 'Якщо візит дешевший, решта грошей залишиться на сертифікаті до наступного разу.'],
  visits: ['Як працює абонемент', [['Створи', 'Впиши назву, скільки візитів і ціну за всі разом.'], ['Продай', 'Клієнт платить один раз за всі візити.'], ['Списуй візити', 'Коли клієнт прийде, відкрий його запис і натисни «Списати з абонемента».']], 'Скільки візитів лишилося, видно тут і в картці клієнта.'],
};
function How({ gift, first }) {
  const [open, set] = useState(first), [t, l, end] = HOW[gift ? 'money' : 'visits'];
  return <section class="ps-how"><button type="button" class="b-line" aria-expanded={open} onClick={() => set(!open)}><span class="av" style={{ width: 40, height: 40, background: gift ? 'var(--lem)' : 'var(--lil)' }}><Icon n={gift ? 'gift' : 'ticket'} s={20} /></span><span class="grow t2">{t}</span><span class="b-chev"><Icon n="down" s={20} /></span></button>
    {open && <div class="in"><ol>{l.map(([h, x], i) => <li key={h}><span class="av" aria-hidden="true">{i + 1}</span><span class="grow"><b class="t2">{h}</b><span class="sm">{x}</span></span></li>)}</ol><p class="sm">{end}</p></div>}</section>;
}
/** Термін дії: готові варіанти або свій */
function Months({ value, onChange }) {
  const q = [1, 3, 6, 12], [own, set] = useState(value != null && !q.includes(value));
  return <div class="card"><div class="b-chips mut" role="group" aria-label="Скільки діє"><button type="button" class="chip" aria-pressed={!own && value == null} onClick={() => { set(false); onChange(null); }}>Без терміну</button>{q.map(x => <button type="button" key={x} class="chip" aria-pressed={!own && value === x} onClick={() => { set(false); onChange(x); }}>{x === 12 ? '1 рік' : monthsN(x)}</button>)}<button type="button" class="chip" aria-pressed={own} onClick={() => { set(true); onChange(''); }}>Інше</button></div>
    {own && <div style="margin-top:12px"><Field mut label="Скільки місяців" inputMode="numeric" value={value ?? ''} onInput={x => { const n = digits(x, 3); onChange(n === '' ? '' : Math.min(120, +n)); }} placeholder="Наприклад, 2" /></div>}</div>;
}
const Sum = ({ label, value, onInput, error, hint }) => { const { cfg } = useApp(), u = money(0, cfg.business.currency).replace(/[\d\s\u00a0]/g, ''); return <><label class={cx('fld ps-sum-f', error && 'bad')}><span>{label}</span><span class="row g8"><input inputMode="numeric" aria-invalid={!!error || undefined} value={value} placeholder="0" onInput={e => { e.currentTarget.value = digits(e.currentTarget.value); onInput(e.currentTarget.value); }} /><b>{u}</b></span></label>{error ? <div class="bad-t" role="alert">{error}</div> : hint && <p class="sm dim" style="padding:6px 16px 0">{hint}</p>}</>; };
const wrong = (E, setTried) => { setTried(true); const k = Object.keys(E).find(x => E[x]); if (k) { toast(E[k]); requestAnimationFrame(() => document.querySelector(`[data-k=${k}]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); } return !!k; };

// ---------- вид абонемента ----------
const Type = withCfg('Абонемент', ({ a, p }) => {
  const t = p.type, { cfg } = a, [init] = useState(() => ({ name: t?.name || '', visits: t ? String(t.visits) : '', price: t ? String(t.price) : '', months: t?.months ?? null, ids: t?.service_ids || [] })), [f, setF] = useState(init), [tried, setTried] = useState(false), [ok, setOk] = useState(false), [arch, setArch] = useState(false), up = x => setF(o => ({ ...o, ...x }));
  const [leave, guard] = useGuard(!ok && JSON.stringify(f) !== JSON.stringify(init)), list = cfg.services.filter(s => s.active || f.ids.includes(s.id)), n = +f.visits, one = n > 0 && f.price !== '' ? Math.round(f.price / n) : null;
  const E = { name: !f.name.trim() && 'Впиши назву', visits: !(n > 0 && n <= 1000) && 'Впиши, скільки візитів: від 1 до 1000', price: f.price === '' && 'Впиши ціну всього абонемента', months: (f.months === '' || f.months === 0) && 'Впиши, скільки місяців діє' }, bad = k => tried && E[k];
  const save = async x => { if (!x && wrong(E, setTried)) return; if (await attempt(() => rpc('save_pass_type', { p_business_id: a.biz.id, p: x || { ...(t && { id: t.id }), name: f.name.trim(), visits: n, price: +f.price, months: f.months, service_ids: f.ids } }), x ? 'Абонемент в архіві' : t ? 'Збережено' : 'Абонемент створено')) { setOk(true); a.back(); } };
  return <Screen back={leave} class="ln" title={t ? 'Абонемент' : 'Новий абонемент'} bar={<Btn style="width:100%" onClick={() => save()}>{t ? 'Зберегти' : 'Створити'}</Btn>}>
    <div class="col g8"><div data-k="name"><Field label="Назва" value={f.name} maxLength={80} placeholder="Наприклад, 10 манікюрів" error={bad('name')} onInput={v => up({ name: v })} /></div>
      <div data-k="visits"><Field label="Скільки візитів" inputMode="numeric" value={f.visits} placeholder="Наприклад, 10" error={bad('visits')} onInput={v => up({ visits: digits(v, 4) })} /></div>
      <div data-k="price"><Sum label="Ціна за весь абонемент" value={f.price} error={bad('price')} hint={one != null && n > 1 && `Виходить ${money(one, cfg.business.currency)} за візит`} onInput={v => up({ price: v })} /></div></div>
    <Sec>На які послуги</Sec><div class="card"><div class="b-chips mut" role="group" aria-label="Послуги"><button type="button" class="chip" aria-pressed={!f.ids.length} onClick={() => up({ ids: [] })}>Будь-яка</button>{list.map(s => <button type="button" class="chip" key={s.id} style="max-width:100%" aria-pressed={f.ids.includes(s.id)} onClick={() => up({ ids: f.ids.includes(s.id) ? f.ids.filter(x => x !== s.id) : [...f.ids, s.id] })}><span class="cut">{s.name}</span></button>)}</div></div>
    <Sec>Скільки діє від дня продажу</Sec><div data-k="months"><Months value={f.months} onChange={v => up({ months: v })} />{bad('months') && <div class="bad-t" role="alert">{E.months}</div>}</div>
    {t && <><p class="sm dim" style="margin:20px 16px 0;line-height:20px">Зміни діятимуть для нових продажів. Уже продані абонементи лишаться, як були.</p><Btn kind="card" size="s" class="red" style="width:100%;margin-top:16px" onClick={() => setArch(true)}>Прибрати в архів</Btn></>}
    {guard}{arch && <Confirm title="Прибрати в архів?" text="Новий такий абонемент не продаси, але вже продані діятимуть. Повернути можна будь-коли." yes="В архів" red={false} onClose={() => setArch(false)} onYes={() => save({ id: t.id, active: false })} />}
  </Screen>;
}, { can: a => a.isAdmin });

// ---------- продаж ----------
const Sell = withCfg('Продаж', ({ a, p }) => {
  const { cfg, biz, today, go, back, isAdmin, touch } = a, m = useMaps(), c$ = cfg.business.currency, key = useRef({}), own = p.client;
  const [kind, setK] = useState(p.kind || 'visits'), gift = kind === 'money', [types, setTypes] = useState(), [e, setE] = useState(), [who, setWho] = useState({ client: own || null, name: '', phone: '' }), [type, setType] = useState(null), [price, setPrice] = useState(null), [amount, setAmount] = useState(''), [forName, setFor] = useState(own?.name || ''), [months, setMonths] = useState(null), [date, setDate] = useState(today), [note, setNote] = useState(''), [cal, setCal] = useState(false), [tried, setTried] = useState(false), [done, setDone] = useState(), [till, setTill] = useState(null);
  const load = () => { setE(null); return rpc('app_passes', { p_business_id: biz.id, p_kind: 'visits', p_limit: 1 }).then(r => { const l = r.types.filter(t => t.active); setTypes(l); if (l.length === 1) setType(l[0].id); }, setE); }; useEffect(() => { load(); }, []);
  const t = types?.find(x => x.id === type), cost = price ?? (gift ? amount : t ? String(t.price) : ''), pick = k => { setK(k); setPrice(null); setTried(false); }, ph = who.phone.trim() && phoneNorm(who.phone);
  const E = gift ? { amount: !(+amount > 0) && 'Впиши суму сертифіката', price: cost === '' && 'Впиши, скільки заплатили', till: +cost > 0 && !till && 'Обери, як заплатили', months: (months === '' || months === 0) && 'Впиши, скільки місяців діє' } : { name: !who.client && !who.name.trim() && 'Обери клієнта або впиши імʼя', phone: !who.client && who.phone.trim() && !ph && phoneHint(who.phone), type: !t && 'Обери абонемент', price: cost === '' && 'Впиши, скільки заплатили', till: +cost > 0 && !till && 'Обери, як заплатили' }, bad = k => tried && E[k];
  const save = async () => {
    if (wrong(E, setTried)) return;
    const mine = own && forName.trim() === own.name, body = { kind, price: +cost, note: note.trim() || null, ...(date !== today && { date }), ...(+cost > 0 && { till }), ...(gift ? { amount: +amount, months, for_name: forName.trim() || null, ...(mine && { client_id: own.id }) } : { type_id: t.id, ...(who.client ? { client_id: who.client.id } : { client: { name: who.name.trim(), phone: ph || null } }) }) }, s = JSON.stringify(body);
    if (key.current.s !== s) key.current = { s, k: uuid() };
    const r = await attempt(() => rpc('sell_pass', { p_business_id: biz.id, p: { ...body, key: key.current.k } })); if (r) { touch(); setDone(r); }
  };
  if (done) return <Sold p={done} onDone={back} />;
  const none = !gift && types && !types.length;
  return <Screen close={back} class="ln" title={gift ? 'Продати сертифікат' : 'Продати абонемент'} bar={(gift || types?.length > 0) && <Btn style="width:100%" onClick={save}>{cost === '' ? 'Продати' : `Продати за ${money(+cost, c$)}`}</Btn>}>
    {own && <div style="margin-bottom:16px"><Segmented label="Що продаєш" value={kind} options={[['visits', 'Абонемент'], ['money', 'Сертифікат']]} onChange={pick} /></div>}
    {gift ? <><div class="col g8"><div data-k="amount"><Sum label="Сума сертифіката" value={amount} error={bad('amount')} onInput={setAmount} /></div><Field label="Для кого, необовʼязково" value={forName} maxLength={120} placeholder="Імʼя буде на картці" autocomplete="off" onInput={setFor} /></div>{own && forName.trim() === own.name && <p class="sm dim" style="padding:6px 16px 0">Сертифікат буде в картці цього клієнта.</p>}<Sec>Скільки діє</Sec><div data-k="months"><Months value={months} onChange={setMonths} />{bad('months') && <div class="bad-t" role="alert">{E.months}</div>}</div></>
      : !types ? e ? <Fail e={e} retry={load} /> : <Skeleton h={76} n={3} /> : none ? <Empty icon="ticket" title="Ще немає абонементів" text={isAdmin ? 'Спершу створи хоча б один: назва, скільки візитів і ціна' : 'Їх створює власник бізнесу'}>{isAdmin && <Btn icon="plus" onClick={() => go('passtype', {}, { replace: true })}>Створити абонемент</Btn>}</Empty>
      : <><div data-k="type" class="col g8" role="group" aria-label="Абонемент">{types.map(x => <button type="button" key={x.id} class="ps-pick" aria-pressed={type === x.id} onClick={() => { setType(x.id); setPrice(null); }}><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{x.name}</span><span class="sm" style="display:block;margin-top:2px">{visitsN(x.visits)}, {x.months ? `діє ${monthsN(x.months)}` : 'без терміну'}</span><span class="sm cut" style="display:block">{scope(x.service_ids, m)}</span></span><b class="t2" style="white-space:nowrap">{money(x.price, c$)}</b><i><Icon n="check" s={16} w={2.2} /></i></button>)}</div>{bad('type') && <div class="bad-t" role="alert">{E.type}</div>}
        <Sec>Кому</Sec><div data-k="name"><ClientPick v={who} set={x => setWho(o => ({ ...o, ...x }))} bad={{ name: bad('name'), phone: bad('phone') }} /></div></>}
    {(gift || types?.length > 0) && <><Sec>Оплата</Sec><div class="col g8"><div data-k="price"><Sum label="Скільки заплатили" value={cost} error={bad('price')} onInput={setPrice} /></div>{+cost > 0 && <div data-k="till"><TillPick label="Як заплатили?" value={till} onChange={setTill} error={bad('till')} /></div>}
      <button type="button" class="fld" style="width:100%;text-align:left;display:flex;align-items:center" onClick={() => setCal(true)}><span class="grow" style="font-size:16px;color:var(--ink)"><span class="xs dim" style="display:block">Коли продали</span><span style="display:block;line-height:28px">{date === today ? 'Сьогодні' : day(date, today)}</span></span><Icon n="calendar" s={20} /></button>
      <Field label="Нотатка, необовʼязково" value={note} maxLength={500} placeholder={gift ? 'Хто купив' : 'Наприклад, зі знижкою для подруги'} autocomplete="off" onInput={setNote} /></div></>}
    {cal && <MonthSheet title="Коли продали" value={date} max={today} onPick={setDate} onClose={() => setCal(false)} />}
  </Screen>;
}, desk);
function Sold({ p, onDone }) {
  const { cfg, today } = useApp(), c$ = cfg.business.currency, gift = p.kind === 'money';
  return <Screen bar={<Btn style="width:100%" onClick={onDone}>Готово</Btn>}><div role="status" class="row g12" style="margin:4px 4px 20px"><span class="av" style="width:48px;height:48px;background:var(--lem)"><Icon n="check" s={24} w={2} /></span><h1 class="h1">Продано</h1></div>
    {gift ? <><CertCard p={p} /><CertActions p={p} /><p class="sm dim" style="padding:14px 4px 0;line-height:20px">Надішли код тому, хто отримає подарунок. Коли людина прийде, відкрий її запис, натисни «Сертифікат» і введи код. Вартість візиту спишеться, решта грошей залишиться на сертифікаті.</p></>
      : <><section class="card"><div class="t1" style="overflow-wrap:anywhere">{p.name}</div><p class="dim" style="margin-top:4px;overflow-wrap:anywhere">{p.client_name}</p><div class="ps-kv" style="margin-top:12px;border-top:1px solid var(--line)"><span class="sm dim">Заплатили</span><span>{money(p.price, c$)}</span></div><div class="ps-kv"><span class="sm dim">Візитів</span><span>{p.visits}</span></div><div class="ps-kv"><span class="sm dim">Термін</span><span>{until(p, today)}</span></div></section><p class="sm dim" style="padding:14px 4px 0;line-height:20px">Коли клієнт прийде, відкрий його запис і натисни «Списати з абонемента».</p></>}</Screen>;
}
export const SCREENS = { passes: List, passtype: Type, passsell: Sell };
