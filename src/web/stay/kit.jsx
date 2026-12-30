// Спільне для сторінки оренди: назви, картинка місця, правила, рядки ціни, запити
import { explain, packed } from '../../shared/price.js'; import { useEffect, useRef, useState } from 'preact/hooks'; import { doubled } from '../../shared/double.js'; export { doubled };
import { ICONS } from '../../shared/icons.js'; import { pieces } from '../../shared/piece.js'; import { mealIcon, portions } from '../../shared/meals.jsx'; import { kindIcon } from '../../shared/kinds.js'; import { Row } from '../lines.jsx'; import { bigIfNot, thumbUrl } from '../../shared/photo.jsx'; import { Btn, Icon, Round, cx } from '../../shared/ui.jsx'; import { addDays, cnt, diffDays, dm, dur as len, hm, mins, money, nowIn, WDF, wd } from '../../shared/dates.js';
import { call, errVy, nb, outside, span, weekRows } from '../lib.js'; import { Viewer } from '../parts.jsx'; import { SLEEP, dayPrice, daily, hourPrice, hourly, isOwn, isSole, isWhole } from '../../shared/territory-groups.js';

const TONE = { cabin: 'lil', flat: 'blu', bed: 'lem', bunk: 'lil', dome: 'blu', tent: 'lem', sauna: 'lil', tub: 'blu', gazebo: 'lem', pool: 'lil', lake: 'blu', hall: 'blu', studio: 'lem', office: 'lil', court: 'blu', other: 'lil', spot: 'lem', svc: 'lem' };
export { kindIcon };
/** Як звати житло в проханнях: «Оберіть дати й будиночок». Різне житло разом: просто «житло» */
const HOME = { cabin: ['Оберіть дати й будиночок', 'Оберіть будиночок', 'Додати ще будиночок', 'Спершу оберіть будиночок', 'Вільних будиночків більше немає', 'Усі будиночки'], flat: ['Оберіть дати й квартиру', 'Оберіть квартиру', 'Додати ще квартиру', 'Спершу оберіть квартиру', 'Вільних квартир більше немає', 'Усі квартири'], bed: ['Оберіть дати й номер', 'Оберіть номер', 'Додати ще номер', 'Спершу оберіть номер', 'Вільних номерів більше немає', 'Усі номери'], dome: ['Оберіть дати й купол', 'Оберіть купол', 'Додати ще купол', 'Спершу оберіть купол', 'Вільних куполів більше немає', 'Усі куполи'], tent: ['Оберіть дати й намет', 'Оберіть намет', 'Додати ще намет', 'Спершу оберіть намет', 'Вільних наметів більше немає', 'Усі намети'] }, ANY = ['Оберіть дати й житло', 'Оберіть житло', 'Додати ще житло', 'Спершу оберіть житло', 'Вільного житла більше немає', 'Усе житло'];
const THIS = { cabin: 'цей будиночок', flat: 'цю квартиру', bed: 'цей номер', bunk: 'це ліжко', dome: 'цей купол', tent: 'цей намет' };
/** «Обрати цей будиночок», а коли щось уже обрано, «Додати цей будиночок» */
export const takeWord = (u, more) => `${more ? 'Додати' : 'Обрати'} ${THIS[u.kind] || 'це житло'}`;
export const homeWords = night => { const k = night[0]?.kind, [start, pick, more, first, none, all] = night.every(u => u.kind === k) && HOME[k] || ANY; return { start, pick, more, first, none, all, free: all.replace(/^Усі/, 'Вільні').replace(/^Усе/, 'Вільне') }; };
/** «на території «Пляж»», «на територіях «Пляж», «Ліс»» */
export const onMaps = l => `${l.length > 1 ? 'на територіях' : 'на території'} ${l.map(x => `«${x.name}»`).join(', ')}`;
/** Сума за дати. about: порахована не на всіх гостей, тож «від» */
export const sumOf = (r, cur) => (r.about ? 'від ' : '') + nb(money(r.total, cur));
/** Скільки коштує саме житло на ці дати, без додаткового */
export const stayCost = q => (q?.lines || []).filter(l => !l.unit && ['night', 'weekend', 'season', 'guest', 'clean', 'discount'].includes(l.kind)).reduce((s, l) => s + (l.sum || 0), 0);
export const NIGHTS = ['ніч', 'ночі', 'ночей'], GUESTS = ['людина', 'людини', 'людей'];
export const nights = n => cnt(n, ...NIGHTS);
/** «3 будиночки», а де житло різне, «3 обʼєкти» */
export const homesOf = (night, n) => cnt(n, ...(night.length && night.every(u => u.kind === 'cabin') ? ['будиночок', 'будиночки', 'будиночків'] : night.length && night.every(u => u.kind === 'flat') ? ['квартира', 'квартири', 'квартир'] : ['обʼєкт', 'обʼєкти', 'обʼєктів']));
export const people = (g, k) => [cnt(g - k, 'дорослий', 'дорослі', 'дорослих'), k > 0 && cnt(k, 'дитина', 'дитини', 'дітей')].filter(Boolean).join(', ');
/** Скільки вміщує: «До 4 гостей» */
export const fits = n => n === 1 ? 'Для 1 людини' : `До ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'людини' : 'людей'}`;
/** Скільки вміщує обʼєкт; у спільному (басейн, пляж) кілька компаній водночас */
export const room = u => u.shared ? u.crowd ? `Для всіх гостей, до ${cnt(u.crowd, 'людини', 'людей', 'людей')} водночас` : 'Для всіх гостей, місця вистачить' : fits(u.guests);
export const isDay = u => !!u.shared && u.ticket === 'day';
/** Дати, на які зараз показуємо ціни: година у свята чи вихідні коштує інакше, і гість бачить це одразу, а не в кінці */
let when = { biz: null, from: null, to: null }; export const pricesFor = (biz, from, to) => { when = { biz, from, to }; };
/** Ціна години одного дня і чому вона така: вихідний, свята */
export function dayRate(h, stay, d) {
  const b = when.biz, base = stay ? hourPrice(h) : h.price; if (!b) return { p: base, why: '' };
  const s = (b.seasons || []).find(x => d >= x.from && d <= x.to && (!x.unit_ids.length || x.unit_ids.includes(h.id)) && (x.percent != null || x.price != null && x.unit_ids.length)), we = wd(d) > 5 && !(stay && h.stay_price != null) && h.price_weekend != null && h.price_weekend !== h.price, p = we ? h.price_weekend : base, w = we ? 'ціна вихідного дня' : '';
  return s ? { p: s.price ?? Math.round(p * (100 + s.percent) / 100), why: [s.price == null && w, s.name + (s.percent ? ` ${s.percent > 0 ? '+' : '−'}${Math.abs(s.percent)}\u00a0%` : '')].filter(Boolean).join(', ') } : { p, why: w };
}
/** Ціна години (stay: для гостя, який тут живе) на обрані дати, а поки їх немає, на найближчі два тижні: { lo, hi, why } */
export function hourAt(h, stay) {
  const b = when.biz; if (!b) return { lo: stay ? hourPrice(h) : h.price, hi: stay ? hourPrice(h) : h.price, why: '' };
  const a = when.from || nowIn(b.tz).slice(0, 10), n = when.from ? Math.min(60, diffDays(a, when.to || a) + 1) : 14, l = Array.from({ length: n }, (_, i) => dayRate(h, stay, addDays(a, i)));
  const lo = Math.min(...l.map(x => x.p)), hi = Math.max(...l.map(x => x.p)); return { lo, hi, why: l[0].why.split(', ').filter(w => l.every(x => x.why.split(', ').includes(w))).join(', ') };
}
export const perH = (h, stay, cur, end = ' за\u00a0годину') => { const x = hourAt(h, stay); return `${x.lo < x.hi ? 'від ' : ''}${nb(money(x.lo, cur))}${end}${x.why ? ` (${x.why})` : ''}`; };
/** Підпис лише там, де поруч справді будуть інші гості: басейн, пляж */
export const whose = h => h.kind === 'spot' ? '' : h.shared || h.access === 'free' ? 'Для всіх' : '';
/** Коли саме взято: «1 січня о 10:00» або «час пізніше» */
export const whenOf = l => { const t = l.filter(x => x.start), s = t[0] && dm(t[0].start) + ', ' + t[0].start.slice(11, 16); return s ? `додано: ${s}${t.length > 1 ? ` і ще ${t.length - 1}` : ''}` : l.some(x => x.later) ? 'додано, час пізніше' : 'додано на всі дні'; };
/** «100 ₴ з людини за годину». Безкоштовний і без запису: так і кажемо */
export const rate = (u, cur) => u.access === 'free' ? 'Безкоштовно, без запису' : isSole(u) ? 'Входить у ціну проживання' : isWhole(u) && u.access !== 'all' ? `${nb(money(u.price, cur))} за добу` : u.shared ? isDay(u) ? `${perH(u, false, cur, '')} з людини на весь день` : `${perH(u, false, cur, ' з людини за\u00a0годину')}` : perH(u, false, cur);
/** Чи може гість житла stay додати це до проживання і чи заходить він безкоштовно */
// інше житло здають і погодинно, але додатком до будиночка воно не буває
export const forStay = (h, stay) => !SLEEP.includes(h.kind) && h.access !== 'free' && (h.access !== 'stay' || !h.for_units?.length || h.for_units.includes(stay.id)), freeFor = (h, stay) => !!h.guest_free && (!h.for_units?.length || h.for_units.includes(stay.id));
/** Уже входить у проживання: свій чан або спільний басейн, безкоштовний для гостей. Додавати нічого */
export const inPrice = (h, stay) => isSole(h) || !!h.shared && (stay ? freeFor(h, stay) : !!h.guest_free && !h.for_units?.length);
/** Для тих, хто проживає: «600 ₴ за годину або 1 500 ₴ за добу» */
export const rateIn = (h, stay, cur) => h.access === 'free' ? 'Безкоштовно, без запису' : inPrice(h, stay) ? 'Входить у ціну проживання' : (stay ? freeFor(h, stay) : h.guest_free && (!h.for_units?.length || h.access === 'stay')) ? 'Для вас безкоштовно' : h.shared ? isDay(h) ? `${perH(h, true, cur, '')} з людини на весь день` : `${perH(h, true, cur, ' з людини за\u00a0годину')}` : [hourly(h) && perH(h, true, cur), daily(h) && `${nb(money(dayPrice(h), cur))} за добу`].filter(Boolean).join(' або ');
/** Те саме коротко, для карти й кнопок: «600 ₴/год» */
export const shortIn = (h, stay, cur) => inPrice(h, stay) || (stay ? freeFor(h, stay) : h.guest_free && (!h.for_units?.length || h.access === 'stay')) ? 'у ціні' : hourly(h) ? (x => (x.lo < x.hi ? 'від ' : '') + nb(money(x.lo, cur)) + (isDay(h) ? '/день' : '/год'))(hourAt(h, true)) : nb(money(dayPrice(h), cur)) + '/добу';
/** «Чан біля будиночка» замість «Чан 2»: номер потрібен власнику, а гість бачить лише свій */
const NEXT = { cabin: 'будиночка', flat: 'квартири', bed: 'номера', dome: 'купола', tent: 'намету' }, bare = n => n.replace(/\s*№?\s*\d+$/, '').trim() || n;
export const nameIn = (h, stay, all) => !stay || !isOwn(h, stay) || /(^|\s)біля\s/i.test(h.name) ? h.name : `${all.some(x => x.id !== h.id && isOwn(x, stay) && bare(x.name) === bare(h.name)) ? h.name : bare(h.name)} біля ${NEXT[stay.kind] || 'житла'}`;
/** Те саме там, де не видно, чий він: «Чан біля «Будиночок 2»». Назва житла в лапках, тож будь-яка читається правильно */
export const nameBy = (h, all) => { const homes = all.filter(x => x.by === 'night'), x = homes.find(y => isOwn(h, y)); if (!x || homes.length < 2) return nameIn(h, x, all); const n = h.name.trim(), base = n.replace(/\s+біля\s+(будиночка|квартири|номера|купола|намету|житла)$/i, ''); return n.includes(x.name) ? n : base === n && /(^|\s)біля\s/i.test(n) ? `${n}, «${x.name}»` : `${all.some(y => y.id !== h.id && isOwn(y, x) && bare(y.name) === bare(base)) ? base : bare(base)} біля «${x.name}»`; };
/** «Замовити чан»: як звати погодинне в проханні */
const WHAT = { tub: 'чан', sauna: 'сауну', gazebo: 'альтанку', pool: 'басейн', court: 'корт', hall: 'зал', studio: 'студію' };
export const orderText = (h, more) => more ? 'Додати ще' : WHAT[h.kind] ? `Додати ${WHAT[h.kind]}` : 'Додати';
/** Заголовок віконця: одразу видно, що це оренда на години, а не покупка */
export const rentText = (h, name) => WHAT[h.kind] && !h.shared ? `Орендувати ${WHAT[h.kind]} на години` : h.shared ? name : `${name}: оренда на години`;
/** Назва на плитці з плюсом: «Додати сауну»; власну назву («Чан біля ставка») лишаємо */
export const addText = h => WHAT[h.kind] && h.name.trim().split(/\s+/).length === 1 ? `Додати ${WHAT[h.kind]}` : h.name;
/** Скільки це коштує: люди × час + лежаки. m = {p: людей, b: лежаків} */
export const crowdSum = (u, min, m) => Math.round(u.price * (isDay(u) ? 1 : min / 60) * (m?.p || 1)) + (m?.b || 0) * (u.lounger_price || 0);
export const crowdText = (p, b) => [p && cnt(p, 'людина', 'людини', 'людей'), b > 0 && cnt(b, 'лежак', 'лежаки', 'лежаків')].filter(Boolean).join(', ');
/** Скільки людей прийде і чи потрібні лежаки */
export const Crowd = ({ u, v, set, cur, max }) => <div class="su-cr"><Count icon="users" label="Скільки вас" value={v.p} min={1} max={Math.min(u.crowd || 200, max || 200)} set={p => set({ p, b: Math.min(v.b, u.loungers) })} />
  {u.loungers > 0 && <Count icon="lounger" label="Лежаки" sub={u.lounger_price > 0 ? `${nb(money(u.lounger_price, cur))} за кожен` : 'Безкоштовно'} value={v.b} max={u.loungers} set={b => set({ ...v, b })} />}</div>;
export const AMEN = { net: 'Wi-Fi', parking: 'Паркінг', pot: 'Кухня', shower: 'Душ', flame: 'Камін', grill: 'Мангал', snow: 'Кондиціонер', tv: 'Телевізор', washer: 'Пральна', view: 'Краєвид', pool: 'Басейн', tree: 'Зелений двір', heat: 'Підігрів', lounger: 'Лежаки', towel: 'Рушники', cup: 'Чай і кава', music: 'Музика', wc: 'Туалет' };
/** Одне на всіх: не «ваш мангал», а спільний */
const ALL = { pot: 'Кухня (спільна)', shower: 'Душ (спільний)', grill: 'Мангал (спільний)', washer: 'Пральна (спільна)', pool: 'Басейн (спільний)', tree: 'Двір (спільний)', lounger: 'Лежаки (спільні)', wc: 'Туалет (спільний)', flame: 'Камін (спільний)', tv: 'Телевізор (спільний)' };
export const amenIn = (biz, a) => (biz.more?.common || []).includes(a) && biz.units.filter(u => u.amenities?.includes(a)).length > 1 && ALL[a] || AMEN[a] || a;
/** Правила місця: [іконка, текст, дозволено] */
export const rulesOf = u => { const r = u.rules || {}; return [['paw', r.pets ? 'Можна з тваринами' : 'Без тварин', r.pets], ['smoke', r.smoking ? 'Можна курити' : 'Без куріння', r.smoking], ['kid', r.kids === false ? 'Лише дорослі' : 'Можна з дітьми', r.kids !== false], ['music', r.party ? 'Можна святкувати' : 'Без вечірок', r.party], ['cup', r.drinks ? 'Можна зі своїм алкоголем' : 'Без алкоголю', r.drinks], ...(r.quiet ? [['moon', 'Тиша після ' + r.quiet, true]] : [])]; };
export const wdShort = d => WDF[wd(d) - 1].toLowerCase();
/** «9 січня о 14:00» із місцевого часу */
export const at = l => `${dm(l)} о\u00a0${l.slice(11, 16)}`;
/** Заселення словами. Сьогодні ввечері «з 14:00» збиває з пантелику, тому кажемо, що можна будь-коли, а «вже зараз» лише коли житло прибране */
export const arriveText = (from, ci, now, ready) => from !== now.slice(0, 10) ? `Заселення з ${ci}` : now.slice(11, 16) < ci ? `Заселення сьогодні, будь-коли після ${ci}` : ready === false ? 'Заселення сьогодні. Зараз тут ще прибирають, точний час підкаже заклад' : 'Заселення сьогодні, можна вже зараз';
/** О котрій приблизно приїдуть: лише для заселення сьогодні. Години від найближчої й до півночі */
export function ArriveAt({ now, ci, value, set, hours }) {
  // Пізніше, ніж заклад працює, зустріти вже нікому
  const day = (hours?.[wd(now)] || []), end = day.length ? mins(day[day.length - 1][1]) || 1440 : 1440, shut = end > mins(ci) ? end : 1440;
  const from = Math.max(mins(ci), Math.ceil((mins(now.slice(11, 16)) + 15) / 30) * 30), l = [from, ...Array.from({ length: 24 }, (_, i) => i * 60).filter(m => m > from)].filter(m => m < 1440 && m <= shut).map(m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  if (!l.length) return null;
  return <section class="su-arv" aria-label="Коли вас чекати"><h2 class="t1">О котрій вас чекати?</h2><p class="sm dim">Приблизно, щоб вас зустріли. Можна пропустити.</p><div class="su-arc" role="group" aria-label="Година заселення">{l.map(t => <button type="button" class="chip" key={t} aria-pressed={value === t} onClick={() => set(value === t ? null : t)}>{t}</button>)}</div></section>;
}
export const cancelText = (until, now) => !until || until.slice(0, 16) <= now ? 'лише через заклад' : 'онлайн до ' + at(until);
export const plus = (local, min) => { const m = mins(local) + min; return addDays(local.slice(0, 10), Math.floor(m / 1440)) + `T${String(Math.floor(m % 1440 / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** Картинка місця: перше фото, якщо воно є, інакше іконка виду. Решту фото просимо, лише коли їх відкрили */
export function Pic({ u, s = 72, off }) {
  const [bad, set] = useState(false), p = u.photos?.[0];
  return <span class={cx('su-p', off && 'off')} aria-hidden="true" style={{ width: s, height: s, '--a': `var(--${TONE[u.kind] || 'lil'})` }}>{!(off && p && !bad) && <Icon n={kindIcon(u)} s={Math.round(s * .44)} />}{p && !bad && <img src={thumbUrl(p)} alt="" loading="lazy" decoding="async" onError={e => bigIfNot(p)(e) || set(true)} />}</span>;
}
export function Photos({ u }) {
  const n = u.photos?.length || 0, ig = /(^|\.)instagram\.com$/.test((() => { try { return new URL(u.link).hostname; } catch { return ''; } })());
  if (!u.link) return null;
  return <div class="su-ph"><a class="chip" href={u.link} {...outside}>{n ? 'Більше фото' : 'Фото'}{ig ? ' в Instagram' : ' на сайті'}<Icon n="arrow" s={18} /></a></div>;
}
/** Мініатюра: дотик відкриває фото на весь екран, у кутку видно, скільки їх */
export function Thumb({ u, s = 84, off }) {
  const [on, set] = useState(false), n = u.photos?.length || 0; if (!n) return <Pic u={u} s={s} off={off} />;
  return <><button type="button" class="su-tb" aria-haspopup="dialog" aria-label={`Фото: ${u.name}, ${cnt(n, 'знімок', 'знімки', 'знімків')}`} onClick={e => { e.stopPropagation(); set(true); }}><Pic u={u} s={s} off={off} /><span class="su-tn"><Icon n="image" s={14} />{n}</span></button>{on && <Viewer all={u.photos} at={0} word="Фото" close={() => set(false)} />}</>;
}
/** Безкоштовне одним списком: іконка зі словом. more: ще щось спільне, [[іконка, слово]] */
export function Amens({ biz, u, more = [], few = 6, bare }) {
  const [all, open] = useState(few > 90), l = [...u.amenities.map(a => [a, amenIn(biz, a)]), ...more], some = all || l.length <= few + 1 ? l : l.slice(0, few); if (!l.length) return null;
  return <div class="su-am">{!bare && <p class="sm dim">Безкоштовно для вас</p>}<ul>{some.map(([i, t]) => <li key={t}><Icon n={i} s={20} />{t}</li>)}{some.length < l.length && <li><button type="button" class="lnk" onClick={() => open(true)}>{`Ще ${l.length - some.length}`}</button></li>}</ul></div>;
}
/** Усе про обране на години: фото, опис, скільки людей, що є, правила. Показуємо лише те, що власник заповнив */
const RULE = { paw: 'pets', smoke: 'smoking', kid: 'kids', music: 'party', cup: 'drinks', moon: 'quiet' };
/** brief: місткість, фото й години вже видно вище, у картці */
export function HourInfo({ biz, u, cur, brief }) {
  const [on, set] = useState(null), rules = rulesOf(u).filter(r => u.rules?.[RULE[r[0]]] != null);
  const facts = [!brief && ['users', room(u)], u.price_weekend != null && u.price_weekend !== u.price && ['coins', `У вихідні ${nb(money(u.price_weekend, cur))}/год`], u.deposit > 0 && ['wallet', `Застава ${nb(money(u.deposit, cur))} окремо`], u.guest_free && ['key', 'Тим, хто тут живе, безкоштовно'], !u.guest_free && u.stay_price != null && u.stay_price !== u.price && ['key', `Тим, хто тут живе, ${nb(money(u.stay_price, cur))}/год`], u.week && !(brief && (u.shared || u.access === 'free')) && ['clock', `Години: ${(weekRows(u.week) || []).map(r => `${r.d} ${r.t}`).join(', ')}`]].filter(x => x && x[1]);
  const L = ({ l }) => <ul>{l.map(([i, t]) => <li key={t}><Icon n={i} s={20} />{t}</li>)}</ul>;
  if (brief && !u.note && !u.link && !facts.length && !u.amenities.length && !rules.length) return null;
  return <div class={brief ? 'hr-i in' : 'hr-i'}>{!brief && u.photos?.length > 0 && <div class="hr-ph">{u.photos.map((p, i) => <button type="button" key={p} aria-label={`Фото: ${u.name}, ${i + 1}`} onClick={() => set(i)}><img src={thumbUrl(p)} alt="" loading="lazy" decoding="async" onError={bigIfNot(p)} /></button>)}</div>}
    {u.note && <p class="p" translate="no">{u.note}</p>}{facts.length > 0 && <div class="su-am"><L l={facts} /></div>}<Amens biz={biz} u={u} few={8} />{rules.length > 0 && <div class="su-am"><p class="sm dim">Правила</p><L l={rules} /></div>}<Photos u={u} />{on != null && <Viewer all={u.photos} at={on} word="Фото" close={() => set(null)} />}</div>;
}
/** Іконки зручностей. pets: писати про тварин (коли в усіх однаково, кажемо це один раз під списком) */
export const Feats = ({ u, few, pets }) => <span class="su-f" role="img" aria-label={[...u.amenities.map(a => AMEN[a]), pets && (u.rules?.pets ? 'можна з тваринами' : 'без тварин')].filter(Boolean).join(', ') || undefined}>{u.amenities.slice(0, few || 6).map(a => <Icon key={a} n={a} s={20} />)}{pets && <span class="pe"><Icon n="paw" s={20} />{u.rules?.pets ? 'з тваринами' : 'без тварин'}</span>}</span>;
export const samePets = l => { const p = l.map(u => !!u.rules?.pets); return p.length > 0 && p.every(x => x === p[0]) ? p[0] : null; };
export const KINDS = { cabin: 'Будиночки', flat: 'Квартири', bed: 'Номери', bunk: 'Ліжка', dome: 'Куполи', tent: 'Намети', sauna: 'Сауни', tub: 'Чани', gazebo: 'Альтанки', pool: 'Басейни', lake: 'Озера', hall: 'Зали', studio: 'Студії', office: 'Кабінети', court: 'Корти', other: 'Інше', spot: 'Цікаві місця' };

export const Count = ({ label, sub, value, min = 0, max, set, icon }) => <div class="su-c">{icon && <span class="su-ci"><Icon n={icon} s={20} /></span>}<span class="grow"><span class="t2" style="display:block">{label}</span>{sub && <span class="sm dim">{sub}</span>}</span><Round icon="minus" label={label + ': менше'} disabled={value <= min} onClick={() => set(value - 1)} /><span class="t1" aria-live="polite">{value}</span><Round icon="plus" label={label + ': більше'} disabled={value >= max} onClick={() => set(value + 1)} /></div>;
/** Дорослі й діти. max: скільки людей узагалі (lim: показуємо завжди, інакше коли вже повно); noKids: тут лише дорослі */
export function Guests({ g, set, max, min = 1, noKids, more, lim }) {
  const full1 = g.a + g.k >= max;
  return <div class="su-gs"><Count icon="user" label="Дорослі" sub={(noKids || !more && (lim || full1)) && <span class="gs-h">{!more && (lim || full1) && <span>{fits(max)}</span>}{noKids && <span class="gs-t"><Icon n="users" s={16} />Лише дорослі</span>}</span>} value={g.a} min={min} max={Math.max(1, max - g.k)} set={a => set({ ...g, a })} />
    {!noKids && <Count icon="kid" label="Діти" value={g.k} max={Math.max(0, max - g.a)} set={k => set({ ...g, k })} />}
    {full1 && more && <p class="sm dim" style="padding:12px 0 4px">{more}</p>}</div>;
}
/** Два поля зверху, як у макеті: дати й гості */
export { Reset } from '../reset.jsx';
export const Fields = ({ from, to, g, onDates, onGuests, who }) => <div class="su-q" style={onGuests ? null : 'grid-template-columns:1fr'}><button type="button" aria-haspopup="dialog" onClick={onDates}><span class="xs dim">Дати</span><span class="t2 cut">{from && to ? <>{span(from, to)}<i>{`, ${nights(diffDays(from, to))}`}</i></> : 'Оберіть дати'}</span></button>{onGuests && <button type="button" aria-haspopup="dialog" onClick={onGuests}><span class="xs dim cut">{who ? `Скільки вас, ${who}` : 'Скільки вас'}</span><span class="t2 cut" aria-label={people(g.a + g.k, g.k)}>{g.k ? cnt(g.a + g.k, 'людина', 'людини', 'людей') : people(g.a, 0)}</span></button>}</div>;

/** Рядки ціни з бази: «Проживання: 2 × 2 200 ₴» */
const many = l => l.price != null && l.price > 0 && (l.n !== 1 || l.kind === 'hour') ? `${String(l.n).replace('.', ',')}${['night', 'weekend', 'season', 'whole'].includes(l.kind) ? ' ' + cnt(l.n, ...(l.whole ? ['доба', 'доби', 'діб'] : NIGHTS)).split(' ')[1] : l.kind === 'hour' ? ' год' : ''} × ` : '';
/** all, stay: щоб «Чан 2» у підсумку теж звався «Чан біля будиночка» */
const LINE = { night: 0, weekend: 'moon', season: 0, extend: 0, late: 'clock', guest: 'user', clean: 'broom', package: 'gift', discount: 'percent', service: 'sparkle' };
const goodPic = a => !a ? 'plus' : a.meal ? mealIcon(a) : ICONS[a.icon] ? a.icon : 'plus';
/** «3 січня, 18:00–21:00, 3 год» */
const stretch = h => { const s = h.local_start || h.start, m = mins(s) + h.duration_min; return `${dm(s)}, ${s.slice(11, 16)}–${hm(m % 1440)}, ${len(h.duration_min)}`; };
/** hours: обрані години, [{unit_id, start | local_start, duration_min, whole}]; тоді під назвою видно день і час, а не лише «3 год» */
const NIGHT = ['season', 'weekend', 'night'], picOf = u => u?.photos?.length > 0 && <Pic u={u} s={44} />;
/** Рядок самого житла: назва й фото, під ними ночі й ціна. Ночі за різною ціною складаємо в один рядок, кожну ціну пишемо окремо */
const Home = ({ l, u, cur }) => { const n = l.reduce((s, x) => s + x.n, 0), why1 = x => x.kind === 'night' ? '' : x.kind === 'weekend' ? l.length > 1 ? 'ціна вихідного дня' : 'Ціна вихідного дня' : x.t, per = x => `${nights(x.n)}${x.price != null ? ` × ${money(x.price, cur)}` : ''}`;
  return <Row icon={kindIcon(u)} pic={picOf(u)} name={u.name} price={money(l.reduce((s, x) => s + x.sum, 0), cur)} sub={l.length === 1 ? [`Проживання, ${per(l[0])}`, why1(l[0])].filter(Boolean) : [`Проживання, ${nights(n)}`, ...l.map(x => [x.d0 && x.d1 && (x.d0 === x.d1 ? dm(x.d0) : span(x.d0, x.d1)), per(x), why1(x)].filter(Boolean).join(', '))]} />; };
/** named: назвати саме житло, бо вище про нього не сказано */
export const Lines = ({ lines, cur, all, goods, stay, named, hours = [], pack0 = lines.some(l => l.kind === 'package') }) => <ul class="il-ph">{packed(lines).map((l, i, all0) => {
  if (named && NIGHT.includes(l.kind) && !l.unit) { const own = all0.filter(x => NIGHT.includes(x.kind) && !x.unit); return own[0] === l && <Home key={i} l={own} u={{ ...all?.find(x => x.id === stay.id), kind: stay.kind, name: named }} cur={cur} />; }
  const h = l.unit && all?.find(x => x.id === l.unit), e = explain(l, cur), name = h && stay ? nameBy(h, all) : l.t, mine = l.whole || l.later ? [] : hours.filter(x => !x.whole && !x.later && x.unit_id === l.unit && x.duration_min === Math.round(l.n * 60)), crowd = l.people && !(e.exact && l.people > 1) && cnt(l.people, 'людина', 'людини', 'людей'), timed = l.kind === 'hour' || l.people || l.unit && l.kind === 'included' && !l.whole;
  const days = l.d0 && l.d1 && NIGHT.includes(l.kind) && lines.filter(x => NIGHT.includes(x.kind)).length > 1 ? l.d0 === l.d1 ? dm(l.d0) : span(l.d0, l.d1) : '';
  const pk = l.kind === 'included' && !l.unit && l.n > 0 && (l.meal ? portions(l.n) : l.piece ? pieces(l.n, l.piece) : l.n > 1 && `× ${l.n}`);
  const sub = l.later ? [...e.how, lines.filter(x => x.from_later && x.unit === l.unit).reduce((s, x) => s + x.min, 0) >= l.min ? 'Час уже обрано' : `${nb(len(l.min))}, час оберете пізніше`] : l.from_later && l.sum > 0 ? [...(mine.length === l.x ? mine.map(stretch) : e.when), 'Доплата: цього дня година дорожча'] : pk ? pk : l.kind === 'guest' && l.g ? `${cnt(l.g, 'людина', 'людини', 'людей')} × ${nights(l.k)} × ${money(l.price, cur)}` : e.when.length ? [...e.when, crowd, ...e.how].filter(Boolean) : l.at ? [at(l.at), l.staff].filter(Boolean).join(', ') : timed ? mine.length === l.x ? [crowd, ...mine.map(stretch)].filter(Boolean) : [crowd, `${String(l.n).replace('.', ',')} год`, l.x > 1 && cnt(l.x, 'раз', 'рази', 'разів')].filter(Boolean).join(', ') : [[days, l.kind === 'season' && l.t].filter(Boolean).join(', '), many(l) && many(l) + money(l.price, cur)].filter(Boolean);
  return [<Row key={i} pic={h && picOf(h)} icon={h ? kindIcon(h) : (LINE[l.kind] ?? (l.kind === 'included' ? 'check' : goodPic(goods?.find(x => x.name === l.t)))) || kindIcon(stay || 'home')} name={l.kind === 'season' ? 'Проживання' : name} sub={sub} soft={l.kind === 'included'} price={l.kind === 'included' ? l.people && l.price === 0 ? 'безкоштовно' : l.from_later ? 'уже враховано' : pack0 && (pk || timed) ? 'у пакеті' : 'входить у ціну' : money(e.sum, cur)} />, e.fee > 0 && <Row key={i + 'f'} icon="broom" name={`Прибирання: ${name}`} sub={l.x > 1 ? `${l.x} × ${money(e.fee / l.x, cur)}` : null} price={money(e.fee, cur)} />];
})}</ul>;
/** Коротко під сумою: «2 ночі, з додатковими гостями» */
export const brief = (r, n, cur) => { const g = r.lines?.find(l => l.kind === 'guest'); return [nights(n), g && 'з додатковими людьми'].filter(Boolean).join(', '); };

const WHY = { LATER_KEPT: 'Останній вільний час тримаємо для тих, хто живе тут. Спробуйте інший час або день', LATER_SOON: 'До цього часу лишилося замало годин. Оберіть пізніший', DATES_TAKEN: 'На ці дати вже зайнято', TOO_SOON: 'До заселення лишилося замало часу', TOO_FAR: 'Так далеко бронювання ще не відкрито', KIDS_NOT_ALLOWED: 'Тут приймають лише дорослих', PETS_NOT_ALLOWED: 'З тваринами тут не приймають', SLOT_TAKEN: 'Обраний час уже зайняли', OUTSIDE_HOURS: 'У цей час тут не приймають', OUTSIDE_STAY: 'Обраний час не потрапляє в дати проживання', BEDS_TAKEN: 'Стільки вільних лежаків на цей час немає', UNIT_UNFIT: 'Це місце лише для тих, хто живе в іншому будиночку' };
export const why = (r, u) => r.why === 'LATER_FULL' ? `${r.hint}: вільного часу на ваші дати майже немає. Приберіть ці години або оберіть час одразу` : r.why === 'MIN_NIGHTS' ? `На ці дати потрібно щонайменше ${nights(+(r.hint || r.min_nights))}` : r.why === 'TOO_MANY_GUESTS' ? `Тут поміщається не більше ніж ${r.hint || u?.guests}` : r.why === 'PACKAGE_NIGHTS' ? `Цей пакет діє від ${r.hint} ${+r.hint === 1 ? 'ночі' : 'ночей'}` : WHY[r.why] || 'Ці дати недоступні';
const ERR = { ...WHY, LATER_FULL: 'На ці години вільного часу вже немає. Приберіть їх або оберіть час одразу', UNKNOWN_UNIT: 'Цього обʼєкта вже немає', ADDON_UNFIT: 'Перелік додаткових послуг щойно змінився', PACKAGE_UNFIT: 'Цей пакет більше не діє', AGREE_REQUIRED: 'Потрібна ваша згода з правилами', VISIT_PAID: 'Бронювання вже оплачено, тому змінити його може лише заклад', WAITS_PREPAY: 'Спершу завершіть оплату', PREPAID_MORE: 'Ви вже сплатили більше за нову суму. Зменшити бронювання може лише заклад', TOO_LATE: 'Онлайн змінити бронювання вже не можна', WRONG_STATUS: 'Це бронювання вже змінено', VERSION_CONFLICT: 'Бронювання щойно змінили. Показуємо свіжі дані' };
export const errStay = e => ERR[e?.code] || errVy(e);
/** Найближчі вільні дати одним дотиком */
export const Near = ({ list, cur, pick }) => list?.length > 0 && <div class="su-n"><span class="sm">Найближчі вільні дати</span><div>{list.map(n => <button type="button" key={n.from} onClick={() => pick(n)}><span class="t2">{span(n.from, n.to)}</span><span class="sm">{nights(diffDays(n.from, n.to))}, {money(n.total, cur)}</span></button>)}</div></div>;

/** Відповідь бази на args (рядок-ключ). Стара лишається на екрані, поки йде нова; запізніла не затре свіжої */
export function useAsk(fn, args, delay = 0) {
  const [s, set] = useState({}), n = useRef(0), [again, poke] = useState(0), key = args && JSON.stringify(args);
  useEffect(() => {
    const id = ++n.current; if (!key) return set({}); set(x => ({ ...x, busy: true }));
    const t = setTimeout(() => call(fn, JSON.parse(key)).then(d => id === n.current && set({ d, key }), e => id === n.current && set(x => ({ e, key }))), delay);
    return () => clearTimeout(t);
  }, [key, again]);
  return { ...s, fresh: s.key === key && !s.busy, again: () => poke(x => x + 1) };
}
/** Чи місце годиться людям, про яких пошук за датами не знає */
export const kidsNo = (u, g) => g.k > 0 && u.rules?.kids === false;
