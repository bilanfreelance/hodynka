// Гроші: прибуток, витрати, зарплата. Лише власник; база перевіряє це сама, а тут нічого не лишається в памʼяті телефона.
import './money.css';
import { useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { Screen } from '../frame.jsx';
import { Avatar, Btn, Empty, Field, Icon, Segmented, Sheet, Skeleton, cx, tint, toast, useLoad } from '../../shared/ui.jsx';
import { MONG, MONS, addDays, addMonths, cnt, dm, monthTitle, relDay } from '../../shared/dates.js'; import { uid } from '../../shared/api.js';
import { Confirm, DatePick, Fail, Go, Sec, Switch, attempt, digits, rpc, withCfg } from '../biz/lib.jsx';
import { Bars, Pager, money, useKeep } from '../stats/chart.jsx'; import { TILL, TillPick } from '../cash/pick.jsx';

const CAT = { rent: ['Оренда', 'door'], materials: ['Матеріали', 'scissors'], ads: ['Реклама', 'share'], utilities: ['Комунальні', 'sun'], taxes: ['Податки', 'percent'], other: ['Інше', 'wallet'] };
const KIND = { bonus: ['Премія', 'plus', 'Премію додано'], fine: ['Штраф', 'minus', 'Штраф додано'], payout: ['Виплата', 'coins', 'Виплату записано'] };
const gen = m => MONG[+m.slice(5, 7) - 1], title = m => `${monthTitle(m)} ${m.slice(0, 4)}`, since = (m, cur) => gen(m) + (m.slice(0, 4) === cur.slice(0, 4) ? '' : ' ' + m.slice(0, 4)), last = m => addDays(addMonths(m, 1), -1);
const unit = cur => money(0, cur).slice(2), minus = (n, cur) => n ? '−' + money(n, cur) : money(0, cur), signed = (n, cur) => n < 0 ? minus(-n, cur) : money(n, cur);
/** «40% + оклад 5 000 ₴» */
const ruleText = (r, cur) => [r.percent > 0 && `${r.percent}% від послуг`, r.fixed > 0 && `оклад ${money(r.fixed, cur)}`].filter(Boolean).join(' + ') || 'не нараховуємо';
const newId = () => uid().slice(0, 32);
/** Обраний місяць кожного відкритого екрана: повертаєшся з картки людини туди ж */
const mem = {};
const useMonth = (a, first) => { const k = a.cur.k, [m, set] = useState(mem[k] || first); return [m, v => { mem[k] = v; set(v); }]; };
const useMoney = (a, m) => { const [d, e, reload] = useLoad(() => rpc('app_money', { p_business_id: a.biz.id, p_month: m }), [a.biz.id, m, a.rev]), [r, old] = useKeep(d); return [r, d ? null : e, reload, old]; };
const Months = ({ m, set, cur }) => <Pager title={title(m)} prev="Попередній місяць" next="Наступний місяць" onPrev={() => set(addMonths(m, -1))} onNext={m < cur ? () => set(addMonths(m, 1)) : null} />;

/** Сума великими цифрами */
const Amount = ({ label, value, u, error, onInput, small, max = 9, ...p }) => <div><label class={cx('mn-amt', small && 's', error && 'bad')}><span class="xs dim">{label}</span><span class="row"><input inputMode="numeric" value={value} placeholder="0" aria-invalid={!!error || undefined} onInput={e => { e.currentTarget.value = digits(e.currentTarget.value, max); onInput(e.currentTarget.value); }} {...p} /><b>{u}</b></span></label>{error && <div class="bad-t" role="alert">{error}</div>}</div>;
/** Дата: рядок, що розкриває календар */
function Day({ value, min, max, today, onPick }) {
  const [open, set] = useState(false), r = relDay(value, today), near = ['Сьогодні', 'Учора', 'Завтра'].includes(r);
  return <div><button type="button" class="b-tm" style="width:100%;display:flex;align-items:center;gap:12px;min-height:60px" aria-expanded={open} onClick={() => set(!open)}><span class="grow"><span class="xs dim" style="display:block">Дата</span><span class="t2" style="display:block;margin-top:2px">{near ? `${r}, ${dm(value)}` : `${dm(value)} ${value.slice(0, 4)}`}</span></span><span class="b-chev"><Icon n="down" s={20} /></span></button>{open && <div class="in" style="margin-top:8px"><DatePick from={value} min={min} max={max} today={today} onPick={d => { onPick(d); set(false); }} /></div>}</div>;
}

// ---------- витрата ----------
function Expense({ a, x, m, cur, today, onClose, onDone }) {
  const c = a.cfg.business.currency, end = last(cur), start = x?.date || (m === cur ? today : last(m)), [f, setF] = useState({ amount: x ? String(x.amount) : '', category: x?.category || null, note: x?.note || '', date: start, monthly: x?.monthly || false, till: x?.till || null }), [tried, setTried] = useState(false), [step, setStep] = useState(''), [id] = useState(newId);
  const up = v => setF(o => ({ ...o, ...v })), bad = { amount: !+f.amount && 'Впиши суму', category: !f.category && 'Обери, на що пішли гроші' }, body = { amount: +f.amount, category: f.category, note: f.note.trim() || null, date: f.date, ...(f.till !== (x?.till || null) && { till: f.till }) }, rep = x?.monthly, seg = x?.until ? `З ${gen(m)}, поки повторюється` : `З ${gen(m)} й далі`;
  const send = async (p, ok) => { if (await attempt(() => rpc('save_expense', { p_business_id: a.biz.id, p }), ok)) { onClose(); onDone(); } };
  const save = () => { setTried(true); if (bad.amount || bad.category || !x && !f.till) return; if (!x) return send({ ...body, monthly: f.monthly, new_id: id }, f.monthly ? 'Додано, повторюватиметься щомісяця' : 'Витрату додано'); if (!rep) return send({ ...body, id: x.id, monthly: f.monthly }, 'Збережено'); if (body.amount === x.amount && body.category === x.category && body.note === (x.note || null) && body.date === x.date && !('till' in body)) return onClose(); setStep('save'); };
  const drop = async scope => { if (await attempt(() => rpc('delete_expense', { p_business_id: a.biz.id, p_id: x.id, ...(scope && { p_month: m, p_scope: scope }) }), scope === 'after' ? 'Більше не повторюватиметься' : 'Витрату видалено')) { onClose(); onDone(); } };
  if (step === 'save') return <Sheet title="З якого місяця змінити?" sub="Попередні місяці лишаться, як були" onClose={() => setStep('')}><div class="card b-list" style="padding:4px 16px"><Go label={seg} sub={`${CAT[f.category][0]}, ${money(+f.amount, c)} щомісяця`} onClick={() => send({ ...body, id: x.id, month: m, scope: 'on' }, 'Змінено')} /><Go label={`Лише за ${monthTitle(m).toLowerCase()}`} sub="Далі буде, як раніше" onClick={() => send({ ...body, id: x.id, month: m, scope: 'month' }, 'Змінено')} /></div></Sheet>;
  if (step === 'drop' && !rep) return <Confirm title="Видалити витрату?" text={`${CAT[x.category][0]}, ${money(x.amount, c)}. Підсумок за ${monthTitle(m).toLowerCase()} перерахується.`} yes="Видалити" onYes={() => drop()} onClose={() => setStep('')} />;
  if (step === 'drop') return <Sheet title="Ця витрата щомісячна" sub={`${CAT[x.category][0]}, ${money(x.amount, c)}`} onClose={() => setStep('')}><div class="card b-list" style="padding:4px 16px"><Go label="Більше не повторювати" sub={`За ${monthTitle(m).toLowerCase()} лишиться, далі не буде`} onClick={() => drop('after')} /><Go label={`Видалити лише за ${monthTitle(m).toLowerCase()}`} sub="Інші місяці без змін" onClick={() => drop('month')} /><Go label={`Видалити з ${gen(m)} й далі`} sub="Попередні місяці лишаться" onClick={() => drop('on')} /></div></Sheet>;
  return <Sheet title={x ? 'Витрата' : 'Нова витрата'} onClose={onClose} footer={<>{x && <Btn kind="sec" class="red" icon="trash" aria-label="Видалити витрату" onClick={() => setStep('drop')} />}<Btn class="grow" onClick={save}>{x ? 'Зберегти' : 'Додати'}</Btn></>}><div class="col g8">
    <Amount label="Сума" value={f.amount} u={unit(c)} error={tried && bad.amount} onInput={v => up({ amount: v })} />
    <div class="b-chips" role="group" aria-label="На що" style="margin:4px 0">{Object.entries(CAT).map(([k, [t]]) => <button type="button" class="chip" key={k} aria-pressed={f.category === k} onClick={() => up({ category: k })}>{t}</button>)}</div>{tried && bad.category && <div class="bad-t" role="alert">{bad.category}</div>}
    <TillPick label="Готівкою чи карткою" clear={!!x} value={f.till} onChange={k => up({ till: k })} error={tried && !x && !f.till && 'Обери, звідки взяли гроші'} />
    <Day value={f.date} min={rep ? m : '2000-01-01'} max={rep ? last(m) : end} today={today} onPick={d => up({ date: d })} />
    <Field label="Нотатка" value={f.note} maxLength={200} placeholder="Необовʼязково" onInput={v => up({ note: v })} />
    {rep ? <p class="b-note">{x.until ? `Повторювалася щомісяця до ${since(addMonths(x.until, 1), cur)}` : `Повторюється щомісяця з ${since(x.from, cur)}`}</p> : <div class="card" style="padding:4px 16px;border-radius:20px"><Switch label="Щомісяця" sub={f.monthly ? `Додаватиметься сама з ${since(f.date, cur)}, поки не зупиниш` : 'Наприклад, оренда'} checked={f.monthly} onChange={v => up({ monthly: v })} /></div>}
  </div></Sheet>;
}

// ---------- головний екран ----------
function Split({ d, c }) {
  const cost = d.expenses + Math.max(0, d.pay), all = Math.max(d.revenue, cost), parts = [['Витрати', d.expenses, 'var(--blu)', minus(d.expenses, c)], ['Зарплата', d.pay, 'var(--lil)', d.pay < 0 ? '+' + money(-d.pay, c) : minus(d.pay, c)], ['Підсумок', d.profit, d.profit > 0 && 'var(--vio)', signed(d.profit, c)]];
  return <>{all > 0 && <div class="mn-split" role="img" aria-label={parts.map(p => `${p[0]} ${p[3]}`).join(', ')}>{parts.map(([t, v, bg]) => v > 0 && <i key={t} style={{ flex: `${v / all} 1 0`, background: bg }} />)}</div>}
    <div style="margin-top:12px"><div class="mn-line"><span class="grow"><span class="t2" style="font-weight:500">Виручка</span>{(d.income.passes > 0 || d.income.kept > 0) && <span class="sm dim" style="display:block;margin-top:2px;line-height:18px">{[`візити ${money(d.income.visits, c)}`, d.income.passes > 0 && `абонементи й сертифікати ${money(d.income.passes, c)}`, d.income.kept > 0 && `передоплата тих, хто не прийшов, ${money(d.income.kept, c)}`].filter(Boolean).join(', ')}</span>}</span><b>{money(d.revenue, c)}</b></div>
      {parts.map(([t, , bg, s], i) => <div class={cx('mn-line', i === 2 && 'mn-sum')} key={t}>{bg && <i style={{ background: bg }} />}<span class="grow t2" style={{ fontWeight: i === 2 ? 600 : 500 }}>{t}</span><b>{s}</b></div>)}</div></>;
}

const Money = withCfg('Доходи й витрати', ({ a }) => {
  const now = a.today.slice(0, 7) + '-01', c = a.cfg.business.currency, maps = useMaps(), [m, set] = useMonth(a, now), [d, e, reload, old] = useMoney(a, m), [edit, setEdit] = useState(null), me = a.cfg.me.resource_id;
  const cur = d?.current || now, idle = d && !d.history.some(h => h.revenue || h.expenses || h.pay);
  const sub = s => s.ruled ? [s.percent > 0 && `${s.percent}% від ${money(s.base, c)}`, s.fixed > 0 && `оклад ${money(s.fixed, c)}`, s.bonus > 0 && `премії ${money(s.bonus, c)}`, s.fine > 0 && `штрафи ${money(s.fine, c)}`].filter(Boolean).join(' + ').replace(/ \+ штрафи/, ' − штрафи') || 'Нарахувань немає' : s.id === me ? 'Це ти. Можна не налаштовувати' : s.base > 0 ? `Послуг на ${money(s.base, c)}` : 'Ще не вирішено, як платити';
  return <Screen back title="Доходи й витрати" class="ln" sub="Виручка, витрати й зарплата за місяць. Бачить лише власник">
    <Months m={m} set={set} cur={cur} />
    {e ? <Fail e={e} retry={reload} /> : !d ? <Skeleton h={180} n={3} /> : <div class={old ? 'st-dim' : undefined} aria-busy={old || undefined}>
      <section class="card" aria-label="Підсумок місяця"><p class="sm dim">{d.month === cur ? 'Підсумок місяця на сьогодні' : 'Підсумок місяця'}</p><p class="st-hero">{signed(d.profit, c)}</p><Split d={d} c={c} /></section>
      {d.month === cur && (d.pay > 0 || d.expenses > 0) && <p class="b-note" style="margin-top:8px">Місяць ще триває. Оклади й витрати вже враховано за весь місяць, а виручку лише за візити, що відбулися.</p>}
      {!idle && <section class="card" style="margin-top:8px"><p class="sm dim">Підсумки за шість місяців</p><Bars h={84} label="Підсумки за місяцями" sel={d.month} onSel={set} items={d.history.map(h => ({ k: h.month, v: h.profit, name: `${title(h.month)}: ${signed(h.profit, c)}`, axis: MONS[+h.month.slice(5, 7) - 1], now: h.month === d.month }))} /></section>}
      <div class="card" style="padding:4px 16px;margin-top:8px"><Go icon="coins" tone="var(--lem)" label="Готівка й картка" sub="Скільки готівки й грошей на картці" onClick={() => a.go('cash')} /></div>
      <Sec right={d.expenses > 0 && money(d.expenses, c)}>Витрати</Sec>
      <div class="card b-list" style="padding:4px 16px">{d.list.map(x => <Go key={x.id} icon={CAT[x.category][1]} label={CAT[x.category][0]} sub={[x.note, dm(x.date) + (x.monthly ? ', щомісяця' : '') + (x.till ? ', ' + TILL[x.till][0].toLowerCase() : '')].filter(Boolean).join(' · ')} right={<b style="white-space:nowrap;font-weight:600">{money(x.amount, c)}</b>} onClick={() => setEdit({ x })} />)}<button type="button" class="b-line" onClick={() => setEdit({})}><span class="av" style="width:44px;height:44px;background:var(--lem);color:var(--ti)"><Icon n="plus" s={20} /></span><span class="grow"><span class="t2" style="display:block">Додати витрату</span>{!d.list.length && <span class="sm dim" style="display:block;margin-top:2px">Оренда, матеріали, реклама</span>}</span></button></div>
      <Sec right={d.pay > 0 && money(d.pay, c)}>Зарплата</Sec>
      {d.staff.length ? <div class="card b-list" style="padding:4px 16px">{d.staff.map(s => { const t = tint(maps.staffIndex(s.id)), any = s.ruled || s.due !== 0 || s.paid > 0; return <button type="button" class="b-line" key={s.id} style="min-height:68px" onClick={() => a.go('pay', { id: s.id, month: d.month })}><Avatar name={s.name} s={44} bg={t[0]} fg={t[1]} photo={s.photo} /><span class="grow"><span class="t2" style="display:block">{s.name}</span><span class="sm dim" style="display:block;margin-top:2px;line-height:18px">{!s.active && 'Уже не в команді. '}{sub(s)}</span>{s.paid > 0 && <span class="sm dim" style="display:block;margin-top:2px">{s.left > 0 ? `Лишилося видати ${money(s.left, c)}` : s.left < 0 ? `Видано на ${money(-s.left, c)} більше` : 'Усе видано'}</span>}</span>{any ? <b style="white-space:nowrap;font-weight:600">{signed(s.due, c)}</b> : s.id !== me && <span class="b-tag lil">Налаштувати</span>}<Icon n="next" s={18} /></button>; })}</div> : <Empty icon="users" title="У команді ще нікого" text="Додай майстра, і зарплата рахуватиметься сама"><Btn kind="card" size="s" onClick={() => a.go('team')}>До команди</Btn></Empty>}
      <p class="sm dim st-help">Виручка: візити, що вже відбулися, продані абонементи й сертифікати та передоплата тих, хто не прийшов. Зарплата рахується за місяць, у якому зароблена, навіть якщо видаєш її пізніше.</p></div>}
    {edit && <Expense a={a} x={edit.x} m={d.month} cur={cur} today={d.today} onClose={() => setEdit(null)} onDone={reload} />}
  </Screen>;
}, { can: a => a.isOwner });

// ---------- людина: як складається сума ----------
function Rule({ a, s, cur, c, onClose, onDone }) {
  const plan = s.plan, base = plan || s.now || { percent: 0, fixed: 0 }, works = plan?.percent || plan?.fixed || s.now?.percent || s.now?.fixed, [p, setP] = useState(base.percent ? String(base.percent) : ''), [f, setF] = useState(base.fixed ? String(base.fixed) : ''), [from, setFrom] = useState(plan ? plan.from : cur), [tried, setTried] = useState(false), next = addMonths(cur, 1);
  const bad = +p > 100 ? 'Не більше 100%' : tried && !+p && !+f && 'Впиши відсоток, оклад або обидва';
  const send = async (pc, fx, ok) => { if (await attempt(() => rpc('save_pay_rule', { p_resource_id: s.id, p: { percent: pc, fixed: fx, month: from } }), ok)) { onClose(); onDone(); } };
  const eg = 10000 * Math.min(100, +p) / 100 + +f;
  return <Sheet title="Як рахувати зарплату" sub={s.name} onClose={onClose} footer={<Btn class="grow" onClick={() => { setTried(true); if (+p <= 100 && (+p || +f)) return send(+p, +f, 'Правило збережено'); }}>Зберегти</Btn>}><div class="col g8">
    <Amount small max={3} label="Відсоток від своїх послуг" value={p} u="%" error={bad} onInput={setP} /><div class="b-chips" role="group" aria-label="Швидкий вибір відсотка">{[30, 40, 50, 60].map(x => <button type="button" class="chip" key={x} aria-pressed={+p === x} onClick={() => setP(String(x))}>{x}%</button>)}</div>
    <Amount small label="Оклад за місяць" value={f} u={unit(c)} onInput={setF} />
    {(+p > 0 || +f > 0) && +p <= 100 && <p class="b-note">Приклад: послуги на {money(10000, c)} за місяць дадуть {money(Math.round(eg), c)}</p>}
    <p class="sm dim" style="padding:8px 4px 0">Діє з</p><Segmented label="З якого місяця" value={from} options={[[cur, gen(cur)], [next, gen(next)]]} onChange={setFrom} /><p class="sm dim" style="padding:0 4px;line-height:20px">Минулі місяці не зміняться.{+f > 0 ? ' Оклад нараховуємо за місяць повністю.' : ''}</p>
    {works > 0 && <Btn kind="sec" size="s" class="red" onClick={() => send(0, 0, 'Нарахування зупинено')}>{`Не нараховувати з ${gen(from)}`}</Btn>}
  </div></Sheet>;
}
function Entry({ a, s, kind, m, cur, today, c, onClose, onDone }) {
  const [v, set] = useState(kind === 'payout' && s.left > 0 ? String(s.left) : ''), [note, setNote] = useState(''), [date, setDate] = useState(m === cur || kind === 'payout' ? today : last(m)), [tried, setTried] = useState(false), [till, setTill] = useState(null), out = kind === 'payout', [id] = useState(newId);
  const save = async () => { setTried(true); if (!+v || out && !till) return; if (await attempt(() => rpc('add_pay_entry', { p_resource_id: s.id, p: { kind, amount: +v, month: m, date, note: note.trim() || null, new_id: id, ...(out && { till }) } }))) { onClose(); onDone(); toast(KIND[kind][2], ['Скасувати', async () => { if (await attempt(() => rpc('delete_pay_entry', { p_business_id: a.biz.id, p_id: id }), 'Скасовано')) onDone(); }]); } };
  return <Sheet title={KIND[kind][0]} sub={`${s.name}, за ${monthTitle(m).toLowerCase()}`} onClose={onClose} footer={<Btn class="grow" onClick={save}>{kind === 'payout' ? 'Записати виплату' : 'Додати'}</Btn>}><div class="col g8"><Amount label="Сума" value={v} u={unit(c)} error={tried && !+v && 'Впиши суму'} onInput={set} />{kind === 'payout' && <p class="sm dim" style="padding:0 4px;line-height:20px">Це лише позначка, що гроші видано. Самі гроші застосунок не переказує.</p>}{out && <TillPick label="Готівкою чи карткою" value={till} onChange={setTill} error={tried && !till && 'Обери, звідки взяли гроші'} />}<Day value={date} min={kind === 'payout' ? '2000-01-01' : m} max={kind === 'payout' ? last(cur) : last(m)} today={today} onPick={setDate} /><Field label="Нотатка" value={note} maxLength={200} placeholder="Необовʼязково" onInput={setNote} /></div></Sheet>;
}

const Pay = withCfg('Зарплата', ({ a, p }) => {
  const now = a.today.slice(0, 7) + '-01', c = a.cfg.business.currency, maps = useMaps(), [m, set] = useMonth(a, p.month || now), [d, e, reload, old] = useMoney(a, m), [sheet, setSheet] = useState(''), [del, setDel] = useState(null), cur = d?.current || now;
  const known = maps.staff[p.id], s = d && (d.staff.find(x => x.id === p.id) || (known && { ...known, ruled: false, visits: 0, base: 0, percent: 0, rate: 0, share: 0, fixed: 0, bonus: 0, fine: 0, due: 0, paid: 0, left: 0, entries: [] })), t = tint(maps.staffIndex(p.id));
  if (!known) return <Screen back title="Зарплата"><Empty icon="user" title="Людину не знайдено" text="Онови екран або повернися до списку" /></Screen>;
  const drop = async () => { if (await attempt(() => rpc('delete_pay_entry', { p_business_id: a.biz.id, p_id: del.id }), 'Видалено')) { setDel(null); reload(); } };
  const L = ({ t, sub, v, sum }) => <div class={cx('mn-line', sum && 'mn-sum')}><span class="grow"><span class="t2" style={{ fontWeight: sum ? 600 : 500 }}>{t}</span>{sub && <span class="sm dim" style="display:block;margin-top:2px">{sub}</span>}</span><b>{v}</b></div>;
  return <Screen back title={`Зарплата, ${known.name}`} class="ln" right={<Avatar name={known.name} s={44} bg={t[0]} fg={t[1]} photo={known.photo} />}>
    <Months m={m} set={set} cur={cur} />
    {e ? <Fail e={e} retry={reload} /> : !s ? <Skeleton h={140} n={3} /> : <div class={old ? 'st-dim' : undefined} aria-busy={old || undefined}>
      <section class="card" aria-label="Треба виплатити"><p class="sm dim">{s.left < 0 ? 'Видано більше, ніж зароблено, на' : s.paid > 0 && s.left === 0 ? 'Усе видано' : s.paid > 0 ? 'Лишилося видати' : 'Треба виплатити'}</p><p class="st-hero">{money(s.paid > 0 && s.left === 0 ? s.due : Math.abs(s.left), c)}</p>
        <div style="margin-top:12px">
          <L t="Послуги за місяць" sub={s.visits ? cnt(s.visits, 'візит', 'візити', 'візитів') : 'Візитів ще немає'} v={money(s.base, c)} />
          <div class="mn-sum">{s.percent > 0 && <L t={`${s.percent}% від послуг`} v={money(s.share, c)} />}{s.rate > 0 && <L t="Оклад" sub={!s.fixed ? 'Уже не в команді, тому не рахуємо' : d.month === cur ? 'За весь місяць' : null} v={money(s.fixed, c)} />}{s.bonus > 0 && <L t="Премії" v={'+' + money(s.bonus, c)} />}{s.fine > 0 && <L t="Штрафи" v={minus(s.fine, c)} />}{!s.ruled && !s.bonus && !s.fine && <p class="sm dim" style="padding:6px 0;line-height:20px">Щоб сума рахувалася сама, впиши нижче відсоток або оклад</p>}</div>
          <L sum t="Усього зароблено" v={signed(s.due, c)} />{s.paid > 0 && <L t="Уже видано" v={minus(s.paid, c)} />}
        </div></section>
      <div class="mn-act"><Btn icon="coins" onClick={() => setSheet('payout')}>Записати виплату</Btn>{[['bonus', 'var(--lem)'], ['fine', 'var(--blu)']].map(([k, bg]) => <button type="button" class="mn-b" key={k} onClick={() => setSheet(k)}><span class="av" style={{ background: bg }}><Icon n={KIND[k][1]} s={20} w={2} /></span>{KIND[k][0]}</button>)}</div>
      <Sec>Як рахувати зарплату</Sec><div class="card" style="padding:4px 16px"><Go icon="percent" tone="var(--lil2)" label={s.ruled ? ruleText({ percent: s.percent, fixed: s.rate }, c).replace(/^о/, 'О') : 'Обрати спосіб'} sub={[s.ruled && `Діє з ${since(s.rule_from, cur)}`, s.next && `З ${since(s.next.from, cur)}: ${ruleText(s.next, c)}`].filter(Boolean).join('. ') || (p.id === a.cfg.me.resource_id ? 'Собі можна не нараховувати: прибуток і так твій' : 'Відсоток від послуг, оклад або обидва')} onClick={() => setSheet('rule')} /></div>
      {s.entries.length > 0 && <><Sec>{`Премії, штрафи й виплати за ${monthTitle(d.month).toLowerCase()}`}</Sec><div class="card b-list" style="padding:4px 16px">{s.entries.map(x => <div class="b-line" key={x.id}><span class="av" style="width:44px;height:44px;background:var(--mut);color:var(--ink)"><Icon n={KIND[x.kind][1]} s={20} /></span><span class="grow"><span class="t2" style="display:block">{KIND[x.kind][0]}</span><span class="sm dim" style="display:block;margin-top:2px">{[dm(x.date), x.till && TILL[x.till][0].toLowerCase(), x.note].filter(Boolean).join(', ')}</span></span><b style="white-space:nowrap;font-weight:600">{x.kind === 'bonus' ? '+' + money(x.amount, c) : x.kind === 'fine' ? minus(x.amount, c) : money(x.amount, c)}</b><button type="button" class="rb" style="background:none;margin:0 -10px 0 -8px;width:44px" aria-label={`Видалити: ${KIND[x.kind][0]}, ${money(x.amount, c)}`} onClick={() => setDel(x)}><Icon n="trash" s={20} /></button></div>)}</div></>}
      <p class="sm dim st-help">Послуги рахуємо за повною вартістю візиту після знижки, навіть коли клієнт платить абонементом. Якщо у візиті кілька майстрів, суму ділимо між ними.</p></div>}
    {sheet === 'rule' && s && <Rule a={a} s={s} cur={cur} c={c} onClose={() => setSheet('')} onDone={reload} />}
    {KIND[sheet] && s && <Entry a={a} s={s} kind={sheet} m={d.month} cur={cur} today={d.today} c={c} onClose={() => setSheet('')} onDone={reload} />}
    {del && <Confirm title={`Видалити: ${KIND[del.kind][0].toLowerCase()}?`} text={`${money(del.amount, c)}, ${dm(del.date)}. Сума за місяць перерахується.`} yes="Видалити" onYes={drop} onClose={() => setDel(null)} />}
  </Screen>;
}, { can: a => a.isOwner });

export const SCREENS = { money: Money, pay: Pay };
