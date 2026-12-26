// 2.0, екрани власника: точка на карті, «Знижка за друга», посилання на відгуки. Усе зберігає save_business: p.extra
import './extra.css'; import { useState } from 'preact/hooks';
import { Screen } from '../frame.jsx'; import { Btn, Field, Icon, toast } from '../../shared/ui.jsx'; import { Map } from '../../shared/map.jsx'; import { GEOCODE, native } from '../../shared/config.js'; import { money } from '../../shared/dates.js';
import { Confirm, Sec, Switch, attempt, rpc, useGuard, withCfg } from '../biz/lib.jsx';
const put = (a, extra, ok, more) => attempt(async () => { await rpc('save_business', { p_business_id: a.biz.id, p: { ...more, ...(extra && { extra }) } }); await a.reload(); }, ok);
const visit = url => native?.openUrl ? native.openUrl(url) : window.open(url, '_blank', 'noopener');

// ---------- точка на карті ----------
/** Одне натискання = один запит до Nominatim. Підказок під час набору немає: їх забороняють умови */
export async function find(q) {
  const r = await fetch(`${GEOCODE}?${new URLSearchParams({ format: 'jsonv2', limit: '1', 'accept-language': 'uk', q })}`, { referrerPolicy: 'strict-origin-when-cross-origin' }); if (!r.ok) throw new Error(String(r.status));
  const [x] = await r.json(); return x ? { lat: +x.lat, lng: +x.lon } : null;
}
function Point({ a }) {
  const b = a.cfg.business, was = b.extra.point, [p, setP] = useState(was), [addr, setAddr] = useState(b.address || ''), [view, setView] = useState(null), [msg, setMsg] = useState(''), [bad, setBad] = useState(false), [ask, setAsk] = useState(false);
  const moved = JSON.stringify(p) !== JSON.stringify(was), dirty = moved || addr.trim() !== (b.address || ''), [leave, guard] = useGuard(dirty);
  const search = async () => { setMsg(''); const q = addr.trim(); if (q.length < 4) return setMsg('Напиши місто, вулицю й номер будинку'); try { const x = await find(q); if (!x) return setMsg('Такої адреси карта не знає. Знайди будинок сам і торкнися його'); setP(x); setView({ ...x, z: 17, at: Date.now() }); setMsg('Перевір, чи точка стоїть на твоєму вході. Якщо ні, перетягни її'); } catch { setMsg('Пошук зараз не відповідає. Знайди будинок на карті й торкнися його'); } };
  const save = async () => { if (await put(a, { point: p }, p ? 'Точку збережено' : 'Адресу збережено', { address: addr.trim() || null })) a.back(); };
  return <Screen back={leave} class="ln" title="Адреса на карті" bar={<Btn style="width:100%" disabled={!(dirty || b.extra.point_old) || (!p && !dirty)} onClick={save}>Зберегти</Btn>}>
    {b.extra.point_old && !moved && <p class="b-note" style="background:var(--lem);color:var(--ti);margin-bottom:12px">Адресу змінено, тому стару точку клієнтам не показуємо. Постав нову.</p>}
    <Field label="Адреса" value={addr} onInput={v => { setAddr(v); setMsg(''); }} maxLength={300} placeholder="Місто, вулиця, будинок" />
    <Btn kind="sec" size="s" icon="search" style="width:100%;margin:8px 0 12px" onClick={search}>Знайти на карті</Btn>
    {bad ? <p class="b-note">Карта не завантажилась. Перевір інтернет і відкрий цей екран ще раз.</p> : <Map point={p} view={view} onPick={x => { setP(x); setMsg(''); }} label="Карта, на якій стоїть твій заклад" onFail={() => setBad(true)} />}
    <p class="xt-l" role="status"><Icon n="pin" s={20} /><span>{msg || (p ? 'Точку можна перетягнути пальцем' : 'Торкнися свого будинку на карті, і там зʼявиться точка')}</span></p>
    <p class="sm dim" style="margin:12px 4px 0;line-height:20px">Клієнти побачать цю точку на сторінці запису, а кнопка «Маршрут» приведе їх саме сюди. Вона буде й у листах.</p>
    {was && <button type="button" class="b-lnk" style="margin:4px 4px 0;text-align:left" onClick={() => setAsk(true)}>Прибрати точку</button>}
    {ask && <Confirm title="Прибрати точку?" text="На сторінці запису лишиться тільки адреса." yes="Прибрати" onClose={() => setAsk(false)} onYes={async () => { setAsk(false); if (await put(a, { point: null }, 'Точку прибрано')) { setP(null); } }} />}{guard}
  </Screen>;
}

// ---------- приведи друга ----------
const PCT = [5, 10, 15, 20, 30];
function Friend({ a }) {
  const e = a.cfg.business.extra, [flip, setFlip] = useState(null), on = flip ?? e.friend_on, n = e.friend_percent, sv = a.cfg.services.filter(x => x.active && x.online && x.price > 0).sort((x, y) => y.price - x.price)[0];
  const toggle = async v => { setFlip(v); await put(a, { friend_on: v }, v ? 'Увімкнено. Клієнти вже бачать запрошення' : 'Вимкнено'); setFlip(null); };
  return <Screen back class="ln" title="Знижка за друга">
    <section class="card" style="padding:4px 16px"><Switch label="Знижка за друга" sub="Клієнт ділиться посиланням, друг записується, і знижку отримують обидва" checked={on} disabled={flip !== null} onChange={toggle} /></section>
    <Sec>Розмір знижки</Sec><section class="card"><div class="xt-pct" role="group" aria-label="Розмір знижки">{(PCT.includes(n) ? PCT : [...PCT, n].sort((x, y) => x - y)).map(p => <button type="button" class="chip" key={p} aria-pressed={p === n} onClick={() => p !== n && put(a, { friend_percent: p }, `Тепер ${p}%`)}>{p}%</button>)}</div>
      {sv && <p class="sm dim" style="margin:12px 4px 0;line-height:20px">Наприклад, «{sv.name}» коштуватиме {money(sv.price - Math.round(sv.price * n / 100), a.cfg.business.currency)} замість {money(sv.price, a.cfg.business.currency)}.</p>}</section>
    <Sec>Хто що отримає</Sec><div class="xt-see"><div><span class="h1">−{n}%</span><span><span class="t2" style="display:block">Друг</span><span class="sm">на перший візит</span></span></div><div><span class="h1">−{n}%</span><span><span class="t2" style="display:block">Хто запросив</span><span class="sm">на наступний, коли друг прийде</span></span></div></div>
    <Sec>Щоб усе було чесно</Sec><section class="card b-list">{[['user', 'Лише нові клієнти', 'Хто вже був у тебе, знижки за запрошення не отримає.'], ['check', 'Один раз', 'Одна людина стає другом лише раз. Запросити самого себе не вийде.'], ['coins', 'Знижки не додаються', 'Якщо в клієнта вже є більша знижка, лишається вона.'], ['clock', 'Запис робиш ти', 'Відкрий запис клієнта. Якщо на нього чекає знижка за друга, там буде кнопка.']].map(([i, t, x]) => <div class="b-line" key={i}><span class="av" style="width:44px;height:44px;background:var(--mut);color:var(--ink)"><Icon n={i} s={20} /></span><div class="grow"><div class="t2">{t}</div><p class="sm dim" style="margin-top:2px">{x}</p></div></div>)}</section>
  </Screen>;
}

// ---------- відгуки на сторінці ----------
const url = s => { const x = s.trim().replace(/^http:\/\//i, 'https://'); return !x ? null : /^https:/i.test(x) ? x : 'https://' + x.replace(/^\/+/, ''); };
const insta = s => { const x = s.trim(), nick = x.replace(/^@/, ''); return x && /^[A-Za-z0-9_.]{1,30}$/.test(nick) && !/instagram\.com/i.test(nick) ? 'https://www.instagram.com/' + nick : url(x); };
const isGoogle = u => /^https:\/\/((g\.page|maps\.app\.goo\.gl|share\.google|goo\.gl\/maps)\/|((www|maps|search)\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})\/(maps[/?]|search[/?]|local\/|\?))\S+$/.test(u), isInsta = u => /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9_.]{1,30}\/?(\?[\w.=&%-]{0,200})?$/.test(u);
function Links({ a }) {
  const b = a.cfg.business, e = b.extra, [g, setG] = useState(e.google || ''), [i, setI] = useState(e.insta || ''), [err, setErr] = useState({}), [flip, setFlip] = useState(null), dirty = url(g) !== e.google || insta(i) !== e.insta, [leave, guard] = useGuard(dirty);
  const save = async () => { const x = url(g), y = insta(i), bad = { g: x && !isGoogle(x) && 'Це не схоже на посилання Google', i: y && !isInsta(y) && 'Напиши назву сторінки, наприклад @lileia' }; setErr(bad); if (bad.g || bad.i) return; if (await put(a, { google: x, insta: y }, 'Збережено')) { setG(x || ''); setI(y || ''); } };
  const own = async v => { setFlip(v); await put(a, null, v ? 'Відгуки увімкнено' : 'Відгуки вимкнено', { reviews_on: v }); setFlip(null); };
  return <Screen back={leave} class="ln" title="Google та Instagram" bar={<Btn style="width:100%" disabled={!dirty} onClick={save}>Зберегти</Btn>}>
    <section class="card" style="padding:4px 16px"><Switch label="Збирати відгуки клієнтів" sub="Після візиту просимо клієнта про оцінку. Що показати на сторінці, обираєш ти" checked={flip ?? b.reviews_on} disabled={flip !== null} onChange={own} /></section>
    <Sec>Посилання</Sec><div class="col g8">
      <Field label="Відгуки в Google" value={g} onInput={v => { setG(v); setErr({ ...err, g: '' }); }} type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellcheck={false} maxLength={500} placeholder="https://g.page/…" error={err.g} />
      <Field label="Instagram" value={i} onInput={v => { setI(v); setErr({ ...err, i: '' }); }} autoCapitalize="off" autoCorrect="off" spellcheck={false} maxLength={300} placeholder="@назва_сторінки" error={err.i} /></div>
    <p class="sm dim" style="margin:12px 4px 0;line-height:20px">На сторінці запису зʼявляться кнопки «Відгуки в Google» і «Ми в Instagram». Порожнє поле нічого не показує.</p>
    <Sec>Де взяти посилання Google</Sec><section class="card"><p style="line-height:23px">Знайди свій заклад у Google Картах, натисни «Поділитися» і скопіюй посилання.</p><Btn kind="sec" size="s" style="margin-top:12px" onClick={() => visit('https://www.google.com/maps')}>Відкрити Google Карти<Icon n="arrow" s={16} /></Btn></section>{guard}
  </Screen>;
}
const can = a => a.isAdmin;
export const SCREENS = { point: withCfg('Адреса на карті', Point, { can }), friend: withCfg('Знижка за друга', Friend, { can: a => a.isOwner }), extlinks: withCfg('Google та Instagram', Links, { can }) };
