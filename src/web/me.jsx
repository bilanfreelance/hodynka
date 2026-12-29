import { useEffect, useRef, useState } from 'preact/hooks';
import { authSettings, getSession, onSession, rpc, sendCode, signInGoogle, signOut, store, verifyCode } from '../shared/api.js';
import { Btn, Icon, Lily, Logo, Segmented, Sheet, Skeleton, cx, toast } from '../shared/ui.jsx';
import { cnt, dayNum, diffDays, full, money, MONS, nowIn, time, initials } from '../shared/dates.js';
import { AFTER, BASE, bookUrl, endLocal, errVy, forget, go, href, mailErr, onDay, phoneErr, phoneFull, phoneParse, remember, saved, savedNext, showPhone, span, useData, visitUrl, whoAll } from './lib.js';
import { CodeBox, Fail, Field2, Hero, Phone, Privacy, Title } from './parts.jsx';
import { againUrl } from './visit.jsx';
/** Проживання показуємо датами, а не годинами */
const hours = v => v.stay ? span(v.stay.from, v.stay.to) : `${time(v.local_start)}–${endLocal(v)}`;
import { seo } from './seo.js';

const MAIL = 'hdk.mail';
const G = <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M18.2 6.2A8.5 8.5 0 1 0 20.500 12.500H13" /></svg>;
export const useSession = () => { const [s, set] = useState(getSession); useEffect(() => onSession(x => set(x)), []); return s; };

export function Me({ error }) {
  const s = useSession(); useEffect(() => seo({ title: 'Мої записи' }), []);
  return s ? <Cabinet key={s.user?.id} user={s.user} /> : <Login error={error} />;
}

function Login({ error }) {
  const [mail, setMail] = useState(() => store.get(MAIL) || ''), [tried, setTried] = useState(false), [sent, setSent] = useState(false), [err, setErr] = useState(error || ''), [google, setGoogle] = useState(false), [pol, setPol] = useState(false), list = savedNext();
  useEffect(() => { authSettings().then(x => setGoogle(!!x?.external?.google), () => {}); }, []);
  const send = async () => { setErr(''); if (mailErr(mail)) { setTried(true); document.getElementById('mail')?.focus(); return; } try { await sendCode(mail); store.set(MAIL, mail.trim().toLowerCase()); setSent(true); window.scrollTo(0, 0); } catch (e) { setErr(errVy(e)); } };
  if (sent) return <Code mail={mail.trim().toLowerCase()} back={() => setSent(false)} />;
  return <div class="lay s1 login"><div class="side"><Hero title={<>Усі ваші<br />записи<br />поруч</>} sub="Увійдіть, щоб переглянути, перенести чи повторити" /></div>
    <div class="main"><div class="body first"><div class="top"><a style="text-decoration:none" {...href(BASE)} aria-label="Hodynka, на головну"><Logo s={28} t={20} /></a></div>
      {list.length > 0 && <div style="margin-bottom:24px"><div class="sech" style="margin-top:12px"><h2 class="h2">Записи з цього браузера</h2></div><div class="col g8">{list.map(b => <a key={b.v} class="row-b" {...href(visitUrl(b.v, b.t))}><Icon n="calendar" /><span class="grow"><span class="t2 cut" style="display:block">{b.business}</span><span class="sm cut" style="display:block;color:var(--ti2)">{full(b.local)}, {b.local.slice(11)}</span></span><Icon n="next" s={20} /></a>)}</div></div>}
      <div class="only-d" style="margin:0 4px 16px"><h2 class="h2">Вхід або новий кабінет</h2></div>
      <form class="form" noValidate onSubmit={e => { e.preventDefault(); document.getElementById('send')?.click(); }}>
        {google && <Btn onClick={() => signInGoogle(BASE).catch(e => setErr(errVy(e)))}>{G}Продовжити з Google</Btn>}
        <Field2 id="mail" type="email" inputMode="email" autoComplete="email" label="Електронна пошта" placeholder="name@example.com" value={mail} onInput={v => { setMail(v); setErr(''); }} error={(tried && mailErr(mail)) || err} />
        <Btn id="send" kind={google && !mail ? 'sec' : 'pri'} class={google && mail ? 'dark' : ''} onClick={send}>Надіслати лист для входу</Btn><button type="submit" hidden />
      </form>
      <p class="sm dim" style="margin:14px 4px 4px;text-align:center">Ще немає акаунта? Він створиться під час входу</p><div style="display:flex;justify-content:center"><button type="button" class="quiet" onClick={() => setPol(true)}>Що ми зберігаємо</button></div>
    </div></div>{pol && <Privacy onClose={() => setPol(false)} />}</div>;
}

function Code({ mail, back }) {
  const [code, setCode] = useState(''), [err, setErr] = useState(''), [wait, setWait] = useState(true), [busy, setBusy] = useState(false), r = useRef();
  useEffect(() => { r.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setWait(false), 60000); return () => clearTimeout(t); }, [wait]);
  const enter = async (c = code) => { if (busy || c.length < 6) return; setBusy(true); setErr(''); try { await verifyCode(mail, c); } catch (e) { setErr(errVy(e)); setCode(''); setBusy(false); r.current?.focus(); } };
  return <div class="lay s4"><div class="side"><Hero class="codeh" title={<>Перевірте<br />пошту</>} back={['Назад, змінити пошту', back]} lily={{ turn: 0 }} /></div><div class="main"><div class="body first mid">
    <div class="only-d" style="margin-bottom:24px"><button type="button" class="quiet" style="padding-left:0" onClick={back}><Icon n="back" s={18} />Змінити пошту</button></div>
    <p style="margin:20px 4px 16px;font-size:16px;line-height:23px;color:var(--ink2)">Лист надіслано на <b style="font-weight:600;color:var(--ink);overflow-wrap:anywhere">{mail}</b>. Введіть код із листа.</p>
    <CodeBox el={r} code={code} bad={!!err} onCode={c => { setErr(''); setCode(c); if (c.length === 6) enter(c); }} />
    {err && <p class="err" role="alert" style="padding:8px 4px 0">{err}</p>}
    <Btn class="full" style="margin-top:16px" busy={busy} disabled={code.length < 6} onClick={() => enter()}>Увійти</Btn>
    <div style="min-height:48px;margin-top:8px;display:flex;align-items:center;justify-content:center">{wait ? <p class="sm dim" style="text-align:center">Лист може потрапити у «Спам». Надіслати ще раз можна за хвилину</p> : <Btn kind="card" class="xs" style="background:transparent" onClick={async () => { try { await sendCode(mail); setWait(true); toast('Новий лист у дорозі'); } catch (e) { setErr(errVy(e)); } }}>Надіслати ще раз</Btn>}</div>
  </div></div></div>;
}

function Profile({ me, onDone, first }) {
  const d = (() => { try { return JSON.parse(sessionStorage.getItem('hdk.draft')) || {}; } catch { return {}; } })(), c = me?.customer;
  const [name, setName] = useState(c?.name || d.name || me?.user?.name || ''), [ph, setPh] = useState(c?.phone ? phoneParse(c.phone, '380') : d.phone || { cc: '380', d: '' }), [tried, setTried] = useState(false), [err, setErr] = useState('');
  const nE = name.trim().length < 2 ? 'Напишіть, як до вас звертатися' : '', pE = ph.d ? phoneErr(ph) : '';
  const save = async () => { if (nE || pE) return setTried(true); try { await rpc('register_customer', { p_name: name.trim(), p_phone: phoneFull(ph) || null, p_email: getSession()?.user?.email || null }); await onDone({ name: name.trim(), phone: phoneFull(ph) || c?.phone || null }); } catch (e) { setErr(errVy(e)); } };
  return <form class="form" noValidate onSubmit={e => { e.preventDefault(); document.getElementById('save')?.click(); }}><Field2 id="name" label="Імʼя" autoComplete="name" maxLength={100} placeholder="Як до вас звертатися" value={name} onInput={setName} error={tried && nE} /><Phone label={first ? 'Телефон' : 'Телефон'} value={ph} onChange={setPh} error={tried && pE} />{err && <p class="err" role="alert">{err}</p>}<Btn id="save" style="margin-top:8px" onClick={save}>{first ? 'Готово' : 'Зберегти'}</Btn><button type="submit" hidden /></form>;
}

const loadMe = async () => { try { return await rpc('app_me'); } catch (e) { if (e.status !== 404) throw e; return { user: {}, businesses: [] }; } };
function Cabinet({ user }) {
  const { d: me, e: meE, reload: meAgain, set: setMe } = useData('me', loadMe), ready = me && me.customer !== null;
  const up = useData(ready ? 'my.next' : null, () => rpc('my_bookings', { p_scope: 'upcoming' })), old = useData(ready ? 'my.past' : null, () => rpc('my_bookings', { p_scope: 'past', p_limit: 20 }));
  const loose = () => saved().filter(x => !x.claimed && x.status !== 'cancelled');
  const [tab, setTab] = useState('next'), [open, setOpen] = useState(null), [menu, setMenu] = useState(false), [sheet, setSheet] = useState(''), [gone, setGone] = useState(''), [more, setMore] = useState(null), [local, setLocal] = useState(loose), [skip, setSkip] = useState(false);
  const next = up.d && [...up.d].sort((a, b) => a.starts_at < b.starts_at ? -1 : 1), past = old.d, name = me?.customer?.name || me?.user?.name || '', first = name.split(/\s+/)[0];
  const refresh = () => { up.reload(); old.reload(); };
  const claim = async list => { let ok = 0, bad = ''; for (const x of list) { try { const v = await rpc('claim_booking', { p_manage_token: x.t }); remember(v, x.t, { claimed: true }); ok++; } catch (e) { if (['ALREADY_CLAIMED', 'NOT_FOUND'].includes(e.code)) remember.mark(x.v); bad = errVy(e); } } setLocal(loose()); if (ok) refresh(); toast(ok ? cnt(ok, 'запис додано', 'записи додано', 'записів додано') + ' у кабінет' : bad); };
  useEffect(() => { store.set(MAIL, null); }, []);
  // Людина натиснула «Зберегти в мій кабінет» і пішла входити: завершуємо саме це
  useEffect(() => { if (!ready) return; const a = store.get(AFTER); if (!a) return; store.set(AFTER, null); const x = Date.now() - a.t < 36e5 && loose().find(y => y.v === a.v); if (x) claim([x]); }, [ready]);
  useEffect(() => { if (!menu) return; const f = e => { if (e.key === 'Escape') { e.preventDefault(); setMenu(false); document.getElementById('ava')?.focus(); } }; window.addEventListener('keydown', f, true); return () => window.removeEventListener('keydown', f, true); }, [menu]);
  if (meE && !me) return <div class="lay" style="justify-content:center"><Fail e={meE} retry={meAgain} /></div>;
  if (!me) return <div class="lay cab" aria-busy="true"><div class="main"><div class="body first"><header class="top"><a style="text-decoration:none" {...href(BASE)} aria-label="Hodynka, на головну"><Logo s={28} t={20} /></a></header><div style="margin-top:28px"><Skeleton h={120} n={3} /></div></div></div></div>;
  if (me.customer === null) return <div class="lay s4"><div class="side"><Hero class="codeh" title={<>Будьмо<br />знайомі</>} lily={{ turn: 0 }} /></div><div class="main"><div class="body first mid"><div class="sech" style="margin-top:20px"><h2 class="h2">Як до вас звертатися?</h2></div><p class="p dim" style="margin:-8px 4px 16px">Підставимо ці дані в наступні записи.</p><Profile first me={me} onDone={c => setMe({ ...me, customer: c })} /><div style="display:flex;justify-content:center;margin-top:8px"><button type="button" class="quiet" onClick={() => signOut()}>Вийти</button></div></div></div></div>;

  const cancelled = (v, st) => { setGone(st === 'cancelled' ? `Запис на ${onDay(v.local_start)} скасовано` : 'Запит на скасування надіслано закладу'); up.set((up.d || []).filter(x => st !== 'cancelled' || x.visit_id !== v.visit_id).map(x => x.visit_id === v.visit_id ? { ...x, status: st } : x)); old.reload(); };
  const places = []; [...(next || []), ...(past || [])].forEach(v => { if (!places.some(p => p.slug === v.slug)) places.push(v); });
  const cur = next?.some(v => v.visit_id === open) ? open : next?.[0]?.visit_id, alt = v => places.findIndex(p => p.slug === v.slug) % 2 === 1;
  const box = <div style="position:relative;z-index:9"><button type="button" id="ava" class="rb" aria-label={(first || 'Акаунт') + ', меню акаунта'} aria-haspopup="true" aria-expanded={menu} onClick={() => setMenu(!menu)} style="background:var(--lil);color:var(--ti);font-weight:600">{name ? initials(name).slice(0, 1) : <Icon n="user" />}</button>
    {menu && <><div style="position:fixed;inset:0;background:var(--dim);opacity:.6;z-index:8;animation:h-fade .2s" onClick={() => setMenu(false)} /><div class="menu" role="dialog" aria-label="Акаунт"><p class="t1" style="margin:0 8px;overflow-wrap:anywhere">{name || 'Ваш кабінет'}</p><p class="sm dim" style="margin:2px 8px 16px;overflow-wrap:anywhere">{user?.email}{me?.customer?.phone && <><br />{showPhone(me.customer.phone)}</>}</p><div class="col g8"><Btn kind="sec" class="m" onClick={() => { setMenu(false); setSheet('edit'); }}>Імʼя й телефон</Btn><Btn kind="sec" class="m" onClick={async () => { forget(x => x.claimed); await signOut(); }}>Вийти з акаунта</Btn><button type="button" class="quiet" style="color:var(--red)" onClick={() => { setMenu(false); setSheet('del'); }}>Видалити акаунт</button></div></div></>}</div>;
  const again = v => <a class="btn sec s" style="margin-top:12px" aria-label={'Записатися знову: ' + v.business + ', ' + v.items.map(i => i.service).join(', ')} {...href(againUrl(v))}>Записатися знову</a>;
  return <div class="lay cab"><div class="main"><div class="body first">
    <header class="top"><a style="text-decoration:none" {...href(BASE)} aria-label="Hodynka, на головну"><Logo s={28} t={20} /></a>{box}</header>
    <div style="margin:20px 4px">{first && <p class="dim" style="margin-bottom:4px">{first}</p>}<Title class="h1">Ваші записи</Title></div>
    <div class="cols"><div>
      <div class="seg56"><Segmented label="Які записи показати" value={tab} options={[['next', 'Майбутні'], ['past', 'Минулі']]} onChange={t => { setTab(t); setGone(''); }} /></div>
      {local.length > 0 && !skip && <div class="note" style="margin-top:16px;flex-direction:column;gap:12px;border-radius:28px;padding:16px"><span><b class="t2">{cnt(local.length, 'запис', 'записи', 'записів')} з цього браузера ще не в кабінеті</b><br />{local.slice(0, 3).map(x => x.business + ', ' + full(x.local).split(', ')[1]).join('; ')}</span><div class="row g8"><Btn class="xs dark" onClick={() => claim(local)}>Зберегти в моїх записах</Btn><button type="button" class="quiet" style="color:var(--ti)" onClick={() => setSkip(true)}>Не зараз</button></div></div>}
      {up.off && <p class="note soft" style="margin-top:16px"><Icon n="wifi" s={20} /><span>Немає інтернету, показуємо збережене</span></p>}
      {gone && <p class="note soft in" role="status" style="margin-top:16px;align-items:center;min-height:52px"><Icon n="check" s={20} /><span>{gone}</span></p>}
      <div class="col g8" style="margin-top:16px">
        {tab === 'next' ? up.e && !next ? <Fail e={up.e} retry={up.reload} /> : !next ? <Skeleton h={120} n={2} /> : next.length ? next.map(v => v.visit_id === cur ? <Card key={v.visit_id} v={v} alt={alt(v)} off={up.off} done={cancelled} stale={refresh} /> : <button type="button" class="vr" key={v.visit_id} aria-expanded="false" onClick={() => setOpen(v.visit_id)}><Tile v={v} alt={alt(v)} /><span class="grow"><span class="t2 cut" style="display:block">{v.business}</span><span class="sm dim cut" style="display:block">{v.stay ? hours(v) : time(v.local_start)}, {whoAll(v)[0]?.split(/\s+/)[0] || v.items[0]?.service}</span></span><Icon n="down" s={20} /></button>)
          : <section class="hero gone free in"><Lily core="var(--blu)" front="var(--card)" /><span /><div><h2 class="h2">Майбутніх записів немає</h2><p class="p" style="margin:6px 0 16px">Нові записи зʼявляться тут самі.</p>{places[0] ? <a class="btn pri" {...href(bookUrl(places[0].slug))}><span class="cut">{rent(places[0]) ? 'Забронювати знову' : 'Записатися знову'}</span></a> : <p class="sm">Щоб записатися, відкрийте посилання свого закладу.</p>}</div></section>
        : old.e && !past ? <Fail e={old.e} retry={old.reload} /> : !past ? <Skeleton h={136} n={3} /> : past.length ? <>{[...past, ...(more?.list || [])].map(v => <article class="card" key={v.visit_id} style="padding:12px"><div class="row" style="gap:14px"><Tile v={v} alt={alt(v)} off={v.status === 'cancelled'} /><div class="grow"><h3 class="t2 cut">{v.business}</h3><p class="sm dim cut">{v.items.map(i => i.service).join(', ')}{whoAll(v).length === 1 ? ', ' + whoAll(v)[0].split(/\s+/)[0] : ''}</p></div><span class="t2" style="white-space:nowrap;padding-right:8px">{v.status === 'cancelled' ? <span class="sm dim">Скасовано</span> : (!v.total && v.covered > 0 ? 'Оплачено' : money(v.total, v.currency))}</span></div>{again(v)}</article>)}
          {past.length === 20 && !more?.end && <Btn kind="card" onClick={async () => { const l = more?.list || [], z = l[l.length - 1] || past[past.length - 1]; try { const r = await rpc('my_bookings', { p_scope: 'past', p_limit: 20, p_before: z.starts_at }); setMore({ list: [...l, ...r], end: r.length < 20 }); } catch (e) { toast(errVy(e)); } }}>Показати давніші</Btn>}</>
          : <p class="p dim" style="padding:24px 4px;text-align:center">Минулих візитів ще немає</p>}
      </div></div>
      {places.length > 0 && <div><div class="sech" style="margin-bottom:12px"><h2 class="h2">Улюблені заклади</h2></div><div class="favs">{places.slice(0, 6).map((p, i) => <a key={p.slug} class={cx('fav', i % 2 && 'alt')} aria-label={(rent(p) ? 'Забронювати: ' : 'Записатися: ') + p.business} {...href(bookUrl(p.slug))}><Icon n="sparkle" s={24} /><span><span class="t2 clamp2">{p.business}</span><span class="sm dim cut" style="display:block">{rent(p) ? 'Забронювати' : 'Записатися'}</span></span></a>)}</div></div>}
    </div></div></div>
    {sheet === 'edit' && <Sheet title="Імʼя й телефон" sub="Підставимо їх у наступні записи" onClose={() => setSheet('')}><Profile me={me} onDone={c => { setMe({ ...me, customer: c }); setSheet(''); toast('Збережено'); }} /></Sheet>}
    {sheet === 'del' && <Sheet title="Видалити акаунт?" onClose={() => setSheet('')} footer={<><Btn kind="sec" class="grow m" onClick={() => setSheet('')}>Залишити</Btn><Btn class="kill m grow" onClick={async () => { try { await rpc('delete_my_account'); forget(x => x.claimed); await signOut(); toast('Акаунт видалено'); } catch (e) { toast(errVy(e)); } }}>Видалити</Btn></>}><p class="p">Кабінет і вхід за {user?.email} зникнуть, повернути їх не можна. Записів у закладах це не скасовує: якщо майбутні візити не потрібні, спершу скасуйте їх.</p>{me?.businesses?.length > 0 && <p class="note warn" style="margin-top:12px"><Icon n="store" s={20} /><span>Цей вхід працює і в застосунку для бізнесу: {me.businesses.map(b => b.name).join(', ')}. Доступ до нього теж зникне, а бізнес, де ви єдиний власник, зупиниться.</span></p>}</Sheet>}
  </div>;
}
/** Житло за ніч або місце на годину: тут бронюють, а не записуються */
const rent = v => !!(v.stay || v.place);
const Tile = ({ v, alt, off }) => <span class={cx('tile', alt && 'alt', off && 'off')}><span class="t1" style="line-height:22px">{dayNum(v.local_start)}</span><span class="xs">{MONS[+v.local_start.slice(5, 7) - 1]}</span></span>;
const soon = v => { const n = diffDays(nowIn().slice(0, 10), v.local_start.slice(0, 10)); return n <= 0 ? 'Сьогодні' : n === 1 ? 'Завтра' : 'Через ' + cnt(n, 'день', 'дні', 'днів'); };

function Card({ v, alt, off, done, stale }) {
  const [ask, setAsk] = useState(false), late = Date.now() > Date.parse(v.change_until || v.starts_at), asked = v.status === 'cancel_requested', on = Date.parse(v.starts_at) <= Date.now(), who = whoAll(v);
  const cancel = async () => { try { const r = await rpc('cancel_booking', { p_visit_id: v.visit_id }); setAsk(false); done(v, r.status); } catch (e) { toast(errVy(e)); setAsk(false); stale(); } };
  return <section class={cx('vc', alt && 'alt')} aria-label={v.business + ', ' + full(v.local_start)}><Lily /><p class="pill">{asked ? 'Чекаємо на скасування' : v.pay_until ? 'Чекає на оплату' : on ? 'Візит триває' : soon(v)}</p>
    <div style="padding:32px 4px 0"><p class="sm" style="color:var(--ti2)">{full(v.local_start)}</p><p class="hr" style={v.stay && 'font-size:32px;line-height:38px'}>{hours(v)}</p><h3 class="t1" style="margin-top:14px;overflow-wrap:break-word">{v.business}</h3>{v.address && <p class="p w5" style="color:var(--ti2);margin-top:2px">{v.address}</p>}<hr />
      <div class="row p w5" style="justify-content:space-between;align-items:flex-start;gap:12px"><div>{v.items.map(i => <div key={i.item_id}>{i.service}</div>)}{who.length > 0 && <div style="color:var(--ti2)">{who.join(', ')}</div>}</div><div class="t2" style="white-space:nowrap">{!v.total && v.covered > 0 ? 'Оплачено' : money(v.total, v.currency)}</div></div></div>
    {ask ? <div role="alertdialog" aria-label="Скасувати запис?" class="in" style="margin-top:16px;border-radius:20px;background:var(--card);color:var(--ink);padding:16px 12px 12px"><h4 class="t1" style="margin:0 4px">{late ? 'Попросити скасувати?' : 'Скасувати запис?'}</h4><p class="p dim" style="margin:4px 4px 14px">{late ? 'Онлайн змінити цей запис уже не можна, скасування підтвердить заклад.' : v.stay ? 'Ці дати одразу стануть вільними для інших.' : 'Цей час одразу стане вільним для інших.'}</p><div class="two"><Btn kind="sec" class="m" style="background:var(--mut)" onClick={() => setAsk(false)}>Залишити</Btn><Btn class="m kill" onClick={cancel}>{late ? 'Попросити' : 'Так, скасувати'}</Btn></div></div>
      : v.pay_until ? <a class="btn pri full" style="margin-top:16px" {...href(BASE + '#me/' + v.visit_id)}>Перейти до оплати</a>
      : <div class={asked || on || late ? '' : 'two'} style="margin-top:16px;display:grid;gap:8px">{!asked && !on && !late && <a class="btn sec m" {...href(BASE + '#me/' + v.visit_id + '/move')} aria-label={(v.stay ? 'Змінити бронювання: ' : 'Перенести запис: ') + v.business}>{v.stay ? 'Змінити' : 'Перенести'}</a>}{!asked && !on && <Btn kind="sec" class="m red" style="background:var(--card)" disabled={off} onClick={() => setAsk(true)}>{late ? 'Попросити скасувати' : 'Скасувати'}</Btn>}<a class="btn m" style="height:44px;grid-column:1/-1;font-size:14px" {...href(BASE + '#me/' + v.visit_id)}>{rent(v) ? 'Деталі бронювання' : 'Деталі запису'}</a></div>}
  </section>;
}
