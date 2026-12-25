// Мої бізнеси: перейти в інший або додати новий. Картка вгорі розділу «Бізнес», той самий список у налаштуваннях.
import { useState } from 'preact/hooks';
import { useApp } from '../store.jsx'; import { Icon, Sheet } from '../../shared/ui.jsx'; import { BizLogo } from '../../shared/photo.jsx'; import { cnt } from '../../shared/dates.js';
const ROLE = { owner: 'Власник', admin: 'Керівник', receptionist: 'Адміністратор', staff: 'Майстер' };
/** onGo: закрити шторку перед переходом */
export function BizList({ onGo }) {
  const { me, biz, switchBiz, go } = useApp(), full = me.businesses.filter(b => b.role === 'owner' && b.status === 'trial').length >= 3;      // межа та сама, що в базі
  return <div class="col g8">{me.businesses.map(b => <button type="button" key={b.id} class="bz-r" aria-pressed={b.id === biz.id} onClick={() => { onGo?.(); if (b.id !== biz.id) switchBiz(b.id); }}><BizLogo biz={b} s={44} /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{b.name}</span><span class="sm" style="display:block;margin-top:1px">{b.id === biz.id ? 'Зараз відкрито' : ROLE[b.role]}</span></span><i><Icon n="check" s={16} w={2.2} /></i></button>)}
    {full ? <p class="b-note">У тебе вже три бізнеси, це найбільше на одну людину.</p> : <button type="button" class="b-dash press bz-n" onClick={() => { onGo?.(); go('start'); }}><span class="av" style="width:44px;height:44px;background:var(--lem)"><Icon n="plus" /></span><span class="grow"><span class="t2" style="display:block">Додати бізнес</span><span class="sm dim" style="display:block;margin-top:1px">Окремі записи, клієнти й посилання</span></span></button>}</div>;
}
export function BizCard() {
  const { me, cfg } = useApp(), [open, set] = useState(false), n = me?.businesses.length || 1, b = { ...cfg.business, role: cfg.me.role };
  return <><button type="button" class="bz" aria-haspopup="dialog" onClick={() => set(true)}><BizLogo biz={b} s={52} /><span class="grow"><span class="t2 bz-t">{b.name}</span><span class="sm" style="display:block;margin-top:1px">{n > 1 ? `Ще ${cnt(n - 1, 'бізнес', 'бізнеси', 'бізнесів')} у тебе` : b.role && b.role !== 'owner' ? ROLE[b.role] : 'Твій бізнес'}</span></span><span class="bz-b">{n > 1 ? 'Змінити' : 'Додати ще'}<Icon n={n > 1 ? 'down' : 'plus'} s={16} /></span></button>
    {open && <Sheet title={n > 1 ? 'Обери бізнес' : 'Твої бізнеси'} sub={n > 1 ? 'Записи, клієнти й гроші в кожного свої' : null} onClose={() => set(false)}><BizList onGo={() => set(false)} /></Sheet>}</>;
}
