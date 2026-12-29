// Спільний стан застосунку бізнесу. Екрани отримують усе через useApp().
import { createContext } from 'preact'; import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { rpc, cached, store, watchStale, getSession, onSession, signOut } from '../shared/api.js'; import { native } from '../shared/config.js'; import { nowIn } from '../shared/dates.js'; import { backsDepth, isEsc, goBack, useBack, toast } from '../shared/ui.jsx';
import { turnOff } from './webpush.jsx'; import { useRentWords } from './rent-words.js'; import { onlyRent, tidy } from './stay/tidy.js'; import { sameLang } from './lang.js';
export const Ctx = createContext(); export const useApp = () => useContext(Ctx);

/** Екрани з нижнім меню: перехід між ними не росте в глибину */
export const TABS = ['today', 'calendar', 'clients', 'biz'];
/** Екрани розділу «Бізнес» із вкладками: «назад» веде до розділу */
export const SUB = ['services', 'team', 'schedule', 'rooms'];
/** Від цієї ширини застосунок малюється для компʼютера: постійне меню ліворуч, записи й клієнти в панелі праворуч */
export const WIDE = '(min-width:1100px)';
/** Ці екрани на компʼютері відкриваються в панелі поруч, а не замість поточного */
export const PANEL = ['visit', 'new', 'client', 'session'];
export function useMedia(q) { const [m, set] = useState(() => matchMedia(q).matches); useEffect(() => { const l = matchMedia(q), f = () => set(l.matches); f(); if (l.addEventListener) l.addEventListener('change', f); else l.addListener(f); return () => l.removeEventListener ? l.removeEventListener('change', f) : l.removeListener(f); }, [q]); return m; }
/** Скільки екранів унизу стосу до головного включно: решта лежить у панелі */
export const mainAt = x => { let i = x.length - 1; while (i > 0 && PANEL.includes(x[i].name)) i--; return i; };
const T0 = { name: 'today', p: {}, k: 0 }, B0 = { name: 'biz', p: {}, k: 0 };
/** Новий стос після переходу name з верхнього екрана x */
/** Групове заняття в календарі виглядає як запис (cls), але відкриває свій екран */
const real = (name, p) => name === 'visit' && p?.visit?.cls ? { name: 'session', p: { id: p.visit.cls.id } } : { name, p };
const step = (x, s, o) => { const { name } = s, top = x[x.length - 1].name; return o.root ? [s] : SUB.includes(name) && (SUB.includes(top) || top === 'biz') ? [T0, B0, s] : o.replace || (TABS.includes(name) && [...TABS, ...SUB].includes(top)) ? [...(TABS.includes(name) && name !== 'today' ? [T0] : x.slice(0, -1).filter(y => !TABS.includes(name) || y.name !== name)), s] : [...x, s]; };
export function AppProvider({ children }) {
  const [session, setS] = useState(getSession()), [me, setMe] = useState(), [meErr, setMeErr] = useState(), [bizId, setBiz] = useState(store.get('hdk.biz')), [cfg, setCfg] = useState(), [cfgErr, setCfgErr] = useState(), [offline, setOff] = useState(false);
  const [stack, setStack] = useState([{ name: 'today', p: {}, k: 0 }]), dir = useRef('fwd'), key = useRef(1);
  const [theme, setT] = useState(store.get('hdk.theme') || 'light'), [rev, setRev] = useState(0), [sync, setSync] = useState(false), [, tick] = useState(0);
  useEffect(() => onSession(s => { setS(s); if (!s) { setMe(undefined); setCfg(undefined); setStack([{ name: 'today', p: {}, k: 0 }]); } }), []);
  useEffect(() => { document.documentElement.dataset.theme = theme; store.set('hdk.theme', theme); native?.setBars?.(theme === 'dark'); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = theme === 'dark' ? '#15141A' : '#F7F7F9'; }, [theme]);
  useEffect(() => watchStale(setSync), []);
  // Хвилинний «зараз» лише поки екран видимий
  useEffect(() => { let t; const run = () => { clearInterval(t); if (!document.hidden) { tick(x => x + 1); t = setInterval(() => tick(x => x + 1), 30000); } }; run(); document.addEventListener('visibilitychange', run); return () => { clearInterval(t); document.removeEventListener('visibilitychange', run); }; }, []);
  const uid = session?.user?.id, net = p => p.catch(e => { if (e.code === 'OFFLINE') setOff(true); throw e; });
  const loadMe = useCallback(() => cached('me.' + uid, () => net(rpc('app_me')), (v, m) => { setMe(v); setMeErr(null); if (!m.stale) sameLang(v.user?.lang); }).catch(setMeErr), [uid]);
  useEffect(() => { if (uid) loadMe(); }, [uid, loadMe]);
  const biz = me?.businesses.find(b => b.id === bizId) || me?.businesses[0];
  const reload = useCallback(() => biz && cached('cfg.' + biz.id, () => net(rpc('app_config', { p_business_id: biz.id })), (v, m) => { setCfg(tidy(v)); setCfgErr(null); if (!m.stale) setOff(false); }).catch(e => { setCfgErr(e); }), [biz?.id]);
  useEffect(() => { if (cfg && cfg.business.id !== biz?.id) setCfg(undefined); reload(); }, [reload]);
  const cur = stack[stack.length - 1];
  const wide = useMedia(WIDE) && cfg?.me.role !== 'cleaner' && biz?.role !== 'cleaner', draft = useRef(0), leave = useRef(null);
  const go = useCallback((name, p = {}, o = {}) => { dir.current = 'fwd'; const s = { ...real(name, p), k: key.current++ }; setStack(x => step(x, s, o)); }, []);
  /** Перехід з екрана на компʼютері, під яким уже може бути відкрита панель: вона змінюється, а розпочатий новий запис чекає під нею */
  const goFrom = useCallback((k, n0, p0 = {}, o = {}) => { dir.current = 'fwd'; const s = { ...real(n0, p0), k: key.current++ }, { name, p } = s; setStack(x => {
    const i = x.map(e => e.k).lastIndexOf(k); if (i < 0) return step(x, s, o); const base = x.slice(0, i + 1), over = x.slice(i + 1), kept = over.find(e => e.name === 'new' && e.k === draft.current), top = over[over.length - 1];
    if (i === mainAt(x) && PANEL.includes(name)) { const form = top?.name === 'new' ? top : kept; if (name === 'new' && form && !p.client) return [...base, { ...form, p: { ...p, turn: s.k } }]; if (kept && name !== 'new') return [...base, kept, s]; }
    return step(base, s, o); }); }, []);
  /** Перехід із бічного меню. Незбережену форму спершу перепитує сам екран */
  const jump = useCallback(name => { dir.current = 'fwd'; const s = { name, p: {}, k: key.current++ }; setStack(x => x[mainAt(x)].name === name ? x.slice(0, mainAt(x) + 1) : name === 'today' ? [s] : [T0, s]); }, []);
  const nav = name => {
    const over = mainAt(stack) < stack.length - 1; if (backsDepth() <= (stack.length > 1 ? 1 : 0) + (over ? 1 : 0)) return jump(name);
    if (over) setStack(x => x.slice(0, mainAt(x) + 1)); setTimeout(() => { goBack(); setTimeout(() => { if (document.querySelector('.sheet')) leave.current = name; else jump(name); }, 40); }, over ? 40 : 0);
  };
  const back = useCallback(() => { if (leave.current) { const n = leave.current; leave.current = null; jump(n); return true; } dir.current = 'bck'; let ok = false; setStack(x => { ok = x.length > 1; return ok ? x.slice(0, -1) : x; }); return ok; }, []);
  /** Закрити панель: лишити перші n екранів. Якщо під нею чекає розпочатий новий запис, повернутися до нього */
  const shut = useCallback(n => { dir.current = 'bck'; setStack(x => { const d = draft.current ? x.findIndex(e => e.k === draft.current) : -1; return x.slice(0, d >= n && d < x.length - 1 ? d + 1 : n); }); }, []);
  // Esc на компʼютері закриває панель чи вкладений екран, але з головної вкладки нікуди не веде
  useBack(() => { if (stack.length < 2 || (wide && isEsc() && (TABS.includes(cur.name) || cur.name === 'news' || cur.name === 'settings'))) return false; back(); }, stack.length > 1);
  // Намір перейти з меню живе, лише поки відкрите запитання про незбережене
  useEffect(() => { const f = e => { if (e.type !== 'click' ? e.type === 'popstate' || e.key === 'Escape' : !e.target.closest?.('.sheet')) leave.current = null; }; for (const t of ['click', 'keydown', 'popstate']) window.addEventListener(t, f, true); return () => { for (const t of ['click', 'keydown', 'popstate']) window.removeEventListener(t, f, true); }; }, []);
  const tz = cfg?.business.tz || 'Europe/Kyiv', now = nowIn(tz);
  const v = { sync, session, uid, me, meErr, loadMe, biz, cfg, cfgErr, reload, switchBiz: id => { store.set('hdk.biz', id); setBiz(id); setStack([{ name: 'today', p: {}, k: key.current++ }]); }, cur, dir: dir.current, go, back, stack, wide, goFrom, nav, shut, /** new: екран «Новий запис» має що втрачати */ keepDraft: k => { draft.current = k; }, theme, setTheme: setT, tz, now, today: now.slice(0, 10), offline, setOffline: setOff,
    /** rev росте після будь-якої зміни записів: екрани з useLoad додають його в deps */ rev, touch: () => setRev(x => x + 1), toast, logout: async () => { await turnOff(true); await signOut(); },
    isDesk: ['owner', 'admin', 'receptionist'].includes(cfg?.me.role), isAdmin: ['owner', 'admin'].includes(cfg?.me.role), /** гроші, зарплату й прибуток бачить лише власник; сервер перевіряє сам */ isOwner: cfg?.me.role === 'owner', seesAll: !!cfg && (cfg.me.role !== 'staff' || cfg.me.can_see_all) };
  useRentWords(onlyRent(cfg));
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
/** Довідники з cfg за id. Тут є й приховані послуги та кімнати місць оренди (див. stay/tidy.js): назва в старому записі має знайтися */
export const useMaps = () => { const { cfg } = useApp(); return useMemo(() => { const by = a => Object.fromEntries((a || []).map(x => [x.id, x])); return { staff: by(cfg?.staff), rooms: by((cfg?.all || cfg)?.rooms), services: by((cfg?.all || cfg)?.services), levels: by(cfg?.levels), staffIndex: id => (cfg?.staff || []).findIndex(s => s.id === id) }; }, [cfg]); };
