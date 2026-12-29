// Кухня: скільки порцій готувати і кому. Рахує база: замовлене під час бронювання, докуплене потім і те, що входить у пакети.
import { useEffect, useState } from 'preact/hooks';
import { addDays, dayNum, dm, relDay } from '../../shared/dates.js'; import { rpc } from '../../shared/api.js'; import { Empty, Icon, Skeleton } from '../../shared/ui.jsx'; import { Screen } from '../frame.jsx'; import { useApp } from '../store.jsx'; import { Retry } from '../day/util.jsx'; import { MEALS, portions } from '../../shared/meals.jsx';
const feeds = cfg => (cfg.business.addons || []).some(a => a.meal);
function usePlan(from, to, on = true) {
  const { biz, rev } = useApp(), [s, set] = useState({}), [k, again] = useState(0);
  useEffect(() => { if (!on) return; let live = true; rpc('meals_plan', { p_business_id: biz.id, p_from: from, p_to: to }).then(d => live && set({ d }), e => live && set(o => ({ ...o, e }))); return () => { live = false; }; }, [from, to, on, rev, k]);
  return [s.d, s.e, () => again(x => x + 1)];
}
/** На «Сьогодні»: порції на сьогодні й завтра. Немає замовлень, немає й картки */
export function MealsHint() {
  const { cfg, today, go } = useApp(), on = feeds(cfg), next = addDays(today, 1), [d] = usePlan(today, next, on); if (!on || !d?.length) return null;
  return <button type="button" class="card kt-h" onClick={() => go('kitchen')}><span class="av" style="width:44px;height:44px;background:var(--lem);color:var(--ti)"><Icon n="pot" s={22} /></span><span class="grow"><b class="t2">Кухня</b>{[today, next].map(x => { const l = d.filter(m => m.d === x); return l.length > 0 && <span key={x} class="kt-l"><span class="sm dim">{relDay(x, today)}: {l.map(m => `${m.name} ${m.n}`).join(', ')}</span></span>; })}</span><Icon n="next" s={18} /></button>;
}
function Kitchen() {
  const { cfg, today, go, isAdmin } = useApp(), days = Array.from({ length: 14 }, (_, i) => addDays(today, i)), [day, set] = useState(today), [d, e, again] = usePlan(today, days[13]), l = (d || []).filter(m => m.d === day), W = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  return <Screen title="Кухня" back class="ln"><div class="scroll-x ml-d" role="group" aria-label="День" style="flex-wrap:nowrap">{days.map(x => <button type="button" key={x} aria-pressed={x === day} aria-label={dm(x)} style="flex:none" onClick={() => set(x)}><span><small>{x === today ? 'Сьогодні' : W[new Date(x + 'T00:00Z').getUTCDay()]}</small>{dayNum(x)}</span></button>)}</div>
    {!d ? e ? <Retry e={e} onClick={again} /> : <Skeleton h={120} n={2} /> : !l.length ? <Empty icon="pot" title="На цей день нічого готувати" text={feeds(cfg) ? 'Щойно гості замовлять їжу, порції зʼявляться тут' : 'Додай сніданок, обід чи вечерю, і гості замовлять їх разом із проживанням'}>{!feeds(cfg) && isAdmin && <button type="button" class="b-lnk" onClick={() => go('addons')}>Додати харчування</button>}</Empty>
      : l.map(m => <section class="card kt-c" key={m.name + m.serve} aria-label={m.name}><div class="row g12"><span class="av" style="width:44px;height:44px;background:var(--lil);color:var(--ti)"><Icon n={MEALS[m.meal][1]} s={22} /></span><span class="grow"><b class="t1" style="display:block">{m.name}</b><span class="sm dim">о {m.serve}</span></span><b class="t1">{portions(m.n)}</b></div>
        {m.list.map(x => <button type="button" class="mrow" key={x.visit_id} onClick={() => go('visit', { id: x.visit_id })}><span class="grow cut">{x.unit}{x.kids > 0 && <span class="sm dim">, у компанії є діти: {x.kids}</span>}</span><b>{x.n}</b><Icon n="next" s={16} /></button>)}</section>)}</Screen>;
}
export const KITCHEN = { kitchen: Kitchen };
