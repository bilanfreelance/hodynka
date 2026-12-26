// 2.0 на сторінці клієнта: карта, посилання на відгуки, підказки, сертифікат, запрошення друга, Telegram. Дані: biz.extra
import { tr } from '../lang.js';
import './plus.css'; import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc } from '../../shared/api.js'; import { Btn, Face, Icon, cx, toast } from '../../shared/ui.jsx'; import { dm, full } from '../../shared/dates.js'; import { Map, routeUrl } from '../../shared/map.jsx';
import { able, bookUrl, call, copy, errVy, outside, place, saved } from '../lib.js'; import { Field2, Mark } from '../parts.jsx';

/** Записи з цього пристрою: ними клієнт доводить, що це він. Телефон нічого не доводить */
export const myKeys = slug => saved().filter(x => x.slug === slug).slice(0, 20).map(x => x.v + '.' + x.t);

// ---------- карта: вантажиться, лише коли до неї догорнули ----------
export function PlaceMap({ biz }) {
  const pt = biz.extra.point, box = useRef(), [on, setOn] = useState(false), [bad, setBad] = useState(false), a = place(biz);
  useEffect(() => { if (!('IntersectionObserver' in window)) return setOn(true); const o = new IntersectionObserver(x => { if (x.some(e => e.isIntersecting)) { setOn(true); o.disconnect(); } }, { rootMargin: '80px' }); o.observe(box.current); return () => o.disconnect(); }, []);
  return <div class="pm" ref={box}>{!bad && (on ? <Map point={pt} label={'Карта: ' + (a || biz.name)} onFail={() => setBad(true)} /> : <div class="pm-w" />)}
    <div class="pm-f"><div class="grow"><div class="xs dim">Адреса</div><div class="b15">{a || biz.name}</div></div><a class="btn dark" href={routeUrl(pt)} {...outside}>Маршрут<Icon n="arrow" s={18} /></a></div></div>;
}

export function ReviewLinks({ biz }) {
  const { google, insta } = biz.extra || {}, own = biz.reviews && (biz.reviews.avg != null || biz.reviews.items.length > 0); if (!google && !insta) return null;
  const Ln = ({ url, icon, tone, children }) => <a href={url} {...outside}><span class="av" style={{ width: 44, height: 44, background: tone }}><Icon n={icon} s={20} /></span><span class="grow">{children}</span><Icon n="arrow" s={18} /></a>;
  return <section aria-label="Ми в інтернеті">{own ? <div style="height:8px" /> : <div class="sech" style="margin-top:32px"><h2 class="h2">{google ? 'Відгуки' : 'Наші роботи'}</h2></div>}<div class="rl">{google && <Ln url={google} icon="star" tone="var(--lem)">Відгуки в Google</Ln>}{insta && <Ln url={insta} icon="image" tone="var(--lil)">Ми в Instagram</Ln>}</div></section>;
}

// ---------- підказки: рахує база ----------
export function useHints(biz) {
  const [h, set] = useState(null), me = myKeys(biz.slug);
  useEffect(() => { if (!biz.accepts_online) return; let on = true; call('get_hints', { p_business_id: biz.id, ...(me.length ? { p_mine: me } : {}) }).then(x => on && set(x), () => {}); return () => { on = false; }; }, [biz.id, me.length]);
  return h;
}
/** Під щойно обраною послугою: що ще беруть разом із нею */
export function WithHint({ hints, all, sel, id, toggle }) {
  const last = Object.keys(sel).pop(), s = id === last && (hints?.with[id] || []).map(x => all.find(y => y.id === x)).find(x => x && !(x.id in sel)); if (!s) return null;
  return <button type="button" class="hn" onClick={() => toggle(s)}><span class="hn-p"><Icon n="plus" s={20} /></span><span class="grow"><span class="xs">Часто беруть разом</span><span class="t2" style="display:block">{s.name}</span></span></button>;
}
const nice = (local, today) => { const d = local.slice(0, 10), n = Math.round((Date.parse(d) - Date.parse(today)) / 864e5); return (n === 0 ? 'Сьогодні' : n === 1 ? 'Завтра' : full(d)) + ' о ' + local.slice(11, 16); };
/** Крок 2: минулий майстер і найближчий вільний час */
export function StepHints({ hints, biz, team, list, who, pickWho, sl, slot, today, pickSlot }) {
  const m = who === 'any' && !slot && team.length > 1 && team.find(x => x.id === hints?.staff && able(x, list.filter(s => s.staff.length))), d = !slot && sl.nearest(today), near = d && sl.day(d).list[0];
  if (!m && !near) return null;
  return <div class={cx('hng', m && near && 'two2')}>{m && <button type="button" class="hn" onClick={() => pickWho(m.id)}><span class="av" style="width:44px;height:44px;background:var(--card);color:var(--ink)">{m.name[0]}{m.photo && <Face photo={m.photo} />}</span><span class="grow"><span class="xs">Ваш минулий майстер</span><span class="t2 cut" style="display:block">{m.name}</span></span><Icon n="next" s={20} /></button>}
    {near && <button type="button" class="hn blu" onClick={() => pickSlot(near)}><span class="av" style="width:44px;height:44px;background:var(--card);color:var(--ink)"><Icon n="clock" s={20} /></span><span class="grow"><span class="xs">Найближчий вільний час</span><span class="t2" style="display:block">{nice(near.local, today)}</span></span><Icon n="next" s={20} /></button>}</div>;
}

// ---------- запрошення друга ----------
/** Код із посилання друга, якщо він справжній */
export function useFriend(biz) {
  const code = (new URLSearchParams(location.search).get('f') || '').toUpperCase(), on = !!biz.extra?.friend && /^[A-Z0-9]{10}$/.test(code), [ok, set] = useState(false);
  useEffect(() => { if (on) rpc('friend_check', { p_business_id: biz.id, p_code: code }, { auth: false }).then(set, () => {}); }, [on, code]);
  return on && ok ? code : null;
}
export const FriendNote = ({ biz, friend, hints }) => friend ? <p class="note warn" style="margin:12px 0"><Icon n="gift" s={20} /><span>Подарунок від друга: {biz.extra.friend}% знижки, якщо ви тут уперше. Врахуємо одразу після запису.</span></p>
  : hints?.reward ? <p class="note warn" style="margin:12px 0"><Icon n="gift" s={20} /><span>Ваш друг уже побував тут. Дякуємо! {hints.reward}% знижки врахуємо одразу після запису.</span></p> : null;

// ---------- сертифікат ----------
const mask = s => { const x = s.toUpperCase().replace(/[АСЕНКМРТУХ]/g, c => 'ACEHKMPTYX'['АСЕНКМРТУХ'.indexOf(c)]).replace(/[^A-Z0-9]/g, '').slice(0, 8); return x.length > 4 ? x.slice(0, 4) + '-' + x.slice(4) : x; };
export const certErr = f => f.cert && f.cert.length !== 9 ? 'У коді має бути 8 літер і цифр' : '';
export function CertField({ biz, f, put, show }) {
  const [open, set] = useState(!!f.cert), box = useRef(); if (!biz.extra?.cert) return null;
  if (!open) return <button type="button" class="ct" onClick={() => { set(true); setTimeout(() => box.current?.querySelector('input')?.focus(), 0); }}><span class="av" style="width:44px;height:44px;background:var(--lem)"><Icon n="gift" s={20} /></span><span class="grow">Маю сертифікат</span><Icon n="plus" s={20} /></button>;
  return <div ref={box}><Field2 id="cert" icon={<Mark n="gift" ok={f.cert?.length === 9} a="var(--lem)" />} label="Код сертифіката, необовʼязково" autoComplete="off" autoCapitalize="characters" spellcheck={false} maxLength={12} placeholder="ABCD-1234" value={f.cert || ''} onInput={v => put({ cert: mask(v) })} error={show && certErr(f)} />
    <p class="sm dim" style="padding:6px 18px 2px">Передамо код закладу. Суму спишуть під час візиту.</p></div>;
}
/** Додаткове для create_booking */
export const plusClient = (biz, f, friend) => { const me = myKeys(biz.slug); return { ...(biz.extra?.cert && f.cert && { cert: f.cert }), ...(friend && { friend }), ...(me.length && { me }) }; };

// ---------- сторінка запису клієнта ----------
/** Зверху Telegram, далі деталі запису (children), під ними запрошення. only: у віджеті без запрошення */
export function VisitPlus({ v, token, biz, only, children }) {
  const x = biz?.extra, [d, set] = useState(null), wait = useRef(false), args = { p_visit_id: v.visit_id, ...(token ? { p_token: token } : {}) }, soon = Date.parse(v.starts_at) > Date.now() && ['confirmed', 'cancel_requested'].includes(v.status), need = !!x && (!!x.telegram && soon || !!x.friend && !only);
  const load = () => call('my_extra', args).then(set, () => {});
  useEffect(() => { if (need) load(); }, [need, v.visit_id, v.pay_until, v.status]);
  // Повернулися з Telegram: показуємо, що вже увімкнено
  useEffect(() => { const f = () => { if (wait.current && document.visibilityState === 'visible') load(); }; document.addEventListener('visibilitychange', f); window.addEventListener('focus', f); return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('focus', f); }; });
  if (!need || !d) return children;
  const connect = async () => {
    // Вікно відкриваємо одразу, бо після запиту браузер його вже не дозволить
    const w = window.open('', '_blank'); if (w) w.opener = null;
    try { const { url } = await call('tg_code', args); wait.current = true; if (w) w.location.href = url; else location.href = url; } catch (e) { w?.close(); toast(errVy(e)); }
  };
  const link = d.code && bookUrl(v.slug) + '&f=' + d.code, invite = async () => {
    const text = `Запрошую в «${v.business}». За цим посиланням ${d.percent}% знижки на перший візит:`;
    if (navigator.share) { try { return await navigator.share({ text: tr(text), url: link }); } catch (e) { if (e.name === 'AbortError') return; } }
    toast(await copy(text + ' ' + link) ? 'Запрошення скопійовано. Надішліть його другові' : 'Не вдалося скопіювати');
  };
  return <>{x.telegram && soon && (d.telegram ? <div class="tgc on" role="status"><span class="av"><Icon n="check" s={22} w={2.2} /></span><span class="grow"><span class="t2">Telegram увімкнено</span><span class="sm">Нагадаємо там про візит і зміни</span></span></div>
    : <button type="button" class="tgc" onClick={connect}><span class="av"><Icon n="send" s={22} /></span><span class="grow"><span class="t2">Нагадати в Telegram</span><span class="sm">Відкриється бот. Натисніть у ньому «Start»</span></span><Icon n="arrow" s={20} /></button>)}{children}
    {!only && (d.ready ? <section class="fr" aria-label="Ваша знижка"><h2 class="h2">Ваша знижка {d.ready}%</h2><p style="margin-bottom:0">Друг уже побував тут. Запишіться з цього пристрою, і знижка врахується сама.</p></section>
      : d.code && <section class="fr" aria-label="Запросити друга"><h2 class="h2">Приведіть друга</h2><p>Він отримає {d.percent}% знижки на перший візит. А ви {d.percent}% на свій наступний, коли друг прийде.</p><Btn class="full m" onClick={invite}><Icon n="share" s={20} />Запросити</Btn></section>)}</>;
}
