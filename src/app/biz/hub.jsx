// Розділ «Бізнес»: усе, що не щоденний запис. Кожна картка веде на свій екран.
import { Screen } from '../frame.jsx'; import { useApp } from '../store.jsx'; import { Icon } from '../../shared/ui.jsx'; import { cnt } from '../../shared/dates.js';
import { BizCard } from './switch.jsx'; import { onlyRent, unitsOf } from '../stay/tidy.js';
const T = { lil: ['var(--lil)', 'var(--ti)'], blu: ['var(--blu)', 'var(--ti)'], lem: ['var(--lem)', 'var(--ti)'], mut: ['var(--mut)', 'var(--ink)'] };
const Card = ({ to, icon, title, text, tone = 'mut', on, i }) => { const { go } = useApp(); return <button type="button" class="hub-c" style={{ animationDelay: i * 25 + 'ms' }} onClick={() => go(to)}><span class="av" style={{ width: 44, height: 44, background: T[tone][0], color: T[tone][1] }}><Icon n={icon} s={21} /></span>{on && <span class="hub-on">Увімкнено</span>}<span class="hub-t"><span class="t2">{title}</span><span class="xs dim">{text}</span></span></button>; };
export function Hub() {
  const { cfg, isDesk, isAdmin, isOwner, go } = useApp(), b = cfg.business, units = unitsOf(cfg), lean = onlyRent(cfg), stay = units.length > 0 || lean, night = units.some(u => u.by === 'night'); let i = 0;
  const G = [
    // Оренда: розділ є лише в тих, хто здає місця. Решта бачить одну картку «Додати місця» внизу
    ['Місця для оренди', stay && isAdmin ? [['places', 'cabin', 'Місця', units.length ? cnt(units.length, 'місце', 'місця', 'місць') + ', ціни, фото' : 'Додай перше', 'lil'], units.length > 0 && ['seasons', 'sun', 'Сезонні ціни', 'Свята, літо, тихі дні', 'lem'], night && ['addons', 'flame', 'Додаткові послуги', 'Сніданок, дрова, трансфер', 'blu'], night && ['packages', 'gift', 'Пакети', 'Усе разом за одну ціну', 'lil']] : []],
    ['Як ідуть справи', [isAdmin && ['stats', 'chart', 'Аналітика', 'Виручка, послуги, години', 'lil'], isOwner && ['money', 'wallet', 'Гроші', 'Прибуток, витрати, зарплата', 'lem'], isOwner && ['cash', 'coins', 'Каси', 'Скільки готівки й на картці', 'blu']]],
    ['Робота з клієнтами', [isDesk && ['lapsed', 'heart', 'Хто давно не був', 'Запроси їх знову', 'lil'], isDesk && !lean && ['waitlist', 'hourglass', 'Лист очікування', 'Хто чекає на вільний час', 'blu', b.waitlist_on], isDesk && ['passes', 'gift', 'Абонементи й сертифікати', 'Візити наперед і подарунки', 'lem'], isDesk && ['reviews', 'star', 'Відгуки', 'Оцінки від клієнтів', 'blu', b.reviews_on],
      isOwner && ['friend', 'users', 'Приведи друга', 'Знижка для обох', 'lem', b.extra?.friend_on], isAdmin && ['extlinks', 'star', 'Google та Instagram', 'Посилання на твої відгуки', 'lil', !!(b.extra?.google || b.extra?.insta)]]],
    ['Усе для запису', [!lean && ['services', 'scissors', 'Послуги', 'Ціни й тривалість', 'lil'], ['team', 'users', 'Команда', lean ? 'Адміністратори й помічники' : 'Майстри й адміністратори', 'blu'], ['schedule', 'clock', 'Графік', lean ? 'Години роботи й правила' : 'Робочі години й вихідні', 'lem'], !lean && ['rooms', 'door', 'Зали', 'Кабінети й оренда', 'blu'], isAdmin && ['point', 'map', 'Точка на карті', 'Щоб клієнти легко знайшли', 'lem', !!b.extra?.point], isAdmin && ['share', 'link', 'Посилання для запису', 'QR-код і кнопка на сайт', 'lil'], isOwner && ['prepay', 'card', 'Передоплата', 'Частину платять одразу', 'lem', b.prepay_on],
      isAdmin && lean && ['service', 'scissors', 'Додати послуги', 'Масаж, екскурсії, майстри', 'blu'], isAdmin && !stay && ['place', 'cabin', 'Додати місця', 'Будиночок, номер, сауна', 'blu']]],
  ];
  return <Screen nav title="Бізнес" class="ln" right={<button type="button" class="rb" aria-label="Налаштування" onClick={() => go('settings')}><Icon n="settings" /></button>}>
    <BizCard />{G.map(([t, l]) => { const xs = l.filter(Boolean); return xs.length > 0 && <section key={t}><h2 class="t1" style="margin:20px 4px 10px">{t}</h2><div class="hub">{xs.map(([to, icon, title, text, tone, on]) => <Card key={to} {...{ to, icon, title, text, tone, on }} i={i++} />)}</div></section>; })}
  </Screen>;
}
