// Під час проживання: замовити послугу чи сауну, продовжити, виїхати пізніше. Одне й те саме за QR і на сторінці бронювання.
import './qr.css'; import { useEffect, useRef, useState } from 'preact/hooks';
import { uid } from '../../shared/api.js'; import { Btn, Field, Icon, Round, Sheet, Skeleton, Spin, cx, toast } from '../../shared/ui.jsx'; import { ICONS } from '../../shared/icons.js';
import { cnt, dm, dur, full, money, relDay, time } from '../../shared/dates.js'; import { call, errVy, useSlots } from '../lib.js';

export const glyph = (n, or = 'plus') => ICONS[n] ? n : or;
const newKey = () => uid().slice(0, 32);
const nights = n => cnt(n, 'ніч', 'ночі', 'ночей');
const STATE = {
  extend: { new: ['Чекаємо на відповідь', 'Дати поки не тримаємо за вами. Щойно заклад підтвердить, вони ваші.'], yes: ['Підтверджено', 'Проживання продовжено, доплата вже в бронюванні.'], no: ['Не вийде', 'Ваше бронювання лишилося без змін.'], gone: ['Уже зайнято', 'Поки чекали на відповідь, ці дати забронювали. Ваше бронювання без змін.'] },
  late: { new: ['Чекаємо на відповідь', 'Поки заклад не підтвердив, діє звичайний час виселення.'], yes: ['Підтверджено', 'Можна не поспішати, доплата вже в бронюванні.'], no: ['Не вийде', 'Час виселення лишився той самий.'], gone: ['Уже не вийде', 'Поки чекали на відповідь, час зайняли. Час виселення той самий.'] },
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

function Extend({ d, args, done, close }) {
  const [to, set] = useState(d.days[0].to), x = d.days.find(z => z.to === to) || d.days[0], q = useQuote(args, { kind: 'extend', to: x.to }), send = useAsk(d, args, done), c = d.currency;
  return <Sheet title="Продовжити проживання" sub={`Зараз виселення ${dm(d.stay.to)}. Новий день виселення:`} onClose={close} footer={<Btn class="grow" disabled={!q?.ok} busy={!q} onClick={async () => { if (await send({ kind: 'extend', to: x.to }, q.sum)) close(); }}>{q?.ok ? `Надіслати запит, ${money(q.sum, c)}` : 'Надіслати запит'}</Btn>}>
    <div class="qm-o" role="group" aria-label="До якого дня">{d.days.map(z => <button type="button" key={z.to} aria-pressed={z.to === x.to} onClick={() => set(z.to)}><i><Icon n="check" s={14} w={2.4} /></i><span class="grow"><b>{full(z.to)}</b><span class="sm dim">ще {nights(z.n)}</span></span><b>{money(z.sum, c)}</b></button>)}</div>
    {q && !q.ok && <p class="note warn" role="alert" style="margin-top:12px"><span>{q.err || errVy({ code: q.why })}</span></p>}{q?.lines?.length > 1 && <Lines q={q} c={c} />}
    <p class="sm dim" style="margin:12px 4px 0;line-height:20px">Заклад має підтвердити. До цього дати лишаються вільними для всіх, тож надішліть запит якнайшвидше. Оплата на місці.</p></Sheet>;
}
function Late({ d, args, done, close }) {
  const free = d.late.options.filter(z => z.free), [at, set] = useState(free[0].at), x = free.find(z => z.at === at) || free[0], send = useAsk(d, args, done), c = d.currency;
  return <Sheet title="Пізнє виселення" sub={`${full(d.stay.to)}. Зараз виселення до ${d.late.from}`} onClose={close} footer={<Btn class="grow" onClick={async () => { if (await send({ kind: 'late', at: x.at }, x.sum)) close(); }}>Надіслати запит, {money(x.sum, c)}</Btn>}>
    <div class="qm-o" role="group" aria-label="До котрої години">{free.map(z => <button type="button" key={z.at} aria-pressed={z.at === x.at} onClick={() => set(z.at)}><i><Icon n="check" s={14} w={2.4} /></i><b class="grow">До {z.at}</b><b>{money(z.sum, c)}</b></button>)}</div>
    {free.length < d.late.options.length && <p class="sm dim" style="margin:12px 4px 0;line-height:20px">Пізніше не вийде: треба підготувати все до наступних гостей.</p>}<p class="sm dim" style="margin:12px 4px 0;line-height:20px">Заклад має підтвердити. Оплата на місці.</p></Sheet>;
}
/** Зламалося чи чогось бракує: заклад одразу бачить це в «Що нового» */
function Snag({ args, close }) {
  const [t, set] = useState(''), send = async () => { try { await call('guest_snag', { ...args, p_text: t.trim() }); toast('Передали закладу. Вони вже бачать'); close(); } catch (e) { toast(errVy(e)); } };
  return <Sheet title="Щось не так" sub="Напишіть, і заклад одразу побачить" onClose={close} footer={<Btn class="grow" disabled={t.trim().length < 3} onClick={send}>Надіслати</Btn>}><div class="qm-c wrap" role="group" aria-label="Швидкий вибір">{['Немає води', 'Немає світла', 'Холодно', 'Не працює Wi-Fi', 'Потрібні рушники'].map(x => <button type="button" class="chip" key={x} aria-pressed={t === x} onClick={() => set(x)}>{x}</button>)}</div><div style="margin-top:12px"><Field as="textarea" rows={3} label="Що сталося" maxLength={300} value={t} onInput={set} /></div></Sheet>;
}
/** id, token: бронювання (token порожній, якщо гість увійшов у кабінет). changed: після замовлення сума бронювання вже інша. quiet: не показувати помилку */
export function StayMore({ id, token, changed, quiet, biz, Goods }) {
  const args = { p_visit_id: id, ...(token ? { p_token: token } : {}) }, [d, set] = useState(null), [e, setE] = useState(null), [sheet, open] = useState(null), [all, setAll] = useState(false), live = useRef(true);
  const load = async () => { try { const r = await call('stay_more', args); if (live.current) { set(r); setE(null); } } catch (x) { if (live.current) setE(x); } };
  useEffect(() => { live.current = true; load(); const f = () => { if (!document.hidden) load(); }, t = setInterval(f, 45000); document.addEventListener('visibilitychange', f); return () => { live.current = false; clearInterval(t); document.removeEventListener('visibilitychange', f); }; }, [id, token]);
  const done = r => { if (r) { set(r); changed?.(r); } else load(); }, close = () => open(null), p = { d, args, done, close };
  if (!d) return e ? !quiet && <p class="note" style="margin-top:16px"><span>{errVy(e)}. <button type="button" class="lnk" onClick={load}>Спробувати ще</button></span></p> : <div style="margin-top:16px"><Skeleton h={72} n={3} /></div>;
  const c = d.currency, wait = k => d.asks.find(a => a.kind === k && a.state === 'new'), lateFree = d.late?.options.filter(z => z.free) || [], began = d.open && d.stay.local_start.slice(0, 10) <= d.today, canMore = d.open && (d.extend || d.late), goods = d.open ? d.addons.length + d.hours.length : 0, list = all ? d.asks : d.asks.slice(0, 3), drop = async a => { try { set(await call('more_cancel', { ...args, p_id: a.id })); toast('Запит скасовано'); } catch (x) { toast(errVy(x)); load(); } };
  if (!canMore && !goods && !d.asks.length && !began) return null;
  return <section class="qm" aria-label="Під час проживання">
    {goods > 0 && biz && Goods && <Goods {...{ d, biz, args, done }} />}
    {d.asks.length > 0 && <><div class="sech"><h2 class="h2">Ваші запити</h2></div><div class="qm-a" aria-live="polite">{list.map(a => { const [t, x] = stateOf(a); return <div key={a.id} class={cx('qm-s', a.state)}><div class="row g8" style="justify-content:space-between;align-items:flex-start"><b style="overflow-wrap:anywhere">{a.title}</b>{a.sum > 0 && <b class="nw">{money(a.sum, c)}</b>}</div><p><i />{t}</p>{(a.note || x) && <span class="sm">{a.note ? `Відповідь закладу: ${a.note}` : x}</span>}{a.state === 'new' && ['extend', 'late'].includes(a.kind) && <button type="button" class="lnk" onClick={() => drop(a)}>Передумали? Скасувати запит</button>}</div>; })}</div>{d.asks.length > 3 && <button type="button" class="quiet" onClick={() => setAll(!all)}>{all ? 'Згорнути' : `Показати всі, ${d.asks.length}`}</button>}</>}
    {canMore && <div class="qm-2">
      {d.extend && <button type="button" style="--a:var(--lil)" disabled={!d.days.length || !!wait('extend')} onClick={() => open('extend')}><Icon n="calendar" s={26} /><span><b>Продовжити проживання</b><span class="sm">{wait('extend') ? 'Запит надіслано' : d.days.length ? `Вільно до ${dm(d.days[d.days.length - 1].to)}` : 'Наступна ніч уже зайнята'}</span></span></button>}
      {d.late && <button type="button" style="--a:var(--blu)" disabled={!lateFree.length || !!wait('late')} onClick={() => open('late')}><Icon n="clock" s={26} /><span><b>Пізнє виселення</b><span class="sm">{wait('late') ? 'Запит надіслано' : lateFree.length ? `До ${lateFree[lateFree.length - 1].at}, від ${money(lateFree[0].sum, c)}` : 'Цього дня не вийде'}</span></span></button>}
    </div>}
    {sheet === 'extend' && d.days.length > 0 && <Extend {...p} />}{sheet === 'late' && lateFree.length > 0 && <Late {...p} />}
    {began && <button type="button" class="quiet" style="display:flex;margin:16px auto 0" onClick={() => open('snag')}><Icon n="bell" s={18} />Щось не так</button>}{sheet === 'snag' && <Snag args={args} close={close} />}
  </section>;
}
