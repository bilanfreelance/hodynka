// Будівля з номерами («Готель»): на карті одна позначка, у списку одна група. Саму будівлю не бронюють, бронюють номери всередині.
import { useRef, useState } from 'preact/hooks';
import { Btn, Field, Icon, Sheet, cx, toast } from '../../shared/ui.jsx'; import { cnt } from '../../shared/dates.js'; import { Confirm, attempt, rpc } from '../biz/lib.jsx';
import { iconOf, uuid } from './kit.jsx'; import { objectsOf } from './tidy.js'; import { isHome } from './near.jsx';

export const housesOf = cfg => cfg.business.houses || [], ROOMS = ['bed', 'flat', 'bunk', 'other'], rooms = n => cnt(n, 'номер', 'номери', 'номерів');
/** Номери, які стоять самі: їх можна зібрати в будівлю одним дотиком */
export const loose = cfg => objectsOf(cfg).filter(u => u.kind === 'bed' && u.by === 'night' && !u.house_id);

/** «3 номери стоять окремо. Зібрати в одну будівлю» */
export function HouseHint({ a }) {
  const l = loose(a.cfg), has = housesOf(a.cfg), [busy, set] = useState(false), h = has.length === 1 ? has[0] : null; if (has.length > 1 || l.length < (h ? 1 : 2)) return null;
  const go = async () => { set(true); const id = uuid(), inn = h ? objectsOf(a.cfg).filter(u => u.house_id === h.id) : []; const ok = await attempt(async () => { await rpc('save_house', { p_business_id: a.biz.id, p: h ? { id: h.id, units: [...inn, ...l].map(u => u.id) } : { new_id: id, name: 'Готель', map: strip(l.find(u => u.map)?.map), units: l.map(u => u.id) } }); await a.reload(); }); set(false); if (ok) toast(h ? `Тепер усі номери в будівлі «${h.name}»` : 'Готово. Назву будівлі можна змінити', h ? undefined : ['Розібрати', async () => { if (await attempt(() => rpc('delete_house', { p_id: id }))) a.reload(); }]); };
  return <div class="nr-h"><span class="av"><Icon n="hotel" s={24} /></span><p class="grow"><b class="t2">{h ? `${rooms(l.length)} поза будівлею «${h.name}»` : `${rooms(l.length)} в одній будівлі?`}</b><span class="sm dim">На карті буде одна позначка. Гість торкнеться її й побачить усі номери з цінами</span></p><Btn size="xs" busy={busy} disabled={busy} onClick={go}>{h ? 'Додати туди' : 'Зібрати разом'}</Btn></div>;
}
const strip = m => m ? { x: m.x, y: m.y, ...(m.m && { m: m.m }) } : null;

/** Назва будівлі й що в ній. h немає: нова */
export function HouseSheet({ a, h, onClose }) {
  const all = objectsOf(a.cfg).filter(isHome), [f, set] = useState({ name: h?.name || 'Готель', note: h?.note || '', on: all.filter(u => h && u.house_id === h.id).map(u => u.id) }), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), id = useRef(uuid()), list = all.filter(u => ROOMS.includes(u.kind) || f.on.includes(u.id));
  const save = async () => { setBusy(true); const pin = !h && strip(all.find(u => f.on.includes(u.id) && u.map)?.map); const ok = await attempt(async () => { await rpc('save_house', { p_business_id: a.biz.id, p: { ...(h ? { id: h.id } : { new_id: id.current }), name: f.name.trim(), note: f.note.trim() || null, units: f.on, ...(pin && { map: pin }) } }); await a.reload(); }, 'Збережено'); setBusy(false); if (ok) onClose(); };
  if (ask) return <Confirm title={`Прибрати будівлю «${h.name}»?`} text="Номери лишаться з усіма бронюваннями, просто стоятимуть у списку окремо. На карту їх треба буде поставити знову." yes="Прибрати" onClose={() => setAsk(false)} onYes={async () => { if (await attempt(async () => { await rpc('delete_house', { p_id: h.id }); await a.reload(); }, 'Будівлю прибрано')) onClose(); }} />;
  return <Sheet title={h ? h.name : 'Нова будівля'} sub="Бронюють номери, а не саму будівлю" onClose={onClose} footer={<>{h && <Btn kind="sec" class="red" onClick={() => setAsk(true)}>Прибрати</Btn>}<Btn class="grow" busy={busy} disabled={busy || !f.name.trim() || !f.on.length} onClick={save}>Зберегти</Btn></>}><div class="col g8"><Field label="Назва" value={f.name} maxLength={80} placeholder="Наприклад, Готель або Корпус 1" onInput={name => set({ ...f, name })} /><Field label="Кілька слів для гостей, необовʼязково" value={f.note} maxLength={1000} placeholder="Наприклад, сніданок на першому поверсі" onInput={note => set({ ...f, note })} /></div>
    <h3 class="pl-h">Що всередині</h3><div class="b-chips mut" role="group" aria-label="Що всередині">{list.map(u => { const y = f.on.includes(u.id); return <button type="button" key={u.id} class={cx('chip')} aria-pressed={y} onClick={() => set({ ...f, on: y ? f.on.filter(x => x !== u.id) : [...f.on, u.id] })}><Icon n={iconOf(u)} s={16} />{u.name}</button>; })}</div>{!f.on.length && <p class="sm dim pl-p">Познач хоча б один номер.</p>}</Sheet>;
}
