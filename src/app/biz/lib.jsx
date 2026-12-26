// Спільне для екранів розділу «Бізнес».
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../store.jsx'; import { Screen } from '../frame.jsx';
import { Btn, Empty, Icon, MonthGrid, Round, Sheet, Skeleton, cx, toast, useBack } from '../../shared/ui.jsx';
import { errText, rpc } from '../../shared/api.js'; import { native } from '../../shared/config.js';
import { WDF, addDays, addMonths, cycleDay, diffDays, dm, dur, full, hm, mins, money, monthTitle, nowIn, wd } from '../../shared/dates.js';

const MORE = { LEVEL_IN_USE: 'Цей рівень ще має хтось у команді. Спершу зміни рівень майстрам', RESOURCE_TAKEN: 'Цей майстер уже має вхід', INVITE_USED: 'Це запрошення вже не діє', LIMIT_REACHED: 'Забагато записів у цьому списку. Прибери зайве', UNKNOWN_SERVICE: 'Цю послугу вже видалили', UNKNOWN_RESOURCE: 'Уже не знайдено. Онови екран', TOO_LATE: 'Уже запізно щось змінювати', LAST_OWNER: 'У бізнесі має лишитися власник', };
export const say = e => { toast(MORE[e?.code] || errText(e)); return false; };
/** Виконати зміну: true, якщо вдалося; помилку показує сам */
export const attempt = async (f, ok) => { try { const r = await f(); if (ok) toast(ok); return r ?? true; } catch (e) { return say(e); } };

export const Fail = ({ e, retry }) => <Empty icon="wifi" title={e?.code === 'OFFLINE' ? 'Немає звʼязку' : 'Не вдалося завантажити'} text={e?.code === 'OFFLINE' ? 'Перевір інтернет і спробуй ще раз' : errText(e)}><Btn kind="card" size="s" onClick={retry}>Спробувати ще</Btn></Empty>;
/** Екран, якому потрібні налаштування бізнесу. can(a) = чи є доступ */
export const withCfg = (title, C, { nav, can } = {}) => () => {
  const a = useApp();
  if (!a.cfg) return <Screen title={title} back nav={nav}>{a.cfgErr ? <Fail e={a.cfgErr} retry={a.reload} /> : <Skeleton h={88} n={4} />}</Screen>;
  if (can && !can(a)) return <Screen title={title} back nav={nav}><Empty icon="user" title="Немає доступу" text="Цей розділ відкритий лише власнику бізнесу або керівнику" /></Screen>;
  return <C key={a.cfg.business.id} a={a} p={a.cur.p || {}} />;
};
/** Додати нове: у шапці екрана акцентна, біля підзаголовка (soft) лілова */
export const AddBtn = ({ soft, ...p }) => <Btn size={soft ? 'xs' : 's'} class={soft ? 'soft' : 'add'} icon="plus" {...p}>Додати</Btn>;
export const Sec = ({ children, right }) => <div class="b-sec"><h2 class="t1">{children}</h2>{right && <span class="sm dim row g8">{right}</span>}</div>;
export const Tick = () => <span class="b-tick"><Icon n="check" s={14} w={2.4} /></span>;
/** Рядок із перемикачем: клікається весь */
export const Switch = ({ label, sub, checked, onChange, disabled }) => <button type="button" role="switch" aria-checked={!!checked} disabled={disabled} class="b-line" onClick={() => onChange(!checked)}><span class="grow"><span class="t2" style="display:block;font-weight:500">{label}</span>{sub && <span class="sm dim" style="display:block;margin-top:2px">{sub}</span>}</span><span class="tg" aria-hidden="true" aria-checked={!!checked} /></button>;
/** Рядок-перехід */
export const Go = ({ icon, label, sub, right, onClick, tone, ...p }) => <button type="button" class="b-line" onClick={onClick} {...p}>{icon && <span class="av" style={{ width: 44, height: 44, background: tone || 'var(--mut)', color: 'var(--ink)' }}><Icon n={icon} s={20} /></span>}<span class="grow"><span class="t2" style="display:block">{label}</span>{sub && <span class="sm dim" style="display:block;margin-top:2px">{sub}</span>}</span>{right}<Icon n="next" s={18} /></button>;
export const Confirm = ({ title, text, yes, no = 'Ні, лишити', red = true, onYes, onClose, children }) => <Sheet title={title} onClose={onClose} footer={<><Btn kind="sec" class="grow" onClick={onClose}>{no}</Btn><Btn kind={red ? 'sec' : 'pri'} class={cx('grow', red && 'red')} onClick={onYes}>{yes}</Btn></>}>{text && <p style="line-height:24px">{text}</p>}{children}</Sheet>;
/** Попередити про незбережене. Повертає [leave, sheet] */
export function useGuard(dirty) {
  const a = useApp(), [ask, set] = useState(false);
  useBack(() => { set(true); }, dirty && !ask);
  return [() => dirty ? set(true) : a.back(), ask && <Confirm title="Вийти без збереження?" text="Зміни на цьому екрані зникнуть." no="Лишитися" yes="Вийти" onClose={() => set(false)} onYes={() => { set(false); a.back(); }} />];
}
/** Чернетка, що зберігається сама: останній стан, по одному запиту */
export function useAuto(init, save, onFail) {
  const [v, set] = useState(init), s = useRef({}).current; s.save = save; s.fail = onFail;
  const run = async () => { clearTimeout(s.t); s.t = 0; if (s.busy || !s.dirty) return; s.busy = true; while (s.dirty) { s.dirty = false; try { await s.save(s.v); s.ok = s.v; } catch (e) { if (!s.dirty) { say(e); if (!s.dead) set(s.ok || init); s.v = null; s.fail?.(); } } } s.busy = false; };
  useEffect(() => () => { s.dead = true; if (s.t) run(); }, []);
  return [v, p => { s.v = { ...(s.v || v), ...p }; s.dirty = true; set(s.v); clearTimeout(s.t); s.t = setTimeout(run, 450); }];
}

// ---------- гроші й тривалість ----------
export const digits = (s, max = 7) => String(s).replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, max);
export const priceOf = (sv, st) => sv.staff[st.id]?.price ?? sv.levels[st.level_id]?.price ?? sv.price;
export const durOf = (sv, st) => sv.staff[st.id]?.duration_min ?? sv.levels[st.level_id]?.duration_min ?? sv.duration_min;
export function priceRange(sv, cfg) {
  const who = cfg.staff.filter(s => s.active && sv.staff[s.id]), xs = sv.needs_staff && who.length ? who.map(s => priceOf(sv, s)) : [sv.price, ...Object.values(sv.levels).map(l => l.price).filter(x => x != null)];
  const a = Math.min(...xs), b = Math.max(...xs), c = cfg.business.currency; return (a === b ? money(a, c) : money(a, c).replace(/\s\S+$/, '') + '–' + money(b, c)) + (sv.per_hour ? '/год' : '');
}
/** Число окремо від знака валюти */
export const Price = ({ n, c }) => { const s = money(n, c), i = s.lastIndexOf(' '), k = Math.max(i, s.lastIndexOf('\u00a0')); return <div class="h2">{s.slice(0, k)}<small>{s.slice(k + 1)}</small></div>; };
export const LEVEL = [['var(--lil2)', 'var(--ink)', 'var(--ink2)'], ['var(--blu)', 'var(--ti)', 'var(--ti2)'], ['var(--lil)', 'var(--ti)', 'var(--ti2)'], ['var(--blu2)', 'var(--ink)', 'var(--ink2)']];
export const badge = name => (name.match(/\d+/) || [name.trim()[0] || '?'])[0].slice(0, 3).toUpperCase();

// ---------- графік дня в хвилинах від початку доби ----------
const pair = ([a, b]) => { const x = mins(a), y = mins(b); return [x, y <= x ? y + 1440 : y]; };
export const weekDay = (week, n) => (week?.[n] || []).map(pair).sort((a, b) => a[0] - b[0]);
export const ownWeek = (cfg, id) => cfg.hours.resources?.[id];
export function dayHours(cfg, id, date) {
  const ex = r => { const x = cfg.exceptions.filter(e => (e.resource_id || null) === r && e.date === date); return x.length ? x.flatMap(e => e.closed ? [] : e.intervals.map(pair)).sort((a, b) => a[0] - b[0]) : null; };
  const cyc = id && cfg.business.cycles?.[id], own = id && (ex(id) || (cyc && cycleDay(cyc, date).map(pair).sort((a, b) => a[0] - b[0])) || (ownWeek(cfg, id) && weekDay(ownWeek(cfg, id), wd(date)))), all = ex(null);
  if (!own) return all || weekDay(cfg.hours.business, wd(date));
  return all ? own.flatMap(([a, b]) => all.map(([x, y]) => [Math.max(a, x), Math.min(b, y)]).filter(([x, y]) => y > x)) : own;
}
export const at = (date, local) => diffDays(date, local) * 1440 + mins(local);
export const local = (utc, tz) => nowIn(tz, new Date(utc));
/** Відрізки зайнятості ресурсу за день: [початок, кінець, візит] */
export const visitSpans = (cal, id, date, tz) => (cal?.visits || []).flatMap(v => (v.items?.length ? v.items.filter(i => i.resources?.some(r => r.id === id)) : []).map(i => [at(date, local(i.starts_at, tz)), at(date, local(i.ends_at, tz)), v])).filter(([a, b]) => b > 0 && a < 1440 && b > a).sort((a, b) => a[0] - b[0]);
export const blockSpans = (cal, id, date) => (cal?.blocks || []).filter(b => b.resource_id === id && b.kind !== 'booking').map(b => [Math.max(0, at(date, b.local_start)), Math.min(1440, at(date, b.local_end)), b]).filter(([a, b]) => b > 0 && a < 1440 && b > a);
export const inv = (from, to, spans) => { const o = []; let t = from; for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) { if (a > t) o.push([t, Math.min(a, to)]); t = Math.max(t, b); if (t >= to) break; } if (t < to) o.push([t, to]); return o; };
export const rng = (a, b) => `${hm(a)}–${hm(b)}`;
/** Вісь дня: межі цілими годинами й 4–6 підписів */
export function axisOf(all, min = 6) { let a = Math.floor(Math.min(...all.map(x => x[0]), 9 * 60) / 60), b = Math.ceil(Math.max(...all.map(x => x[1]), 19 * 60) / 60); if (!all.length) { a = 9; b = 19; } while (b - a < min) b++; a = Math.max(0, a); b = Math.min(48, b); const st = Math.max(1, Math.ceil((b - a) / 5)), t = []; for (let h = a; h < b; h += st) t.push(h); if (b - t[t.length - 1] < st * .7) t.pop(); t.push(b); return { a: a * 60, b: b * 60, ticks: t, x: m => (m / 60 - a) / (b - a) * 100 }; }

// ---------- вибір часу, тривалості, дати ----------
export function HourPick({ value, onChange, end }) {
  const h = value == null ? null : Math.floor(value / 60) % 24, m = value == null ? 0 : value % 60;
  return <div class="card b-in in" style="padding:12px;border-radius:20px"><div class="b-hp" role="group" aria-label="Година">{Array.from({ length: 24 }, (_, i) => <button type="button" key={i} aria-pressed={i === h} onClick={() => onChange(i * 60 + m)}>{String(i).padStart(2, '0')}</button>)}</div><div class="b-hp" role="group" aria-label="Хвилини" style="margin-top:12px;grid-template-columns:repeat(4,minmax(0,1fr))">{[0, 15, 30, 45].map(x => <button type="button" key={x} aria-pressed={x === m} onClick={() => onChange((h ?? (end ? 18 : 9)) * 60 + x)}>{':' + String(x).padStart(2, '0')}</button>)}</div></div>;
}
/** Кілька полів часу, під відкритим розгортається вибір. fields: [[key, label, value]] */
export function Times({ fields, onChange, open, setOpen }) {
  const f = fields.find(x => x[0] === open);
  return <div class="col g8"><div class="row g8">{fields.map(([k, l, v]) => <button type="button" key={k} class="b-tm" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}><span class="xs dim" style="display:block">{l}</span><span class="t1" style="display:block;margin-top:4px">{v == null ? 'Обрати' : hm(v)}</span></button>)}</div>{f && <HourPick value={f[2]} end={f === fields[1]} onChange={v => onChange(f[0], v)} />}</div>;
}
export function DurSheet({ title, value, zero, max = 11, onPick, onClose }) {
  const [v, set] = useState(value || 0), h = Math.floor(v / 60), m = v % 60, ok = v > 0 || zero;
  return <Sheet title={title} onClose={onClose} footer={<Btn class="grow" disabled={!ok} onClick={() => { onPick(v); onClose(); }}>{ok ? `Готово, ${v ? dur(v) : 'без паузи'}` : 'Обери тривалість'}</Btn>}><div class="card b-in"><p class="sm dim" style="margin-bottom:8px">Години</p><div class="b-hp">{Array.from({ length: Math.max(max + 1, h + 1) }, (_, i) => <button type="button" key={i} aria-pressed={i === h} aria-label={`${i} год`} onClick={() => set(i * 60 + m)}>{i}</button>)}</div><p class="sm dim" style="margin:16px 0 8px">Хвилини</p><div class="b-hp">{Array.from({ length: 12 }, (_, i) => <button type="button" key={i} aria-pressed={i * 5 === m} aria-label={`${i * 5} хв`} onClick={() => set(h * 60 + i * 5)}>{String(i * 5).padStart(2, '0')}</button>)}</div></div></Sheet>;
}
/** Швидкі чипи тривалості + свій варіант кроком 5 хв */
export function DurChips({ label, title, value, quick, zero, zeroText = 'Без паузи', max, onChange }) {
  const [own, set] = useState(false), other = value != null && !quick.includes(value);
  return <><div class="b-chips mut" role="group" aria-label={label}>{quick.map(q => <button type="button" class="chip" key={q} aria-pressed={q === value} onClick={() => onChange(q)}>{q ? dur(q) : zeroText}</button>)}<button type="button" class="chip" aria-pressed={other} onClick={() => set(true)}>{other ? dur(value) : 'Свій варіант'}{other && <Icon n="edit" s={16} />}</button></div>{own && <DurSheet title={title || label} value={value} zero={zero} max={max} onPick={onChange} onClose={() => set(false)} />}</>;
}
/** Місяць із вибором дня або проміжку */
export function DatePick({ from, to, min, max, today, onPick }) {
  const [m, set] = useState((from || min || today).slice(0, 7) + '-01');
  return <div class="card"><div class="row" style="justify-content:space-between;margin:-4px -4px 8px"><Round icon="back" label="Попередній місяць" s={20} disabled={m <= (min || today)} style={{ background: 'none', opacity: m <= (min || today) ? .35 : 1 }} onClick={() => set(addMonths(m, -1))} /><span class="t2" aria-live="polite">{monthTitle(m)} {m.slice(0, 4)}</span><Round icon="next" label="Наступний місяць" s={20} disabled={!!max && addMonths(m, 1) > max} style="background:none" onClick={() => set(addMonths(m, 1))} /></div>
    <MonthGrid month={m} cell={(d, inM, n) => inM ? <button type="button" class={cx('b-day', d === today && 'now', to && d > from && d < to && 'mid')} disabled={d < (min || today) || (max && d > max)} aria-pressed={d === from || d === to} aria-label={full(d)} onClick={() => onPick(d)}>{n}</button> : <span style="height:44px" />} /></div>;
}
/** «12 січня», «12–13 січня», «30 січня – 2 лютого» */
export const days = (a, b) => a === b ? dm(a) : a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${dm(b)}` : `${dm(a)} – ${dm(b)}`;
export const lastDay = b => b.local_end.slice(11) === '00:00' ? addDays(b.local_end, -1) : b.local_end.slice(0, 10);
export const isWhole = b => b.local_start.slice(11) === '00:00' && b.local_end.slice(11) === '00:00';
/** Короткий підпис відпустки: дні або день і години */
export const offText = b => isWhole(b) ? days(b.local_start.slice(0, 10), lastDay(b)) : b.local_start.slice(0, 10) === b.local_end.slice(0, 10) ? `${dm(b.local_start)}, ${b.local_start.slice(11)}–${b.local_end.slice(11)}` : `${dm(b.local_start)}, ${b.local_start.slice(11)} – ${dm(b.local_end)}, ${b.local_end.slice(11)}`;

// ---------- посилання ----------
export async function copy(text, ok = 'Скопійовано') {
  try { if (native?.copy) native.copy(text); else await navigator.clipboard.writeText(text); }
  catch { const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); const r = document.execCommand('copy'); t.remove(); if (!r) { toast('Не вдалося скопіювати. Виділи текст і скопіюй сам'); return false; } }
  toast(ok); return true;
}
export async function share(o) {
  if (native?.share) return native.share(JSON.stringify(o));
  if (navigator.share) { try { await navigator.share(Object.fromEntries(Object.entries(o).filter(x => x[1]))); return; } catch (e) { if (e.name === 'AbortError') return; } }
  return copy([o.text, o.url].filter(Boolean).join('\n'));
}
export const openUri = u => { if (native?.openUrl) native.openUrl(u); else location.href = u; };

/** Майбутні записи, що опинилися поза графіком */
export const Conflicts = ({ list, onClose, title = 'Є записи поза графіком' }) => { const a = useApp(); return <Sheet title={title} sub="Ми нічого не скасували. Переглянь кожен запис" onClose={onClose} footer={<Btn class="grow" onClick={onClose}>Зрозуміло</Btn>}><div class="card b-list" style="padding:4px 16px">{list.map(c => <Go key={c.visit_id} label={c.client_name || 'Клієнт'} sub={`${WDF[wd(c.local_start) - 1]}, ${dm(c.local_start)}, ${c.local_start.slice(11, 16)}`} onClick={() => { onClose(); a.go('visit', { id: c.visit_id }); }} />)}</div></Sheet>; };
export { rpc };

// ---------- фото ----------
export const fresh = (biz, kind) => `${biz}/${kind}-${[...crypto.getRandomValues(new Uint8Array(12))].map(b => (b % 36).toString(36)).join('')}.jpg`;
export const oops = e => { e.message === 'BAD_IMAGE' ? toast('Це фото не відкривається. Обери інше, у форматі JPG або PNG') : say(e); };
/** Невидиме поле вибору файлу. Повертає [елемент, відкрити] */
export function usePick(onFiles, many) {
  const r = useRef();
  return [<input ref={r} type="file" accept="image/*" multiple={many} hidden onChange={e => { const f = [...e.currentTarget.files]; e.currentTarget.value = ''; f.length && onFiles(f); }} />, () => r.current.click()];
}
export const useLive = () => { const r = useRef(true); useEffect(() => () => { r.current = false; }, []); return r; };
