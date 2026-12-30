// Заповненість оренди: тиждень або місяць одним поглядом. Рядок на обʼєкт, клітинка на день, дотик відкриває цей день у календарі.
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../store.jsx'; import { Screen } from '../frame.jsx'; import { Icon, Round, Segmented, Skeleton, cx } from '../../shared/ui.jsx'; import { WD, addDays, addMonths, dayNum, daysInMonth, dm, mins, monday, monthTitle, wd } from '../../shared/dates.js';
import { Retry, mem, openAt } from '../day/util.jsx'; import { objectOf, objectsOf } from './tidy.js'; import { ICON, range, useStays } from './dates.jsx';

/** Частка дня 0..1: для ночей це ночівля, для годин записані години з робочих */
export function loadOf(cfg, d, days) {
  const out = {}, us = objectsOf(cfg), put = (id, x, v) => { const o = objectOf(cfg, id)?.id; if (o && out[o] && x in out[o]) out[o][x] = Math.min(1, out[o][x] + v); };
  for (const u of us) out[u.id] = Object.fromEntries(days.map(x => [x, 0]));
  for (const v of d.stays) if (v.stay && !['cancelled', 'no_show', 'waitlisted'].includes(v.status)) for (let x = v.stay.from; x < v.stay.to; x = addDays(x, 1)) put(v.stay.unit_id, x, 1);
  const seen = new Set(); for (const h of [...(d.hours || []), ...(d.busy || [])]) { const u = objectOf(cfg, h.unit_id), k = (h.visit_id || h.session_id) + h.local_start + u?.id, x = h.local_start.slice(0, 10); if (!u || seen.has(k)) continue; seen.add(k); const open = openAt(cfg, u.resource_id, x).reduce((n, [a, b]) => n + b - a, 0) || 720, len = (Date.parse(h.local_end + ':00Z') - Date.parse(h.local_start + ':00Z')) / 6e4; put(u.id, x, len / open); }
  return out;
}
const pct = n => `${Math.round(n * 100)}%`, avg = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0;
export function Load() {
  const { cur, cfg, today, go } = useApp(), [view, setView] = useState('month'), [date, setDate] = useState(cur.p.date || today), week = view === 'week', from = week ? monday(date) : date.slice(0, 7) + '-01', n = week ? 7 : daysInMonth(from), to = addDays(from, n - 1), [d, e, reload] = useStays(from, to), days = useMemo(() => Array.from({ length: n }, (_, i) => addDays(from, i)), [from, n]), us = objectsOf(cfg).filter(u => !u.hidden && u.access !== 'free' && u.kind !== 'spot');
  const l = useMemo(() => d && loadOf(cfg, d, days), [cfg, d, days]), step = k => setDate(week ? addDays(from, 7 * k) : addMonths(from, k)), all = l && avg(us.flatMap(u => days.map(x => l[u.id]?.[x] || 0))), show = x => { mem.cal = { view: 'places', date: x }; go('calendar'); };
  return <Screen title="Заповненість" back class="ld-s"><div class="b-fit"><Segmented label="Період" value={view} options={[['week', 'Тиждень'], ['month', 'Місяць']]} onChange={setView} /></div>
    <div class="row g8" style="margin:16px 0 12px"><h2 class="t1 grow">{week ? range(from, to) : monthTitle(from)}{!week && from.slice(0, 4) !== today.slice(0, 4) && ` ${from.slice(0, 4)}`}</h2><Round icon="back" label={week ? 'Попередній тиждень' : 'Попередній місяць'} onClick={() => step(-1)} /><Round icon="next" label={week ? 'Наступний тиждень' : 'Наступний місяць'} onClick={() => step(1)} /></div>
    {!l ? e ? <Retry e={e} onClick={reload} /> : <Skeleton h={84} n={5} /> : <><section class="ld-a"><span class="h1">{pct(all)}</span><span class="sm">зайнято загалом. Ночі рахуємо днями, погодинне годинами</span></section>
      <div class="col g8" style="margin-top:8px">{us.map(u => { const a = avg(days.map(x => l[u.id][x])); return <section key={u.id} class="card ld-u"><div class="row g12"><Icon n={ICON(u.kind)} s={20} /><b class="t2 grow cut">{u.name}</b><b class="t2">{pct(a)}</b></div><div class={cx('ld-c', week && 'wk')}>{!week && Array.from({ length: wd(from) - 1 }, (_, i) => <i key={i} />)}{days.map(x => { const v = l[u.id][x]; return <button type="button" key={x} class={cx(x === today && 'now', v >= .99 ? 'f' : v > 0 && 'p')} style={v > 0 && v < .99 ? { '--v': pct(Math.max(.15, v)) } : undefined} aria-label={`${u.name}, ${dm(x)}: ${v >= .99 ? 'зайнято' : v ? `зайнято на ${pct(v)}` : 'вільно'}`} onClick={() => show(x)}>{week && <small>{WD[wd(x) - 1]}</small>}{dayNum(x)}</button>; })}</div></section>; })}</div>
      <p class="sm dim" style="padding:12px 4px 0">Натисни на день, щоб відкрити його в календарі.</p></>}</Screen>;
}
