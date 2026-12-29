// Знижка й сертифікат на екрані запису. v.discount, v.covered, v.passes {rate, uses, fit, no}, v.client_discount
import { useState } from 'preact/hooks';
import { rpc } from '../../shared/api.js'; import { money } from '../../shared/dates.js'; import { Btn, Field, Icon, Round, Segmented, Sheet } from '../../shared/ui.jsx'; import { useApp } from '../store.jsx'; import { digits } from '../biz/lib.jsx'; import { got, say, toPay } from '../day/util.jsx';
import { day } from './shared.jsx';
export function VisitMoney({ v, run }) {
  const { isDesk, today, touch, toast } = useApp(), [sheet, open] = useState(), id = v.visit_id, m = n => money(n, v.currency), P = v.passes || {}, uses = P.uses || [], full = v.total + (v.discount || 0) + (v.covered || 0), due = toPay(v), any = v.discount > 0 || v.covered > 0;
  if (v.status === 'cancelled' || !full) return null;
  const cash = v.paid && got(v) > (v.prepaid || 0), can = isDesk && !cash && !v.pay_until && v.status !== 'waitlisted', fit = can ? P.fit || [] : [], no = can && !any && !fit.length ? P.no || [] : [];
  if (!any && !can && !(isDesk && cash && P.fit?.length)) return null;
  const act = (fn, a, ok) => run(() => rpc(fn, { p_visit_id: id, ...a }), ok), left = p => p.kind === 'visits' ? `лишиться ${p.left}` : `лишиться ${m(p.left)}`;
  const line = (t, sub, sum, undo, name, k) => <div class="ps-ln" key={k}><span class="grow"><span style="display:block">{t}</span>{sub && <span class="sm dim cut" style="display:block">{sub}</span>}</span><span class="t2" style="white-space:nowrap">−{m(sum).replace(/^-/, '')}</span>{can && <Round icon="x" s={16} label={name} class="ps-x" onClick={undo} />}</div>;
  return <section class="card" style="border-radius:20px;padding:16px" aria-label="Знижка й сертифікат"><h2 class="sm dim">Знижка й сертифікат</h2>
    {any && <div class="ps-lns" aria-live="polite"><div class="ps-ln"><span class="grow">Повна вартість</span><span class="t2">{m(full)}</span></div>
      {v.discount > 0 && line(`Знижка${P.rate ? ` ${P.rate}%` : ''}`, null, v.discount, () => act('set_visit_discount', {}, 'Знижку прибрано'), 'Прибрати знижку', 'd')}
      {uses.length ? uses.map(u => line(u.kind === 'visits' ? 'Абонемент' : 'Сертифікат', `${u.service ? u.service + ', ' : u.kind === 'visits' ? u.name + ', ' : ''}лишилося ${u.kind === 'visits' ? u.left : m(u.left)}`, u.amount, () => act('return_pass', { p_use_id: u.id }, u.kind === 'visits' ? 'Візит повернуто на абонемент' : 'Гроші повернуто на сертифікат'), u.kind === 'visits' ? 'Повернути на абонемент' : 'Повернути на сертифікат', u.id)) : v.covered > 0 && line('Оплачено раніше', null, v.covered, null, 'Повернути', 'c')}
      {v.prepaid > 0 && line('Передоплата онлайн', null, v.prepaid, null, '', 'p')}
      <div class="ps-ln sum"><span class="grow t2">До сплати</span><span class="t1">{m(v.paid ? 0 : due)}</span></div></div>}
    {fit.map(p => <button type="button" class="ps-fit" key={p.pass_id} onClick={() => act('use_pass', { p_pass_id: p.pass_id, p_item_id: p.item_id }, p.kind === 'visits' ? 'Списано з абонемента' : 'Списано із сертифіката')}><span class="av" style="width:40px;height:40px;background:var(--ti);color:var(--lil)"><Icon n={p.kind === 'visits' ? 'ticket' : 'gift'} s={20} /></span><span class="grow"><span class="t2" style="display:block">{p.kind === 'visits' ? 'Списати з абонемента' : 'Списати із сертифіката'}</span><span class="sm" style="display:block;color:var(--ti2);overflow-wrap:anywhere">{p.kind === 'visits' ? p.service || p.name : m(p.amount)}, {left(p)}{p.kind === 'visits' && v.prepaid > 0 && `. Спише ${m(p.amount)}`}</span></span><Icon n="next" s={18} /></button>)}
    {no.slice(0, 2).map((x, i) => <p class="sm dim" key={i} style="margin-top:10px">Абонемент «{x.name}» {x.why === 'expired' ? `діяв до ${day(x.until, today)}` : 'на інші послуги'}.</p>)}
    {can && <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px"><Btn kind="sec" size="xs" icon="percent" onClick={() => open('disc')}>Знижка</Btn><Btn kind="sec" size="xs" icon="gift" disabled={due <= 0} onClick={() => open('cert')}>Сертифікат</Btn></div>}
    {isDesk && cash && <p class="sm dim" style="margin-top:10px">Уже оплачено, тому суму не змінити. Помилка? Унизу «Оплата», «Оплати не було».</p>}
    {v.status === 'no_show' && uses.length > 0 && can && <p class="sm dim" style="margin-top:10px">Клієнт не прийшов, але списане не повертається саме. Щоб повернути, натисни хрестик.</p>}
    {sheet === 'disc' && <Discount v={v} full={full} rate={P.rate} onClose={() => open(null)} onSave={async (a, t) => { if (await act('set_visit_discount', a, t)) open(null); }} />}
    {sheet === 'cert' && <Cert v={v} due={due} onClose={() => open(null)} onSave={async c => { try { await rpc('use_pass', { p_visit_id: id, p_code: c }); touch(); toast('Списано із сертифіката'); open(null); } catch (x) { return say(x); } }} />}</section>;
}
function Discount({ v, full, rate, onClose, onSave }) {
  const had = v.discount > 0, [sum, setSum] = useState(had && !rate), [n, set] = useState(had ? String(rate || v.discount) : ''), m = x => money(x, v.currency), max = full - got(v), x = +n || 0, cut = Math.min(max, sum ? x : Math.round(full * x / 100)), own = v.client_discount;
  const bad = sum ? x > max && `Найбільше ${m(max)}` : x > 100 && 'Не більше 100%', quick = [...new Set([5, 10, 15, 20, ...(own ? [own] : [])])].sort((a, b) => a - b), same = had && (sum ? !rate && x === v.discount : x === rate);
  return <Sheet title="Знижка" sub={v.stay ? 'Лише на це бронювання' : 'Лише на цей запис'} onClose={onClose} footer={<>{had && <Btn kind="sec" class="grow red" style="padding:0 12px" onClick={() => onSave({}, 'Знижку прибрано')}>Прибрати</Btn>}<Btn class="grow" style="padding:0 12px" disabled={!x || !!bad || same} onClick={() => onSave(sum ? { p_amount: x } : { p_percent: x }, 'Знижку застосовано')}>Застосувати</Btn></>}>
    <div class="col g12"><Segmented label="Як рахувати" value={sum} options={[[false, 'Відсоток'], [true, 'Сума']]} onChange={y => { setSum(y); set(''); }} />
      {!sum && <div class="ps-four" role="group" aria-label="Швидкий вибір">{quick.map(q => <button type="button" class="chip" key={q} aria-pressed={x === q} onClick={() => set(String(q))}>{q}%</button>)}</div>}
      <Field label={sum ? 'Скільки зняти, ₴'.replace('₴', m(0).replace(/[\d\s\u00a0]/g, '')) : 'Свій відсоток'} inputMode="numeric" value={n} error={bad} placeholder={sum ? 'Наприклад, 100' : 'Наприклад, 7'} onInput={y => set(digits(y, sum ? 7 : 3))} />
      <div class="card ps-prev" aria-live="polite"><span class="grow sm dim">Вартість зі знижкою</span>{x > 0 && !bad && <s class="dim">{m(full)}</s>}<b class="t1">{m(bad ? full : full - cut)}</b></div>
      {own > 0 && <p class="sm dim" style="padding:0 4px">Постійна знижка: {own}%.</p>}</div></Sheet>;
}
function Cert({ v, due, onClose, onSave }) {
  const [c, set] = useState(''), [bad, setBad] = useState(), clean = c.replace(/[^0-9A-Za-zА-Яа-яІіЇїЄє]/g, '');
  const send = async () => { setBad(await onSave(c)); };
  return <Sheet title="Оплатити сертифікатом" sub={`До сплати ${money(due, v.currency)}`} onClose={onClose} footer={<Btn class="grow" disabled={clean.length !== 8} onClick={send}>Списати</Btn>}>
    <Field class="ps-in" label="Код із сертифіката" value={c} error={bad} maxLength={12} placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck={false} onInput={x => { setBad(null); const y = x.toUpperCase().replace(/[^0-9A-ZА-ЯІЇЄ]/g, '').slice(0, 8); set(y.length > 4 ? y.slice(0, 4) + '-' + y.slice(4) : y); }} onKeyDown={e => { if (e.key === 'Enter' && clean.length === 8) send(); }} />
    <p class="sm dim" style="padding:10px 4px 0;line-height:20px">Спишемо не більше, ніж треба. Решта залишиться на сертифікаті.</p></Sheet>;
}
