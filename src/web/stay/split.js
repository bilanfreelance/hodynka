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
