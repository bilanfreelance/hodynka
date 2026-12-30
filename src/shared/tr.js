// Друга мова. Тексти в коді лишаються українськими, а словник підставляє англійські просто перед показом.
import { options } from 'preact';
const UK = /[а-яіїєґ]/i, W = "[а-яіїєґʼ']", esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), done = new Map();
/** Те, що вписали люди: не перекладаємо, навіть коли збіглося зі словником */
// Звичні назви, які підставляємо самі («Будиночок 3»): перекладаємо цілком. «Чан біля ставка» лишається як є, щоб не склеювати дві мови
const NAME = { Будиночок: 'Cabin', Квартира: 'Apartment', Номер: 'Room', Ліжко: 'Bed', Купол: 'Dome', Намет: 'Tent', Сауна: 'Sauna', Чан: 'Hot tub', Альтанка: 'Gazebo', Басейн: 'Pool', Озеро: 'Lake', Зал: 'Hall', Студія: 'Studio', Кабінет: 'Room', Корт: 'Court', Мангал: 'Grill', Дрова: 'Firewood' }, own = s => { const m = s.match(/^([А-ЯІЇЄҐ][а-яіїєґʼ]+)( \d{1,3})?$/); return m && NAME[m[1]] ? NAME[m[1]] + (m[2] || '') : null; };
const KEEP = new Set(); export const keep = l => { let n = KEEP.size; for (const x of l) if (UK.test(x)) KEEP.add(x); if (KEEP.size > n) done.clear(); };
let D = null, P = [], G = [], TAIL = null;
const many = (n, w) => /^[A-Z]/.test(w) ? w : n % 10 === 1 && n !== 1 && w && !/s$/.test(w) ? (w === 'child' ? 'children' : w === 'person' ? 'people' : w + 's') : n % 10 === 1 && n !== 1 && w === 'class' ? 'classes' : n !== 1 && /^(booking|cleaning|arrival|departure)$/.test(w) ? w + 's' : w;
export function setup(dict) {
  // «Відчинено до » у коді склеюють із годиною: краї з пробілом чи розділовим знаком теж шаблони, але слабші за справжні
  // «{}{}» поспіль ловимо одним шматком: де саме межа, з рядка не видно
  const one = x => x.replace(/(\{\}){2,}/g, '{}'), make = ([k0, t0]) => { const same = (one(k0).match(/\{\}/g) || []).length === (one(t0).match(/\{\}/g) || []).length, k = same ? one(k0) : k0, to = same ? one(t0) : t0; const lit = k.split('{}'); return { re: new RegExp('^' + lit.map(esc).join('([\\s\\S]+?)') + '$'), to: to.split('{}'), size: lit.join('').replace(/[^а-яіїєґ]/gi, '').length }; }, big = (a, b) => b.size - a.size;
  D = { ...dict }; for (const k in dict) { const a = k.replace(/[,:.] $/, ''), b = k.replace(/^[,:.] /, ''); if (a !== k && !(a in dict)) D[a] = dict[k].replace(/[,:.] $/, ''); if (b !== k && !(b in dict)) D[b] = dict[k].replace(/^[,:.] /, ''); }
  P = Object.entries(D).filter(([k]) => k.includes('{}')).map(make).sort(big);
  G = Object.entries(D).filter(([k]) => !k.includes('{}') && k !== ' з ' && /^[\s.,:;%»)(]|[\s«(]$/.test(k) && /[а-яіїєґ]{2}| о /i.test(k)).map(([k, to]) => { const a = /^[\s.,:;%»)(]/.test(k) ? '{}' : '', b = /[\s«(]$/.test(k) ? '{}' : ''; return make([a + k + b, a + to + b]); }).sort(big);
  const words = Object.keys(D).filter(k => new RegExp(`^${W}+( ${W}+){0,2}$`, 'i').test(k)).sort((a, b) => b.length - a.length);
  TAIL = [new RegExp(`(\\d+)([\\s\\u00a0])(${words.filter(w => w[0] === w[0].toLowerCase()).map(esc).join('|')}|год|хв)(?!${W})`, 'g'), /(Понеділок|Вівторок|Середа|Четвер|Пʼятниця|Субота|Неділя|Пн|Вт|Ср|Чт|Пт|Сб|Нд|Сьогодні|Завтра|понеділок|вівторок|середа|четвер|пʼятниця|субота|неділя|(?:Січень|Лютий|Березень|Квітень|Травень|Червень|Липень|Серпень|Вересень|Жовтень|Листопад|Грудень)(?= \d{4}))(?![а-яіїєґʼ])/g];
}
function put(s, deep) {
  const a = D[s]; if (a !== undefined) return a;
  const t = s.trim(); if (t !== s && D[t] !== undefined) return s.replace(t, D[t]);
  // Короткі шаблони («{} о {}», «від {}») беремо лише біля чисел, інакше вони зачепили б назви послуг
  const num = /^\d/, fit = l => { for (const p of l) { const m = s.match(p.re); if (!m) continue; const v = m.slice(1); if (p.to[2] === ' of ' && !/^\d+$/.test(v[1])) continue; if (p.size < 4 && !(p.size === 1 && v.length === 2 ? num.test(v[1]) && (/^ at |^, from /.test(p.to[1]) || /^\d+$/.test(v[0])) : num.test(v[0]))) continue; return p.to.map((x, i) => x + (i < v.length ? tr(v[i], deep + 1) : '')).join(''); } };
  if (deep > 14) return s; const a1 = fit(P); if (a1 !== undefined) return a1;
  // Кілька речень підряд: якщо перше є в словнику цілим, решту перекладаємо окремо
  for (const m of s.matchAll(/[.!?](?=\s)/g)) { const h = s.slice(0, m.index + 1); if (D[h] !== undefined) return D[h] + s.slice(m.index + 1).match(/^\s+/)[0] + tr(s.slice(m.index + 1).trimStart(), deep + 1); }
  const cut = s.match(/^([\s\S]+?)(\. |, |: |; |\n| · | – )([\s\S]+)$/); if (cut) return tr(cut[1], deep + 1) + cut[2] + tr(cut[3], deep + 1);
  const a2 = fit(G); if (a2 !== undefined) return a2;
  return s.replace(TAIL[0], (_, n, g, w) => n + g + (w === 'год' ? 'h' : w === 'хв' ? 'min' : many(+n, D[w]))).replace(TAIL[1], w => D[w]).replace(/\/год(?![а-яіїєґ])/g, '/h');
}
/** Переклад одного рядка. Невідоме повертає без змін */
export function tr(s, deep = 0) { if (!D || typeof s !== 'string' || !UK.test(s)) return s; const nm = own(s); if (nm) return nm; if (KEEP.has(s)) return s; let r = done.get(s); if (r === undefined) { if (done.size > 4000) done.clear(); done.set(s, r = put(s, deep).replace(/\b(u|U)p to (?=\d\d?:\d\d|\d\d? (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))/g, (_, u) => u === 'U' ? 'Until ' : 'until ')); } return r; }

const ATTR = ['aria-label', 'placeholder', 'title', 'alt', 'aria-valuetext', 'aria-roledescription'];
/** Пропустити через f усе, що малює preact */
export function hook(f = tr) {
  const old = options.vnode, kids = c => typeof c === 'string' ? f(c) : Array.isArray(c) ? c.map(kids) : c;
  options.vnode = v => { const p = v.props; if (typeof v.type === 'string' && p) { for (const k of ATTR) if (typeof p[k] === 'string') p[k] = f(p[k]); } if (p && p.translate !== 'no' && p.children !== undefined && (typeof v.type === 'string' || typeof p.children !== 'function')) p.children = kids(p.children); if (old) old(v); };
}
/** Те саме для інших слів тією ж мовою: вписане людьми лишається як є */
export const hookText = f => hook(s => !UK.test(s) || KEEP.has(s) ? s : f(s));
/** Назва, яку беремо в лапки: якщо людина вже вписала її в лапках, другі не потрібні */
export const unq = s => String(s ?? '').trim().replace(/^[«"“](.*)[»"”]$/, '$1');
