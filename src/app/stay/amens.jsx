// Зручності обʼєкта: що є безкоштовно, що одне на всіх і чи не просять за те саме ще й гроші.
import { useState } from 'preact/hooks';
import { Btn, Icon, Segmented, Sheet, cx, toast } from '../../shared/ui.jsx'; import { money } from '../../shared/dates.js'; import { doubled, sameAs } from '../../shared/double.js';
import { rpc } from '../../shared/api.js'; import { attempt } from '../biz/lib.jsx'; import { AMENITIES, Sum, amenitiesOf } from './kit.jsx'; import { objectsOf } from './tidy.js'; import { isHome } from './near.jsx';

/** Те, що справді буває одним на все подвірʼя. Wi-Fi чи краєвид «спільними» не називаємо */
export const COMMON = ['grill', 'pool', 'lounger', 'pot', 'shower', 'wc', 'washer', 'tree', 'flame', 'tv'];
const T = Object.fromEntries(AMENITIES);

/** Хто користується: у кожного своє або одне на всіх, із позначками, чиї гості мають доступ */
function Who({ a, k, unitId, mine, set, onClose }) {
  const homes = objectsOf(a.cfg).filter(x => isHome(x) && x.id !== unitId), was = (a.cfg.business.more?.common || []).includes(k), [one, setOne] = useState(was), [ids, setIds] = useState(() => { const l = homes.filter(x => x.amenities.includes(k)).map(x => x.id); return was || l.length ? l : homes.map(x => x.id); }), flip = id => setIds(l => l.includes(id) ? l.filter(x => x !== id) : [...l, id]);
  const save = async () => {
    const list = one ? homes.filter(x => x.amenities.includes(k) !== ids.includes(x.id)) : [], common = (a.cfg.business.more?.common || []).filter(x => x !== k);
    if (await attempt(async () => { for (const x of list) await rpc('save_unit', { p_business_id: a.biz.id, p: { id: x.id, amenities: x.amenities.includes(k) ? x.amenities.filter(y => y !== k) : [...x.amenities, k] } }); if (one !== was) await rpc('save_more', { p_business_id: a.biz.id, p: { common: one ? [...common, k] : common } }); await a.reload(); })) { if (one && !mine) set(); toast(one ? `${T[k]}: одне на всіх` : `${T[k]}: у кожного своє`); onClose(); }
  };
  return <Sheet title={T[k]} sub="Хто може користуватися?" onClose={onClose} footer={<Btn class="grow" onClick={save}>Зберегти</Btn>}><Segmented label="Своє чи спільне" value={one} options={[[false, 'У кожного своє'], [true, 'Одне на всіх']]} onChange={setOne} />
    {one ? <><p class="sm dim pl-p">Гість побачить позначку «спільне». Познач, чиї гості мають доступ.</p><div class="b-chips mut" role="group" aria-label="Чиї гості"><span class="chip on" aria-pressed="true">Це житло</span>{homes.map(x => <button type="button" class="chip" key={x.id} aria-pressed={ids.includes(x.id)} onClick={() => flip(x.id)}>{x.name}</button>)}</div></> : <p class="sm dim pl-p">Лише для гостей цього житла. В інших познач окремо.</p>}</Sheet>;
}

/** Сітка зручностей. Під нею: що спільне, і запитання, якщо за те саме є доплата */
export function Amens({ a, kind, unit, value, live, set }) {
  const [who, ask] = useState(null), b = a.cfg.business, common = b.more?.common || [], homes = objectsOf(a.cfg).filter(x => isHome(x) && x.id !== unit?.id), both = live && homes.length ? value.filter(x => COMMON.includes(x)) : [];
  const paid = live ? (b.addons || []).filter(x => x.active !== false && (!x.unit_ids.length || unit && x.unit_ids.includes(unit.id)) && doubled(x, { amenities: value })) : [], flip = x => set(value.includes(x) ? value.filter(z => z !== x) : [...value, x]);
  return <><div class="pl-am" role="group" aria-label="Зручності">{amenitiesOf(kind, value).map(([x, t]) => <button type="button" key={x} aria-pressed={value.includes(x)} onClick={() => flip(x)}><Icon n={x} s={24} /><span class="xs">{t}</span></button>)}</div>
    {paid.map(x => { const k = sameAs(x.name); return <div class="b-note pl-two" key={x.id} role="status"><p><b>{T[k]}: безкоштовно чи за гроші?</b> Тут позначено, що це є безкоштовно, а в додаткових послугах стоїть «{x.name}» за {money(x.price, b.currency)}. Поки так, гість цього житла бачить лише безкоштовне.</p><div class="b-chips"><button type="button" class="chip out" onClick={() => flip(k)}>Зробити платним</button></div></div>; })}
    {both.length > 0 && <><h3 class="pl-h">Своє чи одне на всіх</h3><div class="card b-list" style="padding:4px 16px">{both.map(x => <button type="button" class="pl-cm" key={x} onClick={() => ask(x)}><Icon n={x} s={20} /><span class="grow t2">{T[x]}</span><span class={cx('sm', !common.includes(x) && 'dim')}>{common.includes(x) ? 'Одне на всіх' : 'Своє'}</span><Icon n="next" s={18} /></button>)}</div></>}
    {who && <Who a={a} k={who} unitId={unit?.id} mine={value.includes(who)} set={() => flip(who)} onClose={() => ask(null)} />}</>;
}

/** Прибирання: входить у ціну або окремим рядком. Порожнє чи нуль означає «входить» */
export function CleanFee({ value, unit, sub, onInput }) {
  const [own, setOwn] = useState(+value > 0);
  return <div class="pl-cl"><span class="t2" style="display:block;font-weight:500;margin-bottom:8px">Прибирання</span><Segmented label="Прибирання" value={own} options={[[false, 'Входить у ціну'], [true, 'Окрема доплата']]} onChange={x => { setOwn(x); if (!x) onInput(''); }} />{own ? <><Sum label="Скільки" sub={sub} value={value} unit={unit} onInput={onInput} /><p class="sm dim pl-p">Одразу додаємо до суми, а окремим рядком гість бачить його лише в підсумку.</p></> : <p class="sm dim pl-p">Гості нічого про прибирання не бачать, воно вже в ціні.</p>}</div>;
}
