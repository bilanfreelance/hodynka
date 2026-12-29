// 2.0, екрани власника: точка на карті, «Знижка за друга», посилання на відгуки. Усе зберігає save_business: p.extra
import './extra.css'; import { useRef, useState } from 'preact/hooks';
import { Screen } from '../frame.jsx'; import { Btn, Field, Icon, Segmented, Sheet, toast } from '../../shared/ui.jsx'; import { Map } from '../../shared/map.jsx'; import { GEOCODE, native } from '../../shared/config.js'; import { money } from '../../shared/dates.js';
import { contactOf, kindOf } from '../../shared/contact.js'; import { Sorter } from '../stay/places.jsx'; import { PhoneField, phoneHint, phoneNorm } from '../../shared/phone.jsx';
import { Confirm, Go, Sec, Switch, attempt, rpc, useGuard, withCfg } from '../biz/lib.jsx';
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
  const b = a.cfg.business, e = b.extra, [g, setG] = useState(e.google || ''), [err, setErr] = useState(''), [flip, setFlip] = useState(null), dirty = url(g) !== e.google, [leave, guard] = useGuard(dirty);
  const save = async () => { const x = url(g), bad = x && !isGoogle(x) && 'Це не схоже на посилання Google'; setErr(bad); if (bad) return; if (await put(a, { google: x }, 'Збережено')) setG(x || ''); };
  const own = async v => { setFlip(v); await put(a, null, v ? 'Відгуки увімкнено' : 'Відгуки вимкнено', { reviews_on: v }); setFlip(null); };
  return <Screen back={leave} class="ln" title="Відгуки в Google" bar={<Btn style="width:100%" disabled={!dirty} onClick={save}>Зберегти</Btn>}>
    <section class="card" style="padding:4px 16px"><Switch label="Збирати відгуки клієнтів" sub="Після візиту просимо клієнта про оцінку. Що показати на сторінці, обираєш ти" checked={flip ?? b.reviews_on} disabled={flip !== null} onChange={own} /></section>
    <Sec>Посилання</Sec><Field label="Відгуки в Google" value={g} onInput={v => { setG(v); setErr(''); }} type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellcheck={false} maxLength={500} placeholder="https://g.page/…" error={err} />
    <p class="sm dim" style="margin:12px 4px 0;line-height:20px">На сторінці запису зʼявиться кнопка «Відгуки в Google». Порожнє поле нічого не показує.</p>
    <Sec>Де взяти посилання Google</Sec><section class="card"><p style="line-height:23px">Знайди свій заклад у Google Картах, натисни «Поділитися» і скопіюй посилання.</p><Btn kind="sec" size="s" style="margin-top:12px" onClick={() => visit('https://www.google.com/maps')}>Відкрити Google Карти<Icon n="arrow" s={16} /></Btn></section>{guard}
  </Screen>;
}

// ---------- контакти внизу сторінки запису ----------
const nick = u => { const m = /instagram\.com\/([A-Za-z0-9_.]+)/.exec(u || ''); return m ? '@' + m[1] : u || ''; };
const tgOf = s => s.trim().replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, '').replace(/^@/, '').replace(/[/?].*$/, '') || null;
const NETS = [['Telegram', 'https://t.me/'], ['Instagram', 'https://instagram.com/'], ['TikTok', 'https://www.tiktok.com/@']], KINDS = { phone: 'Номер телефону, відкриє дзвінок', mail: 'Пошта, відкриє лист', link: 'Посилання', text: 'Просто текст, без посилання' };
/** Один свій контакт. Що це за контакт, застосунок розуміє сам; для @імені питає мережу */
function Own({ c, onSave, onDrop, onClose }) {
  const [name, setName] = useState(c.name || ''), [value, setValue] = useState(c.value || ''), [who, setWho] = useState(c.who || 'all'), [net, setNet] = useState(null), [err, setErr] = useState({}), k = kindOf(value), ask = k === 'name' && net == null;
  const save = () => {
    const v = value.trim(), bad = { name: !name.trim() && 'Напиши назву, наприклад «Бухгалтер»', value: !v && 'Напиши номер, посилання чи текст', net: ask && 'Обери, де це імʼя' }; setErr(bad); if (bad.name || bad.value || bad.net) return;
    const link = k === 'name' && net !== 'text', val = link ? NETS.find(n => n[0] === net)[1] + v.slice(1) : k === 'link' && !/^https?:/i.test(v) ? 'https://' + v : v;
    onSave({ name: name.trim(), value: val, kind: k === 'name' ? link ? 'link' : 'text' : k, who });
  };
  return <Sheet title={c.id ? 'Свій контакт' : 'Новий контакт'} onClose={onClose} footer={<>{c.id && <Btn kind="sec" class="red" icon="trash" onClick={onDrop}>Прибрати</Btn>}<Btn class="grow" onClick={save}>{c.id ? 'Готово' : 'Додати'}</Btn></>}><div class="col g8">
    <Field label="Назва" value={name} maxLength={60} placeholder="Наприклад, Охорона" error={err.name} onInput={v => { setName(v); setErr({}); }} />
    <Field label="Номер, посилання або текст" value={value} maxLength={300} placeholder="+380…, @імʼя, site.ua" error={err.value} onInput={v => { setValue(v); setErr({}); setNet(null); }} autoCapitalize="off" autoCorrect="off" spellcheck={false} />
    {k === 'name' ? <div style="padding:4px"><p class="sm" style="margin-bottom:8px">Де це імʼя?</p><div class="b-chips mut" role="group" aria-label="Де це імʼя">{[...NETS.map(n => [n[0], n[0]]), ['text', 'Просто текст']].map(([id, t]) => <button type="button" class="chip" key={id} aria-pressed={net === id} onClick={() => { setNet(id); setErr({}); }}>{t}</button>)}</div>{err.net && <div class="bad-t" role="alert">{err.net}</div>}</div> : k && <p class="sm dim" style="padding:0 4px">{KINDS[k]}</p>}
    <Sec>Хто бачить</Sec><div class="b-fit"><Segmented label="Хто бачить" value={who} options={[['all', 'Усі'], ['booked', 'Лише хто забронював']]} onChange={setWho} /></div>
    <p class="sm dim" style="padding:0 4px">{who === 'all' ? 'Стоятиме внизу сторінки запису.' : 'Зʼявиться на сторінці бронювання, коли людина вже записалася.'}</p></div></Sheet>;
}
function Contacts({ a }) {
  const b = a.cfg.business, e = b.extra, init = { phone: b.phone || '', address: b.address || '', tg: e.tg ? '@' + e.tg : '', viber: e.viber || '', insta: nick(e.insta), mail: e.mail || '' }, [f, set] = useState(init), [err, setErr] = useState({}), n = useRef(1), [own0] = useState(() => (e.contacts || []).map(c => ({ ...c, id: n.current++ }))), [own, setOwn] = useState(own0), [one, setOne] = useState(null), dirty = JSON.stringify(own) !== JSON.stringify(own0) || Object.keys(init).some(k => f[k].trim() !== init[k]), [leave, guard] = useGuard(dirty), up = k => v => { set({ ...f, [k]: v }); setErr({ ...err, [k]: '' }); };
  const save = async () => {
    const tg = tgOf(f.tg), ig = insta(f.insta), mail = f.mail.trim() || null, tel = k => f[k].trim() ? phoneNorm(f[k]) : null, bad = { phone: f.phone.trim() && !tel('phone') && phoneHint(f.phone), tg: tg && !/^[A-Za-z0-9_]{4,32}$/.test(tg) && 'Напиши імʼя з Telegram, наприклад @hodynka', viber: f.viber.trim() && !tel('viber') && phoneHint(f.viber), insta: ig && !isInsta(ig) && 'Напиши назву сторінки, наприклад @hodynka', mail: mail && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(mail) && 'Перевір адресу пошти' };
    setErr(bad); const first = Object.values(bad).find(Boolean); if (first) return toast(first);
    if (await put(a, { tg, viber: tel('viber'), insta: ig, mail, contacts: own.map(({ name, value, kind, who }) => ({ name, value, kind, who })) }, 'Збережено', { phone: tel('phone'), address: f.address.trim() || null })) a.back();
  }, T = { autoCapitalize: 'off', autoCorrect: 'off', spellcheck: false };
  return <Screen back={leave} class="ln" title="Контакти" bar={<Btn style="width:100%" disabled={!dirty} onClick={save}>Зберегти</Btn>}>
    <p class="sm dim" style="margin:0 4px 12px;line-height:20px">Клієнти бачать їх унизу сторінки запису, а телефон ще й круглою кнопкою вгорі. Порожнє не показуємо.</p>
    <div class="col g8"><PhoneField label="Телефон" value={f.phone} error={err.phone} onInput={up('phone')} /><Field label="Адреса" value={f.address} maxLength={300} placeholder="Місто, вулиця, будинок" onInput={up('address')} />
      <Field label="Telegram" value={f.tg} maxLength={60} placeholder="@імʼя" error={err.tg} onInput={up('tg')} {...T} /><PhoneField label="Viber" value={f.viber} error={err.viber} onInput={up('viber')} /><Field label="Instagram" value={f.insta} maxLength={300} placeholder="@назва_сторінки" error={err.insta} onInput={up('insta')} {...T} /><Field label="Пошта" type="email" inputMode="email" value={f.mail} maxLength={120} placeholder="hello@example.com" error={err.mail} onInput={up('mail')} {...T} /></div>
    <Sec>Свої контакти</Sec><p class="sm dim" style="margin:0 4px 10px;line-height:20px">Охорона, бухгалтер, друга сторінка чи номер: усе, що може знадобитися гостям.</p>
    {own.length > 0 && <Sorter list={own.map(c => ({ ...c, sub: [contactOf(c).show || c.value, c.who === 'booked' && 'лише хто забронював'].filter(Boolean).join(', ') }))} icon={c => contactOf(c).icon} onPick={c => setOne(own.find(x => x.id === c.id))} onChange={l => setOwn(l.map(c => own.find(x => x.id === c.id)))} />}{own.length < 30 && <Btn kind="card" size="s" icon="plus" style="width:100%" onClick={() => setOne({})}>Додати свій контакт</Btn>}
    {one && <Own c={one} onClose={() => setOne(null)} onDrop={() => { setOwn(own.filter(x => x.id !== one.id)); setOne(null); }} onSave={c => { setOwn(one.id ? own.map(x => x.id === one.id ? { ...c, id: one.id } : x) : [...own, { ...c, id: n.current++ }]); setOne(null); }} />}
    <section class="card b-list" style="padding:4px 16px;margin-top:16px"><Go label="Точка на карті" sub={e.point ? 'Стоїть, маршрут веде до неї' : 'Щоб маршрут вів точно до тебе'} onClick={() => a.go('point')} /><Go label="Графік роботи" sub="Його теж видно біля контактів" onClick={() => a.go('schedule')} /></section>{guard}
  </Screen>;
}
const can = a => a.isAdmin;
export const SCREENS = { point: withCfg('Адреса на карті', Point, { can }), friend: withCfg('Знижка за друга', Friend, { can: a => a.isOwner }), extlinks: withCfg('Відгуки в Google', Links, { can }), contacts: withCfg('Контакти', Contacts, { can }) };
