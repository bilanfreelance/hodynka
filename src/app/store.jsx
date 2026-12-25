// Спільний стан застосунку бізнесу. Екрани отримують усе через useApp().
import { createContext } from 'preact'; import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { rpc, cached, store, getSession, onSession, signOut } from '../shared/api.js'; import { native } from '../shared/config.js'; import { nowIn } from '../shared/dates.js'; import { useBack, toast } from '../shared/ui.jsx';
import { turnOff } from './webpush.jsx';
const Ctx = createContext(); export const useApp = () => useContext(Ctx);

/** Екрани з нижнім меню: перехід між ними не росте в глибину */
export const TABS = ['today', 'calendar', 'clients', 'biz'];
/** Екрани розділу «Бізнес» із вкладками: «назад» веде до розділу */
export const SUB = ['services', 'team', 'schedule', 'rooms'];
export function AppProvider({ children }) {
  const [session, setS] = useState(getSession()), [me, setMe] = useState(), [meErr, setMeErr] = useState(), [bizId, setBiz] = useState(store.get('hdk.biz')), [cfg, setCfg] = useState(), [cfgErr, setCfgErr] = useState(), [offline, setOff] = useState(false);
  const [stack, setStack] = useState([{ name: 'today', p: {}, k: 0 }]), dir = useRef('fwd'), key = useRef(1);
  const [theme, setT] = useState(store.get('hdk.theme') || 'light'), [rev, setRev] = useState(0), [, tick] = useState(0);
  useEffect(() => onSession(s => { setS(s); if (!s) { setMe(undefined); setCfg(undefined); setStack([{ name: 'today', p: {}, k: 0 }]); } }), []);
  useEffect(() => { document.documentElement.dataset.theme = theme; store.set('hdk.theme', theme); native?.setBars?.(theme === 'dark'); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = theme === 'dark' ? '#15141A' : '#F7F7F9'; }, [theme]);
  // Хвилинний «зараз» лише поки екран видимий
  useEffect(() => { let t; const run = () => { clearInterval(t); if (!document.hidden) { tick(x => x + 1); t = setInterval(() => tick(x => x + 1), 30000); } }; run(); document.addEventListener('visibilitychange', run); return () => { clearInterval(t); document.removeEventListener('visibilitychange', run); }; }, []);
  const uid = session?.user?.id, net = p => p.catch(e => { if (e.code === 'OFFLINE') setOff(true); throw e; });
  const loadMe = useCallback(() => cached('me.' + uid, () => net(rpc('app_me')), v => { setMe(v); setMeErr(null); }).catch(setMeErr), [uid]);
  useEffect(() => { if (uid) loadMe(); }, [uid, loadMe]);
  const biz = me?.businesses.find(b => b.id === bizId) || me?.businesses[0];
  const reload = useCallback(() => biz && cached('cfg.' + biz.id, () => net(rpc('app_config', { p_business_id: biz.id })), (v, m) => { setCfg(v); setCfgErr(null); if (!m.stale) setOff(false); }).catch(e => { setCfgErr(e); }), [biz?.id]);
  useEffect(() => { if (cfg && cfg.business.id !== biz?.id) setCfg(undefined); reload(); }, [reload]);
  const cur = stack[stack.length - 1];
  const go = useCallback((name, p = {}, o = {}) => { dir.current = 'fwd'; const s = { name, p, k: key.current++ }; setStack(x => o.root ? [s] : SUB.includes(name) && (SUB.includes(x[x.length - 1].name) || x[x.length - 1].name === 'biz') ? [{ name: 'today', p: {}, k: 0 }, { name: 'biz', p: {}, k: 0 }, s] : o.replace || (TABS.includes(name) && [...TABS, ...SUB].includes(x[x.length - 1].name)) ? [...(TABS.includes(name) && name !== 'today' ? [{ name: 'today', p: {}, k: 0 }] : x.slice(0, -1).filter(y => !TABS.includes(name) || y.name !== name)), s] : [...x, s]); }, []);
  const back = useCallback(() => { dir.current = 'bck'; let ok = false; setStack(x => { ok = x.length > 1; return ok ? x.slice(0, -1) : x; }); return ok; }, []);
  useBack(() => { if (stack.length < 2) return false; back(); }, stack.length > 1);
  const tz = cfg?.business.tz || 'Europe/Kyiv', now = nowIn(tz);
  const v = { session, uid, me, meErr, loadMe, biz, cfg, cfgErr, reload, switchBiz: id => { store.set('hdk.biz', id); setBiz(id); setStack([{ name: 'today', p: {}, k: key.current++ }]); }, cur, dir: dir.current, go, back, theme, setTheme: setT, tz, now, today: now.slice(0, 10), offline, setOffline: setOff,
    /** rev росте після будь-якої зміни записів: екрани з useLoad додають його в deps */ rev, touch: () => setRev(x => x + 1), toast, logout: async () => { await turnOff(true); await signOut(); },
    isDesk: ['owner', 'admin', 'receptionist'].includes(cfg?.me.role), isAdmin: ['owner', 'admin'].includes(cfg?.me.role), /** гроші, зарплату й прибуток бачить лише власник; сервер перевіряє сам */ isOwner: cfg?.me.role === 'owner', seesAll: !!cfg && (cfg.me.role !== 'staff' || cfg.me.can_see_all) };
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
/** Довідники з cfg за id */
export const useMaps = () => { const { cfg } = useApp(); return useMemo(() => { const by = a => Object.fromEntries((a || []).map(x => [x.id, x])); return { staff: by(cfg?.staff), rooms: by(cfg?.rooms), services: by(cfg?.services), levels: by(cfg?.levels), staffIndex: id => (cfg?.staff || []).findIndex(s => s.id === id) }; }, [cfg]); };
