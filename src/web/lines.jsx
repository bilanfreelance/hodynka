// Рядки підсумку: іконка, назва, дрібно години, ціна праворуч. Спільні для перевірки перед записом і сторінки «Заброньовано»
import { EN } from './lang.js'; import { Icon, Roll, cx } from '../shared/ui.jsx'; import { Photo, isPhoto, photoUrl } from '../shared/photo.jsx';

/** Хто саме прийде: «Ви», «2-га людина», «3-тя людина» */
export const human = i => i ? `${i + 1}-${i === 1 ? 'га' : 'тя'} людина` : EN ? 'You' : 'Ви';
/** Кілька людей: рядок на людину з її сумою, під ним її послуги з годинами. l: [{g, name, sub, price}], g рахуємо від 0 */
export const CrewRows = ({ l, f }) => [...new Set(l.map(x => x.g))].sort().map(g => { const m = l.filter(x => x.g === g), sum = m.every(x => x.price != null) ? f(m.reduce((a, x) => a + x.price, 0)) : ''; return m.length > 1 ? <Row key={g} icon="user" name={human(g)} price={sum} sub={m.flatMap(x => [<b>{x.name}</b>, x.sub])} /> : <Row key={g} icon="user" name={`${human(g)}: ${m[0].name}`} price={sum} sub={m[0].sub} />; });
/** pic: фото замість іконки, коли воно є */
export const Row = ({ icon, pic, name, sub, price, soft }) => <li>{pic || <span class="il-i"><Icon n={icon} s={20} /></span>}<span class="il-t"><span>{name}</span>{[].concat(sub || []).map((x, i) => <small key={i} class={x.type && 'b'}>{x}</small>)}</span>{price && <span class={cx('il-p', soft && 'soft')}>{price}</span>}</li>;
export const Total = ({ children, sub }) => <div class="il-all"><span>Разом{sub && <small>{sub}</small>}</span><span key={children}>{children}</span></div>;
/** Картка підсумку: зверху дати, внизу сума, обидві завжди на видноті; гортається лише перелік між ними. */
export const SumBox = ({ biz, dir, busy, head, children, foot }) => <section class={cx('sum sb', dir)} aria-label="Ваше бронювання" aria-busy={busy}>{isPhoto(biz.cover) && <Photo src={photoUrl(biz.cover)} />}
  <div class="sb-h"><div class="grow">{head}</div></div>
  {children && <div class="sb-l ils">{children}</div>}<div class="sb-f">{foot}</div></section>;
/** «Разом» унизу картки: сума перебігає, коли щось додали */
export const Sum$ = ({ v, f, sub }) => <div class="il-all"><span>Разом{sub && <small>{sub}</small>}</span><Roll v={v} f={f} /></div>;
