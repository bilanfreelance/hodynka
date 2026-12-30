// QR-коди місць: надрукувати, зберегти картинкою, замінити; ціна пізнього виселення.
import './qr.css'; import { useMemo, useState } from 'preact/hooks'; import { createPortal, flushSync } from 'preact/compat';
import { Screen } from '../frame.jsx'; import { Btn, Empty, Field, Icon, Sheet, Skeleton, toast, useLoad } from '../../shared/ui.jsx'; import { WEB, native } from '../../shared/config.js'; import { mins, money, dm } from '../../shared/dates.js';
import { Confirm, Fail, Go, Sec, Switch, Times, attempt, copy, digits, rpc, withCfg } from '../biz/lib.jsx'; import { hm } from '../../shared/dates.js'; import { qr, qrPath } from '../biz/qr.js'; import { Asks } from './asks.jsx';
export const qrUrl = code => `${WEB}#q=${code}`;
const HINT = { night: 'Wi-Fi, правила, послуги й пізнє виселення', hour: 'Правила, зручності й замовлення' }, POINT = 'Наведіть камеру телефону';
const Code = ({ m, label, ...p }) => <svg role="img" aria-label={label} viewBox={`-3 -3 ${m.length + 6} ${m.length + 6}`} shape-rendering="crispEdges" {...p}><rect x="-3" y="-3" width={m.length + 6} height={m.length + 6} fill="#fff" /><path d={qrPath(m)} fill="#1F1D26" /></svg>;

/** Картка для друку: 1200 × 1600, та сама, що на аркуші */
async function save(u, biz, m) {
  await document.fonts?.load('600 90px Mulish').catch(() => {}); const W = 1200, H = 1600, c = document.createElement('canvas'), x = c.getContext('2d'), n = m.length + 6, k = Math.floor(860 / n), s = k * n, l = (W - s) / 2; c.width = W; c.height = H;
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.fillStyle = '#DAD8F6'; x.beginPath(); x.roundRect ? x.roundRect(60, 60, W - 120, H - 120, 80) : x.rect(60, 60, W - 120, H - 120); x.fill(); x.textAlign = 'center'; x.fillStyle = '#1F1D26';
  const put = (t, y, size, w, lines = 1) => { x.font = `${w} ${size}px Mulish, sans-serif`; let rows = [t]; if (lines > 1 && x.measureText(t).width > 980) { rows = ['', '']; for (const q of t.split(' ')) { const i = !rows[1] && x.measureText(`${rows[0]} ${q}`).width <= 980 ? 0 : 1; rows[i] = `${rows[i]} ${q}`.trim(); } } while (rows.some(r => x.measureText(r).width > 980)) { size -= 2; x.font = `${w} ${size}px Mulish, sans-serif`; } rows.forEach((r, i) => x.fillText(r, W / 2, y + i * size * 1.1)); };
  put(biz, 180, 40, 600); put(u.name, 290, 92, 600); x.fillStyle = '#fff'; x.beginPath(); x.roundRect ? x.roundRect(l, 360, s, s, 48) : x.rect(l, 360, s, s); x.fill(); x.fillStyle = '#1F1D26'; m.forEach((r, i) => r.forEach((z, j) => z && x.fillRect(l + (j + 3) * k, 360 + (i + 3) * k, k, k)));
  put(POINT, 360 + s + 110, 60, 600); put(HINT[u.by], 360 + s + 180, 40, 500, 2);
  const f = await new Promise(r => c.toBlob(r)), a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = `QR ${u.name}.png`.replace(/[\\/:*?"<>|]/g, ''); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Картинку збережено');
}
/** Аркуш А4: видно лише на друці */
const Print = ({ list, biz }) => createPortal(<div class={list.length === 1 ? 'qp one' : 'qp'}>{list.map(({ u, m }) => <section key={u.id}><p>{biz}</p><h2>{u.name}</h2><Code m={m} label="" /><h3>{POINT}</h3><p>{HINT[u.by]}</p></section>)}</div>, document.body);

const until = v => v || '18:00';
/** Години й ціна: спільні для всіх або свої для одного місця (unit) */
function LateSheet({ a, r, unit, own, onClose, onDone }) {
  const [p, set] = useState(r.late_price == null ? '' : String(r.late_price)), [t, setT] = useState(mins(until(r.late_until))), [open, setOpen] = useState(null), [mode, setMode] = useState(unit ? !!own : true), [bad, setBad] = useState(false), c = a.cfg.business.currency;
  const go = async on => { if (on && !p) return setBad(true); const x = { ...(unit ? { unit_id: unit.id, late_own: mode } : {}), ...(mode ? { late_price: on ? +p : null, late_until: hm(t) } : {}) }; const d = await attempt(() => rpc('save_stay_rules', { p_business_id: a.biz.id, p: x }), 'Збережено'); if (d) { onDone(d); onClose(); } };
  return <Sheet title="Пізнє виселення" sub={unit ? unit.name : 'Для всіх'} onClose={onClose} footer={<>{mode && r.late_price != null && <Btn kind="sec" class="grow" onClick={() => go(false)}>Не пропонувати</Btn>}<Btn class="grow" onClick={() => go(mode)}>Зберегти</Btn></>}><div class="col g8">
    {unit && <div class="card b-in" style="padding:4px 16px"><Switch label="Окрема ціна тут" sub={mode ? null : 'Зараз як для всіх місць'} checked={mode} onChange={setMode} /></div>}
    {mode && <><Field label={`Ціна за кожну годину, ${money(0, c).slice(2)}`} inputMode="numeric" value={p} placeholder="0" error={bad && !p && 'Впиши ціну'} onInput={v => set(digits(v))} /><Times fields={[['u', 'Найпізніше до', t]]} open={open} setOpen={setOpen} onChange={(k, v) => setT(v)} /><p class="b-note">{p ? `Виселення на 2 години пізніше коштуватиме ${money(p * 2, c)}. ` : ''}Гість побачить лише ті години, коли вільно. Кожен запит підтверджуєш ти.</p></>}</div></Sheet>;
}
function One({ a, x, biz, rules, print, onClose, set }) {
  const { u, m, q } = x, [ask, setAsk] = useState(false), [late, setLate] = useState(false), c = a.cfg.business.currency, url = qrUrl(q.code);
  if (late) return <LateSheet a={a} unit={u} own={q.late_own} r={q.late_own ? q : { late_price: rules.late_price, late_until: rules.late_until }} onClose={() => setLate(false)} onDone={set} />;
  if (ask) return <Confirm title="Замінити код?" text={`Старий код для «${u.name}» одразу перестане діяти. Надрукуй новий і повісь замість нього.`} yes="Замінити" no="Лишити" onClose={() => setAsk(false)} onYes={async () => { if (await attempt(() => rpc('qr_renew', { p_unit_id: u.id, p_code: q.code }), 'Код новий. Не забудь його надрукувати')) { set(); setAsk(false); } }} />;
  const price = q.late_own ? q.late_price : rules.late_price;
  return <Sheet title={u.name} sub={`Код від ${dm(q.made)}`} onClose={onClose}><div class="qx"><Code m={m} label={`QR-код: ${u.name}`} /><p class="t2">{POINT}</p><p class="sm">{HINT[u.by]}</p></div>
    {native ? <p class="b-note" style="margin-top:8px">Щоб надрукувати, відкрий Hodynka у браузері на компʼютері.</p> : <div class="row g8" style="margin-top:8px"><Btn class="grow" style="padding:0 12px" onClick={() => print([x])}>Друкувати</Btn><Btn kind="sec" class="grow" style="padding:0 12px" icon="image" onClick={() => save(u, biz, m)}>Зберегти</Btn></div>}
    <div class="card b-in b-list" style="padding:4px 16px;margin-top:8px"><Go icon="copy" label="Скопіювати посилання" onClick={() => copy(url, 'Посилання скопійовано')} /><Go icon="arrow" label="Подивитися очима гостя" onClick={() => window.open(url, '_blank', 'noopener')} />{u.by === 'night' && <Go icon="clock" label="Пізнє виселення" sub={price == null ? 'Не пропонуємо' : `${money(price, c)} за кожну годину${q.late_own ? ', своя ціна' : ''}`} onClick={() => setLate(true)} />}<Go icon="repeat" label="Замінити код" sub="Якщо старий хтось сфотографував" onClick={() => setAsk(true)} /></div></Sheet>;
}
const Codes = withCfg('QR для гостей', ({ a }) => {
  const b = a.cfg.business, [d0, e, reload] = useLoad(() => rpc('app_qr', { p_business_id: a.biz.id }), [a.biz.id, a.rev]), [d1, setD] = useState(null), d = d1 || d0, [sel, setSel] = useState(null), [late, setLate] = useState(false), [out, setOut] = useState([]);
  const list = useMemo(() => (d?.codes || []).map(q => { const u = (b.units || []).find(x => x.id === q.unit_id); return u && { u, q, m: qr(qrUrl(q.code)) }; }).filter(Boolean), [d, b.units]), cur = list.find(x => x.u.id === sel), fresh = x => { if (x?.codes) setD(x); else { setD(null); reload(); } };
  const print = l => { flushSync(() => setOut(l)); const t = document.title; document.title = l.length === 1 ? `QR ${l[0].u.name}` : 'QR-коди'; window.print(); document.title = t; }, rule = p => attempt(() => rpc('save_stay_rules', { p_business_id: a.biz.id, p }), 'Збережено').then(x => x && setD(x)), nights = list.some(x => x.u.by === 'night');
  return <Screen title="QR для гостей" back class="ln">{!d ? e ? <Fail e={e} retry={reload} /> : <Skeleton h={150} n={3} /> : !list.length ? <Empty icon="qr" title="Спершу додай, що здаєш" text="Для кожного будиночка, номера чи сауни тут буде свій код." /> : <>
    <section class="qh"><span class="av"><Icon n="qr" s={26} /></span><div class="grow"><p class="t1">Повісь код у кожному будиночку чи номері</p><p class="sm">Гість наведе камеру й побачить <span class="nw">Wi-Fi</span>, правила та послуги. Чужим пароль не покажемо.</p></div>{!native && <Btn class="dark" onClick={() => print(list)}>{list.length > 1 ? 'Надрукувати всі' : 'Надрукувати'}</Btn>}</section>
    <Sec>Обʼєкти</Sec><div class="qg">{list.map(x => <button type="button" key={x.u.id} onClick={() => setSel(x.u.id)}><Code m={x.m} label="" /><span class="grow"><b>{x.u.name}</b><span class="sm dim">Код від {dm(x.q.made)}</span></span><Icon n="next" s={20} /></button>)}</div>
    {nights && <><Sec>Що гість може попросити</Sec><div class="card b-list" style="padding:4px 16px"><Switch label="Продовжити проживання" sub="Гість бачить вільні дні й ціну, а підтверджуєш ти" checked={d.rules.extend_on} onChange={v => rule({ extend_on: v })} /><Go icon="clock" tone="var(--blu2)" label="Пізнє виселення" sub={d.rules.late_price == null ? 'Поки не пропонуємо. Задай ціну' : `${money(d.rules.late_price, b.currency)}/год, найпізніше до ${d.rules.late_until}`} onClick={() => setLate(true)} /></div></>}
    {cur && <One a={a} x={cur} biz={b.name} rules={d.rules} print={print} onClose={() => setSel(null)} set={fresh} />}{late && <LateSheet a={a} r={d.rules} onClose={() => setLate(false)} onDone={fresh} />}{out.length > 0 && <Print list={out} biz={b.name} />}</>}</Screen>;
}, { can: a => a.isAdmin });
export const SCREENS = { qrcodes: Codes, asks: Asks };
