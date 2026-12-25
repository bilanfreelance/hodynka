// Після візиту: запропонувати наступний через 2, 3, 4 або 6 тижнів
import { Icon } from '../shared/ui.jsx'; import { WD, dm, time, wd } from '../shared/dates.js'; import { nextDate, weeksText } from '../shared/again.js';
import { useApp } from './store.jsx'; import { isOver, openAt } from './day/util.jsx';
export function Repeat({ v }) {
  const { cfg, now, today, go } = useApp(), n = v.next_visit;
  // next_visit приходить разом із повними даними запису: до того нічого не пропонуємо
  if (n === undefined || !v.client_id || ['cancelled', 'no_show', 'cancel_requested', 'waitlisted'].includes(v.status) || !isOver(v, now)) return null;
  if (n) return <button type="button" class="card press row g12" style="width:100%;border-radius:20px;padding:12px 16px 12px 12px" onClick={() => go('visit', { id: n.visit_id })}><span class="av" style="width:44px;height:44px;background:var(--lil)"><Icon n="calendar" s={20} /></span><span class="grow"><span class="sm dim" style="display:block">Наступний візит</span><span class="t2" style="display:block">{dm(n.local_start)}, {time(n.local_start)}</span></span><Icon n="next" s={18} /></button>;
  const res = v.items.flatMap(i => i.resources), staff = [...new Set(res.filter(r => r.kind === 'staff').map(r => r.id))], room = !staff.length && res.find(r => r.kind === 'room')?.id;
  const who = staff.length === 1 ? staff[0] : null, len = Object.fromEntries(v.items.map(i => [i.service_id, Math.round((Date.parse(i.ends_at) - Date.parse(i.starts_at)) / 6e4)]));
  const open = date => go('new', { client: { id: v.client_id, name: v.client_name, phone: v.client_phone }, serviceIds: v.items.map(i => i.service_id), staffId: who, roomId: room || undefined, date, time: time(v.local_start), soft: true, len });
  return <section class="card" style="border-radius:20px" aria-label="Записати наступний візит"><h2 class="t2">Записати наступний візит</h2><p class="sm dim" style="margin-top:2px">Ті самі послуги{staff.length === 1 ? ' й майстер' : ''}, лишиться перевірити час</p>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px">{[2, 3, 4, 6].map(w => { const d = nextDate(today, v.local_start.slice(0, 10), w, x => openAt(cfg, who || room || null, x).length > 0); return <button type="button" key={w} class="svc" style="text-align:center;border-radius:20px" onClick={() => open(d)}><b>{weeksText(w)}</b><span>{WD[wd(d) - 1]}, {dm(d)}</span></button>; })}</div></section>;
}
