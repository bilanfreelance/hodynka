// Перший крок оренди: тонкий рядок із назвою, вкладки «Подобово / Погодинно», відбір і картка обраного обʼєкта
import { useEffect, useState } from 'preact/hooks';
import { Btn, Icon, cx } from '../../shared/ui.jsx'; import { BizLogo } from '../../shared/photo.jsx'; import { cnt, money } from '../../shared/dates.js'; import { Call } from '../contacts.jsx';
import { EN, setLang } from '../lang.js'; import { nb, openNow, place } from '../lib.js'; import { BASE, EMBED, href, outside } from '../lib.js'; import { WORD } from '../../shared/territory-groups.js'; import { useWide } from '../parts.jsx'; import { AboutBar } from '../book.jsx'; import { Packs } from './place.jsx';
import { freeFor, AMEN, Amens, KINDS, Photos, Thumb, fits, inPrice, kindIcon, nameIn, Near, nights, rateIn, room, stayCost, why, whose } from './kit.jsx'; import { Chosen as Picks, HourRows, asWord, goodsOf, onlyDay, split, weekText } from './extras.jsx'; import { notNow } from './places.jsx'; import { Extras } from './add.jsx';

/** Тонкий рядок над бронюванням: логотип, назва, місто й чи відчинено, дзвінок, «Мої записи», мова */
export const Band = ({ biz, off }) => { const o = off ? 'Немає інтернету, показуємо збережене' : openNow(biz.hours, biz.tz, biz.more?.shut), p = place(biz); return <header class="bd-h">{biz.logo && <BizLogo biz={biz} s={44} />}<div class="grow"><h1 class="t1 cut" translate="no">{biz.name}</h1>{(p || o) && <p class="sm dim cut">{o}{p && <span class="bd-p">{o ? ' · ' : ''}{p}</span>}</p>}</div>
  <Call /><a class="callb bd-m" aria-label="Мої записи" title="Мої записи" {...(EMBED ? { href: BASE + '#me', ...outside } : href(BASE + '#me'))}><Icon n="user" s={20} /><span>Мої записи</span></a><button type="button" class="callb bd-l" lang={EN ? 'uk' : 'en'} aria-label={EN ? 'Українською' : 'In English'} onClick={() => setLang(EN ? 'uk' : 'en')}>{EN ? 'УКР' : 'EN'}</button><AboutBar biz={biz} /></header>; };

/** «сауна, альтанка»: що саме беруть у цій вкладці, зі справжнього переліку власника */
const kindsLine = l => { const k = [...new Set(l.map(u => u.kind))]; return k.map(x => l.filter(u => u.kind === x).length > 1 || !WORD[x] ? (KINDS[x] || 'інше').toLowerCase() : WORD[x]).slice(0, 3).join(', '); };
let was = null;                                      // де стояла підсвітка: після переходу вона доїжджає, а не стрибає
export function Ways({ value, pick, night, hour }) {
  const [v, set] = useState(was || value), l = [['stay', 'Подобово', kindsLine(night)], ['hour', 'Погодинно', kindsLine(hour)]]; useEffect(() => { const t = requestAnimationFrame(() => { set(value); was = value; }); return () => cancelAnimationFrame(t); }, [value]);
  return <div class={cx('wy', v)} role="group" aria-label="Як бронюєте"><i />{l.map(([k, t, s]) => <button type="button" key={k} class={k} aria-pressed={v === k} aria-label={`${t}: ${s}`} onClick={() => k !== value && pick(k)}>
    {k === 'stay' ? <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path class="mo" d="M22.500 16.800A9.200 9.200 0 1 1 12.200 5a7.400 7.400 0 0 0 10.300 11.800z" /><path class="st" d="M20.800 4.500l.900 2.300 2.300.900-2.300.900-.900 2.300-.900-2.300-2.300-.900 2.300-.900z" /></svg> : <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="9.500" /><path class="hh" d="M14 14h4" /><path class="mh" d="M14 14V7.800" /></svg>}
    <span><b>{t}</b><small class="clamp2">{s}</small></span></button>)}</div>;
}

/** Відбір: показуємо лише те, що є хоч в одного й не в усіх, інакше кнопка нічого не змінює */
const WISH = [['pets', 'paw', 'З тваринами', u => u.rules?.pets], ['smoking', 'smoke', 'Можна курити', u => u.rules?.smoking], ['drinks', 'cup', 'Можна зі своїм алкоголем', u => u.rules?.drinks], ['party', 'music', 'Можна святкувати', u => u.rules?.party], ['kids', 'kid', 'Можна з дітьми', u => u.rules?.kids !== false]];
export const wishesOf = units => { const n = f => units.filter(f).length, some = f => n(f) > 0 && n(f) < units.length, tags = [...new Set(units.flatMap(u => u.tags || []))]; return [...WISH, ...Object.keys(AMEN).map(a => ['a:' + a, a, AMEN[a], u => u.amenities.includes(a)]), ...tags.map(t => ['t:' + t, 'sparkle', t, u => (u.tags || []).includes(t)])].filter(w => some(w[3])); };
export const fitsWish = (list, on) => u => list.every(([k, , , f]) => !on.includes(k) || f(u));
/** Погодинне: ще й за кількістю гостей, бо їх тут окремо не питають */
export const wishesHour = units => [...[...new Set(units.filter(u => !u.shared && u.guests).map(u => u.guests))].sort((a, b) => a - b).slice(1).slice(-3).map(n => ['g:' + n, 'users', `Від ${n} гостей`, u => u.shared || u.guests >= n]), ...wishesOf(units)];
/** Відбір у тому самому рядку, що й вкладки (children) чи поля дат: кругла кнопка, вибір розкривається нижче. Без них: кнопка словом */
export function Wishes({ list, on, set, left, of, children }) {
  const [open, show] = useState(false); if (!list.length) return children ? <div class="fl"><div class="fl-r">{children}</div></div> : null; const flip = k => set(on.includes(k) ? on.filter(x => x !== k) : [...on, k]), n = on.length > 0 && <b class="fl-n">{on.length}</b>, seen = open ? list : list.filter(w => on.includes(w[0]));
  return <div class="fl"><div class="fl-r">{children}<button type="button" class={children ? cx('fl-b', open && 'open') : 'chip'} aria-expanded={open} aria-label={children ? `Фільтри${on.length ? `, обрано ${on.length}` : ''}` : undefined} title="Фільтри" onClick={() => show(!open)}><Icon n="filter" s={children ? 22 : 20} />{!children && 'Фільтри'}{n}</button></div>
    {seen.length > 0 && <div class={cx('fl-c', open && 'open')} role="group" aria-label="Фільтри">{seen.map(([k, ic, t]) => <button type="button" key={k} class="chip" aria-pressed={on.includes(k)} aria-label={open ? undefined : `Прибрати фільтр: ${t}`} onClick={() => flip(k)}><Icon n={ic} s={18} /><span>{t}</span>{on.includes(k) && <Icon n="x" s={16} />}</button>)}{on.length > 0 && <span class="sm fl-s" role="status">{left ? `Підходить ${left} з ${of}` : 'Нічого не підходить'}<button type="button" class="lnk" onClick={() => set([])}>Скинути</button></span>}</div>}</div>;
}
/** Обраний на карті обʼєкт: що це, скільки коштує, чи вільний, що до нього додати і за що саме платити. Усе додається тут же, на цій сторінці.
    host = житло, до якого додаємо погодинне; st = {hrs, adds, set}; q = відповідь бази з повною сумою; want = що додамо, щойно вистачить даних */
export function Chosen({ biz, u, r, n, near, all, tell, add, host, st, drop, q, busy, want, words, g, from, to, w, flip, mine = [], more, pk, svcs, lost, who }) {
  const wide = useWide('(min-width:900px)'), cur = biz.currency, h = u.by === 'hour', bad = r && !r.free, open = u.access === 'free', spot = u.kind === 'spot', inc = h && inPrice(u, host), odd = h && notNow(u), only = u.access === 'stay', near1 = only && biz.units.filter(x => u.for_units.includes(x.id)).map(x => `«${x.name}»`).join(', ');
  const [own, shared, hours] = h ? [[], [], []] : split(biz, u), goods = h ? [] : goodsOf(biz, u), zero = x => inPrice(x, u) || !x.shared && freeFor(x, u), gift = [...own, ...hours].filter(zero), paid = [...own, ...hours].filter(x => !zero(x));
  const wk = h && (open || inc && u.shared) && !spot && (weekText(u, biz) || 'Відчинено весь час'), rows = h ? null : { biz, u, add, drop, all: st.hrs, lines: q?.lines, adds: st.adds, flip };
  const slot = q?.why === 'SLOT_TAKEN' || q?.why === 'OUTSIDE_HOURS', no = x => slot && (x.whole ? q.hint?.slice(0, 10) === from : q.hint?.slice(0, 16) === x.start) && why(q), later = h || n ? [] : [...new Set([...paid.map(x => x.name.toLowerCase()), ...goods.map(x => x.name.toLowerCase())])].slice(0, 5);
  return <article class={cx('su-pk tm-c', bad && 'off')} key={u.id}><div class="su-h"><Thumb u={u} off={bad} /><span class="grow"><b class="t1" style="display:block;overflow-wrap:anywhere">{h && host ? nameIn(u, host, biz.units) : u.name}</b>{!spot && <span class="t2 tm-pr">{odd ? odd : h ? rateIn(u, host, cur) : n > 0 && r?.free && stayCost(q) > 0 ? `${nb(money(stayCost(q), cur))} за ${nights(n)}` : `від ${nb(money(u.price, cur))} за ніч`}</span>}{!spot && !odd && !open && !(h && inc) && <span class="sm dim" style="display:block">{h ? room(u) : fits(u.guests)}</span>}{h && whose(u) && <span class="sm dim" style="display:block">{whose(u)}</span>}{h && only && !inc && !host && <span class="tm-on"><Icon n="key" s={16} />{near1 ? `Лише для гостей ${near1}` : 'Лише разом із проживанням'}</span>}</span>{all && <button type="button" class="rb" aria-label={h ? 'Закрити' : 'Показати всі'} onClick={all}><Icon n="x" s={20} /></button>}</div>
    {u.note && <p class="sm" translate="no">{u.note}</p>}<Photos u={u} />
    {r && r.free && <p class="tm-ok"><Icon n="check" s={18} /><b>Вільно на ваші дати</b></p>}
    {bad && <><p class="su-y"><Icon n="calendar" s={18} />{why(r, u)}</p><Near list={r.near} cur={cur} pick={near} />{r.why === 'DATES_TAKEN' && tell}</>}
    {!h && want && !bad && <p class="tm-tip" role="status" style="margin:0"><Icon n="calendar" s={18} /><span>{`${want}: оберіть дати в календарі нижче, і одразу зʼявиться вільний час.`}</span></p>}
    <Amens biz={biz} u={u} few={wide ? 99 : 6} key={wide} more={shared.filter(asWord).map(x => [kindIcon(x), `${x.name} (спільне)`])} />
    {!bad && who}
    {!bad && !h && <HourRows list={[...gift, ...shared.filter(x => !asWord(x))]} {...rows} />}
    {!bad && !h && n > 0 && pk && <Packs {...{ biz, u, n, w, ...pk }} left={q?.package_left || {}} hoursOf={add} guests={g} line={q?.lines?.find(l => l.kind === 'package')} />}
    {!bad && !h && n > 0 && <Extras {...{ biz, u, goods, add, from, to, w }} rows={{ ...rows, bad: no }} hours={paid} hrs={st.hrs} adds={st.adds} set={st.set} inPack={pk?.pack?.parts.addons.map(x => x.id) || []} guests={g} fold={!wide} />}
    {!bad && !h && n > 0 && svcs?.(no)}
    {!bad && !h && !n && later.length > 0 && <p class="tm-tip" style="margin:0"><Icon n="calendar" s={18} /><span>{`Оберіть дати, і тут зʼявиться, що можна додати: ${later.join(', ')}.`}</span></p>}
    {lost > 0 && <p class="sm dim">{cnt(lost, 'обраний час не потрапляє', 'обрані години не потрапляють', 'обраних годин не потрапляють')} в нові дати, тому в суму не входить.</p>}
    {!bad && !h && q && !q.ok && q.why && <p class="su-y" role="alert"><Icon n="bell" s={18} />{why(q, u)}</p>}
    {!bad && !h && q?.ok && <section class="ils tm-sum" aria-label="Сума" aria-busy={busy}><div class="il-all"><span>Разом</span><span aria-live="polite">{money(q.total, cur)}</span></div>{q.deposit > 0 && <p class="sm dim">{`Застава ${nb(money(q.deposit, cur))} окремо. Повертають після виїзду, якщо все ціле.`}</p>}</section>}
    {mine.length > 0 && <div><p class="tm-ok"><Icon n="check" s={18} /><b>{`Уже додано до «${host.name}»`}</b></p><Picks list={mine} name={u.name} drop={drop} lines={q?.lines} cur={cur} /></div>}
    {wk && <p class="tm-ok"><Icon n="clock" s={18} /><span>{wk}</span></p>}
    {inc && <p class="tm-ok"><Icon n="check" s={18} /><span>Входить у проживання. Окремо бронювати не треба.</span></p>}{inc && u.loungers > 0 && <p class="sm dim">{u.lounger_price > 0 ? `Лежаки: ${nb(money(u.lounger_price, cur))} за кожен` : 'Лежаки безкоштовно'}</p>}
    {h && want && <p class="tm-tip" role="status" style="margin:0"><Icon n={host ? 'calendar' : 'map'} s={18} /><span>{host ? 'Оберіть дати в календарі нижче, і тут одразу зʼявиться вільний час.' : 'Тепер оберіть, де житимете: на карті або після вибору дат.'}</span></p>}
    {h && !open && !inc && !odd && <Btn class="m full" onClick={() => add(u)}><Icon n={!host && only ? 'home' : 'plus'} s={18} />{!host && only ? words.first : onlyDay(u) ? mine.length ? 'Прибрати' : 'Додати до проживання' : mine.length && !mine.some(x => x.later) ? 'Замовити ще' : 'Обрати час'}</Btn>}{more}</article>;
}
/** Торкнулися на карті, а дат ще немає: короткий рядок угорі (фото, назва, ціна), подробиці за бажанням, далі календар або одне запитання */
export function Tapped({ biz, u, close, say, children }) {
  const [open, show] = useState(false), h = u.by === 'hour', cur = biz.currency, whom = h && whose(u);
  return <article class="su-pk tm-c tp" key={u.id}><div class="su-h"><Thumb u={u} /><span class="grow"><b class="t1" style="display:block;overflow-wrap:anywhere">{u.name}</b><span class="t2 tm-pr">{h ? rateIn(u, null, cur) : `від ${nb(money(u.price, cur))} за ніч`}</span><span class="sm dim" style="display:block">{h ? room(u) : fits(u.guests)}</span><button type="button" class="lnk sm" aria-expanded={open} onClick={() => show(!open)}>{open ? 'Згорнути' : 'Що тут є'}</button></span><button type="button" class="rb" aria-label="Прибрати" onClick={close}><Icon n="x" s={20} /></button></div>
    {open && <>{u.note && <p class="sm" translate="no">{u.note}</p>}{whom && <p class="sm dim">{whom}</p>}<Photos u={u} /><Amens biz={biz} u={u} few={99} /></>}
    {say && <p class="tm-tip" role="status" style="margin:0"><Icon n={h ? 'check' : 'hourglass'} s={18} /><span>{say}</span></p>}{children}</article>;
}
