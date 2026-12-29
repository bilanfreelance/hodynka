import { EN, setLang } from './lang.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { useBack, Face, Icon, Lily, Round, Btn, Avatar, Sheet, MonthGrid, Skeleton, cx, tint, Spin } from '../shared/ui.jsx';
import { BizLogo, Flower, Photo, photoUrl, isPhoto } from '../shared/photo.jsx';
import { addDays, addMonths, cnt, diffDays, dm, dur as len, dayNum, full, hm, mins, monday, money, monthTitle, nowIn, wd, WDF, WD, initials } from '../shared/dates.js';
import { able, city, EMBED, errVy, levelName, mapUrl, nb, openNow, otherClock, place, priceBy, showPhone, weekRows } from './lib.js';
import { Call } from './contacts.jsx';

export const useWide = q => { const [w, set] = useState(() => matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener ? m.addEventListener('change', f) : m.addListener(f); return () => m.removeEventListener ? m.removeEventListener('change', f) : m.removeListener(f); }, [q]); return w; };
/** Час на годиннику закладу; оновлюється при поверненні на вкладку */
export const useNow = tz => { const [n, set] = useState(() => nowIn(tz)); useEffect(() => { const f = () => set(nowIn(tz)); f(); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [tz]); return n; };

/** Скільки лишилося до заїзду чи візиту: слова й скільки пелюсток уже розкрито (в останній день розкриті всі) */
export const countdown = (start, now, stay) => {
  const d = diffDays(now.slice(0, 10), start.slice(0, 10)), m = mins(start.slice(11, 16)) - mins(now.slice(11, 16)); if (d < 0 || !d && m <= 0) return null;
  return { open: Math.max(2, 12 - d), text: d > 1 ? `${stay ? 'До заїзду' : 'До візиту'} ${cnt(d, 'день', 'дні', 'днів')}` : d ? stay ? 'Заїзд завтра' : 'Візит завтра' : `${stay ? 'Заїзд' : 'Візит'} через ${len(m)}` };
};
export const Title = ({ children, class: c, focus }) => { const r = useRef(); useEffect(() => { if (focus) r.current?.focus({ preventScroll: true }); }, []); return <h1 ref={r} tabIndex={-1} class={c || 'h2'}>{children}</h1>; };
/** «2 з 4» → скільки пелюсток уже розкрито: квітка розцвітає разом із бронюванням */
export const petals = c => { const [a, z] = String(c).match(/\d+/g) || [1, 1]; return Math.round(a / z * 11); };
export const Head = ({ back, label = 'Назад', title, count, focus }) => <header class={cx('hd', !back && 'solo')}>{back && <Round icon="back" label={label} onClick={back} />}<Title focus={focus}>{title}</Title>{count && <span class="sm dim cnt-f"><Lily size={26} disc open={petals(count)} />{count}</span>}<Call /></header>;

const PT = 'M-13,0 C-5,-9 5,-9 13,0 C5,9 -5,9 -13,0Z';
/** Місце пелюстки в ряду: групами по кроках */
const spot = (i, of) => { const per = 12 / of; return 14 + i * (312 - 6 * (of - 1)) / 11 + Math.floor(i / per) * 6; };
/** Ряд пелюсток логотипа: скільки кроків пройдено, стільки їх заповнено; остання жовта */
export const PetalRow = ({ n, of }) => { const per = 12 / of; return <svg class="pt-r" viewBox="0 0 340 24" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <g key={i} transform={`translate(${spot(i, of).toFixed(1)},12)`} class={i < per * (n - 1) ? 'on' : i < per * n ? 'on new' : ''} style={{ '--i': i % per }}><path d={PT} class="o" /><path d={PT} class="f" style={i === 11 ? 'fill:var(--ccore,var(--lem))' : null} /></g>)}</svg>; };
/** Шапка кроку: який це крок і що зробити. Однакова в «Подобово», «Погодинно» й послугах */
export const Steps = ({ n, of = 3, title, sub, back, label = 'Назад', focus }) => <header class="stp"><div class="stp-t">{back && <Round icon="back" label={label} onClick={back} />}<p class="t2 grow">{`Крок ${n} з ${of}`}</p>{n > 1 && <Call />}</div><PetalRow n={n} of={of} /><Title class="stp-h" focus={focus}>{title}</Title>{sub && <p class="sm">{sub}</p>}</header>;
/** Забронювали: ряд пелюсток складається в коло логотипа */
export function PetalFold({ size = 372, ...p }) {
  const [on, set] = useState(false); useEffect(() => { const t = setTimeout(() => set(true), 350); return () => clearTimeout(t); }, []);
  return <svg {...p} class={cx('pt-f', on && 'on')} viewBox="0 0 340 128" aria-hidden="true"><g class="ck" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M161 65l6.4 6.4L180 58" /></g>{Array.from({ length: 12 }, (_, i) => { const a = (i + 3) * 30, r = a * Math.PI / 180; return <path key={i} d={PT} style={{ transform: on ? `translate(${(170 + 41 * Math.cos(r)).toFixed(1)}px,${(64 + 41 * Math.sin(r)).toFixed(1)}px) rotate(${a}deg) scale(1.15)` : `translate(${spot(i, 3).toFixed(1)}px,64px)`, transitionDelay: i * .035 + 's', fill: i === 11 ? 'var(--ccore,var(--lem))' : null }} />; })}</svg>;
}

const isLong = t => t.length > 18 || t.split(/\s+/).some(w => w.length > 8);
/** «Час<br />заброньовано» → «Час заброньовано» */
const flat = t => typeof t === 'string' ? t : [].concat(t?.props?.children ?? '').map(x => typeof x === 'string' ? x : ' ').join('');
/** Кегль назви під найдовше слово: слово має вміститися цілим, рвемо лише нижче 24px */
function useFit(title) {
  const text = flat(title);
  const r = useRef();
  useLayoutEffect(() => {
    const el = r.current; if (!el || !text.trim()) return;
    const fit = () => {
      el.style.fontSize = ''; el.style.lineHeight = '';
      const st = getComputedStyle(el), base = parseFloat(st.fontSize), cap = st.maxWidth.endsWith('%') ? parseFloat(st.maxWidth) / 100 : 1, room = el.parentElement.clientWidth * cap - parseFloat(getComputedStyle(el.parentElement).paddingLeft) - 2;
      const p = document.createElement('span'); p.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;left:0;top:0'; el.append(p);
      const w = Math.max(...text.trim().replace(/-/g, '- ').split(/\s+/).map(x => { p.textContent = x; return p.getBoundingClientRect().width; })); p.remove();
      if (w > room) { const f = Math.max(24, Math.floor(base * room / w)); el.style.fontSize = f + 'px'; el.style.lineHeight = Math.round(f * 1.04) + 'px'; }
    };
    fit(); document.fonts?.ready.then(() => r.current && fit()); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, [text]);
  return r;
}
export const Hero = ({ pill, title, sub, foot, class: c, back, lily = {}, live, photo, extra }) => { const long = typeof title === 'string' && isLong(title), h = useFit(title); return <section class={cx('hero', c, long && 'long')}>
  {photo && <Photo src={photo} />}{lily.fold ? <PetalFold /> : photo ? lily.check && <Flower {...lily} style={{ width: 132, height: 132, right: 16, top: 16 }} /> : <Flower size={372} {...lily} />}
  <div class="row g12" style={{ minHeight: 32, alignItems: extra ? 'center' : 'flex-start' }}>{back && <Round class="only-m" icon="back" label={back[0]} onClick={back[1]} />}{extra}{pill && <p class="pill">{pill}</p>}<Call /><button type="button" class="lang" lang={EN ? 'uk' : 'en'} aria-label={EN ? 'Українською' : 'In English'} onClick={() => setLang(EN ? 'uk' : 'en')}>{EN ? 'УКР' : 'EN'}</button></div>
  <div class="txt" role={live ? 'status' : undefined}><h1 ref={h} class={cx('big', long && 'm')}>{title}</h1>{sub && <p class="sm" style="margin-top:12px;color:var(--ti2)">{sub}</p>}{foot && <div class="foot">{foot}</div>}</div>
</section>; };

export const BizHero = ({ biz, foot, off }) => <Hero title={biz.name} sub={place(biz)} pill={off ? 'Немає інтернету, показуємо збережене' : openNow(biz.hours, biz.tz) || null} foot={foot} photo={isPhoto(biz.cover) && photoUrl(biz.cover)} extra={biz.logo && <BizLogo biz={biz} s={64} class="hl" />} />;
export { BizInfo } from './contacts.jsx';

/** Портфоліо: стрічка фото, натискання відкриває на весь екран */
export function Works({ biz }) {
  const all = biz.works || [], [at, open] = useState(null); if (!all.length) return null;
  return <section class="works" aria-label="Наші роботи"><div class="sech"><h2 class="h2">Наші роботи</h2><span class="sm dim">{all.length}</span></div>
    <div class="wks">{all.map((w, i) => <a key={w} href={photoUrl(w)} target="_blank" rel="noopener" aria-label={`Робота ${i + 1} з ${all.length}`} onClick={e => { if (EMBED === 'inline') return; e.preventDefault(); open(i); }}><img src={photoUrl(w)} alt="" loading="lazy" decoding="async" />{i === 9 && all.length > 10 && <span class="more">+{all.length - 9}</span>}</a>)}</div>
    {at != null && <Viewer all={all} at={at} close={() => open(null)} />}</section>;
}
export function Viewer({ all, at, close, word = 'Робота' }) {
  const el = useRef(), [n, set] = useState(at); useBack(close);
  const to = i => el.current?.children[i]?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  useLayoutEffect(() => { const was = document.activeElement, o = document.body.style.overflow; el.current.scrollLeft = at * el.current.clientWidth; el.current.focus(); document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; was?.focus?.(); }; }, []);
  return createPortal(<div class="vw" role="dialog" aria-modal="true" aria-label={`${word} ${n + 1} з ${all.length}`} onKeyDown={e => { if (e.key === 'ArrowRight') { e.preventDefault(); to(n + 1); } if (e.key === 'ArrowLeft') { e.preventDefault(); to(n - 1); } }}>
    <div class="vws" ref={el} tabIndex={-1} onScroll={e => set(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>{all.map((w, i) => <div key={w} onClick={e => e.target === e.currentTarget && close()}><img src={photoUrl(w)} alt={`${word} ${i + 1}`} loading={Math.abs(i - at) < 2 ? 'eager' : 'lazy'} /></div>)}</div>
    <span class="pill vwn">{n + 1} з {all.length}</span><Round icon="x" label="Закрити" class="vwx" onClick={close} />{all.length > 1 && <><Round icon="back" label="Попереднє" class="vwa l" disabled={!n} onClick={() => to(n - 1)} /><Round icon="next" label="Наступне" class="vwa r" disabled={n === all.length - 1} onClick={() => to(n + 1)} /></>}
  </div>, document.body);
}

export const Clock = ({ tz, at }) => { const mine = otherClock(tz, at); return mine && <p class="note soft" style="margin-top:12px"><Icon n="clock" s={20} /><span>{`Час ${city(tz)}: ${nowIn(tz, new Date(at)).slice(11)} там, це ${mine.slice(11)} у вас.`}</span></p>; };
export const Fail = ({ e, retry }) => <div class="none" role="alert"><Icon n={e.code === 'OFFLINE' ? 'wifi' : 'repeat'} s={28} /><h3 class="t1" style="margin-top:14px">{e.code === 'OFFLINE' ? 'Немає звʼязку' : 'Не вдалося завантажити'}</h3><p class="p dim" style="margin:6px 0 20px">{errVy(e)}</p><Btn class="dark m" onClick={retry}>Спробувати ще</Btn></div>;

/** Майстри. who: 'any' | id */
export function StaffPick({ biz, list, team, who, onPick, dur }) {
  const cur = biz.currency, staffed = list.filter(s => s.staff.length), sum = st => list.reduce((a, s) => a + priceBy(s, st, dur[s.id]), 0), low = Math.min(...list.length ? [list.reduce((a, s) => { const t = biz.staff.filter(x => s.staff.includes(x.id)).map(x => priceBy(s, x, dur[s.id])); return a + (t.length ? Math.min(...t) : priceBy(s, null, dur[s.id])); }, 0)] : [0]);
  return <div role="group" aria-label="Майстер" class={cx('staff', team.length > 3 && 'many')}>
    <button type="button" aria-pressed={who === 'any'} aria-label={'Будь-хто вільний, від ' + money(low, cur)} onClick={() => onPick('any')}><span class="av" style="width:48px;height:48px;background:var(--lil)"><Lily size={40} /></span><span class="nm">Будь-хто</span><span class="lv">вільний</span><span class="pr">від {money(low, cur)}</span></button>
    {team.map(m => { const no = !able(m, staffed), i = biz.staff.indexOf(m), l = levelName(m); return <button type="button" key={m.id} disabled={no} aria-pressed={who === m.id} aria-label={[m.name, l, no ? 'не виконує обрані послуги' : money(sum(m), cur)].filter(Boolean).join(', ')} onClick={() => onPick(m.id)}><span class="av" style={{ width: 48, height: 48, fontSize: 16, background: tint(i)[0], color: tint(i)[1], boxShadow: tint(i)[3] !== 'transparent' ? `inset 0 0 0 1px ${tint(i)[3]}` : null }}>{initials(m.name)}{m.photo && <Face photo={m.photo} />}</span><span class="nm cut">{m.name.split(/\s+/)[0]}</span><span class="lv cut">{l || '\u00a0'}</span><span class="pr">{no ? 'не виконує' : money(sum(m), cur)}</span></button>; })}
  </div>;
}

const status = (biz, sl, d, today, last) => { if (d < today || d > last) return { k: 'past', n: 0 }; const x = sl.day(d); if (x.list.length) return { k: 'free', n: x.list.length }; if (biz.hours && weekRows(biz.hours) && !(biz.hours[wd(d)] || []).length) return { k: 'off', n: 0 }; return { k: x.busy ? 'wait' : 'full', n: 0 }; };
const WORD = { past: 'недоступно', off: 'вихідний', full: 'немає вільного часу', wait: 'завантажуємо' };

export function Month({ biz, sl, today, last, near, sel, onPick }) {
  const [m, setM] = useState((sel || near || today).slice(0, 8) + '01'), first = today.slice(0, 8) + '01', end = last.slice(0, 8) + '01';
  const seen = useRef(sel); if (sel && sel !== seen.current) { seen.current = sel; if (sel.slice(0, 7) !== m.slice(0, 7)) setM(sel.slice(0, 8) + '01'); }
  const c = sl.month(m);
  return <div class="cal"><div class="mhd"><Round icon="back" label="Попередній місяць" disabled={m <= first} onClick={() => setM(addMonths(m, -1))} /><div class="t1" aria-live="polite">{monthTitle(m)} {m.slice(0, 4)}</div><Round icon="next" label="Наступний місяць" disabled={m >= end} onClick={() => setM(addMonths(m, 1))} /></div>
    <div key={m} style={{ animation: 'h-fade .2s', opacity: !c.by && c.busy ? .55 : 1, transition: 'opacity .2s' }} aria-busy={!c.by && !!c.busy}><MonthGrid month={m} cell={(d, on, n) => { if (!on) return <span style="height:48px" />; const s = status(biz, sl, d, today, last), free = s.k === 'free'; return <button type="button" class={cx('mon', free && 'free', s.k === 'off' && 'off', s.k === 'full' && 'full', d === near && 'near')} disabled={!free} aria-pressed={free && d === sel} aria-label={`${full(d)}, ${free ? 'є вільний час, ' + cnt(s.n, 'варіант', 'варіанти', 'варіантів') : WORD[s.k]}${d === near ? ', найближчий вільний день' : ''}`} onClick={() => onPick(d)}><span>{n}</span></button>; }} /></div>
    {c.e && !c.by && <p class="err" role="alert" style="padding:8px 4px 0">{errVy(c.e)}. <button type="button" class="lnk" onClick={sl.retry}>Спробувати ще</button></p>}
    <div class="leg" aria-hidden="true"><span><i style="background:var(--lem)" />найближчий</span><span><i style="background:var(--lil)" />є час</span><span><i style="width:12px;height:2px;background:var(--ink2);box-shadow:none" />зайнято</span>{weekRows(biz.hours) && <span><i style="background:var(--hatch)" />вихідний</span>}</div></div>;
}
function MonthSheet({ onClose, onPick, sel, near, sl, ...p }) {
  const [d, set] = useState(sel && sl.day(sel).list.length ? sel : near || null), n = d ? sl.day(d).list.length : 0;
  return <Sheet title="Оберіть день" onClose={onClose} footer={<div class="row grow g12"><div class="grow" aria-live="polite" style="padding-left:4px"><div class="t1 cut">{d ? full(d) : 'Вільних днів немає'}</div><div class="sm dim" style="margin-top:2px">{d ? (d === near ? 'найближчий, ' : '') + cnt(n, 'вільний початок', 'вільні початки', 'вільних початків') : 'спробуйте іншого майстра'}</div></div><Btn disabled={!d} onClick={() => { onPick(d); onClose(); }}>Показати час</Btn></div>}>
    <Month {...p} sl={sl} near={near} sel={d} onPick={set} /></Sheet>;
}

/**
 * День і час. empty: {need, others, back} для порожнього стану.
 * Вибраний день зберігає батько; null = найближчий вільний.
 */
const localEnd = s => new Date(Date.parse(s.local.slice(0, 16) + ':00Z') + Date.parse(s.end) - Date.parse(s.at)).toISOString().slice(11, 16);
export function TimePick({ biz, sl, today, last, day, setDay, slot, setSlot, need, others, change, whole, crew = 1 }) {
  const wide = useWide('(min-width:1120px)'), [open, setOpen] = useState(false), strip = useRef(today);
  const near = sl.nearest(today), cur = day || near || (near === null ? today : null);
  if (cur && !(cur >= strip.current && diffDays(strip.current, cur) < 7)) strip.current = diffDays(today, cur) < 7 ? today : monday(cur);
  const x = cur ? sl.day(cur) : { list: [], busy: true }, inline = EMBED === 'inline';
  const after = cur && !x.busy && !x.list.length && !x.e ? sl.nearest(addDays(cur, 1)) : null, nf = after === null ? near : after;
  const pick = d => { setDay(d); setSlot(null); };
  // Квиток на весь день: час один, тож обираємо лише день
  useEffect(() => { if (whole && x.list.length === 1 && slot?.at !== x.list[0].at) setSlot(x.list[0]); }, [whole, cur, x.list.length]);
  let k = 0;
  const groups = [['Ранок', 0, 720], ['День', 720, 1020], ['Вечір', 1020, 1441]].map(([t, a, b]) => [t, x.list.filter(s => { const m = mins(s.local); return m >= a && m < b; })]).filter(g => g[1].length);
  const head = <h3 class="t1" aria-live="polite">{cur ? full(cur) : 'Шукаємо вільний день'}</h3>;
  const times = <>{x.busy ? <div style="margin-top:20px" aria-busy="true"><Skeleton h={48} n={3} /></div> : x.e ? <Fail e={x.e} retry={sl.retry} /> : x.list.length ? whole ? <p class="note" style="margin-top:16px" key={cur}><Icon n="clock" s={20} /><span>{`З ${x.list[0].local.slice(11, 16)} до ${localEnd(x.list[0])}: приходьте й виходьте будь-коли.`}</span></p> : <div key={cur}>{groups.map(([t, list]) => <section class="grp" key={t}><h3>{t}</h3><div class="times">{list.map(s => <button type="button" key={s.at} aria-pressed={slot?.at === s.at} style={{ animationDelay: Math.min(k++ * 18, 260) + 'ms' }} onClick={() => setSlot(s)}>{s.local.slice(11, 16)}</button>)}</div></section>)}</div>
    : <div class="none" role="status"><Lily size={56} front="var(--line)" core="var(--fl)" /><h3 class="t1" style="margin-top:16px">{nf === null ? 'Вільного часу немає' : cur === today ? 'На сьогодні часу немає' : whole ? `На ${dm(cur)} місць немає` : `На ${dm(cur)} часу немає`}</h3>
      <p class="p dim" style="margin:6px 0 20px">{nf === undefined ? 'Шукаємо найближчий вільний день.' : nf ? whole ? <>Найближчий вільний день: {full(nf).toLowerCase()}.</> : crew > 1 ? <>{`Цього дня немає ${crew} вільних майстрів одночасно.`} Найближчий такий день: {full(nf).toLowerCase()}.</> : <>Потрібно {nb(need)} поспіль. Найближчий такий день: {full(nf).toLowerCase()}.</> : crew > 1 ? `До ${dm(last)} немає часу, коли вільні ${crew} майстри одночасно. Запишіться на менше людей або зателефонуйте.` : <>До {dm(last)} немає {nb(need)} поспіль. {others ? 'Подивіться, хто ще вільний.' : 'Спробуйте менше послуг за один візит або зателефонуйте.'}</>}</p>
      {nf ? <Btn class="dark m" onClick={() => pick(nf)}>Наступний вільний день</Btn> : nf === undefined ? <Spin /> : others ? <Btn class="dark m" onClick={others}>Показати всіх майстрів</Btn> : change ? <Btn class="dark m" onClick={change}>Змінити послуги</Btn> : biz.phone && <a class="btn dark m" href={'tel:' + biz.phone}><Icon n="phone" s={20} />Подзвонити</a>}</div>}
    {cur && x.list.length > 0 && <Clock tz={biz.tz} at={(slot || x.list[0]).at} />}</>;
  const mp = { biz, sl, today, last, near };
  if (wide) return <div class="pick"><Month {...mp} sel={cur} onPick={pick} /><div><div class="dayh" style="margin-bottom:0">{head}</div>{times}</div></div>;
  return <div><div class="dayh">{head}<button type="button" class="chip" aria-haspopup={inline ? undefined : 'dialog'} aria-expanded={inline ? open : undefined} onClick={() => setOpen(!open)}><Icon n="calendar" s={20} />{inline && open ? 'Згорнути' : 'Весь місяць'}</button></div>
    {inline && open ? <div class="card" style="margin-bottom:8px"><Month {...mp} sel={cur} onPick={d => { pick(d); setOpen(false); }} /></div> : <div role="group" aria-label="День" class="days">{Array.from({ length: 7 }, (_, i) => { const d = addDays(strip.current, i), s = status(biz, sl, d, today, last), off = s.k === 'off' || s.k === 'past'; return <button type="button" key={d} disabled={off} aria-pressed={d === cur} class={cx(s.k === 'free' ? 'has' : s.k === 'off' ? 'off' : 'no')} aria-label={`${WDF[wd(d) - 1]}, ${dm(d)}${s.k === 'free' ? '' : ', ' + WORD[s.k]}`} onClick={() => pick(d)}><span class="xs">{WD[wd(d) - 1]}</span><span class="t1">{dayNum(d)}</span><span class="dot" /></button>; })}</div>}
    {times}{!inline && open && <MonthSheet {...mp} sel={cur} onPick={pick} onClose={() => setOpen(false)} />}</div>;
}

/** Кружечок поля: коли заповнено правильно, показує галочку */
export const Mark = ({ n, ok, a }) => <i class={cx('fi', ok && 'yes')} aria-hidden="true" style={{ '--a': a }}><Icon key={ok} n={ok ? 'check' : n} s={20} w={ok ? 2.2 : 1.6} /></i>;
export function Field2({ label, error, value, onInput, as: T = 'input', id, icon, ...p }) { return <div><label class={cx('fld', error && 'bad', icon && 'ic')}>{icon}<span>{label}</span><T id={id} value={value} onInput={e => onInput(e.currentTarget.value)} aria-invalid={!!error || undefined} aria-describedby={error ? id + '-e' : undefined} {...p} /></label>{error && <p class="err" id={id + '-e'} role="alert" style="margin:6px 0 4px">{error}</p>}</div>; }

export { Phone } from '../shared/phone.jsx';

/** Шість клітинок для коду з листа */
export const CodeBox = ({ el, code, bad, onCode }) => <div class={cx('code', bad && 'bad')}><div aria-hidden="true">{[0, 1, 2, 3, 4, 5].map(i => <span key={i} class={i === Math.min(code.length, 5) ? 'cur' : ''}>{code[i] || ''}</span>)}</div><input ref={el} type="text" inputMode="numeric" autoComplete="one-time-code" aria-label="Код із листа, 6 цифр" aria-invalid={bad || undefined} value={code} onInput={e => { const c = e.currentTarget.value.replace(/\D/g, '').slice(0, 6); e.currentTarget.value = c; onCode(c); }} /></div>;
export function Privacy({ onClose, name }) {
  return <Sheet title="Ваші дані" sub="Коротко про те, що ми зберігаємо" onClose={onClose}><div class="doc">
    <h3>Що зберігається</h3><p>Імʼя, телефон або пошта, коментар до запису, обрані послуги, майстер і час візиту. Якщо ви входите в кабінет, ще й адреса пошти для входу.</p>
    <h3>Для чого</h3><p>Щоб заклад{name ? ` «${name}»` : ''} прийняв вас в обраний час і міг повідомити про зміни. Якщо ви вкажете пошту, надішлемо на неї підтвердження, нагадування за добу до візиту й лист, коли запис змінять. Якщо ви стали у список очікування, напишемо, коли звільниться час. Запрошення й пропозиції надсилаємо, лише якщо ви погодилися окремо, і відписатися можна з кожного листа. Якщо ви підключите Telegram, нагадування й зміни приходитимуть і туди: для цього ми памʼятаємо номер вашого чату з ботом і забуваємо його за добу після візиту або щойно ви надішлете боту /stop. Після візиту заклад може один раз попросити вас оцінити його. Ваш відгук може зʼявитися на сторінці закладу з імʼям і першою літерою прізвища, без контактів. Контакти бачать лише працівники закладу, у який ви записалися. Ваших даних нікому не продаємо.</p>
    <h3>Захист від спаму</h3><p>Щоб зупиняти масові записи, ми добу памʼятаємо, з якої мережі зроблено запис, у зашифрованому вигляді. Саму адресу мережі не зберігаємо.</p>
    <h3>Хто відповідає</h3><p>Записи веде заклад, а Hodynka надає йому застосунок і зберігає ці дані за його дорученням на захищених серверах Supabase.</p>
    <h3>Скільки часу</h3><p>Поки заклад веде історію візитів або поки ви не попросите її видалити.</p>
    <h3>Ваші права</h3><p>Ви можете дізнатися, які дані про вас є, виправити їх або попросити видалити: зверніться до закладу. Кабінет можна видалити самостійно в меню кабінету.</p>
    <h3>У вашому браузері</h3><p>Тут зберігаються посилання на ваші записи, щоб ви знайшли їх, коли повернетеся, а ми підказали вашого минулого майстра. Карту показує OpenStreetMap, лише коли ви до неї догорнули. Рекламних файлів cookie сторінка не використовує.</p>
  </div></Sheet>;
}
export const Who = ({ name, sub, photo, i = 0, s = 44, dim = 'var(--ink2)', bg }) => <div class="row" style="gap:14px;min-width:0"><Avatar name={name} s={s} bg={bg || tint(i)[0]} photo={photo} /><div class="grow"><div class="t2">{name}</div>{sub && <div class="sm" style={{ color: dim }}>{sub}</div>}</div></div>;
export { hm };

/** «На скільки годин?»: усі варіанти видно одразу, під кожним його ціна. price(хвилини) → текст або null */
export function HowLong({ r, value, set, price }) {
  const all = Array.from({ length: Math.floor((r.max - r.min) / r.step) + 1 }, (_, i) => r.min + i * r.step), [open, setOpen] = useState(false), some = open || all.length <= 8 || all.indexOf(value) > 6 ? all : all.slice(0, 7);
  return <div class="hwl"><h3 class="t2">На скільки годин?</h3><div class="hwl-g" role="group" aria-label="На скільки годин?">{some.map(m => { const p = price?.(m); return <button type="button" key={m} aria-pressed={m === value} onClick={() => m !== value && set(m)}><b>{len(m)}</b>{p && <small>{p}</small>}</button>; })}{some.length < all.length && <button type="button" onClick={() => setOpen(true)}><b>Довше</b><small>{`до ${len(r.max)}`}</small></button>}</div></div>;
}
