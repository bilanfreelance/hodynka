// Перший крок оренди: шапка з назвою, карта, обраний обʼєкт і відбір. На компʼютері карта ліворуч на всю висоту, календар праворуч
import { useState } from 'preact/hooks';
import { Btn, Icon, cx } from '../../shared/ui.jsx'; import { BizLogo, Flower, Photo, isPhoto, photoUrl } from '../../shared/photo.jsx'; import { money } from '../../shared/dates.js';
import { EN, setLang } from '../lang.js'; import { nb, openNow, place, weekRows } from '../lib.js'; import { BASE, EMBED, href, outside } from '../lib.js';
import { ICONS } from '../../shared/icons.js'; import { AMEN, Feats, forStay, kindIcon, Near, Photos, Pic, brief, fits, rate, room, why } from './kit.jsx'; import { Soon } from './front.jsx';

/** Шапка на всю ширину: логотип, назва, чи відчинено, мова, «Мої записи». Тло: фото закладу або квітка в його кольорі */
export const Band = ({ biz, off }) => <header class="tm-h">{isPhoto(biz.cover) ? <Photo src={photoUrl(biz.cover)} /> : <Flower size={330} turn={18} />}
  {biz.logo && <BizLogo biz={biz} s={76} class="hl" />}<div class="grow"><h1 class="tm-n">{biz.name}</h1>{place(biz) && <p class="sm" translate="no">{place(biz)}</p>}</div>
  <div class="tm-t">{(off || openNow(biz.hours, biz.tz)) && <p class="pill">{off ? 'Немає інтернету, показуємо збережене' : openNow(biz.hours, biz.tz)}</p>}<a class="pill" {...(EMBED ? { href: BASE + '#me', ...outside } : href(BASE + '#me'))}><Icon n="user" s={18} />Мої записи</a><button type="button" class="lang" lang={EN ? 'uk' : 'en'} aria-label={EN ? 'Українською' : 'In English'} onClick={() => setLang(EN ? 'uk' : 'en')}>{EN ? 'УКР' : 'EN'}</button></div></header>;

/** Відбір: показуємо лише те, що є хоч в одного й не в усіх, інакше кнопка нічого не змінює */
const WISH = [['pets', 'paw', 'З тваринами', u => u.rules?.pets], ['smoking', 'smoke', 'Можна курити', u => u.rules?.smoking], ['drinks', 'cup', 'Можна зі своїми напоями', u => u.rules?.drinks], ['party', 'music', 'Можна святкувати', u => u.rules?.party]];
export const wishesOf = units => { const n = f => units.filter(f).length, some = f => n(f) > 0 && n(f) < units.length, tags = [...new Set(units.flatMap(u => u.tags || []))]; return [...WISH, ...Object.keys(AMEN).map(a => ['a:' + a, a, AMEN[a], u => u.amenities.includes(a)]), ...tags.map(t => ['t:' + t, 'sparkle', t, u => (u.tags || []).includes(t)])].filter(w => some(w[3])); };
export const fitsWish = (list, on) => u => list.every(([k, , , f]) => !on.includes(k) || f(u));
export function Wishes({ list, on, set }) {
  const [all, more] = useState(false); if (!list.length) return null; const shown = all ? list : list.slice(0, 5);
  return <div class="tm-w" role="group" aria-label="Що для вас важливо">{shown.map(([k, ic, t]) => <button type="button" key={k} class="chip" aria-pressed={on.includes(k)} onClick={() => set(on.includes(k) ? on.filter(x => x !== k) : [...on, k])}><Icon n={ic} s={18} />{t}</button>)}{list.length > 5 && !all && <button type="button" class="chip" onClick={() => more(true)}>Ще {list.length - 5}</button>}</div>;
}
/** Обраний на карті обʼєкт: що це, скільки коштує, чи вільний на обрані дати */
export function Chosen({ biz, u, r, n, hour, near, all, toHour, tell, add }) {
  const cur = biz.currency, h = u.by === 'hour', bad = r && !r.free, open = u.access === 'free', spot = u.kind === 'spot', plus = h ? [] : [...biz.units.filter(x => x.by === 'hour' && forStay(x, u)).map(x => ({ i: kindIcon(x), t: x.name, h: x })), ...(biz.addons || []).filter(a => !a.unit_ids.length || a.unit_ids.includes(u.id)).map(a => ({ i: ICONS[a.icon] ? a.icon : 'sparkle', t: a.name }))], only = u.access === 'stay', near1 = only && biz.units.filter(x => u.for_units.includes(x.id)).map(x => `«${x.name}»`).join(', ');
  return <article class={cx('su-pk tm-c', bad && 'off')} key={u.id}><div class="su-h"><Pic u={u} s={64} off={bad} /><span class="grow"><b class="t1" style="display:block;overflow-wrap:anywhere">{u.name}</b><span class="sm dim" style="display:block">{spot ? '' : open ? rate(u, cur) : h ? `${room(u)}, ${rate(u, cur)}` : `${fits(u.guests)}, від ${nb(money(u.price, cur))} за ніч`}</span>{h && !open && !only && <Soon biz={biz} u={u} />}</span>{all && <button type="button" class="rb" aria-label="Показати всі" onClick={all}><Icon n="x" s={20} /></button>}</div>
    {u.note && <p class="sm" translate="no">{u.note}</p>}{u.amenities.length > 0 && <Feats u={u} />}<Photos u={u} />
    {r && r.free && <p class="tm-ok"><Icon n="check" s={18} /><span>Вільно на ваші дати: <b>{money(r.total, cur)}</b> <span class="dim">за {brief(r, n, cur)}</span></span></p>}
    {bad && <><p class="su-y"><Icon n="calendar" s={18} />{why(r, u)}</p><Near list={r.near} cur={cur} pick={near} />{r.why === 'DATES_TAKEN' && tell}</>}
    {plus.length > 0 && !bad && <div class="tm-pl"><span class="sm dim">Можна додати:</span>{plus.slice(0, 6).map(x => <button type="button" class="chip" key={x.t} onClick={() => add(x.h)}><Icon n={x.i} s={18} />{x.t}</button>)}{plus.length > 6 && <span class="sm dim">та ще {plus.length - 6}</span>}</div>}{open && !spot && <p class="tm-ok"><Icon n="clock" s={18} /><span>{(weekRows(u.week || biz.hours) || []).map(r => `${r.d} ${r.t}`).join(', ') || 'Відчинено весь час'}</span></p>}{only && <p class="tm-ok"><Icon n="key" s={18} /><span>{near1 ? `Лише для гостей ${near1}` : 'Лише для гостей, які тут живуть'}. Час додасте, коли бронюватимете проживання.</span></p>}
    {h && !open && !only && <Btn class="m full" onClick={() => toHour(u)}>Обрати час<Icon n="next" s={18} /></Btn>}</article>;
}
