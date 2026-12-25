// Каркас екрана: шапка, прокрутка, нижня панель або меню.
import { Icon, Round, cx } from '../shared/ui.jsx'; import { SUB, useApp } from './store.jsx';
export const NAV = [['today', 'home', 'Сьогодні'], ['calendar', 'calendar', 'Календар'], ['clients', 'users', 'Клієнти'], ['biz', 'store', 'Бізнес']];
export function Nav() {
  const { cur, go, wide } = useApp(), on = SUB.includes(cur.name) ? 'biz' : cur.name;
  if (wide) return null; // на компʼютері меню постійне, див. desk.jsx
  return <nav aria-label="Головне меню" class="nav"><div>{NAV.map(([k, i, t]) => <button type="button" key={k} aria-current={on === k ? 'page' : undefined} onClick={() => go(k)}><span><Icon n={i} s={20} /></span><b>{t}</b></button>)}</div><button type="button" class="nav-plus" aria-label="Новий запис" onClick={() => go('new')}><Icon n="plus" s={26} /></button></nav>;
}
/** Шапка вкладеного екрана: стрілка (чи хрестик), назва й дії в одному рядку, завжди на тому самому місці. Не прокручується.
 *  У панелі на компʼютері хрестик праворуч закриває її всю, а стрілка є, лише коли під цим екраном лежить інший */
export const Bar = ({ title, back = true, icon = 'back', right }) => { const a = useApp(), { pane } = a, side = pane && pane.where !== 'main', go = () => (typeof back === 'function' ? back() : a.back()); return <header class="hdr">{(!side || (pane.where === 'side' && pane.depth > 0)) && <Round icon={side ? 'back' : icon} s={!side && icon === 'x' ? 20 : 22} label={!side && icon === 'x' ? 'Закрити' : 'Назад'} onClick={go} />}<h1 class="hdr-t cut">{title}</h1>{(right || side) && <div class="row g8" style="flex:none">{right}{pane?.where === 'side' && <Round icon="x" s={20} label="Закрити панель" onClick={pane.close} />}</div>}</header>; };
/** back: вкладений екран зі стрілкою (Bar); без back назва велика, це головні вкладки. close: хрестик замість стрілки. right: дії праворуч; bar: липка нижня панель; nav: нижнє меню.
 *  .scr-c на телефоні не існує (display:contents), а на компʼютері розкладає вміст у колонки: див. desk.css */
export const Screen = ({ title, sub, back, close, right, bar, nav, top, children, class: c, bg }) => { const a = useApp(); return <div class={cx('scr', a.dir === 'bck' ? 'bck' : 'fwd', nav && 'has-nav', (back || close) && 'has-bar', c)} style={bg && { background: bg }}>{(back || close) && <Bar title={title} back={close || back} icon={close ? 'x' : 'back'} right={right} />}<div class="scr-b">{!back && !close && (right || title) && <header class="scr-h row g12" style="justify-content:space-between;min-height:48px"><div class="grow"><h1 class="h1">{title}</h1></div>{right}</header>}{sub && <p class="sm dim scr-s">{sub}</p>}{top}<div class="scr-c">{children}</div></div>{bar && <div class="scr-f">{bar}</div>}{nav && <Nav />}</div>; };
/** Вкладки розділу «Бізнес» */
export const BizTabs = () => { const { cur, go } = useApp(); return <div class="scroll-x" style="margin-bottom:16px">{[['services', 'Послуги'], ['team', 'Команда'], ['schedule', 'Графік'], ['rooms', 'Зали']].map(([k, t]) => <button type="button" class="chip grow" key={k} aria-current={cur.name === k ? 'page' : undefined} onClick={() => go(k)}>{t}</button>)}</div>; };
