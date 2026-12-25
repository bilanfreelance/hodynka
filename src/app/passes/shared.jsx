// Спільне для абонементів і сертифікатів: тексти, картка сертифіката, деталі продажу.
import './passes.css';
import { useEffect, useState } from 'preact/hooks';
import { rpc } from '../../shared/api.js'; import { bookingUrl } from '../../shared/config.js'; import { cnt, dm, money, phoneFmt, plural } from '../../shared/dates.js';
import { PhoneField } from '../../shared/phone.jsx'; import { Flower, coverClass } from '../../shared/photo.jsx'; import { Btn, Field, Icon, Round, Sheet, Skeleton, cx, tint, useLoad } from '../../shared/ui.jsx';
import { useApp, useMaps } from '../store.jsx'; import { Confirm, Fail, attempt, copy, share } from '../biz/lib.jsx'; import { Ava } from '../day/util.jsx';

export const visitsN = n => cnt(n, 'візит', 'візити', 'візитів'), monthsN = n => cnt(n, 'місяць', 'місяці', 'місяців');
/** «12 березня», а не цього року ще й рік */
export const day = (s, today) => dm(s) + (s.slice(0, 4) !== today.slice(0, 4) ? ` ${s.slice(0, 4)}` : '');
export const until = (p, today) => p.state === 'cancelled' ? 'Продаж скасовано' : p.state === 'used' ? 'Використано повністю' : p.state === 'expired' ? `Закінчився ${day(p.expires_on, today)}` : p.expires_on ? `Діє до ${day(p.expires_on, today)}` : 'Без терміну';
export const scope = (ids, m) => ids?.length ? ids.map(id => m.services[id]?.name).filter(Boolean).join(', ') || 'Послуги в архіві' : 'Будь-яка послуга';
export const certText = (p, b, today) => `Подарунковий сертифікат, ${b.name}: ${money(p.amount, b.currency)}.${p.for_name ? ` Для: ${p.for_name}.` : ''} Код: ${p.code}. ${p.expires_on ? `Діє до ${day(p.expires_on, today)}. ` : ''}Назвіть код, коли прийдете.${b.address ? ` Адреса: ${b.address}.` : ''}`;

/** Картка сертифіката, яку не соромно показати */
export function CertCard({ p }) {
  const { cfg, today } = useApp(), b = cfg.business, c = coverClass(b.cover);
  return <section class={cx('ps-cert', c !== 'cv-photo' && c)} style={{ '--cfront': '#fff', ...(!b.cover || c === 'cv-photo' ? { '--cfold': '#ECEBFB' } : {}) }} aria-label="Подарунковий сертифікат"><Flower size={270} turn={18} style="position:absolute;right:-104px;top:-92px" />
    <div class="ps-top"><div class="sm">Подарунковий сертифікат</div><div class="t1 cut">{b.name}</div></div>
    <div><div class="ps-sum">{money(p.amount, b.currency)}</div>{p.for_name && <div class="t2" style="margin-top:6px;overflow-wrap:anywhere">Для: {p.for_name}</div>}</div>
    <div class="ps-code"><b>{p.code}</b><span class="xs">{p.expires_on ? `до ${day(p.expires_on, today)}` : 'без терміну'}</span></div></section>;
}
export function CertActions({ p }) {
  const { cfg, today } = useApp(), b = cfg.business, t = certText(p, b, today);
  return <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px"><Btn size="s" icon="share" style="padding:0 10px" onClick={() => share({ title: 'Подарунковий сертифікат', text: t, url: bookingUrl(b.slug) })}>Поділитися</Btn><Btn size="s" kind="card" icon="copy" style="padding:0 10px" onClick={() => copy(`${t} Записатися: ${bookingUrl(b.slug)}`, 'Текст із кодом скопійовано')}>Копіювати</Btn></div>;
}
/** Відвідування кружечками: із галочкою використані */
export const Punch = ({ p }) => p.visits <= 20 ? <div class="ps-dots" aria-hidden="true">{Array.from({ length: p.visits }, (_, i) => <i key={i} class={i < p.used ? 'on' : ''}>{i < p.used && <Icon n="check" s={15} w={2.6} />}</i>)}</div> : <Part p={p} />;
export const Part = ({ p }) => <div class="ps-part" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, p.left / (p.visits || p.amount) * 100))}%` }} /></div>;

/** Рядок проданого */
export function PassRow({ p, onClick, own }) {
  const { today, cfg } = useApp(), gift = p.kind === 'money', off = p.state !== 'active', title = own ? p.name : p.for_name || p.client_name || 'Сертифікат', T = onClick ? 'button' : 'div';
  return <T {...(onClick && { type: 'button', onClick })} class={cx('ps-row', off && 'off')}><span class="av" style={{ width: 44, height: 44, background: gift ? 'var(--lem)' : 'var(--lil)', color: 'var(--ti)' }}><Icon n={gift ? 'gift' : 'ticket'} s={20} /></span>
    <span class="grow"><span class="t2 cut" style="display:block">{title}</span><span class="sm dim cut" style="display:block">{gift ? (p.code ? p.code + ', ' : '') + until(p, today).toLowerCase() : own ? until(p, today) : `${p.name}, ${until(p, today).toLowerCase()}`}</span></span>
    <span class="ps-left"><b>{gift ? money(p.left, cfg.business.currency) : p.left}</b><span class="xs dim">{gift ? p.left < p.amount && `з ${money(p.amount, cfg.business.currency)}` : `з ${p.visits}`}</span></span></T>;
}

/** Один продаж: скільки лишилося, де списано, скасувати */
export function PassSheet({ id, onClose, onChange }) {
  const { today, cfg, go, cur } = useApp(), m = useMaps(), [p, e, reload] = useLoad(() => rpc('app_pass', { p_pass_id: id }), [id]), [ask, setAsk] = useState(false), c$ = cfg.business.currency, gift = p?.kind === 'money';
  const cancel = async x => { if (await attempt(() => rpc('cancel_pass', { p_pass_id: id, p_cancel: x }), x ? 'Продаж скасовано' : 'Продаж повернуто')) { onChange?.(); onClose(); } };
  const row = (k, v) => v && <div class="ps-kv"><span class="sm dim">{k}</span><span>{v}</span></div>;
  if (ask) return <Confirm title="Скасувати продаж?" text={`${money(p.price, c$)} зникне з виручки за ${day(p.sold_on, today)}, а ${gift ? 'код' : 'абонемент'} перестане діяти. Гроші клієнту поверни окремо.`} yes="Скасувати" onClose={() => setAsk(false)} onYes={() => cancel(true)} />;
  return <Sheet title={p ? gift ? 'Сертифікат' : p.name : 'Завантажую'} sub={p && !gift ? p.client_name : null} onClose={onClose}>
    {!p ? e ? <Fail e={e} retry={reload} /> : <Skeleton h={120} n={2} /> : <div class="col g8">
      {gift ? <><CertCard p={p} />{p.state === 'active' && <CertActions p={p} />}</> : null}
      <section class="card" style="border-radius:20px"><div class="row g8" style="align-items:baseline;flex-wrap:wrap"><span class="h1" style="margin-left:-1px">{gift ? money(p.left, c$) : p.left}</span><span class="dim">{gift ? `лишилося з ${money(p.amount, c$)}` : `${plural(p.left, 'візит лишився', 'візити лишилися', 'візитів лишилося')} з ${p.visits}`}</span></div>{gift ? p.left < p.amount && <Part p={p} /> : <Punch p={p} />}<p class="sm dim" style="margin-top:12px">{until(p, today)}</p></section>
      <section class="card" style="border-radius:20px;padding:4px 16px">{row('Продано', `${day(p.sold_on, today)}, ${money(p.price, c$)}`)}{row(gift ? 'Клієнт' : 'На що діє', gift ? p.client_name : scope(p.service_ids, m))}{row('Нотатка', p.note)}</section>
      {p.uses.length > 0 && <section class="card" style="border-radius:20px;padding:12px 16px 4px"><h3 class="sm dim">Де списано</h3>{p.uses.map(u => <button type="button" class="ps-use" key={u.id} onClick={() => { onClose(); if (cur.name !== 'visit' || cur.p.id !== u.visit_id) go('visit', { id: u.visit_id }); }}><span class="grow"><span class="t2 cut" style="display:block;font-size:15px">{day(u.local_start.slice(0, 10), today)}{u.status === 'no_show' && ', не прийшов'}</span><span class="sm dim cut" style="display:block">{gift && u.client_name + ', '}{u.service}</span></span>{gift && <span class="t2">{money(u.amount, c$)}</span>}<Icon n="next" s={16} /></button>)}</section>}
      {p.state === 'cancelled' ? <Btn kind="card" size="s" onClick={() => cancel(false)}>Повернути продаж</Btn> : p.uses.length ? <p class="sm dim" style="padding:4px">Продаж уже не скасувати, бо з нього списано. Спершу поверни списане на екранах цих записів.</p> : <Btn kind="card" size="s" class="red" onClick={() => setAsk(true)}>Скасувати продаж</Btn>}
    </div>}</Sheet>;
}

/** Клієнт: знайти серед знайомих або вписати нового. v = {client} | {name, phone} */
export function ClientPick({ v, set, bad }) {
  const { biz } = useApp(), [l, setL] = useState([]), nm = v.name.trim(), dg = v.phone.replace(/\D/g, ''), q = v.client ? '' : nm.length > 1 ? nm : dg.length > 5 ? dg.replace(/^(38)?0/, '') : '';
  useEffect(() => { if (!q) return setL([]); let on = true; const t = setTimeout(() => rpc('app_clients', { p_business_id: biz.id, p_query: q, p_sort: 'recent', p_limit: 4, p_offset: 0 }).then(r => on && setL(r), () => on && setL([])), 250); return () => { on = false; clearTimeout(t); }; }, [q]);
  if (v.client) return <div class="vrow" style="background:var(--card);padding:12px 8px 12px 14px"><Ava name={v.client.name} t={tint(0)} /><span class="grow"><span class="t2 cut" style="display:block">{v.client.name}</span><span class="sm dim" style="display:block">{v.client.phone ? phoneFmt(v.client.phone) : 'Без телефону'}</span></span><Round icon="x" label="Обрати іншого клієнта" onClick={() => set({ client: null })} /></div>;
  return <div class="col g8"><Field label="Імʼя" value={v.name} onInput={x => set({ name: x })} error={bad.name} placeholder="Знайди або впиши нове" autocomplete="off" maxLength={120} />
    {l.length > 0 && <div class="card" style="padding:4px 14px;border-radius:20px" role="group" aria-label="Знайомі клієнти">{l.map((c, i) => <button type="button" key={c.id} class="row g12" style={{ width: '100%', minHeight: 52, borderTop: i ? '1px solid var(--line)' : 0 }} onClick={() => set({ client: c, name: '', phone: '' })}><Ava name={c.name} t={tint(i)} s={36} /><span class="t2 grow cut">{c.name}</span><span class="sm dim" style="white-space:nowrap">{phoneFmt(c.phone)}</span></button>)}</div>}
    <PhoneField label="Телефон, необовʼязково" value={v.phone} onInput={x => set({ phone: x })} error={bad.phone} auto="off" /></div>;
}
