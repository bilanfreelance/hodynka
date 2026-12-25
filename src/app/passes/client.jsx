// Абонементи, сертифікати й постійна знижка в картці клієнта. c.passes, c.discount_pct
import { useState } from 'preact/hooks';
import { rpc } from '../../shared/api.js'; import { Btn, Field, Icon, Sheet } from '../../shared/ui.jsx'; import { useApp } from '../store.jsx'; import { attempt, digits } from '../biz/lib.jsx';
import { PassRow, PassSheet } from './shared.jsx';
export function ClientPasses({ c, reload }) {
  const { isDesk, go } = useApp(), l = c.passes || [], live = l.filter(p => p.state === 'active'), old = l.filter(p => p.state !== 'active'), [open, setOpen] = useState(), [all, setAll] = useState(false), [pct, setPct] = useState(false);
  if (!isDesk && !live.length && !c.discount_pct) return null;
  return <section aria-label="Абонементи й знижка"><div class="row g8" style="margin:22px 4px 8px;justify-content:space-between;min-height:24px"><h2 class="t1">Абонементи й знижка</h2>{isDesk && <button type="button" class="sm row g4" style="min-height:44px;margin:-10px 0;font-weight:600" onClick={() => go('passsell', { kind: 'visits', client: { id: c.id, name: c.name, phone: c.phone } })}><Icon n="plus" s={18} />Продати</button>}</div>
    <div class="col g8">{[...live, ...(all ? old : [])].map(p => <PassRow key={p.id} own p={p} onClick={isDesk && (() => setOpen(p.id))} />)}
      {old.length > 0 && !all && <button type="button" class="b-lnk" style="align-self:flex-start;text-align:left" onClick={() => setAll(true)}>Завершені: {old.length}</button>}
      {(isDesk || c.discount_pct > 0) && (() => { const T = isDesk ? 'button' : 'div'; return <T {...(isDesk && { type: 'button', onClick: () => setPct(true) })} class="ps-row"><span class="av" style="width:44px;height:44px;background:var(--mut);color:var(--ink)"><Icon n="percent" s={20} /></span><span class="grow"><span class="t2" style="display:block">Постійна знижка</span><span class="sm dim" style="display:block">{c.discount_pct ? 'Діє на кожен новий запис' : 'Немає'}</span></span>{c.discount_pct > 0 && <span class="t1">{c.discount_pct}%</span>}{isDesk && <Icon n="edit" s={18} />}</T>; })()}</div>
    {open && <PassSheet id={open} onClose={() => setOpen(null)} onChange={reload} />}
    {pct && <Pct c={c} onClose={() => setPct(false)} onSaved={reload} />}</section>;
}
function Pct({ c, onClose, onSaved }) {
  const [v, set] = useState(c.discount_pct ? String(c.discount_pct) : ''), n = +v || 0, bad = n > 100 && 'Не більше 100%';
  const save = async x => { if (await attempt(() => rpc('set_client_discount', { p_client_id: c.id, p_percent: x }), x ? `Постійна знижка ${x}%` : 'Постійної знижки більше немає')) { onSaved(); onClose(); } };
  return <Sheet title="Постійна знижка" sub={c.name} onClose={onClose} footer={<>{c.discount_pct > 0 && <Btn kind="sec" class="grow red" style="padding:0 12px" onClick={() => save(0)}>Прибрати</Btn>}<Btn class="grow" style="padding:0 12px" disabled={!n || !!bad || n === c.discount_pct} onClick={() => save(n)}>Зберегти</Btn></>}>
    <div class="col g12"><div class="ps-four" role="group" aria-label="Швидкий вибір">{[5, 10, 15, 20].map(x => <button type="button" class="chip" key={x} aria-pressed={n === x} onClick={() => set(String(x))}>{x}%</button>)}</div><Field label="Свій відсоток" inputMode="numeric" value={v} error={bad} placeholder="Наприклад, 7" onInput={x => set(digits(x, 3))} />
      <p class="sm dim" style="padding:0 4px;line-height:20px">Знижка сама застосується до нових записів, також онлайн. Уже створені записи не зміняться.</p></div></Sheet>;
}
