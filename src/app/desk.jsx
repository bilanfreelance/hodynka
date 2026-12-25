// Розкладка для компʼютера (від 1100 px): постійне меню ліворуч, головний екран і панель праворуч.
// Телефон і планшет цього файла не помічають: Desk малює їм лише верхній екран стосу, як і раніше.
import './desk.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cnt } from '../shared/dates.js'; import { Btn, Icon, Sheet, cx, tint, useBack } from '../shared/ui.jsx'; import { BizLogo } from '../shared/photo.jsx'; import { native } from '../shared/config.js';
import { Ctx, mainAt, useApp, useMedia } from './store.jsx'; import { NAV } from './frame.jsx'; import { useNews } from './day/news.jsx'; import { Ava, mem, openText } from './day/util.jsx';

const MORE = [['news', 'bell', 'Події'], ['settings', 'settings', 'Налаштування']], KEYS = [...NAV, ...MORE].map(x => x[0]);
/** Бізнеси людини: перейти в інший або в налаштування */
export function BizPick({ onClose }) {
  const { me, biz, switchBiz, go, wide, nav } = useApp();
  return <Sheet title="Твої бізнеси" onClose={onClose}><div class="col g8">{me.businesses.map((b, i) => <button type="button" key={b.id} class="vrow" style="background:var(--card);padding:12px" aria-current={b.id === biz.id || undefined} onClick={() => { onClose(); if (b.id !== biz.id) switchBiz(b.id); }}><Ava name={b.name} t={tint(i)} /><span class="t2 grow cut">{b.name}</span>{b.id === biz.id && <Icon n="check" />}</button>)}<Btn kind="card" icon="settings" onClick={() => { onClose(); wide ? nav('settings') : go('settings'); }}>Налаштування</Btn></div></Sheet>;
}
export function Side() {
  const { me, biz, cfg, today, now, stack, nav, goFrom, theme, setTheme } = useApp(), [pick, setPick] = useState(false), news = useNews(), many = me.businesses.length > 1, main = stack[mainAt(stack)], on = KEYS.includes(main.name) ? main.name : 'biz', b = cfg?.business || biz, dark = theme === 'dark';
  // У відкритому дні календаря новий запис одразу на цей день
  const add = () => { const c = mem.cal; goFrom(main.k, 'new', main.name === 'calendar' && c?.view === 'day' && c.date >= today ? { date: c.date } : {}); };
  const item = ([k, i, t]) => <button type="button" key={k} class="sd-i" aria-current={on === k ? 'page' : undefined} onClick={() => nav(k)}><Icon n={i} s={21} /><span class="grow cut">{t}</span>{k === 'news' && news.unread > 0 && <i class="sd-n" role="img" aria-label={cnt(news.unread, 'нова подія', 'нові події', 'нових подій')}>{news.unread > 99 ? '99+' : news.unread}</i>}</button>;
  return <aside class="sd"><button type="button" class="sd-b" aria-label={many ? `${b.name}, обрати бізнес` : `${b.name}, налаштування`} onClick={() => many ? setPick(true) : nav('settings')}><BizLogo biz={b} /><span class="grow"><span class="row g4"><span class="t2 cut">{b.name}</span>{many && <Icon n="down" s={16} />}</span>{cfg && <span class="xs dim sd-o">{openText(cfg, today, now)}</span>}</span></button>
    <button type="button" class="sd-new" disabled={!cfg} onClick={add}><Icon n="plus" s={22} />Новий запис</button>
    <nav aria-label="Головне меню" class="sd-l">{NAV.map(item)}<span class="sd-gap" />{MORE.map(item)}<button type="button" class="sd-i" onClick={() => setTheme(dark ? 'light' : 'dark')}><Icon n={dark ? 'sun' : 'moon'} s={21} /><span class="grow cut">{dark ? 'Світла тема' : 'Темна тема'}</span></button></nav>
    {pick && <BizPick onClose={() => setPick(false)} />}</aside>;
}

/** Один екран стосу зі своїм cur і go. where: solo (телефон) | main | mid (картка клієнта поруч зі списком) | side (панель) */
function Pane({ e, where, off, S, depth, shown, close }) {
  const a = useApp(), el = useRef(), dir = useRef(a.dir).current, panel = where === 'mid' || where === 'side';
  const v = where === 'solo' ? { ...a, shown } : { ...a, dir, cur: e, go: (n, p, o) => a.goFrom(e.k, n, p, o), pane: { where, depth, close }, shown };
  // Нова панель забирає фокус, а коли закриється, повертає його туди, звідки її відкрили
  useLayoutEffect(() => { if (!panel) return; const was = document.activeElement, box = el.current; box.focus({ preventScroll: true }); return () => { const f = document.activeElement; if (was?.isConnected && (!f || f === document.body || box.contains(f))) was.focus({ preventScroll: true }); }; }, [panel]);
  return <section ref={el} class={cx('pane', where, 'p-' + e.name, off && 'off')} {...(panel && { tabIndex: -1, 'aria-label': { visit: 'Запис', new: 'Новий запис', client: 'Клієнт' }[e.name] })}><Ctx.Provider value={v}><S key={e.name} /></Ctx.Provider></section>;
}
/** Поки панель відкрита, «Назад» і Esc закривають саме її, навіть якщо під нею незбережена форма */
const Close = () => { const { back } = useApp(); useBack(() => { back(); }); return null; };
const Hint = () => <section class="pane mid"><div class="scr"><div class="dk-none"><span class="av"><Icon n="user" s={28} /></span><div class="t1">Тут буде картка клієнта</div><p class="sm dim">Обери людину зі списку, щоб побачити контакти, нотатку й усі записи.</p></div></div></section>;

/** hold: посилання ще відкривається, адресу поки не чіпати */
export function Desk({ screens, home, hold }) {
  const a = useApp(), { stack, wide } = a, roomy = useMedia('(min-width:1400px)'), at = e => screens[e.name] || home, i = wide ? mainAt(stack) : stack.length - 1, main = stack[i], over = stack.slice(i + 1), last = over[over.length - 1];
  useAddress(a, hold);
  const two = wide && main.name === 'clients', mid = two ? [...over].reverse().find(e => e.name === 'client') : null, side = last && last !== mid ? last : null, cover = two && side && !roomy;
  const shown = wide ? { visit: last?.name === 'visit' ? last.p.id : null, client: mid?.p.id } : {};
  // Один список із ключами: коли вікно міняє ширину, екран переходить з панелі на весь екран (і назад), не втрачаючи вписаного
  const pane = (e, p) => <Pane key={e.k + e.name} e={e} S={at(e)} shown={shown} {...p} />;
  return <div class={cx('view', two && 'two', side && 'open')}>{[pane(main, { where: wide ? 'main' : 'solo' }), two && !mid && !cover && <Hint key="hint" />,
    ...over.map((e, n) => pane(e, { where: e === mid ? 'mid' : 'side', off: e !== side && (e !== mid || cover), depth: two && e !== mid && roomy ? over.slice(0, n).filter(x => x !== mid).length : n, close: () => a.shut(stack.indexOf(mid || main) + 1) })),
    last && <Close key="close" />]}</div>;
}

/** На компʼютері адреса показує, де ти: її можна оновити, зберегти в закладках чи надіслати колезі */
function useAddress({ wide, stack, biz, me }, hold) {
  // Екран, якому потрібне щось, крім id, сам за адресою не відкриється: показуємо той, що під ним
  const plain = x => ['visit', 'client', 'calendar'].includes(x.name) || (x.name !== 'new' && Object.keys(x.p).every(k => k === 'id' || k === 'month'));
  const e = [...stack].reverse().find(plain) || stack[0], id = typeof e.p.id === 'string' ? e.p.id : null, many = me?.businesses.length > 1, [, tick] = useState(0), c = e.name === 'calendar' && mem.cal;
  useEffect(() => { mem.onCal = () => tick(x => x + 1); return () => { mem.onCal = null; }; }, []);
  const q = !wide || native ? null : e.name === 'visit' ? `?visit=${id}` : `?go=${e.name}` + (many ? `&b=${biz.id}` : '') + (id ? `&id=${id}` : '') + (c?.date ? `&d=${c.date}&v=${c.view}` : '');
  useEffect(() => { if (native || hold) return; const to = location.pathname + (q || ''); if (location.pathname + location.search !== to) history.replaceState(history.state, '', to); }, [q, hold]);
  useEffect(() => () => { if (!native) history.replaceState(history.state, '', location.pathname); }, []);
}
