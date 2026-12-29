import { useState } from 'preact/hooks'; import { useApp } from '../store.jsx'; import { Icon } from '../../shared/ui.jsx'; import { attempt } from '../biz/lib.jsx'; import { makeDemo } from './demo.js';
/** Кнопка «Подивитися на прикладі»: створює бізнес із вигаданими даними й одразу відкриває його */
export function DemoBtn({ onDone }) {
  const { me, loadMe, switchBiz } = useApp(), [step, set] = useState(null);
  const go = async () => { if (step) return; set('Готую приклад'); const id = await attempt(() => makeDemo(me?.user?.name, set)); if (id) { await loadMe(); switchBiz(id); onDone?.(); } set(null); };
  return <button type="button" class="b-dash press bz-n" disabled={!!step} aria-busy={!!step} onClick={go}><span class="av" style="width:44px;height:44px;background:var(--lil);color:var(--ti)"><Icon n="view" /></span><span class="grow"><span class="t2" style="display:block">{step ? `${step}…` : 'Подивитися на прикладі'}</span><span class="sm dim" style="display:block;margin-top:1px">Готова база відпочинку з вигаданими гостями. Видалиш будь-коли</span></span></button>;
}
