// Мої бізнеси: перейти в інший або додати новий. Картка вгорі розділу «Бізнес», той самий список у налаштуваннях.
import { useState } from 'preact/hooks';
import { useApp } from '../store.jsx'; import { Btn, Icon, Sheet } from '../../shared/ui.jsx'; import { BizLogo } from '../../shared/photo.jsx'; import { cnt, dm } from '../../shared/dates.js'; import { Sec, attempt, rpc } from './lib.jsx';
import { DEMO } from '../stay/demo.js'; import { DemoBtn } from '../stay/demo.jsx';
const ROLE = { owner: 'Власник', admin: 'Керівник', receptionist: 'Адміністратор', staff: 'Майстер' };
/** Назва в лапках; свої лапки з назви не подвоюємо */
export const quo = s => '«' + s.replace(/^["'«“„]+|["'»”“]+$/g, '') + '»';
/** Видалені бізнеси: 30 днів їх можна повернути разом із записами, клієнтами й командою */
export function Deleted({ title = 'Видалені бізнеси' }) {
  const { me, loadMe, switchBiz } = useApp(), [busy, setBusy] = useState(null), l = me?.deleted || []; if (!l.length) return null;
  const undo = async b => { setBusy(b.id); if (await attempt(() => rpc('restore_business', { p_business_id: b.id }), `${quo(b.name)} повернуто`)) { await loadMe(); switchBiz(b.id); } setBusy(null); };
  return <section aria-label={title}><Sec>{title}</Sec><div class="col g8">{l.map(b => <div key={b.id} class="bz-r bz-d"><BizLogo biz={b} s={44} /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{b.name}</span><span class="sm dim" style="display:block;margin-top:1px">{b.ahead > 0 && `${cnt(b.ahead, 'майбутній запис', 'майбутні записи', 'майбутніх записів')}. `}Повернути можна до {dm(b.until)}</span></span><Btn kind="sec" size="s" busy={busy === b.id} disabled={!!busy} onClick={() => undo(b)}>Повернути</Btn></div>)}</div></section>;
}
/** onGo: закрити шторку перед переходом */
export function BizList({ onGo }) {
  const { me, biz, switchBiz, go } = useApp(), full = me.businesses.filter(b => b.role === 'owner' && b.status === 'trial').length >= 3;      // межа та сама, що в базі
  return <div class="col g8">{me.businesses.map(b => <button type="button" key={b.id} class="bz-r" aria-pressed={b.id === biz.id} onClick={() => { onGo?.(); if (b.id !== biz.id) switchBiz(b.id); }}><BizLogo biz={b} s={44} /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{b.name}</span><span class="sm" style="display:block;margin-top:1px">{ROLE[b.role]}{b.id === biz.id && ', відкрито зараз'}</span></span><i><Icon n="check" s={16} w={2.2} /></i></button>)}
    {full ? <p class="b-note">Це максимум: три бізнеси на один акаунт.</p> : <button type="button" class="b-dash press bz-n" onClick={() => { onGo?.(); go('start'); }}><span class="av" style="width:44px;height:44px;background:var(--lem)"><Icon n="plus" /></span><span class="grow"><span class="t2" style="display:block">Додати бізнес</span><span class="sm dim" style="display:block;margin-top:1px">Окремі записи, клієнти й посилання</span></span></button>}{!full && !me.businesses.some(b => b.name === DEMO) && <DemoBtn onDone={onGo} />}</div>;
}
export function BizCard() {
  const { me, cfg } = useApp(), [open, set] = useState(false), n = me?.businesses.length || 1, b = { ...cfg.business, role: cfg.me.role };
  return <><button type="button" class="bz" aria-haspopup="dialog" onClick={() => set(true)}><BizLogo biz={b} s={52} /><span class="grow"><span class="t2 bz-t">{b.name}</span><span class="sm" style="display:block;margin-top:1px">{n > 1 ? `У тебе ще ${cnt(n - 1, 'бізнес', 'бізнеси', 'бізнесів')}` : b.role && b.role !== 'owner' ? ROLE[b.role] : 'Твій бізнес'}</span></span><span class="bz-b">{n > 1 ? 'Змінити' : 'Додати ще'}<Icon n={n > 1 ? 'down' : 'plus'} s={16} /></span></button>
    {open && <Sheet title={n > 1 ? 'Обери бізнес' : 'Твої бізнеси'} sub={n > 1 ? 'Записи, клієнти й гроші в кожного свої' : null} onClose={() => set(false)}><BizList onGo={() => set(false)} /></Sheet>}</>;
}
