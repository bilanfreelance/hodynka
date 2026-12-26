// Що зараз надворі біля закладу: день чи ніч за справжнім сонцем, пора року, погода. Усе рахуємо на пристрої, крім погоди.
// Погода: MET Norway (CC BY 4.0, комерційно можна). Умови: простий запит із Origin, до 4 знаків у координатах, не питати знову до Expires.
import { useEffect, useState } from 'preact/hooks';
import { WEATHER } from './config.js';

const rad = Math.PI / 180, HERE = { lat: 49, lng: 31 };
/** Висота сонця над горизонтом у градусах (похибка до пів градуса, для кольору неба досить) */
export function sunAlt(ms, { lat, lng } = HERE) {
  const d = ms / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * rad, l = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * rad, e = 23.439 * rad;
  const dec = Math.asin(Math.sin(e) * Math.sin(l)), ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), ha = (280.46062 + 360.98564737 * d + lng) * rad - ra;
  return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
}
export const skyOf = (ms, p) => { const a = sunAlt(ms, p); return a > 5 ? 'day' : a > -7 ? 'dusk' : 'night'; };
const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
export const seasonOf = (ms, p) => SEASONS[(new Date(ms).getMonth() + ((p?.lat ?? 49) < 0 ? 6 : 0)) % 12];
/** Код погоди MET → що малюємо */
export const wxOf = c => !c ? '' : /snow|sleet/.test(c) ? 'snow' : /rain|thunder/.test(c) ? 'rain' : /fog/.test(c) ? 'fog' : /^cloudy|partly/.test(c) ? 'cloud' : '';
export const WX = { snow: 'сніг', rain: 'дощ', fog: 'туман', cloud: 'хмарно', '': 'ясно' };

const wait = new Map();
async function weather(p) {
  const key = 'hdk.wx.' + p.lat.toFixed(2) + ',' + p.lng.toFixed(2); let old; try { old = JSON.parse(localStorage.getItem(key)); } catch { /* приватний режим */ }
  if (old?.till > Date.now()) return old; if (wait.has(key)) return wait.get(key);
  const go = fetch(`${WEATHER}?lat=${p.lat.toFixed(2)}&lon=${p.lng.toFixed(2)}`).then(async r => {
    if (!r.ok) throw new Error(r.status); const d = (await r.json()).properties.timeseries[0].data, ex = Date.parse(r.headers.get('Expires') || ''), n = d.next_1_hours || d.next_6_hours;
    const w = { c: n?.summary.symbol_code || '', t: Math.round(d.instant.details.air_temperature), till: Math.max(Date.now() + 18e5, ex || 0) }; try { localStorage.setItem(key, JSON.stringify(w)); } catch { /* приватний режим */ } return w;
  }).catch(() => ({ ...old, till: 0 })).finally(() => setTimeout(() => wait.delete(key), 6e5));      // не вийшло: ще раз не раніше ніж за десять хвилин
  wait.set(key, go); return go;
}
/** Стан надворі. point {lat,lng}: точка закладу (немає = середина України, без погоди) */
export function useOutside(point, on = true) {
  const [now, tick] = useState(Date.now()), [w, set] = useState(null), k = point && `${point.lat},${point.lng}`;
  useEffect(() => { if (!on) return; const t = setInterval(() => !document.hidden && tick(Date.now()), 3e5); return () => clearInterval(t); }, [on]);
  useEffect(() => { let live = true; set(null); if (on && k) weather({ lat: +point.lat, lng: +point.lng }).then(x => live && x?.c && set(x)); return () => { live = false; }; }, [on, k, Math.floor(now / 36e5)]);
  if (!on) return { sky: 'day', season: 'summer', wx: '', t: null };
  let season = seasonOf(now, point); const wx = wxOf(w?.c); if (wx === 'snow') season = 'winter'; else if (season === 'winter' && w?.t > 6) season = 'autumn-late';
  return { sky: skyOf(now, point || undefined), season, wx, t: w?.t ?? null };
}
/** Рухи вимикаємо, коли людина просила менше рухів, батарея сідає, вкладку сховано або карти не видно */
export function useCalm(ref, on) {
  const [calm, set] = useState(true);
  useEffect(() => {
    if (!on || !ref.current) return set(true); const less = matchMedia('(prefers-reduced-motion:reduce)'); let seen = false, low = false, bat;
    const f = () => set(less.matches || low || document.hidden || !seen), b = () => { low = !bat.charging && bat.level <= .2; f(); };
    const o = new IntersectionObserver(l => { seen = l[l.length - 1].isIntersecting; f(); }); o.observe(ref.current); document.addEventListener('visibilitychange', f); less.addEventListener?.('change', f);
    navigator.getBattery?.().then(x => { bat = x; bat.addEventListener('levelchange', b); bat.addEventListener('chargingchange', b); b(); }).catch(() => {});
    return () => { o.disconnect(); document.removeEventListener('visibilitychange', f); less.removeEventListener?.('change', f); bat?.removeEventListener('levelchange', b); bat?.removeEventListener('chargingchange', b); };
  }, [on]);
  return calm;
}
