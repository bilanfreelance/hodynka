// «Біля цього будиночка»: власник починає з житла, а чан, сауну чи альтанку додає від нього. Звʼязок і місце на карті зʼявляються самі.
import { useRef, useState } from 'preact/hooks';
import { Btn, Field, Icon, Segmented, Sheet, toast } from '../../shared/ui.jsx'; import { cnt, money } from '../../shared/dates.js'; import { attempt, rpc } from '../biz/lib.jsx'; import { BigPrice } from '../biz/services.jsx';
import { KINDS, UnitPic, nextName, sign, uuid } from './kit.jsx'; import { objectsOf } from './tidy.js'; import { SLEEP, isSole } from '../../shared/territory-groups.js';

export const NEAR = ['tub', 'sauna', 'gazebo'];
/** Чан, сауна чи альтанка, привʼязані саме до цього житла (разом зі спільними на кілька будиночків) */
export const nearOf = (units, u) => units.filter(x => x.by === 'hour' && x.access === 'stay' && x.for_units?.includes(u.id));
/** Скільки це коштує гостеві: одним рядком */
export const nearPrice = (x, cur) => x.access === 'stay' && x.guest_free ? 'Входить у ціну' : x.price === 0 ? 'Безкоштовно' : `${money(x.price, cur)} ${!x.shared && x.ticket === 'day' ? 'за добу' : 'за годину'}`;
/** «Біля: Будиночок 2» або «Для 3 будиночків» */
export const nearText = (x, units) => { if (x.by !== 'hour' || x.access !== 'stay') return ''; const l = units.filter(u => x.for_units?.includes(u.id)); return !l.length ? 'Для всіх, хто живе' : l.length === 1 ? `Біля: ${l[0].name}` : l.length < 4 ? `Для: ${l.map(u => u.name).join(', ')}` : `Для ${cnt(l.length, 'обʼєкта', 'обʼєктів', 'обʼєктів')} з житлом`; };
const Item = ({ x, cur, sub, onClick, right }) => <button type="button" class="nr-i" onClick={onClick}><UnitPic u={x} s={44} /><span class="grow"><b class="t2 cut">{x.name}</b><span class="sm dim">{sub || nearPrice(x, cur)}</span></span>{right || <Icon n="next" s={18} />}</button>;

/** Блок у формі житла */
export function NearBlock({ a, u }) {
  const l = nearOf(objectsOf(a.cfg), u), [open, set] = useState(false), cur = a.cfg.business.currency;
  return <div class="nr">{l.map(x => <Item key={x.id} x={x} cur={cur} sub={x.for_units.length > 1 ? `${nearPrice(x, cur)}, спільний з іншими` : null} onClick={() => a.go('place', { id: x.id })} />)}<button type="button" class="nr-i add" onClick={() => set(true)}><span class="av"><Icon n="plus" s={20} /></span><span class="grow"><b class="t2">{l.length ? 'Додати ще' : 'Додати чан, сауну чи альтанку'}</b><span class="sm dim">Гості цього будиночка побачать їх одразу, а на карті вони стануть поруч</span></span></button>{open && <NearSheet a={a} u={u} onClose={() => set(false)} onDone={t => { set(false); toast(t); }} />}</div>;
}

/** Що стоїть поруч: нове або те, що вже є. fresh: щойно додали житло й питаємо «Що є біля нього?» */
export function NearSheet({ a, u, onClose, onDone, fresh }) {
  const units = objectsOf(a.cfg), cur = a.cfg.business.currency, mine = nearOf(units, u), rest = units.filter(x => NEAR.includes(x.kind) && !x.shared && !mine.includes(x)), [k, setK] = useState(null), [link, setLink] = useState(null), [f, setF] = useState({ name: '', pay: 'inc', price: '' }), [busy, setBusy] = useState(false), id = useRef(uuid()), up = x => setF(o => ({ ...o, ...x }));
  const send = async (p, t) => { setBusy(true); const ok = await attempt(async () => { await rpc('save_unit', { p_business_id: a.biz.id, p }); await a.reload(); }); setBusy(false); if (!ok) return; if (onDone) return onDone(t); toast(t); setK(null); setLink(null); id.current = uuid(); };
  const save = () => send({ new_id: id.current, by: 'hour', kind: k, name: f.name.trim(), guests: KINDS[k][6], price: f.pay === 'inc' ? 0 : +f.price, ticket: f.pay === 'day' ? 'day' : 'hour', access: 'stay', for_units: [u.id], guest_free: f.pay === 'inc', min_hours: 1, max_hours: 8 }, `${f.name.trim()} тепер біля: ${u.name}`);
  // Наявний чан лишається зі своєю ціною. Той, що здавали на ніч, стає «за добу» для гостей цього житла
  const tie = x => { const night = x.by === 'night', was = x.access === 'stay' ? x.for_units : []; return send({ id: x.id, access: 'stay', for_units: [...new Set([...was, u.id])], ...(night && { pair: { price: x.price, min_hours: 1, max_hours: 8, gap_min: 30 }, drop: true, ticket: 'day' }) }, `${x.name} тепер біля: ${u.name}`); };
  if (link) return <Sheet title={`Привʼязати: ${link.name}?`} onClose={() => setLink(null)} footer={<><Btn kind="sec" class="grow" onClick={() => setLink(null)}>Назад</Btn><Btn class="grow" busy={busy} disabled={busy} onClick={() => tie(link)}>Привʼязати</Btn></>}><p style="line-height:24px">{link.access === 'stay' ? link.for_units.length ? `Зараз тут бронюють гості: ${units.filter(y => link.for_units.includes(y.id)).map(y => y.name).join(', ')}. Додамо ще ${u.name}. Чан стане спільним, і гості обиратимуть час.`.replace('Чан', KINDS[link.kind][3]) : `Зараз тут бронюють усі, хто в тебе живе. Після цього лише гості: ${u.name}.` : `Зараз тут може забронювати будь-хто. Після цього лише гості: ${u.name}.`}</p><p class="dim" style="line-height:24px;margin-top:8px">Ціна лишиться: {nearPrice(link, cur).toLowerCase()}. Усе це можна змінити у формі.</p></Sheet>;
  if (k) { const ok = f.name.trim() && (f.pay === 'inc' || f.price !== ''); return <Sheet title={`${KINDS[k][3]} біля: ${u.name}`} onClose={onClose} footer={<><Btn kind="sec" onClick={() => setK(null)}>Назад</Btn><Btn class="grow" busy={busy} disabled={!ok || busy} onClick={save}>Додати</Btn></>}><div class="col g8"><Field label="Назва" value={f.name} maxLength={70} onInput={name => up({ name })} /><h3 class="pl-h">Скільки коштує</h3><div class="b-fit"><Segmented label="Скільки коштує" value={f.pay} options={PAY} onChange={pay => up({ pay })} /></div>{f.pay === 'inc' ? <p class="sm dim pl-p">Гість побачить: «{KINDS[k][3]}: входить у ціну». Окремо платити й бронювати не треба.</p> : <BigPrice label={f.pay === 'day' ? 'Ціна за добу' : 'Ціна за годину'} unit={sign(cur)} value={f.price} onInput={price => up({ price })} />}</div></Sheet>; }
  return <Sheet title={fresh ? 'Що є біля нього?' : `Біля: ${u.name}`} sub={fresh ? `${u.name} додано. Обери, що стоїть поруч для його гостей` : 'Для гостей цього житла'} onClose={onClose} footer={fresh && <Btn class="grow" kind={mine.length ? 'pri' : 'sec'} onClick={onClose}>{mine.length ? 'Готово' : 'Нічого'}</Btn>}>
    {mine.length > 0 && <div class="nr" style="margin-bottom:12px">{mine.map(x => <Item key={x.id} x={x} cur={cur} right={<Icon n="check" s={20} />} onClick={() => { onClose(); a.go('place', { id: x.id }); }} />)}</div>}
    <div class="mu-k nr-k">{NEAR.map(x => <button type="button" key={x} onClick={() => { setK(x); up({ name: nextName(units, KINDS[x][5]), pay: 'inc', price: '' }); }}><Icon n={KINDS[x][2]} s={26} /><span class="t2">{KINDS[x][3]}</span></button>)}</div>
    {rest.length > 0 && <><h3 class="pl-h">Уже є в тебе</h3><div class="nr">{rest.map(x => <Item key={x.id} x={x} cur={cur} sub={x.by === 'night' ? `${money(x.price, cur)} за добу` : nearText(x, units) || `Для всіх, ${nearPrice(x, cur)}`} right={<span class="sm" style="font-weight:600">Привʼязати</span>} onClick={() => setLink(x)} />)}</div></>}</Sheet>;
}
export const PAY = [['inc', 'Входить у ціну'], ['hour', 'За годину'], ['day', 'За добу']];
/** Житло, біля якого може стояти чан */
export const isHome = u => u.by === 'night' && SLEEP.includes(u.kind) || u.by === 'night' && u.kind === 'other';
export { isSole };
