import { createPortal } from 'preact/compat';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ICONS } from './icons.js';
import { photoUrl } from './config.js';
import { initials, dayNum, wd, WD, daysInMonth, addDays } from './dates.js';

export const cx = (...a) => a.filter(Boolean).join(' ');
export const Icon = ({ n, s = 22, w = 1.6, ...p }) => <svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={w} stroke-linecap="round" stroke-linejoin="round" style="flex:none;display:block" dangerouslySetInnerHTML={{ __html: ICONS[n] || '' }} {...p} />;
export const Spin = () => <span class="spin" role="status" aria-label="Завантаження" />;

/** kind: pri | sec | card. onClick може бути async: кнопка сама блокується й показує очікування */
export function Btn({ kind = 'pri', size, icon, children, onClick, disabled, class: c, busy, ...p }) {
  const [b, set] = useState(false), live = useRef(true); useEffect(() => () => { live.current = false; }, []);
  const go = async e => { if (b) return; const r = onClick?.(e); if (r?.then) { set(true); try { await r; } finally { live.current && set(false); } } };
  return <button type="button" class={cx('btn', kind, size, c)} disabled={disabled} aria-busy={b || busy || undefined} onClick={go} {...p}>{b || busy ? <Spin /> : icon && <Icon n={icon} s={20} />}{children}</button>;
}
export const Round = ({ icon, label, s = 22, class: c, dot, ...p }) => { const T = p.href ? 'a' : 'button'; return <T {...(p.href ? {} : { type: 'button' })} class={cx('rb', c)} aria-label={label} {...p}><Icon n={icon} s={s} />{dot && <i style="position:absolute;top:11px;right:12px;width:9px;height:9px;border-radius:9px;background:var(--red);border:2px solid var(--card);box-sizing:content-box" />}</T>; };
export const Face = ({ photo }) => <img class="fc" key={photo} src={photoUrl(photo)} alt="" decoding="async" onError={e => { e.currentTarget.hidden = true; }} />;
/** photo: назва файлу; поки фото немає або воно не відкрилося, видно ініціали */
export const Avatar = ({ name, s = 48, bg = 'var(--lil)', fg, photo }) => <span class="av" aria-hidden="true" style={{ width: s, height: s, background: bg, color: fg, fontSize: Math.round(s * .34) }}>{initials(name)}{photo && <Face photo={photo} />}</span>;
/** Кольори майстрів за порядком: [тло, текст, другорядний текст, рамка] */
export const TINT = [['var(--lil)', 'var(--ti)', 'var(--ti2)', 'transparent'], ['var(--blu)', 'var(--ti)', 'var(--ti2)', 'transparent'], ['var(--lil2)', 'var(--ink)', 'var(--ink2)', 'var(--lil)'], ['var(--blu2)', 'var(--ink)', 'var(--ink2)', 'var(--blu)'], ['var(--mut)', 'var(--ink)', 'var(--ink2)', 'var(--line)']];
export const tint = i => TINT[((i % TINT.length) + TINT.length) % TINT.length];

/** options: [[value, label], ...] */
export const Segmented = ({ value, options, onChange, lem, label }) => { const i = Math.max(0, options.findIndex(o => o[0] === value)); return <div class={cx('seg', lem && 'lem')} role="group" aria-label={label}><i style={{ width: `calc((100% - 4px)/${options.length})`, transform: `translateX(${i * 100}%)` }} />{options.map(([v, t]) => <button type="button" key={v} class="cut" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div>; };
export const Toggle = ({ checked, onChange, label }) => <button type="button" role="switch" class="tg" aria-checked={!!checked} aria-label={label} onClick={() => onChange(!checked)} />;
/** Поле: as=input|textarea|select; onInput отримує рядок */
export function Field({ label, as: T = 'input', value, onInput, error, children, class: c, mut, inputRef, ...p }) {
  return <div><label class={cx('fld', error && 'bad', mut && 'mut', c)}><span>{label}</span><T ref={inputRef} value={value ?? ''} onInput={e => onInput?.(e.currentTarget.value)} aria-invalid={!!error || undefined} {...(T === 'select' ? { onChange: e => onInput?.(e.currentTarget.value) } : {})} {...p}>{children}</T></label>{error && <div class="bad-t" role="alert">{error}</div>}</div>;
}

// ---------- кнопка «Назад» (Android, Esc) ----------
const backs = [];
export function useBack(fn, on = true) { const r = useRef(fn); r.current = fn; useEffect(() => { if (!on) return; const f = () => r.current(); backs.push(f); return () => { const i = backs.indexOf(f); if (i >= 0) backs.splice(i, 1); }; }, [on]); }
/** Скільки обробників «назад» зараз діє */
export const backsDepth = () => backs.length; let esc = false; /** «Назад» натиснули клавішею Esc */ export const isEsc = () => esc;
export const goBack = () => { const f = backs[backs.length - 1]; if (!f) return false; return f() !== false; };
if (typeof window !== 'undefined') { window.__back = goBack; window.addEventListener('keydown', e => { if (e.key === 'Escape' && backs.length) { e.preventDefault(); esc = true; try { goBack(); } finally { esc = false; } } }); }

/** Шторка знизу. footer: кнопки. Закривається фоном, «Назад», Esc */
export function Sheet({ title, onClose, footer, children, sub }) {
  const el = useRef(); useBack(onClose);
  useLayoutEffect(() => { const was = document.activeElement; el.current.focus(); return () => was?.focus?.(); }, []);
  const trap = e => { if (e.key !== 'Tab') return; const f = [...el.current.querySelectorAll('button,a[href],input,select,textarea,[tabindex="0"]')].filter(x => !x.disabled && x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && (document.activeElement === a || document.activeElement === el.current)) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } };
  // Потягнути шапку вниз пальцем: те саме, що хрестик
  const g = useRef(null), slide = (y, on) => { const s = el.current; if (!s) return; s.style.animation = 'none'; s.style.transition = on ? 'none' : 'transform .24s var(--ez)'; s.style.transform = y ? `translateY(${y}px)` : ''; };
  const pull = { onTouchStart: e => { g.current = e.touches.length === 1 && innerWidth < 600 ? { y: e.touches[0].clientY, t: Date.now(), d: 0 } : null; }, onTouchMove: e => { const o = g.current; if (!o) return; o.d = Math.max(0, e.touches[0].clientY - o.y); if (o.d > 6) slide(o.d, true); }, onTouchEnd: () => { const o = g.current; g.current = null; if (!o || o.d <= 6) return; if (o.d > 110 || (o.d > 40 && Date.now() - o.t < 250)) onClose(); slide(0); }, onTouchCancel: () => { if (g.current?.d) slide(0); g.current = null; } };
  return createPortal(<><div class="dimmer" onClick={onClose} /><section class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={el} onKeyDown={trap}><div class="grab" {...pull} /><div class="hd" {...pull}><div class="grow"><h2 class="h2">{title}</h2>{sub && <p class="sm dim" style="margin-top:4px">{sub}</p>}</div><Round icon="x" label="Закрити" onClick={onClose} style="background:var(--mut)" /></div><div class="bd">{children}</div>{footer && <div class="ft">{footer}</div>}</section></>, document.body);
}

// ---------- сповіщення внизу ----------
let push; export const toast = (text, action) => push?.({ text, action, id: Math.random() });
/** Подвійний дотик: екран уже змінився, і другий дотик потрапляє в чужу кнопку на тому самому місці (скасували й одразу «Забронювати знову»). Такий не рахуємо */
let tap = null;
globalThis.addEventListener?.('click', e => {
  if (!e.isTrusted || !(e.clientX || e.clientY)) return;
  const el = e.target.closest?.('button,a,label,input'), o = tap; tap = { el, t: e.timeStamp, x: e.clientX, y: e.clientY };
  if (o?.el && el && o.el !== el && !o.el.isConnected && e.timeStamp - o.t < 400 && Math.hypot(e.clientX - o.x, e.clientY - o.y) < 24) { e.preventDefault(); e.stopPropagation(); }
}, true);
/** Де закінчується вільне місце над нижніми кнопками чи меню: сповіщення стає над ними й нічого не закриває */
const barTop = () => { const S = document.querySelectorAll('.sheet'), l = [...(S.length ? S[S.length - 1].querySelectorAll('.ft') : document.querySelectorAll('.scr-f,.nav,.bar'))].map(e => e.getBoundingClientRect()).filter(r => r.width && r.bottom > innerHeight - 40 && r.top > innerHeight * .45); return l.length ? innerHeight - Math.min(...l.map(r => r.top)) + 12 : 24; };
export function Toasts() { const [t, set] = useState(), el = useRef(); push = set; useLayoutEffect(() => { if (!t) return; const f = () => { el.current && (el.current.style.bottom = barTop() + 'px'); }, x = setInterval(f, 150); f(); return () => clearInterval(x); }, [t]); useEffect(() => { if (!t) return; const x = setTimeout(() => set(null), t.action ? 6000 : 3200); return () => clearTimeout(x); }, [t]); return t && <div class="toast" role="status" ref={el}><div key={t.id}><span>{t.text}</span>{t.action && <button type="button" onClick={() => { set(null); t.action[1](); }}>{t.action[0]}</button>}</div></div>; }

/** [data, error, reload, setData]; load має бути стабільним за deps */
export function useLoad(load, deps) {
  const [s, set] = useState({}), n = useRef(0);
  const run = useCallback(() => { const id = ++n.current; return Promise.resolve(load((d, m) => id === n.current && set({ d, stale: m?.stale }))).then(d => { if (id === n.current && d !== undefined) set({ d }); }, e => { if (id === n.current) set(p => ({ d: p.d, e })); }); }, deps);
  useEffect(() => { set(p => ({ d: undefined })); run(); return () => { n.current++; }; }, [run]);
  return [s.d, s.e, run, d => set({ d })];
}

// ---------- лілія та логотип ----------
const petal = (l, w) => `M0 0C${w * .55} ${-l * .16} ${w} ${-l * .52} 0 ${-l}C${-w} ${-l * .52} ${-w * .55} ${-l * .16} 0 0Z`, half = (l, w) => `M0 0C${w * .55} ${-l * .16} ${w} ${-l * .52} 0 ${-l}Z`;
/** check: намалювати галочку в серці квітки; bloom: розкрити один раз */
export const Lily = ({ size = 320, back = 'var(--vio)', front = '#fff', fold = 'var(--lil2)', core = 'var(--lem)', turn = 0, check, bloom, stamen = 'var(--ti)', ...p }) => <svg aria-hidden="true" class={bloom ? 'bloom' : undefined} width={size} height={size} viewBox="-100 -100 200 200" {...p}>
  {[0, 1, 2].map(k => <g key={'b' + k} transform={`rotate(${turn + 60 + k * 120})`}><path class="pt" d={petal(97, 42)} fill={back} style={{ animationDelay: k * 40 + 'ms' }} /></g>)}
  {[0, 1, 2].map(k => <g key={'f' + k} transform={`rotate(${turn + k * 120})`}><g class="pt" style={{ animationDelay: 120 + k * 40 + 'ms' }}><path d={petal(99, 47)} fill={front} /><path d={half(99, 47)} fill={fold} /></g></g>)}
  {stamen && [0, 1, 2, 3, 4, 5].map(k => <g key={k} transform={`rotate(${turn + 30 + k * 60})`}><path d={`M0 0V${-34 - 5 * (k % 2)}`} stroke={stamen} stroke-width="1.2" /><circle cy={-34 - 5 * (k % 2)} r="2.8" fill={stamen} /></g>)}
  <circle r={check ? 17 : 12} fill={core} />{check && <path d="M-7 .5-2 5.5 7.500-5" fill="none" stroke="#1F1D26" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="24" style="animation:h-draw .35s .35s var(--ez) backwards" />}
</svg>;
/** Картка вибору: контур і порожній кружечок показують, що її можна натиснути */
const TONE = ['var(--lil)', 'var(--blu)', 'var(--lem)'];
export const Tile = ({ icon, title, text, on, i = 0, onClick }) => <button type="button" class="tl" aria-pressed={on} onClick={onClick} style={{ '--a': TONE[i % 3], animationDelay: i * 35 + 'ms' }}><span class="tl-i"><Icon n={icon} /></span><span class="tl-t"><span class="t1 cut">{title}</span><span class="xs cut">{text}</span></span><span class="tl-c"><Icon n="check" s={16} w={2.2} /></span></button>;
export const Logo = ({ s = 32, t = 22 }) => <span class="row" style="display:inline-flex;gap:10px"><svg aria-hidden="true" width={s} height={s} viewBox="-100 -100 200 200" style="flex:none"><circle r="100" fill="#6D50E0" />{Array.from({ length: 12 }, (_, i) => <path key={i} d={petal(50, 23)} transform={`rotate(${i * 30}) translate(0 -38)`} fill={i === 2 ? '#FBFC7C' : '#fff'} />)}</svg><b style={{ fontSize: t, lineHeight: s + 'px', fontWeight: 600, letterSpacing: '-.05em' }}>Hodynka</b></span>;

export const Empty = ({ icon = 'calendar', title, text, children }) => <div class="col in" style="align-items:center;text-align:center;padding:40px 24px;gap:8px"><span class="av" style="width:64px;height:64px;background:var(--lil2);color:var(--ink);margin-bottom:8px"><Icon n={icon} s={26} /></span><div class="t1">{title}</div>{text && <p class="sm dim" style="max-width:280px">{text}</p>}{children && <div style="margin-top:12px">{children}</div>}</div>;
export const Skeleton = ({ h = 72, n = 3 }) => <div class="col g8" aria-hidden="true">{Array.from({ length: n }, (_, i) => <div class="sk" key={i} style={{ height: h }} />)}</div>;

/** Сітка місяця: month = YYYY-MM-01; cell(date, inMonth) повертає вміст клітинки */
export const MonthGrid = ({ month, cell }) => { const lead = wd(month) - 1, n = daysInMonth(month), rows = Math.ceil((lead + n) / 7); return <div role="grid"><div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr))">{WD.map(x => <div class="xs dim" key={x} style="text-align:center;padding-bottom:8px">{x}</div>)}{Array.from({ length: rows * 7 }, (_, i) => { const d = addDays(month, i - lead); return <div key={d} style="display:flex;justify-content:center;padding:4px 0">{cell(d, i >= lead && i < lead + n, dayNum(d))}</div>; })}</div></div>; };
