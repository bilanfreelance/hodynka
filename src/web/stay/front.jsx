// Карта одразу на першому кроці: до дат і до вибору. Торкнувся обʼєкта: фото, ціна, найближчий вільний час і бронювання
import { useEffect, useState } from 'preact/hooks';
import { Btn, Icon } from '../../shared/ui.jsx'; import { addDays, dm, money, nowIn } from '../../shared/dates.js';
import { call, nb, weekRows } from '../lib.js'; import { Photos, Pic, Thumb, fits, isDay, rate, room } from './kit.jsx'; import { MapView } from './places.jsx'; import { isOwn } from '../../shared/territory-groups.js';

/** on(u): обрано, pick(u): торкнулися. Обрати можна й кілька: тоді on каже «так» про кожен */
export const TopMap = ({ biz, units, on, pick, map, title = 'Оберіть на карті або у списку нижче' }) => { const off = units.filter(u => !(biz.houses?.find(h => h.id === u.house_id) || u).map); return <section class="su-fr" aria-label="Карта території">{title && <p class="sm dim">{title}</p>}<div class="su-m">{map}</div>{off.length > 0 && <p class="sm dim" style="margin:10px 4px 0">Не на карті, але є в списку: {off.map(u => u.name).join(', ')}.</p>}</section>; };

/** «Найближче вільно: сьогодні о 14:00» */
export function Soon({ biz, u }) {
  const [t, set] = useState();
  useEffect(() => { let on = true; set(undefined); const d = nowIn(biz.tz).slice(0, 10), last = addDays(d, Math.min(6, biz.max_advance_days || 90)); call('get_free_slots', { p_business_id: biz.id, p_items: [{ service_id: u.service_id, ...(isDay(u) ? {} : { duration_min: u.min_hours * 60 }) }], p_from: d, p_to: last }).then(l => { if (!on) return; const s = l[0]?.local_start; set(s && isDay(u) ? `Найближчий день: ${s.slice(0, 10) === d ? 'сьогодні' : s.slice(0, 10) === addDays(d, 1) ? 'завтра' : dm(s)}` : s ? `Найближче вільно ${s.slice(0, 10) === d ? 'сьогодні' : s.slice(0, 10) === addDays(d, 1) ? 'завтра' : dm(s)} о ${s.slice(11, 16)}` : 'На найближчий тиждень вільного часу немає'); }, () => on && set('')); return () => { on = false; }; }, [u.id]);
  return t !== '' && <span class="sm" style="display:block">{t || 'Шукаємо вільний час'}</span>;
}
export function RootMap({ biz, night, hour, open }) {
  const [id, set0] = useState(null), set = x => set0(night.find(y => hour.some(h => h.id === x && isOwn(h, y)))?.id || x), all = [...night, ...hour.filter(h => !night.some(n => n.id === h.pair))], u = all.find(x => x.id === id), n = night.find(x => x.id === id), h = n ? hour.find(x => x.pair === n.id) : u, cur = biz.currency, p = x => nb(money(x.price, cur));
  return <div class="su-fr"><TopMapBare {...{ biz, night, hour, id, set, cur }} />
    {u && <article class="su-pk" key={id}><div class="su-h"><Thumb u={u} /><span class="grow"><b class="t1" style="display:block;overflow-wrap:anywhere">{u.name}</b><span class="t2 tm-pr">{[n && `від ${p(n)} за ніч`, h && rate(h, cur)].filter(Boolean).join(', ')}</span><span class="sm dim" style="display:block">{n ? fits(u.guests) : room(u)}</span>{h?.access === 'all' && <Soon biz={biz} u={h} />}{h?.week && <span class="sm dim" style="display:block">{(weekRows(h.week) || []).map(r => `${r.d} ${r.t}`).join(', ')}</span>}</span></div><Photos u={u} />
      <div class={n && h ? 'two' : ''} style="margin-top:12px">{n && <Btn class="m full" style="padding:0 8px" onClick={() => open('stay', '', n.id)}>{h ? 'Подобово' : 'Обрати дати'}<Icon n="next" s={18} /></Btn>}{h?.access === 'all' && <Btn class="m full" kind={n ? 'sec' : undefined} style="padding:0 8px" onClick={() => open('hour', h.service_id)}>{n ? 'Погодинно' : 'Обрати час'}<Icon n="next" s={18} /></Btn>}</div></article>}</div>;
}
const TopMapBare = ({ biz, night, hour, id, set, cur }) => <><p class="sm dim">Торкніться на карті, щоб побачити ціну й забронювати</p><div class="su-m"><MapView biz={biz} list={night.map(u => ({ u }))} hours={hour.map(u => ({ u }))} sel={id} pick={set} cur={cur} /></div></>;
