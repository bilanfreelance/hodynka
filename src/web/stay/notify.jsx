// «Повідомити, коли звільниться»: гість лишає пошту, лист прийде сам. Дати ні за ким не тримаємо: хто перший забронює, того й вони
import { useRef, useState } from 'preact/hooks';
import { Btn, Icon, Sheet, cx } from '../../shared/ui.jsx';
import { EN } from '../lang.js'; import { BASE, EMBED, call, mailErr, outside, span } from '../lib.js'; import { Field2, Mark } from '../parts.jsx';
import { Count, errStay } from './kit.jsx'; import { RangeCal } from './calendar.jsx';

const FREE = { day: () => ({ free: true, min: 1 }), month: () => ({ by: {} }), retry() {} };
/** u = null: підійде будь-яке житло. from, to: уже обрані дати або порожньо, тоді спитаємо тут */
export function TellMe({ biz, u, from, to, guests, today, last, f, setF, pick, soft }) {
  const [open, set] = useState(false);
  return <>{soft ? <button type="button" class="quiet tme-s" aria-haspopup="dialog" onClick={() => set(true)}><Icon n="bell" s={18} />Повідомити, коли дати звільняться</button> : <Btn kind="sec" class="m full tme-b" aria-haspopup="dialog" onClick={() => set(true)}><Icon n="bell" s={20} />Повідомити, коли звільниться</Btn>}
    {open && <TellSheet {...{ biz, u, from, to, guests, today, last, f, setF, pick }} onClose={() => set(false)} />}</>;
}
function TellSheet({ biz, u, from, to, guests, today, last, f, setF, pick, onClose }) {
  const [d, setD] = useState({ from, to }), [n, setN] = useState(guests || 2), [agree, setAgree] = useState(false), [tried, setTried] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null), trap = useRef(), ask = !(from && to), e1 = mailErr(f.email), what = u ? u.name : 'Будь-яке житло';
  const send = async () => {
    if (busy) return; if (!d.to) return setErr('Оберіть дати заселення й виселення.'); if (e1 || !agree) return setTried(true); if (trap.current?.checked) return setErr('Не вдалося зберегти. Зателефонуйте, будь ласка, у заклад.');
    setBusy(true); setErr('');
    try { setDone(await call('join_stay_wait', { p_business_id: biz.id, p: { unit_id: u?.id || null, from: d.from, to: d.to, guests: n, email: f.email.trim().toLowerCase(), ...(f.name.trim() && { name: f.name.trim() }), ...(EN && { lang: 'en' }) } })); } catch (e) { setErr((e.code === 'BAD_INPUT' && /email/.test(e.detail) ? 'Перевірте адресу пошти' : errStay(e)) + '.'); }
    setBusy(false);
  };
  if (done) return <Sheet title={done.free ? 'Уже вільно' : 'Готово, ми вам напишемо'} onClose={onClose} footer={<Btn class="full" onClick={() => { onClose(); done.free && pick?.(d.from, d.to); }}>{done.free && pick ? 'Обрати ці дати' : 'Зрозуміло'}</Btn>}>
    <p class="p">{done.free ? `${what}, ${span(d.from, d.to)}: ці дати вільні, чекати не треба. Можна бронювати просто зараз.` : <>Щойно звільниться, надішлемо лист на <b style="overflow-wrap:anywhere">{f.email.trim().toLowerCase()}</b>. {what}, {span(d.from, d.to)}. Дати не притримуємо: дістануться тому, хто забронює першим.</>}</p></Sheet>;
  return <Sheet title="Повідомити, коли звільниться" sub={ask ? what : `${what}, ${span(from, to)}`} onClose={onClose} footer={<div style="flex:1">{err && <p class="err" role="alert" style="padding:0 4px 10px;text-align:center">{err}</p>}<Btn class="full" style="width:100%" disabled={busy} onClick={send}>{busy ? 'Зберігаємо' : 'Повідомити мене'}</Btn></div>}>
    <div class="tme">{ask && <RangeCal one days={FREE} from={d.from} to={d.to} set={(a, b) => { setErr(''); setD({ from: a, to: b }); }} today={today} last={last} cur={biz.currency} />}
      {ask && d.from && <p class="t2" style="margin:4px 4px 12px">{d.to ? span(d.from, d.to) : 'Тепер день виселення'}</p>}
      {!u && <Count icon="users" label="Скільки вас" value={n} min={1} max={50} set={setN} />}
      <div class="form"><Field2 id="tl-mail" icon={<Mark n="mail" ok={!e1} a="var(--lem)" />} label="Електронна пошта" type="email" inputMode="email" autoComplete="email" placeholder="Сюди прийде лист" value={f.email} onInput={v => { setErr(''); setF(x => ({ ...x, email: v })); }} error={tried && e1} /></div>
      <p class="sm dim" style="padding:10px 4px 12px">Напишемо один раз, коли дати звільняться. Дістануться вони тому, хто забронює першим.</p>
      <label class={cx('ok', tried && !agree && 'bad')}><input type="checkbox" checked={agree} onChange={e => setAgree(e.currentTarget.checked)} /><i><Icon n="check" s={18} w={2.2} /></i><span>Погоджуюся з обробкою моїх даних. <a class="lnk" href={EMBED ? BASE + '#privacy' : '#privacy'} {...(EMBED ? outside : {})}>Докладніше</a></span></label>
      {tried && !agree && <p class="err" role="alert" style="padding:0 4px 0 42px">Поставте позначку: без згоди ми не можемо зберегти пошту</p>}
      <input ref={trap} type="checkbox" name="confirm_all" tabIndex={-1} aria-hidden="true" style="position:absolute;left:-9999px;opacity:0" /></div></Sheet>;
}
