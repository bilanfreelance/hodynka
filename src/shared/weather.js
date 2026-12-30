// Погода в місці бізнесу: питаємо нашу базу, а вона раз на годину чи рідше питає метеослужбу. Одна відповідь на всі екрани.
import { useEffect, useState } from 'preact/hooks'; import { rpc } from './api.js';
const got = {}, LONG = 20 * 60e3;
async function ask(id) { const w = got[id]; if (w && Date.now() - w.at < LONG) return w.p; const p = (async () => { for (let i = 0; i < 3; i++) { const r = await rpc('weather_now', { p_business_id: id }); if (!r?.wait) return r?.s ? r : null; await new Promise(f => setTimeout(f, 1800 + i * 2500)); } return null; })().catch(() => null); got[id] = { at: Date.now(), p }; return p; }
/** {t: градуси, s: код} або null: місця на карті немає чи звʼязку немає */
export function useWeather(id) { const [w, set] = useState(null); useEffect(() => { if (!id) return set(null); let off = false; const f = () => document.visibilityState !== 'hidden' && ask(id).then(x => !off && set(x)); f(); const i = setInterval(f, LONG + 1000); document.addEventListener('visibilitychange', f); return () => { off = true; clearInterval(i); document.removeEventListener('visibilitychange', f); }; }, [id]); return w; }
/** Код служби → [іконка, слово] */
export const skyOf = s => { const night = /_night/.test(s), k = s.replace(/_.*/, ''); return /thunder/.test(k) ? ['w-storm', 'Гроза'] : /sleet/.test(k) ? ['w-snow', 'Мокрий сніг'] : /snow/.test(k) ? ['w-snow', 'Сніг'] : /rain/.test(k) ? ['w-rain', /light/.test(k) ? 'Невеликий дощ' : 'Дощ'] : k === 'fog' ? ['w-fog', 'Туман'] : k === 'cloudy' ? ['w-cloud', 'Хмарно'] : k === 'partlycloudy' ? [night ? 'w-cloud' : 'w-part', 'Мінлива хмарність'] : [night ? 'moon' : 'sun', night ? 'Ясно' : 'Сонячно']; };
export const fallOf = s => !s ? null : /snow|sleet/.test(s) ? 'snow' : /rain/.test(s) ? 'rain' : null;
export const degrees = t => (t > 0 ? '+' : t < 0 ? '−' : '') + Math.abs(t) + '°';
