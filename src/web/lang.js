// Друга мова сторінки запису. Тексти в коді лишаються українськими, а англійською їх підставляє словник en.json просто перед показом.
// Словник вантажиться окремим файлом і лише тим, хто обрав English. Назви послуг, імена й описи закладу лишаються такими, як їх написав власник.
import { options } from 'preact';
import { store } from '../shared/api.js'; import { BASE } from './lib.js';
const q = new URLSearchParams(location.search).get('lang'); if (q === 'en' || q === 'uk') store.set('hdk.lang', q);
export const EN = store.get('hdk.lang') === 'en';
export const setLang = l => { store.set('hdk.lang', l); const u = new URL(location.href); if (u.searchParams.has('lang')) { u.searchParams.delete('lang'); history.replaceState(history.state, '', u); } location.reload(); };

const UK = /[а-яіїєґ]/i, W = "[а-яіїєґʼ']", esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), done = new Map();
let D = null, P = [], G = [], TAIL = null;
const many = (n, w) => /^[A-Z]/.test(w) ? w : n % 10 === 1 && n !== 1 && w && !/s$/.test(w) ? (w === 'child' ? 'children' : w === 'person' ? 'people' : w + 's') : n % 10 === 1 && n !== 1 && w === 'class' ? 'classes' : w;
export function setup(dict) {
  // «Відчинено до » у коді склеюють із годиною: краї з пробілом чи розділовим знаком теж шаблони, але слабші за справжні
  const make = ([k, to]) => { const lit = k.split('{}'); return { re: new RegExp('^' + lit.map(esc).join('([\\s\\S]+?)') + '$'), to: to.split('{}'), size: lit.join('').replace(/[^а-яіїєґ]/gi, '').length }; }, big = (a, b) => b.size - a.size;
  D = { ...dict }; for (const k in dict) { const a = k.replace(/[,:.] $/, ''), b = k.replace(/^[,:.] /, ''); if (a !== k && !(a in dict)) D[a] = dict[k].replace(/[,:.] $/, ''); if (b !== k && !(b in dict)) D[b] = dict[k].replace(/^[,:.] /, ''); }
  P = Object.entries(D).filter(([k]) => k.includes('{}')).map(make).sort(big);
  G = Object.entries(D).filter(([k]) => !k.includes('{}') && k !== ' з ' && /^[\s.,:;%»)(]|[\s«(]$/.test(k) && /[а-яіїєґ]{2}| о /i.test(k)).map(([k, to]) => { const a = /^[\s.,:;%»)(]/.test(k) ? '{}' : '', b = /[\s«(]$/.test(k) ? '{}' : ''; return make([a + k + b, a + to + b]); }).sort(big);
  const words = Object.keys(D).filter(k => new RegExp(`^${W}+$`, 'i').test(k)).sort((a, b) => b.length - a.length);
  TAIL = [new RegExp(`(\\d+)([\\s\\u00a0])(${words.filter(w => w[0] === w[0].toLowerCase()).map(esc).join('|')}|год|хв)(?!${W})`, 'g'), /(Понеділок|Вівторок|Середа|Четвер|Пʼятниця|Субота|Неділя|Пн|Вт|Ср|Чт|Пт|Сб|Нд|Сьогодні|Завтра|понеділок|вівторок|середа|четвер|пʼятниця|субота|неділя|(?:Січень|Лютий|Березень|Квітень|Травень|Червень|Липень|Серпень|Вересень|Жовтень|Листопад|Грудень)(?= \d{4}))(?![а-яіїєґʼ])/g];
}
function put(s, deep) {
  const a = D[s]; if (a !== undefined) return a;
  const t = s.trim(); if (t !== s && D[t] !== undefined) return s.replace(t, D[t]);
  // Короткі шаблони («{} о {}», «від {}») беремо лише біля чисел, інакше вони зачепили б назви послуг
  const num = /^\d/, fit = l => { for (const p of l) { const m = s.match(p.re); if (!m) continue; const v = m.slice(1); if (p.to[2] === ' of ' && !/^\d+$/.test(v[1])) continue; if (p.size < 4 && !(p.size === 1 && v.length === 2 ? num.test(v[1]) && (/^ at |^, from /.test(p.to[1]) || /^\d+$/.test(v[0])) : num.test(v[0]))) continue; return p.to.map((x, i) => x + (i < v.length ? tr(v[i], deep + 1) : '')).join(''); } };
  if (deep > 14) return s; const a1 = fit(P); if (a1 !== undefined) return a1;
  const cut = s.match(/^([\s\S]+?)(\. |, |: |; |\n| · | – )([\s\S]+)$/); if (cut) return tr(cut[1], deep + 1) + cut[2] + tr(cut[3], deep + 1);
  const a2 = fit(G); if (a2 !== undefined) return a2;
  return s.replace(TAIL[0], (_, n, g, w) => n + g + (w === 'год' ? 'h' : w === 'хв' ? 'min' : many(+n, D[w]))).replace(TAIL[1], w => D[w]).replace(/\/год(?![а-яіїєґ])/g, '/h');
}
/** Переклад одного рядка. Невідоме повертає без змін */
export function tr(s, deep = 0) { if (!D || typeof s !== 'string' || !UK.test(s)) return s; let r = done.get(s); if (r === undefined) { if (done.size > 4000) done.clear(); done.set(s, r = put(s, deep)); } return r; }

const ATTR = ['aria-label', 'placeholder', 'title', 'alt', 'aria-valuetext', 'aria-roledescription'], kids = c => typeof c === 'string' ? tr(c) : Array.isArray(c) ? c.map(kids) : c;
export async function loadLang() {
  if (!EN) return; document.documentElement.lang = 'en';
  try { await new Promise((ok, no) => { const s = document.createElement('script'); s.src = BASE + __EN__; s.onload = ok; s.onerror = no; document.head.append(s); }); setup(globalThis.__en); } catch { document.documentElement.lang = 'uk'; return; }
  const old = options.vnode;
  options.vnode = v => { const p = v.props; if (typeof v.type === 'string' && p) { for (const k of ATTR) if (typeof p[k] === 'string') p[k] = tr(p[k]); } if (p && p.translate !== 'no' && p.children !== undefined && (typeof v.type === 'string' || typeof p.children !== 'function')) p.children = kids(p.children); if (old) old(v); };
}
