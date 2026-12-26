// З чого почати карту: три способи й готові заготовки.
import { Btn, Icon, cx } from '../../shared/ui.jsx'; import { Screen } from '../frame.jsx'; import { Territory } from '../../shared/territory.jsx'; import { WAYS } from './live.jsx'; import { READY } from './map-kit.js';

export const Ways = ({ input, busy, back, onPick }) => <Screen back={back} title="Карта території" class="ln">{input}<p class="dim scr-s" style="line-height:22px">Ти бачиш, де вільно й де прибрати, а гості обирають просто на карті. Почни будь-яким способом, потім усе можна змінити.</p>
  <div class="ms-w">{WAYS.map(([w, icon, t, s], i) => <button type="button" key={w} class={cx('ms-b', !i && 'on')} disabled={!!busy} onClick={() => onPick(w)}><span class="av" style={{ background: ['var(--lem)', 'var(--blu)', 'var(--lil)'][i] }}><Icon n={icon} /></span><span class="grow"><b class="t1">{w === 'photo' && busy === 'photo' ? 'Завантажую…' : t}</b><span class="sm">{s}</span></span><Icon n="next" s={18} /></button>)}</div></Screen>;

/** Готова основа одним дотиком. Далі її можна рухати, прибирати й домальовувати */
export const Ready = ({ back, onPick }) => <Screen back={back} title="Що найбільше схоже?" class="ln" bar={<Btn kind="sec" style="width:100%" onClick={() => onPick([])}>Почати з порожньої</Btn>}><p class="dim scr-s" style="line-height:22px">Обери основу. Свої обʼєкти поставимо на неї самі, тобі лишиться пересунути.</p>
  <div class="ms-g">{READY.map(([k, t, items]) => <button type="button" key={k} class="ms-r" onClick={() => onPick(items)}><Territory t={{ items }} aria-hidden="true" /><b class="t2">{t}</b></button>)}</div></Screen>;
