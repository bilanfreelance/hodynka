// 2.8: велика компанія в кількох житлах (без бази).
import { seat, setsOf, takeG } from '../../src/web/stay/split.js';
export default async t => {
  const { section, ok, eq } = t, U = (id, guests, kids) => ({ u: { id, guests, rules: { kids } }, r: { total: guests * 100 + (kids === false ? 0 : 1) } });
  await section('2.8 компанія в кількох будиночках', async () => {
    const L = [U('a', 4), U('b', 6), U('c', 8, false), U('d', 4), U('e', 2)], cap = 24;
    const good = (s, team) => { const a = s.g.reduce((x, g) => x + g.a, 0), k = s.g.reduce((x, g) => x + g.k, 0); return a === team.a && k === team.k && s.g.every((g, i) => g.a >= 1 && g.a + g.k <= s.l[i].u.guests && (s.l[i].u.rules.kids !== false || !g.k)); };
    for (const [a, k] of [[10, 0], [10, 2], [20, 0], [2, 6], [14, 9], [cap, 0], [7, 3]]) { const s = setsOf(L, { a, k }); ok(s.length > 0 && s.length <= 3 && s.every(x => good(x, { a, k })), `${a} дорослих і ${k} дітей мають набір`); }
    eq(setsOf(L, { a: cap + 1, k: 0 }).length, 0, 'на одного більше, ніж місць'); eq(setsOf(L, { a: 1, k: 6 }).length, 0, 'один дорослий на два житла з дітьми: ні');
    eq(seat([L[1].u], { a: 1, k: 4 }), [{ a: 1, k: 4 }], '1 дорослий і 4 дитини разом'); eq(setsOf([L[2], U('x', 8, false)], { a: 10, k: 1 }).length, 0, 'діти, а всюди лише дорослі');
    // Руками, по одному: кожен бере решту, і всі сідають
    const by = (us, team) => { let r = team; return us.map(x => { const g = takeG(x.u, r); r = { a: Math.max(0, r.a - g.a), k: Math.max(0, r.k - g.k) }; return g; }).concat(r); };
    for (const [us, team] of [[[L[1], L[0]], { a: 10, k: 0 }], [[L[1], L[1]], { a: 10, k: 2 }], [[L[1], L[0]], { a: 2, k: 8 }], [[L[2], L[1]], { a: 8, k: 4 }], [[L[1], L[2]], { a: 9, k: 5 }]]) { const g = by(us, team), rest = g.pop(); eq(rest, { a: 0, k: 0 }, `руками ${team.a}+${team.k}: усі мають місце`); ok(good({ g, l: us }, team), `руками ${team.a}+${team.k}: у кожному є дорослий, ніхто не зайвий`); }
  });
};
