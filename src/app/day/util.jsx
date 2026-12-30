// Спільне для екранів дня: календарні дані, розкладка, тексти, дрібні елементи.
import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc, cached, store, errText } from '../../shared/api.js'; import { native, bookingUrl, visitUrl } from '../../shared/config.js';
import { MON, addDays, addMonths, cnt, wd, mins, cycleDay, dm, WDF, WD, initials, dayNum, monthTitle, diffDays, relDay, full, hm, time, money, phoneFmt, nowIn } from '../../shared/dates.js';
import { Face, Btn, Field, Icon, MonthGrid, Round, Sheet, cx, goBack, tint, toast, useLoad } from '../../shared/ui.jsx';
import { useApp } from '../store.jsx'; import { useWheelStep } from './pan.js';

// ---------- помилки й дії ----------
const MORE = { RESOURCE_NOT_SUITABLE: 'Цей майстер або зал не підходить для послуги', INVITE_USED: 'Це запрошення вже використали або скасували', ALREADY_MEMBER: 'Ти вже в цій команді', RESOURCE_TAKEN: 'Цього майстра вже привʼязано до іншого входу', TOO_LATE: 'Цей запис уже не можна змінити', BAD_DURATION: 'Така тривалість не підходить', IDEMPOTENCY_MISMATCH: 'Щось змінилося під час запису. Спробуй ще раз', LIMIT_REACHED: 'Більше додати вже не можна. Видали щось зайве', DAILY_LIMIT: 'На сьогодні записи закінчилися', UNKNOWN_SERVICE: 'Послугу щойно змінили. Онови екран', UNKNOWN_RESOURCE: 'Майстра або зал щойно змінили. Онови екран', CONFIG_ERROR: 'Послугу налаштовано не до кінця. Перевір її в розділі «Бізнес»', OFFLINE: 'Для цього потрібен інтернет. Перевір звʼязок і спробуй ще раз' };
export const say = e => MORE[e?.code] || errText(e);
/** Виконати дію; помилку показати внизу. Повертає результат або undefined */
export const act = async (fn, ok) => { try { const r = await fn(); ok && toast(ok); return r ?? true; } catch (e) { toast(say(e)); } };

// ---------- дані календаря з кешем ----------
const KEYS = 'hdk.c.calkeys', ck = (b, f, t) => `cal.${b}.${f}.${t}`;
export const remember = k => { const l = (store.get(KEYS) || []).filter(x => x !== k); l.push(k); while (l.length > 14) store.set('hdk.c.' + l.shift(), null); store.set(KEYS, l); };
/** Одразу поправити збережені дні після зміни запису: patch = null прибирає його */
export function patchVisit(id, patch) { for (const k of store.get(KEYS) || []) { const c = store.get('hdk.c.' + k); if (!c?.visits?.some(v => v.visit_id === id)) continue; store.set('hdk.c.' + k, { ...c, visits: patch ? c.visits.map(v => v.visit_id === id ? { ...v, ...patch } : v) : c.visits.filter(v => v.visit_id !== id) }); } }
export function useCal(from, to) {
  const { biz, rev, setOffline } = useApp();
  return useLoad(set => { if (!biz || !from) return new Promise(() => {}); const k = ck(biz.id, from, to);
    return cached(k, () => rpc('app_calendar', { p_business_id: biz.id, p_from: from, p_to: to }).then(v => { setOffline(false); remember(k); return v; }, e => { if (e.code === 'OFFLINE') setOffline(true); throw e; }), set); }, [biz?.id, from, to, rev]);
}

// ---------- час ----------
export const lowDay = s => WDF[wd(s) - 1].toLowerCase();
/** «Сьогодні, 12 січня» або «Четвер, 14 січня» */
export const dayTitle = (s, today) => `${relDay(s, today)}, ${dm(s)}`;
export const lowTitle = (s, today) => dayTitle(s, today).toLowerCase();
export const span = v => `${time(v.local_start)}–${time(v.local_end || localOf(v, v.ends_at))}`;
export const localOf = (v, iso) => { const t = Date.parse(v.local_start + ':00Z') + (Date.parse(iso) - Date.parse(v.starts_at)); return new Date(t).toISOString().slice(0, 16); };
export const minsLeft = (a, b) => Math.round((Date.parse(b + ':00Z') - Date.parse(a + ':00Z')) / 6e4);
export const inWords = m => m < 60 ? `Через ${m} хв` : `Через ${Math.floor(m / 60)} год${m % 60 ? ` ${m % 60} хв` : ''}`;
export const isOver = (v, now) => ['completed', 'no_show', 'cancelled'].includes(v.status) || (v.local_end || localOf(v, v.ends_at)) <= now;
export const first = n => (n || '').trim().split(/\s+/)[0] || '';

// ---------- робочі години ----------
const toM = l => (l || []).map(([a, b]) => [mins(a), mins(b) || 1440]);
const cross = (a, b) => a.flatMap(x => b.map(y => [Math.max(x[0], y[0]), Math.min(x[1], y[1])])).filter(r => r[1] > r[0]);
/** Відкриті проміжки ресурсу (або бізнесу, коли id порожній) на дату, у хвилинах: та сама логіка, що в базі */
export function openAt(cfg, id, date) {
  const c = id && cfg.business.cycles?.[id], own = c || (id && cfg.hours.resources?.[id]), base = toM(c ? cycleDay(c, date) : (own || cfg.hours.business || {})[wd(date)]), ex = (cfg.exceptions || []).filter(x => x.date === date), get = l => l.flatMap(x => x.closed ? [] : toM(x.intervals));
  const re = id ? ex.filter(x => x.resource_id === id) : [], le = ex.filter(x => !x.resource_id);
  return (re.length ? get(re) : le.length ? own ? cross(base, get(le)) : get(le) : base).sort((a, b) => a[0] - b[0]);
}

/** «Відчинено до 19:00» або коли відчиниться */
/** Коли відкрито хоч для когось із показаних: майстер зі змінним графіком може працювати й у вихідний закладу */
export const openAny = (cfg, ids, date) => { const l = (ids.length ? ids : [null]).flatMap(id => openAt(cfg, id === 'none' ? null : id, date)).sort((a, b) => a[0] - b[0]), out = []; for (const [a, b] of l) { const p = out[out.length - 1]; if (p && a <= p[1]) p[1] = Math.max(p[1], b); else out.push([a, b]); } return out; };
export const openText = (cfg, today, now) => { const o = openAt(cfg, null, today), m = mins(now), cur = o.find(r => m >= r[0] && m < r[1]), next = o.find(r => r[0] > m); if (cur) return `Відчинено до ${hm(cur[1])}`; if (next) return `Відчиняється о ${hm(next[0])}`; for (let i = 1; i < 8; i++) { const d = addDays(today, i), x = openAt(cfg, null, d)[0]; if (x) return `${o.length ? 'Закрито' : 'Вихідний'}, відчиняється ${i === 1 ? 'завтра' : dm(d)} о ${hm(x[0])}`; } return 'Графік ще не задано'; };

// ---------- розкладка ----------
/** Колонки дня: майстри, а для послуг без майстра ще й зали */
export function columns(cfg, seesAll, visits = []) {
  const kids = r => r?.child_ids?.length ? r.child_ids : r ? [r.id] : [], lvl = s => post(cfg, s);
  const cols = [], add = (id, kind, name, sub, ti) => { if (!cols.some(c => c.id === id)) cols.push({ id, kind, name, sub, ti }); };
  (cfg.staff || []).forEach((s, i) => { if (s.active && (seesAll || s.id === cfg.me.resource_id)) add(s.id, 'staff', s.name, lvl(s), i); });
  // Місця за ніч мають свою сітку (stay/grid.jsx), у колонках дня лишаються погодинні
  const night = new Set((cfg.business.units || []).filter(u => u.by === 'night' || u.access === 'free').map(u => u.service_id)), { services: all = [], rooms = [] } = cfg.all || cfg, rent = all.filter(s => s.active && !s.needs_staff && !night.has(s.id));
  if (rent.length && seesAll) { const want = new Set(rent.flatMap(s => s.room_ids || [])); rooms.filter(r => r.active && (!want.size || want.has(r.id))).flatMap(kids).forEach(id => { const r = rooms.find(x => x.id === id), i = rooms.indexOf(r); if (r?.active) add(id, 'room', r.name, '', i); }); }
  // Записи до тих, кого вже прибрали, теж мають бути видні
  visits.forEach(v => v.items.forEach(it => { const st = it.resources.filter(r => r.kind === 'staff'); if (st.length) return st.forEach(r => { if (!cols.some(c => c.id === r.id)) { const i = cfg.staff.findIndex(s => s.id === r.id); add(r.id, 'staff', r.name, lvl(cfg.staff[i]), i < 0 ? 4 : i); } });
    const ro = it.resources.filter(r => r.kind === 'room'); if (!ro.length) return add('none', 'none', 'Інше', '', 4); ro.forEach(r => { const c = cfg.rooms.find(x => x.id === r.id); (c ? kids(c) : [r.id]).forEach(id => add(id, 'room', cfg.rooms.find(x => x.id === id)?.name || r.name, '', cfg.rooms.findIndex(x => x.id === id))); }); }));
  return cols;
}
/** Записи → блоки по колонках: [{v,col,a,b,items}] у хвилинах доби */
export function blocks(visits, cfg) {
  const out = [];
  for (const v of visits) { const base = mins(v.local_start), t0 = Date.parse(v.starts_at), mine = {};
    for (const it of v.items) { const a = base + (Date.parse(it.starts_at) - t0) / 6e4, b = base + (Date.parse(it.ends_at) - t0) / 6e4, st = it.resources.filter(r => r.kind === 'staff'), ro = it.resources.filter(r => r.kind === 'room');
      const ids = st.length ? st.map(r => r.id) : ro.length ? [...new Set(ro.flatMap(r => { const c = cfg.rooms.find(x => x.id === r.id); return c?.child_ids?.length ? c.child_ids : [r.id]; }))] : ['none'];
      for (const col of ids) { const p = mine[col]; if (p && a <= p.b + 1) { p.b = Math.max(p.b, b); p.items.push(it); } else out.push(mine[col] = { v, col, a, b, items: [it], date: v.local_start.slice(0, 10) }); } } }
  return out.sort((x, y) => x.a - y.a || y.b - x.b);
}
/** Накладені в часі блоки стають поруч: додає lane і lanes */
export function lanes(list, min = 20) {
  const res = []; let group = [], end = -1; const close = () => { const n = Math.max(0, ...group.map(g => g.lane)) + 1; group.forEach(g => { g.lanes = n; }); res.push(...group); group = []; };
  for (const x of [...list].sort((p, q) => p.a - q.a || q.b - p.b)) { const b = Math.max(x.b, x.a + min); if (x.a >= end) { close(); end = -1; } const used = group.filter(g => g.end > x.a).map(g => g.lane); let lane = 0; while (used.includes(lane)) lane++; group.push({ ...x, lane, end: b }); end = Math.max(end, b); }
  close(); return res;
}
// total = платить клієнт за цей візит (без знижки й абонемента); prepaid = частина total, яку вже внесли онлайн
/** Скільки ще взяти на місці */
export const toPay = v => Math.max(0, (v.total || 0) - (v.prepaid || 0) - (v.taken || 0));
/** Скільки грошей за візит уже є */
export const got = v => v.paid ? v.total || 0 : Math.min((v.prepaid || 0) + (v.taken || 0), v.total || 0);
/** Каса дня: усе, що мають заплатити, а з неприходу лише те, що справді лишилося */
export const cash = l => l.reduce((s, v) => s + (v.status === 'no_show' ? got(v) : v.total || 0), 0);
export const paidSum = l => l.reduce((s, v) => s + got(v), 0);
export const services = v => v.items.map(i => i.service).join(', ');
export const who = v => { const r = v.items.flatMap(i => i.resources), s = [...new Set(r.filter(x => x.kind === 'staff').map(x => first(x.name)))]; return (s.length ? s : [...new Set(r.filter(x => x.kind === 'room').map(x => x.name))]).join(', '); };
export const place = v => [...new Set(v.items.flatMap(i => i.resources).filter(r => r.kind === 'room').map(r => r.name))].join(', ');
/** Колір запису = колір майстра (чи залу) */
/** Підпис біля імені: посада, а якщо її немає, рівень */
export const post = (cfg, s) => s?.title || (cfg.levels || []).find(l => l.id === s?.level_id)?.name || '';
export const tintOf = (v, cfg) => { const r = v.items.flatMap(i => i.resources), s = r.find(x => x.kind === 'staff'); if (s) { const i = cfg.staff.findIndex(x => x.id === s.id); return tint(i < 0 ? 4 : i); } const o = r.find(x => x.kind === 'room'), i = cfg.rooms.findIndex(x => x.id === o?.id); return tint(i < 0 ? 4 : i); };

// ---------- ціна й тривалість ----------
export function terms(cfg, s, staffId, dur) { const st = staffId && cfg.staff.find(x => x.id === staffId), o = s.staff?.[staffId] || {}, l = s.levels?.[st?.level_id] || {}, d = dur || o.duration_min || l.duration_min || s.duration_min, p = o.price ?? l.price ?? s.price ?? 0; return { price: s.per_hour ? Math.round(p * d / 60) : p, min: d }; }
export const flexible = s => s.max_duration_min > s.min_duration_min;

// ---------- звʼязок із клієнтом ----------
export const openLink = url => { if (native?.openUrl) native.openUrl(url); else location.href = url; };
export const tel = p => 'tel:' + p;
export const smsHref = (p, text) => `sms:${p}?&body=${encodeURIComponent(text)}`;
const when = s => `${lowDay(s)}, ${dm(s)}, о ${time(s)}`;
/** Кінець готового SMS: посилання, де клієнт сам перенесе чи скасує */
export const linkOf = v => { const t = v.manage || v.manage_token; return t ? ` Змінити чи скасувати: ${visitUrl(v.visit_id, t)}` : ''; };
export const TEXTS = {
  remind: (v, b) => `Вітаємо! Це ${b.name}. Нагадуємо про ваш запис: ${when(v.local_start)}, ${services(v)}.${b.address ? ` Адреса: ${b.address}.` : ''}${linkOf(v)} До зустрічі!`,
  created: (v, b) => `Вітаємо! Це ${b.name}. Ви записані: ${when(v.local_start)}, ${services(v)}.${b.address ? ` Адреса: ${b.address}.` : ''}${linkOf(v)} До зустрічі!`,
  moved: (v, b) => `Вітаємо! Це ${b.name}. Ваш запис перенесено, новий час: ${when(v.local_start)}, ${services(v)}. Якщо він не підходить, напишіть нам.${linkOf(v)}`,
  cancelled: (v, b) => `Вітаємо! Це ${b.name}. На жаль, ваш запис (${when(v.local_start)}) скасовано.${b.online_enabled ? ` Обрати інший час: ${bookingUrl(b.slug)}` : ' Напишіть нам, підберемо інший час.'}`,
};
export function SmsSheet({ phone, name, text, onClose, title = 'Повідомлення' }) {
  const [t, set] = useState(text);
  return <Sheet title={title} sub={`${name ? name + ', ' : ''}${phoneFmt(phone)}`} onClose={onClose} footer={<Btn class="grow" icon="chat" disabled={!t.trim()} onClick={() => { openLink(smsHref(phone, t.trim())); onClose(true); }}>Відкрити в SMS</Btn>}>
    <Field label="Текст можна змінити" as="textarea" rows={7} value={t} onInput={set} /></Sheet>;
}
export async function shareLink(biz, text = 'Записатися онлайн') {
  const url = bookingUrl(biz.slug), d = { title: biz.name, text: `${biz.name}. ${text}:`, url };
  if (native?.share) return native.share(JSON.stringify(d));
  if (navigator.share) { try { await navigator.share(d); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyText(url, 'Посилання скопійовано');
}
export async function copyText(t, ok) { try { await navigator.clipboard.writeText(t); toast(ok); } catch { try { native?.copy ? native.copy(t) : (() => { throw 0; })(); toast(ok); } catch { toast('Не вдалося скопіювати'); } } }
/** Кличний відмінок для вітання власника. Незнайомі форми лишає як є */
export function vocative(name) {
  const n = first(name); if (!/^[А-ЩЬЮЯЄІЇҐа-щьюяєіїґʼ'’-]{2,}$/.test(n)) return n;
  const R = [[/ія$/, 'іє'], [/([аеєиіїоуюя])я$/, '$1є'], [/лля$/, 'лле'], [/я$/, 'ю'], [/а$/, 'о'], [/й$/, 'ю'], [/Ігор$/, 'Ігоре'], [/ь$/, 'ю'], [/ко$/, 'ку'], [/о$/, 'е'], [/г$/, 'же'], [/([бвджзклмнпрстфхцчшщ])$/, '$1е']];
  for (const [a, b] of R) if (a.test(n)) return n.replace(a, b); return n;
}

// ---------- жести ----------
/** Свайп убік. free(e) = false, коли під пальцем щось гортається саме */
export const swipe = (fn, free) => { let s; return { onTouchStart: e => { s = e.touches.length === 1 && (!free || free(e)) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), el: free?.(e) } : null; }, onTouchEnd: e => { if (!s) return; const c = e.changedTouches[0], dx = c.clientX - s.x, dy = c.clientY - s.y; if (Math.abs(dx) > 56 && Math.abs(dx) > 1.8 * Math.abs(dy) && Date.now() - s.t < 700 && (typeof s.el !== 'number' || s.el === Math.sign(dx) || s.el === 2)) fn(dx < 0 ? 1 : -1); s = null; } }; };

// ---------- елементи ----------
const often = (n, one, few, many, a) => n >= 3 ? `${a}: ${n}` : cnt(n, one, few, many);
/** Позначки на клієнті: рахуються самі. Від трьох разів позначка червона */
export const marks = c => [c.moves > 0 && [often(c.moves, 'перенесення', 'перенесення', 'перенесень', 'Часто переносить'), c.moves >= 3], c.cancels > 0 && [often(c.cancels, 'скасування', 'скасування', 'скасувань', 'Часто скасовує'), c.cancels >= 3], c.no_shows > 0 && [often(c.no_shows, 'пропуск', 'пропуски', 'пропусків', 'Часто не приходить'), true]].filter(Boolean);
export const Marks = ({ c, blocked, style }) => { const m = [...(blocked && c.blocked ? [['Закрито', true]] : []), ...marks(c)]; return m.length > 0 && <span class="marks" style={style}>{m.map(([t, bad]) => <span key={t} class={bad ? 'bad' : ''}><i />{t}</span>)}</span>; };
export const Pill = ({ children, bg = 'var(--ink)', fg = 'var(--inv)', style }) => <span style={{ height: 28, padding: '0 12px', borderRadius: 999, background: bg, color: fg, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, lineHeight: '18px', fontWeight: 600, whiteSpace: 'nowrap', flex: 'none', ...style }}>{children}</span>;
export const Ava = ({ name, t, s = 44, photo }) => <span aria-hidden="true" class="av" style={{ width: s, height: s, background: t[0], color: t[1], fontSize: s > 40 ? 15 : 13, boxShadow: t[3] === 'transparent' ? 'none' : `inset 0 0 0 1.5px ${t[3]}` }}>{initials(name)}{photo && <Face photo={photo} />}</span>;
export const Retry = ({ e, onClick }) => <div class="card col g12" role="alert" style="align-items:flex-start;padding:20px"><div><div class="t1">{e?.code === 'OFFLINE' ? 'Немає звʼязку' : 'Не вдалося завантажити'}</div><p class="sm dim" style="margin-top:4px">{e?.code === 'OFFLINE' ? 'Цих даних ще немає в памʼяті телефону.' : errText(e)}</p></div><Btn kind="sec" size="s" icon="repeat" onClick={onClick}>Спробувати ще</Btn></div>;
export const Hatch = ({ children, style }) => <div role="status" style={{ minHeight: 72, borderRadius: 20, background: 'var(--hatch)', padding: 12, display: 'flex', alignItems: 'center', ...style }}><span class="sm" style="border-radius:12px;background:var(--bg);padding:6px 10px">{children}</span></div>;
export const Menu = ({ items }) => <div class="card" style="padding:4px 16px">{items.filter(Boolean).map((m, i) => { const T = m.href ? 'a' : 'button'; return <T key={m.t} {...(m.href ? { href: m.href } : { type: 'button' })} class="mrow" style={{ borderTop: i ? '1px solid var(--line)' : 0, color: m.red ? 'var(--red)' : undefined }} onClick={m.on}><Icon n={m.i} s={20} /><span class="grow">{m.t}{m.s && <span class="sm dim" style="display:block">{m.s}</span>}</span>{!m.red && <Icon n="next" s={16} style="flex:none;opacity:.5" />}</T>; })}</div>;

/** Вибір дати місяцем */
/** marks(від, до) → Promise<Set днів>: крапка під днем. Натиснули назву місяця: дванадцять місяців і рік. Коліщатко гортає місяці, а у виборі місяця роки */
export function MonthSheet({ value, min, max, onPick, onClose, closed, marks, note, title = 'Обери день' }) {
  const { today } = useApp(), [m, set] = useState((value || min || today).slice(0, 7) + '-01'), [far, setFar] = useState(false), [dots, setDots] = useState({}), box = useRef(), y = +m.slice(0, 4), ok = x => !(min && x < min.slice(0, 7) + '-01') && !(max && x > max), fit = x => ok(x) ? x : x < m ? min.slice(0, 7) + '-01' : max.slice(0, 7) + '-01';
  const step = d => { const x = far ? `${y + d}${m.slice(4)}` : addMonths(m, d); if (far ? (d < 0 ? !min || y > +min.slice(0, 4) : !max || y < +max.slice(0, 4)) : ok(x)) set(fit(x)); }, can = d => far ? (d < 0 ? !min || y > +min.slice(0, 4) : !max || y < +max.slice(0, 4)) : ok(addMonths(m, d));
  useWheelStep(box, step); useEffect(() => { if (!marks || dots[m]) return; let off = false; marks(m, addDays(addMonths(m, 1), -1)).then(x => !off && setDots(o => ({ ...o, [m]: x })), () => {}); return () => { off = true; }; }, [m]);
  const arrow = (d, icon, label) => <Round icon={icon} label={label} disabled={!can(d)} style={{ opacity: can(d) ? 1 : .4 }} onClick={() => step(d)} />;
  return <Sheet title={title} onClose={onClose}><div ref={box}><div class="row g8" style="margin-bottom:12px"><span class="grow"><button type="button" class="mpick" aria-expanded={far} aria-label={far ? `${y} рік. Повернутися до днів` : `${monthTitle(m)} ${y}. Обрати місяць і рік`} onClick={() => setFar(!far)}><span class="t1" aria-live="polite">{far ? y : <>{monthTitle(m)} <span class="dim">{y}</span></>}</span><Icon n="down" s={18} /></button></span>{arrow(-1, 'back', far ? 'Попередній рік' : 'Попередній місяць')}{arrow(1, 'next', far ? 'Наступний рік' : 'Наступний місяць')}</div>
    <div {...swipe(step)}>{far ? <div class="mall" role="group" aria-label={`Місяць, ${y}`}>{MON.map((t, i) => { const x = `${y}-${String(i + 1).padStart(2, '0')}-01`; return <button type="button" key={t} class={x.slice(0, 7) === today.slice(0, 7) ? 'now' : undefined} aria-pressed={x === m} disabled={!ok(x)} onClick={() => { set(x); setFar(false); }}>{t}</button>; })}</div>
      : <MonthGrid month={m} cell={(d, inside, n) => inside && <button type="button" class={cx('mday', dots[m]?.has(d) && 'dot', d === today && 'td')} aria-label={full(d) + (dots[m]?.has(d) ? `, ${note}` : '')} aria-pressed={d === value} disabled={(min && d < min) || (max && d > max)} onClick={() => { onPick(d); onClose(); }} style={closed?.(d) && d !== value ? { background: 'var(--hatch)', color: 'var(--ink2)' } : undefined}>{n}</button>} />}</div>
    {!far && (dots[m]?.size > 0 && note || today.slice(0, 7) !== m.slice(0, 7) && ok(today)) && <div class="mfoot">{dots[m]?.size > 0 && note && <span class="sm dim"><i />{note}</span>}{today.slice(0, 7) !== m.slice(0, 7) && ok(today) && <button type="button" class="link" onClick={() => set(today.slice(0, 7) + '-01')}>До цього місяця</button>}</div>}</div></Sheet>;
}

/** Час поза сіткою */
export function TimeSheet({ value, date, today, onPick, onClose }) { const [t, set] = useState(value || ''); return <Sheet title="Час вручну" sub={dayTitle(date, today)} onClose={onClose} footer={<Btn class="grow" disabled={!/^\d\d:\d\d$/.test(t)} onClick={() => { onPick(t); onClose(); }}>Обрати{t && ` ${t}`}</Btn>}><Field label="Початок" type="time" step={300} value={t} onInput={set} /><p class="sm dim" style="margin:10px 4px 0">Можна й поза графіком. Накласти на інший запис не вийде.</p></Sheet>; }

/** Тиждень днів і вільні години. load(from,to) → слоти get_free_slots; value = {local, manual, slot} */
export function SlotPicker({ sig, load, value, onChange, date, setDate, closed, wait, min }) {
  const { today, now, cfg } = useApp(), max = addDays(today, 365), lo = min || today;
  const [from, setFrom] = useState(() => { const n = diffDays(today, date); return addDays(today, n - ((n % 7) + 7) % 7); }), [s, set] = useState({}), [sheet, open] = useState(), n = useRef(0), box = useRef({});
  // День обрали ззовні (у сітці поруч): показуємо його тиждень
  useEffect(() => { const k = diffDays(from, date); if (k < 0 || k > 6) setFrom(addDays(from, Math.floor(k / 7) * 7)); }, [date]);
  const run = async () => { const id = ++n.current, k = sig + from; if (!sig) return set({}); if (box.current[k]) return set({ d: box.current[k] }); set({ busy: true }); try { const d = await load(from, addDays(from, 6)); box.current[k] = d; if (id === n.current) set({ d }); } catch (e) { if (id === n.current) set({ e }); } };
  useEffect(() => { run(); }, [sig, from]);
  const pickDay = d => { setDate(d); if (value && value.local.slice(0, 10) !== d) onChange(null); const k = diffDays(from, d); if (k < 0 || k > 6) setFrom(addDays(from, Math.floor(k / 7) * 7)); };
  const all = s.d || [], here = all.filter(x => x.local_start.slice(0, 10) === date), near = all[0], has = new Set(all.map(x => x.local_start.slice(0, 10))), sel = value?.local;
  const parts = here.length > 15 ? [['Ранок', x => x < '12:00'], ['День', x => x >= '12:00' && x < '17:00'], ['Вечір', x => x >= '17:00']] : [[null, () => true]];
  const pick = x => onChange({ local: x.local_start.slice(0, 16), slot: x }), page = d => { const f = addDays(from, d * 7); if (f > max || addDays(f, 6) < lo) return; setFrom(f); };
  // Бажаний час звіряємо зі свіжими вільними годинами: вільний стає звичайною годиною; auto (лишився після зміни послуги) без збігу знімаємо
  useEffect(() => { if (!value?.manual || s.busy || !(s.d || s.e)) return; const x = all.find(y => y.local_start.slice(0, 16) === sel); if (x) onChange({ local: sel, slot: x, tap: !value.auto }); else if (value.auto) onChange(s.e ? { local: sel, manual: true } : null); }, [s, sel, value?.manual]);
  const hint = near && near.local_start.slice(0, 16) !== sel && near.local_start.slice(0, 10) >= date;
  const manual = value?.manual && sel.slice(0, 10) === date;
  return <div>
    <div role="group" aria-label="День" class="days" {...swipe(page)}>{Array.from({ length: 7 }, (_, i) => { const d = addDays(from, i), off = closed?.(d); return <button type="button" key={d} class="dbtn" style={{ height: 64, ...(off && d !== date ? { color: 'var(--ink2)' } : {}) }} aria-label={full(d) + (off ? ', вихідний' : has.has(d) ? ', є вільний час' : '')} aria-pressed={d === date} disabled={d < lo} onClick={() => pickDay(d)}><span>{WD[wd(d) - 1]}</span><b>{dayNum(d)}</b><i style={{ background: has.has(d) ? 'currentColor' : 'transparent', color: d === date ? undefined : 'var(--vio)' }} /></button>; })}</div>
    <div class="row g8" style="margin-top:16px;min-height:44px"><h2 class="t1 grow cut">{hint ? Math.abs(diffDays(today, date)) < 2 ? relDay(date, today) : `${WD[wd(date) - 1]}, ${dm(date)}` : dayTitle(date, today)}</h2>{hint && <button type="button" class="chip" style="background:var(--lil2);padding:0 12px" onClick={() => { pickDay(near.local_start.slice(0, 10)); pick(near); }}><Icon n="clock" s={18} />{near.local_start.slice(0, 10) === date ? 'Найближчий' : `${WD[wd(near.local_start) - 1]}, ${dayNum(near.local_start)}`} {time(near.local_start)}</button>}<Round icon="calendar" label="Інша дата" s={20} style="width:44px;height:44px" onClick={() => open('month')} /></div>
    <div style="margin-top:12px;min-height:96px">
      {!sig ? <Hatch>{wait}</Hatch> : s.busy ? <div class="times" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <span class="sk" key={i} style="height:44px;border-radius:99px" />)}</div> : <>
        {s.e && <div style="margin-bottom:8px">{s.e.code === 'OFFLINE' ? <Retry e={s.e} onClick={run} /> : <Hatch>{s.e.code === 'NO_SUITABLE_RESOURCE' ? say(s.e) : 'Не вдалося порахувати вільні години. Вкажи час вручну'}</Hatch>}</div>}
        {!s.e && !here.length && !manual && <Hatch style={{ marginBottom: 8 }}>{closed?.(date) ? 'Вихідний. Можна вказати час вручну' : date === today ? 'На сьогодні вільних годин немає' : 'Вільних годин немає'}</Hatch>}
        {parts.map(([t, f]) => { const l = here.filter(x => f(time(x.local_start))); return l.length > 0 && <div key={t} style="margin-bottom:8px">{t && <div class="sm dim" style="margin:4px 4px 8px">{t}</div>}<div class="times" role="group" aria-label={t || 'Вільний час'}>{l.map(x => <button type="button" key={x.local_start} class="tbtn" aria-pressed={!value?.manual && sel === x.local_start.slice(0, 16)} onClick={() => pick(x)}>{time(x.local_start)}</button>)}</div></div>; })}
        <div class="row g8" style="flex-wrap:wrap">{manual && <span class="tbtn row" aria-pressed="true" style="padding:0 16px">{time(sel)}</span>}{date === today && !manual && <button type="button" class="chip" onClick={() => onChange({ local: now, manual: true })}>Просто зараз</button>}<button type="button" class="chip" onClick={() => open('time')}><Icon n="edit" s={16} />{manual ? 'Змінити час' : 'Час вручну'}</button></div></>}
    </div>
    {sheet === 'month' && <MonthSheet value={date} min={lo} max={max} closed={closed} onPick={pickDay} onClose={() => open(null)} />}
    {sheet === 'time' && <TimeSheet date={date} today={today} value={manual ? time(sel) : ''} onPick={t => onChange({ local: `${date}T${t}`, manual: true })} onClose={() => open(null)} />}
  </div>;
}
/** Памʼять екранів між переходами: день календаря, прокрутка */
export const mem = { cal: null }; export const forget = () => { mem.cal = null; };
export { money, native, goBack, cx, nowIn };
