import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { Screen } from '../frame.jsx';
import { Avatar, Btn, Empty, Field, Icon, Lily, Round, Segmented, Sheet, Skeleton, tint, toast, useBack } from '../../shared/ui.jsx';
import { WD, WDF, addDays, cnt, dm, full, hm, mins, money, relDay, time, toUtc, wd } from '../../shared/dates.js';
import { Confirm, DatePick, Fail, Sec, Times, at, attempt, blockSpans, copy, dayHours, days, lastDay, local, offText, openUri, rng, rpc, say, visitSpans, withCfg } from './lib.jsx';
import { firstName, useCal } from './team.jsx'; import { smsHref, vocative } from '../day/util.jsx';

const WHY = ['Відпустка', 'Вихідний', 'Лікарняний', 'Навчання'], LIVE = ['confirmed', 'cancel_requested'];
const DAYIN = ['у понеділок', 'у вівторок', 'у середу', 'у четвер', 'у пʼятницю', 'у суботу', 'у неділю'];
const hits = (cal, id, from, to, tz) => (cal?.visits || []).filter(v => LIVE.includes(v.status) && v.items.some(i => i.resources.some(r => r.id === id) && local(i.starts_at, tz) < to && local(i.ends_at, tz) > from)).sort((a, b) => a.starts_at < b.starts_at ? -1 : 1);

export const TimeOff = withCfg('Відпустка або вихідний', ({ a, p }) => {
  const mine = !a.isDesk, [job, setJob] = useState(null), only = mine ? a.cfg.me.resource_id : null;
  if (!mine && !a.cfg.staff.some(s => s.active)) return <Screen title="Відпустка або вихідний" back><Empty icon="users" title="У команді ще нікого" text="Спершу додай майстра"><Btn onClick={() => a.go('team')}>До команди</Btn></Empty></Screen>;
  if (mine && !(only && a.cfg.me.can_edit_schedule)) return <Screen title="Відпустка" back><Empty icon="sun" title="Немає доступу" text="Попроси власника дозволити тобі змінювати свій графік" /></Screen>;
  return job ? <Solve key={job.from + job.res} a={a} job={job} onClose={() => setJob(null)} /> : <Plan a={a} p={p} only={only} onJob={setJob} />;
});

function Plan({ a, p, only, onJob }) {
  const { cfg, today, tz } = a, m = useMaps(), team = cfg.staff.filter(s => s.active && (!only || s.id === only));
  const [res, setRes] = useState(only || p.resource_id || (team.length === 1 ? team[0].id : null)), [mode, setMode] = useState('days'), [from, setF] = useState(p.from || null), [to, setT] = useState(p.to && p.to !== p.from ? p.to : null), [tm, setTm] = useState([Math.min(1380, Math.ceil(mins(a.now) / 60) * 60), Math.min(1439, 1140)]), [open, setOpen] = useState(null), [why, setWhy] = useState('Відпустка'), [own, setOwn] = useState(''), [del, setDel] = useState(null);
  const [cal, err, retry] = useCal(a, today, addDays(today, 60));
  const offs = useMemo(() => { const o = new Map(); for (const b of cal?.blocks || []) if (b.kind !== 'booking' && b.kind !== 'break' && m.staff[b.resource_id] && (!only || b.resource_id === only) && b.local_end > a.now) o.set(b.id, b); return [...o.values()].sort((x, y) => x.local_start < y.local_start ? -1 : 1); }, [cal, m]);
  const hours = mode === 'hours', end = hours ? from : to || from, badT = hours && tm[1] <= tm[0], past = hours && from === today && tm[1] <= mins(a.now), text = why === 'other' ? own.trim() : why;
  const pick = d => { if (hours || !from || to || d < from) { setF(d); setT(null); } else if (d !== from) setT(d); };
  const add = async () => {
    const L = hours ? [`${from}T${hm(tm[0])}`, `${from}T${hm(tm[1])}`] : [`${from}T00:00`, `${addDays(end, 1)}T00:00`];
    try { const r = await rpc('add_timeoff', { p_resource_id: res, p_from: toUtc(L[0], tz), p_to: toUtc(L[1], tz), p_kind: 'timeoff', p_reason: text || null }); a.touch(); toast('Час закрито для запису'); setF(null); setT(null); if (r.affected_visits.length) onJob({ res, from: L[0], to: L[1] }); } catch (e) { say(e); }
  };
  const drop = async () => { if (await attempt(async () => { await rpc('remove_timeoff', { p_timeoff_id: del.id }); a.touch(); }, 'Час знову відкрито для запису')) setDel(null); };
  const s = m.staff[res], lab = !res ? 'Обери майстра' : !from ? hours ? 'Обери день' : 'Обери дні' : badT ? 'Перевір час' : past ? 'Цей час уже минув' : hours ? `Закрити ${dm(from)}, ${rng(...tm)}` : `Закрити ${days(from, end)}`;
  return <Screen title="Відпустка або вихідний" back bar={<Btn style="width:100%" disabled={!res || !from || badT || past} onClick={add}>{lab}</Btn>}>
    {offs.length > 0 && <><div class="col g8">{offs.map(b => { const n = hits(cal, b.resource_id, b.local_start, b.local_end, tz).filter(v => v.local_start > a.now).length, i = m.staffIndex(b.resource_id), t = tint(i); return <article class="card row g12" key={b.id} style="flex-wrap:wrap"><Avatar name={m.staff[b.resource_id].name} s={44} bg={t[0]} fg={t[1]} photo={m.staff[b.resource_id].photo} /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{only ? b.reason || 'Не працюєш' : m.staff[b.resource_id].name}</span><span class="sm dim" style="display:block;margin-top:2px">{!only && b.reason ? `${b.reason}, ` : ''}{offText(b)}</span></span><Round icon="trash" s={20} label={`Видалити: ${m.staff[b.resource_id].name}, ${offText(b)}`} style="background:none;margin-right:-8px" onClick={() => setDel(b)} />{n > 0 && <Btn kind="sec" size="s" style="width:100%" onClick={() => onJob({ res: b.resource_id, from: b.local_start, to: b.local_end })}>{`Вирішити ${cnt(n, 'запис', 'записи', 'записів')}`}</Btn>}</article>; })}</div><Sec>Додати</Sec></>}
    {err && !cal && <div class="card" style="margin-bottom:8px"><Fail e={err} retry={retry} /></div>}
    {!only && team.length > 0 && <div class="scroll-x" role="group" aria-label="Хто не працюватиме" style="margin-bottom:12px">{team.map(x => { const t = tint(m.staffIndex(x.id)); return <button type="button" class="chip" key={x.id} style="padding:0 16px 0 6px;height:48px;max-width:220px" aria-pressed={x.id === res} onClick={() => setRes(x.id)}><Avatar name={x.name} s={36} bg={t[0]} fg={t[1]} photo={x.photo} /><span class="cut">{firstName(x.name)}</span></button>; })}</div>}
    <div class="b-fit" style="margin-bottom:8px"><Segmented label="Скільки часу" value={mode} options={[['days', 'Цілі дні'], ['hours', 'Кілька годин']]} onChange={v => { setMode(v); setT(null); }} /></div>
    <DatePick from={from} to={hours ? null : to} today={today} max={addDays(today, 730)} onPick={pick} />
    {!hours && <p class="sm dim" style="padding:8px 16px 0">{!from ? 'Натисни перший день, потім останній' : to ? cnt(Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1, 'день', 'дні', 'днів') : 'Один день. Щоб більше, натисни останній'}</p>}
    {hours && <div style="margin-top:8px"><Times fields={[['a', 'З', tm[0]], ['b', 'До', tm[1]]]} open={open} setOpen={setOpen} onChange={(k, v) => setTm(k === 'a' ? [v, v >= tm[1] ? Math.min(v + 60, 1425) : tm[1]] : [tm[0], v])} />{badT && <div class="bad-t" role="alert">Кінець має бути пізніше за початок</div>}</div>}
    <Sec>Причина</Sec><div class="b-chips" role="group" aria-label="Причина">{[...WHY.map(x => [x, x]), ['other', 'Інше']].map(([k, t]) => <button type="button" class="chip" key={k} aria-pressed={why === k} onClick={() => setWhy(k)}>{t}</button>)}</div>
    {why === 'other' && <div style="margin-top:8px"><Field label="Своя причина" value={own} maxLength={80} placeholder="Необовʼязково" onInput={setOwn} /></div>}<p class="sm dim" style="padding:12px 4px 0">Клієнти причини не побачать, лише те, що час зайнятий.</p>
    {del && <Confirm title="Відкрити цей час?" text={`${m.staff[del.resource_id].name}, ${offText(del)}. Клієнти знову зможуть записатися.`} yes="Відкрити" onYes={drop} onClose={() => setDel(null)} />}
  </Screen>;
}

// ---------- що робити із записами ----------
const when = (l, today) => { const r = relDay(l, today); return ['Сьогодні', 'Завтра'].includes(r) ? r : `${WD[wd(l) - 1]}, ${dm(l)}`; };
const said = (l, today) => { const r = relDay(l, today); return r === 'Сьогодні' ? `сьогодні, ${dm(l)}, о ${time(l)}` : r === 'Завтра' ? `завтра, ${dm(l)}, о ${time(l)}` : `${DAYIN[wd(l) - 1]}, ${dm(l)}, о ${time(l)}`; };

function Solve({ a, job, onClose }) {
  const { cfg, today, tz, now } = a, m = useMaps(), s = m.staff[job.res], nm = firstName(s?.name || 'Майстер'), d0 = job.from.slice(0, 10), d1 = lastDay({ local_end: job.to });
  const nb = x => x.replace(/(\d) (?=[а-яіїє]{5})/g, '$1\u00a0'); const [list, setList] = useState(null), [err, setErr] = useState(), [cal, setCal] = useState(null), [open, setOpen] = useState(null), [done, setDone] = useState({}), [way, setWay] = useState({}), [msg, setMsg] = useState(null), [end, setEnd] = useState(false), n = useRef(0);
  const load = async first => { const id = ++n.current; setErr(null); try { const c = await rpc('app_calendar', { p_business_id: a.biz.id, p_from: d0 < today ? today : d0, p_to: d1 }); if (id !== n.current) return; setCal(c); const h = hits(c, job.res, job.from, job.to, tz).filter(v => v.local_start > now); if (first) { setList(h); setOpen(h[0]?.visit_id); } else setList(l => l.map(v => h.find(x => x.visit_id === v.visit_id) || v)); } catch (e) { if (first) setErr(e); } };
  useEffect(() => { load(true); }, []);
  useBack(onClose, !end); const range = d0 === d1 && !(job.from.slice(11) === '00:00' && job.to.slice(11) === '00:00') ? `${dm(d0)}, ${job.from.slice(11)}–${job.to.slice(11)}` : days(d0, d1);
  const set = (v, x) => setWay(w => ({ ...w, [v.visit_id]: x })), total = list?.length || 0, k = list?.filter(v => done[v.visit_id]).length || 0;
  const finish = (v, text) => { const o = { ...done, [v.visit_id]: text }; setDone(o); setMsg(null); const next = list.find(x => !o[x.visit_id]); setOpen(next?.visit_id); if (!next) setEnd(true); a.touch(); load(false); };
  if (end && list.length) return <Screen bar={<div class="col g8"><Btn onClick={() => { a.touch(); onClose(); }}>Готово</Btn><Btn kind="sec" size="s" onClick={() => setEnd(false)}>Повернутися до списку</Btn></div>}>
    <section style="position:relative;overflow:hidden;height:min(336px,46vh);min-height:240px;border-radius:28px;background:var(--lil);color:var(--ti)"><span style="position:absolute;right:-110px;top:-96px"><Lily size={400} back="#B9B2EE" front="var(--vio)" fold="#8B75EA" stamen="var(--blu)" core="var(--lil)" turn={12} bloom /></span><span class="av" style="position:absolute;left:20px;top:20px;width:56px;height:56px;background:var(--lem)"><Icon n="check" s={26} w={2} /></span><div role="status" style="position:absolute;left:20px;right:20px;bottom:20px"><h1 style="font-size:44px;line-height:44px;font-weight:400;letter-spacing:-.06em">Усе<br />вирішено</h1><p class="t2" style="margin-top:10px">{nm} повертається {nb(back(cfg, job, a))}</p></div></section>
    <section aria-label="Підсумок" class="card b-list" style="margin-top:8px;padding:4px 20px">{list.map(v => <div key={v.visit_id} style="min-height:72px;display:flex;flex-direction:column;justify-content:center"><span class="t2">{v.client_name}</span><span class="sm dim" style="margin-top:2px">{done[v.visit_id]}</span></div>)}</section></Screen>;
  return <Screen title={<>{nm} не працюватиме <span style="display:inline-block">{nb(range)}</span></>} sub="Нових записів на цей час не буде" back={onClose}>
    {!list ? err ? <Fail e={err} retry={() => load(true)} /> : <Skeleton h={76} n={3} /> : !total ? <Empty icon="check" title="Записів у цей час немає" text="Нікого попереджати не треба"><Btn onClick={onClose}>Готово</Btn></Empty> : <>
      <div class="row g8" style="margin:8px 4px 0;justify-content:space-between;align-items:baseline"><h2 class="t1">{`Це зачепить ${cnt(total, 'запис', 'записи', 'записів')}`}</h2><span class="sm dim" aria-live="polite" style="white-space:nowrap">Вирішено {k} з {total}</span></div>
      <div class="b-bar" aria-hidden="true" style="margin:12px 4px 16px"><i style={{ transform: `translateX(${k / total * 100 - 100}%)` }} /></div>
      <div class="col g8">{list.map(v => <Hit key={v.visit_id} {...{ v, a, cal, job, m, nm, set }} w={way[v.visit_id] || {}} done={done[v.visit_id]} open={open === v.visit_id} toggle={() => setOpen(open === v.visit_id ? null : v.visit_id)} onReady={c => setMsg({ v, ...c })} />)}</div>
      {k === total && <Btn style="width:100%;margin-top:16px" onClick={() => setEnd(true)}>Підсумок</Btn>}</>}
    {msg && <Message a={a} {...msg} onClose={() => setMsg(null)} onDone={t => finish(msg.v, t)} onFail={() => { setMsg(null); set(msg.v, {}); load(false); }} />}
  </Screen>;
}
/** Коли майстер знову працює */
function back(cfg, job, a) { let d = lastDay({ local_end: job.to }); if (job.to.slice(11) !== '00:00' && dayHours(cfg, job.res, d).some(h => h[1] > mins(job.to))) return `${d === a.today ? 'сьогодні' : dm(d)} о ${job.to.slice(11)}`; for (let i = 0; i < 30; i++) { d = addDays(d, 1); if (dayHours(cfg, job.res, d).length) return `${DAYIN[wd(d) - 1]}, ${dm(d)}`; } return 'пізніше'; }

/** Чому інший майстер не може: null = може */
function blocked(cfg, cal, x, v, res, tz) {
  const mine = v.items.filter(i => i.resources.some(r => r.id === res)), day = v.local_start.slice(0, 10);
  if (v.items.some(i => i.resources.some(r => r.id === x.id))) return 'уже в цьому записі';
  if (mine.some(i => !x.service_ids.includes(i.service_id))) return 'не виконує цю послугу';
  for (const i of mine) {
    const s = at(day, local(i.starts_at, tz)), e = at(day, local(i.ends_at, tz)), h = dayHours(cfg, x.id, day), hit = visitSpans(cal, x.id, day, tz).find(o => o[0] < e && o[1] > s), b = blockSpans(cal, x.id, day).find(o => o[0] < e && o[1] > s);
    if (b) return `${(b[2].reason || 'не працює').toLowerCase()} ${b[0] <= 0 && b[1] >= 1440 ? 'цього дня' : rng(b[0], b[1])}`; if (hit) return `має запис ${rng(hit[0], hit[1])}`;
    if (!h.some(o => o[0] <= s && o[1] >= e)) return h.length ? `працює ${h.map(o => rng(...o)).join(', ')}` : 'має вихідний';
  }
  return null;
}
function Hit({ v, a, cal, job, m, nm, w, set, done, open, toggle, onReady }) {
  const { cfg, tz, today } = a, cur = cfg.business.currency, t = tint(m.staffIndex(job.res));
  const others = a.isDesk ? cfg.staff.filter(x => x.active && x.id !== job.res).map(x => ({ x, no: blocked(cfg, cal, x, v, job.res, tz) })).sort((p, q) => !!p.no - !!q.no) : [], any = others.some(o => !o.no), ask = v.status === 'cancel_requested'; if (ask) w = { k: 'cancel' };
  const ways = ask ? [] : [['master', 'Інший майстер', !any], ['time', 'Новий час', false], ['cancel', 'Скасувати', false]].filter(x => x[0] !== 'master' || a.isDesk), ready = w.k === 'cancel' || (w.k === 'master' && w.to) || (w.k === 'time' && w.slot);
  return <article class="card" style="padding:0"><button type="button" class="row g12" aria-expanded={open} style="width:100%;min-height:76px;padding:14px 16px;border-radius:28px" onClick={toggle}><Avatar name={v.client_name} bg={done ? 'var(--lil)' : t[0]} fg={done ? 'var(--ti)' : t[1]} /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{v.client_name}</span><span class="sm dim" style="display:block;margin-top:2px">{done || `${when(v.local_start, today)}, ${time(v.local_start)}–${time(v.local_end)}`}</span></span>{done ? <span class="b-tag blu"><Icon n="check" s={16} w={2} /></span> : <Icon n="down" s={20} class="b-chev" />}</button>
    {open && done && <div class="in" style="padding:0 16px 16px"><Btn kind="sec" size="s" style="width:100%" onClick={() => a.go('visit', { id: v.visit_id })}>Відкрити запис</Btn></div>}
    {open && !done && <div class="in" style="padding:0 16px 16px"><p class="sm" style="margin-bottom:12px">{v.items.map(i => i.service).join(', ')}, {money(v.total, v.currency || cur)}</p>{ask && <p class="b-note" style="margin-bottom:12px">Клієнт сам просить скасувати цей запис</p>}
      {!ask && <div role="group" aria-label="Що зробити із записом" style={{ display: 'grid', gridTemplateColumns: ways.length > 2 ? '1.25fr 1fr 1fr' : '1fr 1fr', gap: 4 }}>{ways.map(([k, l, no]) => <button type="button" key={k} disabled={no} aria-pressed={w.k === k} class="chip" style={{ padding: 0, letterSpacing: '-.04em', background: w.k === k ? 'var(--ink)' : 'var(--mut)', color: w.k === k ? 'var(--inv)' : no ? 'var(--ink2)' : 'var(--ink)', textDecoration: no ? 'line-through' : 'none' }} onClick={() => { const f = others.filter(o => !o.no); set(v, k === 'master' && f.length === 1 ? { k, to: f[0].x.id } : { k }); }}>{l}</button>)}</div>}
      {a.isDesk && !ask && !any && w.k !== 'time' && <p class="sm dim" style="margin:10px 4px 0">{others.length ? others.map(o => <span key={o.x.id} style="display:block">{firstName(o.x.name)}: {o.no}</span>) : 'Інших майстрів у команді немає'}</p>}
      {w.k === 'master' && <div class="col g8 in" style="margin-top:12px">{others.map(({ x, no }) => { const on = w.to === x.id, tt = tint(m.staffIndex(x.id)); return <button type="button" key={x.id} disabled={!!no} aria-pressed={on} class="row g12" style={{ minHeight: 60, padding: '8px 16px 8px 8px', borderRadius: 20, background: on ? 'var(--lil)' : no ? 'var(--mut)' : 'var(--bg)', color: on ? 'var(--ti)' : no ? 'var(--ink2)' : 'var(--ink)' }} onClick={() => set(v, { k: 'master', to: x.id })}><Avatar name={x.name} s={44} bg={tt[0]} fg={tt[1]} photo={x.photo} /><span class="grow"><span class="t2" style="display:block">{x.name}</span><span class="sm" style={{ display: 'block', color: on ? 'var(--ti2)' : 'var(--ink2)' }}>{no ? no[0].toUpperCase() + no.slice(1) : 'Може в цей самий час'}</span></span>{on && <Icon n="check" s={20} w={2} />}</button>; })}</div>}
      {w.k === 'time' && <Slots v={v} a={a} nm={nm} value={w.slot} onPick={slot => set(v, { k: 'time', slot })} />}
      {w.k === 'cancel' && <p class="sm dim in" style="margin:12px 4px 0">{ask ? 'Скасуємо запис і підтвердимо це клієнту.' : 'Запис скасуємо, а в повідомленні запропонуємо обрати інший час.'}</p>}
      <Btn icon="chat" style="width:100%;margin-top:16px" disabled={!ready} onClick={() => onReady({ w: { ...w, from: job.res }, to: m.staff[w.to], nm })}>{ask ? 'Скасувати й попередити' : 'Попередити'}</Btn></div>}
  </article>;
}
function Slots({ v, a, nm, value, onPick }) {
  const [d, set] = useState(null), [e, setE] = useState(), [all, setAll] = useState(null), [day, setDay] = useState(null);
  const load = async () => { setE(null); const from = a.today, last = Math.min(62, a.cfg.business.max_advance_days); try { let r = []; for (const [x, y] of [[0, 14], [15, 62]]) { if (x > last) break; r = await rpc('get_free_slots', { p_business_id: a.biz.id, p_items: null, p_from: addDays(from, x), p_to: addDays(from, Math.min(y, last)), p_visit_id: v.visit_id }); if (r.length) break; } set(r.map(s => ({ ...s, l: s.local_start.slice(0, 16) }))); } catch (x) { setE(x); } };
  useEffect(() => { load(); }, []);
  if (e) return <div style="margin-top:12px"><p class="sm dim" style="margin:0 4px 8px">Не вдалося знайти вільний час</p><Btn kind="sec" size="s" onClick={load}>Спробувати ще</Btn></div>;
  if (!d) return <div style="margin-top:12px"><Skeleton h={48} n={2} /></div>;
  if (!d.length) return <p class="sm dim" style="margin:12px 4px 0">{nm} не має вільного часу найближчими тижнями</p>;
  const len = (Date.parse(v.ends_at) - Date.parse(v.starts_at)) / 6e4, near = [], per = {}; let last = null;
  for (const s of d) { const k = s.l.slice(0, 10); if ((per[k] || 0) >= 2 || (last?.k === k && mins(s.l) < last.m + len)) continue; per[k] = (per[k] || 0) + 1; last = { k, m: mins(s.l) }; near.push(s); if (near.length === 4) break; }
  const dates = [...new Set(d.map(s => s.l.slice(0, 10)))], sel = value && !near.some(s => s.l === value.l) ? [...near.slice(0, 3), value] : near, cd = day || value?.l.slice(0, 10) || dates[0];
  return <div class="in" style="margin-top:12px"><p class="sm dim" style="margin:0 4px 8px">Найближчий вільний час: {nm}</p><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">{sel.map(s => { const on = value?.l === s.l; return <button type="button" key={s.l} aria-label={`${full(s.l)}, ${time(s.l)}`} aria-pressed={on} class="row sm" style={{ height: 48, padding: '0 16px', borderRadius: 999, justifyContent: 'space-between', background: on ? 'var(--lil)' : 'var(--bg)', color: on ? 'var(--ti)' : 'var(--ink)' }} onClick={() => onPick(s)}><span class="cut">{s.l.startsWith(a.today) ? 'Сьогодні' : `${WD[wd(s.l) - 1]}, ${+s.l.slice(8, 10)}`}</span><span class="t2">{time(s.l)}</span></button>; })}</div><Btn kind="sec" size="xs" style="width:100%;margin-top:8px" onClick={() => setAll(true)}>Інший день або час</Btn>
    {all && <Sheet title="Новий час" sub={v.client_name} onClose={() => setAll(null)}><div class="scroll-x">{dates.map(x => <button type="button" key={x} class="chip" style="height:60px;flex-direction:column;gap:2px;min-width:56px;padding:0 10px" aria-label={full(x)} aria-pressed={x === cd} onClick={() => setDay(x)}><span class="xs">{WD[wd(x) - 1]}</span><span class="t2">{+x.slice(8)}</span></button>)}</div><p class="sm dim" style="margin:16px 4px 8px">{full(cd)}</p><div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">{d.filter(s => s.l.startsWith(cd)).map(s => <button type="button" class="chip" style="padding:0" key={s.l} aria-pressed={value?.l === s.l} onClick={() => { onPick(s); setAll(null); }}>{time(s.l)}</button>)}</div></Sheet>}</div>;
}
function Message({ a, v, w, to, nm, onClose, onDone, onFail }) {
  const { cfg, today } = a, biz = cfg.business.name, hey = (n => n ? `${n}, вітаємо!` : 'Вітаємо!')(vocative(v.client_name));
  const [text, set] = useState(() => { const h = `${hey} Це ${biz}. На жаль, ${nm} не зможе прийняти вас ${said(v.local_start, today)}.\n\n`; if (v.status === 'cancel_requested') return `${hey} Це ${biz}. Скасували ваш запис ${said(v.local_start, today)}, як ви просили. Напишіть, коли захочете записатися знову.`; return h + (w.k === 'cancel' ? 'Запис скасували. Напишіть, коли вам зручно, і ми підберемо новий час. Вибачте за незручності!' : w.k === 'time' ? `Перенесли ваш запис: ${WDF[wd(w.slot.l) - 1].toLowerCase()}, ${dm(w.slot.l)}, о ${time(w.slot.l)}. Якщо не підходить, напишіть, і ми підберемо інший час.` : `Вас прийме ${to.name} у той самий час. Якщо не підходить, напишіть, і ми підберемо інший варіант.`); }), ok = useRef(false);
  const note = w.k === 'cancel' ? 'Запис скасовано' : w.k === 'time' ? `Новий час: ${when(w.slot.l, today)}, ${time(w.slot.l)}` : `${firstName(to.name)}, ${when(v.local_start, today).toLowerCase()} о ${time(v.local_start)}`;
  const apply = async () => { if (ok.current) return true; try { if (w.k === 'cancel') await rpc('cancel_booking', { p_visit_id: v.visit_id, p_reason: `${nm} не працює` }); else if (w.k === 'time') await rpc('reschedule_booking', { p_visit_id: v.visit_id, p_new_start: w.slot.starts_at, p_expected_version: v.version }); else await rpc('reassign_booking', { p_visit_id: v.visit_id, p_from_resource: w.from, p_to_resource: to.id, p_expected_version: v.version }); ok.current = true; return true; } catch (e) { if (w.k === 'master' && ['NO_SUITABLE_RESOURCE', 'SLOT_TAKEN'].includes(e.code)) toast('Не вийшло: майстер або кабінет уже зайняті. Обери інший варіант'); else say(e); if (e.code !== 'OFFLINE') onFail(); return false; } };
  const sms = async () => { if (await apply()) { openUri(smsHref(v.client_phone, text.trim())); onDone(note); } }, quiet = async () => { if (await apply()) onDone(note); }, cp = async () => { if (await apply()) { await copy(text.trim(), 'Збережено, текст скопійовано'); onDone(note); } };
  return <Sheet title={v.client_name} sub={v.client_phone ? 'Текст готовий, але його можна змінити' : 'Телефону немає. Скопіюй текст і надішли сам'} onClose={onClose} footer={<div class="col g8 grow">{v.client_phone ? <Btn disabled={!text.trim()} onClick={sms}>Зберегти й відкрити SMS</Btn> : <Btn icon="copy" onClick={cp}>Зберегти й скопіювати</Btn>}<Btn kind="sec" size="s" onClick={quiet}>Зберегти без повідомлення</Btn></div>}><textarea class="b-area" aria-label="Текст повідомлення" value={text} onInput={e => set(e.currentTarget.value)} /><p class="sm dim" style="padding:8px 4px 0">{note}</p></Sheet>;
}
