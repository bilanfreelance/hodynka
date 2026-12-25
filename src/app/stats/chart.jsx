// Спільне для «Аналітики» та «Грошей»: гортання періодів, стовпчики, порівняння словами.
import './stats.css';
import { useRef } from 'preact/hooks';
import { Round, cx } from '../../shared/ui.jsx'; import { money as cash, plural } from '../../shared/dates.js';
/** Сума, що не рветься на два рядки */
export const money = (n, c) => cash(n, c).replace(/ /g, '\u00a0');

export const Pager = ({ title, prev, next, onPrev, onNext }) => <div class="st-pg"><Round icon="back" label={prev} s={20} onClick={onPrev} /><span class="t1" aria-live="polite">{title}</span><Round icon="next" label={next} s={20} disabled={!onNext} onClick={onNext} /></div>;
/** Поки вантажиться інший період, на екрані лишається попередній: нічого не стрибає */
export const useKeep = d => { const r = useRef(); if (d) r.current = d; return [r.current, !d]; };

/** items: [{ k, v, name, axis, now }]; від'ємне росте вниз. Стовпчик натискається на всю висоту */
export function Bars({ items, sel, onSel, h = 148, label }) {
  const hi = Math.max(0, ...items.map(x => x.v)), lo = Math.min(0, ...items.map(x => x.v)), all = hi - lo || 1, zero = hi / all * 100;
  return <div role="group" aria-label={label}><div class="st-plot" style={{ height: h }}><i style={{ top: zero + '%' }} />{items.map(x => <button type="button" class="st-col" key={x.k} aria-pressed={x.k === sel} aria-label={x.name} onClick={() => onSel(x.k)}>{x.v !== 0 && <i class={x.v > 0 ? 'up' : 'dn'} style={{ height: `max(3px,${Math.abs(x.v) / all * 100}%)`, ...(x.v > 0 ? { bottom: 100 - zero + '%' } : { top: zero + '%' }) }} />}</button>)}</div>
    <div class="st-ax" aria-hidden="true">{items.map(x => <span key={x.k}>{x.axis && (x.now ? <b>{x.axis}</b> : x.axis)}</span>)}</div></div>;
}
export const Share = ({ part, tone, track = true }) => <span class={cx('st-bar', !track && 'no')} aria-hidden="true"><i style={{ width: Math.max(0, Math.min(1, part)) * 100 + '%', background: tone }} /></span>;

/** «На 12% більше, ніж тижнем раніше»; без тисяч відсотків і ділення на нуль (так само рахує internal.versus у базі) */
export function versus(now, was, than) {
  if (now <= 0 || was <= 0) return null;
  const p = Math.round(now * 100 / was), x = Math.round(now / was);
  return p === 100 ? `Стільки ж, як ${than}` : now >= was * 3 ? `У ${x} ${plural(x, 'раз', 'рази', 'разів')} більше, ніж ${than}` : now > was ? `На ${p - 100}% більше, ніж ${than}` : `На ${Math.min(99, 100 - p)}% менше, ніж ${than}`;
}
