// Передоплата під час запису: підключення WayForPay власником і рядок про оплату на екрані запису.
import './prepay.css';
import { useEffect, useState } from 'preact/hooks';
import { Screen } from '../frame.jsx'; import { useApp } from '../store.jsx'; import { Btn, Field, Icon, Sheet, Skeleton, useLoad } from '../../shared/ui.jsx';
import { Confirm, Fail, Go, Sec, Switch, attempt, copy, rpc, withCfg } from '../biz/lib.jsx';
import { bookingUrl, native } from '../../shared/config.js'; import { dm, money, time } from '../../shared/dates.js';

const SITE = 'https://wayforpay.com', PCT = [10, 20, 30, 50, 100], sum = (n, p) => Math.min(n, Math.ceil(n * p / 100));
const visitSite = url => native?.openUrl ? native.openUrl(url) : window.open(url, '_blank', 'noopener');
const when = s => `${dm(s)} о ${time(s)}`, trims = s => s.replace(/\s/g, '');

function Keys({ a, was, onSaved }) {
  const [m, setM] = useState(was?.merchant || ''), [k, setK] = useState(''), [show, setShow] = useState(false), [bad, setBad] = useState('');
  const save = async () => {
    const e = !/^[\w.-]{3,100}$/.test(m) ? 'm' : !/^[!-~]{8,200}$/.test(k) || k === m ? 'k' : ''; setBad(e); if (e) return;
    const r = await attempt(() => rpc('prepay_connect', { p_business_id: a.biz.id, p_merchant: m, p_secret: k }), 'WayForPay підключено'); if (r) { setK(''); onSaved(r); }
  };
  return <form class="col g8" autoComplete="off" onSubmit={e => { e.preventDefault(); save(); }}>
    <Field mut label="Merchant login" value={m} onInput={v => { setM(trims(v)); setBad(''); }} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellcheck={false} maxLength={100} placeholder="Наприклад, my_studio" error={bad === 'm' && 'Лише латинські літери, цифри, крапка, дефіс і _'} />
    <Field mut label="Merchant SecretKey" type={show ? 'text' : 'password'} value={k} onInput={v => { setK(trims(v)); setBad(''); }} autoComplete="new-password" autoCapitalize="off" autoCorrect="off" spellcheck={false} maxLength={200} placeholder="Довгий рядок літер і цифр" error={bad === 'k' && (k === m && k ? 'Це Merchant login. Потрібен інший рядок, SecretKey' : 'Скопіюй ключ повністю, без кирилиці')} />
    <div class="row g8" style="justify-content:space-between;align-items:flex-start"><p class="xs dim grow" style="padding:6px 4px 0">Ключ зберігаємо в закритій базі. Потім його не побачить ніхто, навіть ти.</p><button type="button" class="b-lnk" onClick={() => setShow(!show)}>{show ? 'Сховати' : 'Показати'}</button></div>
    <Btn class="s" disabled={!m || !k} onClick={save}>Зберегти</Btn><button type="submit" hidden />
  </form>;
}
const Step = ({ n, title, children }) => <li class="pp-st"><span class="pp-n" aria-hidden="true">{n}</span><div class="grow"><div class="t2">{title}</div>{children}</div></li>;
const WHY = { double: 'Заплачено двічі, поверни зайве', late: 'Гроші прийшли, коли час уже звільнився', cancelled: 'Запис скасовано, виріши про повернення' };

const Prepay = ({ a }) => {
  const b = a.cfg.business, [s, e, reload, set] = useLoad(() => rpc('prepay_settings', { p_business_id: a.biz.id }), [a.biz.id, a.rev]), [ask, setAsk] = useState(null);
  const done = r => { set(r); a.reload(); setAsk(null); }, save = async (p, ok) => { const r = await attempt(() => rpc('prepay_set', { p_business_id: a.biz.id, ...p }), ok); if (r) done(r); };
  const priced = a.cfg.services.filter(x => x.active && x.online && x.price > 0), sv = priced.sort((x, y) => y.price - x.price)[0], price = sv?.price || 1000;
  if (!s) return <Screen back title="Передоплата">{e ? <Fail e={e} retry={reload} /> : <Skeleton h={120} n={4} />}</Screen>;
  const pre = sum(price, s.percent), uah = s.currency === 'UAH';
  return <Screen back title="Передоплата">
    <div class="col g8">
      <section class="card"><Switch label="Просити передоплату" sub="Клієнт одразу сплачує частину ціни онлайн, і тоді запис підтверджено. Гроші приходять прямо тобі" checked={s.on} disabled={!s.connected && !s.on} onChange={v => setAsk(v ? 'on' : 'off')} />
        {!s.connected && <p class="b-note" style="margin-top:8px">{uah ? 'Щоб увімкнути, спершу підключи WayForPay. Це три кроки нижче.' : 'WayForPay працює лише з гривнею, а в твоєму бізнесі інша валюта.'}</p>}</section>
      {s.due.length > 0 && <section class="card pp-due" aria-label="Повернення"><div class="t1" style="padding:0 4px 4px">Оплати, що чекають на тебе</div><div class="b-list">{s.due.map(d => <Go key={d.id} label={`${d.client_name}, ${money(d.amount)}`} sub={`${WHY[d.why]}. ${dm(d.local_start)}, ${time(d.local_start)}`} onClick={() => a.go('visit', { id: d.visit_id })} />)}</div></section>}
    </div>
    {!s.connected ? uah && <><Sec>Підключи за три кроки</Sec><section class="card"><ol class="pp-ol">
      <Step n="1" title="Створи магазин у WayForPay"><p class="sm dim pp-p">Це український сервіс оплати карткою. Він попросить дані ФОП чи компанії та рахунок, куди надсилати гроші. Адресою сайту вкажи свою сторінку запису.</p><div class="row g8" style="flex-wrap:wrap;margin-top:10px"><Btn kind="sec" size="xs" onClick={() => visitSite(SITE)}>Відкрити WayForPay<Icon n="arrow" s={16} /></Btn><Btn kind="sec" size="xs" onClick={() => copy(bookingUrl(b.slug), 'Адресу сторінки скопійовано')}><Icon n="copy" s={16} />Моя сторінка</Btn></div></Step>
      <Step n="2" title="Знайди реквізити"><p class="sm dim pp-p">У кабінеті відкрий «Налаштування магазину», натисни на свій магазин і знайди внизу «Реквізити мерчанта».</p></Step>
      <Step n="3" title="Скопіюй два рядки сюди"><div style="margin:10px 0 0 -44px"><Keys a={a} onSaved={done} /></div></Step></ol></section></>
      : <><Sec>Скільки просити одразу</Sec><section class="card"><div class="pp-pct" role="group" aria-label="Частина ціни">{(PCT.includes(s.percent) ? PCT : [...PCT, s.percent].sort((x, y) => x - y)).map(p => <button type="button" class="chip" key={p} aria-pressed={p === s.percent} onClick={() => p !== s.percent && save({ p_percent: p })}>{p}%</button>)}</div>
        <p class="sm dim" style="margin:16px 4px 8px">Що побачить клієнт{sv ? `, наприклад «${sv.name}»` : ''}</p>
        <div class="pp-see"><Icon n="card" s={20} /><span>Щоб підтвердити запис, треба сплатити {money(pre)} онлайн.{pre < price && ` Решту ${money(price - pre)} на місці.`}</span></div></section>
      <Sec>Підключення</Sec><section class="card"><div class="row g12"><Tick2 /><div class="grow"><div class="t2">Підключено</div><div class="sm dim" style="overflow-wrap:anywhere">{s.merchant}, ключ ••••{s.key_end}</div></div></div>
        {s.test && <p class="pp-warn">Це тестовий магазин WayForPay: гроші несправжні. Для справжніх клієнтів підключи свій.</p>}
        <div class="row g8" style="margin-top:14px"><Btn kind="sec" size="s" class="grow" onClick={() => setAsk('keys')}>Змінити ключ</Btn><Btn kind="sec" size="s" class="grow red" onClick={() => setAsk('cut')}>Відключити</Btn></div></section>
      <Sec>Чи все працює</Sec><section class="card">{s.last_paid ? <div class="row g12"><Tick2 /><div class="grow"><div class="t2">Оплати доходять</div><div class="sm dim">Остання {when(s.last_paid)}</div></div></div>
        : <><p style="line-height:23px">Перевір на собі: увімкни передоплату, відкрий свою сторінку, запишись на найдешевшу послугу й заплати своєю карткою. Щойно гроші дійдуть, тут зʼявиться позначка «Оплати доходять». Потім поверни їх собі в кабінеті WayForPay.</p><p class="sm dim" style="margin-top:8px">Поки WayForPay не активував твій магазин, він може приймати лише пробні оплати.</p><Btn kind="sec" size="s" style="margin-top:14px" onClick={() => visitSite(bookingUrl(b.slug))}>Моя сторінка запису<Icon n="arrow" s={16} /></Btn></>}</section></>}
    <Sec>Як це працює</Sec><section class="card b-list pp-how">{[['clock', 'Клієнт не заплатив', 'Чекаємо 20 хвилин і звільняємо час. Поки грошей немає, сповіщення про запис не приходить.'], ['x', 'Хтось скасував оплачений запис', 'Повертати гроші чи ні, вирішуєш ти. Повернути можна в кабінеті WayForPay, а в записі поставити позначку.'], ['edit', 'Ти записуєш клієнта сам', 'Передоплата не потрібна, усе як завжди.'], ['wallet', 'Комісія', 'Її бере WayForPay за своїм тарифом. Hodynka твоїх грошей не торкається.']].map(([i, t, x]) => <div class="row g12" key={i}><span class="av" style="width:44px;height:44px;background:var(--mut);color:var(--ink)"><Icon n={i} s={20} /></span><div class="grow"><div class="t2">{t}</div><p class="sm dim" style="margin-top:2px">{x}</p></div></div>)}</section>
    {ask === 'on' && <Confirm red={false} title={`Просити ${s.percent}% одразу?`} text={`Кожен, хто записується онлайн, має сплатити ${s.percent}% ціни протягом 20 хвилин. Уже наявних записів це не стосується.`} no="Не зараз" yes="Увімкнути" onClose={() => setAsk(null)} onYes={() => save({ p_on: true }, 'Передоплату увімкнено')} />}
    {ask === 'off' && <Confirm red={false} title="Вимкнути передоплату?" text="Нові клієнти записуватимуться без оплати. Хто саме зараз платить, той уже буде записаний." no="Лишити" yes="Вимкнути" onClose={() => setAsk(null)} onYes={() => save({ p_on: false }, 'Передоплату вимкнено')} />}
    {ask === 'cut' && <Confirm title="Відключити WayForPay?" text="Ключ зітремо, а передоплата вимкнеться. Хто саме зараз платить, той уже буде записаний. Його гроші прийдуть тобі у WayForPay, але в записі цього не буде видно." no="Лишити" yes="Відключити" onClose={() => setAsk(null)} onYes={async () => { const r = await attempt(() => rpc('prepay_disconnect', { p_business_id: a.biz.id }), 'WayForPay відключено'); if (r) done(r); }} />}
    {ask === 'keys' && <Sheet title="Новий ключ" sub="Старий перестане діяти одразу. Краще міняти, коли ніхто не платить" onClose={() => setAsk(null)}><div class="card"><Keys a={a} was={s} onSaved={done} /></div></Sheet>}
  </Screen>;
};
const Tick2 = () => <span class="av" style="width:44px;height:44px;background:var(--lem);color:var(--ti)"><Icon n="check" s={20} w={2.2} /></span>;
export const SCREENS = { prepay: withCfg('Передоплата', Prepay, { can: a => a.isOwner }) };

/** На екрані запису: сплачено онлайн або чекаємо на оплату. v.prepaid, v.pay_until */
export function PrepayLine({ v, run }) {
  const a = useApp(), on = v.source === 'online' && !!(v.prepaid > 0 || v.pay_until || a.cfg.business.prepay_on), [d, set] = useState(null), [ask, setAsk] = useState(null);
  useEffect(() => { if (!on) return; let live = true; rpc('prepay_visit', { p_visit_id: v.visit_id }).then(x => live && set(x), () => {}); return () => { live = false; }; }, [on, v.visit_id, v.pay_until, v.prepaid, v.status, a.rev]);
  // Оплата приходить сама: поки чекаємо, зрідка питаємо
  useEffect(() => { if (!v.pay_until) return; const t = setInterval(() => { if (!document.hidden) a.touch(); }, 20000); return () => clearInterval(t); }, [v.pay_until]);
  if (!on || !(v.prepaid > 0 || v.pay_until || d?.payments.length)) return null;
  if (!d) return <Skeleton h={72} n={1} />;
  const gone = v.status === 'cancelled', mark = (p, what, ok) => run(() => rpc('prepay_return', { p_id: p.id, p_what: what }), ok).then(r => { if (r) setAsk(null); }), rest = v.total - Math.min(v.prepaid, v.total);
  return <section class="card pp-v" aria-label="Передоплата">
    {d.pay_until && <><div class="row g12"><span class="av" style="width:44px;height:44px;background:var(--blu);color:var(--ti)"><Icon n="hourglass" s={20} /></span><div class="grow"><div class="t2">{d.state === 'pending' ? 'Банк перевіряє оплату' : 'Чекає на оплату'}</div><div class="sm dim">{money(d.amount)} онлайн до {time(d.until_local)}</div></div></div><p class="sm dim" style="margin-top:10px">Якщо гроші не надійдуть, час звільниться сам.</p>{d.can && <Btn kind="sec" size="s" style="width:100%;margin-top:12px" onClick={() => setAsk('waive')}>Підтвердити без передоплати</Btn>}</>}
    {d.payments.map(p => { const must = !p.returned && !p.kept && (p.double || gone && p.late); return <div key={p.id} class="pp-pay"><div class="row g12"><span class="av" style={{ width: 44, height: 44, background: p.returned ? 'var(--mut)' : 'var(--lem)', color: p.returned ? 'var(--ink)' : 'var(--ti)' }}><Icon n={p.returned ? 'repeat' : 'card'} s={20} /></span><div class="grow"><div class="t2">{p.returned ? 'Повернуто' : 'Сплачено онлайн'} {money(p.amount)}</div><div class="sm dim">{p.returned ? when(p.returned) : when(p.at)}{!p.returned && !gone && !p.double && rest > 0 && `. На місці ще ${money(rest)}`}</div></div></div>
      {!p.returned && (p.double ? <p class="pp-warn">Клієнт заплатив двічі. Поверни йому {money(p.amount)}.</p> : gone && !p.kept && <p class={must ? 'pp-warn' : 'sm dim pp-p'}>{p.late ? `Гроші прийшли, коли запису вже не було. Поверни клієнту ${money(p.amount)} або запропонуй інший час.` : 'Запис скасовано. Повертати гроші чи ні, вирішуєш ти.'}</p>)}{gone && p.kept && !p.returned && <p class="sm dim pp-p">Вирішено не повертати.</p>}
      {d.can && <div class="row g8" style="margin-top:12px">{p.returned ? !p.auto && <Btn kind="sec" size="xs" onClick={() => mark(p, 'none', 'Позначку знято')}>Зняти позначку</Btn> : <><Btn kind="sec" size="xs" class={must || gone ? 'grow' : ''} onClick={() => setAsk(p)}>Повернути гроші</Btn>{gone && !p.double && !p.kept && <Btn kind="sec" size="xs" class="grow" onClick={() => mark(p, 'kept', 'Гроші лишаються в тебе')}>Не повертати</Btn>}</>}</div>}</div>; })}
    {ask === 'waive' && <Confirm red={false} title="Підтвердити без передоплати?" text={`Запис стане звичайним: клієнт заплатить ${money(v.total)} на місці. Якщо він залишив пошту, отримає лист.`} no="Ще чекати" yes="Підтвердити" onClose={() => setAsk(null)} onYes={() => run(() => rpc('prepay_waive', { p_visit_id: v.visit_id }), 'Запис підтверджено').then(() => setAsk(null))} />}
    {ask?.id && <Sheet title={`Повернути ${money(ask.amount)}`} sub="Самі гроші повертає WayForPay, а тут лише позначка" onClose={() => setAsk(null)} footer={<><Btn kind="sec" class="grow" onClick={() => setAsk(null)}>Пізніше</Btn><Btn class="grow" onClick={() => mark(ask, 'returned', 'Позначено: повернуто')}>Уже повернуто</Btn></>}>
      <div class="card"><ol class="pp-ol"><Step n="1" title="Відкрий кабінет WayForPay"><Btn kind="sec" size="xs" style="margin-top:8px" onClick={() => visitSite(SITE)}>Відкрити<Icon n="arrow" s={16} /></Btn></Step><Step n="2" title="Знайди платіж за номером"><button type="button" class="pp-ref" onClick={() => copy(ask.ref, 'Номер скопійовано')}><span class="grow">{ask.ref}</span><Icon n="copy" s={18} /></button></Step><Step n="3" title="Зроби повернення"><p class="sm dim pp-p">Гроші підуть на ту саму картку. Потім натисни тут «Уже повернуто».</p></Step></ol></div></Sheet>}
  </section>;
}
