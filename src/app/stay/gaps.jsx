// Порожні дні між двома бронюваннями: одну-дві ночі, які самі продаються рідко. Підказуємо їх і допомагаємо здати.
import { useState } from 'preact/hooks';
import { rpc } from '../../shared/api.js'; import { addDays, diffDays, money } from '../../shared/dates.js'; import { Btn, Icon, Sheet, Skeleton } from '../../shared/ui.jsx'; import { useApp } from '../store.jsx'; import { Screen } from '../frame.jsx'; import { Retry } from '../day/util.jsx';
import { Sec, attempt } from '../biz/lib.jsx'; import { nights, nightsText, range, useStays } from './dates.jsx'; import { UnitPic } from './kit.jsx';

const FAR = 45, MAX = 3;
/** Вільні 1–3 ночі, затиснуті між зайнятими. Закриті дати теж межа: там уже нікого не поселити */
export function gapsOf(cfg, d, today) {
  const end = addDays(today, FAR); return nights(cfg).filter(u => !u.hidden).flatMap(u => {
    const busy = [...(d.stays || []).filter(v => v.stay?.unit_id === u.id && v.stay.state !== 'out' && !['cancelled', 'no_show', 'waitlisted'].includes(v.status)).map(v => [v.stay.from, v.stay.to, 1]), ...(d.blocks || []).filter(b => b.unit_id === u.id && diffDays(b.local_start.slice(0, 10), b.local_end.slice(0, 10)) > 0).map(b => [b.local_start.slice(0, 10), b.local_end.slice(0, 10), 0])].sort((a, b) => a[0] < b[0] ? -1 : 1), out = [];
    for (let i = 0, last = null; i < busy.length; i++) { const [a, b, live] = busy[i]; if (last && a > last[0] && (live || last[1])) { const from = last[0] < today ? today : last[0], n = diffDays(from, a); if (n >= 1 && n <= MAX && from < end && from >= today) out.push({ u, from, to: a, n }); } if (!last || b > last[0]) last = [b, live]; }
    return out; }).sort((a, b) => a.from < b.from ? -1 : 1);
}
const dealOf = (cfg, g) => (cfg.business.seasons || []).find(s => s.unit_ids?.length === 1 && s.unit_ids[0] === g.u.id && s.from <= g.from && s.to >= addDays(g.to, -1) && s.percent < 0);
export function GapsHint() {
  const { cfg, today, go, isDesk } = useApp(), [d] = useStays(today, addDays(today, FAR + 5)); if (!isDesk || !d) return null; const l = gapsOf(cfg, d, today).filter(g => !dealOf(cfg, g)); if (!l.length) return null;
  return <button type="button" class="pd" onClick={() => go('gaps')}><span class="av" style="background:var(--blu);color:var(--ti)"><Icon n="calendar" s={20} /></span><span class="grow"><b class="t2">Порожні дні між гостями: {l.length}</b><span class="sm dim cut" style="display:block">{l.slice(0, 2).map(g => `${g.u.name}, ${range(g.from, g.to)}`).join('; ')}</span></span><Icon n="next" s={18} /></button>;
}
export function Gaps() {
  const { cfg, today, back, go, biz, reload, isAdmin } = useApp(), [d, e, again] = useStays(today, addDays(today, FAR + 5)), [pick, set] = useState(null), l = d && gapsOf(cfg, d, today), [busy, wait] = useState(false), cur = cfg.business.currency;
  const deal = async p => { wait(true); const ok = await attempt(async () => { await rpc('save_season', { p_business_id: biz.id, p: { name: 'Вільні дні', from: pick.from, to: addDays(pick.to, -1), unit_ids: [pick.u.id], percent: -p, price: null, min_nights: 1 } }); await reload(); }, `Знижка ${p}% діє на ${range(pick.from, pick.to)}`); wait(false); if (ok) set(null); };
  const undo = async s => { if (await attempt(async () => { await rpc('delete_season', { p_id: s.id }); await reload(); }, 'Ціна знову звичайна')) set(null); };
  return <Screen back={back} title="Порожні дні" class="ln"><p class="sm dim scr-s">Одна, дві чи три вільні ночі між двома бронюваннями, на {FAR} днів уперед. Знижка на ці дні допоможе їх здати.</p>
    {!l ? e ? <Retry e={e} onClick={again} /> : <Skeleton h={76} n={3} /> : !l.length ? <div class="em-b"><span class="av" style="width:64px;height:64px;background:var(--lil2)"><Icon n="check" s={28} /></span><h2 class="t1">Порожніх днів немає</h2><p class="sm dim">Між бронюваннями все зайнято або вільно надовго.</p></div>
      : <div class="col g8">{l.map(g => { const s = dealOf(cfg, g), hard = !s && (g.u.min_nights || 1) > g.n; return <button type="button" class="sy-u" key={g.u.id + g.from} onClick={() => set(g)}><UnitPic u={g.u} s={48} /><span class="grow"><span class="t2 cut">{g.u.name}</span><span class="sm dim" style="display:block">{range(g.from, g.to)}, {nightsText(g.n)}</span>{hard && <span class="sm" style="display:block">Зараз не забронюють: тут від {g.u.min_nights} ночей</span>}</span>{s ? <span class="chip-s">{s.percent}%</span> : <Icon n="next" s={18} />}</button>; })}</div>}
    {pick && (() => { const s = dealOf(cfg, pick); return <Sheet title={range(pick.from, pick.to)} sub={`${pick.u.name}, ${nightsText(pick.n)} між гостями`} onClose={() => set(null)}>
      {s ? <><p style="line-height:24px;margin-bottom:12px">Знижка {-s.percent}% уже діє. Гості бачать її на сторінці бронювання.</p>{isAdmin && <Btn kind="sec" style="width:100%" onClick={() => undo(s)}>Прибрати знижку</Btn>}</> : <>
        {isAdmin && <><Sec>Знижка на ці дні</Sec><div class="gp-p">{[10, 15, 20, 30].map(p => <button type="button" key={p} disabled={busy} onClick={() => deal(p)}><b>−{p}%</b><span class="sm">{money(Math.round(pick.u.price * (100 - p) / 100), cur)} за ніч</span></button>)}</div><p class="sm dim" style="padding:10px 4px 16px">{pick.u.min_nights > pick.n ? `Звичайно тут від ${pick.u.min_nights} ночей, а на ці дні пустимо й на одну.` : 'Діятиме лише на ці дні й лише на цей обʼєкт.'}</p></>}
        <div class="col g8"><Btn kind="card" icon="chat" onClick={() => { set(null); go('reply', { from: pick.from, to: pick.to }); }}>Написати комусь, хто питав</Btn><Btn kind="card" icon="plus" onClick={() => { set(null); go('new', { kind: 'stay', unit_id: pick.u.id, date: pick.from, to: pick.to }); }}>Забронювати вручну</Btn></div></>}</Sheet>; })()}
  </Screen>;
}
