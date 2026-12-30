// Готові картинки живої карти: складає телефон власника, коли зберігає карту, або сам у спокійну хвилину, якщо картинки ще немає. Гість тоді бачить звичайне зображення.
import { files, rpc } from '../../shared/api.js'; import { layout } from '../../shared/territory-groups.js'; import { markOf, picture, wants } from '../../shared/live/picture.js'; import { fresh } from '../biz/lib.jsx'; import { objectsOf } from './tidy.js';
/** Чи є готова картинка саме цього малюнка й вибраного світла */
export const hasPic = (x, o) => x.pic?.k === markOf(x.items, o.season) && wants(o.hour).every(s => x.pic[s]);
export const placeAt = b => b.extra?.point && [b.extra.point.lat, b.extra.point.lng].map(v => Math.round(v * 10) / 10);
/** Складає й завантажує картинки однієї території. nodes: що на ній стоїть; made(шлях): завантажуємо новий файл */
export async function bakeOne(b, x, o, nodes, made) { const at = placeAt(b), shots = await picture(x.items, nodes.map(n => ({ x: n.map.x, y: n.map.y, pool: n.u?.kind === 'pool' })), o.season, o.hour), pic = { k: markOf(x.items, o.season), ...(at && { at }) }; for (const s in shots) pic[s] = await Promise.all(shots[s].map(async f => { const path = fresh(b.id, 'map'); made(path); await files.put(path, f); return path; })); return pic; }
const tried = new Set(), idle = () => new Promise(r => window.requestIdleCallback ? requestIdleCallback(r, { timeout: 4000 }) : setTimeout(r, 300));
/** Карту намалювали раніше, ніж зʼявилися готові картинки: робимо їх самі, раз за запуск. Нічого, крім картинок, не змінюємо. → true, коли збережено */
export async function bakeQuiet(cfg, ok) {
  const b = cfg.business, t = b.territory; if (t?.style !== 'live' || !t.on) return false; const sheets = [{ ...t, id: null }, ...t.more || []], nodes = layout(objectsOf(cfg).filter(u => !u.hidden), b.houses || []).filter(n => n.map), on = x => nodes.filter(n => (n.map.m || null) === x.id), need = sheets.filter(x => !x.photo && (x.items?.length || on(x).length) && !hasPic(x, t)), id = b.id + JSON.stringify(need.map(x => markOf(x.items, t.season))) + (t.hour || ''); if (!need.length || tried.has(id)) return false;
  await idle(); if (!ok() || tried.has(id)) return false; tried.add(id); const made = [], done = new Map(); let saved = false;
  try { for (const x of need) { done.set(x.id, await bakeOne(b, x, t, on(x), p => made.push(p))); if (!ok()) { tried.delete(id); return false; } }
    // Поки складали, карту могли змінити деінде: тоді нічого не чіпаємо
    const now = (await rpc('app_config', { p_business_id: b.id })).business.territory; if (JSON.stringify(now) !== JSON.stringify(t) || !ok()) return false;
    const w = (x, id) => done.has(id) ? { ...x, pic: done.get(id) } : x; await rpc('save_business', { p_business_id: b.id, p: { territory: { ...w(t, null), more: (t.more || []).map(x => w(x, x.id)) } } }); saved = true; files.drop(need.flatMap(x => [...x.pic?.d || [], ...x.pic?.n || []])).catch(() => {}); return true;
  } catch (e) { console.error(e); return false; } finally { if (!saved && made.length) files.drop(made).catch(() => {}); }
}
