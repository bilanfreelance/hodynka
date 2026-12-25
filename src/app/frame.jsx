// Каркас екрана: шапка, прокрутка, нижня панель або меню.
import { Icon, Round, cx } from '../shared/ui.jsx'; import { useApp } from './store.jsx';
export const NAV = [['today', 'home', 'Сьогодні'], ['calendar', 'calendar', 'Календар'], ['clients', 'users', 'Клієнти'], ['services', 'store', 'Бізнес']];
export function Nav() {
  const { cur, go } = useApp(), on = ['services', 'team', 'schedule', 'rooms'].includes(cur.name) ? 'services' : cur.name;
  return <nav aria-label="Головне меню" class="nav"><div>{NAV.map(([k, i, t]) => <button type="button" key={k} aria-current={on === k ? 'page' : undefined} onClick={() => go(k)}><span><Icon n={i} s={20} /></span><b>{t}</b></button>)}</div><button type="button" class="nav-plus" aria-label="Новий запис" onClick={() => go('new')}><Icon n="plus" s={26} /></button></nav>;
}
/** title: великий заголовок; back: показати «назад»; right: дії праворуч; bar: липка нижня панель; nav: нижнє меню */
export const Screen = ({ title, sub, back, right, bar, nav, top, children, class: c, bg }) => { const a = useApp(); return <div class={cx('scr', a.dir === 'bck' ? 'bck' : 'fwd', nav && 'has-nav', c)} style={bg && { background: bg }}><div class="scr-b">{(back || right || title) && <header class="scr-h">{back && <div class="row g8" style="justify-content:space-between"><Round icon="back" label="Назад" onClick={() => (typeof back === 'function' ? back() : a.back())} />{right && <div class="row g8">{right}</div>}</div>}{title && <div class="row g12" style={{ justifyContent: 'space-between', marginTop: back ? 20 : 0 }}><div class="grow"><h1 class="h1">{title}</h1>{sub && <p class="sm dim" style="margin-top:4px">{sub}</p>}</div>{!back && right}</div>}</header>}{top}{children}</div>{bar && <div class="scr-f">{bar}</div>}{nav && <Nav />}</div>; };
/** Вкладки розділу «Бізнес» */
export const BizTabs = () => { const { cur, go } = useApp(); return <div class="scroll-x" style="margin-bottom:16px">{[['services', 'Послуги'], ['team', 'Команда'], ['schedule', 'Графік'], ['rooms', 'Зали']].map(([k, t]) => <button type="button" class="chip grow" key={k} aria-current={cur.name === k ? 'page' : undefined} onClick={() => go(k)}>{t}</button>)}</div>; };
