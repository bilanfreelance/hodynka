// Щоб підписи на карті не налазили один на одного: сусідів ледь розсуваємо. Рухаємо лише те, що справді перекривається, і недалеко
const boxes = (p, D) => { const tw = Math.min(132, Math.max(D, p.long * 6.7 + 18)), th = p.sub ? 37 : 22; return [[p.x - D / 2, p.y - D / 2, D, D], [p.x - tw / 2, p.y + D / 2 + 4, tw, th]]; };
/** pins: [{id, x, y (0–100), text, sub}] → {id: {x, y}}. w, h: розмір поля в пікселях; D: діаметр значка */
export function spread(pins, w, h, D = 44, far = 64, top = 0) {
  const P = pins.map(p => ({ id: p.id, x: p.x * w / 100, y: p.y * h / 100, ox: p.x * w / 100, oy: p.y * h / 100, long: Math.max(p.text?.length || 0, (p.sub?.length || 0) * .92), sub: p.sub })), G = 3;
  for (let k = 0; k < 80; k++) {
    let moved = false;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j]; if (Math.abs(a.x - b.x) > 140 || Math.abs(a.y - b.y) > 100) continue; let best = null;
      // Найменший зсув, після якого жодна пара прямокутників не перетинається: пробуємо вбік і вгору-вниз
      let sx = 0, sy = 0; for (const p of boxes(a, D)) for (const q of boxes(b, D)) { const ox = Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]) + G, oy = Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]) + G; if (ox > 0 && oy > 0) { sx = Math.max(sx, ox); sy = Math.max(sy, oy); } }
      if (sx) best = sx <= sy ? [(a.x <= b.x ? -1 : 1) * sx / 2, 0] : [0, (a.y <= b.y ? -1 : 1) * sy / 2];
      if (!best) continue; moved = true; a.x += best[0]; a.y += best[1]; b.x -= best[0]; b.y -= best[1];
    }
    for (const p of P) { const [, t] = boxes(p, D), dx = p.x - p.ox, dy = p.y - p.oy, l = Math.hypot(dx, dy); if (l > far) { p.x = p.ox + dx * far / l; p.y = p.oy + dy * far / l; } p.x = Math.min(w - t[2] / 2 - 2, Math.max(t[2] / 2 + 2, p.x)); p.y = Math.min(h - D / 2 - 4 - t[3], Math.max(D / 2 + 2 + top, p.y)); }
    if (!moved) break;
  }
  return Object.fromEntries(P.map(p => [p.id, { x: p.x / w * 100, y: p.y / h * 100 }]));
}
