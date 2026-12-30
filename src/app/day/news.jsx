// Події: нові, скасовані, перенесені за 7 днів.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { mealIcon } from '../../shared/meals.jsx'; import { rpc, store } from '../../shared/api.js'; import { native } from '../../shared/config.js'; import { addDays, cnt, dm, relDay, time, nowIn } from '../../shared/dates.js';
import { Btn, Empty, Icon, Skeleton, cx, toast } from '../../shared/ui.jsx'; import { Swipe } from '../../shared/gesture.jsx'; import { useApp } from '../store.jsx'; import { Screen } from '../frame.jsx'; import { Retry } from './util.jsx'; import { cleanDone } from '../stay/clean.jsx'; import { nights, range } from '../stay/dates.jsx';

let last = 0; const GONE = 'hdk.c.gone', keyOf = x => x.kind + x.visit_id + x.at;
async function load(uid) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  let t = store.get('hdk.news'), fresh = !t;
  if (fresh) { t = (await rpc('news_token')).token; store.set('hdk.news', t); }
  if (!store.get('hdk.newsOff')) native?.setNews?.(t);
  try { return await rpc('get_news', { p_token: t, p_since: since, p_more: true, p_all: true }, { auth: false }); }
  catch (e) { if (fresh || e.code !== 'NEWS_TOKEN_INVALID') throw e; store.set('hdk.news', null); return load(uid); }
}
/** Події та кількість непрочитаних; з мережі не частіше, ніж раз на 30 с */
export function useNews(force) {
  const { uid, rev } = useApp(), k = 'hdk.c.news', [d, set] = useState(() => store.get(k)), [e, err] = useState(), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const run = useCallback(async () => { err(null); last = Date.now(); try { const r = await load(uid); store.set(k, r); live.current && set(r); } catch (x) { last = 0; live.current && err(x); } }, [uid]);
  useEffect(() => { if (force || Date.now() - last > 30000) run(); }, [rev, run]);
  const [gone, setGone] = useState(() => store.get(GONE) || []), drop = x => { const l = [keyOf(x), ...gone].slice(0, 200), was = gone; store.set(GONE, l); setGone(l); toast('Сховано зі списку', ['Скасувати', () => { store.set(GONE, was); setGone(was); }]); };
  const items = (d?.items || []).filter(x => !gone.includes(keyOf(x))).sort((a, b) => b.at < a.at ? -1 : 1), seen = store.get('hdk.c.seen') || '';
  return { items: d && items, unread: items.filter(x => x.at > seen).length, seen, e, run, drop };
}
/** Поки застосунок на екрані: нова подія одразу оновлює екран і дзвіночок, а в браузері ще й показує плашку.
 *  На телефоні з Android про подію каже сигнал (window.__news), тому сам застосунок питає рідше. */
export function useWatch(on) {
  const { uid, touch, go, today } = useApp(), f = useRef(); f.current = { touch, go, today };
  useEffect(() => {
    if (!on || !uid) return; let start = null, since = null, busy = false, dead = false, t; const seen = new Set();
    const look = async () => {
      if (busy || dead || document.hidden) return; const k = store.get('hdk.news'); if (!k) return void setTimeout(look, 1500); busy = true;
      try {
        const r = await rpc('get_news', { p_token: k, p_since: since, p_more: true, p_all: true }, { auth: false }), first = !start, xs = r.items.filter(x => !seen.has(x.visit_id + x.at) && x.at > (start || r.now)); start ||= r.now; since = r.now; if (dead) return;
        xs.forEach(x => seen.add(x.visit_id + x.at));
        if (!first && xs.length) { last = 0; const { touch, go, today } = f.current, ls = xs.filter(y => !y.quiet), x = ls[ls.length - 1]; touch(); if (!native && x) toast(ls.length > 1 ? `Нових подій: ${ls.length}` : x.kind === 'info' ? x.title : `${look(x)[1]}: ${x.client_name}, ${x.stay ? range(x.stay.from, x.stay.to) : `${relDay(x.local_start, today).toLowerCase()} о ${time(x.local_start)}`}`, ['Відкрити', () => ls.length > 1 ? go('news') : x.kind === 'info' ? openInfo(go, x) : go('visit', { id: x.visit_id })]); }
      } catch { /* наступного разу */ } finally { busy = false; }
    };
    const tick = () => { clearInterval(t); if (!document.hidden) { look(); t = setInterval(look, native ? 60000 : 15000); } };
    tick(); window.__news = look; document.addEventListener('visibilitychange', tick);
    return () => { dead = true; clearInterval(t); delete window.__news; document.removeEventListener('visibilitychange', tick); };
  }, [on, uid]);
}
/** Куди веде підказка: 'visit:<id>' відкриває бронювання, решта: назва екрана */
const openInfo = (go, x) => { const v = /^visit:(.+)/.exec(x.go || '')?.[1]; v ? go('visit', { id: v }) : go(x.go || 'news'); };
/** Три рівні: r = дій зараз, y = зроби сьогодні, решта просто до відома */
const LEVEL = { late: 'r', debt: 'r', clean: 'y', meal_now: 'y', wish: 'y', cook: 'y' }, levelOf = x => x.icon === 'wrench' ? 'r' : LEVEL[x.news], TONES = { r: ['var(--red2)', 'var(--rt)'], y: ['var(--lem)', 'var(--ti)'] }, KITCHEN = ['meal_now', 'meal', 'wish', 'cook'];
const K = { new: ['plus', 'Новий запис', 'var(--lem)', 'var(--ti)'], cancelled: ['x', 'Скасовано', 'var(--mut)', 'var(--ink)'], cancel_request: ['clock', 'Просить скасувати', 'var(--red)', 'var(--card)'], moved: ['repeat', 'Перенесено', 'var(--blu)', 'var(--ti)'] };
/** Погодинний запис: жовтий плюс. Бронювання житла: лавандовий ключ. Так само, як на карті */
const look = x => { const k = K[x.kind] || K.new; return x.stay && x.kind === 'new' ? ['key', 'Нове бронювання', 'var(--lil)', 'var(--ti)'] : k; };
/** «Сауна, Сауна, Дрова» → «Сауна ×2, Дрова» */
const packed = s => { const m = new Map(); (s || '').split(', ').forEach(x => m.set(x, (m.get(x) || 0) + 1)); return [...m].map(([t, n]) => n > 1 ? `${t} ×${n}` : t).join(', '); };
/** Підказка від самого застосунку: підсумок тижня, вільне місце, новий відгук. go = назва екрана */
const Info = ({ x, isNew }) => { const { go, biz, cfg, switchBiz } = useApp(), can = x.go && !(cfg.me.role === 'cleaner' && x.go === 'clean'), T = can ? 'button' : 'div', wash = x.news === 'clean' && x.dirty && x.unit_id && (cfg.me.role === 'cleaner' || !!nights(cfg).length), app = useApp(), other = x.business_id && x.business_id !== biz.id; return <div class="nw-i"><T {...(can && { type: 'button', onClick: () => { if (other) switchBiz(x.business_id); openInfo(go, x); } })} class="vrow" style="padding:14px;min-height:76px"><span class="av" style={{ width: 44, height: 44, background: TONES[levelOf(x)]?.[0] || 'var(--lil2)', color: TONES[levelOf(x)]?.[1] || 'var(--ink)' }}><Icon n={/^meal-/.test(x.icon) ? mealIcon(x.icon.slice(5)) : x.icon || 'sparkle'} s={20} /></span><span class="grow"><span class="t2" style="display:block">{x.title}</span>{x.body && <span class="sm dim" style="display:block;margin-top:2px">{x.body}</span>}</span><span class="xs dim" style="align-self:flex-start;display:flex;align-items:center;gap:6px;padding-top:3px">{isNew && <i role="img" aria-label="Нова подія" style="width:8px;height:8px;border-radius:9px;background:var(--red)" />}{time(x.l)}</span></T>{wash && !other && <Btn size="s" icon="check" onClick={() => cleanDone(app, x.unit_id, x.title.replace(/^[^:]+: /, ''))}>Прибрано</Btn>}</div>; };
/** Групи для фільтра: [ключ, назва, чи підходить] */
const SETS = [['all', 'Усе', () => true], ['hot', 'Важливе', x => x.kind === 'info' ? !!levelOf(x) : x.kind === 'cancel_request'], ['book', 'Бронювання', x => x.kind !== 'info'], ['clean', 'Прибирання', x => ['clean', 'late', 'done'].includes(x.news)], ['food', 'Кухня', x => KITCHEN.includes(x.news)], ['move', 'Заселення й виселення', x => ['come', 'gone'].includes(x.news)]];
export function News() {
  const { go, me, tz, today, cfg, biz, switchBiz } = useApp(), all = useNews(true), was = useRef(all.seen).current, mine = x => !x.business_id || x.business_id === biz.id, n = { ...all, items: all.items && all.items.filter(mine) }, others = me.businesses.filter(b => b.id !== biz.id).map(b => [b, (all.items || []).filter(x => x.business_id === b.id && x.at > was).length]).filter(x => x[1]), [set, pick] = useState('all'), sets = SETS.filter(s => (n.items || []).some(s[2])), many = cfg.me.role !== 'cleaner' && sets.length > 2, on = many && sets.find(s => s[0] === set) || SETS[0];
  useEffect(() => { if (n.items?.length) store.set('hdk.c.seen', n.items[0].at); }, [n.items?.[0]?.at]);
  const days = {}; (n.items || []).filter(on[2]).forEach(x => { const l = nowIn(tz, new Date(x.at)); (days[l.slice(0, 10)] ||= []).push({ ...x, l }); });
  return <Screen back class="ln" title="Що нового" sub="Усе за останні 7 днів">{many && <div class="scroll-x" role="group" aria-label="Що показати" style="margin-bottom:4px">{sets.map(s => <button type="button" class="chip" key={s[0]} aria-pressed={on === s} onClick={() => pick(s[0])}>{s[1]}</button>)}</div>}{others.map(([b, k]) => <button type="button" class="pd" style="margin:0 0 8px" key={b.id} onClick={() => switchBiz(b.id)}><span class="grow"><b class="t2">{b.name}</b><span class="sm dim">{cnt(k, 'нова подія', 'нові події', 'нових подій')}</span></span><Icon n="next" s={18} /></button>)}{!n.items ? n.e ? <Retry e={n.e} onClick={n.run} /> : <Skeleton h={76} n={5} /> : !n.items.length ? <Empty icon="bell" title="За 7 днів нічого не змінилося" text={cfg.me.role === 'cleaner' ? 'Коли треба буде прибрати, повідомлення зʼявиться тут.' : 'Щойно хтось запишеться, перенесе або скасує запис, це зʼявиться тут.'} /> :
    Object.entries(days).map(([d, l]) => <section key={d}><h2 class="t1" style="margin:16px 4px 8px">{relDay(d, today)}{d < addDays(today, -1) && `, ${dm(d)}`}</h2><div class="col g8">{l.map(x => { const off = [{ icon: 'x', label: 'Сховати', run: () => n.drop(x) }]; if (x.kind === 'info') return <Swipe key={x.visit_id} acts={off}><Info x={x} isNew={x.at > was} /></Swipe>; const [i, t, bg, fg] = look(x), isNew = x.at > was; return <Swipe key={x.kind + x.visit_id + x.at} acts={off}><button type="button" class="vrow" style="background:var(--card);padding:14px;min-height:76px" onClick={() => go('visit', { id: x.visit_id })}>
      <span class="av" style={{ width: 44, height: 44, background: bg, color: fg }}><Icon n={i} s={20} /></span><span class="grow"><span class="t2 cut" style="display:block">{x.client_name || (x.stay ? 'Гість без імені' : 'Без імені')}</span><span class="sm dim" style="display:block">{t}: {x.stay ? range(x.stay.from, x.stay.to) : `${dm(x.local_start)} о ${time(x.local_start)}`}</span><span class="sm dim cut" style="display:block">{packed(x.service)}</span></span>
      <span class={cx('xs dim')} style="align-self:flex-start;display:flex;align-items:center;gap:6px;padding-top:3px">{isNew && <i role="img" aria-label="Нова подія" style="width:8px;height:8px;border-radius:9px;background:var(--red)" />}{time(x.l)}</span></button></Swipe>; })}</div></section>)}</Screen>;
}
