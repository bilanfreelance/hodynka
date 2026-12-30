// Жива карта власника: де вільно, де живуть, де прибрати. Стан кожного обʼєкта рахує stateOf, картка обʼєкта одна на всю програму.
import { createPortal } from 'preact/compat'; import { ReplyBtn } from './reply.jsx'; import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'; import { usePan } from '../day/pan.js'; import { bakeQuiet } from './bake.js';
import { store, rpc } from '../../shared/api.js'; import { bigIfNot, photoUrl, thumbUrl } from '../../shared/config.js'; import { SnagSheet } from './care.jsx'; import { WD, addDays, cnt, dayNum, diffDays, dm, full, hm, mins, money, monthTitle, phoneFmt, relDay, time, wd } from '../../shared/dates.js';
import { Btn, Icon, Round, Sheet, Skeleton, calm, cx, tint } from '../../shared/ui.jsx'; import { useApp } from '../store.jsx'; import { Nav, Screen } from '../frame.jsx'; import { Head } from '../day/calendar.jsx';
import { Ava, MonthSheet, act, Retry, dayTitle, openAt, tel } from '../day/util.jsx'; import { MoneyChip } from '../day/marks.jsx'; import { STATES, Territory, useSheets } from '../../shared/territory.jsx'; import { dayOnlyStay, homeOf, hostOf, isSole, layout, stayOnly, plusText, rankOf } from '../../shared/territory-groups.js';
import { Count, DatesField, ICON, guestsOn, UnitDot, WARN, nightsText, range, upTo, useStays, whoText } from './dates.jsx'; import { BlockUnit } from './grid.jsx'; import { useMoves } from './go.jsx'; import { cleanDone } from './clean.jsx'; import { objectsOf } from './tidy.js'; import { KINDS, MANY } from './kit.jsx';
import './live.css';

/** Частка часу, що лишилася: погодинному від усього запису, житлу лише в день виселення (від півночі до години виселення) */
const left = (now, a, b) => { const M = x => diffDays('2024-01-01', x.slice(0, 10)) * 1440 + mins(x.slice(11, 16)); return Math.min(1, Math.max(0, (M(b) - M(now)) / Math.max(1, M(b) - M(a)))); };
const cap = t => t[0].toUpperCase() + t.slice(1), short = d => `${dayNum(d)}.${d.slice(5, 7)}`, alive = v => v.stay && !['cancelled', 'no_show', 'waitlisted'].includes(v.status);
/** Що стоїть на карті: житло з чаном поруч, будівля з номерами, окремі обʼєкти */
export const mapped = cfg => layout(objectsOf(cfg), cfg.business.houses || []).filter(n => n.map);
/**
 * Стан обʼєкта на день: {st: ключ STATES, t: підпис на карті, say: повним реченням, v: чиє проживання показуємо, hours: записи цього дня, next: найближче бронювання, after: хто заїде після виселення чи прибирання}.
 * Сьогодні рахуємо від цієї хвилини, інші дні цілком.
 */
export function stateOf(u, d, day, cfg, now) {
  const today = d.today, live = day === today, ids = [u.id, u.hour?.id].filter(Boolean), L = l => (l || []).filter(x => ids.includes(x.unit_id)), eve = day + 'T23:59', dawn = day + 'T00:00';
  const stays = d.stays.filter(v => alive(v) && v.stay.unit_id === u.id && (v.stay.state !== 'out' || day < today)).sort((a, b) => a.stay.from < b.stay.from ? -1 : 1), hours = [...L(d.hours), ...L(d.busy)].filter(h => h.local_start <= eve && h.local_end > dawn).sort((a, b) => a.local_start < b.local_start ? -1 : 1);
  const next = stays.find(v => v.stay.from > day), base = { hours, next, stays: d.stays }, off = L(d.blocks).find(b => live ? b.local_start <= now && b.local_end > now : u.by === 'night' ? b.local_start.slice(0, 10) <= day && b.local_end.slice(0, 10) > day : b.local_start <= dawn && b.local_end > day + 'T23:00');
  const out = x => ({ ...base, ...x }), cur = hours.find(h => h.local_start <= now && h.local_end > now), later = hours.find(h => h.local_start > now), dirty = live && d.clean.find(c => c.unit_id === u.id && c.state === 'dirty');
  if (u.access === 'free') return out({ st: undefined, t: u.kind === 'spot' ? '' : 'Для всіх', say: 'Безкоштовно для всіх, без запису' });
  if (isSole(u)) { const h = objectsOf(cfg).find(x => x.id === u.for_units[0]), s = h && stateOf(h, d, day, cfg, now); if (s) return out({ st: s.st === 'clean' ? 'free' : s.st, t: s.t, say: `Входить у ціну: ${h.name}. ${s.say}`, host: h }); }
  if (u.by === 'night') {
    // Хто тут цього дня: попередні гості, що виїхали раніше, не рахуються. День виселення: лише якщо ніхто інший уже не живе
    const was = v => v.stay.from < day || v.stay.from === day && (v.stay.state === 'in' || day < today), inn = stays.find(v => was(v) && v.stay.to > day) || stays.find(v => was(v) && v.stay.to === day) || live && stays.find(was), arr = stays.find(v => v.stay.from === day && v !== inn), s = inn?.stay, hrs = !live && hours.length > 0 && hours.map(h => `${time(h.local_start)}–${time(h.local_end)}`).join(', ');
    if (live && s && s.state === 'booked' && s.to > day) return out({ st: 'today', v: inn, t: 'Ще не приїхали', say: `Мали заселитися ${dm(s.from)}` });
    if (s && s.to > day) return out(live ? { st: 'in', v: inn, t: `Живуть до ${short(s.to)}`, say: `Живуть до ${dm(s.to)}` } : day < today ? { st: 'booked', v: inn, t: `Жили до ${short(s.to)}`, say: `Жили до ${dm(s.to)}` } : { st: 'booked', v: inn, t: `Зайнято до ${short(s.to)}`, say: `Заброньовано до ${dm(s.to)}` });
    if (live && s && s.to === day && s.state === 'in') { const h = s.late_out || s.check_out; return out({ st: 'out', ring: left(now, `${day}T00:00`, `${day}T${h}`), v: inn, after: arr, t: `Виселення до ${h}`, say: `Виселення сьогодні до ${h}` }); }
    if (off) return out({ st: 'closed', off, t: 'Закрито', say: off.reason ? `Закрито: ${off.reason}` : 'Закрито' });
    if (dirty) return out({ st: 'clean', after: arr, t: arr ? `Прибрати до ${arr.stay.check_in}` : 'Треба прибрати', say: arr ? `Прибрати до ${arr.stay.check_in}, сьогодні заселення` : 'Треба прибрати' });
    if (arr) return out({ st: live ? 'today' : 'booked', v: arr, t: `Заселення о ${arr.stay.check_in}`, say: `${live ? 'Заселення сьогодні' : 'Заселення'} від ${arr.stay.check_in}` });
    if (hrs) return out({ st: 'booked', t: hours.length > 1 ? `На години: ${hours.length}` : hrs, say: `Заброньовано на години: ${hrs}` });
    if (!live && s && s.to === day) { const h = s.late_out || s.check_out; return out({ st: 'free', v: inn, t: `Вільно з ${h}`, say: `Виселення до ${h}, потім вільно` }); }
  } else if (off) return out({ st: 'closed', off, t: 'Закрито', say: off.reason ? `Закрито: ${off.reason}` : 'Закрито' });
  if (u.shared) { const on = live ? hours.filter(h => h.local_start <= now && h.local_end > now) : hours, n = on.reduce((s, h) => s + (h.people || 1), 0), all = u.crowd && n >= u.crowd; return out({ st: all && live ? 'busy' : 'free', people: n, t: live ? n ? u.crowd ? `Зараз ${n} з ${u.crowd}` : `Зараз ${n}` : 'Вільно' : n ? `Записано ${n}` : 'Вільно', say: n ? `${live ? 'Зараз тут' : 'Записано'} ${cnt(n, 'людина', 'людини', 'людей')}${u.crowd ? ` з ${u.crowd}` : ''}` : live ? 'Зараз нікого' : 'Записів немає' }); }
  if (live && cur) return out({ st: 'busy', cur, ring: left(now, cur.local_start, cur.local_end), ...(x => ({ t: x, say: x }))(cur.local_end > eve ? `Зайнято до ${short(cur.local_end.slice(0, 10))}` : `Зайнято до ${time(cur.local_end)}`) });
  if (u.by === 'hour') {
    const gap = live && L(d.gaps).find(g => g.local_start <= now && g.local_end > now); if (gap || dirty) return out({ st: 'clean', gap: !!gap, t: gap ? `Прибирання до ${time(gap.local_end)}` : 'Треба прибрати', say: gap ? `Прибирання до ${time(gap.local_end)}` : 'Треба прибрати' });
    const open = openAt(cfg, u.resource_id, day), m = mins(now); if (!open.length || live && !later && m >= open[open.length - 1][1]) return out({ st: 'closed', t: 'Закрито', say: open.length ? `На сьогодні вже закрито, працює до ${hm(open[open.length - 1][1])}` : 'Цього дня не працює' });
    if (live && m < open[0][0]) return out({ st: 'free', t: `Від ${hm(open[0][0])}`, say: `Працює від ${hm(open[0][0])}` });
    if (live && later) return out({ st: 'free', later, t: `Вільно до ${time(later.local_start)}`, say: `Вільно до ${time(later.local_start)}` });
    if (!live && hours.length) return out({ st: 'booked', t: cnt(hours.length, 'запис', 'записи', 'записів'), say: `Є ${cnt(hours.length, 'запис', 'записи', 'записів')}` });
  }
  return out({ st: 'free', t: 'Вільно', say: next ? `Вільно до ${dm(next.stay.from)}` : 'Вільно' });
}

/** Дні з заселеннями чи записами на години: для крапок у вікні «Обери день» */
export const busyDays = biz => (from, to) => rpc('app_stays', { p_business_id: biz.id, p_from: from, p_to: to }).then(d => new Set([...d.stays.filter(alive).map(v => v.stay.from), ...(d.hours || []).filter(h => !h.stay).map(h => h.local_start.slice(0, 10))]));
const MORE = 45, FAR = 1100;
/** Дні вздовж карти: торкнись, і карта покаже той день. Гортається в обидва боки, нові дні дописуються самі; «Сьогодні» не зникає за край, а стає біля нього */
export function DayStrip({ day, set }) {
  const { today, biz } = useApp(), k = diffDays(today, day), [cal, open] = useState(false), [[lo, hi], span] = useState(() => [Math.min(-30, k - 20), Math.max(60, k + 40)]), [mon, setMon] = useState(day.slice(0, 7)), el = useRef(), from = useRef(null), idle = useRef(), go = by => el.current?.scrollBy({ left: by, behavior: calm() ? 'auto' : 'smooth' }), days = useMemo(() => Array.from({ length: hi - lo + 1 }, (_, i) => addDays(today, lo + i)), [today, lo, hi]);
  usePan(el, { only: true, dates: true });
  // Місце дня рахуємо за сусідом: сама кнопка «Сьогодні» прилипає до краю
  const at = x => { const i = diffDays(today, x) - lo, l = el.current.querySelectorAll('[data-d]'), n = l[i + 1]; return n ? n.offsetLeft - l[i].offsetWidth - 6 : 0; }, show = (x, soft) => { const e = el.current, p = at(x), w = e.clientWidth, to = x === today ? p : p - (k >= 0 ? 90 : 12); if (!soft) e.scrollLeft = to; else if (p < e.scrollLeft + (x === today ? 0 : 84) || p > e.scrollLeft + w - 60) go(to - e.scrollLeft); };
  useLayoutEffect(() => { show(day); }, []);
  useEffect(() => { if (k < lo || k > hi) span([Math.min(lo, k - 20), Math.max(hi, k + 40)]); }, [day]); const first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return; } if (k >= lo && k <= hi) show(day, true); }, [day, k < lo || k > hi]);
  // Дописали дні зліва: те, що на екрані, лишається на місці
  useLayoutEffect(() => { if (from.current != null) { el.current.scrollLeft += el.current.scrollWidth - from.current; from.current = null; } }, [lo]);
  const look = () => { const e = el.current; if (!e) return; const x = e.scrollLeft; clearTimeout(idle.current); if (e.scrollWidth - x - e.clientWidth < 1200 && hi < FAR) span(([a, b]) => [a, Math.min(FAR, b + MORE)]); idle.current = setTimeout(() => { if (el.current && e.scrollLeft < 900 && lo > -FAR) { from.current = e.scrollWidth; span(([a, b]) => [Math.max(-FAR, a - MORE), b]); } }, 90);
    const mid = x + 100, l = e.querySelectorAll('[data-d]'); let a = 0, b = l.length - 1; while (a < b) { const c = a + b >> 1, n = l[c + 1]; if (!n || n.offsetLeft > mid || n.dataset.d === today) { if (n?.dataset.d === today && l[c + 2]?.offsetLeft <= mid) a = c + 1; else b = c; } else a = c + 1; } const m = l[a].dataset.d.slice(0, 7); setMon(m); };
  useEffect(() => () => clearTimeout(idle.current), []);
  const page = d => go(d * Math.max(160, el.current.clientWidth - 120));
  return <div class="lv-dw"><button type="button" class="lv-c" aria-label={`${monthTitle(mon + '-01')} ${mon.slice(0, 4)}. Обрати іншу дату`} onClick={() => open(true)}><Icon n="calendar" s={18} /><small key={mon}>{monthTitle(mon + '-01')}{mon.slice(0, 4) !== today.slice(0, 4) && ` ${mon.slice(0, 4)}`}</small></button>
    <div class="lv-d" role="group" aria-label="День на карті" ref={el} onScroll={look}>{days.map(x => <button type="button" key={x} data-d={x} aria-pressed={x === day} aria-label={full(x)} class={cx(wd(x) > 5 && 'we', x === today && 'td', x.endsWith('-01') && 'm1')} onClick={() => { set(x); if (x === today) show(x, true); }}><small>{x === today ? 'Сьогодні' : WD[wd(x) - 1]}</small><b>{dayNum(x)}</b></button>)}</div>
    <span class="lv-ar"><button type="button" aria-label="Попередні дні" onClick={() => page(-1)}><Icon n="back" s={18} /></button><button type="button" aria-label="Наступні дні" onClick={() => page(1)}><Icon n="next" s={18} /></button></span>
    {cal && <MonthSheet value={day} marks={busyDays(biz)} note="заселення або запис" onPick={x => { set(x); open(false); }} onClose={() => open(false)} />}</div>;
}
/** Стан будівлі одним рядком: «Живуть 1 з 3». Колір бере від того, що потребує уваги */
const houseState = (rooms, S) => { const l = rooms.map(u => S[u.id]), n = k => l.filter(s => k.includes(s.st)).length, need = l.find(s => ['clean', 'today', 'out'].includes(s.st)), inn = n(['in', 'out']), booked = n(['booked']); return { st: need ? need.st : inn === l.length ? 'in' : booked === l.length ? 'booked' : n(['closed']) === l.length ? 'closed' : 'free', t: inn ? `Живуть ${inn} з ${l.length}` : booked ? `Зайнято ${booked} з ${l.length}` : `Вільно ${n(['free'])} з ${l.length}` }; };
/** Сама карта зі станами. pick(u): торкнулись обʼєкта; будівля спершу показує свої номери */
function MapOf({ S, sel, pick, fill, over, label = 'Карта території' }) {
  const { cfg } = useApp(), nodes = mapped(cfg), [T, m, tabs] = useSheets(cfg.business.territory, nodes, sel), all = nodes.filter(n => (n.map.m || null) === m), [house, setHouse] = useState(null), h = nodes.find(n => n.id === house);
  const pin = u => { const s = S?.[u.id], o = over?.(u), b = s && ['in', 'busy'].includes(s.st); return { icon: ICON(u), pic: u.photos?.[0], name: u.name, st: s?.st, ring: s?.ring, lit: b && !['pool', 'tub', 'sauna'].includes(u.kind), puff: b && s.st === 'busy' && { tub: 'steam', sauna: 'smoke' }[u.kind], broom: s?.st === 'clean', busy: o?.off, hot: o?.on, sel: sel === u.id, class: u.hidden ? 'dimmed' : '', onClick: () => pick(u) }; };
  const row = u => over ? over(u).t : S[u.id].t, sum = n => { if (!over) return houseState(n.rooms, S); const l = n.rooms.map(over), on = l.filter(o => o.on).length; return { t: on ? `Вільно ${on} з ${l.length}` : 'Зайнято', on: on > 0, off: !on }; };
  const pins = all.map(n => { const base = { id: n.id, rank: rankOf(n), pool: n.u?.kind === 'pool', x: n.map.x, y: n.map.y, extra: plusText(n.sats), sats: n.sats.map(u => ({ id: u.id, p: { ...pin(u), broom: false, lit: false } })) }; if (n.u) return { ...base, label: n.u.name, sub: row(n.u), keep: sel === n.id || n.sats.some(u => u.id === sel), p: pin(n.u) }; const s = sum(n); return { ...base, label: n.house.name, sub: s.t, keep: house === n.id, p: { icon: 'hotel', st: s.st, busy: s.off, hot: s.on, sel: house === n.id, lit: /^Живуть/.test(s.t), broom: s.st === 'clean', onClick: () => setHouse(n.id) } }; });
  return <div class={cx('lv-m', fill && 'fill')}>{tabs}<Territory key={m} t={T} live zoom fill={fill} keep={all.map(n => [n.map.x, n.map.y])} photo={T?.photo && photoUrl(T.photo)} pad={tabs ? 52 : 0} role="group" aria-label={label} pins={pins} />
    {h?.rooms && <Sheet title={h.house.name} sub={sum(h).t} onClose={() => setHouse(null)}><div class="col g8">{h.rooms.map(u => { const s = S?.[u.id], o = over?.(u); return <button type="button" key={u.id} class="sy-u" disabled={o?.off} onClick={() => { setHouse(null); pick(u); }}><UnitDot u={u} /><span class="grow"><span class="t2 cut">{u.name}</span><span class="sm dim">{s ? s.say : upTo(u.guests)}</span></span>{o ? <b class="t2 nw">{o.t}</b> : s.st && <span class={'lv-st s-' + s.st}><Icon n={STATES[s.st][1]} s={16} w={2.2} /></span>}<Icon n="next" s={16} /></button>; })}</div></Sheet>}</div>;
}
const useDay = day => { const { today } = useApp(), from = day < today || day > addDays(today, 13) ? day : today; return useStays(from, addDays(from, 14)); };
/**
 * Підсумок під картою з усіх карт одразу. Житло окремо від того, що беруть на години: «Будиночки зараз: 2 вільно…» і «Сауна, альтанка: 1 вільно…».
 * Безкоштовне для всіх і чани, які беруть лише з будиночком, не рахуємо. Число натискається: які саме й на якій карті
 */
const SAY = { free: 'вільно', in: 'з гостями', busy: 'зайнято', today: 'заселення', out: 'виселення', booked: 'заброньовано', clean: 'прибрати', closed: 'закрито' };
function Key({ S, live, pick }) {
  const { cfg } = useApp(), [see, show] = useState(null), all = objectsOf(cfg).filter(u => S[u.id]?.st && u.access !== 'free' && !isSole(u) && !stayOnly(u, objectsOf(cfg))), night = all.filter(u => u.by === 'night'), hour = all.filter(u => u.by !== 'night'), B = cfg.business, H = u => (B.houses || []).find(h => h.id === u.house_id)?.map || u.map;
  const T = B.territory, where = u => { const m = H(u); return !T?.more?.length ? null : !m ? 'не на карті' : m.m ? T.more.find(x => x.id === m.m)?.name : T.name || 'Головна'; };
  const title = l => { const k = [...new Set(l.map(u => u.kind))]; return k.length > 3 ? l[0].by === 'night' ? 'Житло' : 'Погодинно' : cap(k.map(x => (l.filter(u => u.kind === x).length > 1 ? MANY[x] : KINDS[x][3] || MANY[x]).toLowerCase()).join(', ')); };
  const G = l => l.length > 0 && <div class="lv-k" role="group" aria-label={title(l)}><b class="lv-kt">{title(l)}{live && ' зараз'}</b>{Object.keys(STATES).map(k => [k, l.filter(u => S[u.id].st === k)]).filter(x => x[1].length).map(([k, x]) => { const till = k === 'busy' && l === night && (x.length === 1 && S[x[0].id].cur ? `зайнято до ${time(S[x[0].id].cur.local_end)}` : 'зайнято на години'); return <button type="button" key={k} class={'s-' + k} onClick={() => show({ t: `${title(l)}: ${SAY[k]}`, x })}><i><Icon n={STATES[k][1]} s={12} w={2.4} /></i><span><b>{x.length}</b> {till || SAY[k]}</span></button>; })}</div>;
  return <div class="lv-ks">{G(night)}{G(hour)}{see && <Sheet title={see.t} onClose={() => show(null)}><div class="col g8">{see.x.map(u => <button type="button" class="sy-u" key={u.id} onClick={() => { show(null); pick(u.id); }}><UnitDot u={u} /><span class="grow"><span class="t2 cut">{u.name}</span><span class="sm dim">{[S[u.id].say, where(u)].filter(Boolean).join(', ')}</span></span><Icon n="next" s={16} /></button>)}</div></Sheet>}</div>;
}

/** Карта з днями й карткою обʼєкта: на «Головній» і в календарі. slot: куди винести підсумки й кнопки, щоб карті лишилася вся висота; null: не показувати */
export function LiveMap({ day, set, fill, strip = true, slot }) {
  const { cfg, now, today, isDesk, isAdmin, go } = useApp(), [d, e, reload] = useDay(day), [open, setOpen] = useState(null), us = objectsOf(cfg), S = useMemo(() => d && Object.fromEntries(us.map(u => [u.id, stateOf(u, d, day, cfg, now)])), [d, day, cfg, now]), u = us.find(x => x.id === open), off = layout(us, cfg.business.houses || []).filter(n => !n.map && !(n.u && hostOf(n.u, us, cfg.business.houses || []))).length;
  if (!d) return e ? <Retry e={e} onClick={reload} /> : <div class={cx('lv', fill && 'fill')}>{strip && <DayStrip day={day} set={set} />}<div class="sk lv-sk" /></div>;
  const foot = <>{isAdmin && off > 0 && <button type="button" class="lv-off" onClick={() => go('territory')}><Icon n="plus" s={16} />Ще не на карті: {off}</button>}<div class="lv-b"><Key S={S} live={day === today} pick={setOpen} />{isDesk && us.some(x => x.by === 'night') && <Btn kind="card" size="s" icon="search" onClick={() => go('find', { date: day })}>Вільне на дати</Btn>}<ReplyBtn /></div></>;
  return <div class={cx('lv', fill && 'fill')}>{strip && <DayStrip day={day} set={set} />}<MapOf S={S} fill={fill} sel={open} pick={x => setOpen(x.id)} />
    {slot === undefined ? foot : slot && createPortal(foot, slot)}
    {u && <UnitCard u={u} s={S[u.id]} day={day} onClose={() => setOpen(null)} />}</div>;
}

/** Картка обʼєкта: хто тут, до коли, телефон і одна головна дія */
/** Кнопка всередині картки гостя: про кого вона, видно одразу. Після дотику тут же час і «Скасувати» */
function GuestMove({ v, kind, did, set, dirty, onClean }) {
  const app = useApp(), { today, now, sync } = app, s = v.stay, [go, ask] = useMoves(v, () => set({ id: v.visit_id, v, kind, t: now.slice(11, 16), dirty })), is = did?.id === v.visit_id && did.kind === kind, [busy, wait] = useState(false);
  const undo = async () => { wait(true); const r = await act(() => rpc('stay_state', { p_visit_id: v.visit_id, p: { state: kind === 'in' ? 'booked' : 'in' } })); if (r) { if (kind === 'in' && did.dirty) await onClean(); set(null); app.touch(); } wait(false); };
  if (is) return <div class="lv-gm ok" role="status"><span class="grow row g8"><Icon n="check" s={18} w={2.4} /><b class="t2">{kind === 'in' ? 'Приїхали' : 'Виїхали'} о {did.t}</b></span><button type="button" class="b-lnk" disabled={busy || sync} onClick={undo}>Скасувати</button></div>;
  const h = s.late_out || s.check_out, t = kind === 'in' ? s.from < today ? `Мали приїхати ${dm(s.from)}` : `Сьогодні, від ${s.arrive || s.check_in}` : s.to < today ? `Мали виїхати ${dm(s.to)}` : mins(now) > mins(h) ? `Мали виїхати до ${h}` : `Сьогодні, до ${h}`;
  return <div class="lv-gm"><span class="sm">{t}</span><Btn size="s" kind={dirty ? 'sec' : 'pri'} icon={kind === 'in' ? 'key' : 'logout'} disabled={sync} onClick={() => go(kind)}>{kind === 'in' ? 'Гості приїхали' : 'Гості виїхали'}</Btn>{ask}</div>;
}
export function UnitCard({ u, s, day, onClose }) {
  const app = useApp(), { cfg, today, go, isDesk, isAdmin, seesAll } = app, live = day === today, [block, setBlock] = useState(false), [snag, setSnag] = useState(false), [big, setBig] = useState(false), [did, setDid] = useState(null), v = s.v || did?.v, st = v?.stay, by = u.by === 'night', away = (n, p) => { onClose(); go(n, p); }, only = stayOnly(u, objectsOf(cfg)) && !isSole(u), here = only && s.stays ? guestsOn(u, s.stays, day) : [];
  if (block) return <BlockUnit u={u} from={day >= today ? day : undefined} onClose={onClose} />; if (snag) return <SnagSheet unit={u} onClose={onClose} />;
  const book = () => by ? away('new', { kind: 'stay', unit_id: u.id, date: day >= today ? day : today }) : away('new', { kind: 'hour', roomId: u.resource_id, date: day }), can = isDesk && day >= today && u.access !== 'free' && !isSole(u) && !dayOnlyStay(u) && !only, free = s.st === 'free' || s.st === 'booked' && !v, cur = cfg.business.currency;
  const owe = x => seesAll && x.total > 0 && x.status !== 'waitlisted' && <span class="lv-owe"><MoneyChip v={x} now={app.now} full /></span>;
  const clean = isDesk && live && s.st === 'clean' && !s.gap, person = (x, t, move) => <div class="lv-pc"><div class="lv-p"><button type="button" disabled={!x.client_name} aria-label={x.client_name && `Відкрити бронювання: ${x.client_name}`} onClick={() => away('visit', { id: x.visit_id, visit: x })}><Ava name={x.client_name || 'Г'} t={tint(0)} /><span class="grow"><b class="t2 cut">{x.client_name || 'Гості'}</b><span class="sm dim cl2">{t}</span>{owe(x)}</span></button>{x.client_phone && <Round icon="phone" label={`Подзвонити: ${x.client_name}, ${phoneFmt(x.client_phone)}`} href={tel(x.client_phone)} />}</div>{move}</div>;
  // Приїхали: гості на сьогодні ще не заселилися. Виїхали: лише в день виселення, раніше це роблять у самому бронюванні
  const move = x => { const y = x.stay, k = did?.id === x.visit_id ? did.kind : !live || !isDesk || x.pay_until || x.status !== 'confirmed' ? null : y.state === 'booked' && y.from <= today ? 'in' : y.state === 'in' && y.to <= today ? 'out' : null; return k && <GuestMove v={x} kind={k} did={did} set={setDid} dirty={s.st === 'clean'} onClean={() => act(() => rpc('unit_clean', { p_unit_id: u.id, p_clean: false }))} />; }, host = isDesk && only && !dayOnlyStay(u) && day >= today && here.length === 1, pic = u.photos?.[0];
  const more = [s.st !== 'closed' && u.access !== 'free' && !isSole(u) && isDesk && ['lock', 'Закрити дати', () => setBlock(true)], isDesk && by && live && s.st !== 'clean' && s.st !== 'in' && ['broom', 'Треба прибрати', async () => { onClose(); await cleanDone(app, u.id, u.name, false); }], isDesk && u.kind !== 'spot' && ['bell', 'Щось зламано', () => setSnag(true)], isAdmin && ['edit', 'Змінити обʼєкт', () => away('place', { id: u.id })]].filter(Boolean);
  if (big) return <Sheet title={u.name} onClose={() => setBig(false)}><img class="wbig" src={photoUrl(pic)} alt="" /></Sheet>;
  return <Sheet title={u.name} lead={<button type="button" class="lv-pic" disabled={!pic} aria-label={pic ? `Фото: ${u.name}` : undefined} onClick={() => setBig(true)}><Icon n={ICON(u)} s={26} />{pic && <img src={thumbUrl(pic)} alt="" onError={e => bigIfNot(pic)(e) || e.currentTarget.remove()} />}</button>} sub={<>{s.st && <span class={'lv-chip s-' + s.st}><Icon n={STATES[s.st][1]} s={14} w={2.2} />{s.say}</span>}{(!live || u.hidden) && <span class="lv-day">{[!live && dayTitle(day, today), u.hidden && 'приховано від гостей'].filter(Boolean).join(', ')}</span>}</>} onClose={onClose}
    footer={clean ? <Btn class="grow" icon="check" onClick={async () => { onClose(); await cleanDone(app, u.id, u.name); }}>Прибрано</Btn> : can && free ? <Btn class="grow" icon="plus" onClick={book}>{by ? 'Забронювати' : u.shared ? 'Записати гостей' : 'Забронювати погодинно'}</Btn> : host ? <Btn class="grow" icon="plus" onClick={() => away('visit', { id: here[0].visit_id, visit: here[0], add: { unit_id: u.id, day } })}>Додати гостям: {(here[0].client_name || 'у бронювання').split(' ').pop()}</Btn> : null}>
    {!s.st && <p class="sm dim" style="margin:0 4px 12px">{u.kind === 'spot' ? 'Гості бачать це на карті й можуть натиснути' : s.say}</p>}
    {only && <p class="sm dim" style="margin:0 4px 12px">{(h => h ? `Лише для гостей обʼєкта «${h.name}», разом із проживанням.` : 'Лише для тих, хто проживає.')(homeOf(u, objectsOf(cfg)))}{!here.length && ' Цього дня гостей немає.'}</p>}
    {v && person(v, `${range(st.from, st.to)}, ${nightsText(st.nights)}, ${whoText(st.guests, st.kids)}`, move(v))}
    {s.after && <><h3 class="lv-h">Сьогодні приїде</h3>{person(s.after, `від ${s.after.stay.check_in}, ${nightsText(s.after.stay.nights)}, ${whoText(s.after.stay.guests, s.after.stay.kids)}`, s.st !== 'out' && move(s.after))}</>}
    {s.hours.length > 0 && <><h3 class="lv-h">{by ? 'Погодинна оренда' : live ? 'Бронювання сьогодні' : 'Бронювання цього дня'}</h3><div class="card lv-l">{s.hours.map((h, i) => <button type="button" class="mrow" key={i} disabled={!h.client_name && !h.session_id} onClick={() => h.session_id ? away('session', { id: h.session_id }) : away('visit', { id: h.visit_id })}><span class="t2 nw">{time(h.local_start)}–{time(h.local_end)}</span><span class="grow cut">{h.client_name || h.title || 'Зайнято'}{u.shared && <span class="sm dim">, {cnt(h.people || 1, 'людина', 'людини', 'людей')}{h.beds > 0 && `, ${cnt(h.beds, 'лежак', 'лежаки', 'лежаків')}`}</span>}</span>{(h.client_name || h.session_id) && <Icon n="next" s={16} />}</button>)}</div></>}
    {!s.after && s.next && <><h3 class="lv-h">Наступне бронювання</h3>{person(s.next, `${range(s.next.stay.from, s.next.stay.to)}, ${whoText(s.next.stay.guests, s.next.stay.kids)}`)}</>}
    {(can && !free || can && u.hour) && <div class="lv-new"><h3 class="lv-h">Нове бронювання</h3>{!free && <Btn kind="card" size="s" icon="plus" onClick={by ? () => away('new', { kind: 'stay', unit_id: u.id }) : book}>{by ? 'На інші дати' : 'На інший час'}</Btn>}{u.hour && <Btn kind="card" size="s" icon="clock" onClick={() => away('new', { kind: 'hour', roomId: u.resource_id, date: day })}>На кілька годин</Btn>}</div>}
    {more.length > 0 && <div class="lv-more">{more.map(([i, t, on]) => <button type="button" key={t} onClick={on}><Icon n={i} s={18} />{t}</button>)}</div>}</Sheet>;
}

/** Та сама картка, коли стану дня під рукою немає (шахматка, список) */
export function UnitCardOf({ u, day, onClose }) { const { today, cfg, now } = useApp(), x = day || today, [d] = useDay(x); return d ? <UnitCard u={u} s={stateOf(u, d, x, cfg, now)} day={x} onClose={onClose} /> : null; }

/** Карти ще немає: пропонуємо два способи її зробити */
export function MapInvite() {
  const { cfg, isAdmin, biz, go } = useApp(), k = `hdk.nomap.${biz.id}`, [no, set] = useState(() => store.get(k)); if (!isAdmin || no || !objectsOf(cfg).length) return null;
  return <section class="lv-i" aria-label="Карта території"><Territory t={SAMPLE} live fill class="lv-i-m" aria-hidden="true" /><div class="lv-i-t"><h2 class="h2">Встанови карту своєї території</h2><p class="sm dim">Одразу видно, де вільно, де живуть і де прибрати. Гості теж обиратимуть на ній.</p>
    <div class="lv-w">{WAYS.map(([w, icon, t, s], i) => <button type="button" key={w} onClick={() => go('territory', { way: w })}><span class="av" style={{ background: ['var(--lil)', 'var(--blu)', 'var(--lem)'][i] }}><Icon n={icon} s={20} /></span><span class="grow"><b class="t2">{t}</b><span class="sm dim">{s}</span></span><Icon n="next" s={18} /></button>)}</div><button type="button" class="b-lnk" onClick={() => { store.set(k, 1); set(1); }}>Не зараз</button></div></section>;
}
export const WAYS = [['draw', 'edit', 'Скласти самому', 'Простими частинами, як конструктор'], ['photo', 'image', 'Своє зображення', 'Скріншот карти, фото згори або план. На ньому розставиш обʼєкти']];
const SAMPLE = { live: true, items: [{ k: 'water', pts: [[58, 30], [78, 24], [96, 34], [92, 52], [72, 56], [58, 46]] }, { k: 'path', pts: [[0, 82], [22, 70], [44, 68], [60, 78], [100, 74]] }, { k: 'trees', x: 18, y: 36, s: 1.2, r: 0 }, { k: 'trees', x: 40, y: 28, s: 1, r: 0 }, { k: 'fire', x: 38, y: 54, s: 1.2, r: 0 }, { k: 'bush', x: 12, y: 60, s: 1.2, r: 0 }] };

/** Карта на «Головній»: є карта, показуємо її; немає, пропонуємо зробити */
export const TodayMap = ({ day, set, slot }) => { const { cfg, wide, isAdmin, reload } = useApp(), here = useRef(true); useEffect(() => { here.current = true; return () => { here.current = false; }; }, []); useEffect(() => { if (!isAdmin) return; const i = setTimeout(() => bakeQuiet(cfg, () => here.current).then(x => x && reload()), 2500); return () => clearTimeout(i); }, [cfg.business.id, cfg.business.territory]); return !mapped(cfg).length ? <MapInvite /> : <section class="lv-t" aria-label="Карта території"><LiveMap day={day} set={set} fill={wide} slot={slot} /></section>; };

/** Вид календаря «Карта» */
export function MapView({ s, set }) {
  const { today, wide } = useApp(), day = s.date, pick = x => set({ date: x });
  return <div class="scr"><div class="cday lv-cal"><div class="cday-h"><Head title={wide ? full(day) : <>{dayNum(day)} <span class="dim">{full(day).split(' ')[2]}</span></>} short={`${WD[wd(day) - 1]}, ${dm(day)}`} what="день" on={n => pick(addDays(day, n))} s={s} set={set} pick={pick} home={day !== today && (() => pick(today))} /></div>
    <div class="cday-g"><LiveMap day={day} set={pick} fill={wide} /></div></div><Nav /></div>;
}

/** Дзвонить гість: дати, скільки людей, і вільне світиться на карті. Торкнись, і відкриється бронювання */
export function Find() {
  const { cur, cfg, biz, go, back, today } = useApp(), { rev } = useApp(), us = objectsOf(cfg), by = Object.fromEntries(us.map(u => [u.id, u])), [f, setF] = useState({ from: cur.p.date || today, to: addDays(cur.p.date || today, 1), g: 2 }), [r, setR] = useState(null), [e, setE] = useState(null), up = x => setF(o => ({ ...o, ...x }));
  useEffect(() => { if (!f.to) return; let on = true; setE(null); const t = setTimeout(() => rpc('stay_search', { p_business_id: biz.id, p_from: f.from, p_to: f.to, p_guests: f.g }).then(x => on && setR(x), x => on && setE(x)), 150); return () => { on = false; clearTimeout(t); }; }, [f.from, f.to, f.g, f.n, rev]);
  const list = (r?.units || []).filter(x => by[x.unit_id] && !by[x.unit_id].hidden).map(x => ({ ...x, u: by[x.unit_id] })), R = Object.fromEntries(list.map(x => [x.unit_id, x])), free = list.filter(x => x.free).sort((a, b) => a.u.guests - b.u.guests || a.total - b.total), cur$ = cfg.business.currency, wait = !f.to || !r || r.from !== f.from || r.to !== f.to || r.guests !== f.g;
  const book = x => go('new', { kind: 'stay', unit_id: x.unit_id, date: f.from, to: f.to, guests: f.g }), over = u => { const x = R[u.id]; return !x ? { t: u.access === 'free' ? '' : u.by === 'hour' ? 'Погодинно' : '…', off: true } : x.free ? { t: money(x.total, cur$), on: true } : { t: x.why === 'DATES_TAKEN' ? 'Зайнято' : 'Не підходить', off: true }; };
  return <Screen back={back} title="Знайти вільне на дати" class="lv-f"><DatesField from={f.from} to={f.to} min={today} onChange={x => up(x)} /><Count big label="Скільки гостей" value={f.g} min={1} max={60} onChange={g => up({ g })} />
    {e ? <Retry e={e} onClick={() => up({ n: Math.random() })} /> : !f.to ? null : <div aria-busy={wait} style={{ opacity: wait ? .5 : 1, transition: 'opacity .2s' }}><h2 class="t1 nh" role="status">{wait ? 'Шукаю вільне…' : free.length ? `Вільно: ${free.length}` : 'На ці дати вільного немає'}</h2>
      {mapped(cfg).length > 0 && r && <MapOf over={over} pick={u => R[u.id]?.free && !wait && book(R[u.id])} label="Вільне на карті. Натисни, щоб забронювати" />}
      {!r ? <Skeleton h={68} n={3} /> : <div class="col g8" style="margin-top:12px">{free.map(x => <button type="button" class="sy-u" key={x.unit_id} disabled={wait} onClick={() => book(x)}><UnitDot u={x.u} /><span class="grow"><span class="t2 cut">{x.u.name}</span><span class="sm dim">{x.warn?.length ? WARN[x.warn[0]]?.(x, x.u) : upTo(x.u.guests)}</span></span><b class="t2 nw">{money(x.total, cur$)}</b><Icon n="next" s={16} /></button>)}
        {!free.length && !wait && list.filter(x => x.near?.length).slice(0, 6).map(x => <div class="lv-n" key={x.unit_id}><b class="t2">{x.u.name}</b><div class="scroll-x">{x.near.map(q => <button type="button" class="chip" key={q.from} onClick={() => up({ from: q.from, to: q.to })}>{range(q.from, q.to)}</button>)}</div></div>)}</div>}</div>}</Screen>;
}
