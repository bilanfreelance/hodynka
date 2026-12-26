// Сповіщення без застосунку Android: iPhone з іконкою на початковому екрані та браузер на компʼютері.
import { useEffect, useState } from 'preact/hooks';
import { rpc, store } from '../shared/api.js'; import { native } from '../shared/config.js'; import { Btn, Icon, Round, Sheet, toast } from '../shared/ui.jsx';
const ua = navigator.userAgent, KEYS = 'hdk.wp', HID = 'hdk.wpHint';
export const isIos = /iPhone|iPad|iPod/.test(ua) || /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
const icon = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const can = () => !native && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && 'caches' in window;
/** native — свої сповіщення; add — треба іконка на екрані; old — застаріла iOS; no — браузер не вміє; ask | on | off | denied */
export const pushState = () => native ? 'native' : isIos && !icon() ? 'add' : !can() ? isIos ? 'old' : 'no' : Notification.permission === 'denied' ? 'denied' : Notification.permission === 'granted' && store.get(KEYS) ? 'on' : store.get(KEYS) === false ? 'off' : 'ask';
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)), same = (a, b) => a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
const box = async v => { const c = await caches.open('hdk-news'); return v ? c.put(new URL('./news-state', location.href).href.replace(/[?#].*$/, ''), new Response(JSON.stringify(v))) : c.delete(new URL('./news-state', location.href).href); };
const reg = async () => { await navigator.serviceWorker.register('./sw.js', { scope: './' }); return navigator.serviceWorker.ready; };
const key = async () => { for (let i = 0; i < 6; i++) { const k = await rpc('push_key'); if (k) return k; await new Promise(r => setTimeout(r, 2000)); } throw Object.assign(new Error('push_key'), { code: 'PUSH_SOON' }); };

/** Підписати цей пристрій. Дозвіл уже має бути. Повторний виклик лише оновлює адресу */
async function link() {
  const r = await reg(), k = bytes(await key()); let s = await r.pushManager.getSubscription();
  if (s && s.options?.applicationServerKey && !same(s.options.applicationServerKey, k)) { await s.unsubscribe(); s = null; }
  s ||= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  let t = store.get('hdk.news'); const fresh = async () => { t = (await rpc('news_token')).token; store.set('hdk.news', t); }, was = store.get(KEYS); if (!t) await fresh();
  const put = () => rpc('set_push', { p_token: t, p_push: s.endpoint }, { auth: false }); try { await put(); } catch (e) { if (e.code !== 'NEWS_TOKEN_INVALID') throw e; await fresh(); await put(); }
  if (was?.t !== t) { const now = new Date().toISOString(); await box({ token: t, since: now, from: now, seen: [] }); }
  store.set(KEYS, { t });
}
/** Викликати просто з натискання: інакше iPhone не покаже запит */
export async function turnOn() {
  const p = await Notification.requestPermission(); if (p !== 'granted') { toast(p === 'denied' ? 'Дозвіл не надано' : 'Запит закрито. Спробуй ще раз'); return false; }
  try { await link(); toast('Сповіщення увімкнено'); return true; } catch (e) { console.warn(e); toast(e.code === 'OFFLINE' ? 'Немає звʼязку. Перевір інтернет і спробуй ще раз' : e.code === 'PUSH_SOON' ? 'Сервер ще готується. Спробуй за хвилину' : 'Не вдалося увімкнути. Спробуй ще раз'); return false; }
}
export async function turnOff(keep) {
  const had = store.get(KEYS); store.set(KEYS, keep ? null : false); if (!had || !can()) return;
  await box(null).catch(() => {}); if (!keep) await rpc('set_push', { p_token: had.t, p_push: '' }, { auth: false }).catch(() => {});
  await navigator.serviceWorker.getRegistration('./').then(r => r?.pushManager.getSubscription()).then(s => s?.unsubscribe()).catch(() => {});
}
/** Один раз на запуск: адреса могла змінитися; натискання на сповіщення відкриває потрібний екран */
export function useWebPush(on) {
  useEffect(() => { if (!can()) return; const f = e => e.data?.open ? window.__open(e.data.open) : e.data?.news && window.__news?.(); navigator.serviceWorker.addEventListener('message', f); return () => navigator.serviceWorker.removeEventListener('message', f); }, []);
  useEffect(() => { if (on && pushState() === 'on') link().catch(e => console.warn(e)); }, [on]);
}

const Step = ({ n, title, children }) => <li class="row g12" style="align-items:flex-start"><span class="av" style="width:36px;height:36px;background:var(--lil);color:var(--ti)">{n}</span><span class="grow" style="padding-top:6px"><span class="t2" style="display:block">{title}</span><span class="sm dim" style="display:block;margin-top:2px;line-height:20px">{children}</span></span></li>;
export const AddIcon = ({ onClose }) => <Sheet title="Hodynka на iPhone" sub="Один раз, і сповіщення приходитимуть самі" onClose={onClose}><ol class="card col" style="list-style:none;margin:0;gap:18px">
  <Step n="1" title="Натисни «Поділитися»">Квадратик зі стрілкою вгору <Icon n="share" s={16} style="display:inline-block;vertical-align:-3px" /> у Safari. Він унизу екрана або за трьома крапками біля адреси.</Step>
  <Step n="2" title="Обери «На початковий екран»">Якщо не видно, прогорни список униз. Потім натисни «Додати».</Step>
  <Step n="3" title="Відкрий Hodynka з нової іконки">Увійди ще раз тією самою поштою і дозволь сповіщення.</Step></ol><p class="sm dim" style="padding:12px 4px 0">Потрібна iOS 16.4 або новіша.</p></Sheet>;

/** Рядок у налаштуваннях */
export function WebNews({ Switch }) {
  const [s, set] = useState(pushState), [busy, setBusy] = useState(false), [how, setHow] = useState(false), see = () => set(pushState());
  useEffect(() => { document.addEventListener('visibilitychange', see); return () => document.removeEventListener('visibilitychange', see); }, []);
  const flip = async v => { if (busy) return; setBusy(true); await (v ? turnOn() : turnOff()); setBusy(false); see(); };
  return <div class="card" style="padding:4px 16px">{s === 'add' ? <button type="button" class="b-line" onClick={() => setHow(true)}><span class="grow"><span class="t2" style="display:block;font-weight:500">Сповіщення на iPhone</span><span class="sm dim" style="display:block;margin-top:2px">Додай Hodynka на початковий екран, і вони приходитимуть</span></span><Icon n="next" s={18} /></button>
    : s === 'old' || s === 'no' ? <p class="sm dim" style="padding:14px 0;line-height:20px">{s === 'old' ? 'Сповіщення працюють на iOS 16.4 або новішій. Онови iPhone у Параметрах.' : 'Цей браузер не вміє показувати сповіщення. Спробуй Chrome, Edge або Safari.'}</p>
    : <><Switch label={isIos ? 'Сповіщення на iPhone' : 'Сповіщення на цьому пристрої'} sub={busy ? 'Хвилинку…' : s === 'on' ? 'Приходять, навіть коли Hodynka закрита' : 'Зараз вимкнено'} checked={s === 'on'} disabled={busy || s === 'denied'} onChange={flip} />{s === 'denied' && <p class="sm dim" style="padding:0 0 14px;line-height:20px">{isIos ? 'Сповіщення вимкнено. Увімкни: Параметри, Сповіщення, Hodynka.' : 'Сповіщення заборонено в браузері. Дозволь їх у налаштуваннях сайту, біля адреси.'}</p>}</>}
    {how && <AddIcon onClose={() => setHow(false)} />}</div>;
}
/** Підказка на «Сьогодні» лише для iPhone: зникає назавжди, щойно закрили або ввімкнули */
export function IphoneHint() {
  const [s, set] = useState(pushState), [hid, hide] = useState(store.get(HID)), [how, setHow] = useState(false);
  if (!isIos || !['add', 'ask'].includes(s) || hid === s) return null;
  return <section class="card row g12" style="margin-top:16px;border-radius:20px;padding:14px 8px 14px 14px" aria-label="Сповіщення на iPhone"><span class="av" style="width:44px;height:44px;background:var(--lem);color:var(--ti)"><Icon n="bell" s={20} /></span><div class="grow"><div class="t2">Дізнавайся про записи одразу</div><div class="sm dim" style="margin-top:2px">{s === 'add' ? 'Додай Hodynka на екран iPhone' : 'Дозволь сповіщення на цьому iPhone'}</div><Btn size="xs" style="margin-top:10px" onClick={() => s === 'add' ? setHow(true) : turnOn().then(() => set(pushState()))}>{s === 'add' ? 'Показати, як' : 'Увімкнути'}</Btn></div><Round icon="x" label="Більше не показувати" s={18} style="align-self:flex-start;margin:-6px 0 0;width:44px;height:44px" onClick={() => { store.set(HID, s); hide(s); }} />{how && <AddIcon onClose={() => setHow(false)} />}</section>;
}
