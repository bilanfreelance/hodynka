import { useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { BizTabs, Screen } from '../frame.jsx';
import { Btn, Empty, Field, Icon, Round, Segmented, Sheet, cx } from '../../shared/ui.jsx';
import { WD, WDF, cnt, dm, dur, hm, relDay, wd } from '../../shared/dates.js';
import { AddBtn, Confirm, Conflicts, DatePick, Go, Sec, Switch, Times, attempt, axisOf, ownWeek, rng, rpc, say, weekDay, withCfg } from './lib.jsx';
import { firstName } from './team.jsx';

const DAYS = [1, 2, 3, 4, 5, 6, 7];
const gapsOf = h => h.slice(1).map((x, i) => [h[i][1], x[0]]);
export const dayText = h => h.length ? rng(h[0][0], h[h.length - 1][1]) + (h.length > 1 ? `, ${h.length > 2 ? 'перерви' : 'перерва'} ${gapsOf(h).map(g => rng(...g)).join(', ')}` : '') : 'вихідний';

export function Week({ week, today, onDay }) {
  const all = DAYS.map(n => weekDay(week, n)), ax = axisOf(all.flat(), 8), T = onDay ? 'button' : 'div', shown = Math.max(ax.b - ax.a, 1);
  return <section class="card" aria-label="Робочий тиждень" style="padding:12px 16px 6px">
    <div aria-hidden="true" class="xs dim" style="position:relative;height:16px;margin:0 0 2px 36px">{ax.ticks.map((h, i) => <span key={h} style={{ position: 'absolute', left: ax.x(h * 60) + '%', transform: `translateX(${i === 0 ? 0 : i === ax.ticks.length - 1 ? -100 : -50}%)` }}>{String(h % 24).padStart(2, '0')}</span>)}</div>
    {all.map((h, i) => { const a = h.length ? h[0][0] : 0, b = h.length ? h[h.length - 1][1] : 0, w = (b - a) / shown, x = m => (m - a) / (b - a) * 100; return <T key={i} type={onDay ? 'button' : undefined} class="row g8" aria-label={`${WDF[i]}, ${dayText(h)}`} role={onDay ? undefined : 'img'} style="width:100%;height:44px" onClick={onDay ? () => onDay(i + 1) : undefined}>
      <span class="sm" style={{ width: 28, fontWeight: today === i + 1 ? 700 : 500, color: today === i + 1 ? 'var(--ink)' : 'var(--ink2)' }}>{WD[i]}</span>
      <span class="grow" style="position:relative;height:32px;border-radius:999px;background:var(--bg);overflow:hidden">{h.length ? <span class="in" style={{ position: 'absolute', top: 0, bottom: 0, left: ax.x(a) + '%', width: w * 100 + '%', borderRadius: 999, overflow: 'hidden', background: 'var(--lil)', color: 'var(--ti)', fontSize: 12, lineHeight: '32px', fontWeight: 600, animationDelay: i * 30 + 'ms' }}>
        {gapsOf(h).map((g, k) => <span key={k} style={{ position: 'absolute', top: 0, bottom: 0, left: x(g[0]) + '%', width: x(g[1]) - x(g[0]) + '%', background: 'var(--hatch),var(--card)' }} />)}
        {(h[0][1] - h[0][0]) / shown > .13 && <span style="position:absolute;left:12px;top:0">{hm(a)}</span>}{(h.length > 1 ? (b - h[h.length - 1][0]) / shown > .13 : w > .3) && <span style="position:absolute;right:12px;top:0">{hm(b)}</span>}</span>
        : <span class="b-hatch" style="position:absolute;inset:0;border-radius:999px;display:flex;align-items:center;justify-content:center"><span class="xs" style="background:var(--card);border-radius:999px;padding:3px 12px;font-weight:600;color:var(--ink2)">Вихідний</span></span>}</span></T>; })}
  </section>;
}

/** Правка робочих годин: початок, кінець і перерви */
const toForm = h => ({ on: h.length > 0, a: h[0]?.[0] ?? 540, b: h.length ? h[h.length - 1][1] % 1440 : 1080, br: gapsOf(h).map(g => [g[0] % 1440, g[1] % 1440]) });
function build(f) {
  if (!f.on) return { v: [] };
  const end = f.b <= f.a ? f.b + 1440 : f.b, abs = m => m < f.a ? m + 1440 : m, br = f.br.map(([x, y]) => [abs(x), abs(y)]).sort((x, y) => x[0] - y[0]); let t = f.a; const v = [];
  for (const [x, y] of br) { if (y <= x) return { e: 'Перерва закінчується раніше, ніж починається' }; if (x < t || y > end) return { e: x < t && t !== f.a ? 'Перерви накладаються' : `Перерва ${rng(x, y)} поза робочим часом` }; if (x > t) v.push([hm(t), hm(x)]); t = y; }
  if (t < end) v.push([hm(t), hm(end)]); return v.length ? { v } : { e: 'Перерва займає весь день' };
}
function Hours({ f, set, onText, offText }) {
  const [open, setOpen] = useState(null), up = x => set({ ...f, ...x }), over = f.on && f.b <= f.a;
  return <div class="col g8"><div class="card" style="padding:4px 16px"><Switch label={onText} sub={f.on ? null : offText} checked={f.on} onChange={on => up({ on })} /></div>
    {f.on && <><Times fields={[['a', 'Початок', f.a], ['b', over ? 'Кінець, наступного дня' : 'Кінець', f.b]]} open={open} setOpen={setOpen} onChange={(k, v) => up({ [k]: v })} />
      {f.br.map((g, i) => <div class="row g8" key={i} style="align-items:flex-start"><div class="grow"><Times fields={[['x' + i, 'Перерва з', g[0]], ['y' + i, 'до', g[1]]]} open={open} setOpen={setOpen} onChange={(k, v) => up({ br: f.br.map((z, j) => j === i ? (k[0] === 'x' ? [v, v >= z[1] ? Math.min(v + z[1] - z[0], 1425) : z[1]] : [z[0], v]) : z) })} /></div><Round icon="x" s={20} label="Прибрати перерву" style="background:var(--mut);margin-top:9px" onClick={() => { setOpen(null); up({ br: f.br.filter((_, j) => j !== i) }); }} /></div>)}
      <Btn kind="sec" size="s" icon="plus" onClick={() => { const last = f.br.length ? f.br[f.br.length - 1][1] : 0, x = Math.max(last + 60, f.a < 780 ? 780 : f.a + 120) % 1440; up({ br: [...f.br, [x, (x + 60) % 1440]] }); }}>Додати перерву</Btn></>}</div>;
}
export function DaySheet({ n, week, onSave, onClose }) {
  const [f, set] = useState(() => toForm(weekDay(week, n))), [also, setAlso] = useState([]), r = build(f);
  return <Sheet title={WDF[n - 1]} onClose={onClose} footer={<Btn class="grow" disabled={!!r.e} onClick={() => onSave({ ...week, ...Object.fromEntries([n, ...also].map(d => [d, r.v])) })}>{also.length ? `Зберегти для ${cnt(also.length + 1, 'дня', 'днів', 'днів')}` : 'Зберегти'}</Btn>}>
    <Hours f={f} set={set} onText="Робочий день" offText="Запису немає" />{r.e && <div class="bad-t" role="alert">{r.e}</div>}
    <p class="sm dim" style="margin:20px 4px 8px">Скопіювати на інші дні</p><div role="group" aria-label="Скопіювати на інші дні" style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px">{DAYS.filter(d => d !== n).map(d => <button type="button" class="chip" style="padding:0" key={d} aria-label={WDF[d - 1]} aria-pressed={also.includes(d)} onClick={() => setAlso(also.includes(d) ? also.filter(x => x !== d) : [...also, d])}>{WD[d - 1]}</button>)}</div>
  </Sheet>;
}
function ExSheet({ a, id, x, onSave, onDrop, onClose }) {
  const [date, setD] = useState(x?.date || null), [f, set] = useState(() => x ? toForm(x.closed ? [] : weekDay({ 1: x.intervals }, 1)) : { ...toForm([[600, 900]]), on: false }), [note, setN] = useState(x?.note || ''), r = build(f);
  const busy = date && !x && a.cfg.exceptions.some(e => e.date === date && (e.resource_id || null) === id);
  return <Sheet title={x ? dm(x.date) : 'Особливий день'} sub={x ? WDF[wd(x.date) - 1] : id ? 'Графік майстра лише на цю дату' : 'Свято або скорочений день для всіх'} onClose={onClose} footer={<>{x && <Round icon="trash" label="Видалити особливий день" style="height:56px;width:56px;background:var(--mut);color:var(--red)" onClick={onDrop} />}<Btn class="grow" disabled={!date || !!r.e || busy} onClick={() => onSave({ ...(x && { id: x.id }), resource_id: id, date, closed: !f.on, intervals: r.v, note: note.trim() || null })}>{date ? `Зберегти, ${dm(date)}` : 'Обери день'}</Btn></>}>
    <div class="col g8">{!x && <DatePick from={date} today={a.today} max={`${+a.today.slice(0, 4) + 2}-12-31`} onPick={setD} />}{busy && <div class="bad-t" role="alert">Цей день уже є у списку</div>}<Hours f={f} set={set} onText="Працюємо цього дня" offText="Вихідний, запису немає" />{r.e && <div class="bad-t" role="alert">{r.e}</div>}<Field label="Підпис для себе" value={note} maxLength={80} placeholder="Наприклад, Різдво" onInput={setN} /></div>
  </Sheet>;
}

// ---------- правила запису ----------
const T = m => m >= 1440 && m % 1440 === 0 ? cnt(m / 1440, 'день', 'дні', 'днів') : dur(m);
const CONTACT = { phone: 'Телефон', email: 'Пошту', any: 'Одне з двох' };
const RULES = [
  ['min_notice_min', 'Записатися\nне пізніше ніж за', [0, 30, 60, 120, 180, 360, 720, 1440, 2880], v => v ? T(v) : 'Одразу', 'Щоб ніхто не зʼявився зненацька'],
  ['cancel_deadline_min', 'Скасувати\nне пізніше ніж за', [0, 60, 120, 360, 720, 1440, 2880], v => v ? T(v) : 'Будь-коли', 'Пізніше клієнт лише попросить, а вирішиш ти'],
  ['max_advance_days', 'Запис відкрито\nна найближчі', [7, 14, 30, 60, 90, 180, 365], v => cnt(v, 'день', 'дні', 'днів'), 'На скільки днів уперед видно вільний час'],
  ['contact_required', 'Клієнт має\nлишити', ['phone', 'email', 'any'], v => CONTACT[v] || v, 'Щоб ти міг звʼязатися. «Одне з двох»: телефон або пошту, на вибір клієнта'],
];
function Rules({ a }) {
  const [k, set] = useState(null), b = a.cfg.business, r = RULES.find(x => x[0] === k), El = a.isAdmin ? 'button' : 'div';
  const pick = async v => { if (v === b[k] || await attempt(async () => { await rpc('save_business', { p_business_id: a.biz.id, p: { [k]: v } }); await a.reload(); }, 'Збережено')) set(null); };
  return <><Sec>Правила онлайн-запису</Sec><section aria-label="Правила онлайн-запису" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">{RULES.map(([key, l, , f]) => <El type={a.isAdmin ? 'button' : undefined} class={cx('b-rule', a.isAdmin && 'press')} key={key} onClick={a.isAdmin ? () => set(key) : undefined}><span class="xs dim" style="white-space:pre-line">{l}</span><span class="h2">{f(b[key])}</span></El>)}</section>
    {r && <Sheet title={r[1].replace('\n', ' ')} sub={r[4]} onClose={() => set(null)}><Pick opts={[...new Set([...r[2], b[k]])].sort((x, y) => x - y)} value={b[k]} f={r[3]} onPick={pick} /></Sheet>}</>;
}
export function Pick({ opts, value, f, onPick }) { const [w, set] = useState(null); return <div class="b-chips">{opts.map(v => <button type="button" class="chip" key={String(v)} disabled={w !== null} aria-pressed={(w !== null ? w[0] : value) === v} onClick={async () => { set([v]); try { await onPick(v); } finally { set(null); } }}>{f(v)}</button>)}</div>; }

// ---------- екран ----------
export const Schedule = withCfg('Графік', ({ a, p }) => {
  const { cfg } = a, m = useMaps(), mine = !a.isDesk, team = cfg.staff.filter(s => s.active);
  const [who, setWho] = useState(mine ? cfg.me.resource_id : p.resource_id || null), [day, setDay] = useState(null), [ex, setEx] = useState(null), [bad, setBad] = useState(null), [drop, setDrop] = useState(null), [reset, setReset] = useState(false);
  const deep = !!p.resource_id, s = who && m.staff[who], own = who ? ownWeek(cfg, who) : null, week = own || cfg.hours.business, can = a.isAdmin || (who && who === cfg.me.resource_id && cfg.me.can_edit_schedule), off = a.isDesk || can;
  const act = async (fn, a1, ok) => { try { const r = await rpc(fn, a1); await a.reload(); a.touch(); setDay(null); setEx(null); setDrop(null); setReset(false); if (r?.conflicts?.length) setBad(r.conflicts); else a.toast(ok); } catch (e) { say(e); } };
  const save = w => act('save_hours', { p_business_id: a.biz.id, p_resource_id: who || null, p_week: w }, 'Графік збережено');
  if (mine && !s) return <Screen title="Графік" back nav><BizTabs /><Empty icon="clock" title="Твого графіка ще немає" text="Попроси власника додати тебе до команди" /></Screen>;
  const list = cfg.exceptions.filter(e => (e.resource_id || null) === (who || null) && e.date >= a.today).sort((x, y) => x.date < y.date ? -1 : 1), all = who ? cfg.exceptions.filter(e => !e.resource_id && e.date >= a.today).sort((x, y) => x.date < y.date ? -1 : 1) : [];
  const legend = DAYS.some(n => weekDay(week, n).length > 1) && <span class="row g8 sm dim" style="flex:none"><span style="width:26px;height:16px;border-radius:6px;background:var(--hatch),var(--card)" />Перерва</span>;
  const exRow = (e, edit) => <Go key={e.id} label={`${dm(e.date)}${e.note ? `, ${e.note}` : ''}`} sub={`${relDay(e.date, a.today)}, ${e.closed ? 'вихідний' : e.intervals.map(i => i.join('–')).join(', ')}`} disabled={!edit} onClick={() => setEx(e)} />;
  return <Screen title={mine ? 'Мій графік' : 'Графік'} sub={deep && !mine ? s?.name : null} back nav={!deep} class="b-scr" right={!deep && legend}>{!deep && <BizTabs />}
    {!deep && !mine && team.length > 0 && <div class="scroll-x" role="group" aria-label="Чий графік" style="margin-bottom:12px">{[[null, 'Весь бізнес'], ...team.map(x => [x.id, firstName(x.name)])].map(([id, t]) => <button type="button" class="chip" key={id || 0} aria-pressed={who === id} style="max-width:180px" onClick={() => setWho(id)}><span class="cut">{t}</span></button>)}</div>}
    {who && can && <div class="b-fit" style="margin-bottom:8px"><Segmented label="Який графік" value={!!own} options={[[false, 'Як у бізнесу'], [true, 'Свій графік']]} onChange={v => { if (v === !!own) return; if (v) save(cfg.hours.business); else setReset(true); }} /></div>}
    {who && !can && <p class="sm dim" style="margin:0 4px 12px">{own ? 'Свій графік.' : 'Графік як у бізнесу.'}{mine && ' Змінити його може власник'}</p>}
    <Week week={week} today={wd(a.today)} onDay={can && (!who || own) ? setDay : null} />
    {!who && <Rules a={a} />}
    <Sec right={can && <AddBtn soft aria-label="Додати особливий день" onClick={() => setEx({})} />}>{who ? 'Особливі дні' : 'Свята й особливі дні'}</Sec>
    <div class="card b-list" style="padding:4px 16px">{list.map(e => exRow(e, can))}{all.length > 0 && who && all.map(e => <div class="b-line" key={e.id}><span class="grow"><span class="t2" style="display:block">{dm(e.date)}{e.note && `, ${e.note}`}</span><span class="sm dim" style="display:block;margin-top:2px">Для всього бізнесу, {e.closed ? 'вихідний' : e.intervals.map(i => i.join('–')).join(', ')}</span></span></div>)}{!list.length && !all.length && <p class="sm dim" style="padding:16px 0">{!can ? 'Поки немає' : !who ? 'Додай свято або день, коли працюєте не так, як завжди' : mine ? 'Додай дату, коли працюєш не так, як завжди' : 'Додай дату, коли майстер працює не так, як завжди'}</p>}</div>
    {off && team.length > 0 && <Btn icon="sun" style="width:100%;margin-top:16px;padding:0 12px" onClick={() => a.go('timeoff', who ? { resource_id: who } : {})}>Додати відпустку або вихідний</Btn>}
    {day && <DaySheet n={day} week={week} onSave={save} onClose={() => setDay(null)} />}
    {ex && <ExSheet a={a} id={who || null} x={ex.id != null ? ex : null} onClose={() => setEx(null)} onDrop={() => { setDrop(ex); setEx(null); }} onSave={x => act('save_exception', { p_business_id: a.biz.id, p: x }, 'Збережено')} />}
    {drop && <Confirm title={`Видалити ${dm(drop.date)}?`} text="Цей день знову буде за звичайним графіком." yes="Видалити" onYes={() => act('delete_exception', { p_id: drop.id }, 'Видалено')} onClose={() => setDrop(null)} />}
    {reset && <Confirm title="Повернути графік бізнесу?" text={`Свій графік ${mine ? '' : `(${s.name}) `}зникне, діятиме спільний.`} yes="Повернути" onYes={() => save(null)} onClose={() => setReset(false)} />}
    {bad && <Conflicts list={bad} onClose={() => setBad(null)} />}
  </Screen>;
}, { nav: true });
