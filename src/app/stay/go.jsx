// «Приїхали» й «Виїхали» одним дотиком. Перепитуємо лише тоді, коли гості приїхали зарано або їдуть раніше, ніж заброньовано.
import { useState } from 'preact/hooks'; import { rpc } from '../../shared/api.js'; import { addDays, diffDays, dm, dur, mins, money } from '../../shared/dates.js'; import { Btn, Icon, Sheet } from '../../shared/ui.jsx';
import { useApp } from '../store.jsx'; import { act, got } from '../day/util.jsx'; import { nightsText, useQuote } from './dates.jsx';

const mark = (v, state, ok) => act(() => rpc('stay_state', { p_visit_id: v.visit_id, p: { state } }), ok);
/** [почати(kind), вікно із запитанням або false] */
export function useMoves(v, done) {
  const { today, now, touch } = useApp(), [ask, set] = useState(null), s = v.stay, end = () => { set(null); touch(); done?.(); };
  const early = s.from === today ? mins(s.check_in) - mins(now) : 0;
  const run = async kind => await mark(v, kind, kind === 'in' ? 'Гості приїхали' : 'Гості виїхали, тепер прибирання') && end();
  const go = kind => kind === 'in' && early >= 30 ? set('in') : kind === 'out' && s.to > today ? set('out') : run(kind);
  return [go, ask === 'in' ? <Sheet title="Приїхали раніше?" sub={`${s.unit}, ${v.client_name}`} onClose={() => set(null)} footer={<><Btn kind="sec" class="grow" onClick={() => set(null)}>Ще ні</Btn><Btn class="grow" onClick={() => run('in')}>Так, приїхали</Btn></>}><p style="line-height:24px">Заселення від {s.check_in}, це ще за {dur(Math.floor(early / 10) * 10)}.</p></Sheet> : ask === 'out' && <Early v={v} onClose={() => set(null)} onDone={end} plain={() => run('out')} />];
}
/** Гості їдуть раніше: звільнити ночі, що лишилися, і перерахувати ціну. У день заселення перша ніч лишається за ними */
function Early({ v, onClose, onDone, plain }) {
  const { today } = useApp(), s = v.stay, till = s.from < today ? today : addDays(s.from, 1), n = diffDays(till, s.to), [q, e] = useQuote(n ? { visit_id: v.visit_id, to: till } : null), [busy, setBusy] = useState(false), was = v.total + (v.discount || 0) + (v.covered || 0), m = x => money(x, v.currency), back = q ? Math.max(0, got(v) - Math.max(0, v.total - (was - q.total))) : 0;
  const free = async () => { setBusy(true); const r = await act(() => rpc('stay_change', { p_visit_id: v.visit_id, p: { to: till }, p_expected_version: v.version, p_expected_total: q.total })); if (r && await mark(v, 'out', back > 0 ? `Гості виїхали. Поверни їм ${m(back)}` : 'Гості виїхали, дати знову вільні')) return onDone(); setBusy(false); };
  if (!n) return <Sheet title="Гості вже виїхали?" sub={`${s.unit}, ${v.client_name}. Заброньовано до ${dm(s.to)}`} onClose={onClose} footer={<><Btn kind="sec" class="grow" onClick={onClose}>Ще ні</Btn><Btn class="grow" onClick={plain}>Так, виїхали</Btn></>}><p style="line-height:24px">Гості заселилися сьогодні. Після цього обʼєкт треба буде прибрати.</p></Sheet>;
  return <Sheet title="Гості виїхали раніше" sub={`${s.unit}, ${v.client_name}. Заброньовано до ${dm(s.to)}`} onClose={onClose}><p style="line-height:24px;margin-bottom:14px">Звільнити {nightsText(n)}, що {n === 1 ? 'лишилася' : 'лишилися'}? {n === 1 ? 'Її зможе' : 'Їх зможе'} забронювати хтось інший.</p>
    <div class="col g8"><button type="button" class="sy-ask" disabled={!q?.ok || busy} onClick={free}><span class="grow"><b class="t2">Звільнити й перерахувати ціну</b><span class="sm dim">{e || q && !q.ok ? 'Для цього бронювання перерахувати не можна' : !q ? 'Рахуємо ціну…' : `Було ${m(was)}, стане ${m(q.total)}${back > 0 ? `. Повернути гостю ${m(back)}` : ''}`}</span></span><Icon n="next" s={18} /></button>
      <button type="button" class="sy-ask" disabled={busy} onClick={plain}><span class="grow"><b class="t2">Лишити ціну й дати</b><span class="sm dim">Гість платить за всі ночі, обʼєкт зайнятий до {dm(s.to)}</span></span><Icon n="next" s={18} /></button></div></Sheet>;
}
/** Кнопка в рядку гостя чи на картці обʼєкта; коли робити нічого, галочка або порожньо */
export const StayGo = ({ v, kind, size = 'xs', onDone, style }) => { const { isDesk, sync } = useApp(), [go, ask] = useMoves(v, onDone), s = v.stay, past = kind === 'in' ? s.state !== 'booked' : s.state === 'out';
  if (!isDesk || v.pay_until || v.status !== 'confirmed' || past) return <span class="sy-ok" aria-hidden="true">{past && <Icon n="check" s={18} />}</span>;
  return <><Btn size={size} class="grow0" style={style} kind={kind === 'in' ? 'pri' : 'sec'} disabled={sync} onClick={() => go(kind)}>{kind === 'in' ? 'Приїхали' : 'Виїхали'}</Btn>{ask}</>; };
