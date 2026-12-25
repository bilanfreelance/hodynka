import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, Lily, Round, Btn, Avatar, Sheet, MonthGrid, Skeleton, cx, tint, Spin } from '../shared/ui.jsx';
import { addDays, addMonths, cnt, diffDays, dm, dayNum, full, hm, mins, monday, money, monthTitle, nowIn, wd, WDF, WD, initials } from '../shared/dates.js';
import { able, city, EMBED, errVy, levelName, mapUrl, nb, openNow, otherClock, place, priceBy, showPhone, weekRows } from './lib.js';

export const useWide = q => { const [w, set] = useState(() => matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener ? m.addEventListener('change', f) : m.addListener(f); return () => m.removeEventListener ? m.removeEventListener('change', f) : m.removeListener(f); }, [q]); return w; };
/** Час на годиннику закладу; оновлюється при поверненні на вкладку */
export const useNow = tz => { const [n, set] = useState(() => nowIn(tz)); useEffect(() => { const f = () => set(nowIn(tz)); f(); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [tz]); return n; };

export const Title = ({ children, class: c, focus }) => { const r = useRef(); useEffect(() => { if (focus) r.current?.focus({ preventScroll: true }); }, []); return <h1 ref={r} tabIndex={-1} class={c || 'h2'}>{children}</h1>; };
export const Head = ({ back, label = 'Назад', title, count, focus }) => <header class={cx('hd', !back && 'solo')}>{back && <Round icon="back" label={label} onClick={back} />}<Title focus={focus}>{title}</Title>{count && <span class="sm dim">{count}</span>}</header>;

const isLong = t => t.length > 18 || t.split(/\s+/).some(w => w.length > 8);
/** Кегль назви під найдовше слово: слово має вміститися цілим, рвемо лише нижче 24px */
function useFit(text) {
  const r = useRef();
  useLayoutEffect(() => {
    const el = r.current; if (!el || typeof text !== 'string') return;
    const fit = () => {
      el.style.fontSize = ''; el.style.lineHeight = '';
      const st = getComputedStyle(el), base = parseFloat(st.fontSize), cap = st.maxWidth.endsWith('%') ? parseFloat(st.maxWidth) / 100 : 1, room = el.parentElement.clientWidth * cap - parseFloat(getComputedStyle(el.parentElement).paddingLeft) - 2;
      const p = document.createElement('span'); p.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;left:0;top:0'; el.append(p);
      const w = Math.max(...text.replace(/-/g, '- ').split(/\s+/).map(x => { p.textContent = x; return p.getBoundingClientRect().width; })); p.remove();
      if (w > room) { const f = Math.max(24, Math.floor(base * room / w)); el.style.fontSize = f + 'px'; el.style.lineHeight = Math.round(f * 1.04) + 'px'; }
    };
    fit(); document.fonts?.ready.then(() => r.current && fit()); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, [text]);
  return r;
}
export const Hero = ({ pill, title, sub, foot, class: c, back, lily = {}, live }) => { const long = typeof title === 'string' && isLong(title), h = useFit(title); return <section class={cx('hero', c, long && 'long')}>
  <Lily size={372} turn={18} back="var(--vio)" front="var(--card)" fold="var(--lil2)" {...lily} />
  <div class="row" style="min-height:32px;align-items:flex-start">{back && <Round class="only-m" icon="back" label={back[0]} onClick={back[1]} />}{pill && <p class="pill">{pill}</p>}</div>
  <div class="txt" role={live ? 'status' : undefined}><h1 ref={h} class={cx('big', long && 'm')}>{title}</h1>{sub && <p class="sm" style="margin-top:12px;color:var(--ti2)">{sub}</p>}{foot && <div class="foot">{foot}</div>}</div>
</section>; };

export const BizHero = ({ biz, foot, off }) => <Hero title={biz.name} sub={place(biz)} pill={off ? 'Немає інтернету, показуємо збережене' : openNow(biz.hours, biz.tz) || null} foot={foot || <BizFoot biz={biz} />} />;
const Hours = ({ rows }) => <span class="hrs">{rows.map(r => <><span>{r.d}</span><span>{r.t}</span></>)}</span>;
const BizFoot = ({ biz }) => { const rows = weekRows(biz.hours); return <div class="row" style="gap:32px;align-items:flex-start;flex-wrap:wrap;font-size:15px;line-height:22px;font-weight:500">{rows && <Hours rows={rows} />}{biz.phone && <a class="lnk" style="text-decoration-color:var(--ti2)" href={'tel:' + biz.phone}>{showPhone(biz.phone)}</a>}</div>; };
export const BizInfo = ({ biz, class: c }) => { const rows = weekRows(biz.hours), a = place(biz); if (!a && !biz.phone && !rows) return null; return <section class={cx('info', c)} aria-label="Адреса, телефон і графік" style="margin-top:28px">
  {a && <a href={mapUrl(biz.name, a)} target="_blank" rel="noopener"><Icon n="pin" /><span class="grow">{a}</span><Icon n="arrow" s={18} /></a>}
  {biz.phone && <a href={'tel:' + biz.phone}><Icon n="phone" /><span class="grow">{showPhone(biz.phone)}</span></a>}
  {rows && <div><Icon n="clock" /><Hours rows={rows} /></div>}</section>; };

export const Clock = ({ tz, at }) => { const mine = otherClock(tz, at); return mine && <p class="note soft" style="margin-top:12px"><Icon n="clock" s={20} /><span>{'Усі години вказано ' + city(tz) + '. ' + (mine.slice(0, 10) ? `За вашим годинником це буде ${mine.slice(11)}` : '')}</span></p>; };
export const Fail = ({ e, retry }) => <div class="none" role="alert"><Icon n={e.code === 'OFFLINE' ? 'wifi' : 'repeat'} s={28} /><h3 class="t1" style="margin-top:14px">{e.code === 'OFFLINE' ? 'Немає звʼязку' : 'Не вдалося завантажити'}</h3><p class="p dim" style="margin:6px 0 20px">{errVy(e)}</p><Btn class="dark m" onClick={retry}>Спробувати ще</Btn></div>;

/** Майстри. who: 'any' | id */
export function StaffPick({ biz, list, team, who, onPick, dur }) {
  const cur = biz.currency, staffed = list.filter(s => s.staff.length), sum = st => list.reduce((a, s) => a + priceBy(s, st, dur[s.id]), 0), low = Math.min(...list.length ? [list.reduce((a, s) => { const t = biz.staff.filter(x => s.staff.includes(x.id)).map(x => priceBy(s, x, dur[s.id])); return a + (t.length ? Math.min(...t) : priceBy(s, null, dur[s.id])); }, 0)] : [0]);
  return <div role="group" aria-label="Майстер" class={cx('staff', team.length > 3 && 'many')}>
    <button type="button" aria-pressed={who === 'any'} aria-label={'Будь-хто вільний, від ' + money(low, cur)} onClick={() => onPick('any')}><span class="av" style="width:48px;height:48px;background:var(--lil)"><Lily size={40} front="var(--card)" stamen={null} core="none" /></span><span class="nm">Будь-хто</span><span class="lv">вільний</span><span class="pr">від {money(low, cur)}</span></button>
    {team.map(m => { const no = !able(m, staffed), i = biz.staff.indexOf(m), l = levelName(m); return <button type="button" key={m.id} disabled={no} aria-pressed={who === m.id} aria-label={[m.name, l, no ? 'не виконує обрані послуги' : money(sum(m), cur)].filter(Boolean).join(', ')} onClick={() => onPick(m.id)}><span class="av" style={{ width: 48, height: 48, fontSize: 16, background: tint(i)[0], color: tint(i)[1], boxShadow: tint(i)[3] !== 'transparent' ? `inset 0 0 0 1px ${tint(i)[3]}` : null }}>{initials(m.name)}</span><span class="nm cut">{m.name.split(/\s+/)[0]}</span><span class="lv cut">{l || '\u00a0'}</span><span class="pr">{no ? 'не виконує' : money(sum(m), cur)}</span></button>; })}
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
export function TimePick({ biz, sl, today, last, day, setDay, slot, setSlot, need, others, change }) {
  const wide = useWide('(min-width:1120px)'), [open, setOpen] = useState(false), strip = useRef(today);
  const near = sl.nearest(today), cur = day || near || (near === null ? today : null);
  if (cur && !(cur >= strip.current && diffDays(strip.current, cur) < 7)) strip.current = diffDays(today, cur) < 7 ? today : monday(cur);
  const x = cur ? sl.day(cur) : { list: [], busy: true }, inline = EMBED === 'inline';
  const after = cur && !x.busy && !x.list.length && !x.e ? sl.nearest(addDays(cur, 1)) : null, nf = after === null ? near : after;
  const pick = d => { setDay(d); setSlot(null); };
  let k = 0;
  const groups = [['Ранок', 0, 720], ['День', 720, 1020], ['Вечір', 1020, 1441]].map(([t, a, b]) => [t, x.list.filter(s => { const m = mins(s.local); return m >= a && m < b; })]).filter(g => g[1].length);
  const head = <h3 class="t1" aria-live="polite">{cur ? full(cur) : 'Шукаємо вільний день'}</h3>;
  const times = <>{x.busy ? <div style="margin-top:20px" aria-busy="true"><Skeleton h={48} n={3} /></div> : x.e ? <Fail e={x.e} retry={sl.retry} /> : x.list.length ? <div key={cur}>{groups.map(([t, list]) => <section class="grp" key={t}><h3>{t}</h3><div class="times">{list.map(s => <button type="button" key={s.at} aria-pressed={slot?.at === s.at} style={{ animationDelay: Math.min(k++ * 18, 260) + 'ms' }} onClick={() => setSlot(s)}>{s.local.slice(11, 16)}</button>)}</div></section>)}</div>
    : <div class="none" role="status"><Lily size={56} back="var(--line)" front="var(--mut)" fold="var(--bg)" core="none" stamen={null} /><h3 class="t1" style="margin-top:16px">{nf === null ? 'Вільного часу немає' : cur === today ? 'На сьогодні часу немає' : `На ${dm(cur)} часу немає`}</h3>
      <p class="p dim" style="margin:6px 0 20px">{nf === undefined ? 'Шукаємо найближчий вільний день.' : nf ? <>Потрібно {nb(need)} поспіль. Найближчий такий день: {full(nf).toLowerCase()}.</> : <>До {dm(last)} немає {nb(need)} поспіль. {others ? 'Подивіться, хто ще вільний.' : 'Спробуйте менше послуг за один візит або зателефонуйте.'}</>}</p>
      {nf ? <Btn class="dark m" onClick={() => pick(nf)}>Наступний вільний день</Btn> : nf === undefined ? <Spin /> : others ? <Btn class="dark m" onClick={others}>Показати всіх майстрів</Btn> : change ? <Btn class="dark m" onClick={change}>Змінити послуги</Btn> : biz.phone && <a class="btn dark m" href={'tel:' + biz.phone}><Icon n="phone" s={20} />Подзвонити</a>}</div>}
    {cur && x.list.length > 0 && <Clock tz={biz.tz} at={(slot || x.list[0]).at} />}</>;
  const mp = { biz, sl, today, last, near };
  if (wide) return <div class="pick"><Month {...mp} sel={cur} onPick={pick} /><div><div class="dayh" style="margin-bottom:0">{head}</div>{times}</div></div>;
  return <div><div class="dayh">{head}<button type="button" class="chip" aria-haspopup={inline ? undefined : 'dialog'} aria-expanded={inline ? open : undefined} onClick={() => setOpen(!open)}><Icon n="calendar" s={20} />{inline && open ? 'Згорнути' : 'Весь місяць'}</button></div>
    {inline && open ? <div class="card" style="margin-bottom:8px"><Month {...mp} sel={cur} onPick={d => { pick(d); setOpen(false); }} /></div> : <div role="group" aria-label="День" class="days">{Array.from({ length: 7 }, (_, i) => { const d = addDays(strip.current, i), s = status(biz, sl, d, today, last), off = s.k === 'off' || s.k === 'past'; return <button type="button" key={d} disabled={off} aria-pressed={d === cur} class={cx(s.k === 'free' ? 'has' : s.k === 'off' ? 'off' : 'no')} aria-label={`${WDF[wd(d) - 1]}, ${dm(d)}${s.k === 'free' ? '' : ', ' + WORD[s.k]}`} onClick={() => pick(d)}><span class="xs">{WD[wd(d) - 1]}</span><span class="t1">{dayNum(d)}</span><span class="dot" /></button>; })}</div>}
    {times}{!inline && open && <MonthSheet {...mp} sel={cur} onPick={pick} onClose={() => setOpen(false)} />}</div>;
}

export function Field2({ label, error, value, onInput, as: T = 'input', id, ...p }) { return <div><label class={cx('fld', error && 'bad')}><span>{label}</span><T id={id} value={value} onInput={e => onInput(e.currentTarget.value)} aria-invalid={!!error || undefined} aria-describedby={error ? id + '-e' : undefined} {...p} /></label>{error && <p class="err" id={id + '-e'} role="alert" style="margin:6px 0 4px">{error}</p>}</div>; }

import { CC, phoneMask, phoneParse } from './lib.js';
/** Телефон з кодом країни. value: {cc, d}. Курсор лишається біля тієї ж цифри під час правки посередині */
export function Phone({ value, onChange, error, id = 'phone', label = 'Телефон' }) {
  const r = useRef(), at = useRef(null), c = CC.find(x => x[0] === value.cc) || CC[CC.length - 1], text = phoneMask(value.cc, value.d);
  useLayoutEffect(() => { const n = at.current; at.current = null; if (n == null || document.activeElement !== r.current) return; let i = 0, left = n; while (i < text.length && left > 0) { if (/\d/.test(text[i])) left--; i++; } r.current.setSelectionRange(i, i); });
  const input = e => { const el = e.currentTarget, v = el.value, p = phoneParse(v, value.cc), cut = (v.replace(/\D/g, '').length - p.d.length); at.current = Math.max(0, v.slice(0, el.selectionStart).replace(/\D/g, '').length - cut); const same = p.cc === value.cc && p.d === value.d; onChange(p); if (same) { el.value = text; const n = at.current; let i = 0, left = n; while (i < text.length && left > 0) { if (/\d/.test(text[i])) left--; i++; } el.setSelectionRange(i, i); } };
  return <div><div class={cx('fld', error && 'bad')} onClick={e => e.target === e.currentTarget && r.current.focus()}><label for={id}><span class="xs dim" style="display:block">{label}</span></label><div class="tel"><span class="cc"><span aria-hidden="true">{'+' + value.cc}</span><Icon n="down" s={14} /><select aria-label="Код країни" value={value.cc} onChange={e => { onChange({ cc: e.currentTarget.value, d: '' }); r.current.focus(); }}>{CC.map(x => <option value={x[0]} key={x[0]}>{x[1]}{x[0] ? ' +' + x[0] : ''}</option>)}</select></span><input ref={r} id={id} type="tel" inputMode="tel" autoComplete="tel" placeholder={c[5]} value={text} onInput={input} aria-invalid={!!error || undefined} aria-describedby={error ? id + '-e' : undefined} /></div></div>{error && <p class="err" id={id + '-e'} role="alert" style="margin:6px 0 4px">{error}</p>}</div>;
}

export function Privacy({ onClose, name }) {
  return <Sheet title="Ваші дані" sub="Коротко про те, що ми зберігаємо" onClose={onClose}><div class="doc">
    <h3>Що зберігається</h3><p>Імʼя, телефон або пошта, коментар до запису, обрані послуги, майстер і час візиту. Якщо ви входите в кабінет, ще й адреса пошти для входу.</p>
    <h3>Для чого</h3><p>Щоб заклад{name ? ` «${name}»` : ''} прийняв вас у вибраний час і міг повідомити про зміни. Контакти бачать лише працівники закладу, у який ви записалися. Реклами й продажу даних немає.</p>
    <h3>Хто відповідає</h3><p>Записи веде заклад, а Hodynka надає йому застосунок і зберігає ці дані за його дорученням на захищених серверах Supabase.</p>
    <h3>Скільки часу</h3><p>Поки заклад веде історію візитів або поки ви не попросите її видалити.</p>
    <h3>Ваші права</h3><p>Ви можете дізнатися, які дані про вас є, виправити їх або попросити видалити: зверніться до закладу. Кабінет можна видалити самостійно в меню кабінету.</p>
    <h3>У вашому браузері</h3><p>Тут зберігаються посилання на ваші записи, щоб ви знайшли їх, коли повернетеся. Рекламних файлів cookie сторінка не використовує.</p>
  </div></Sheet>;
}
export const Who = ({ name, sub, i = 0, s = 44, dim = 'var(--ink2)', bg }) => <div class="row" style="gap:14px;min-width:0"><Avatar name={name} s={s} bg={bg || tint(i)[0]} /><div class="grow"><div class="t2">{name}</div>{sub && <div class="sm" style={{ color: dim }}>{sub}</div>}</div></div>;
export { hm };
