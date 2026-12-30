// Передоплата онлайн
import './pay.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { store } from '../../shared/api.js'; import { money } from '../../shared/dates.js'; import { Btn, Empty, Icon, Skeleton, Spin, toast } from '../../shared/ui.jsx';
import { BASE, EMBED, call, errVy, outside, visitUrl } from '../lib.js';

const MARK = 'hdk.pay', FRESH = 9e5, mark = id => { const m = store.get(MARK); return m?.id === id && Date.now() - m.at < FRESH ? m : null; };
/** parts: ціни окремих будиночків в одному бронюванні, частку кожного база округлює сама */
export const prepaySum = (biz, total, parts) => parts?.length > 1 ? parts.reduce((s, x) => s + prepaySum(biz, x), 0) : biz?.prepay_percent && biz.currency === 'UAH' && total > 0 ? Math.min(total, Math.ceil(total * biz.prepay_percent / 100)) : 0;
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Перед кнопкою «Записатися»: скільки треба сплатити зараз. biz.prepay_percent */
export const PayNote = ({ biz, total, parts, stay }) => { const now = prepaySum(biz, total, parts), rest = total - now; return now > 0 && <div class="note" style="margin-top:12px"><Icon n="card" s={20} /><span>Щоб підтвердити {stay ? 'бронювання' : 'запис'}, треба сплатити {money(now)} онлайн.{rest > 0 && ` Решту ${money(rest)} на місці.`}<span class="pay-s">На оплату буде 20 хвилин, {stay ? 'ці дати' : 'цей час'} ми потримаємо за вами. Якщо плани зміняться, про повернення грошей домовляйтеся із закладом.</span></span></div>; };

/** Стан оплати: s = відповідь prepay_state, left = секунд до кінця. Питаємо рідко, а після повернення з оплати частіше */
export function usePay(v, token, changed) {
  const [s, set] = useState(null), [e, setE] = useState(null), [, tick] = useState(0), r = useRef({}).current, id = v?.visit_id, on = !!v && (!!v.pay_until || v.status === 'cancelled');
  r.changed = changed; r.hold = !!v?.pay_until;
  const ask = async () => {
    if (r.busy) return; r.busy = true;
    try { const x = await call('prepay_state', { p_visit_id: id, ...(token ? { p_token: token } : {}) }); if (r.dead) return; setE(null); r.s = x; set({ ...x, end: x.left_s == null ? 0 : Date.now() + x.left_s * 1000 }); if (!!x.pay_until !== r.hold || (x.status === 'cancelled') !== (r.status === 'cancelled')) r.changed(x); }
    catch (x) { if (!r.dead) setE(x); } finally { r.busy = false; }
  };
  r.status = v?.status;
  useEffect(() => {
    if (!on) return; r.dead = false; let t, last = 0;
    const step = () => { const now = Date.now(), m = mark(id), left = r.s?.left_s, late = left != null && r.end && now > r.end; if (document.hidden) return; tick(x => x + 1);
      const every = !r.hold ? (m && ['expired', 'none'].includes(r.s?.state) ? 6000 : Infinity) : m || late ? 3000 : 15000; if (now - last >= every || !last) { last = now; ask(); } };
    const back = () => { if (!document.hidden) { last = 0; step(); } }; t = setInterval(step, 1000); step();
    document.addEventListener('visibilitychange', back); window.addEventListener('pageshow', back);
    return () => { r.dead = true; clearInterval(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', back); };
  }, [id, on, !!v?.pay_until, v?.status]);
  r.end = s?.end; return { s: s && s.visit_id === id ? s : null, e, ask, left: s?.end ? Math.max(0, Math.ceil((s.end - Date.now()) / 1000)) : 0 };
}

/** На сторінці запису, поки v.pay_until не null: сплатити, скільки часу лишилося */
export function PayGate({ v, token, pay, drop }) {
  const { s, e, left, ask } = pay, [sure, setSure] = useState(false), m = mark(v.visit_id), back = m?.back ? Date.now() - m.back : Infinity;
  if (!v.pay_until) return null;
  if (!s) return e ? <section class="pay"><p class="t1">Не вдалося перевірити оплату</p><p class="p pay-d">{errVy(e)}</p><Btn class="dark m full" onClick={ask}>Спробувати ще</Btn></section> : <Skeleton h={220} n={1} />;
  if (!s.pay_until) return null;
  const go = async () => {
    try {
      const f = await call('prepay_form', { p_visit_id: v.visit_id, ...(token ? { p_token: token } : {}) }); if (f.free) return ask();
      store.set(MARK, { id: v.visit_id, at: Date.now() });
      const el = document.createElement('form'); el.method = 'post'; el.action = f.url; el.acceptCharset = 'utf-8'; el.hidden = true;
      Object.entries(f.fields).forEach(([name, value]) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = name; i.value = value; el.append(i); }); document.body.append(el); el.submit(); el.remove();
      await new Promise(r => setTimeout(r, 4000));                                   // поки відкривається сторінка оплати, другий раз не натиснути
    } catch (x) { toast(errVy(x)); ask(); }
  };
  const over = left <= 0, rest = (s.all ?? s.total) - s.amount, check = s.state === 'wait' && (back < 9e4 || over && m), T = ({ children }) => <h2 class="h2" role="status">{children}</h2>;
  const btn = again => !over && (EMBED && token ? <a class="btn pri full" href={visitUrl(v.visit_id, token)} {...outside}>Сплатити {money(s.amount)}<Icon n="arrow" s={18} /></a> : <Btn class="full" kind={again ? 'sec' : 'pri'} onClick={go}>{again ? 'Сплатити ще раз' : `Сплатити ${money(s.amount)}`}</Btn>);
  return <section class="pay in" aria-label="Оплата">
    {s.state === 'pending' ? <><T>Банк перевіряє оплату</T><p class="p pay-d">Час тримаємо за вами. Нічого робити не треба, сторінка оновиться сама. Не платіть удруге.</p><div class="pay-w"><Spin s={44} /></div></>
      : check ? <><T>Перевіряємо оплату</T><p class="p pay-d">{back < 2e4 || over ? 'Зазвичай це кілька секунд. Не платіть удруге.' : 'Відповідь ще в дорозі. Якщо гроші списано, просто зачекайте. Якщо ви не завершили оплату, спробуйте ще раз.'}</p><div class="pay-w"><Spin s={44} /></div>{back >= 2e4 && btn(true)}</>
      : over ? <><T>Час на оплату минув</T><p class="p pay-d">Зараз оновимо сторінку.</p><div class="pay-w"><Spin s={44} /></div></>
      : <><div class="row" style="justify-content:space-between;gap:12px"><T>{money(s.amount)}</T><span class="pay-t" role="timer" aria-label={`Лишилося ${Math.ceil(left / 60)} хв`}><Icon n="clock" s={18} />{clock(left)}</span></div>
        {s.state === 'declined' && <p class="pay-x" role="alert">{s.no_page ? 'Сторінка оплати не відкрилася. Спробуйте ще раз за хвилину.' : 'Оплата не пройшла. Спробуйте ще раз або візьміть іншу картку.'}</p>}
        <p class="p pay-d">Сплатіть, щоб підтвердити {v.stay ? 'бронювання' : 'запис'}. {rest > 0 ? `Решту ${money(rest).replace(/ /g, '\u00a0')} сплатите на місці. ` : ''}{v.stay ? 'Поки йде час, ваші дати ніхто не займе.' : 'Поки йде час, його ніхто не займе.'}</p>{btn()}
        <p class="xs pay-n"><Icon n="lock" s={14} />Оплата на захищеній сторінці {s.via === 'mono' ? 'monobank' : 'WayForPay'}</p></>}
    {!over && s.state !== 'pending' && !check && !EMBED && drop && (sure ? <div role="alertdialog" aria-label={v.stay ? 'Не бронювати?' : 'Не записуватися?'} class="in" style="margin-top:12px"><p class="p" style="margin-bottom:10px">{v.stay ? 'Не бронювати? Дати одразу стануть вільними для інших.' : 'Не записуватися? Час одразу стане вільним для інших.'}</p><div class="two"><Btn kind="sec" class="m" onClick={() => setSure(false)}>Залишити</Btn><Btn class="m kill" onClick={drop}>Не записуватися</Btn></div></div>
      : <button type="button" class="quiet" style="display:flex;margin:4px auto -8px" onClick={() => setSure(true)}>Передумали? {v.stay ? 'Звільнити дати' : 'Звільнити час'}</button>)}
  </section>;
}

/** Рядок у деталях запису замість «оплата на місці» */
export const payLine = v => { const p = Math.min(v.prepaid || 0, v.total); return v.pay_until ? 'передоплата онлайн' : p > 0 ? (p < v.total ? `${money(p)} сплачено, на місці ${money(v.total - p)}` : 'сплачено онлайн') : 'оплата на місці'; };
/** Скасований запис: час на оплату минув або гроші треба повернути */
export const PayGone = ({ s, phone }) => {
  const [t, x] = { expired: ['Оплата не надійшла вчасно', 'Ми тримали цей час, поки чекали на оплату, а тепер звільнили його. Нічого страшного: оберіть зручний час ще раз. Якщо гроші вже списано, запис повернеться сам, коли оплата дійде, а як час уже зайнято, гроші поверне заклад.'], gone_paid: [`Ви сплатили онлайн ${s && money(s.prepaid || s.amount)}`, 'Гроші отримав заклад, тож про повернення домовтеся з ним.'], returned: ['Передоплату повернуто', 'Заклад позначив, що повернув вам гроші.'] }[s?.state] || [];
  return t ? <section class="pay in" role="status"><h2 class="t1">{t}</h2><p class="p pay-d" style="margin-bottom:0">{x}</p>{s.state === 'gone_paid' && phone && <a class="btn sec m full" style="margin-top:14px" href={'tel:' + phone}><Icon n="phone" s={20} />Зателефонувати в заклад</a>}</section> : null;
};
/** WayForPay повернув клієнта в браузер, де посилання на запис немає */
export const PayBack = () => <div class="lay" style="justify-content:center"><Empty icon="card" title="Дякуємо!" text="Якщо оплата пройшла, запис уже підтверджено. Щоб побачити його, відкрийте сторінку там, де записувалися, або посилання з листа."><a class="btn sec" href={BASE + '#me'}>Мої записи</a></Empty></div>;
