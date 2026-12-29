// Групові заняття й курси на сторінці клієнта: розклад по днях, картка заняття з контактами, вибір іншої дати
import './classes.css'; import { useEffect, useState } from 'preact/hooks';
import { Btn, Icon, Round, Sheet, Skeleton, cx, toast } from '../shared/ui.jsx'; import { coverClass, isPhoto } from '../shared/photo.jsx';
import { addDays, cnt, dm, dur as len, full, money, nowIn, toUtc, WDF, wd } from '../shared/dates.js';
import { EMBED, call, errVy, onDay, saved, tell } from './lib.js'; import { BizHero, Head, Steps } from './parts.jsx'; import { Row, Sum$, SumBox } from './lines.jsx'; import { thumbUrl } from '../shared/config.js'; import { AboutBar, MyLink, Contacts, Mine, settle, useContacts } from './book.jsx'; import { Done } from './visit.jsx'; import { useFriend, useHints } from './extra/plus.jsx';

export const seatsT = n => cnt(n, 'місце', 'місця', 'місць');
export const hasClasses = biz => !!(biz.classes?.sessions.length || biz.classes?.courses.length);
const hm = s => s.slice(11, 16), priceOf = (biz, s) => biz.classes.services.find(x => x.id === s.service_id)?.price || 0;
const Left = ({ n }) => <span class={cx('cl-n', n < 1 ? 'no' : n < 4 && 'few')}>{n < 1 ? 'місць немає' : n < 4 ? `лишилося ${n}` : `вільно ${n}`}</span>;
/** Дні курсу словами: «Ср і Пт о 19:00» */
export const courseDays = dates => { const by = new Map(); dates.forEach(d => { const k = wd(d.slice(0, 10)) + hm(d); by.set(k, [wd(d.slice(0, 10)), hm(d)]); }); const l = [...by.values()].sort((a, b) => a[0] - b[0]); if (l.length > 4) return ''; const same = l.every(x => x[1] === l[0][1]), n = x => ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'][x[0] - 1]; return same ? `${l.map(n).join(', ')} о ${l[0][1]}` : l.map(x => `${n(x)} о ${x[1]}`).join(', '); };

/** Розклад. open({ s: заняття } | { c: курс }) */
export function ClassList({ biz, open, only, now = nowIn(biz.tz) }) {
  const { services, sessions, courses } = biz.classes, [svc, setSvc] = useState(only || ''), [more, setMore] = useState(7), today = now.slice(0, 10), list = sessions.filter(s => !svc || s.service_id === svc), days = [...new Set(list.map(s => s.local_start.slice(0, 10)))], cur = biz.currency, named = services.filter(x => sessions.some(s => s.service_id === x.id));
  return <div class="cl">{!only && courses.length > 0 && <section aria-label="Курси"><h2 class="t1 cl-h">Курси</h2><div class="col g8">{courses.map(c => <button type="button" key={c.id} class="cl-c" disabled={c.free < 1} onClick={() => open({ c })}><span class="grow"><span class="t1" style="display:block">{c.name}</span><span class="sm" style="display:block">{[c.left < c.lessons ? `уже йде, лишилося ${cnt(c.left, 'заняття', 'заняття', 'занять')}` : `${cnt(c.lessons, 'заняття', 'заняття', 'занять')}, з ${dm(c.dates[0])}`, courseDays(c.dates), c.staff].filter(Boolean).join('. ')}</span></span><span class="cl-r"><b class="t2">{money(c.price, cur)}</b><Left n={c.free} /></span></button>)}</div></section>}
    {list.length > 0 && <section aria-label="Розклад">{!only && courses.length > 0 && <h2 class="t1 cl-h">Розклад занять</h2>}
      {!only && named.length > 1 && <div class="cl-f" role="group" aria-label="Яке заняття">{[{ id: '', name: 'Усі' }, ...named].map(x => <button type="button" key={x.id} aria-pressed={svc === x.id} onClick={() => setSvc(x.id)}>{x.name}</button>)}</div>}
      {days.slice(0, more).map(d => <div key={d} class="cl-d"><h3 class="sm">{d === today ? 'Сьогодні' : d === addDays(today, 1) ? 'Завтра' : WDF[wd(d) - 1]}, {dm(d)}</h3>{list.filter(s => s.local_start.slice(0, 10) === d).map(s => { const n = s.capacity - s.taken; return <button type="button" key={s.id} class="cl-s" onClick={() => open({ s })}>{s.photo && <img class="cl-i" src={thumbUrl(s.photo)} alt="" loading="lazy" decoding="async" />}<span class="cl-t"><b class="t1">{hm(s.local_start)}</b><span class="xs dim">{hm(s.local_end)}</span></span><span class="grow"><span class="t2" style="display:block">{s.name}</span><span class="sm dim cut" style="display:block">{s.staff}</span></span><span class="cl-r"><b class="t2">{money(priceOf(biz, s), cur)}</b><Left n={n} /></span></button>; })}</div>)}
      {days.length > more && <Btn kind="sec" class="m full" style="margin-top:12px" onClick={() => setMore(more + 7)}>Показати далі</Btn>}</section>}
    {!list.length && (only || !courses.length) && <p class="p dim" style="padding:16px 4px">Найближчих занять поки немає.</p>}</div>;
}

/** Окрема сторінка розкладу (заклад, де є й оренда) */
export function ClassPage({ biz, slug, off, reload, back }) {
  const [x, open] = useClass(biz), big = !isPhoto(biz.cover); if (x) return <ClassFlow {...{ biz, slug, reload }} x={x} close={() => open(null)} />;
  return <div class={cx('lay s1', big && 'st1', coverClass(biz.cover))}><div class="side"><BizHero biz={biz} off={off} /></div><div class="main"><div class="body first"><Mine slug={slug} /><AboutBar biz={biz} /><Steps n={1} of={2} big={big} back={back} title="Оберіть заняття" sub="Торкніться заняття, на яке хочете піти" /><ClassList biz={biz} open={open} /><MyLink /></div></div></div>;
}
/** Відкрите заняття живе в історії браузера: «Назад» повертає до розкладу */
export function useClass(biz) {
  // Оновили сторінку на кроці з контактами: заняття лишається відкритим
  const [x, set] = useState(() => { const id = !EMBED && !location.hash && history.state?.cls, s = id && biz.classes?.sessions.find(y => y.id === id), c = id && biz.classes?.courses.find(y => y.id === id); return s ? { s } : c ? { c } : null; });
  useEffect(() => { const f = () => !location.hash && !history.state?.cls && set(null); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, []);
  return [x, v => { if (v) { if (!EMBED) history.pushState({ ...history.state, cls: (v.s || v.c).id }, ''); set(v); window.scrollTo(0, 0); tell('step'); } else if (!EMBED && history.state?.cls) history.back(); else set(null); }];
}

export function ClassFlow({ biz, slug, reload, x, close }) {
  const { s, c } = x, course = !!c, [f, setF] = useContacts(biz), hints = useHints(biz), friend = useFriend(biz), free = course ? c.free : s.capacity - s.taken, [wait, setWait] = useState(!course && free < 1), [n, setN] = useState(1), [note, setNote] = useState(null), [done, setDone] = useState(null), [all, setAll] = useState(false);
  const one = course ? c.price : priceOf(biz, s), local = course ? c.dates[0] : s.local_start, [over, setOver] = useState(null), total = over ?? one * n, max = Math.max(1, Math.min(10, wait ? s.capacity : free)), name = course ? c.name : s.name;
  if (done) return <Done visit={done} token={done.manage_token} biz={biz} again={close} />;
  const finish = v => { if (settle(v, slug)) setDone(v); reload(); };
  const fail = e => { if (e.code === 'CLASS_FULL') { reload(); setNote(course ? 'Останнє місце щойно зайняли. Оберіть інший курс або зателефонуйте.' : n > 1 ? 'Стільки місць уже немає. Зменште кількість або станьте в чергу.' : 'Останнє місце щойно зайняли. Можна стати в чергу: щойно місце звільниться, воно ваше.'); if (!course && n === 1) setWait(true); window.scrollTo(0, 0); return true; } if (['SESSION_CLOSED', 'NOT_FOUND', 'PAST_DATE', 'TOO_SOON', 'WRONG_STATUS'].includes(e.code)) { reload(); toast(errVy(e)); close(); return true; } return false; };
  const run = (client, key, sum) => course ? call('book_course', { p_business_id: biz.id, p_plan_id: c.id, p_client: client, p_idempotency_key: key, p_seats: n, p_expected_total: sum }) : call('book_class_seat', { p_business_id: biz.id, p_session_id: s.id, p_client: client, p_idempotency_key: key, p_seats: n, p_join_waitlist: wait });
  const top = <>{note && <p class="note warn" role="alert" style="margin-bottom:12px"><Icon n="bell" s={20} /><span>{note}</span></p>}
    {wait && !note && <p class="note" style="margin-bottom:12px"><Icon n="clock" s={20} /><span>Місць зараз немає. Залиште контакти: щойно хтось відмовиться, ми запишемо вас і повідомимо. Платити наперед не треба.</span></p>}
    <div class="cl-q"><span class="grow"><span class="t2" style="display:block">Скільки вас?</span><span class="sm dim">{money(one, biz.currency)} за одного{!wait && `, вільно ${free}`}</span></span><Round icon="minus" label="Менше місць" disabled={n <= 1} onClick={() => { setN(n - 1); setOver(null); }} /><span class="t1" aria-live="polite">{n}</span><Round icon="plus" label="Більше місць" disabled={n >= max} onClick={() => { setN(n + 1); setOver(null); }} /></div>
    {course && <button type="button" class="cl-all" onClick={() => setAll(true)}><Icon n="calendar" s={20} /><span class="grow">Усі дати курсу</span><Icon n="next" s={18} /></button>}</>;
  return <div class={cx('lay s3', coverClass(biz.cover))}><div class="side"><SumBox biz={biz} dir="go" head={<><p class="sm d2">{course ? (c.left < c.lessons ? 'Найближче заняття, ' : 'Перше заняття, ') + full(local).toLowerCase() : full(local)}</p><p class="hr">{hm(local)}</p>{!course && <p class="sm d2" style="margin-top:6px">до {hm(s.local_end)}</p>}</>} foot={<Sum$ v={total} f={x => money(x, biz.currency)} sub={wait ? 'коли зʼявиться місце' : course ? 'за весь курс' : null} />}>
      <ul><Row icon="users" name={name} sub={[(course ? c : s).staff, course && `${cnt(c.left, 'заняття', 'заняття', 'занять')}, ${courseDays(c.dates)}`, n > 1 && `${seatsT(n)} × ${money(one, biz.currency)}`].filter(Boolean)} /></ul></SumBox></div>
    <div class="main"><Steps n={2} of={2} back={close} label="Назад до розкладу" sub={wait ? null : 'Перевірте запис і напишіть, як з вами звʼязатися'} title={wait ? 'Стати в чергу' : 'Залиште свої контакти'} focus />
      <Contacts {...{ biz, friend, hints, f, setF, top, finish, reload }} slot={{ at: toUtc(local, biz.tz), total }} setSlot={v => setOver(v.total)} items={[]} dir="go" drop={() => {}} lost={() => close()} cls={{ run, fail, wait, course }} /></div>
    {all && <Sheet title={name} sub={`${cnt(c.left, 'заняття', 'заняття', 'занять')} по ${len(c.duration_min)}`} onClose={() => setAll(false)}><ol class="cl-ds">{c.dates.map(d => <li key={d}><span>{full(d)}</span><b class="t2">{hm(d)}</b></li>)}</ol></Sheet>}</div>;
}

/** Перенести своє місце: інша дата того самого заняття */
export function ClassMove({ v, biz, token, close, moved, stale }) {
  const mine = new Set(saved().filter(x => x.slug === v.slug && x.v !== v.visit_id && x.status !== 'cancelled').map(x => x.local?.slice(0, 16))), [busy, setBusy] = useState(null), sid = v.items[0]?.service_id, my = biz && { ...biz, classes: biz.classes && { ...biz.classes, sessions: biz.classes.sessions.filter(s => s.service_id === sid && s.id !== v.class_session_id && s.capacity - s.taken >= (v.seats || 1) && !mine.has(s.local_start)) } };
  const save = async s => { try { moved(await call('class_move', { p_visit_id: v.visit_id, p_session_id: s.id, ...(token ? { p_token: token } : {}) })); } catch (e) { toast(errVy(e)); setBusy(null); stale(); if (['WRONG_STATUS', 'TOO_LATE'].includes(e.code)) close(); } };
  return <div class="lay s2"><div class="side"><BizHero biz={biz || { name: v.business }} /></div><div class="main"><Head back={close} title="Інша дата" focus /><div class="body go"><p class="note" style="margin-bottom:16px"><span>Зараз ви записані на {onDay(v.local_start)}, {hm(v.local_start)}. Це місце звільниться, щойно ви оберете інше.</span></p>
    {my?.classes ? <ClassList biz={my} only={sid} open={({ s }) => setBusy(s)} /> : <Skeleton h={76} n={3} />}</div></div>
    {busy && <Sheet title="Перенести сюди?" onClose={() => setBusy(null)} footer={<Btn class="full" onClick={() => save(busy)}>Перенести</Btn>}><p class="p" style="padding:0 4px 8px">{full(busy.local_start)}, {hm(busy.local_start)}. {busy.name}{busy.staff && `, ${busy.staff}`}.</p></Sheet>}</div>;
}
