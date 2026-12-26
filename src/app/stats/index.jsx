// Аналітика: виручка, послуги, майстри, години. Усе рахує база одним запитом app_stats.
import { useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { Screen } from '../frame.jsx';
import { Avatar, Empty, Segmented, Skeleton, cx, tint, useLoad } from '../../shared/ui.jsx';
import { WD, WDF, addDays, addMonths, cnt, dayNum, dm, full, hm, mins, monday, monthTitle, relDay } from '../../shared/dates.js';
import { Fail, Sec, Switch, attempt, dayHours, days, rpc, withCfg } from '../biz/lib.jsx';
import { Bars, Pager, Share, money, useKeep, versus } from './chart.jsx';

const UNIT = {
  day: { move: addDays, start: d => d, end: d => d, than: ['вчора на цей час', 'днем раніше'], prev: 'Попередній день', next: 'Наступний день', none: 'За цей день' },
  week: { move: (d, n) => addDays(d, n * 7), start: monday, end: d => addDays(d, 6), than: ['минулого тижня на цей час', 'тижнем раніше'], prev: 'Попередній тиждень', next: 'Наступний тиждень', none: 'За цей тиждень' },
  month: { move: addMonths, start: d => d.slice(0, 7) + '-01', end: d => addDays(addMonths(d, 1), -1), than: ['минулого місяця на цей час', 'місяцем раніше'], prev: 'Попередній місяць', next: 'Наступний місяць', none: 'За цей місяць' },
};
const IN = ['в понеділок', 'у вівторок', 'в середу', 'в четвер', 'в пʼятницю', 'в суботу', 'в неділю'], cap = s => s[0].toUpperCase() + s.slice(1);
const hours = m => m < 600 && m % 60 ? `${Math.floor(m / 60) ? Math.floor(m / 60) + ' год ' : ''}${m % 60} хв` : `${Math.round(m / 60)} год`;

function compare(s, cur) {
  const than = UNIT[s.unit].than[s.partial ? 0 : 1], v = versus(s.revenue, s.prev, than); if (v) return v;
  if (s.prev > 0) return `${cap(than)} було ${money(s.prev, cur)}`;
  return s.revenue > 0 ? `${cap(than)} виручки ${s.partial ? 'ще ' : ''}не було` : null;
}

function Chart({ s, cfg, cur }) {
  const items = [];
  if (s.unit === 'day') {
    const open = dayHours(cfg, null, s.from), has = Object.keys(s.bars).map(Number), a = Math.min(...has, ...open.map(x => Math.floor(x[0] / 60)), 23), b = Math.max(...has.map(x => x + 1), ...open.map(x => Math.min(24, Math.ceil(x[1] / 60))), a + 1), st = b - a > 8 ? 3 : 2;
    for (let h = a; h < b; h++) items.push({ k: h, v: s.bars[h] || 0, name: `${hm(h * 60)}–${hm(h * 60 + 60)}`, axis: (h - a) % st === 0 && hm(h * 60) });
  } else for (let i = 0, d = s.from; d <= s.to; i++, d = addDays(d, 1)) items.push({ k: i, v: s.bars[i] || 0, name: full(d), now: d === s.today, axis: s.unit === 'week' ? WD[i] : (d === s.today || i % 7 === 0 && !(s.partial && Math.abs(i - dayNum(s.today) + 1) < 2)) && String(i + 1) });
  const top = items.reduce((m, x) => x.v > m.v ? x : m, items[0]), now = items.find(x => x.now), [sel, set] = useState(null), on = items.find(x => x.k === sel) || now || top;
  return <><div class="st-read" aria-live="polite"><span class="sm dim">{sel == null && on === top && !now ? 'Найбільше: ' + (s.unit === 'day' ? on.name : on.name.toLowerCase()) : on.now ? `Сьогодні, ${dm(s.today)}` : on.name}</span><b>{money(on.v, cur)}</b></div>
    <Bars items={items.map(x => ({ ...x, name: `${x.name}: ${money(x.v, cur)}` }))} sel={on.k} onSel={set} label="Виручка на графіку" /></>;
}

function Heat({ s }) {
  const [on, set] = useState(null), hs = s.heat.map(x => x[1]), a = Math.min(...hs), b = Math.max(...hs), n = b - a + 1, max = s.best.n, at = Object.fromEntries(s.heat.map(([w, h, c]) => [w + ':' + h, c])), st = n > 12 ? 4 : n > 6 ? 3 : 2, tot = s.heat.reduce((x, y) => x + y[2], 0);
  if (tot < 10 || max < 2) return <p class="sm dim" style="line-height:20px">Ще замало записів. Щойно їх назбирається більше, тут буде видно улюблений час клієнтів.</p>;
  const pick = e => { const c = e.target.closest('[data-c]'); if (c) set(c.dataset.c); }, [w, h] = (on || '').split(':').map(Number);
  return <><p class="t2" style="line-height:24px" aria-live="polite">{on ? <>{WDF[w - 1]} о {hm(h * 60)}: {cnt(at[on] || 0, 'запис', 'записи', 'записів')}</> : <>Найчастіше записуються {IN[s.best.wd - 1]} о{'\u00a0'}{hm(s.best.h * 60)}</>}</p>
    <div class="st-heat" role="img" aria-label={`Записи за вісім тижнів за днями й годинами. Найбільше ${IN[s.best.wd - 1]} о ${hm(s.best.h * 60)}: ${max}`} style={{ gridTemplateColumns: `28px repeat(${n},minmax(0,1fr))`, marginTop: 12 }} onClick={pick}>
      {WD.flatMap((t, i) => [<span key={t}>{t}</span>, ...Array.from({ length: n }, (_, j) => { const k = i + 1 + ':' + (a + j), v = at[k]; return <div class={cx('st-cell', (on ? on === k : s.best.wd === i + 1 && s.best.h === a + j) && 'on')} key={k} data-c={k}>{v > 0 && <i style={{ opacity: .12 + .88 * (v / max) ** 1.6 }} />}</div>; })])}
      <span />{Array.from({ length: n }, (_, j) => <span key={j} style="width:0;overflow:visible">{j % st === 0 && hm((a + j) * 60)}</span>)}</div>
    <p class="xs dim" style="margin-top:8px">За останні 8 тижнів. Що яскравіше, то більше записів</p></>;
}

const Stats = withCfg('Статистика', ({ a }) => {
  const { cfg, today, biz } = a, m = useMaps(), cur = cfg.business.currency, [unit, setUnit] = useState('week'), [date, setDate] = useState(today), [dig, setDig] = useState(null);
  const U = UNIT[unit], from = U.start(date), [d, e, reload] = useLoad(() => rpc('app_stats', { p_business_id: biz.id, p_unit: unit, p_date: date }), [biz.id, unit, date, a.rev]), [s, old] = useKeep(d), next = U.move(from, 1);
  const title = unit === 'day' ? `${relDay(date, today)}, ${dm(date)}` : unit === 'week' ? days(from, U.end(from)) : `${monthTitle(from)} ${from.slice(0, 4)}`, on = dig ?? cfg.business.digest_on;
  const digest = async v => { setDig(v); if (await attempt(async () => { await rpc('save_business', { p_business_id: biz.id, p: { digest_on: v } }); await a.reload(); }, v ? 'Підсумок тижня увімкнено' : 'Підсумок тижня вимкнено')) return; setDig(!v); };
  const list = s?.staff.filter(x => x.active || x.busy_min > 0) || [], most = Math.max(1, ...(s?.services || []).map(x => x.count));
  return <Screen back title="Статистика" class="ln">
    <Segmented label="Період" value={unit} options={[['day', 'День'], ['week', 'Тиждень'], ['month', 'Місяць']]} onChange={v => { setUnit(v); if (from <= today && U.end(from) >= today) setDate(today); }} />
    <Pager title={title} prev={U.prev} next={U.next} onPrev={() => setDate(U.move(from, -1))} onNext={next <= today ? () => setDate(next) : null} />
    {e && !d ? <Fail e={e} retry={reload} /> : !s ? <Skeleton h={160} n={3} /> : !s.any ? <Empty icon="chart" title="Візитів ще не було" text="Після першого візиту тут зʼявиться виручка, популярні послуги й улюблений час клієнтів" /> : <div class={old ? 'st-dim' : undefined} aria-busy={old || undefined}>
      <section class="card" aria-label="Виручка"><p class="sm dim">Виручка</p><p class="st-hero">{money(s.revenue, cur)}</p>{compare(s, cur) && <p class="sm" style="margin-top:4px;line-height:20px">{compare(s, cur)}</p>}{s.passes > 0 && <p class="sm dim" style="margin-top:4px">З них абонементи й сертифікати: {money(s.passes, cur)}</p>}
        {s.revenue > 0 ? <Chart key={s.unit + s.from} s={s} cfg={cfg} cur={cur} /> : <p class="sm dim" style="margin-top:12px">{UNIT[s.unit].none} виручки {s.partial ? 'ще ' : ''}немає</p>}</section>
      <div class="st-tiles"><div><b>{s.visits}</b><span class="xs dim">{cnt(s.visits, 'візит', 'візити', 'візитів').split(' ')[1]}</span></div><div><b>{s.avg == null ? '–' : money(s.avg, cur)}</b><span class="xs dim">середній чек</span></div><div><b>{s.new_clients}</b><span class="xs dim">{cnt(s.new_clients, 'новий клієнт', 'нові клієнти', 'нових клієнтів').replace(/^\d+ /, '')}</span></div></div>
      {(s.no_shows > 0 || s.cancelled > 0) && <p class="sm dim" style="padding:12px 16px 0">{[s.no_shows > 0 && `Не прийшли: ${s.no_shows}`, s.cancelled > 0 && `скасовано: ${s.cancelled}`].filter(Boolean).join(', ').replace(/^с/, 'С')}</p>}
      <Sec>Популярні послуги</Sec><div class="card" style="padding:6px 16px">{s.services.map(x => <div class="st-row" key={x.id}><div class="row g12"><span class="grow t2" style="overflow-wrap:anywhere;font-weight:500">{x.name}</span><span class="t2" style="white-space:nowrap">{money(x.sum, cur)}</span></div><div class="row g12" style="align-items:center"><span class="grow"><Share part={x.count / most} track={false} /></span><span class="sm dim" style="white-space:nowrap">{cnt(x.count, 'раз', 'рази', 'разів')}</span></div></div>)}{!s.services.length && <p class="sm dim" style="padding:12px 0">{UNIT[s.unit].none} візитів {s.partial ? 'ще ' : ''}немає</p>}</div>
      {list.length > 0 && <><Sec>Наскільки зайняті майстри</Sec>{list.every(x => x.percent == null) ? <p class="card sm dim" style="padding:18px 16px">Робочих годин {s.partial ? 'ще ' : ''}не було</p> : <><div class="card" style="padding:6px 16px">{list.map(x => { const t = tint(m.staffIndex(x.id)); return <div class="row g12" key={x.id} style="padding:10px 0"><Avatar name={x.name} s={44} bg={t[0]} fg={t[1]} photo={x.photo} /><div class="grow"><div class="row g12" style="align-items:baseline"><span class="grow t2" style="overflow-wrap:anywhere;font-weight:500">{x.name}</span>{x.percent != null && <span class="t2">{x.percent}%</span>}</div>{x.percent == null ? <span class="sm dim">{s.partial ? 'Робочих годин ще не було' : 'Робочих годин не було'}</span> : <><Share part={x.percent / 100} /><span class="xs dim" style="display:block;margin-top:4px">{x.busy_min ? hours(x.busy_min) : '0 год'} із {hours(x.work_min)}</span></>}</div></div>; })}</div><p class="sm dim st-help" style="padding-top:8px">Скільки робочого часу зайняли клієнти{s.partial ? ' до цієї хвилини' : ''}</p></>}</>}
      <Sec>Коли записуються найчастіше</Sec><section class="card"><Heat s={s} /></section>
      <p class="sm dim st-help">Виручка: візити, що вже відбулися, продані абонементи й сертифікати та передоплата тих, хто не прийшов. Візит за абонементом удруге не додаємо, але в середньому чеку й послугах він має свою ціну.</p></div>}
    <div class="card" style="margin-top:28px;padding:4px 16px"><Switch label="Надсилати підсумок тижня" sub="Щопонеділка о 9:00 власник отримує коротке сповіщення: скільки записів і яка виручка" checked={on} onChange={digest} /></div>
  </Screen>;
}, { can: a => a.isAdmin });
export const SCREENS = { stats: Stats };
