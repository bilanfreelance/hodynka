// Рух на живій карті: сніг чи дощ, відблиски на воді, живе багаття з іскрами, світло ліхтарів на хвилях. Маленький шар поверх, 30 кадрів на секунду, стоїть, коли карти не видно.
export function moving(c, { wet, V, items, night, frozen, L = [], fall }) {
  const g = c.getContext('2d'), rnd = (a, b) => a + Math.random() * (b - a), k = c.width / V.w, glint = [], warm = [], H = 1.25; let raf = 0, last = 0;
  const fire = items.filter(i => i.k === 'fire').map(i => [i.x, i.y * H]).slice(0, 5), spark = night ? fire.flatMap(f => Array.from({ length: 9 }, () => ({ f, p: Math.random(), v: rnd(.45, .8), a: rnd(-2.2, 2.2), w: rnd(0, 6) }))) : [];
  for (let i = 0; !frozen && i < 400 && glint.length < 26; i++) { const x = V.x + rnd(0, V.w), y = V.y + rnd(0, V.h); if (wet(x, y)) glint.push([x, y, rnd(0, 6)]); }
  // Опади: дрібні, їх небагато. Рахуємо в точках полотна, тож на великому екрані вони не більші
  const u = c.width / c.clientWidth || 1.25, drops = fall ? Array.from({ length: Math.round(Math.min(130, Math.max(45, c.clientWidth * c.clientHeight / (fall === 'snow' ? 2100 : 2600)))) }, () => ({ x: rnd(0, c.width / u), y: rnd(0, c.height / u), d: rnd(.35, 1), p: rnd(0, 6) })) : [];
  // Лампа біля води: теплі смужки на хвилях, що ближче, то яскравіші
  if (night && !frozen) for (const [x, y, r, a, col] of L) for (let i = 0; i < 26 && warm.length < 90; i++) { const d = rnd(1, r * 1.25), t = rnd(0, 6.3), X = x + d * Math.cos(t), Y = y + d * Math.sin(t); if (wet(X, Y)) warm.push([X, Y, rnd(0, 6), a * (1 - d / (r * 1.35)), col, rnd(.6, 1.5)]); }
  const halo = (x, y, r, a, col) => { const G = g.createRadialGradient(x, y, 0, x, y, r); G.addColorStop(0, `rgba(${col},${a})`); G.addColorStop(.4, `rgba(${col},${a * .4})`); G.addColorStop(1, `rgba(${col},0)`); g.fillStyle = G; g.fillRect(x - r, y - r, 2 * r, 2 * r); }, dash = (x, y, w) => { g.beginPath(); g.moveTo((x - w) * k, y * k); g.quadraticCurveTo(x * k, (y - .35) * k, (x + w) * k, y * k); g.stroke(); };
  const tick = t => {
    raf = requestAnimationFrame(tick); if (t - last < 32) return; const dt = Math.min(.1, (t - last) / 1000); last = t; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.translate(-V.x * k, -V.y * k); g.lineCap = 'round'; g.lineWidth = Math.max(1, .3 * k);
    for (const [x, y, p] of glint) { const a = Math.max(0, Math.sin(t / 900 + p)) ** 6 * (night ? .3 : .6); if (a > .02) { g.strokeStyle = `rgba(255,255,255,${a})`; dash(x, y, .9); } }
    for (const [x, y, p, a, col, w] of warm) { const v = Math.min(1, a * 1.5) * (.35 + .65 * Math.max(0, Math.sin(t / 620 + p)) ** 2); if (v > .03) { g.strokeStyle = `rgba(${col},${v})`; dash(x + Math.sin(t / 800 + p) * .3, y, w); } }
    fire.forEach(([x, y], n) => { const j = .78 + .13 * Math.sin(t / 95 + n) + .09 * Math.sin(t / 41 + n * 2), dx = Math.sin(t / 130 + n) * .35, dy = Math.cos(t / 170) * .3; if (night) halo((x + dx * 2) * k, (y + dy * 2) * k, 15 * k * j, .2 * j, '255,140,52'); halo((x + dx) * k, (y + dy) * k, (night ? 4.4 : 2.4) * k * j, .62, '255,186,84'); halo((x - dx) * k, (y - .2) * k, 1.1 * k * j, .85, '255,240,190'); });
    for (const s of spark) { s.p += s.v * .034; if (s.p > 1) { s.p = 0; s.a = rnd(-2.2, 2.2); } const x = s.f[0] + s.a * s.p + Math.sin(s.p * 9 + s.w) * .35, y = s.f[1] - s.p * 7.5, r = Math.max(.7, .2 * k * (1 - s.p * .6)); g.fillStyle = `rgba(255,${190 - 80 * s.p | 0},90,${1 - s.p})`; g.beginPath(); g.arc(x * k, y * k, r, 0, 7); g.fill(); }
    if (fall) g.setTransform(u, 0, 0, u, 0, 0); const W = c.width / u, h = c.height / u;
    if (fall === 'snow') { g.fillStyle = '#fff'; for (const d of drops) { d.y += (16 + 30 * d.d) * dt; d.x += Math.sin(t / 1300 + d.p) * 9 * dt; if (d.y > h + 3) { d.y = -3; d.x = rnd(0, W); } g.globalAlpha = .4 + .5 * d.d; g.beginPath(); g.arc(d.x, d.y, .55 + .85 * d.d, 0, 7); g.fill(); } g.globalAlpha = 1; }
    if (fall === 'rain') { g.lineWidth = .8; g.strokeStyle = night ? 'rgba(190,210,240,.28)' : 'rgba(225,236,250,.42)'; g.beginPath(); for (const d of drops) { d.y += (330 + 240 * d.d) * dt; d.x -= 45 * dt; if (d.y > h + 8) { d.y = -8; d.x = rnd(0, W * 1.1); } g.moveTo(d.x, d.y); g.lineTo(d.x + 1, d.y - 5 - 5 * d.d); } g.stroke(); }
  };
  if (!glint.length && !fire.length && !warm.length && !fall) return () => {};
  raf = requestAnimationFrame(tick); return () => { cancelAnimationFrame(raf); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); };
}
