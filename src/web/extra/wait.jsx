// Список очікування: «Повідомити, коли звільниться». Показується на кроці 2, якщо заклад увімкнув (biz.waitlist)
import { unq } from '../../shared/tr.js';
import './wait.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc, store } from '../../shared/api.js';
import { Btn, Icon, Round, Segmented, Sheet, Skeleton, Lily, cx, toast } from '../../shared/ui.jsx';
import { addDays, diffDays, dm, WDF, wd } from '../../shared/dates.js';
import { BASE, bookUrl, call, EMBED, errVy, href, mailErr, nb, outside, phoneErr, phoneFull } from '../lib.js';
import { Fail, Field2, Mark, Phone, Title } from '../parts.jsx';
import { seo } from '../seo.js';

export const PART = { any: 'у будь-який час', morning: 'вранці', day: 'вдень', evening: 'увечері' };
const HINT = { any: 'Підійде будь-який вільний час', morning: 'До 12:00', day: 'Від 12:00 до 17:00', evening: 'Після 17:00' };
/** «12 січня», «12–18 січня», «30 січня – 5 лютого» */
export const span = (a, b) => a === b ? nb(dm(a)) : a.slice(0, 7) === b.slice(0, 7) ? nb(`${+a.slice(8)}–${dm(b)}`) : `${nb(dm(a))} – ${nb(dm(b))}`;

// Де людина вже чекає: памʼятає лише цей браузер, щоб можна було передумати без листа
const KEY = 'hdk.wait', mine = (biz, today) => (store.get(KEY) || []).filter(x => x?.t && x.b === biz && x.to >= today);
const keep = row => store.set(KEY, [row, ...(store.get(KEY) || []).filter(x => x?.t !== row.t && Date.parse(x?.to) > Date.now() - 864e5)].slice(0, 10));
const drop = t => store.set(KEY, (store.get(KEY) || []).filter(x => x?.t !== t));

export function WaitJoin({ biz, items, list, who, day, today, last, f, setF, sl }) {
  const [open, setOpen] = useState(false), [ask, setAsk] = useState(null), [, redraw] = useState(0), inline = EMBED === 'inline', btn = useRef();
  if (!biz.waitlist || !list.length) return null;
  const here = mine(biz.id, today), near = sl?.nearest(today), none = day ? !sl?.day(day).busy && !sl?.day(day).list.length : near === null;
  const form = <Join {...{ biz, items, list, who, day, today, last, f, setF }} close={() => { setOpen(false); redraw(n => n + 1); }} />;
  const leave = async t => { try { await rpc('leave_waitlist', { p_token: t }, { auth: false }); } catch (e) { if (e.code !== 'NOT_FOUND') return toast(errVy(e)); } drop(t); setAsk(null); toast('Готово, більше не чекаєте'); };
  return <section class="wt" aria-label="Список очікування">
    {here.map(x => <div class="wt-on" key={x.t}><Icon n="hourglass" s={20} /><span class="grow"><span class="t2" style="display:block">Ви чекаєте на вільний час</span><span class="sm" style="display:block;margin-top:2px;overflow-wrap:anywhere">{x.what}, {span(x.from, x.to)}</span>
      {ask === x.t ? <span class="wt-ask"><button type="button" class="chip" onClick={() => leave(x.t)}>Так, не чекаю</button><button type="button" class="quiet" onClick={() => setAsk(null)}>Ні</button></span> : <button type="button" class="quiet wt-q" onClick={() => setAsk(x.t)}>Більше не чекаю</button>}</span></div>)}
    {inline && open ? <div class="card wt-in">{form}</div> : <button type="button" ref={btn} class={cx('wt-c', none && 'hot')} aria-haspopup={inline ? undefined : 'dialog'} onClick={() => setOpen(true)}><span class="av"><Icon n="hourglass" s={20} /></span><span class="grow"><span class="t2" style="display:block">{here.length ? 'Чекати ще на інші дні' : 'Немає зручного часу?'}</span><span class="sm dim" style="display:block;margin-top:2px">Повідомимо, коли звільниться</span></span><Icon n="next" s={20} /></button>}
    {!inline && open && <Sheet title="Повідомити, коли звільниться" onClose={() => { setOpen(false); redraw(n => n + 1); }}>{form}</Sheet>}
  </section>;
}

function Join({ biz, items, list, who, day, today, last, f, setF, close }) {
  const max = diffDays(today, last), [from, setFrom] = useState(day || today), [len, setLen] = useState(day ? 1 : 7), [part, setPart] = useState('any'), [agree, setAgree] = useState(false), [tried, setTried] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null), top = useRef(), trap = useRef();
  const to = [addDays(from, len - 1), last].sort()[0], st = who !== 'any' && biz.staff.find(x => x.id === who), put = p => { setErr(''); setF(x => ({ ...x, ...p })); };
  const mail = f.email.trim(), ph = f.phone.d, nameE = f.name.trim().length > 1 ? '' : 'Напишіть, як до вас звертатися', mailE = mail ? mailErr(f.email) : '', phE = ph ? phoneErr(f.phone) : '', noE = !mail && !ph ? 'Залиште пошту або телефон, щоб ми могли повідомити' : '';
  useEffect(() => { if (done) top.current?.focus({ preventScroll: true }); }, [done]);
  const send = async () => {
    if (busy) return;
    if (nameE || mailE || phE || noE || !agree) { setTried(true); setTimeout(() => { const el = document.getElementById(nameE ? 'w-name' : mailE || noE ? 'w-mail' : phE ? 'w-phone' : 'w-agree'); el?.focus(); el?.scrollIntoView({ block: 'center' }); }, 0); return; }
    if (trap.current?.checked) return setErr('Не вдалося зберегти. Зателефонуйте, будь ласка, у заклад.');
    setBusy(true); setErr('');
    try {
      const r = await call('join_waitlist', { p_business_id: biz.id, p_client: { name: f.name.trim(), ...(ph && { phone: phoneFull(f.phone) }), ...(mail && { email: mail.toLowerCase() }) }, p_items: items, p_from: from, p_to: to, p_part: part });
      if (r.token) keep({ t: r.token, b: biz.id, what: list.map(s => s.name).join(', '), from, to });
      setDone(r);
    } catch (e) { setErr((e.code === 'BAD_INPUT' ? /phone/.test(e.detail) ? 'Перевірте номер телефону' : /email/.test(e.detail) ? 'Перевірте адресу пошти' : errVy(e) : errVy(e)) + '.'); }
    finally { setBusy(false); }
  };
  if (done) return <div class="wt-done" role="status"><Lily size={72} disc bloom check /><h3 class="h2" ref={top} tabIndex={-1} style="margin-top:16px;outline:0">{done.merged ? 'Ви вже в черзі' : 'Ви в списку очікування'}</h3>
    <p class="p dim" style="margin-top:8px">{mail ? <>Щойно зʼявиться вільний час, надішлемо лист на <b class="wt-b">{mail.toLowerCase()}</b>. Записатися можна буде одразу з листа.</> : 'Щойно зʼявиться вільний час, вам зателефонують із закладу.'} Чекаємо {span(from, to)}, {PART[part]}.</p>
    <Btn class="full" style="margin-top:20px;width:100%" onClick={close}>Зрозуміло</Btn></div>;
  const shift = n => { const d = addDays(from, n); setFrom(d < today ? today : d > last ? last : d); };
  return <form class="wt-f" noValidate onSubmit={e => { e.preventDefault(); send(); }}>
    {EMBED === 'inline' && <div class="row g8" style="justify-content:space-between"><h3 class="t1">Повідомити, коли звільниться</h3><Round icon="x" label="Закрити" onClick={close} style="background:var(--mut)" /></div>}
    <p class="sm dim">{list.map(s => s.name).join(', ')}{st ? `. Майстер: ${st.name}` : biz.staff.length > 1 && list.some(s => s.staff.length) ? '. Майстер: будь-хто' : ''}</p>
    <div class="wt-d"><Round icon="back" label="На день раніше" disabled={from <= today} onClick={() => shift(-1)} /><div class="grow" aria-live="polite"><div class="t1">{span(from, to)}</div><div class="sm dim">{len === 1 ? WDF[wd(from) - 1] : `${WDF[wd(from) - 1]} – ${WDF[wd(to) - 1].toLowerCase()}`}</div></div><Round icon="next" label="На день пізніше" disabled={from >= last} onClick={() => shift(1)} /></div>
    {max > 0 && <Segmented label="Скільки днів чекати" value={len} options={[[1, 'Один день'], [7, 'Тиждень'], [14, '2 тижні']]} onChange={setLen} />}
    <div><Segmented label="Частина дня" value={part} options={[['any', 'Будь-коли'], ['morning', 'Ранок'], ['day', 'День'], ['evening', 'Вечір']]} onChange={setPart} /><p class="xs dim" aria-live="polite" style="padding:6px 4px 0">{HINT[part]}</p></div>
    <div class="form">
      <Field2 id="w-name" icon={<Mark n="user" ok={!nameE} a="var(--lil)" />} label="Імʼя" autoComplete="name" maxLength={100} placeholder="Як до вас звертатися" value={f.name} onInput={v => put({ name: v })} error={tried && nameE} />
      <Field2 id="w-mail" icon={<Mark n="mail" ok={mail && !mailE} a="var(--lem)" />} label={ph ? 'Пошта' : 'Електронна пошта'} type="email" inputMode="email" autoComplete="email" placeholder="Лист прийде сам" value={f.email} onInput={v => put({ email: v })} error={tried && (mailE || noE)} />
      <Phone id="w-phone" label={mail ? 'Телефон' : 'Телефон'} icon={<Mark n="phone" ok={ph && !phE} a="var(--blu)" />} value={f.phone} onChange={v => put({ phone: v })} error={tried && phE} />
      <p class="sm dim" style="padding:2px 4px">{mail ? 'Лист надійде автоматично. Час у ньому не заброньовано: хто перший записався, той і прийде.' : ph ? 'Без пошти лист не надійде: коли зʼявиться час, вам зателефонує заклад.' : 'На пошту лист прийде сам, а за номером зателефонує заклад.'}</p>
    </div>
    <label class={cx('ok', tried && !agree && 'bad')}><input id="w-agree" type="checkbox" checked={agree} onChange={e => setAgree(e.currentTarget.checked)} aria-invalid={tried && !agree || undefined} /><i><Icon n="check" s={18} w={2.2} /></i><span>Погоджуюся з обробкою моїх даних. <a class="lnk" href={EMBED ? BASE + '#privacy' : '#privacy'} {...(EMBED ? outside : {})}>Докладніше</a></span></label>
    {tried && !agree && <p class="err" role="alert" style="padding:0 4px 0 42px">Поставте позначку: без згоди ми не можемо зберегти контакти</p>}
    <input ref={trap} type="checkbox" name="confirm_all" tabIndex={-1} aria-hidden="true" style="position:absolute;left:-9999px;opacity:0" />
    {err && <p class="err" role="alert" style="padding:0 4px;text-align:center">{err}</p>}
    <button type="submit" class="btn pri full" style="width:100%" disabled={busy}>{busy ? 'Зберігаємо' : 'Повідомити мене'}</button>
  </form>;
}

/** Сторінка за посиланням із листа: щось одне запитати й підтвердити */
export function Letter({ icon = 'mail', title, children, seoTitle }) {
  useEffect(() => { seo({ title: seoTitle || title }); }, []);
  return <div class="lay" style="justify-content:center"><div class="none wt-l"><span class="av" style="width:64px;height:64px;background:var(--lil)"><Icon n={icon} s={26} /></span><Title class="h2" focus>{title}</Title>{children}</div></div>;
}
/** {d, e, busy, reload, run}: прочитати стан за ключем і змінити його лише кнопкою */
export function useKey(get, set, token) {
  const [s, put] = useState({}), load = () => { put({}); rpc(get, { p_token: token }, { auth: false }).then(d => put({ d }), e => put({ e })); };
  useEffect(load, [token]);
  return { ...s, reload: load, run: async () => { if (s.busy) return; put({ ...s, busy: true }); try { put({ d: await rpc(set, { p_token: token }, { auth: false }), done: true }); } catch (e) { put({ ...s, busy: false }); toast(errVy(e)); } } };
}
export const LetterBusy = ({ e, retry }) => <div class="lay" style="justify-content:center">{e ? <Fail e={e} retry={retry} /> : <div style="width:100%" aria-busy="true"><Skeleton h={260} n={1} /></div>}</div>;

/** Посилання з листа #w=<ключ>: більше не чекати */
export function LeaveWait({ token }) {
  const { d, e, busy, done, reload, run } = useKey('get_wait', 'leave_waitlist', token);
  useEffect(() => { if (done) drop(token); }, [done]);
  if (e?.code === 'NOT_FOUND') return <Letter icon="hourglass" title="Очікування вже завершено"><p class="p dim">Листів про вільний час більше не буде.</p><a class="btn sec" {...href(BASE)}>На головну Hodynka</a></Letter>;
  if (!d) return <LetterBusy e={e} retry={reload} />;
  const back = <a class="btn sec" {...href(bookUrl(d.slug))}>{d.stay ? 'Забронювати' : 'Записатися'}</a>;
  return d.active ? <Letter key="ask" icon="hourglass" title="Більше не чекати?"><p class="p dim"><b class="wt-b">{d.business}</b><br />{d.services || 'Будь-яке житло'}, {span(d.from, d.to)}{!d.stay && `, ${PART[d.part]}`}</p><Btn disabled={busy} onClick={run}>{busy ? 'Хвилинку' : 'Так, більше не чекаю'}</Btn>{back}</Letter>
    : <Letter key="done" icon="check" title={done ? 'Готово, ви більше не чекаєте' : 'Очікування вже завершено'}><p class="p dim">Листів про вільний час від «{unq(d.business)}» більше не буде. {d.stay ? 'Забронювати' : 'Записатися'} можна будь-коли.</p>{back}</Letter>;
}
