// Спільне для екранів оренди: види обʼєктів, зручності, дрібні поля.
import { useState } from 'preact/hooks';
import { Icon, Round, Segmented, cx, toast } from '../../shared/ui.jsx'; import { photoUrl } from '../../shared/config.js'; import { cnt, money } from '../../shared/dates.js';
import { digits } from '../biz/lib.jsx'; import { objectsOf, unitsOf } from './tidy.js';

/** ключ = вид у базі: [ключ, як здають зазвичай, іконка, назва на картці, підказка, назва нового обʼєкта, скільки гостей] */
export const KINDS = {
  cabin: ['cabin', 'night', 'cabin', 'Будиночок', 'Окремий, для сімʼї чи друзів', 'Будиночок', 4], flat: ['flat', 'night', 'flat', 'Квартира', 'Ціла, з кухнею', 'Квартира', 4],
  bed: ['bed', 'night', 'bed', 'Номер', 'Кімната в готелі чи садибі', 'Номер', 2], bunk: ['bunk', 'night', 'bunk', 'Ліжко в хостелі', 'Кожне бронюють окремо', 'Ліжко', 1],
  dome: ['dome', 'night', 'dome', 'Купол', 'Глемпінг', 'Купол', 2], tent: ['tent', 'night', 'tent', 'Намет', 'Або ділянка в кемпінгу', 'Намет', 2],
  sauna: ['sauna', 'hour', 'sauna', 'Сауна', 'Або баня', 'Сауна', 6], tub: ['tub', 'hour', 'tub', 'Чан', 'Купіль просто неба', 'Чан', 6],
  gazebo: ['gazebo', 'hour', 'gazebo', 'Альтанка', 'Для відпочинку й мангалу', 'Альтанка', 10], pool: ['pool', 'hour', 'pool', 'Басейн', 'На компанію або для всіх', 'Басейн', 10],
  lake: ['lake', 'hour', 'lake', 'Озеро чи ставок', 'Де всі можуть купатися', 'Озеро', 20],
  hall: ['hall', 'hour', 'hall', 'Зал', 'Танці, свята, події', 'Зал', 20], studio: ['studio', 'hour', 'studio', 'Студія', 'Фото, звук, творчість', 'Студія', 6],
  office: ['office', 'hour', 'door', 'Кабінет', 'Прийом, зустрічі, робота', 'Кабінет', 3], court: ['court', 'hour', 'court', 'Корт', 'Теніс, падел, майданчик', 'Корт', 4],
  other: ['other', 'night', 'home', 'Інше', 'Усе, що здаєш в оренду', 'Обʼєкт', 2],
  spot: ['spot', 'hour', 'spot', 'Цікаве місце', 'Тварини, ягоди, краєвид', 'Цікаве місце', 20],
};
export const kindOf = u => KINDS[u.kind] ? u.kind : 'other';
export const iconOf = u => u.icon || KINDS[kindOf(u)][2];
/** Цікаві місця: чим позначити на карті. [іконка, підказка, вона ж назва] */
export const SPOTS = [['deer', 'Олені'], ['horse', 'Коні'], ['paw', 'Тварини'], ['berry', 'Ягоди'], ['mushroom', 'Гриби'], ['tree', 'Ліс'], ['view', 'Краєвид'], ['fish', 'Риболовля'], ['boat', 'Човни'], ['kid', 'Дитячий майданчик'], ['flame', 'Вогнище'], ['sight', 'Визначне місце'], ['heart', 'Гарне місце'], ['star', 'Особливе']];
export const SpotIcons = ({ value, onPick }) => <div class="pl-am" role="group" aria-label="Позначка">{SPOTS.map(([i, t]) => <button type="button" key={i} aria-pressed={value === i} onClick={() => onPick(i, t)}><Icon n={i} s={24} /><span class="xs">{t}</span></button>)}</div>;
/** Назву, яку підставили ми самі, міняємо разом із позначкою; свою не чіпаємо */
export const spotName = (name, t) => !name.trim() || name.startsWith('Цікаве місце') || SPOTS.some(x => x[1] === name.trim()) ? t : name;
export const keysBy = by => Object.keys(KINDS).filter(k => KINDS[k][1] === by && !['lake', 'spot'].includes(k));
export const TONE = ['var(--lil)', 'var(--blu)', 'var(--lem)'];
export const toneOf = u => TONE[Object.keys(KINDS).indexOf(kindOf(u)) % 3];
export const PER = { night: 'за ніч', hour: 'за годину' };
export const BY = { night: 'Подобово', hour: 'Погодинно' };

export const AMENITIES = [['net', 'Wi-Fi'], ['parking', 'Паркінг'], ['pot', 'Кухня'], ['shower', 'Душ'], ['flame', 'Камін'], ['grill', 'Мангал'], ['snow', 'Кондиціонер'], ['tv', 'Телевізор'], ['washer', 'Пральна'], ['view', 'Краєвид'], ['pool', 'Басейн'], ['tree', 'Зелений двір'], ['heat', 'Підігрів'], ['lounger', 'Лежаки'], ['towel', 'Рушники'], ['cup', 'Чай і кава'], ['music', 'Музика'], ['wc', 'Туалет']];
const HOME = ['net', 'parking', 'pot', 'shower', 'wc', 'flame', 'grill', 'snow', 'tv', 'washer', 'view', 'pool', 'tree'], ROOM = ['net', 'parking', 'wc', 'snow', 'heat', 'tv', 'music', 'shower', 'cup'];
const HAS = { tent: ['parking', 'shower', 'wc', 'grill', 'flame', 'net', 'view', 'pot', 'pool', 'tree'], pool: ['heat', 'lounger', 'shower', 'towel', 'wc', 'cup', 'music', 'parking', 'view'], lake: ['lounger', 'shower', 'wc', 'grill', 'flame', 'parking', 'cup', 'music', 'view', 'tree'], sauna: ['shower', 'towel', 'wc', 'cup', 'flame', 'pool', 'music', 'net', 'parking'], tub: ['heat', 'towel', 'shower', 'wc', 'cup', 'view', 'music', 'tree', 'parking'], gazebo: ['grill', 'flame', 'wc', 'parking', 'music', 'net', 'pot', 'view', 'tree'], hall: ROOM, studio: ROOM, office: ROOM, court: ROOM };
/** Що може бути в обʼєкті цього виду: басейну не пропонуємо басейн. Уже позначене лишаємо на видноті */
export const amenitiesOf = (k, on = []) => { const l = HAS[k] || HOME; return AMENITIES.filter(([x]) => l.includes(x) || on.includes(x)).sort((a, b) => (l.indexOf(a[0]) + 99) % 99 - (l.indexOf(b[0]) + 99) % 99); };
/** Види, які бувають спільними: приходять різні люди, кожен по квитку */
export const SHARE = ['pool', 'lake', 'gazebo', 'sauna', 'court', 'other'];
/** Озером зазвичай не торгують: одразу спільне й без запису */
export const OPEN = ['lake', 'spot'];
export const MANY = { cabin: 'Будиночки', flat: 'Квартири', bed: 'Номери', bunk: 'Ліжка', dome: 'Куполи', tent: 'Намети', sauna: 'Сауни', tub: 'Чани', gazebo: 'Альтанки', pool: 'Басейни', lake: 'Озера', hall: 'Зали', studio: 'Студії', office: 'Кабінети', court: 'Корти', other: 'Інше', spot: 'Цікаві місця' };
/** Обʼєкти за видами, у тому порядку, у якому вони стоять */
export const byKind = l => { const m = new Map(); l.forEach(u => { const k = kindOf(u); m.has(k) ? m.get(k).push(u) : m.set(k, [u]); }); return [...m]; };
export const RULES = [['pets', 'paw', 'З тваринами'], ['kids', 'kid', 'З дітьми'], ['smoking', 'smoke', 'Курити'], ['party', 'music', 'Вечірки'], ['drinks', 'cup', 'Алкоголь']];

export const nights = n => cnt(n, 'ніч', 'ночі', 'ночей'), people = n => cnt(n, 'гість', 'гості', 'гостей'), upTo = n => `до ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'гостя' : 'гостей'}`, places = n => cnt(n, 'обʼєкт', 'обʼєкти', 'обʼєктів');
export const sign = (cur = 'UAH') => money(0, cur).split(/[\s\u00a0]/).pop();
export const uuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
const N = (name, stem) => name.startsWith(stem + ' ') && /^\d{1,6}$/.test(name.slice(stem.length + 1)) ? +name.slice(stem.length + 1) : name === stem ? 1 : 0;
export const stemOf = name => name.trim().replace(/\s+\d{1,6}$/, '');
/** Останній зайнятий номер серед «Номер 1, Номер 2…»: так само рахує база */
export const lastNo = (units, stem) => Math.max(0, ...units.map(u => N(u.name, stem)));
export const nextName = (units, stem) => { const n = lastNo(units, stem); return n ? `${stem} ${n + 1}` : stem; };

/** Квадратик обʼєкта: фото або іконка виду */
export const UnitPic = ({ u, s = 56, off }) => { const [bad, set] = useState(null), p = u.photos?.[0]; return <span class={cx('pl-pic', off && 'off')} style={{ width: s, height: s, background: off ? 'var(--mut)' : toneOf(u) }}><Icon n={iconOf(u)} s={Math.round(s * .46)} />{p && p !== bad && <img src={photoUrl(p)} alt="" decoding="async" loading="lazy" onError={() => set(p)} />}</span>; };
/** Лічильник: − число + */
export const Step = ({ label, sub, value, min = 1, max = 99, text, onChange }) => <div class="pl-step"><span class="grow"><span class="t2" style="display:block;font-weight:500">{label}</span>{sub && <span class="sm dim" style="display:block;margin-top:2px">{sub}</span>}</span><div class="row" role="group" aria-label={label}><Round icon="minus" s={20} label={`${label}: менше`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} /><b aria-live="polite">{text ? text(value) : value}</b><Round icon="plus" s={20} label={`${label}: більше`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} /></div></div>;
/** Рядок «підпис: сума» */
export const Sum = ({ label, sub, value, unit, ph = '0', max = 7, onInput }) => <label class="pl-sum"><span class="grow"><span class="t2" style="display:block;font-weight:500">{label}</span>{sub && <span class="sm dim" style="display:block;margin-top:2px">{sub}</span>}</span><span class="b-num"><input inputMode="numeric" aria-label={label} value={value} placeholder={ph} onInput={e => { e.currentTarget.value = digits(e.currentTarget.value, max); onInput(e.currentTarget.value); }} /><span aria-hidden="true" class="dim">{unit}</span></span></label>;
export const Chips = ({ label, value, opts, onChange }) => <div class="b-chips mut" role="group" aria-label={label}>{opts.map(([v, t, icon]) => <button type="button" class="chip" key={String(v)} style="max-width:100%" aria-pressed={v === value} onClick={() => onChange(v)}>{icon && <Icon n={icon} s={18} />}<span class="cut">{t}</span></button>)}</div>;

/** Де діє: усе чи лише обране, групами за видом. value: {all, ids}. by: лише ночі або лише години; both: будиночок, який здають і так, і так, береться цілком */
export function Where({ cfg, value, by, both, label = 'Для яких обʼєктів', all = 'Для всіх', skip = [], onChange }) {
  const list = (by ? unitsOf(cfg).filter(u => u.by === by) : objectsOf(cfg)).filter(u => u.kind !== 'spot' && !skip.includes(u.id)), idsOf = u => both && u.hour ? [u.id, u.hour.id] : [u.id], has = u => value.ids.includes(u.id), G = byKind(list);
  const flip = (l, on) => { const x = l.flatMap(idsOf); onChange({ all: false, ids: on ? [...value.ids.filter(i => !x.includes(i)), ...x] : value.ids.filter(i => !x.includes(i)) }); };
  return <><Segmented label={label} value={value.all} options={[[true, all], [false, 'Вибрати зі списку']]} onChange={v => onChange({ ...value, all: v })} />
    {!value.all && <div class="pl-wh">{G.map(([k, l]) => { const full = l.every(has); return <div key={k} role="group" aria-label={MANY[k]}>{G.length > 1 && <p class="sm dim">{MANY[k]}</p>}<div class="b-chips in">{l.length > 1 && <button type="button" class="chip pl-cp all" aria-pressed={full} onClick={() => flip(l, !full)}>{full && <Icon n="check" s={16} w={2.4} />}Усі {l.length}</button>}{l.map(u => { const on = has(u); return <button type="button" key={u.id} class="chip pl-cp" aria-pressed={on} onClick={() => flip([u], !on)}><Icon n={iconOf(u)} s={18} /><span class="cut">{u.name}</span></button>; })}</div></div>; })}</div>}</>;
}
export const whereOf = (cfg, ids = []) => ({ all: !ids.length, ids: ids.filter(id => unitsOf(cfg).some(u => u.id === id)) });
export const whereText = (cfg, ids, all = 'Для всіх обʼєктів') => { if (!ids.length) return all; const l = objectsOf(cfg).filter(u => ids.includes(u.id) || ids.includes(u.hour?.id)); if (!l.length) return 'Обраного вже немає'; if (l.length < 4) return l.map(u => u.name).join(', '); const g = byKind(l); return g.every(([k, x]) => x.length === objectsOf(cfg).filter(u => kindOf(u) === k).length) ? g.map(([k, x]) => x.length > 1 ? MANY[k] : x[0].name).join(', ') : places(l.length); };
/** Показати першу помилку форми */
export const wrong = (E, setTried) => { setTried(true); const k = Object.keys(E).find(x => E[x]); if (k) { toast(E[k]); requestAnimationFrame(() => document.querySelector(`[data-k=${k}]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); } return !!k; };
