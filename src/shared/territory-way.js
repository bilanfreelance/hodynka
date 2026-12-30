// Як дійти на карті: від вʼїзду намальованими доріжками до обʼєкта. Координати поля 0–100, по вертикалі клітинка вища в 1,25 раза
const H = 1.25, dist = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * H);
/** Найближча до p точка ламаної: [відстань, точка, номер відрізка] */
const near = (p, l) => { let r = [Infinity]; for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], dx = b[0] - a[0], dy = (b[1] - a[1]) * H, q = dx * dx + dy * dy, t = q ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * H * dy) / q)) : 0, z = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], d = dist(p, z); if (d < r[0]) r = [d, z, i]; } return r; };
/** Точки шляху або null: немає вʼїзду, доріжок чи вони не сходяться. JOIN: наскільки близько мають бути дві доріжки, щоб уважати їх зʼєднаними */
const JOIN = 7, REACH = 22;
export function way(items, at) {
  const gate = items.find(i => i.k === 'gate') || items.find(i => i.k === 'parking'), lines = items.filter(i => ['path', 'road'].includes(i.k)).map(i => i.pts.map(p => [...p])); if (!gate || !lines.length || !at) return null;
  // Уставляємо в лінії спільні точки: вʼїзд, обʼєкт і місця, де доріжки сходяться
  const pin = p => { let b = [Infinity], k = -1; lines.forEach((l, i) => { const n = near(p, l); if (n[0] < b[0]) { b = n; k = i; } }); if (b[0] > REACH) return null; lines[k].splice(b[2], 0, b[1]); return b[1]; };
  const cross = []; lines.forEach((l, i) => [l[0], l[l.length - 1]].forEach(e => lines.forEach((m, j) => { if (i === j) return; const n = near(e, m); if (n[0] < JOIN) { m.splice(n[2], 0, n[1]); cross.push([e, n[1]]); } })));
  const from = pin([gate.x, gate.y]), to = pin([at.x, at.y]); if (!from || !to) return null;
  const P = lines.flat(), link = new Map(P.map(p => [p, []])), add = (a, b) => { const d = dist(a, b); link.get(a)?.push([b, d]); link.get(b)?.push([a, d]); };
  lines.forEach(l => l.forEach((p, i) => i && add(l[i - 1], p))); cross.forEach(([a, b]) => add(a, b));
  const D = new Map([[from, 0]]), prev = new Map(), open = new Set([from]);
  while (open.size) { let c; for (const x of open) if (!c || D.get(x) < D.get(c)) c = x; open.delete(c); if (c === to) break; for (const [n, d] of link.get(c)) if (D.get(c) + d < (D.get(n) ?? Infinity)) { D.set(n, D.get(c) + d); prev.set(n, c); open.add(n); } }
  if (!D.has(to)) return null; const r = [[at.x, at.y]]; for (let c = to; c; c = prev.get(c)) r.push(c); r.push([gate.x, gate.y]);
  return r.reverse().filter((p, i, l) => !i || dist(p, l[i - 1]) > 1.5);
}
/** Кілька шляхів від одного вʼїзду: спільний початок лишаємо в першому, решта починається там, де відгалузилася. Точки, що різняться на волосину, це одна точка */
export const branches = l => { const out = []; for (const p of l) { let k = 0; for (const q of out) { let i = 0; while (i < p.length && i < q.full.length && dist(p[i], q.full[i]) < .2) i++; k = Math.max(k, i); } const own = p.slice(Math.max(0, k - 1)); if (own.length > 1) out.push({ full: p, own }); } return out.map(x => x.own); };
