// Рядки підсумку: іконка, назва, дрібно години, ціна праворуч. Спільні для перевірки перед записом і сторінки «Заброньовано»
import { Icon, cx } from '../shared/ui.jsx';

export const Row = ({ icon, name, sub, price, soft }) => <li><span class="il-i"><Icon n={icon} s={20} /></span><span class="il-t"><span>{name}</span>{[].concat(sub || []).map((x, i) => <small key={i}>{x}</small>)}</span>{price && <span class={cx('il-p', soft && 'soft')}>{price}</span>}</li>;
export const Total = ({ children, sub }) => <div class="il-all"><span>Разом{sub && <small>{sub}</small>}</span><span key={children}>{children}</span></div>;
