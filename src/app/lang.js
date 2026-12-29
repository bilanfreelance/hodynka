// Мова застосунку: кожна людина обирає свою, і сповіщення приходять нею ж. Словник (спільний зі сторінкою запису плюс en.json тут) вантажиться окремим файлом і лише для English.
import { hook, keep, setup } from '../shared/tr.js'; import { start } from './rent-words.js'; import { onData, rpc, store } from '../shared/api.js';
const K = 'hdk.applang', NEW = 'hdk.applang.new';
export const EN = store.get(K) === 'en';
const put = l => { store.set(K, l); location.reload(); };
/** До входу запамʼятовуємо тут, а після входу база дізнається сама (див. sameLang) */
export const setLang = async (l, inside) => { if (inside) await rpc('save_lang', { p_lang: l }); else store.set(NEW, l); put(l); };
/** Після входу: вибір, зроблений на екрані входу, важить більше; інакше мова така, як людина обрала на іншому пристрої */
export const sameLang = lang => { const l = store.get(NEW); if (l) { store.set(NEW, null); if (l !== lang) rpc('save_lang', { p_lang: l }).catch(() => store.set(NEW, l)); return; } if (lang && lang !== (EN ? 'en' : 'uk')) put(lang); };
// Назви, імена, нотатки й відгуки лишаються такими, як їх написали: збираємо їх з відповідей бази
const TYPED = /(^|_)(name|names|note|notes|text|reply|comment|reason|service|services|unit|business|address|member|staff|description|about)$/, SKIP = /^(lang|now)$/;
/** Звичайні слова, якими підписано й сам застосунок: Сауна як назва перекладається, «Сауна біля лісу» ні */
const PLAIN = new Set('Майстер Сауна Чан Альтанка Басейн Озеро Зал Студія Кабінет Корт Будиночок Квартира Кімната Купол Намет Ліжко Олені Сніданок Обід Вечеря Дрова Відпустка Навчання Реклама Матеріали Оренда Аванс'.split(' ').concat('Подарунковий сертифікат', 'Топ-майстер'));
const typed = v => { const l = []; (function go(x, k) { if (typeof x === 'string') { if (k && TYPED.test(k) && !SKIP.test(k)) { if (!PLAIN.has(x)) l.push(x); } } else if (Array.isArray(x)) x.forEach(y => go(y, k)); else if (x) for (const q in x) go(x[q], q); })(v); if (l.length) keep(l); return v; };
export async function loadLang() {
  if (!EN) { onData(typed); return start(); } document.documentElement.lang = 'en';
  try { await new Promise((ok, no) => { const s = document.createElement('script'); s.src = __EN__; s.onload = ok; s.onerror = no; document.head.append(s); }); setup(globalThis.__en); } catch { document.documentElement.lang = 'uk'; return; }
  onData(typed); hook();
}
