// Кухня: що готувати й кому, меню й ціни. Порції рахує база: замовлене під час бронювання, докуплене потім і те, що входить у пакети.
import './kitchen.css';
import { useEffect, useState } from 'preact/hooks';
import { addDays, cnt, dayNum, dm, money, relDay, wd } from '../../shared/dates.js'; import { rpc } from '../../shared/api.js'; import { Btn, Empty, Field, Icon, Segmented, Skeleton, cx } from '../../shared/ui.jsx'; import { MEALS, cutText, mealIcon, portions } from '../../shared/meals.jsx';
import { Screen } from '../frame.jsx'; import { useApp } from '../store.jsx'; import { Retry, act } from '../day/util.jsx'; import { AddBtn, Sec, Switch } from '../biz/lib.jsx'; import { BigPrice } from '../biz/services.jsx'; import { Kinds } from '../biz/settings.jsx';
import { Gone, Ideas, Line, useForm } from './extras.jsx'; import { Chips, TONE, Where, sign, whereOf, whereText } from './kit.jsx';

const W = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'], cap = s => s[0].toUpperCase() + s.slice(1);
/** «10 сніданків»: назви, які дали ми, відмінюємо, свої пишемо як є */
const FORMS = { Сніданок: ['сніданок', 'сніданки', 'сніданків'], Обід: ['обід', 'обіди', 'обідів'], Вечеря: ['вечеря', 'вечері', 'вечерь'] };
const many = (n, name) => FORMS[name] ? cnt(n, ...FORMS[name]) : `${name}: ${n}`;
const mealsOf = cfg => (cfg.business.addons || []).filter(a => a.meal).sort((x, y) => x.serve < y.serve ? -1 : 1);
function usePlan(from, to) {
  const { biz, rev } = useApp(), [s, set] = useState({}), [k, again] = useState(0);
  useEffect(() => { let live = true; rpc('meals_plan', { p_business_id: biz.id, p_from: from, p_to: to }).then(d => live && set({ d }), e => live && set(o => ({ ...o, e }))); return () => { live = false; }; }, [from, to, rev, k]);
  return [s.d, s.e, () => again(x => x + 1)];
}

function Cook({ start }) {
  const { cfg, today, now, go, isAdmin, isDesk, touch } = useApp(), base = start && (start < today || start > addDays(today, 13)) ? start : today, days = Array.from({ length: 14 }, (_, i) => addDays(base, i)), [day, set] = useState(start || today), [d, e, again] = usePlan(base, days[13]), [busy, wait] = useState(null), has = mealsOf(cfg).length > 0;
  if (!d) return e ? <Retry e={e} onClick={again} /> : <Skeleton h={120} n={3} />;
  const l = d.filter(m => m.d === day).sort((x, y) => !x.left - !y.left || (x.serve < y.serve ? -1 : 1)), need = {}; d.filter(m => m.d >= today && m.d <= addDays(today, 2)).forEach(m => { if (m.left) need[m.name] = (need[m.name] || 0) + m.left; });
  const tick = async (m, x) => { const k = m.id + x.visit_id; if (busy) return; wait(k); if (await act(() => rpc('meal_served', { p_visit_id: x.visit_id, p_addon_id: m.id, p_d: m.d, p_on: !x.done }))) touch(); wait(null); };
  return <><div class="scroll-x kt-d" role="group" aria-label="День">{days.map(x => { const n = d.filter(m => m.d === x).reduce((s, m) => s + m.left, 0); return <button type="button" key={x} aria-pressed={x === day} aria-label={`${dm(x)}${n ? `, ${portions(n)}` : ''}`} onClick={() => set(x)}><small>{x === today ? 'Сьогодні' : W[wd(x) % 7]}</small><b>{dayNum(x)}</b><i class={n ? 'on' : ''} /></button>; })}</div>
    {day === today && Object.keys(need).length > 0 && <p class="kt-n"><Icon n="plate" s={20} /><span>За 3 дні треба: <b>{Object.entries(need).map(([t, n]) => many(n, t)).join(', ')}</b>. Щоб знати, скільки купити</span></p>}
    {!l.length ? <Empty icon="plate" title={day === today ? 'Сьогодні нічого готувати' : 'На цей день нічого готувати'} text={has ? 'Щойно гості замовлять їжу, порції зʼявляться тут' : 'Додай сніданок, обід чи вечерю, і гості замовлять їх разом із проживанням'}>{!has && isAdmin && <Btn icon="plus" onClick={() => go('kitchen', { tab: 'menu' }, { replace: true })}>Додати до меню</Btn>}</Empty>
      : <div class="kt-g">{l.map(m => { const all = !m.left, late = !all && day === today && now.slice(11, 16) > m.serve; return <section class={cx('card kt-m', all && 'off')} key={m.id + m.serve} aria-label={m.name}>
        <header><span class="av"><Icon n={mealIcon(m)} s={24} /></span><span class="grow"><b class="t1">{m.name}</b><span class={cx('sm', late ? 'kt-l' : 'dim')}>{late ? `Мали подати о ${m.serve}` : `на ${m.serve}`}</span></span>{all ? <span class="kt-ok"><Icon n="check" s={16} w={2.4} />усе подано</span> : <span class="kt-c"><b>{m.left}</b><span class="xs">{m.left < m.n ? `порцій з ${m.n}` : portions(m.n).replace(/^\d+\s/, '')}</span></span>}</header>
        {m.list.map(x => <div class={cx('kt-r', x.done && 'done')} key={x.visit_id}><button type="button" class="grow" onClick={() => isDesk && go('visit', { id: x.visit_id })}><span class="t2">{x.unit}</span><span class="sm dim">{[x.client, x.kids > 0 && cnt(x.kids, 'дитина', 'дитини', 'дітей')].filter(Boolean).join(', ')}</span>{x.wish && <span class="kt-w"><Icon n="chat" s={16} />{x.wish}</span>}</button><b class="kt-q" aria-label={portions(x.n)}>{x.n}</b>
          <button type="button" class="kt-t" role="checkbox" aria-checked={x.done} aria-label={`${m.name}, ${x.unit}: подано`} disabled={busy === m.id + x.visit_id} onClick={() => tick(m, x)}><Icon n="check" s={18} w={2.4} /></button></div>)}</section>; })}</div>}</>;
}

function Menu({ a }) {
  const all = mealsOf(a.cfg), cur = a.cfg.business.currency, more = ['breakfast', 'lunch', 'dinner'].filter(k => !all.some(x => x.meal === k));
  return <><p class="sm dim scr-s" style="margin-top:0">Гість додає їжу до проживання й сам обирає дні та кількість порцій.</p>
    {all.length > 0 && <div class="pl-list">{all.map((x, i) => <Line key={x.id} icon={mealIcon(x)} tone={TONE[i % 3]} off={!x.active} title={x.name} sub={x.active ? <>{x.note && <span style="display:block">{x.note}</span>}О {x.serve}. {cutText(x).replace('Замовити чи змінити можна', 'Замовити')}{x.unit_ids.length > 0 && `. ${whereText(a.cfg, x.unit_ids)}`}</> : 'Зараз не пропонуєш'} right={x.price ? money(x.price, cur) : 'Безкоштовно'} note={x.price ? 'за порцію' : null} onClick={() => a.go('meal', { id: x.id })} />)}</div>}
    <Sec>{all.length ? 'Додати ще' : 'Що пропонуєш?'}</Sec><div class="pl-list">{more.map(k => <Line key={k} icon={MEALS[k][1]} off title={MEALS[k][0]} sub={`Зазвичай о ${MEALS[k][2]}`} onClick={() => a.go('meal', { meal: k })} />)}<Line icon="plus" off title="Додати своє" sub="Полуденок, пізня вечеря, дитяче меню" onClick={() => a.go('meal', { meal: 'own' })} /></div>
    {all.length > 0 && <Kinds a={a} only={['meal_now', 'meal', 'wish', 'cook']} title="Сповіщення кухні" />}</>;
}
function Kitchen() {
  const a = useApp(), p = a.cur.p || {}, [tab, set] = useState(p.tab || 'cook'), menu = a.isAdmin && tab === 'menu';
  if (!a.cfg) return <Screen title="Кухня" back><Skeleton h={88} n={4} /></Screen>;
  return <Screen title="Кухня" back class="ln kt" right={menu && <AddBtn aria-label="Додати своє" onClick={() => a.go('meal', { meal: 'own' })} />}>{a.isAdmin && <div class="top-seg"><Segmented label="Що показати" value={tab} options={[['cook', 'Готувати'], ['menu', 'Меню й ціни']]} onChange={v => { set(v); p.tab = v; }} /></div>}{menu ? <Menu a={a} /> : <Cook start={p.date} />}</Screen>;
}

const OWN = [['Полуденок', '16:00'], ['Пізня вечеря', '21:00'], ['Дитяче меню', '13:00'], ['Кава з десертом', '15:00']];
export function MealForm({ a, s, meal }) {
  const M = MEALS[meal] || MEALS.own, own = meal === 'own', { cfg } = a, cur = cfg.business.currency, used = s ? (cfg.business.packages || []).filter(k => k.addon_ids.includes(s.id)) : [], names = mealsOf(cfg).map(x => x.name.toLowerCase());
  const { f, up, tried, leave, send, foot } = useForm(a, () => ({ name: s?.name || (own ? '' : M[0]), note: s?.note || '', price: s ? String(s.price) : '', serve: s?.serve || M[2], cut_days: s?.cut_time ? s.cut_days || 0 : M[4][0], cut_time: s?.cut_time || M[4][1], where: whereOf(cfg, s?.unit_ids), active: s ? s.active : true }), { save: 'save_addon', del: 'delete_addon', id: s?.id, texts: { added: 'Додано до меню', gone: 'Прибрано з меню', ask: `Прибрати з меню: ${s?.name}?`, why: `${used.length ? `Зникне й з пакетів: ${used.map(k => `«${k.name}»`).join(', ')}. ` : ''}Уже замовлене лишиться в бронюваннях.` } });
  const E = { name: !f.name.trim() && 'Впиши назву', price: f.price === '' && 'Впиши ціну. Якщо безкоштовно, постав 0', serve: !f.serve && 'Впиши, о котрій подаєш', cut: !f.cut_time ? 'Впиши, до котрої можна замовити' : f.cut_days === 0 && f.serve && f.cut_time > f.serve && 'Замовлення мають закінчитися раніше, ніж подаєш', where: !f.where.all && !f.where.ids.length && 'Обери хоч один обʼєкт' }, bad = k => tried && E[k];
  return <Screen title={s ? s.name : own ? 'Своє в меню' : M[0]} back={leave} class="b-scr1 ln" bar={<Btn style="width:100%" onClick={() => send(E, { name: f.name.trim(), note: f.note.trim() || null, icon: null, price: +f.price, per: 'meal', piece: null, meal, serve: f.serve, cut_days: f.cut_days, cut_time: f.cut_time, max_qty: 1, unit_ids: f.where.all ? [] : f.where.ids, active: f.active })}>{s ? 'Зберегти' : 'Додати до меню'}</Btn>}>
    <div class="col g8"><div data-k="name"><Field label="Назва" value={f.name} maxLength={80} placeholder="Наприклад, полуденок" error={bad('name')} onInput={v => up({ name: v })} />{own && !s && !f.name.trim() && <Ideas list={OWN.filter(x => !names.includes(x[0].toLowerCase()))} on={([name, serve]) => up({ name, serve })} />}</div>
      <Field label="Що входить, необовʼязково" value={f.note} maxLength={200} placeholder="Наприклад, сирники, сметана, чай" onInput={v => up({ note: v })} /><div data-k="price"><BigPrice label="Ціна за порцію" unit={sign(cur)} value={f.price} error={bad('price')} onInput={v => up({ price: v })} /></div>
      <div data-k="serve"><Field label="О котрій подаєш" type="time" value={f.serve} error={bad('serve')} onInput={v => up({ serve: v })} /></div></div>
    <p class="sm dim pl-p">{M[3]}.</p>
    <Sec>До коли можна замовити</Sec><div data-k="cut" class="col g8"><Chips label="Якого дня" value={f.cut_days} opts={[[0, 'Того самого дня'], [1, 'Напередодні'], [2, 'За 2 дні']]} onChange={v => up({ cut_days: v })} /><Field label="До котрої" type="time" value={f.cut_time} error={bad('cut')} onInput={v => up({ cut_time: v })} /></div>
    {f.cut_time && <p class="sm dim pl-p">Гість бачить: «{cutText({ ...f, meal })}». Ти можеш додати їжу коли завгодно.</p>}
    <Sec>Для кого</Sec><div data-k="where"><Where cfg={cfg} by="night" label="Для кого" value={f.where} onChange={w => up({ where: w })} />{bad('where') && <div class="bad-t" role="alert">{E.where}</div>}</div>
    <div class="card" style="margin-top:16px;padding:4px 16px"><Switch label="Пропонувати гостям" sub={f.active ? 'Видно під час бронювання' : 'Поки приховано, уже замовлене готуєш'} checked={f.active} onChange={v => up({ active: v })} /></div>
    {s && <p class="sm dim pl-p">Зміни діють для нових замовлень. Ті, що вже є, лишаються зі своїм часом і ціною.</p>}{foot}
  </Screen>;
}
function Meal() {
  const a = useApp(), p = a.cur.p || {}, s = p.id && (a.cfg?.business.addons || []).find(x => x.id === p.id);
  if (!a.cfg) return <Screen title="Меню" back><Skeleton h={88} n={4} /></Screen>;
  if (!a.isAdmin) return <Screen title="Меню" back><Empty icon="user" title="Немає доступу" text="Меню змінює власник бізнесу або керівник" /></Screen>;
  return p.id && !s ? <Gone title="Меню" icon="plate" /> : <MealForm key={p.id || p.meal} a={a} s={s} meal={s ? s.meal : p.meal || 'own'} />;
}
export const KITCHEN = { kitchen: Kitchen, meal: Meal };
