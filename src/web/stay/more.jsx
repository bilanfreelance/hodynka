// «Додайте до бронювання»: ті самі плитки й віконця, що й під час бронювання, але лише на дні цього проживання (від зараз до виселення)
import { useRef, useState } from 'preact/hooks';
import { uid } from '../../shared/api.js'; import { toast } from '../../shared/ui.jsx'; import { dur as len, diffDays, money, nowIn } from '../../shared/dates.js'; import { errVy, call, nb } from '../lib.js';
import { portions } from '../../shared/meals.jsx'; import { pieces } from '../../shared/piece.js';
import { AddSheet, Tile, goodIcon, goodPrice } from './add.jsx'; import { HourSheet } from './place.jsx'; import { doubled, freeFor, kindIcon, nameIn, rateIn } from './kit.jsx';

export function Goods({ d, biz, args, done }) {
  const [open, setOpen] = useState(null), [busy, setBusy] = useState(false), key = useRef(uid().slice(0, 32)), s = d.stay, u = biz.units.find(x => x.id === s.unit_id) || { id: s.unit_id, kind: s.kind, guests: s.guests, amenities: [] }, cur = d.currency;
  const now = nowIn(d.tz), w = { from: s.from, to: s.to, today: d.today, ci: s.local_start.slice(11, 16), co: s.local_end.slice(11, 16), now, nights: diffDays(s.from, s.to) }, taken = d.taken || [];
  const hours = d.hours.map(x => ({ x, h: biz.units.find(y => y.id === x.unit_id) })).filter(y => y.h), left = h => (d.pack_left?.all || [d.pack_left]).find(x => x?.unit_id === h.id)?.min || 0, addons = d.addons.filter(a => a.used > 0 || !doubled(a, u));
  /** Кожне замовлення база рахує сама: показана сума може стати лише меншою (знижка) */
  const ask = async list => {
    setBusy(true); let r, n = 0, ok = true;
    for (const { p, sum } of list) try {
      const q = await call('more_quote', { ...args, p }); if (!q.ok) throw Object.assign(new Error(), { code: q.why }); if (sum != null && q.sum > sum) throw Object.assign(new Error(), { code: 'PRICE_CHANGED' });
      r = await call('more_ask', { ...args, p, p_key: key.current, p_expected: q.sum }); key.current = uid().slice(0, 32); n++;
    } catch (e) { toast(errVy(e)); if (e.code !== 'OFFLINE') key.current = uid().slice(0, 32); ok = false; break; }
    setBusy(false); if (n) { done(r); if (ok) toast('Додано до бронювання. Заклад уже знає'); } else if (!ok) done(); return ok;
  };
  const addHour = h => (l, sum) => ask(l.map(x => ({ p: { kind: 'hour', ...x }, sum: l.length === 1 ? sum : null })));
  const addGood = a => v => { if (!v) return true; if (!a.meal) return ask([{ p: { kind: 'addon', id: a.id, qty: v }, sum: a.price * a.times * v }]);
    const l = Object.entries(v.by).filter(x => x[1] > 0), top = Math.max(...l.map(x => x[1])); return ask([{ p: { kind: 'addon', id: a.id, qty: top, days: l.map(x => +x[0]), by: Object.fromEntries(l), ...(v.wish && { wish: v.wish }) }, sum: a.price * l.reduce((t, x) => t + x[1], 0) }]); };
  const had = a => a.meal ? portions(a.used) : a.piece ? pieces(a.used, a.piece) : a.used > 1 ? `${a.used} шт.` : '', mine = h => taken.filter(t => t.unit_id === h.id).reduce((n, t) => n + (t.whole ? 0 : t.duration_min), 0);
  return <section class="adt-s" aria-label="Додайте до бронювання" style="margin-top:28px"><div class="sech" style="margin-bottom:4px"><h2 class="h2">Додайте до бронювання</h2></div><p class="sm dim" style="margin:0 4px 12px">Можна просто зараз, сума оновиться сама</p>
    <div class="adt-g">{hours.map(({ x, h }) => { const l = left(h), m = mine(h); return <Tile key={h.id} id={l > 0 ? 'qm-left' : undefined} icon={kindIcon(h)} name={nameIn(h, u, biz.units)} on={m > 0 && !l} note={l > 0 ? `${nb(len(l))} уже ваші: оберіть час` : m > 0 ? nb(len(m)) : ''} price={x.guest_free ? 'Для вас безкоштовно' : rateIn(h, u, cur)} more onClick={() => setOpen({ h })} />; })}
      {addons.map(a => <Tile key={a.id} icon={goodIcon(a)} name={a.name} on={a.used > 0} off={!a.left && !a.used} more={a.left > 0} note={a.used > 0 ? had(a) : a.left ? '' : a.packed ? 'Уже входить у пакет' : a.late || 'Уже не замовити'} price={goodPrice(a, cur)} onClick={() => a.left ? setOpen({ a }) : toast(a.late || 'Більше додати не можна')} />)}</div>
    {open?.h && <HourSheet key={open.h.id} biz={biz} h={open.h} w={w} stay={u} guests={s.guests} picks={[]} taken={taken} left={left(open.h)} pre={(d.pack_left?.all || []).find(x => x.unit_id === open.h.id)?.later} since={(x => x > 0 ? new Date(Date.parse(now.slice(0, 16) + ':00Z') + x * 36e5).toISOString() : now)((d.pack_left?.all || []).some(x => x.unit_id === open.h.id) && biz.more?.later_ahead).slice(0, 16)} busy={busy} add={addHour(open.h)} onClose={() => setOpen(null)} />}
    {open?.a && <AddSheet key={open.a.id} a={open.a} ask={addGood(open.a)} close={() => setOpen(null)} cur={cur} guests={s.guests} from={s.from} to={s.to} w={w} max={open.a.left} busy={busy} />}</section>;
}
