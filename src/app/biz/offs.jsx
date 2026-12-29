import { addDays } from '../../shared/dates.js'; import { useApp } from '../store.jsx'; import { mem, useCal } from '../day/util.jsx'; import { Go, Sec, isWhole, offText } from './lib.jsx';
/** Відпустки й вихідні людини на два місяці вперед: у графіку й у її картці. Раніше їх було видно лише в календарі */
export function Offs({ id }) {
  const a = useApp(), [d] = useCal(a.today, addDays(a.today, 60)), l = (d?.blocks || []).filter(b => b.resource_id === id && b.kind !== 'booking' && b.local_end > a.now && (isWhole(b) || b.local_end.slice(0, 10) > b.local_start.slice(0, 10))).sort((x, y) => x.local_start < y.local_start ? -1 : 1);
  return l.length > 0 && <><Sec>Відпустки й вихідні</Sec><div class="card b-list" style="padding:4px 16px">{l.map(b => <Go key={b.id || b.local_start} label={offText(b)} sub={b.reason || 'Не приймає'} onClick={() => { mem.cal = { view: 'day', date: b.local_start.slice(0, 10) < a.today ? a.today : b.local_start.slice(0, 10) }; a.go('calendar'); }} />)}</div></>;
}
