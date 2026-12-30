// Сторінка за QR-кодом у місці. Сторонній бачить правила, зручності й контакт; Wi-Fi і замовлення лише поточний гість (вирішує база: qr_open).
import './qr.css'; import { useEffect, useRef, useState } from 'preact/hooks';
import { store } from '../../shared/api.js'; import { Btn, Icon, Lily, Skeleton, toast } from '../../shared/ui.jsx'; import { photoUrl } from '../../shared/photo.jsx'; import { coverClass, isPhoto } from '../../shared/photo.jsx'; import { routeUrl } from '../../shared/map.jsx';
import { bookUrl, call, copy, errVy, href, mapUrl, outside, saved, showPhone, useBiz, visitUrl } from '../lib.js'; import { Fail, Hero } from '../parts.jsx'; import { seo } from '../seo.js'; import { StayMore } from './more.jsx'; import { useStay } from '../stay/load.jsx';

export const AMEN = { net: 'Wi-Fi', parking: 'Паркінг', pot: 'Кухня', shower: 'Душ', flame: 'Камін', grill: 'Мангал', snow: 'Кондиціонер', tv: 'Телевізор', washer: 'Пральна', view: 'Краєвид', pool: 'Басейн', tree: 'Зелений двір', heat: 'Підігрів', lounger: 'Лежаки', towel: 'Рушники', cup: 'Чай і кава', music: 'Музика', wc: 'Туалет' };
// Пропуски за цифрами: окремо від посилань бронювань, бо вони слабші й самі зникають після виселення
const PASS = 'hdk.qr', passes = () => (store.get(PASS) || []).filter(x => x && x.v && x.t);
const keep = x => store.set(PASS, [x, ...passes().filter(y => y.v !== x.v || y.t !== x.t)].slice(0, 8));

/** Чотири останні цифри. wait: скільки хвилин чекати */
function Prove({ code, done }) {
  const [v, set] = useState(''), [bad, setBad] = useState(''), [wait, setWait] = useState(0), el = useRef();
  const send = async s => {
    try { const r = await call('qr_confirm', { p_code: code, p_digits: s }); if (r.ok) { keep({ v: r.visit_id, t: r.token }); return done(); } set(''); if (r.wait_min) { setBad(''); return setWait(r.wait_min); } setBad(r.left > 0 ? 'Не збіглося. Перевірте цифри або попросіть того, хто бронював' : 'Не збіглося. Спроби на зараз закінчилися'); el.current?.focus(); }
    catch (e) { set(''); setBad(errVy(e)); }
  };
  return <section class="qr-p" aria-label="Підтвердження гостя"><h2 class="h2">Ви тут живете?</h2><p class="p">Впишіть останні 4 цифри телефону, на який оформлено бронювання. Відкриється пароль Wi-Fi і замовлення.</p>
    {wait > 0 ? <p class="qr-w" role="alert"><Icon n="hourglass" s={20} /><span>Забагато спроб. Спробуйте через {wait > 90 ? 'кілька годин' : `${wait} хв`} або відкрийте посилання з листа про бронювання.</span></p>
      : <form onSubmit={e => { e.preventDefault(); if (v.length === 4) send(v); }}><label class="qr-d"><span aria-hidden="true">{[0, 1, 2, 3].map(i => <i key={i} class={i === v.length ? 'cur' : ''}>{v[i] || ''}</i>)}</span><input ref={el} inputMode="numeric" autoComplete="off" maxLength={4} aria-label="Останні 4 цифри телефону" aria-invalid={!!bad || undefined} value={v} onInput={e => { const s = e.currentTarget.value.replace(/\D/g, '').slice(0, 4); e.currentTarget.value = s; set(s); setBad(''); }} /></label>
        {bad && <p class="qr-e" role="alert">{bad}</p>}<Btn class="full" style="margin-top:12px" disabled={v.length < 4} onClick={() => send(v)}>Підтвердити</Btn></form>}
    <p class="sm qr-h">Маєте посилання на своє бронювання? Відкрийте його на цьому телефоні один раз, і цифри не знадобляться.</p></section>;
}
const Wifi = ({ w }) => <section class="qr-f" aria-label="Wi-Fi"><span class="av"><Icon n="net" s={24} /></span><div class="grow">{w.name && <><p class="sm">Мережа Wi-Fi</p><p class="t1">{w.name}</p></>}{w.pass && <><p class="sm" style={w.name ? 'margin-top:8px' : ''}>Пароль</p><p class="h2" style="overflow-wrap:anywhere">{w.pass}</p></>}</div>{w.pass && <Btn class="dark" size="xs" icon="copy" onClick={async () => toast(await copy(w.pass) ? 'Пароль скопійовано' : 'Не вдалося скопіювати')}>Копіювати</Btn>}</section>;
const Rule = ({ icon, no, children }) => <li><span class="av" style={{ background: no ? 'var(--mut)' : 'var(--lil2)', color: 'var(--ink)' }}><Icon n={icon} s={20} /></span><span>{children}</span></li>;

export function Qr({ code }) {
  const [d, set] = useState(null), [e, setE] = useState(null), live = useRef(true);
  const load = async () => { const p_mine = [...passes(), ...saved()].slice(0, 20).map(x => x.v + '.' + x.t); try { const r = await call('qr_open', { p_code: code, ...(p_mine.length ? { p_mine } : {}) }); if (live.current) { set(r); setE(null); } } catch (x) { if (live.current) { setE(x); if (x.code !== 'OFFLINE') set(null); } } };
  useEffect(() => { live.current = true; load(); const f = () => { if (!document.hidden) load(); }; document.addEventListener('visibilitychange', f); return () => { live.current = false; document.removeEventListener('visibilitychange', f); }; }, [code]);
  const { d: biz } = useBiz(d?.business.slug), K = useStay(!!biz?.territory || !!d?.stay)?.StayVisit;
  useEffect(() => { seo({ title: d ? `${d.unit.name}, ${d.business.name}` : 'Ваше перебування' }); }, [d?.unit.name]);
  if (!d && e) return <div class="lay" style="justify-content:center">{e.code === 'QR_OLD' ? <div class="none" style="align-items:center;text-align:center;padding:32px 24px"><Lily size={72} disc /><h1 class="h2" style="margin-top:20px">Цей код уже не діє</h1><p class="p dim" style="margin-top:8px">Його замінили на новий. Скажіть, будь ласка, власнику, що тут висить старий.</p></div> : <Fail e={e} retry={load} />}</div>;
  if (!d) return <div class="lay s4" aria-busy="true"><div class="side"><div class="sk hero" style="background:var(--mut)" /></div><div class="main"><div class="body" style="padding-top:8px"><Skeleton h={120} n={3} /></div></div></div>;
  const { unit: u, business: b, me } = d, r = u.rules, link = me && saved().find(x => x.v === me.visit_id), pass = me && passes().find(x => x.v === me.visit_id), t = (link || pass)?.t, ph = u.photo || isPhoto(b.cover) && b.cover;
  return <div class={'lay s4 qr ' + coverClass(b.cover)}><div class="side"><Hero title={u.name} sub={b.name} photo={ph && photoUrl(ph)} pill={me?.here && me.stay ? 'Ви тут' : null} foot={u.note && <p class="p" translate="no">{u.note}</p>} /></div>
    <div class="main"><div class="body">
      {me?.wifi && <Wifi w={me.wifi} />}{!me && (d.over ? <p class="note soft" style="margin-top:8px"><Icon n="heart" s={20} /><span>Ваше проживання завершилося. Дякуємо, що були з нами.</span></p> : <Prove code={code} done={load} />)}
      {me?.stay && <StayMore id={me.visit_id} token={t} changed={() => {}} biz={biz} Goods={K?.Goods} />}
      {link && <a class="row-b" style="margin-top:12px" {...href(visitUrl(link.v, link.t))}><Icon n="calendar" /><span class="grow t2">Моє бронювання</span><Icon n="next" s={20} /></a>}
      {u.amenities.length > 0 && <><div class="sech"><h2 class="h2">Зручності</h2></div><ul class="qr-am">{u.amenities.filter(x => AMEN[x]).map(x => <li key={x}><Icon n={x} s={20} />{AMEN[x]}</li>)}</ul></>}
      <div class="sech"><h2 class="h2">Правила</h2></div><ul class="qr-ru">
        {u.check_in && <Rule icon="clock">Заселення з {u.check_in}, виселення до {u.check_out}</Rule>}{r.quiet && <Rule icon="moon">Після {r.quiet} тиша</Rule>}<Rule icon="smoke" no={!r.smoking}>{r.smoking ? 'Курити можна' : 'Усередині не курять'}</Rule><Rule icon="paw" no={!r.pets}>{r.pets ? 'Можна з тваринами' : 'Без тварин'}</Rule><Rule icon="music" no={!r.party}>{r.party ? 'Можна святкувати' : 'Без вечірок'}</Rule>{r.drinks && <Rule icon="cup">Можна зі своїми напоями</Rule>}{!r.kids && <Rule icon="kid" no>Лише для дорослих</Rule>}</ul>
      {K && biz && !biz.missing && <K.Here biz={biz} ids={[u.id]} title="Ви тут" />}
      <div class="sech"><h2 class="h2">Потрібна допомога?</h2></div><div class="qr-co">{b.phone && <a class="btn pri full" href={'tel:' + b.phone}><Icon n="phone" s={20} />{showPhone(b.phone)}</a>}
        <div class="two">{(b.point || b.address) && <a class="btn sec m" href={b.point ? routeUrl(b.point) : mapUrl(b.name, b.address)} {...outside}><Icon n="pin" s={20} />На карті</a>}<a class="btn sec m" {...href(bookUrl(b.slug))}><Icon n="store" s={20} />До закладу</a></div></div>
    </div></div></div>;
}
