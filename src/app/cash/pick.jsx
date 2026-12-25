// Вибір каси: спільне для запису, витрат, виплат і продажу абонементів.
import './cash.css';
import { Btn, Icon } from '../../shared/ui.jsx';
export const TILL = { cash: ['Готівка', 'coins', 'var(--lem)', 'готівкою'], card: ['Картка', 'card', 'var(--blu)', 'карткою'] }, KEYS = ['cash', 'card'];

/** value: 'cash' | 'card' | null. Повторний дотик знімає вибір, якщо дозволено (clear) */
export const TillPick = ({ label, value, onChange, error, clear }) => <div><span class="tp-l sm dim">{label}</span><div class="tp" role="group" aria-label={label}>{KEYS.map(k => <button type="button" key={k} aria-pressed={value === k} style={{ '--a': TILL[k][2] }} onClick={() => value !== k ? onChange(k) : clear && onChange(null)}><span class="tp-i"><Icon n={TILL[k][1]} s={20} /></span><span class="t2 grow cut">{TILL[k][0]}</span><span class="tp-c"><Icon n="check" s={14} w={2.4} /></span></button>)}</div>{error && <div class="bad-t" role="alert">{error}</div>}</div>;

/** Оплата на екрані запису. pay(paid, till) */
export function VisitPay({ v, pay }) {
  if (!v.paid) return <div role="group" aria-label="Отримано оплату"><p class="sm dim cs-p">Як заплатили?</p><div class="cs-2">{KEYS.map(k => <Btn key={k} icon={TILL[k][1]} style="padding:0 12px" onClick={() => pay(true, k)}>{TILL[k][0]}</Btn>)}</div></div>;
  const other = v.till === 'cash' ? 'card' : 'cash';
  return <><div class="btn" style="background:var(--lil2);color:var(--ink);padding:0 6px 0 20px;justify-content:space-between"><span class="row g8" style="min-width:0"><Icon n="check" s={20} /><span class="cut">Оплачено{v.till && ' ' + TILL[v.till][3]}</span></span><Btn kind="card" size="xs" onClick={() => pay(false)}>Повернути</Btn></div>
    {v.till ? <button type="button" class="b-lnk" style="padding:0 4px;text-align:left" onClick={() => pay(true, other)}>{`Ні, заплатили ${TILL[other][3]}`}</button> : <div style="margin-top:8px"><TillPick label="Куди прийшли гроші?" value={null} onChange={k => pay(true, k)} /></div>}</>;
}
