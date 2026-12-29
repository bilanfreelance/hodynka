// Що можна додати за доплату: плитки з плюсом і віконце «скільки». Однакове в картці будиночка, на другому кроці й на сторінці бронювання
import { useState } from 'preact/hooks';
import { Btn, Icon, Round, Sheet, cx } from '../../shared/ui.jsx'; import { ICONS } from '../../shared/icons.js'; import { WD, WDF, dayNum, dm, full, money, wd } from '../../shared/dates.js';
import { perPiece, pieces, FREE_QTY } from '../../shared/piece.js'; import { cutText, mealIcon, mealDays, mealOpen, portions } from '../../shared/meals.jsx'; import { Field2 } from '../parts.jsx';
import { nb } from '../lib.js'; import { Count, addText, freeFor, inPrice, kindIcon, rateIn } from './kit.jsx'; import { isOwn } from '../../shared/territory-groups.js'; import { HourRows } from './extras.jsx';

const PER = { once: '', night: ' за добу', guest: ' з гостя', guest_night: ' з гостя за добу', hour: ' за годину' };
export const goodIcon = a => a.meal ? mealIcon(a) : ICONS[a.icon] ? a.icon : 'sparkle';
/** «220 ₴ за порцію» */
export const goodPrice = (a, cur) => nb(money(a.price, cur)) + (a.meal ? ' за порцію' : a.piece ? ' ' + perPiece(a.piece) : PER[a.per] || '');
/** Їжа: скільки порцій у який день. v.by = {день: порцій}; чого там немає, те на всіх гостей */
export const mealBy = (days, v, guests) => days.map(x => ({ ...x, n: Math.min(v?.by?.[x.i] ?? guests, guests) }));
/** Що піде в базу про їжу: порожньо, якщо жодної порції */
export const mealWant = (a, v, guests, from, to, w) => { const l = mealBy(mealDays(a, from, to, w).filter(x => mealOpen(a, x.d, w.now)), v, guests).filter(x => x.n > 0); if (!l.length) return null; const top = Math.max(...l.map(x => x.n)); return { id: a.id, qty: top, days: l.map(x => x.i), ...(l.some(x => x.n < top) && { by: Object.fromEntries(l.map(x => [x.i, x.n])) }), ...(v?.wish?.trim() && { wish: v.wish.trim() }) }; };

/** Плитка: іконка, назва, ціна під нею, плюс у колі. Додане: зелений контур, галочка, «Додано» */
export const Tile = ({ icon, name, price, on, note, off, more, id, onClick }) => <button type="button" id={id} class={cx('adt', on && 'on', off && 'off')} aria-pressed={off || more ? undefined : !!on} disabled={off} onClick={onClick}><span class="adt-i"><Icon n={icon} s={20} /></span><span class="adt-t"><b>{name}</b><small>{on ? <><em>Додано</em>{note && `, ${note}`}</> : note || price}</small></span><span class="adt-p"><Icon key={(on || off) && !more ? 1 : 0} n={(on || off) && !more ? 'check' : 'plus'} s={18} w={on ? 2.2 : 1.8} /></span></button>;

/** Їжа по днях: одна кількість на день, а самі дні квадратиками по тижнях. Торкнулися: день без їжі або знову з нею; в «окремих днях» торкання відкриває свою кількість */
function MealPick({ days, by, setBy, guests, lim }) {
  const vals = days.map(x => by[x.i] || 0).filter(Boolean), most = vals.length ? [...vals].sort((a, b) => vals.filter(x => x === b).length - vals.filter(x => x === a).length || b - a)[0] : guests;
  const [q, setQ] = useState(most), [diff, setDiff] = useState(null), on = days.filter(x => by[x.i] > 0), d = diff && days.find(x => x.i === diff), all = f => setBy(Object.fromEntries(days.map(x => [x.i, f(x)])));
  const cells = [...Array(wd(days[0].d) - 1).fill(null), ...days], more = x => { setBy(o => Object.fromEntries(days.map(y => [y.i, o[y.i] && o[y.i] === Math.min(q, lim(y)) ? Math.min(x, lim(y)) : o[y.i] || 0]))); setQ(x); };
  return <><Count label="Порцій на день" sub={guests > 1 ? `Вас ${guests}` : null} value={q} min={1} max={guests} set={more} />
    <div class="row ml-h"><span class="grow t2">{diff == null ? `Дні: ${on.length} з ${days.length}` : 'Натисніть день, щоб змінити'}</span>{diff == null && <button type="button" class="lnk sm" onClick={() => all(x => on.length ? 0 : Math.min(q, lim(x)))}>{on.length ? 'Очистити' : 'Усі дні'}</button>}{diff == null && on.length > 0 && on.length < days.length && <button type="button" class="lnk sm" onClick={() => all(x => by[x.i] || Math.min(q, lim(x)))}>Усі дні</button>}</div>
    <div class="ml-g" role="group" aria-label="Дні">{WD.map((x, i) => <span class="xs dim" aria-label={WDF[i]} key={x}>{x}</span>)}{cells.map((x, i) => { if (!x) return <i key={'e' + i} />; const n = by[x.i] || 0, no = lim(x) < 1; return <button type="button" key={x.i} disabled={no} aria-pressed={n > 0} aria-label={`${full(x.d)}: ${n ? portions(n) : 'без їжі'}`} class={cx(diff === x.i && 'cur')} onClick={() => diff == null ? setBy(o => ({ ...o, [x.i]: n ? 0 : Math.min(q, lim(x)) })) : setDiff(x.i)}><b>{dayNum(x.d)}</b><small>{n && n !== q ? `× ${n}` : i === cells.findIndex(Boolean) || dayNum(x.d) === 1 ? dm(x.d).split(' ')[1].slice(0, 3) : ''}</small></button>; })}</div>
    {days.length > 1 && guests > 1 && (diff == null ? <button type="button" class="lnk sm ml-d" onClick={() => setDiff(days[0].i)}>Інша кількість в окремі дні</button> : <div class="ml-o"><Count label={dm(d.d)} sub={full(d.d).split(',')[0]} value={by[d.i] || 0} min={0} max={lim(d)} set={x => setBy(o => ({ ...o, [d.i]: x }))} /><button type="button" class="lnk sm" onClick={() => setDiff(null)}>Готово з окремими днями</button></div>)}</>;
}

/** Скільки: дрова пачками, сніданки по днях. ask(v | null): зберегти або прибрати. sum(v): скільки це коштує; more: пізніше додати можна лише max */
export function AddSheet({ a, v, ask, close, cur, guests, from, to, w, word = 'Додати', max = a.max_qty, busy, info }) {
  const days = a.days || (a.meal ? mealDays(a, from, to, w).filter(x => mealOpen(a, x.d, w.now)) : []), [by, setBy] = useState(() => Object.fromEntries(mealBy(days, v, guests).map(x => [x.i, Math.min(x.n, x.left ?? x.n)]))), [n, setN] = useState(v && !a.meal ? v : 1), [wish, setWish] = useState(v?.wish || '');
  const all = days.reduce((s, x) => s + (by[x.i] || 0), 0), k = a.meal ? all : n, mul = a.meal ? 1 : a.times ?? ({ night: w.nights, guest: guests, guest_night: guests * w.nights }[a.per] || 1), sum = a.price * k * mul, top = Math.min(max, FREE_QTY), was = !!v, lim = x => Math.min(guests, x.left ?? guests);
  return <Sheet title={a.name} sub={goodPrice(a, cur) + (a.meal ? `, о ${a.serve}` : '')} onClose={close} footer={<><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1">{money(sum, cur)}</div><div class="sm dim">{a.meal ? portions(all) : a.piece ? pieces(n, a.piece) : mul > 1 ? `${n * mul} × ${nb(money(a.price, cur))}` : 'за все проживання'}</div></div>{was && <Btn kind="sec" class="m" onClick={() => { ask(null); close(); }}>Прибрати</Btn>}<Btn class="m" busy={busy} disabled={!k} onClick={async () => { if (await ask(a.meal ? { by, ...(wish.trim() && { wish: wish.trim() }) } : n) !== false) close(); }}>{was ? 'Зберегти' : word}</Btn></>}>
    {a.note && <p class="p" style="margin-bottom:10px;overflow-wrap:anywhere" translate="no">{a.note}</p>}{info}
    {a.meal ? !days.length ? <p class="note"><Icon n="clock" s={20} /><span>{`На дати вашого проживання вже не замовити. ${cutText(a)}.`}</span></p> : <><MealPick {...{ days, by, setBy, guests, lim }} />
      <div class="form" style="margin-top:12px"><Field2 id="wish" as="textarea" rows={2} maxLength={200} label="Побажання або алергія, необовʼязково" placeholder="Наприклад, без горіхів" value={wish} onInput={setWish} /></div><p class="sm dim" style="margin:10px 4px 0">{cutText(a)}.</p></>
      : top > 1 ? <Count label="Скільки" value={n} min={1} max={top} set={setN} /> : null}</Sheet>;
}

/** Чи потрібне віконце, чи вистачить одного дотику */
export const asks = a => !!a.meal || a.max_qty > 1 || !!a.piece;
/** «2 пачки», «6 порцій»: що саме додано */
export const goodNote = (a, v, guests, from, to, w) => { if (!v) return ''; if (a.meal) { const n = from && to ? mealBy(mealDays(a, from, to, w).filter(x => mealOpen(a, x.d, w.now)), v, guests).reduce((s, x) => s + x.n, 0) : 0; return n ? portions(n) : 'на всі дні'; } return a.piece ? pieces(v, a.piece) : v > 1 ? `${v} шт.` : ''; };

/** Гостей побільшало, а порцій лишилося, скільки було: { n, by } або null. v.g = скільки гостей було, коли їх обирали */
export const mealShort = (a, v, guests) => { const l = Object.values(v?.by || {}).filter(Boolean), n = l.length ? Math.max(...l) : 0; return a.meal && n && v.g < guests && n < guests ? { n, by: Object.fromEntries(Object.entries(v.by).map(([k, x]) => [k, x === n ? guests : x])) } : null; };
/** goods: додаткові послуги, hours: платне погодинне. rows: що передати рядкам із часом. few: на телефоні спершу лише стільки */
export function Extras({ biz, u, goods, hours, hrs, adds, set, add, rows, inPack = [], guests, from, to, w, few = 0, fold, title = 'Можна додати за доплату', sub }) {
  const [all, more] = useState(false), [open, setOpen] = useState(null), cur = biz.currency, mine = hours.filter(h => isOwn(h, u) || hrs.some(x => x.unit_id === h.id)), rest = hours.filter(h => !mine.includes(h));
  const near = mine.filter(h => isOwn(h, u)), got = mine.filter(h => !near.includes(h)), all4 = [...got, ...rest], l = goods.map(a => ({ a, id: a.id, on: !!adds[a.id] })), idle = l.filter(x => !x.on).length, min = fold ? 2 : few, hide = !all && min > 0 && Math.min(idle, l.length - min) > 1, shown = hide ? [...l.filter(x => x.on), ...l.filter(x => !x.on)].slice(0, Math.max(min, l.length - idle)) : l, low = goods.map(a => ({ a, x: !inPack.includes(a.id) && mealShort(a, adds[a.id], guests) })).filter(y => y.x);
  if (!l.length && !hours.length) return null;
  const put = (a, v) => set({ ...adds, [a.id]: v || 0 }), tap = a => !asks(a) ? put(a, adds[a.id] ? 0 : 1) : a.meal && !(from && to) ? put(a, adds[a.id] ? 0 : {}) : setOpen(a);
  return <section class="adt-s" aria-label={title}><h3 class="t1">{title}</h3>{sub && <p class="sm dim">{sub}</p>}
    {near.length > 0 && <><h4 class="t2 adt-h">Біля вашого житла</h4><HourRows list={near} {...rows} /></>}
    {all4.length > 0 && <><h4 class="t2 adt-h">На території</h4><HourRows list={got} {...rows} />
      {rest.length > 0 && <div class="adt-g">{rest.map(h => <Tile key={h.id} icon={kindIcon(h)} name={addText(h)} price={freeFor(h, u) || inPrice(h, u) ? 'Для вас безкоштовно' : rateIn(h, u, cur)} onClick={() => add(h)} />)}</div>}</>}
    {l.length > 0 && hours.length > 0 && <h4 class="t2 adt-h">Додаткове</h4>}
    {shown.length > 0 && <div class="adt-g">{shown.map(({ a, id, on }) => inPack.includes(id) ? <Tile key={id} icon={goodIcon(a)} name={a.name} off note="Уже входить у пакет" /> : <Tile key={id} icon={goodIcon(a)} name={a.name} price={goodPrice(a, cur)} on={on} note={on ? goodNote(a, adds[id], guests, from, to, w) : ''} onClick={() => tap(a)} />)}</div>}
    {low.map(({ a, x }) => <div class="st-n ml-w" role="status" key={a.id}><Icon n={goodIcon(a)} s={20} /><span class="grow"><b class="t2">{a.name}</b><small class="sm">{`Вас тепер ${guests}, а порцій ${x.n}`}</small></span><Btn class="dark s" onClick={() => put(a, { ...adds[a.id], by: x.by, g: guests })}>{`Зробити ${guests}`}</Btn><button type="button" class="su-gx" aria-label={`Лишити ${x.n}`} onClick={() => put(a, { ...adds[a.id], g: guests })}><Icon n="x" s={18} /></button></div>)}
    {hide && <button type="button" class="quiet adt-m" onClick={() => more(true)}>{`Показати ще ${l.length - shown.length}`}</button>}
    {open && <AddSheet key={open.id} a={open} v={adds[open.id]} ask={v => put(open, v && open.meal ? { ...v, g: guests } : v)} close={() => setOpen(null)} {...{ cur, guests, from, to, w }} />}</section>;
}
