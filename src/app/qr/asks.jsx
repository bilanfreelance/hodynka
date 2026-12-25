// Запити гостей, які зараз живуть: послуги, сауна, продовження, пізній виїзд. Дати й гроші перевіряє база в мить відповіді (ask_answer).
import './qr.css'; import { useState } from 'preact/hooks';
import { useApp } from '../store.jsx'; import { Screen } from '../frame.jsx'; import { Btn, Empty, Field, Icon, Round, Sheet, Skeleton, cx, toast, useLoad } from '../../shared/ui.jsx';
import { cnt, dm, money, relDay, time } from '../../shared/dates.js'; import { Fail, rpc, say, withCfg } from '../biz/lib.jsx';
const LOOK = { extend: ['calendar', 'var(--lil)', 'Продовжити проживання'], late: ['clock', 'var(--blu)', 'Пізній виїзд'], addon: ['plus', 'var(--lem)', 'Послуга'], hour: ['hourglass', 'var(--lem)', 'Додаткові години'] };
const big = k => k === 'extend' || k === 'late', WHY = { DATES_TAKEN: 'Дати вже зайняв інший гість', SLOT_TAKEN: 'Час уже зайнято', OVER: 'Проживання завершилося', CHANGED: 'Бронювання або ціна змінилися' };
const word = a => a.state === 'new' ? null : a.state === 'gone' ? WHY[a.why] || 'Цей час уже недоступний' : a.state === 'yes' ? big(a.kind) ? 'Підтверджено' : 'Виконано' : big(a.kind) ? 'Відмовлено' : 'Скасовано';
const told = a => ({ mail: 'Гість отримає лист.', telegram: 'Гість отримає відповідь у Telegram.' })[a.reach] || 'Гість побачить відповідь на своїй сторінці. Листа не буде, бо пошти немає, тож краще ще й подзвони.';
const when = (s, today) => { const r = relDay(s.slice(0, 10), today); return `${['Сьогодні', 'Учора'].includes(r) ? r.toLowerCase() : dm(s)} о ${time(s)}`; };

function Refuse({ a, send, onClose }) {
  const [t, set] = useState(''), o = big(a.kind);
  return <Sheet title={o ? 'Відмовити гостю?' : 'Скасувати замовлення?'} sub={a.title} onClose={onClose} footer={<><Btn kind="sec" class="grow" onClick={onClose}>Назад</Btn><Btn kind="sec" class="grow red" onClick={() => send(false, t.trim())}>{o ? 'Відмовити' : 'Скасувати'}</Btn></>}>
    <Field label="Пояснення для гостя" as="textarea" rows={3} maxLength={300} value={t} placeholder="Необовʼязково" onInput={set} /><p class="sm dim" style="margin:12px 4px 0;line-height:20px">{!o && a.sum > 0 && `З бронювання зникне ${money(a.sum, a.currency)}. `}{told(a)}</p></Sheet>;
}
/** full: з імʼям і місцем (загальний список); на екрані бронювання вони вже є */
export function Ask({ a, full, done }) {
  const { today, go } = useApp(), [no, setNo] = useState(false), [icon, tone, name] = LOOK[a.kind], st = word(a), o = big(a.kind), Top = full ? 'button' : 'div';
  const send = async (yes, note) => { try { const r = await rpc('ask_answer', { p_id: a.id, p_yes: yes, ...(note ? { p_note: note } : {}) }); setNo(false); toast(!r.ok ? `Підтвердити не вдалося. ${WHY[r.why] || 'Цей час уже недоступний'}` : yes ? o ? 'Підтверджено. Доплату додано до бронювання' : 'Позначено: виконано' : o ? 'Гостю відмовлено' : 'Замовлення скасовано'); done(); } catch (e) { say(e); if (e.code !== 'VISIT_PAID' && e.code !== 'OFFLINE') done(); } };
  return <article class={cx('ak', st && 'old')} aria-label={`${name}: ${a.title}`}><Top class="ak-h" {...(full && { type: 'button', 'aria-label': `Відкрити бронювання: ${a.unit}, ${a.client_name}`, onClick: () => go('visit', { id: a.visit_id }) })}><span class="av" style={{ width: 44, height: 44, background: st ? 'var(--mut)' : tone, color: st ? 'var(--ink)' : undefined }}><Icon n={icon} s={21} /></span><span class="grow"><span class="sm dim" style="display:block">{full ? `${a.unit}, ${a.client_name}` : name}</span><span class="t2" style="display:block;overflow-wrap:anywhere">{a.title.replace(/(\d)–(\d)/g, "$1\u2060–\u2060$2")}</span></span>{a.sum > 0 && <b>+{money(a.sum, a.currency)}</b>}</Top>
    {a.lines.length > 1 && !st && <div class="ak-l">{a.lines.map((l, i) => <div key={i}><span>{l.t}{l.n > 1 && l.price != null && ` ${l.n} × ${money(l.price, a.currency)}`}</span><span>{l.sum < 0 && '−'}{money(Math.abs(l.sum), a.currency)}</span></div>)}</div>}
    <p class="sm dim ak-w">{st ? <><Icon n={a.state === 'yes' ? 'check' : 'x'} s={16} w={2.2} /><b>{st}{a.answered && ","}</b>{a.answered && when(a.answered, today)}</> : `Надіслано ${when(a.at, today)}${a.via === 'qr' ? ', через QR-код' : ''}`}{a.note && <span style="display:block;width:100%">Твоя відповідь: {a.note}</span>}</p>
    {!st && <div class="ak-b"><Btn size="s" onClick={() => send(true)}>{o ? 'Підтвердити' : 'Виконано'}</Btn><Btn size="s" kind="sec" onClick={() => setNo(true)}>{o ? 'Відмовити' : 'Скасувати'}</Btn>{full && a.phone && <Round icon="phone" label={`Подзвонити: ${a.client_name}`} href={'tel:' + a.phone} />}</div>}
    {no && <Refuse a={a} send={send} onClose={() => setNo(false)} />}</article>;
}
export const Asks = withCfg('Запити гостей', ({ a }) => {
  const [d, e, reload] = useLoad(() => rpc('app_asks', { p_business_id: a.biz.id }), [a.biz.id, a.rev]), done = () => { reload(); a.touch(); }, live = (d || []).filter(x => x.state === 'new'), dead = (d || []).filter(x => x.state !== 'new');
  return <Screen title="Запити гостей" back class="ln">{!d ? e ? <Fail e={e} retry={reload} /> : <Skeleton h={150} n={3} /> : !d.length ? <Empty icon="bell" title="Нових запитів немає" text="Тут зʼявляться замовлення гостей, прохання продовжити проживання або виїхати пізніше." />
    : <div class="ak-g">{live.map(x => <Ask key={x.id} a={x} full done={done} />)}{dead.map(x => <Ask key={x.id} a={x} full done={done} />)}</div>}</Screen>;
}, { can: a => a.isDesk });

/** «Сьогодні»: скільки гостей чекає на відповідь */
export const AskHint = () => { const a = useApp(); return a.isDesk && a.cfg?.business.units?.length > 0 ? <Hint a={a} /> : null; };
function Hint({ a }) {
  const [d] = useLoad(() => rpc('app_asks', { p_business_id: a.cfg.business.id }).catch(() => null), [a.cfg.business.id, a.rev]), l = (d || []).filter(x => x.state === 'new'), x = l.find(y => big(y.kind)) || l[0];
  return x ? <button type="button" class="ak-t" onClick={() => a.go('asks')}><span class="av"><Icon n="bell" s={21} /></span><span class="grow"><b>{cnt(l.length, 'запит', 'запити', 'запитів')} від гостей</b><span class="sm cut">{x.unit}: {big(x.kind) ? `${LOOK[x.kind][2].toLowerCase()}, ${x.title[0].toLowerCase()}${x.title.slice(1)}` : x.title}</span></span><Icon n="next" s={18} /></button> : null;
}
/** На екрані бронювання */
export function VisitAsks({ v, run }) {
  const a = useApp(), on = !!v.stay && a.isDesk, [d, , reload] = useLoad(() => on ? rpc('app_asks', { p_business_id: a.biz.id, p_visit_id: v.visit_id }).catch(() => null) : Promise.resolve(null), [v.visit_id, on, a.rev]), [all, setAll] = useState(false);
  if (!d?.length) return null; const l = [...d].sort((x, y) => (y.state === 'new') - (x.state === 'new')), n = Math.max(2, d.filter(x => x.state === 'new').length);
  return <section aria-label="Запити гостя" class="col g8"><h2 class="t1" style={`margin:12px 4px 2px${a.wide ? "" : ";color:var(--ti)"}`}>Запити гостя</h2>{(all ? l : l.slice(0, n)).map(x => <Ask key={x.id} a={x} done={() => { reload(); a.touch(); }} />)}{l.length > n && <button type="button" class="b-lnk" style={`text-align:left${a.wide ? "" : ";color:var(--ti)"}`} onClick={() => setAll(!all)}>{all ? 'Згорнути' : `Показати ще ${l.length - n}`}</button>}</section>;
}
