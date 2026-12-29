import * as qrs from './qr/index.jsx';
import '../shared/theme.css'; import './app.css'; import './day/day.css';
import { render } from 'preact'; import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc, store } from '../shared/api.js'; import { native } from '../shared/config.js'; import { Btn, Icon, Skeleton, Toasts, goBack, toast } from '../shared/ui.jsx';
import { AppProvider, useApp } from './store.jsx'; import { BIZ } from './biz/index.jsx'; import { Invite, Login, authText, finishAuth, inviteToken } from './auth.jsx'; import { Onboarding } from './onboard.jsx';
import { Today } from './day/today.jsx'; import { Calendar } from './day/calendar.jsx'; import { Visit } from './day/visit.jsx'; import { New } from './stay/new.jsx'; import { Clean, CleanerHome } from './stay/clean.jsx'; import { KITCHEN } from './stay/kitchen.jsx'; import { Find } from './stay/live.jsx'; import { Care } from './stay/care.jsx'; import { Reply } from './stay/reply.jsx'; import { Gaps } from './stay/gaps.jsx'; import { CardPay } from './stay/cardpay.jsx'; import { Copies } from './biz/copies.jsx'; import { Search } from './day/search.jsx'; import { Load } from './stay/load.jsx'; import { Close } from './day/close.jsx'; import { TerritoryEdit } from './stay/map.jsx'; import { Client, Clients } from './day/clients.jsx'; import { News, useWatch } from './day/news.jsx'; import { Retry, forget } from './day/util.jsx'; import { useWebPush } from './webpush.jsx';
import { Desk, Side } from './desk.jsx'; import { loadLang } from './lang.js';
import * as stats from './stats/index.jsx'; import * as money from './money/index.jsx'; import * as passes from './passes/index.jsx'; import * as reviews from './reviews/index.jsx'; import * as waitlist from './waitlist/index.jsx'; import * as lapsed from './lapsed/index.jsx'; import * as prepay from './prepay/index.jsx'; import * as extra from './extra/index.jsx'; import * as cash from './cash/index.jsx'; import * as places from './stay/places.jsx'; import * as classes from './classes/index.jsx';

const SCREENS = { ...BIZ, ...Object.assign({}, ...[stats, money, passes, reviews, waitlist, lapsed, prepay, extra, cash, places, classes, qrs].map(m => m.SCREENS)), today: Today, calendar: Calendar, visit: Visit, new: New, clients: Clients, client: Client, news: News, clean: Clean, ...KITCHEN, find: Find, load: Load, care: Care, search: Search, reply: Reply, gaps: Gaps, cardpay: CardPay, copies: Copies, close: Close, territory: TerritoryEdit, start: () => <Onboarding extra /> };

/** Роль «Прибирання» бачить лише свій список, сповіщення й налаштування */
const CLEANER = { today: CleanerHome, clean: CleanerHome, news: News, settings: BIZ.settings };

// Глибокі посилання можуть прийти раніше, ніж намалюється екран
let sink; const waiting = []; const open = url => sink ? sink(url) : waiting.push(url); window.__open = open;
if (!native && /[?#&](code|error|error_code|invite|visit|go)=/.test(location.search + location.hash)) { waiting.push(location.href); history.replaceState(null, '', location.pathname); }
// Свайп «назад» у браузері веде на попередній екран, а не геть із кабінету
if (!native) { history.pushState({ hdk: 1 }, ''); window.addEventListener('popstate', () => { if (goBack()) history.pushState({ hdk: 1 }, ''); else history.back(); }); }

function Root() {
  const a = useApp(), { session, uid, me, meErr, loadMe, cfg, cfgErr, reload, go, biz, wide, switchBiz, offline, touch, logout } = a;
  const [invite, setInv] = useState(store.get('hdk.invite')), [login, setLogin] = useState(false), [err, setErr] = useState(), [visit, setVisit] = useState(), [jump, setJump] = useState(), fresh = useRef(Date.now()), putInv = t => { store.set('hdk.invite', t); setInv(t); setLogin(false); };
  useEffect(() => { sink = async url => { const t = inviteToken(url), v = url.match(/hodynka:\/\/visit\/([\w-]+)/) || url.match(/[?&]visit=([\w-]+)/); if (t) return putInv(t); if (v) return setVisit(v[1]); const vg = decodeURIComponent(url).match(/go[/=]visit:([\w-]+)/); if (vg) return setVisit(vg[1]); const j = url.match(/hodynka:\/\/go\/(\w+)(?:\?b=([\w-]+))?/) || url.match(/[?&]go=(\w+)(?:&b=([\w-]+))?/); if (j) { const g = k => url.match(new RegExp(`[?&]${k}=([\\w-]+)`))?.[1]; return setJump({ to: j[1], b: j[2], p: { ...(g('id') && { id: g('id') }), ...(/^\d{4}-\d\d-\d\d$/.test(g('d')) && { date: g('d'), view: g('v') }) } }); } try { setErr(null); await finishAuth(url); } catch (e) { setErr(e); toast(authText(e)); } }; waiting.splice(0).forEach(sink); return () => { sink = null; }; }, []);
  // Сповіщення: запис може бути з іншого бізнесу цієї людини
  useEffect(() => { if (!visit || !me || !biz) return; setVisit(null); rpc('app_visit', { p_visit_id: visit }).then(v => { const b = me.businesses.find(x => x.slug === v.slug); if (!b) return toast('Цей запис належить іншому бізнесу. Немає доступу'); if (b.id !== biz.id) switchBiz(b.id); if (wide) go('calendar', { view: v.stay ? 'places' : 'day', date: v.local_start.slice(0, 10) }); go('visit', { id: visit, visit: v }); }, e => toast(e.code === 'OFFLINE' ? authText(e) : 'Цього запису вже немає або він недоступний')); }, [visit, me, biz?.id]);
  // Підказка на телефоні відкриває свій екран потрібного бізнесу
  useEffect(() => { if (!jump || !me || !biz) return; if (jump.b && jump.b !== biz.id && me.businesses.some(b => b.id === jump.b)) return switchBiz(jump.b); if (cfg?.business.id !== biz.id) return; setJump(null); if (wide && jump.to === 'client') go('clients'); if (SCREENS[jump.to]) go(jump.to, jump.p); }, [jump, me, biz?.id, cfg]);
  useEffect(() => { const f = () => { if (document.hidden) return; if (Date.now() - fresh.current < 30000) return; fresh.current = Date.now(); if (uid) { reload(); touch(); } }, on = () => { fresh.current = 0; f(); }; document.addEventListener('visibilitychange', f); window.addEventListener('online', on); return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('online', on); }; }, [uid, reload]);
  // Дозвіл на сповіщення просимо один раз, коли в людини вже є бізнес
  useEffect(() => { if (!native?.askNotifications || !biz || store.get('hdk.asked')) return; const t = setTimeout(() => { store.set('hdk.asked', 1); native.askNotifications(); }, 1500); return () => clearTimeout(t); }, [biz?.id]);
  useEffect(() => { if (!session) forget(); else setLogin(false); }, [session]); useEffect(() => { forget(); }, [biz?.id]);
  useWatch(!!biz); useWebPush(!!biz);
  if (invite && !(login && !session)) return <Invite token={invite} onClose={() => putInv(null)} onLogin={() => setLogin(true)} />;
  if (!session) return <Login onInvite={putInv} invite={invite} err={err} />;
  if (!me) return meErr ? <Lost e={meErr} onRetry={loadMe} logout={logout} /> : <Wait />;
  if (!me.businesses.length) return <Onboarding onInvite={putInv} />;
  if (!cfg || cfg.business.id !== biz.id) { const w = cfgErr ? <Lost e={cfgErr} onRetry={reload} logout={logout} /> : <Wait />; return wide ? <div class="root desk"><Side /><div class="view"><section class="pane main">{w}</section></div></div> : w; }
  if (cfg.me.role === 'cleaner') return <div class="root solo">{offline && <div class="off-b" role="status"><span><Icon n="wifi" s={16} />Немає звʼязку, показую збережене</span></div>}<Desk screens={CLEANER} home={CleanerHome} /></div>;
  return <div class={wide ? 'root desk' : 'root'}>{wide && <Side />}{offline && <div class="off-b" role="status"><span><Icon n="wifi" s={16} />Немає звʼязку, показую збережене</span></div>}<Desk screens={SCREENS} home={Today} hold={!!(jump || visit)} /></div>;
}
const Wait = () => <div class="scr"><div class="scr-b"><div class="row g12" style="margin-bottom:24px"><span class="sk" style="width:48px;height:48px;border-radius:99px" /><span class="sk" style="width:160px;height:20px" /></div><Skeleton h={140} n={4} /></div></div>;
const Lost = ({ e, onRetry, logout }) => <div class="scr"><div class="scr-b" style="display:flex;flex-direction:column;justify-content:center;gap:12px"><Retry e={e} onClick={onRetry} /><Btn kind="card" size="s" style="background:none;align-self:center" onClick={logout}>Вийти з акаунта</Btn></div></div>;
loadLang().then(() => render(<AppProvider><Root /><Toasts /></AppProvider>, document.getElementById('app')));
