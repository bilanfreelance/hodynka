// Рядки підсумку: іконка, назва, дрібно години, ціна праворуч. Спільні для перевірки перед записом і сторінки «Заброньовано»
import { Icon, Lily, Roll, cx } from '../shared/ui.jsx'; import { Photo, isPhoto, photoUrl } from '../shared/photo.jsx';

export const Row = ({ icon, name, sub, price, soft }) => <li><span class="il-i"><Icon n={icon} s={20} /></span><span class="il-t"><span>{name}</span>{[].concat(sub || []).map((x, i) => <small key={i}>{x}</small>)}</span>{price && <span class={cx('il-p', soft && 'soft')}>{price}</span>}</li>;
export const Total = ({ children, sub }) => <div class="il-all"><span>Разом{sub && <small>{sub}</small>}</span><span key={children}>{children}</span></div>;
/** Картка підсумку: зверху дати, внизу сума, обидві завжди на видноті; гортається лише перелік між ними. open: скільки пелюсток уже розкрито */
export const SumBox = ({ biz, dir, busy, open = 12, head, children, foot }) => <section class={cx('sum sb', dir)} aria-label="Ваше бронювання" aria-busy={busy}>{isPhoto(biz.cover) && <Photo src={photoUrl(biz.cover)} />}
  <div class="sb-h"><div class="grow">{head}</div><Lily size={64} open={open} front="var(--cfront,#fff)" core="var(--ccore,var(--lem))" /></div>
  {children && <div class="sb-l ils">{children}</div>}<div class="sb-f">{foot}</div></section>;
/** «Разом» унизу картки: сума перебігає, коли щось додали */
export const Sum$ = ({ v, f, sub }) => <div class="il-all"><span>Разом{sub && <small>{sub}</small>}</span><Roll v={v} f={f} /></div>;
