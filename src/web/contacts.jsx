// Низ сторінки: адреса, як звʼязатися й графік на тиждень. Порожнє не показуємо
import { createContext } from 'preact'; import { useContext } from 'preact/hooks'; import './contacts.css';
import { Icon, cx, toast } from '../shared/ui.jsx'; import { contactOf } from '../shared/contact.js'; import { mins, nowIn, wd } from '../shared/dates.js';
import { WDS, copy, mapUrl, openNow, outside, place, showPhone, weekRows } from './lib.js'; import { PlaceMap } from './extra/plus.jsx';

/** Телефон закладу для круглої кнопки дзвінка вгорі: її видно на кожному кроці */
export const Tel = createContext(null);
export const Call = ({ class: c }) => { const t = useContext(Tel); return t && <a class={cx('callb', c)} href={'tel:' + t} aria-label={'Зателефонувати: ' + showPhone(t)} title={showPhone(t)}><Icon n="phone" s={20} /></a>; };

const WDL = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'Пʼятниця', 'Субота', 'Неділя'], hour = t => { const [h, m] = t.split(':'); return +h + (m === '00' ? '' : ':' + m); };
/** Тиждень стовпчиками: смуга показує, від котрої до котрої відчинено, вихідний порожній */
export function WeekChart({ week, tz, shut }) {
  if (!weekRows(week)) return null; const now = nowIn(tz), today = wd(now.slice(0, 10)), days = [1, 2, 3, 4, 5, 6, 7].map(i => (week[i] || []).map(x => [mins(x[0]), mins(x[1]) || 1440, x[0].slice(0, 5), x[1].slice(0, 5)])), all = days.flat(), a = Math.min(...all.map(x => x[0])), b = Math.max(...all.map(x => x[1])), H = b - a || 1, say = openNow(week, tz, shut), on = /^Відчинено/.test(say);
  return <div class="wc-c"><div class="wc-t"><h3>Графік роботи</h3><p class={cx(on && 'on')}><i />{on ? say.replace('Відчинено', 'Зараз відчинено') : say}</p></div>
    <ul class="wc-g">{days.map((l, i) => <li key={i} class={cx(i + 1 === today && 'now', !l.length && 'off')} aria-label={`${WDL[i]}: ${l.length ? l.map(x => `${x[2]}–${x[3]}`).join(', ') : 'зачинено'}`}><b aria-hidden="true">{WDS[i]}</b><span class="wc-b" aria-hidden="true">{l.map(x => <i key={x[0]} style={{ top: (x[0] - a) / H * 100 + '%', height: (x[1] - x[0]) / H * 100 + '%' }} />)}</span><small aria-hidden="true">{l.length ? `${hour(l[0][2])}–${hour(l[l.length - 1][3])}` : '—'}</small></li>)}</ul></div>;
}
const insta = url => { try { return '@' + new URL(url).pathname.split('/').filter(Boolean)[0]; } catch { return 'Instagram'; } };
/** Свої контакти: назва, яку дав власник, і сам контакт. Телефон дзвонить, посилання відкривається, текст копіюється */
export const OwnContacts = ({ list, tone = 'lil2' }) => <div class="ct-l">{list.map((c, i) => { const x = contactOf(c), v = x.show || showPhone(c.value) || c.value, In = <><span class="ii" style={{ '--a': `var(--${tone})` }}><Icon n={x.icon} /></span><span class="grow"><b>{c.name}</b><small class="cut" translate="no">{v}</small></span></>; return x.href ? <a key={i} href={x.href} {...(x.out ? outside : {})}>{In}</a> : <button type="button" key={i} aria-label={`Скопіювати: ${c.name}`} onClick={async () => toast(await copy(c.value) ? 'Скопійовано' : 'Не вдалося скопіювати')}>{In}<Icon n="copy" s={18} /></button>; })}</div>;
export function BizInfo({ biz }) {
  const x = biz.extra || {}, a = place(biz), week = weekRows(biz.hours), links = [biz.phone && ['phone', 'blu', 'Зателефонувати', showPhone(biz.phone), 'tel:' + biz.phone], x.tg && ['send', 'lil', 'Telegram', '@' + x.tg, 'https://t.me/' + x.tg], x.viber && ['chat', 'lil', 'Viber', showPhone(x.viber), 'viber://chat?number=' + encodeURIComponent(x.viber)], x.insta && ['insta', 'lem', 'Instagram', insta(x.insta), x.insta], x.mail && ['mail', 'blu', 'Пошта', x.mail, 'mailto:' + x.mail]].filter(Boolean);
  const own = x.contacts || []; if (!a && !links.length && !week && !x.point && !own.length) return null;
  return <section class="ctc" aria-label="Контакти"><h2 class="h2">Контакти</h2>
    {x.point ? <PlaceMap biz={biz} /> : a && <a class="ct-a" href={mapUrl(biz.name, a)} {...outside}><span class="ii" style="--a:var(--cbg,var(--lil))"><Icon n="pin" /></span><span class="grow"><b translate="no">{a}</b><small>Прокласти маршрут</small></span><Icon n="arrow" s={18} /></a>}
    {links.length > 0 && <div class="ct-l">{links.map(([i, tone, t, v, href]) => <a key={t} href={href} {...(/^https/.test(href) ? outside : {})}><span class="ii" style={`--a:var(--${tone})`}><Icon n={i} s={20} /></span><span class="grow"><small>{t}</small><b translate="no">{v}</b></span></a>)}</div>}
    {own.length > 0 && <OwnContacts list={own} />}
    {week && <WeekChart week={biz.hours} tz={biz.tz} shut={biz.more?.shut} />}</section>;
}
