// Під час проживання: замовити послугу чи сауну, продовжити, виїхати пізніше. Одне й те саме за QR і на сторінці бронювання.
import './qr.css'; import { useEffect, useRef, useState } from 'preact/hooks';
import { uid } from '../../shared/api.js'; import { Btn, Field, Icon, Round, Sheet, Skeleton, Spin, cx, toast } from '../../shared/ui.jsx'; import { ICONS } from '../../shared/icons.js';
import { cnt, dm, dur, full, money, relDay, time } from '../../shared/dates.js'; import { call, errVy, useSlots } from '../lib.js';

export const glyph = (n, or = 'plus') => ICONS[n] ? n : or;
const newKey = () => uid().slice(0, 32);
const nights = n => cnt(n, 'ніч', 'ночі', 'ночей'), TONE = ['var(--lem)', 'var(--lil)', 'var(--blu)'];
import { perPiece } from '../../shared/piece.js'; import { MEALS, MealDays, chosen, portions } from '../../shared/meals.jsx';
const PER = { once: '', night: ' за добу', guest: ' з гостя', guest_night: ' з гостя за добу' }; const per = x => x.meal ? ` за порцію, о ${x.serve}` : x.piece ? ' ' + perPiece(x.piece) : PER[x.per];
const STATE = {
  extend: { new: ['Чекаємо на відповідь', 'Дати поки не тримаємо за вами. Щойно заклад підтвердить, вони ваші.'], yes: ['Підтверджено', 'Проживання продовжено, доплата вже в бронюванні.'], no: ['Не вийде', 'Ваше бронювання лишилося без змін.'], gone: ['Уже зайнято', 'Поки чекали на відповідь, ці дати забронювали. Ваше бронювання без змін.'] },
  late: { new: ['Чекаємо на відповідь', 'Поки заклад не підтвердив, діє звичайний час виїзду.'], yes: ['Підтверджено', 'Можна не поспішати, доплата вже в бронюванні.'], no: ['Не вийде', 'Час виїзду лишився той самий.'], gone: ['Уже не вийде', 'Поки чекали на відповідь, час зайняли. Час виїзду той самий.'] },
  addon: { new: ['Замовлено', 'Заклад уже бачить замовлення.'], yes: ['Виконано'], no: ['Скасовано закладом', 'З бронювання прибрано, платити не потрібно.'], gone: ['Скасовано'] },
};
const stateOf = a => { const [t, x] = (STATE[a.kind] || STATE.addon)[a.state] || ['']; return a.state === 'gone' && a.why && !['DATES_TAKEN', 'SLOT_TAKEN'].includes(a.why) && STATE[a.kind] ? ['Уже не діє', 'Умови змінилися, поки чекали на відповідь. Надішліть новий запит.'] : [t, x]; };

/** Запит гостя: оновлює дані, а якщо ціна змінилася, показує нову */
function useAsk(d, args, done) {
  const key = useRef(newKey());
  return async (p, sum) => {
    try { const r = await call('more_ask', { ...args, p, p_key: key.current, p_expected: sum }); done(r); toast(['extend', 'late'].includes(p.kind) ? 'Запит надіслано. Відповідь зʼявиться тут' : 'Замовлено. Заклад уже знає'); return true; }
    catch (e) { toast(errVy(e)); if (e.code !== 'OFFLINE') { key.current = newKey(); done(); } return false; }
  };
}
/** Ціна від бази для вибраного: null, поки рахує */
function useQuote(args, p) {
  const [q, set] = useState(null), k = JSON.stringify(p);
  useEffect(() => { set(null); if (!p) return; let on = true; call('more_quote', { ...args, p }).then(x => on && set(x), e => on && set({ ok: false, err: errVy(e) })); return () => { on = false; }; }, [k]);
  return q;
}
const Lines = ({ q, c }) => q?.lines?.length > 0 && <div class="qm-l">{q.lines.map((l, i) => <div key={i}><span>{l.t}{l.n > 1 && l.price != null && <span class="dim"> {l.n} × {money(l.price, c)}</span>}</span><b>{l.sum < 0 ? '−' : ''}{money(Math.abs(l.sum), c)}</b></div>)}</div>;
const Pay = () => <p class="sm dim" style="margin:12px 4px 0;line-height:20px">Сума додасться до бронювання. Оплата на місці.</p>;

/** Їжа під час проживання: лише дні, коли її ще встигнуть подати, і не більше порцій, ніж людей */
function Meal({ x, d, args, done, close }) {
  const [on, setOn] = useState(null), [q, set] = useState(null), send = useAsk(d, args, done), days = x.days, l = chosen(days, on), most = Math.min(...l.map(y => y.left)), n = Math.min(q ?? most, most), k = n * l.length, sum = x.price * k, c = d.currency;
  return <Sheet title={x.name} sub={money(x.price, c) + per(x)} onClose={close} footer={<Btn class="grow" onClick={async () => { if (await send({ kind: 'addon', id: x.id, qty: n, days: l.map(y => y.i) }, sum)) close(); }}>Замовити, {money(sum, c)}</Btn>}>
    {most > 1 && <div class="qm-q"><span class="t2 grow">На скількох</span><Round icon="minus" label="Менше" disabled={n < 2} onClick={() => set(n - 1)} /><b aria-live="polite">{n}</b><Round icon="plus" label="Більше" disabled={n >= most} onClick={() => set(n + 1)} /></div>}
    {days.length > 1 ? <div style="margin-top:12px"><MealDays name={x.name} days={days} on={on} set={setOn} /></div> : <p class="t2" style="margin:12px 4px 0">{full(days[0].d)}</p>}<p class="sm dim" style="margin:12px 4px 0">{portions(k)}</p><Pay /></Sheet>;
}
function Addon({ x, d, args, done, close }) {
  const [n, set] = useState(1), send = useAsk(d, args, done), sum = x.price * x.times * n, c = d.currency;
  return <Sheet title={x.name} sub={money(x.price, c) + per(x)} onClose={close} footer={<Btn class="grow" onClick={async () => { if (await send({ kind: 'addon', id: x.id, qty: n }, sum)) close(); }}>Замовити, {money(sum, c)}</Btn>}>
    {x.left > 1 && <div class="qm-q"><span class="t2 grow">Скільки?</span><Round icon="minus" label="Менше" disabled={n < 2} onClick={() => set(n - 1)} /><b aria-live="polite">{n}</b><Round icon="plus" label="Більше" disabled={n >= x.left} onClick={() => set(n + 1)} /></div>}
    {x.times > 1 && <p class="sm dim" style="margin:12px 4px 0;line-height:20px">{x.per === 'guest' ? `На всіх гостей: ${x.times}.` : x.per === 'night' ? `За ${nights(x.times)}, що лишилися.` : `На ${cnt(d.stay.guests, 'гостя', 'гостей', 'гостей')} на всі ночі, що лишилися.`}</p>}<Pay /></Sheet>;
}
/** Скільки людей і лежаків: те саме, що на сторінці бронювання, лише для спільних місць */
const Many = ({ label, sub, v, min, max, set }) => <div class="qm-q" style="margin-bottom:8px"><span class="grow"><b class="t2" style="display:block">{label}</b>{sub && <span class="sm dim">{sub}</span>}</span><Round icon="minus" label={label + ': менше'} disabled={v <= min} onClick={() => set(v - 1)} /><b aria-live="polite">{v}</b><Round icon="plus" label={label + ': більше'} disabled={v >= max} onClick={() => set(v + 1)} /></div>;
const rate = (x, c) => x.guest_free ? 'Для вас безкоштовно' : `${money(x.price, c)}${x.shared ? x.ticket === 'day' ? ' з людини на весь день' : ' з людини за годину' : '/год'}`;
function Hour({ x, d, args, done, close }) {
  const whole = x.shared && x.ticket === 'day', [ppl, setPpl] = useState(Math.max(1, Math.min(d.stay.guests || 1, x.crowd || 200))), [beds, setBeds] = useState(0), mob = x.shared ? { people: ppl, beds } : {};
  const left = d.pack_left?.unit_id === x.unit_id ? d.pack_left.min : 0, lens = Array.from({ length: Math.max(1, Math.min(12, x.max_hours) - x.min_hours + 1) }, (_, i) => (x.min_hours + i) * 60), last = d.stay.to, [m, setM] = useState(lens.includes(left) ? left : lens[0]), [day, setDay] = useState(null), [at, setAt] = useState(null), send = useAsk(d, args, done), c = d.currency;
  const sl = useSlots({ p_business_id: d.business_id, p_items: [{ service_id: x.service_id, in_stay: true, ...(whole ? {} : { duration_min: m }), ...mob }] }, d.today, last), first = sl.nearest(d.today), cur = day || first, s = cur ? sl.day(cur) : { list: [], busy: first === undefined }, end = d.stay.local_end, list = s.list.filter(z => z.local < end);
  const z0 = at && list.find(z => z.at === at), p = z0 && { kind: 'hour', unit_id: x.unit_id, start: at, duration_min: whole ? (Date.parse(z0.end) - Date.parse(z0.at)) / 60000 : m, ...mob }, q = useQuote(args, p), days = []; for (let k = d.today; k <= last && days.length < 14; k = new Date(Date.parse(k) + 864e5).toISOString().slice(0, 10)) days.push(k);
  return <Sheet title={x.name} sub={[rate(x, c), !x.guest_free && x.price_weekend && x.price_weekend !== x.price && `у вихідні ${money(x.price_weekend, c)}`].filter(Boolean).join(', ')} onClose={close} footer={<Btn class="grow" disabled={!q?.ok} busy={!!p && !q} onClick={async () => { if (await send(p, q.sum)) close(); else { setAt(null); sl.dropAll(); } }}>{q?.ok ? q.sum ? `Замовити, ${money(q.sum, c)}` : 'Забронювати' : 'Оберіть час'}</Btn>}>
    {left > 0 && <p class="note" style="margin-bottom:12px"><Icon n="gift" s={20} /><span>У ваш пакет уже входить {dur(left)}. Довше можна з доплатою.</span></p>}{x.shared && <Many label="Скільки вас" v={ppl} min={1} max={Math.min(x.crowd || 200, d.stay.guests || 200)} set={n => { setPpl(n); setAt(null); }} />}{x.loungers > 0 && <Many label="Лежаки" sub={x.lounger_price > 0 ? `${money(x.lounger_price, c)} за кожен` : 'Безкоштовно'} v={beds} min={0} max={x.loungers} set={n => { setBeds(n); setAt(null); }} />}{!whole && lens.length > 1 && <div class="qm-c" role="group" aria-label="Скільки годин">{lens.map(z => <button type="button" class="chip" key={z} aria-pressed={m === z} onClick={() => { setM(z); setAt(null); }}>{dur(z)}</button>)}</div>}
    {days.length > 1 && <div class="qm-c" role="group" aria-label="День" style="margin-top:8px">{days.map(z => <button type="button" class="chip" key={z} aria-pressed={cur === z} onClick={() => { setDay(z); setAt(null); }}>{['Сьогодні', 'Завтра'].includes(relDay(z, d.today)) ? relDay(z, d.today) : dm(z)}</button>)}</div>}
    <div style="margin-top:16px">{s.busy ? <div style="display:flex;justify-content:center;padding:24px"><Spin /></div> : s.e ? <p class="note">{errVy(s.e)}</p> : list.length ? <div class="times">{list.map(z => <button type="button" key={z.at} aria-pressed={at === z.at} onClick={() => setAt(z.at)}>{whole ? 'Весь день' : time(z.local)}</button>)}</div> : <p class="note soft">{cur ? 'На цей день вільних годин немає. Оберіть інший день або менше годин.' : 'До вашого виїзду вільних годин немає.'}</p>}</div>
    {q && !q.ok && <p class="note warn" role="alert" style="margin-top:12px"><span>{q.err || errVy({ code: q.why })}</span></p>}{q?.ok && !q.sum ? <p class="sm dim" style="margin:12px 4px 0;line-height:20px">{x.guest_free ? 'Для вас безкоштовно.' : 'Входить у ваш пакет, доплачувати не треба.'}</p> : <><Lines q={q} c={c} />{q?.ok && <Pay />}</>}</Sheet>;
}
function Extend({ d, args, done, close }) {
  const [to, set] = useState(d.days[0].to), x = d.days.find(z => z.to === to) || d.days[0], q = useQuote(args, { kind: 'extend', to: x.to }), send = useAsk(d, args, done), c = d.currency;
  return <Sheet title="Продовжити проживання" sub={`Зараз виїзд ${dm(d.stay.to)}. Новий день виїзду:`} onClose={close} footer={<Btn class="grow" disabled={!q?.ok} busy={!q} onClick={async () => { if (await send({ kind: 'extend', to: x.to }, q.sum)) close(); }}>{q?.ok ? `Надіслати запит, ${money(q.sum, c)}` : 'Надіслати запит'}</Btn>}>
    <div class="qm-o" role="group" aria-label="До якого дня">{d.days.map(z => <button type="button" key={z.to} aria-pressed={z.to === x.to} onClick={() => set(z.to)}><i><Icon n="check" s={14} w={2.4} /></i><span class="grow"><b>{full(z.to)}</b><span class="sm dim">ще {nights(z.n)}</span></span><b>{money(z.sum, c)}</b></button>)}</div>
    {q && !q.ok && <p class="note warn" role="alert" style="margin-top:12px"><span>{q.err || errVy({ code: q.why })}</span></p>}{q?.lines?.length > 1 && <Lines q={q} c={c} />}
    <p class="sm dim" style="margin:12px 4px 0;line-height:20px">Заклад має підтвердити. До цього дати лишаються вільними для всіх, тож надішліть запит якнайшвидше. Оплата на місці.</p></Sheet>;
}
function Late({ d, args, done, close }) {
  const free = d.late.options.filter(z => z.free), [at, set] = useState(free[0].at), x = free.find(z => z.at === at) || free[0], send = useAsk(d, args, done), c = d.currency;
  return <Sheet title="Пізній виїзд" sub={`${full(d.stay.to)}. Зараз виїзд до ${d.late.from}`} onClose={close} footer={<Btn class="grow" onClick={async () => { if (await send({ kind: 'late', at: x.at }, x.sum)) close(); }}>Надіслати запит, {money(x.sum, c)}</Btn>}>
    <div class="qm-o" role="group" aria-label="До котрої години">{free.map(z => <button type="button" key={z.at} aria-pressed={z.at === x.at} onClick={() => set(z.at)}><i><Icon n="check" s={14} w={2.4} /></i><b class="grow">До {z.at}</b><b>{money(z.sum, c)}</b></button>)}</div>
    {free.length < d.late.options.length && <p class="sm dim" style="margin:12px 4px 0;line-height:20px">Пізніше не вийде: треба підготувати все до наступних гостей.</p>}<p class="sm dim" style="margin:12px 4px 0;line-height:20px">Заклад має підтвердити. Оплата на місці.</p></Sheet>;
}
const Item = ({ icon, tone, title, sub, right, ...p }) => <button type="button" class="qm-i" {...p}><span class="av" style={{ width: 44, height: 44, background: tone }}><Icon n={icon} s={21} /></span><span class="grow"><b>{title}</b>{sub && <span class="sm dim">{sub}</span>}</span>{right || <Icon n="next" s={20} />}</button>;

/** Зламалося чи чогось бракує: заклад одразу бачить це в «Що нового» */
function Snag({ args, close }) {
  const [t, set] = useState(''), send = async () => { try { await call('guest_snag', { ...args, p_text: t.trim() }); toast('Передали закладу. Вони вже бачать'); close(); } catch (e) { toast(errVy(e)); } };
  return <Sheet title="Щось не так" sub="Напишіть, і заклад одразу побачить" onClose={close} footer={<Btn class="grow" disabled={t.trim().length < 3} onClick={send}>Надіслати</Btn>}><div class="qm-c wrap" role="group" aria-label="Швидкий вибір">{['Немає води', 'Немає світла', 'Холодно', 'Не працює Wi-Fi', 'Потрібні рушники'].map(x => <button type="button" class="chip" key={x} aria-pressed={t === x} onClick={() => set(x)}>{x}</button>)}</div><div style="margin-top:12px"><Field as="textarea" rows={3} label="Що сталося" maxLength={300} value={t} onInput={set} /></div></Sheet>;
}
/** id, token: бронювання (token порожній, якщо гість увійшов у кабінет). changed: після замовлення сума бронювання вже інша. quiet: не показувати помилку */
export function StayMore({ id, token, changed, quiet }) {
  const args = { p_visit_id: id, ...(token ? { p_token: token } : {}) }, [d, set] = useState(null), [e, setE] = useState(null), [sheet, open] = useState(null), [all, setAll] = useState(false), live = useRef(true);
  const load = async () => { try { const r = await call('stay_more', args); if (live.current) { set(r); setE(null); } } catch (x) { if (live.current) setE(x); } };
  useEffect(() => { live.current = true; load(); const f = () => { if (!document.hidden) load(); }, t = setInterval(f, 45000); document.addEventListener('visibilitychange', f); return () => { live.current = false; clearInterval(t); document.removeEventListener('visibilitychange', f); }; }, [id, token]);
  const done = r => { if (r) { set(r); changed?.(r); } else load(); }, close = () => open(null), p = { d, args, done, close };
  if (!d) return e ? !quiet && <p class="note" style="margin-top:16px"><span>{errVy(e)}. <button type="button" class="lnk" onClick={load}>Спробувати ще</button></span></p> : <div style="margin-top:16px"><Skeleton h={72} n={3} /></div>;
  const c = d.currency, wait = k => d.asks.find(a => a.kind === k && a.state === 'new'), lateFree = d.late?.options.filter(z => z.free) || [], began = d.open && d.stay.local_start.slice(0, 10) <= d.today, canMore = d.open && (d.extend || d.late), goods = d.open ? d.addons.length + d.hours.length : 0, list = all ? d.asks : d.asks.slice(0, 3), drop = async a => { try { set(await call('more_cancel', { ...args, p_id: a.id })); toast('Запит скасовано'); } catch (x) { toast(errVy(x)); load(); } };
  if (!canMore && !goods && !d.asks.length && !began) return null;
  return <section class="qm" aria-label="Під час проживання">
    {d.asks.length > 0 && <><div class="sech"><h2 class="h2">Ваші запити</h2></div><div class="qm-a" aria-live="polite">{list.map(a => { const [t, x] = stateOf(a); return <div key={a.id} class={cx('qm-s', a.state)}><div class="row g8" style="justify-content:space-between;align-items:flex-start"><b style="overflow-wrap:anywhere">{a.title}</b>{a.sum > 0 && <b class="nw">{money(a.sum, c)}</b>}</div><p><i />{t}</p>{(a.note || x) && <span class="sm">{a.note ? `Відповідь закладу: ${a.note}` : x}</span>}{a.state === 'new' && ['extend', 'late'].includes(a.kind) && <button type="button" class="lnk" onClick={() => drop(a)}>Передумали? Скасувати запит</button>}</div>; })}</div>{d.asks.length > 3 && <button type="button" class="quiet" onClick={() => setAll(!all)}>{all ? 'Згорнути' : `Показати всі, ${d.asks.length}`}</button>}</>}
    {canMore && <div class="qm-2">
      {d.extend && <button type="button" style="--a:var(--lil)" disabled={!d.days.length || !!wait('extend')} onClick={() => open('extend')}><Icon n="calendar" s={26} /><span><b>Продовжити проживання</b><span class="sm">{wait('extend') ? 'Запит надіслано' : d.days.length ? `Вільно до ${dm(d.days[d.days.length - 1].to)}` : 'Наступна ніч уже зайнята'}</span></span></button>}
      {d.late && <button type="button" style="--a:var(--blu)" disabled={!lateFree.length || !!wait('late')} onClick={() => open('late')}><Icon n="clock" s={26} /><span><b>Пізній виїзд</b><span class="sm">{wait('late') ? 'Запит надіслано' : lateFree.length ? `До ${lateFree[lateFree.length - 1].at}, від ${money(lateFree[0].sum, c)}` : 'Цього дня не вийде'}</span></span></button>}
    </div>}
    {goods > 0 && <><div class="sech"><h2 class="h2">Замовити</h2></div><div class="qm-g">
      {d.hours.map((x, i) => <Item key={x.unit_id} icon={glyph(x.kind, 'hourglass')} tone={TONE[i % 3]} title={x.name} sub={d.pack_left?.unit_id === x.unit_id ? `${dur(d.pack_left.min)} уже входить у пакет` : rate(x, c)} id={d.pack_left?.unit_id === x.unit_id ? 'qm-left' : undefined} onClick={() => open({ hour: x })} />)}
      {d.addons.map((x, i) => <Item key={x.id} icon={glyph(x.icon, x.meal ? MEALS[x.meal][1] : 'plus')} tone={TONE[(i + d.hours.length) % 3]} title={x.name} sub={x.left > 0 ? money(x.price, c) + per(x) : x.packed ? 'Уже входить у ваш пакет' : 'Уже замовлено все, що є'} disabled={!x.left} onClick={() => open({ addon: x })} />)}</div></>}
    {sheet?.addon && (sheet.addon.meal ? <Meal x={sheet.addon} {...p} /> : <Addon x={sheet.addon} {...p} />)}{sheet?.hour && <Hour x={sheet.hour} {...p} />}{sheet === 'extend' && d.days.length > 0 && <Extend {...p} />}{sheet === 'late' && lateFree.length > 0 && <Late {...p} />}
    {began && <button type="button" class="quiet" style="display:flex;margin:16px auto 0" onClick={() => open('snag')}><Icon n="bell" s={18} />Щось не так</button>}{sheet === 'snag' && <Snag args={args} close={close} />}
  </section>;
}
