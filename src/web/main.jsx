import '../shared/theme.css';
import './web.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { finishGoogle, setClient, store } from '../shared/api.js';
import { ICONS } from '../shared/icons.js';
import { Icon, Lily, Logo, Toasts, Spin } from '../shared/ui.jsx';
import { full } from '../shared/dates.js';
import { BASE, FRAMED, errVy, go, href, outside, route, savedNext, startEmbed, visitUrl } from './lib.js';
import { Hero, Privacy } from './parts.jsx';
import { Book } from './book.jsx';
import { BadLink, Visit } from './visit.jsx';
import { Me } from './me.jsx';
import { seo } from './seo.js'; import { loadLang } from './lang.js';
import { PayBack } from './extra/pay.jsx'; import { Qr } from './qr/index.jsx'; import { LeaveWait } from './extra/wait.jsx'; import { Unsubscribe } from './extra/promo.jsx';
import 'stay:host';                                  // що сторінка віддає частині оренди, див. build.mjs
setClient('hodynka-web');
ICONS.minus = '<path d="M5 12h14"/>';

function Home() {
  const mine = savedNext();
  useEffect(() => seo({ title: 'Hodynka: онлайн-запис без дзвінків', index: true, url: BASE, text: 'Hodynka допомагає записатися на послугу у зручний час, перенести чи скасувати візит, а бізнесу вести записи, графік і команду в одному застосунку.' }), []);
  return <div class="lay s1 homep"><div class="side"><Hero title={<>Кожна<br />годинка<br />на місці</>} sub="Онлайн-запис без дзвінків і чекання відповіді" /></div>
    <div class="main"><div class="body first"><div class="top"><Logo s={28} t={20} /></div>
      {mine.length > 0 && <div><div class="sech" style="margin-top:20px;margin-bottom:12px"><h2 class="h2">Ваші записи</h2></div><div class="col g8">{mine.slice(0, 5).map(b => <a key={b.v} class="row-b" {...href(visitUrl(b.v, b.t))}><Icon n="calendar" /><span class="grow"><span class="t2 cut" style="display:block">{b.business}</span><span class="sm cut" style="display:block;color:var(--ti2)">{full(b.local)}, {b.local.slice(11)}</span></span><Icon n="next" s={20} /></a>)}</div></div>}
      <div class="homeg"><section class="card homec"><Icon n="calendar" s={26} /><h2 class="h2">Для вас</h2><p class="p dim">Відкрийте посилання свого закладу, оберіть послугу, майстра й вільний час. Перенести чи скасувати запис так само просто, а всі візити зберігає ваш кабінет.</p><a class="btn pri" {...href(BASE + '#me')}>Мої записи</a></section>
        <section class="card homec" style="background:var(--lil2)"><Icon n="store" s={26} /><h2 class="h2">Для бізнесу</h2><p class="p dim">Записи, графік, команда й клієнти в одному застосунку. Клієнти записуються за вашим посиланням або просто на вашому сайті.</p><a class="btn dark" href={BASE + 'app/'}>Відкрити застосунок</a></section></div>
      <div style="display:flex;justify-content:center;margin:12px 0"><a class="quiet" href="#privacy">Ваші дані</a></div>
    </div></div></div>;
}
/** Чужий сайт не має показувати керування записом у себе: інакше клієнта можна змусити натиснути «Скасувати» наосліп */
const Guard = () => { useEffect(() => seo({ title: 'Мої записи' }), []); return <div class="lay" style="justify-content:center"><div class="none" style="align-items:center;text-align:center;padding:32px 24px"><Lily size={72} core="none" stamen={null} front="var(--lil2)" fold="var(--lil)" /><h1 class="h2" style="margin-top:16px">Ваш запис відкриється окремо</h1><p class="p dim" style="margin:8px 0 20px">Щоб ніхто не керував ним замість вас, на інших сайтах ця сторінка не показується.</p><a class="btn pri" href={location.href} {...outside}>Відкрити у новій вкладці</a></div></div>; };

let inPage = false;                                  // політику відкрили зі сторінки: «закрити» = крок назад
function App({ start }) {
  const [r, set] = useState(route);
  useEffect(() => { const f = e => { if (e.type === 'hashchange' && location.hash === '#privacy') inPage = true; set(route()); }, evs = ['popstate', 'hashchange', 'hdk:nav']; evs.forEach(e => window.addEventListener(e, f)); return () => evs.forEach(e => window.removeEventListener(e, f)); }, []);
  useEffect(() => { if (!r.privacy) window.scrollTo(0, 0); }, [r.key]);
  const secret = ['visit', 'mine', 'me', 'bad', 'unwait', 'unsub', 'paid', 'qr'].includes(r.name);
  const page = FRAMED && secret ? <Guard /> : r.name === 'book' ? <Book key={r.key} slug={r.slug} /> : r.name === 'qr' ? <Qr key={r.key} code={r.code} /> : r.name === 'visit' ? <Visit key={r.key} id={r.id} token={r.token} yes={r.yes} /> : r.name === 'mine' ? <Visit key={r.key} id={r.id} token="" move={r.move} /> : r.name === 'me' ? <Me error={start} /> : r.name === 'bad' ? <BadLink /> : r.name === 'paid' ? <PayBack /> : r.name === 'unwait' ? <LeaveWait key={r.key} token={r.token} /> : r.name === 'unsub' ? <Unsubscribe key={r.key} token={r.token} /> : <Home />;
  return <>{page}{r.privacy && <Privacy onClose={() => { if (inPage) { inPage = false; history.back(); } else go(location.pathname + location.search, true); }} />}<Toasts /></>;
}

// Повернення з листа або Google: ?code=… міняємо на сеанс і одразу прибираємо з адреси
const root = document.getElementById('app'), q = new URLSearchParams(location.search), hash = new URLSearchParams(location.hash.slice(1)), mount = start => { root.textContent = ''; render(<App start={start} />, root); };
const code = q.get('code'), bad = q.get('error') || hash.get('error');
startEmbed();
loadLang().then(() => {
if (!FRAMED && !q.get('b') && (code || bad)) {
  const url = location.href, why = q.get('error_code') || hash.get('error_code'); history.replaceState(null, '', BASE + '#me');
  const RESEND = 'Це посилання відкрилося в іншому браузері або вже використане. Надішліть лист ще раз і відкрийте посилання тут';
  if (bad) mount(why === 'otp_expired' ? 'Посилання застаріло або вже використане. Надішліть лист ще раз' : 'Не вдалося увійти. Спробуйте ще раз');
  else if (!store.get('hdk.pkce')) mount(RESEND);
  else { render(<div class="lay" style="align-items:center;justify-content:center"><Spin /></div>, root); finishGoogle(url).then(() => '', e => e.code === 'OFFLINE' || e.status >= 500 ? errVy(e) : RESEND).then(m => { render(null, root); mount(m); }); }
} else mount();
});
