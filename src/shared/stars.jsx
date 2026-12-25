// Зірки: показати оцінку й поставити її. Спільні для застосунку і сторінки клієнта.
import './stars.css';
import { Icon, cx } from './ui.jsx';
export const starWord = n => `${n} ${n === 1 ? 'зірка' : n < 5 ? 'зірки' : 'зірок'}`;
/** 4.8 → «4,8» */
export const avgText = n => Number(n).toFixed(1).replace('.', ',');
/** Дробову середню показує чесно: остання зірка зафарбована частково */
export const Stars = ({ n, s = 18 }) => <span class="rs-st" role="img" aria-label={Number.isInteger(+n) ? `${starWord(+n)} з 5` : `${avgText(n)} з 5`}>{[1, 2, 3, 4, 5].map(i => { const k = Math.min(1, Math.max(0, n - i + 1)); return k === 0 || k === 1 ? <Icon key={i} n="star" s={s} w={1.4} class={k ? 'y' : undefined} /> : <span key={i} class="rs-p"><Icon n="star" s={s} w={1.4} /><span style={{ width: k * 100 + '%' }}><Icon n="star" s={s} w={1.4} class="y" /></span></span>; })}</span>;
/** Вибір оцінки. Справжні перемикачі: працюють стрілки й програми читання з екрана */
export const StarPick = ({ value, onChange, label = 'Оцінка', name = 'stars' }) => <div class="rs-pick" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map(i => <label key={i} class={cx(i <= value && 'y')}><input type="radio" name={name} value={i} checked={i === value} aria-label={starWord(i)} onChange={() => onChange(i)} /><Icon n="star" s={28} w={1.4} /></label>)}</div>;
