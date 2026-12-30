// Геометрія карти: плавні лінії, плями, точка в плямі. Спільне для малюнка й стилів
const r1 = n => Math.round(n * 10) / 10;
export const H = 1.25, OUT = 90;
export const curve = (p, closed) => p.slice(closed ? 0 : 1).map((b, j) => {
  const i = closed ? j : j + 1, n = p.length, a = closed ? p[(i - 1 + n) % n] : p[i - 1], z = closed ? p[(i - 2 + n) % n] : p[i - 2] || a, c = closed ? p[(i + 1) % n] : p[i + 1] || b, k = (u, v, w, s) => r1(u + s * (w - v) / 6);
  return `C${k(a[0], z[0], b[0], 1)} ${k(a[1], z[1], b[1], 1)} ${k(b[0], a[0], c[0], -1)} ${k(b[1], a[1], c[1], -1)} ${r1(b[0])} ${r1(b[1])}`;
}).join('');
export const edge = v => v <= 2 ? -1 : v >= 98 ? 1 : 0;
/** Кінець лінії на краю карти: куди вона йде далі, за край (широкий екран показує більше, ніж поле) */
export const beyond = (a, b) => { if (!edge(a[0]) && !edge(a[1])) return null; let dx = a[0] - b[0], dy = (a[1] - b[1]) * H; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n; if (edge(a[0]) && dx * edge(a[0]) < .5) dx = edge(a[0]) * .8; if (edge(a[1]) && !edge(a[0]) && dy * edge(a[1]) < .5) dy = edge(a[1]) * .8; return [a[0] + dx * OUT, a[1] * H + dy * OUT]; };
/** Плавна лінія через точки [[x,y],…] (Катмулл-Ром), у координатах малюнка 100×125. far: продовжити за край */
export const soft = l => l.length < 4 ? l : l.map((p, i) => i && i < l.length - 1 ? [0, 1].map(k => (l[i - 1][k] + 2 * p[k] + l[i + 1][k]) / 4) : p);
export const smooth = (pts, far) => {
  const p = soft(pts).map(([x, y]) => [x, y * H]); if (p.length < 2) return ''; const a = far && beyond(pts[0], pts[1]), z = far && beyond(pts[pts.length - 1], pts[pts.length - 2]);
  return (a ? `M${r1(a[0])} ${r1(a[1])}L` : 'M') + `${r1(p[0][0])} ${r1(p[0][1])}` + curve(p) + (z ? `L${r1(z[0])} ${r1(z[1])}` : '');
};
/** Замкнена пляма: ліс, вода, пісок. far: частина на самому краю тягнеться за край */
export const blob = (pts, far) => { const p = pts.map(([x, y]) => [far ? x + edge(x) * OUT : x, (far ? y + edge(y) * OUT : y) * H]); return p.length < 3 ? '' : `M${r1(p[p.length - 1][0])} ${r1(p[p.length - 1][1])}` + curve(p, true) + 'Z'; };
/** Рівний прямокутник: біля кожного кута ставимо сусідні точки, і плавна крива йде рівно */
export const square = pts => pts.flatMap((p, i) => { const n = pts.length, at = q => [0, 1].map(k => p[k] + (q[k] - p[k]) * .03); return [at(pts[(i - 1 + n) % n]), p, at(pts[(i + 1) % n])]; });
export const inPoly = ([x, y], l) => { let r = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < (l[j][0] - l[i][0]) * (y - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) r = !r; return r; };
export const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy, t = q ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
