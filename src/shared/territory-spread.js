// Як розкласти позначки за цього масштабу, щоб ніщо ні на що не налазило:
// 1) значки, що збіглися, стають одним кружечком із числом; 2) сусідів ледь розсуваємо; 3) підписи: спершу ховаємо ціну, потім назву.
let ctx; const memo = new Map();
/** Ширина тексту підпису в пікселях */
export const wide = (t, small) => { if (!t) return 0; const k = (small ? 's' : 'b') + t; if (!memo.has(k)) { try { ctx ??= document.createElement('canvas').getContext('2d'); ctx.font = `${small ? 500 : 600} 12px Mulish, sans-serif`; memo.set(k, ctx.measureText(t).width + 1); } catch { memo.set(k, t.length * 6.9); } } return memo.get(k); };
export const TAG = 150, SAT = [[25, 23], [-25, 23], [31, -13], [-31, -13]];
const hit = (a, b, g = 0) => a[0] < b[2] + g && a[2] > b[0] - g && a[1] < b[3] + g && a[3] > b[1] - g;
/** Рядки підпису: «2 000 ₴ · + чан» в один рядок, якщо вміщується */
export const lines = n => { const one = n.sub && n.extra ? `${n.sub} · ${n.extra}` : n.sub || n.extra || ''; return !one ? [] : n.sub && n.extra && wide(one, 1) > TAG - 22 ? [n.sub, n.extra] : [one]; };
const area = (n, how) => { const l = how === 'full' ? lines(n) : [], w = Math.min(TAG, Math.max(wide(n.label), ...l.map(x => wide(x, 1))) + 20); return [w, 22 + l.length * 15]; };
/**
 * nodes: [{id, x, y (пікселі незбільшеної карти), label, sub, extra, sats: кількість, rank: 0 житло … 2 дрібне, keep: ніколи не ховати в кружечок}], k: масштаб, w, h: розмір поля.
 * → [{id, x, y, dx, dy, tag: 'full'|'name'|null, lx} | {ids, x, y, dx, dy, tag}] , D: діаметр значка
 */
export function arrange(nodes, { k, w, h, D = 44, group = true, far = 26, top = 0, exact, ui }) {
  const P = nodes.map(n => ({ n, ids: [n.id], bx: n.x, by: n.y, one: n.keep })), hd = p => (p.n?.d || D) / 2, R = p => hd(p) + (p.n?.sats ? 13 : 0), home = p => { p.x = p.ox = p.bx * k; p.y = p.oy = p.by * k; }, gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), room = p => p.n?.label ? (p.n.sats ? 14 : 0) + 28 + (p.n.sub || p.n.extra ? 15 : 0) : 4;
  const clampAll = () => { if (!exact) for (const p of P) { if (ui && p.x > ui[0] - R(p) && p.y > ui[1] - hd(p)) p.x = ui[0] - R(p) - 2; p.x = Math.min(w * k - R(p) - 2, Math.max(R(p) + 2, p.x)); p.y = Math.min(h * k - hd(p) - room(p), Math.max(hd(p) + 2 + (k < 1.02 ? top : 0), p.y)); } };
  const merge = near => { for (let any = false; ;) { let best = null; for (let i = 0; i < P.length; i++) if (!P[i].one) for (let j = i + 1; j < P.length; j++) { if (P[j].one) continue; const d = gap(P[i], P[j]) / (hd(P[i]) + hd(P[j])) * D; if (d < near && (!best || d < best[0])) best = [d, i, j]; } if (!best) return any; const [, i, j] = best, a = P[i], b = P[j], t = b.ids.length / (a.ids.length + b.ids.length); a.ids = [...a.ids, ...b.ids]; a.bx += (b.bx - a.bx) * t; a.by += (b.by - a.by) * t; a.n = null; home(a); P.splice(j, 1); any = true; } };
  const push = () => { for (let r = 0; r < 40; r++) { let moved = false; for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const a = P[i], b = P[j], need = R(a) + R(b) + 4; let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= need) continue; if (d < .5) { dx = i % 2 ? 1 : -1; dy = .6; d = 1.2; } const s = (need - d) / 2 / d; a.x -= dx * s; a.y -= dy * s; b.x += dx * s; b.y += dy * s; moved = true; } for (const p of P) { const dx = p.x - p.ox, dy = p.y - p.oy, l = Math.hypot(dx, dy); if (l > far) { p.x = p.ox + dx * far / l; p.y = p.oy + dy * far / l; } } if (!moved) break; } clampAll(); };
  // Розсунули, а два значки все одно налазять: вони теж стають одним кружечком
  P.forEach(home); if (group) merge(D * .72); if (!exact) for (let t = 0; t < 60; t++) { push(); if (!group || !merge(D * .9)) break; P.forEach(home); }
  // Підписи: порядок не залежить від вибору, тож нічого не стрибає; спершу житло, далі решта згори вниз. Кожному найповніше з того, що не зачепить сусідів: під значком, трохи збоку або над ним
  const icons = P.map(p => [p.x - R(p), p.y - hd(p), p.x + R(p), p.y + hd(p) + (p.n?.sats ? 14 : 0)]), put = ui ? [{ i: -1, b: ui }] : [], order = P.map((p, i) => i).sort((a, b) => (P[a].n?.rank || 0) - (P[b].n?.rank || 0) || P[a].y - P[b].y), tags = {};
  for (const pass of ['name', 'full']) for (const i of order) {
    const p = P[i], how = pass; if (!p.n?.label || pass === 'full' && !put.some(q => q.i === i)) continue; const [tw, th] = area(p.n, how), was = put.find(q => q.i === i), below = p.y + hd(p) + (p.n.sats ? 16 : 4);
    for (const [dx, up] of was ? [[was.dx, was.up]] : [[0], [-14], [14], [-28], [28], [0, 1]]) {
      if (up && p.n.sats) continue; const y = up ? p.y - hd(p) - 5 - th : below; let x = p.x - tw / 2 + dx; const lim = Math.max(4 - x, 0) || Math.min(w * k - 4 - tw - x, 0); x += lim; const b = [x, y, x + tw, y + th];
      if ((y + th > h * k + 1 || y < 2)) continue; if (!(icons.every((q, j) => j === i || !hit(b, q, 1)) && put.every(q => q.i === i || !hit(b, q.b, 3)))) continue;
      if (was) was.b = b; else put.push({ i, b, dx, up }); tags[i] = { tag: how, lx: dx + lim, up }; break;
    }
  }
  // Обране без підпису не лишаємо: йому дістається назва, а підписи сусідів, на які вона лягла б, на цей час ховаємо
  P.forEach((p, i) => {
    if (!p.one || !p.n?.label || tags[i]) return; const [tw, th] = area(p.n, 'name'), base = p.y + hd(p) + (p.n.sats ? 16 : 4); let best = null;
    for (const [dx, up] of [[0], [-20], [20], [-40], [40], [0, 1], [-20, 1], [20, 1], [-40, 1], [40, 1]]) { if (up && p.n.sats) continue; const y = up ? p.y - hd(p) - 5 - th : base; if (y < 2 || y + th > h * k + 1) continue; let x = p.x - tw / 2 + dx; const lim = Math.max(4 - x, 0) || Math.min(w * k - 4 - tw - x, 0); x += lim; const b = [x, y, x + tw, y + th], bad = icons.filter((q, j) => j !== i && hit(b, q)).length * 3 + put.filter(q => hit(b, q.b, 3)).length * 2 + (ui && hit(b, ui) ? 9 : 0); if (!best || bad < best.bad) best = { bad, b, lx: dx + lim, up }; }
    if (!best) return; put.filter(q => q.i >= 0 && hit(best.b, q.b, 3)).forEach(q => { delete tags[q.i]; }); tags[i] = { tag: 'name', lx: best.lx, up: best.up };
  });
  return P.map((p, i) => ({ ...(p.ids.length > 1 ? { ids: p.ids } : { id: p.n.id }), x: p.bx, y: p.by, dx: Math.round((p.x - p.ox) * 10) / 10, dy: Math.round((p.y - p.oy) * 10) / 10, tag: tags[i]?.tag || null, up: !!tags[i]?.up, lx: Math.round(tags[i]?.lx || 0) }));
}
