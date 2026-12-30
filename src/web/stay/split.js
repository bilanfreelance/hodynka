// Як розсадити компанію по кількох житлах. Правила: у кожному житлі є дорослий, діти лише там, де їх приймають.
const kidsOk = u => u.rules?.kids !== false, size = v => v.a + v.k;
/** Скільки з тих, хто ще без місця, сяде в житло u. Дорослого для решти дітей залишаємо */
export const takeG = (u, v) => {
  const a0 = Math.max(1, v.a); if (a0 + v.k <= u.guests && (kidsOk(u) || !v.k)) return { a: a0, k: v.k };
  const k = kidsOk(u) ? Math.min(v.k, u.guests - 1) : 0; return { a: Math.max(1, Math.min(a0 - (v.k > k ? 1 : 0), u.guests - k)), k };
};
/** Розсадити всіх саме в ці житла: [{a, k}] у тому ж порядку або null, якщо не вийде */
export const seat = (us, team) => {
  if (team.a < us.length || size(team) > us.reduce((s, u) => s + u.guests, 0)) return null;
  const r = us.map(() => ({ a: 1, k: 0 })); let { a, k } = team; a -= us.length;
  us.forEach((u, i) => { if (kidsOk(u)) { const n = Math.min(k, u.guests - 1); r[i].k = n; k -= n; } }); if (k) return null;
  us.forEach((u, i) => { const n = Math.min(a, u.guests - size(r[i])); r[i].a += n; a -= n; }); return a ? null : r;
};
/** До трьох готових наборів із вільного [{u, r}]: якнайменше обʼєктів, дешевші першими. Набір: { l, g } */
export const setsOf = (list, team) => {
  const by = [...list].sort((x, y) => y.u.guests - x.u.guests).slice(0, 14), out = [], sum = c => c.l.reduce((s, x) => s + x.r.total, 0), put = l => { const g = seat(l.map(x => x.u), team); g && out.push({ l, g }); };
  for (let n = 2; n <= Math.min(5, by.length) && !out.length; n++) { const go = (i, c) => { if (c.length === n) return put(c); for (let j = i; j < by.length; j++) go(j + 1, [...c, by[j]]); }; go(0, []); }
  if (!out.length) { const all = [...list].sort((x, y) => y.u.guests - x.u.guests); for (let n = 6; n <= Math.min(10, all.length) && !out.length; n++) put(all.slice(0, n)); }
  return out.sort((x, y) => sum(x) - sum(y)).slice(0, 3);
};
/** Люди по вже обраних житлах [{u, g}] так, щоб разом було стільки, скільки в team. Чинний поділ чіпаємо якнайменше: зайвих забираємо звідти, де людей більше, решту садимо, де є місце. Кому місця немає, той лишається поза поділом */
export const spread = (homes, team) => {
  const r = homes.map(h => ({ ...h.g })), room = i => homes[i].u.guests - size(r[i]), sum = k => r.reduce((s, g) => s + g[k], 0), best = (ok, f) => r.map((_, i) => i).filter(ok).sort((x, y) => f(y) - f(x))[0];
  const step = (i, k, n) => { if (i == null) return false; r[i][k] += n; return true; }, kid = i => kidsOk(homes[i].u);
  while (sum('k') > team.k && step(best(i => r[i].k > 0, i => r[i].k), 'k', -1));
  while (sum('a') > team.a && step(best(i => r[i].a > 1, i => r[i].a), 'a', -1));
  while (sum('k') < team.k) {
    if (step(best(i => kid(i) && room(i) > 0, room), 'k', 1)) continue;
    // де дітей приймають, уже повно: дорослого звідти переселяємо туди, де ще є місце
    const from = best(i => kid(i) && r[i].a > 1, i => r[i].a), to = best(i => !kid(i) && room(i) > 0, room); if (from == null || to == null) break; r[from].a--; r[to].a++;
  }
  while (sum('a') < team.a && step(best(i => room(i) > 0, i => room(i) + (kid(i) ? 0 : 100)), 'a', 1));
  return r;
};
/** Додаємо ще одне житло u. З одного на два ділимо порівну, далі новому дістається один із найповнішого або всі, хто без місця */
export const join = (homes, u, team) => {
  const l = [...homes, { u, g: { a: 1, k: 0 } }], r = spread(l, team), n = r.length - 1, left = size(team) > homes.reduce((s, h) => s + size(h.g), 0);
  if (n === 1 && !left) while (size(r[0]) - size(r[1]) > 1 && r[0].a > 1 && size(r[1]) < u.guests) { r[0].a--; r[1].a++; }
  return r;
};
