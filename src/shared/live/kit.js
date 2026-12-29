// Знімки для живої карти: один файл на пору року, вантажимо, коли знадобився. Пора року за календарем, день чи вечір за сонцем.
import { WEB } from '../config.js'; import { KITS } from './kits.js';
const got = {}, img = u => new Promise((r, no) => { const i = new Image(); i.onload = () => r(i); i.onerror = no; i.src = u; });
/** summer, autumn, bare (холод без снігу), thin (трохи снігу поверх bare), winter */
export const SEASONS = [['summer', 'Літо'], ['autumn', 'Осінь'], ['bare', 'Холод без снігу'], ['thin', 'Трохи снігу'], ['winter', 'Багато снігу']];
export const kit = s => got[s] ||= (async () => {
  if (s === 'thin') { const [a, b] = await Promise.all([kit('bare'), kit('winter')]); return { ...a, season: 'thin', thin: 1, over: b.atlas }; }
  const r = await fetch(`${WEB}real/kit-${s}-${KITS[s]}.json`); if (!r.ok) throw Error('kit ' + r.status); const m = await r.json(), [atlas, shade, ...gr] = await Promise.all([m.atlas, m.shade, ...m.gr].map(img)); return { ...m, atlas, shade, gr };
})().catch(e => { delete got[s]; throw e; });
/** day: 'РРРР-ММ-ДД'. Сніг сам не вигадуємо: лежить він чи ні, скаже погода або власник */
export const seasonOf = day => { const n = +day.slice(5, 7) * 100 + +day.slice(8, 10); return n >= 415 && n < 920 ? 'summer' : n >= 920 && n < 1115 ? 'autumn' : 'bare'; };
/** Чи темно зараз у цьому місці: сонце нижче ніж 5° під обрієм */
export const isNight = (t = Date.now(), lat = 49, lng = 31) => { const R = Math.PI / 180, d = t / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * R, l = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * R, e = 23.439 * R, ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l)), ha = (280.46062 + 360.98564737 * d + lng) * R - ra; return Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(ha)) / R < -5; };
