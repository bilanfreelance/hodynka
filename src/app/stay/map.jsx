// Редактор карти території: власник складає її з готових частин, малює доріжки й річки пальцем, ставить свої місця.
// Дотик рахуємо самі (pick), а не через окремі фігури: тоді й тонку доріжку, і малий паркінг легко схопити пальцем.
import './map.css';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cnt, money } from '../../shared/dates.js'; import { files, rpc } from '../../shared/api.js'; import { photoUrl, shrink } from '../../shared/photo.jsx';
import { Btn, Icon, Round, Sheet, Spin, Tile, Toggle, cx, toast, useBack } from '../../shared/ui.jsx'; import { Screen } from '../frame.jsx'; import { Confirm, attempt, fresh, oops, useGuard, useLive, usePick, withCfg } from '../biz/lib.jsx';
import { PIECES, Piece, Pin, Territory, isLine, smooth, thin } from '../../shared/territory.jsx'; import { ICON, unitsOf, upTo } from './dates.jsx';

const H = 1.25, clamp = (v, a = 0, b = 100) => Math.min(b, Math.max(a, v)), r1 = n => Math.round(n * 10) / 10, MAX = 200, STEP = 2;
/** Половина ширини й висоти малюнка при масштабі 1, в одиницях поля 100×125 */
const SIZE = { lake: [16, 12.5], trees: [8, 6.5], parking: [4.5, 4.5], bridge: [6.5, 3.5], fire: [4.5, 4.5], gate: [4.5, 4.5] }, BORN = { lake: 1.2, trees: 1.2, parking: 1.4, bridge: 1.3, fire: 1.4, gate: 1.4 }, RANK = { lake: 0, river: 1, path: 2, bridge: 3 }, TURN = ['lake', 'bridge'];
const ORDER = ['trees', 'lake', 'path', 'river', 'parking', 'bridge', 'fire', 'gate'];
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy, t = q ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q, 0, 1) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const U = ([x, y]) => [x, y * H], pinsOf = us => Object.fromEntries(us.filter(u => u.map).map(u => [u.id, { x: +u.map.x, y: +u.map.y }]));
const docOf = cfg => { const t = cfg.business.territory; return { on: t ? !!t.on : true, photo: t?.photo || null, items: t?.items || [], pins: pinsOf(unitsOf(cfg)) }; };

export const TerritoryEdit = withCfg('Карта території', ({ a }) => {
  const { cfg, wide } = a, b = cfg.business, us = unitsOf(cfg), live = useLive(), base = useMemo(() => docOf(cfg), [cfg]), [d, setD] = useState(base), [past, setPast] = useState([]), [sel, setSel] = useState(null), [mode, setMode] = useState(null), [look, setLook] = useState(false), [sheet, open] = useState(), [busy, setBusy] = useState(''), [begun, begin] = useState(!!b.territory || Object.keys(base.pins).length > 0);
  const [tab, setTab] = useState('units'), fine = useRef(null), [ink, setInk] = useState(null), [fly, setFly] = useState(null), box = useRef(), pad = useRef(), drag = useRef(), now = useRef(d), [w, setW] = useState(0), made = useRef([]); now.current = d;
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y), dirty = !same(d, base), [leave, guard] = useGuard(dirty && !look), left = us.filter(u => !d.pins[u.id]);
  // Поле завжди 4:5 і вміщується на екрані цілком: сторінка не гортається, тож малювати ніщо не заважає
  useLayoutEffect(() => { const f = () => { const e = pad.current; e && setW(Math.floor(Math.min(e.clientWidth, e.clientHeight * .8))); }; f(); if (!pad.current) return; const o = new ResizeObserver(f); o.observe(pad.current); return () => o.disconnect(); }, [begun, look]);
  useEffect(() => () => { const keep = b.territory?.photo; const l = made.current.filter(x => x !== keep && x !== made.saved); if (l.length) files.drop(l).catch(() => {}); }, []);
  const push = was => setPast(p => [...p.slice(-49), was]), change = f => { push(now.current); setD(f(now.current)); }, undo = () => { const p = past[past.length - 1]; if (!p) return; setPast(past.slice(0, -1)); setD(p); setSel(null); };
  const setItem = (n, p) => o => ({ ...o, items: o.items.map((x, i) => i === n ? { ...x, ...p } : x) }), setPin = (id, at) => o => ({ ...o, pins: { ...o.pins, [id]: at } });

  // ---------- куди натиснули ----------
  const pos = ev => { const r = box.current.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * 100, (ev.clientY - r.top) / r.height * 100]; };
  const pick = p => {
    const o = now.current, px = 100 / w, q = U(p), near = 22 * px; let best = null;
    for (const [id, at] of Object.entries(o.pins)) if (us.some(u => u.id === id)) { const c = U([at.x, at.y]), dd = Math.hypot(q[0] - c[0], q[1] - c[1]); if (dd < near + 2 * px && (!best || dd < best.d)) best = { d: dd, s: { pin: id } }; }
    if (best) return best.s;
    o.items.forEach((i, n) => { let dd; if (isLine(i.k)) { const l = i.pts.map(U); dd = Infinity; for (let k = 1; k < l.length; k++) dd = Math.min(dd, segDist(q, l[k - 1], l[k])); if (dd > Math.max(i.k === 'river' ? 4 : 3, 14 * px)) return; }
      else { const [sx, sy] = SIZE[i.k], c = U([i.x, i.y]), t = -(i.r || 0) * Math.PI / 180, dx = q[0] - c[0], dy = q[1] - c[1], x = dx * Math.cos(t) - dy * Math.sin(t), y = dx * Math.sin(t) + dy * Math.cos(t); if (Math.abs(x) > Math.max(sx * i.s, near) || Math.abs(y) > Math.max(sy * i.s, near)) return; dd = Math.hypot(dx, dy); }
      const rank = (RANK[i.k] ?? 4) + (sel?.n === n ? 10 : 0); if (!best || rank > best.rank || (rank === best.rank && dd < best.d)) best = { d: dd, rank, s: { n } }; });
    return best?.s || null;
  };
  const onHandle = p => { const i = sel?.n != null && now.current.items[sel.n]; if (!i || isLine(i.k)) return false; const h = handleAt(i), q = U(p); return Math.hypot(q[0] - h[0], q[1] - h[1]) < 20 * 100 / w; };

  // ---------- палець і миша ----------
  const down = ev => {
    if (ev.button > 0 || drag.current) return; const p = pos(ev); box.current.setPointerCapture?.(ev.pointerId); ev.preventDefault(); box.current.focus({ preventScroll: true });
    if (mode) { if (now.current.items.length >= MAX && mode.n == null) return toast(`На карті вже ${MAX} елементів. Прибери щось зайве`); drag.current = { id: ev.pointerId, ink: [p.map(v => clamp(v))] }; setInk(drag.current.ink); return; }
    if (onHandle(p)) { const i = now.current.items[sel.n], c = U([i.x, i.y]), q = U(p); drag.current = { id: ev.pointerId, size: sel.n, s0: i.s, d0: Math.max(2, Math.hypot(q[0] - c[0], q[1] - c[1])), was: now.current }; return; }
    const s = pick(p); setSel(s); if (!s) return; const o = now.current, i = s.n != null && o.items[s.n], at = s.pin ? o.pins[s.pin] : i;
    drag.current = { id: ev.pointerId, s, p, x: ev.clientX, y: ev.clientY, from: isLine(i?.k) ? i.pts : [at.x, at.y], was: o };
  };
  const move = ev => {
    const g = drag.current; if (!g || g.id !== ev.pointerId) return; const p = pos(ev);
    if (g.ink) { const list = ev.getCoalescedEvents?.() || []; for (const e of list.length ? list : [ev]) { const c = pos(e).map(v => clamp(v)), l = g.ink[g.ink.length - 1]; if (Math.hypot(c[0] - l[0], (c[1] - l[1]) * H) > .6) g.ink.push(c); } setInk([...g.ink]); return; }
    if (g.size != null) { const i = g.was.items[g.size], c = U([i.x, i.y]), q = U(p); g.moved = 1; setD(setItem(g.size, { s: Math.round(clamp(g.s0 * Math.hypot(q[0] - c[0], q[1] - c[1]) / g.d0, .5, 2.5) * 100) / 100 })); return; }
    if (!g.moved && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 4) return; g.moved = 1; setD(shift(g.s, g.from, p[0] - g.p[0], p[1] - g.p[1]));
  };
  /** Зсунути обране; доріжка їде цілою і не виходить за край */
  const shift = (s, from, dx, dy) => { if (Array.isArray(from[0])) { const xs = from.map(q => q[0]), ys = from.map(q => q[1]); dx = clamp(dx, -Math.min(...xs), 100 - Math.max(...xs)); dy = clamp(dy, -Math.min(...ys), 100 - Math.max(...ys)); return setItem(s.n, { pts: from.map(q => [r1(q[0] + dx), r1(q[1] + dy)]) }); } const at = { x: r1(clamp(from[0] + dx)), y: r1(clamp(from[1] + dy)) }; return s.pin ? setPin(s.pin, at) : setItem(s.n, at); };
  const up = ev => {
    const g = drag.current; if (!g || (ev && g.id !== ev.pointerId)) return; drag.current = null;
    if (g.ink) { setInk(null); const pts = thin(g.ink), far = g.ink.reduce((m, q) => Math.max(m, Math.hypot(q[0] - g.ink[0][0], (q[1] - g.ink[0][1]) * H)), 0); if (ev?.type === 'pointercancel' || pts.length < 2 || far < 4) return; const { k, n } = mode; change(o => ({ ...o, items: n != null ? o.items.map((x, i) => i === n ? { k, pts } : x) : [...o.items, { k, pts }] })); if (n != null) { setMode(null); setSel({ n }); } return; }
    if (g.moved && !same(g.was, now.current)) push(g.was);
  };

  // ---------- додати ----------
  /** Вільне місце ближче до середини, щоб нове не лягало на вже поставлене */
  const spot = () => { const o = now.current, busy = [...Object.values(o.pins), ...o.items.filter(i => !isLine(i.k))].map(i => U([i.x, i.y])); for (let k = 0; k < 60; k++) { const t = k * 2.4, r = 5 * Math.sqrt(k), x = 50 + r * Math.cos(t), y = 46 + r * Math.sin(t) * .8; if (x > 8 && x < 92 && y > 8 && y < 88 && busy.every(q => Math.hypot(q[0] - x, q[1] - y * H) > 15)) return [r1(x), r1(y)]; } return [50, 50]; };
  const put = (it, at) => { const [x, y] = (at || spot()).map(v => r1(clamp(v))); if (it.pin) { change(setPin(it.pin, { x, y })); return setSel({ pin: it.pin }); } if (now.current.items.length >= MAX) return toast(`На карті вже ${MAX} елементів. Прибери щось зайве`); const n = now.current.items.length; change(o => ({ ...o, items: [...o.items, { k: it.k, x, y, s: BORN[it.k], r: 0 }] })); setSel({ n }); };
  /** Кнопка палітри: натиснути або перетягти просто на карту */
  const src = (it, icon) => { const line = isLine(it.k), tap = () => { if (line) { setSel(null); setMode({ k: it.k }); } else put(it); }; let g = null;
    return { onClick: ev => { if (ev.currentTarget.flew) { ev.currentTarget.flew = false; return; } tap(); }, onContextMenu: ev => ev.preventDefault(), ...(!line && { onPointerDown: ev => { if (ev.button > 0) return; g = { x: ev.clientX, y: ev.clientY, el: ev.currentTarget, id: ev.pointerId }; const el = g.el; el.flew = false;
      const mv = e => { if (e.pointerId !== g.id) return; if (!g.on) { const dx = Math.abs(e.clientX - g.x), dy = Math.abs(e.clientY - g.y); if (Math.max(dx, dy) < 8 || (e.pointerType !== 'mouse' && dy < dx)) return; g.on = 1; el.flew = true; } e.preventDefault(); setFly({ icon, x: e.clientX, y: e.clientY }); }, end = e => { if (e.pointerId !== g.id) return; removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); setFly(null); if (g.on && e.type === 'pointerup') { const p = pos(e); if (p[0] > -4 && p[0] < 104 && p[1] > -4 && p[1] < 104) put(it, p); setTimeout(() => { el.flew = false; }, 50); } };
      addEventListener('pointermove', mv, { passive: false }); addEventListener('pointerup', end); addEventListener('pointercancel', end); } }) }; };

  // ---------- обране ----------
  const it = sel?.n != null ? d.items[sel.n] : null, su = sel?.pin && us.find(u => u.id === sel.pin), name = su ? su.name : it ? PIECES[it.k][0] : '';
  const drop = () => { if (!it && !su) return; change(o => su ? { ...o, pins: Object.fromEntries(Object.entries(o.pins).filter(([k]) => k !== su.id)) } : { ...o, items: o.items.filter((_, i) => i !== sel.n) }); setSel(null); };
  const size = k => { if (!it || isLine(it.k)) return; const s = Math.round(clamp(it.s + k, .5, 2.5) * 100) / 100; if (s !== it.s) change(setItem(sel.n, { s })); }, turn = () => it && change(setItem(sel.n, { r: ((it.r || 0) + 30) % 360 }));
  const keys = ev => {
    const A = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]; if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); return undo(); }
    if (ev.key === 'Escape' && (sel || mode)) { ev.preventDefault(); ev.stopPropagation(); setSel(null); setMode(null); return; } if (!it && !su) return;
    if (A) { ev.preventDefault(); const k = ev.shiftKey ? 5 : STEP / 2, t = Date.now(), f = shift(sel, isLine(it?.k) ? it.pts : su ? [d.pins[su.id].x, d.pins[su.id].y] : [it.x, it.y], A[0] * k, A[1] * k); if (t - (last.current.t || 0) > 900 || last.current.s !== JSON.stringify(sel)) push(d); last.current = { t, s: JSON.stringify(sel) }; setD(f); }
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); drop(); } else if (ev.key === '+' || ev.key === '=') size(.15); else if (ev.key === '-') size(-.15);
  }, last = useRef({});
  const focus = s => ev => { if (ev.currentTarget.matches(':focus-visible') && !drag.current) setSel(s); };

  // ---------- фото й збереження ----------
  const [input, choose] = usePick(async ([f]) => { setBusy('photo'); try { const old = await files.list(b.id, 'map'), keep = [b.territory?.photo, now.current.photo]; if (old.length > 2) await files.drop(old.filter(x => !keep.includes(x)).slice(0, old.length - 1)); const path = fresh(b.id, 'map'); await files.put(path, await shrink(f, 'map')); made.current.push(path); if (!live.current) return; change(o => ({ ...o, photo: path, items: [] })); setSel(null); setMode(null); begin(true); open(null); if (us.length) toast('Тепер постав на план свої місця'); } catch (e) { oops(e); } finally { live.current && setBusy(''); } });
  const save = async () => {
    setBusy('save'); const o = now.current, none = !o.on && !o.photo && !o.items.length;
    const ok = await attempt(async () => { await rpc('save_business', { p_business_id: b.id, p: { territory: none ? null : { on: o.on, photo: o.photo, items: o.items } } }); made.saved = o.photo; const ch = us.filter(u => !same(o.pins[u.id] || null, base.pins[u.id] || null)); for (let i = 0; i < ch.length; i += 4) await Promise.all(ch.slice(i, i + 4).map(u => rpc('save_unit', { p_business_id: b.id, p: { id: u.id, map: o.pins[u.id] || null } }))); });
    if (ok) { fine.current = o; files.list(b.id, 'map').then(l => files.drop(l.filter(x => x !== o.photo))).catch(() => {}); made.current = []; } await a.reload(); if (!live.current) return; setBusy(''); if (ok) { setPast([]); setSel(null); toast(o.on ? 'Карту збережено, гості вже її бачать' : 'Карту збережено. Гості її поки не бачать'); }
  };
  // Після збереження база могла округлити числа: беремо її вигляд, якщо власник нічого не змінив тим часом
  const sent = useRef(base); useEffect(() => { const old = sent.current; sent.current = base; if (!same(old, base) && (same(now.current, old) || same(now.current, fine.current))) setD(base); }, [base]);

  if (!begun) return <Screen back title="Карта території" class="ln">{input}<p class="dim" style="padding:0 4px 16px;line-height:22px">Гості побачать, де стоїть кожне місце, де озеро й паркінг, і оберуть просто на карті. Карта необовʼязкова: без неї гості бачать звичайний список.</p>
    <div class="me-new"><Tile i={0} icon="edit" title="Скласти самому" text="З готових частин" on={false} onClick={() => begin(true)} /><Tile i={1} icon="image" title={busy ? 'Завантажую…' : 'Фото або план'} text="Лише розставити місця" on={false} onClick={() => !busy && choose()} /></div></Screen>;
  if (look) return <Preview d={d} us={us} cur={b.currency} onClose={() => setLook(false)} />;

  const tool = (icon, t, on, off) => <Round icon={icon} s={20} label={t} disabled={off} onClick={on} />, hl = it && !isLine(it.k) && { c: U([it.x, it.y]), w: SIZE[it.k][0] * it.s + 1.5, h: SIZE[it.k][1] * it.s + 1.5, p: handleAt(it) };
  const drawing = mode && <div class="me-draw" role="status"><span class="grow"><b class="t2">{mode.k === 'river' ? 'Малюй річку' : 'Малюй доріжку'}</b><span class="sm dim">Веди пальцем по карті, лінія сама вирівняється.</span></span><Btn size="xs" onClick={() => setMode(null)}>Готово</Btn></div>;
  const chosen = !mode && (it || su) && <div class="me-sel"><span class="me-nm"><b class="t2 cut">{name}</b><span class="sm dim cut">{su ? 'перетягни, куди треба' : isLine(it.k) ? 'можна пересунути' : 'тягни кружечок, щоб збільшити'}</span></span><span class="me-tl">{it && !isLine(it.k) && <>{tool('minus', 'Менше', () => size(-.2), it.s <= .5)}{tool('plus', 'Більше', () => size(.2), it.s >= 2.5)}</>}{it && TURN.includes(it.k) && tool('repeat', 'Повернути', turn)}{it && isLine(it.k) && <Btn kind="sec" size="xs" onClick={() => { setMode({ k: it.k, n: sel.n }); setSel(null); }}>Намалювати заново</Btn>}{tool('trash', su ? 'Прибрати з карти' : 'Прибрати', drop)}<span class="grow" /><Btn size="xs" onClick={() => setSel(null)}>Готово</Btn></span></div>;
  // На телефоні внизу завжди одна смуга сталої висоти: інакше карта стрибала б під пальцем
  const both = left.length > 0 && !d.photo, show = !left.length ? 'draw' : d.photo ? 'units' : tab, H2 = (k, t) => both && !wide ? <button type="button" class="me-tb" aria-pressed={show === k} onClick={() => setTab(k)}>{t}</button> : <h2 class="sm">{t}</h2>;
  const units = left.length > 0 && <div class="me-tray">{left.map(u => <button type="button" key={u.id} class="me-u" {...src({ pin: u.id }, ICON(u.kind))} aria-label={`${u.name}: поставити на карту`}><Icon n={ICON(u.kind)} s={20} /><span class="cut">{u.name}</span></button>)}</div>;
  const parts = !d.photo && <div class="me-tray">{ORDER.map(k => <button type="button" key={k} class="me-p" {...src({ k }, PIECES[k][1])} aria-label={isLine(k) ? `${PIECES[k][0]}: малювати пальцем` : `${PIECES[k][0]}: додати`}><i class="tr"><svg viewBox={{ lake: '-19 -16 38 32', trees: '-10 -8 20 16' }[k] || (isLine(k) ? '0 0 38 32' : '-8.500 -7 17 14')} aria-hidden="true"><Piece i={isLine(k) ? { k, pts: k === 'path' ? [[4, 20], [14, 14], [22, 14], [34, 5]] : [[-4, 6], [12, 9], [24, 17], [42, 18]] } : { k, x: 0, y: 0, s: 1, r: 0 }} /></svg></i><span>{PIECES[k][0]}</span></button>)}</div>;
  const unitsT = `Твої місця: ${left.length}`, partsT = 'Що є на території', none = !left.length && d.photo && <p class="sm dim" style="padding:6px 4px">{us.length ? 'Усі місця на карті. Торкнись місця, щоб пересунути його або прибрати.' : 'Додай свої місця в розділі «Місця», і вони зʼявляться тут.'}</p>;
  const tray = wide ? <>{drawing || chosen || <p class="me-tip sm dim">Натисни те, що хочеш додати, або перетягни просто на карту.</p>}{units && <div class="me-row">{H2('units', 'Ще не на карті')}{units}</div>}{parts && <div class="me-row">{H2('draw', partsT)}{parts}</div>}{none}</>
    : <div class="me-bar">{drawing || chosen || <><div class="row g16">{left.length > 0 && H2('units', unitsT)}{!d.photo && H2('draw', partsT)}</div>{none || (show === 'units' ? units : parts)}</>}</div>;
  const foot = <div class="me-f"><Btn kind="sec" class="grow" onClick={() => { setSel(null); setMode(null); setLook(true); }}>Як бачить гість</Btn><Btn class="grow" disabled={!dirty || !!busy} busy={busy === 'save'} onClick={save}>Зберегти</Btn></div>;
  return <Screen back={leave} title="Карта території" class="me" bar={!wide && <>{tray}{foot}</>} right={<><Round icon="undo" label="Скасувати крок" disabled={!past.length} onClick={undo} /><Round icon="more" label="Фото, план, очистити" onClick={() => open('more')} /></>}>{input}
    <div class="me-w" onKeyDown={keys}><div class="me-m"><div class="me-on"><span class="grow"><b class="t2">Показувати гостям</b>{wide && <span class="sm dim">{d.on ? 'Карта буде на сторінці бронювання' : 'Гості бачать звичайний список'}</span>}</span><Toggle checked={d.on} label="Показувати карту гостям" onChange={on => change(o => ({ ...o, on }))} /></div>
      <div class="me-pad" ref={pad}>{w > 0 && <div class={cx('me-box', mode && 'draw', !d.on && 'dim-map')} ref={box} style={{ width: w, height: w * H }} tabIndex={-1} role="application" aria-label="Карта території. Tab обирає елемент, стрілки пересувають, Delete прибирає" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={ev => ev.preventDefault()}>
        <Territory t={d} photo={d.photo && photoUrl(d.photo)} gProps={n => ({ tabIndex: 0, role: 'button', 'aria-label': PIECES[d.items[n].k][0], 'aria-pressed': sel?.n === n, 'data-n': n, class: sel?.n === n && isLine(d.items[n].k) ? 'me-line' : undefined, onFocus: focus({ n }) })}>
          <svg class="me-over" viewBox="0 0 100 125" aria-hidden="true">{ink && ink.length > 1 && <path d={smooth(thin(ink))} class={mode?.k === 'river' ? 'tr-river' : 'tr-path'} />}{hl && <><rect x={hl.c[0] - hl.w} y={hl.c[1] - hl.h} width={hl.w * 2} height={hl.h * 2} rx="3" transform={`rotate(${it.r || 0} ${hl.c[0]} ${hl.c[1]})`} class="me-ring" /><circle cx={hl.p[0]} cy={hl.p[1]} r={9 * 100 / w} class="me-h" /></>}</svg>
          {us.filter(u => d.pins[u.id]).map(u => <Pin key={u.id} at={d.pins[u.id]} icon={ICON(u.kind)} name={u.name} label={u.name} sel={sel?.pin === u.id} busy={u.hidden} onFocus={focus({ pin: u.id })} />)}</Territory>
        {!d.photo && !d.items.length && !Object.keys(d.pins).length && !mode && !ink && <p class="me-hint">Перетягни сюди своє місце, дерева чи озеро</p>}{busy === 'photo' && <span class="me-hint"><Spin /></span>}</div>}</div></div>
      {wide && <aside class="me-side">{tray}<span class="grow" />{foot}</aside>}</div>
    {fly && <span class="me-fly" style={{ left: fly.x, top: fly.y }}><Icon n={fly.icon} s={24} /></span>}
    {sheet === 'more' && <Sheet title="Карта території" onClose={() => open(null)}><div class="col g8"><Btn kind="card" icon="image" busy={busy === 'photo'} onClick={() => d.items.length && !d.photo ? open('swap') : choose()}>{d.photo ? 'Інше фото або план' : 'Фото або план замість малюнка'}</Btn>{d.photo && <Btn kind="card" icon="edit" onClick={() => { change(o => ({ ...o, photo: null })); open(null); }}>Прибрати фото й намалювати</Btn>}{(d.items.length > 0 || Object.keys(d.pins).length > 0) && <Btn kind="card" class="red" icon="trash" onClick={() => { change(o => ({ ...o, photo: null, items: [], pins: {} })); setSel(null); open(null); toast('Карту очищено', ['Повернути', () => setD(d)]); }}>Очистити карту</Btn>}<p class="sm dim" style="padding:6px 4px">Самі місця нікуди не зникнуть: з карти зникають лише позначки. Нічого не зміниться для гостей, доки не натиснеш «Зберегти».</p></div></Sheet>}
    {sheet === 'swap' && <Confirm title="Замінити малюнок на фото?" text={`${cnt(d.items.length, 'елемент', 'елементи', 'елементів')} малюнка зникне, твої місця лишаться. Повернути можна кнопкою «Скасувати крок».`} yes="Обрати фото" no="Лишити" red={false} onClose={() => open(null)} onYes={choose} />}
    {guard}</Screen>;
}, { can: a => a.isAdmin });
/** Кружечок у правому нижньому куті обраного: за нього збільшують */
const handleAt = i => { const c = U([i.x, i.y]), [w, h] = SIZE[i.k], x = w * i.s + 1.5, y = h * i.s + 1.5, t = (i.r || 0) * Math.PI / 180, at = (a, b) => [c[0] + a * Math.cos(t) - b * Math.sin(t), c[1] + a * Math.sin(t) + b * Math.cos(t)]; return [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => at(a * x, b * y)).find(q => q[0] > 3 && q[0] < 97 && q[1] > 3 && q[1] < 122) || [clamp(c[0], 4, 96), clamp(c[1], 4, 121)]; };

/** Те саме, що побачить гість: місця з цінами, дотик відкриває картку */
function Preview({ d, us, cur, onClose }) {
  useBack(onClose);
  const seen = us.filter(u => !u.hidden), on = seen.filter(u => d.pins[u.id]), off = seen.filter(u => !d.pins[u.id]), [id, set] = useState(on[0]?.id), u = on.find(x => x.id === id), price = x => money(x.price, cur) + (x.by === 'hour' ? '/год' : '');
  return <Screen back={onClose} title="Як бачить гість" class="me-look" bar={<>{u && <div class="row g12" style="padding:0 4px 14px"><span class="av" style="width:56px;height:56px;border-radius:18px;background:var(--lil)">{u.photos[0] ? <img class="fc" src={photoUrl(u.photos[0])} alt="" /> : <Icon n={ICON(u.kind)} s={26} />}</span><span class="grow"><b class="t1 cut" style="display:block">{u.name}</b><span class="sm dim cut" style="display:block">{[upTo(u.guests), u.note].filter(Boolean).join(', ')}</span></span><b class="t1 nw">{price(u)}</b></div>}<Btn kind="sec" style="width:100%" onClick={onClose}>Назад до карти</Btn></>}>
    {!d.on && <p class="sy-w">Карту зараз вимкнено: гості бачать звичайний список місць.</p>}{!on.length && <p class="sy-w">На карті ще немає місць, тож гості нічого не зможуть на ній обрати.</p>}
    <div class="me-look-m"><Territory t={d} photo={d.photo && photoUrl(d.photo)}>{on.map(x => <Pin key={x.id} at={d.pins[x.id]} icon={ICON(x.kind)} name={x.name} label={price(x)} sel={x.id === id} onClick={() => set(x.id)} />)}</Territory></div>
    {off.length > 0 && on.length > 0 && <p class="sm dim" style="padding:12px 4px">Ще не на карті: {off.map(x => x.name).join(', ')}. Гості знайдуть їх у списку під картою.</p>}</Screen>;
}
