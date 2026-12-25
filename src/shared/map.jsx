// Маленька карта без бібліотеки: кілька плиток OpenStreetMap і точка. Плитки просимо лише для видимого шматка, браузер сам їх кешує.
import './map.css'; import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'; import { Icon, cx } from './ui.jsx'; import { TILES } from './config.js';
const T = 256, MAX = 19, r6 = n => Math.round(n * 1e6) / 1e6, lim = (n, a, b) => Math.min(b, Math.max(a, n));
export const toXY = ({ lat, lng }, z) => { const s = Math.sin(lat * Math.PI / 180), n = T * 2 ** z; return [(lng + 180) / 360 * n, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
export const toGeo = (x, y, z) => { const n = T * 2 ** z; return { lat: r6(lim(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI, -85, 85)), lng: r6(((x / n * 360) % 360 + 360) % 360 - 180) }; };
export const routeUrl = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat}%2C${p.lng}`;
const Pin = () => <svg viewBox="0 0 48 56" aria-hidden="true"><path d="M24 54S5 36.500 5 22a19 19 0 0 1 38 0c0 14.500-19 32-19 32z" fill="#6D50E0" stroke="#fff" stroke-width="3" /><circle cx="24" cy="22" r="7.500" fill="#FBFC7C" /></svg>;

/** point: {lat,lng} | null. onPick: точку можна тягнути, а карту рухати. view: куди дивитися, поки точки немає. onFail: жодна плитка не відкрилася */
export function Map({ point, onPick, view, label, onFail }) {
  const el = useRef(), [w, setW] = useState([0, 0]), [z, setZ] = useState(point ? 16 : view?.z || 6), [c, setC] = useState(point || view || { lat: 49, lng: 31.4 }), g = useRef(null), [hold, setHold] = useState(false), st = useRef({ ok: 0, bad: 0 });
  useLayoutEffect(() => { const f = () => el.current && setW([el.current.clientWidth, el.current.clientHeight]); f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  // Знайшли адресу: показуємо це місце
  useEffect(() => { if (view?.at) { setC({ lat: view.lat, lng: view.lng }); setZ(view.z); } }, [view?.at]);
  const [cx0, cy0] = toXY(c, z), left = cx0 - w[0] / 2, top = cy0 - w[1] / 2, n = 2 ** z, tiles = [];
  if (w[0]) for (let x = Math.floor(left / T); x * T < left + w[0]; x++) for (let y = Math.max(0, Math.floor(top / T)); y < n && y * T < top + w[1]; y++) tiles.push([x, y]);
  const p = point && toXY(point, z), spot = e => { const b = el.current.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const down = e => { if (!onPick || e.button || e.target.closest('.mp-z,.mp-c') || g.current) return; const pin = !!e.target.closest('.mp-p'); try { el.current.setPointerCapture(e.pointerId); } catch { /* палець уже прибрали */ } g.current = { id: e.pointerId, pin, x: e.clientX, y: e.clientY, c: [cx0, cy0], p, moved: false }; if (pin) setHold(true); };
  const move = e => { const a = g.current; if (!a || a.id !== e.pointerId) return; const dx = e.clientX - a.x, dy = e.clientY - a.y; if (!a.moved && Math.hypot(dx, dy) < 5) return; a.moved = true; if (a.pin) onPick(toGeo(a.p[0] + dx, a.p[1] + dy, z)); else setC(toGeo(a.c[0] - dx, a.c[1] - dy, z)); };
  const up = e => { const a = g.current; if (!a || a.id !== e.pointerId) return; g.current = null; setHold(false); if (e.type === 'pointerup' && !a.moved && !a.pin) { const [x, y] = spot(e); onPick(toGeo(left + x, top + y, z)); } };
  // Наближаємо до точки, якщо її видно; інакше до середини
  const zoom = d => { const k = lim(z + d, 3, MAX); if (k === z) return; const see = p && Math.abs(p[0] - cx0) < w[0] / 2 && Math.abs(p[1] - cy0) < w[1] / 2; if (see) setC(point); setZ(k); };
  const keys = e => { const d = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key]; if (d && onPick) { e.preventDefault(); onPick(toGeo(p[0] + d[0], p[1] + d[1], z)); } };
  const seen = ok => { const s = st.current; s[ok ? 'ok' : 'bad']++; if (!s.ok && s.bad >= Math.max(1, tiles.length)) onFail?.(); }, P = onPick ? 'button' : 'span';
  return <div ref={el} class={cx('mp', onPick && 'ed')} role="group" aria-label={label || 'Карта'} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    {tiles.map(([x, y]) => <img key={`${z}/${x}/${y}`} class="mp-t" alt="" draggable={false} referrerPolicy="strict-origin-when-cross-origin" src={TILES.replace('{z}', z).replace('{x}', ((x % n) + n) % n).replace('{y}', y)} style={{ left: Math.round(x * T - left) + 'px', top: Math.round(y * T - top) + 'px' }} onLoad={() => seen(true)} onError={e => { e.currentTarget.style.visibility = 'hidden'; seen(false); }} />)}
    {p && w[0] > 0 && <P {...(onPick ? { type: 'button', 'aria-label': 'Точка закладу. Перетягни або рухай стрілками', onKeyDown: keys } : {})} class={cx('mp-p', hold && 'on')} style={{ left: Math.round(p[0] - left) + 'px', top: Math.round(p[1] - top) + 'px' }}><Pin /></P>}
    <div class="mp-z"><button type="button" aria-label="Наблизити карту" disabled={z >= MAX} onClick={() => zoom(1)}><Icon n="plus" s={20} /></button><button type="button" aria-label="Віддалити карту" disabled={z <= 3} onClick={() => zoom(-1)}><Icon n="minus" s={20} /></button></div>
    <div class="mp-c"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>
  </div>;
}
