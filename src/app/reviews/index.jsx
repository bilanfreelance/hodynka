// Відгуки клієнтів.
import './reviews.css';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Screen } from '../frame.jsx'; import { useApp } from '../store.jsx'; import { Btn, Empty, Field, Icon, Sheet, Skeleton } from '../../shared/ui.jsx'; import { Stars, avgText } from '../../shared/stars.jsx'; import { rpc } from '../../shared/api.js'; import { cnt, dm } from '../../shared/dates.js';
import { Fail, Switch, attempt, withCfg } from '../biz/lib.jsx';

const N = 30, day = (l, today) => dm(l) + (l.slice(0, 4) === today.slice(0, 4) ? '' : ' ' + l.slice(0, 4));
function Reviews({ a }) {
  const { cfg, biz, today, rev, isAdmin, reload } = a, on = cfg.business.reviews_on, [flip, setFlip] = useState(null), [f, setF] = useState('all'), [d, set] = useState(), [e, setE] = useState(), [reply, setReply] = useState(), n = useRef(0);
  const get = useCallback(off => rpc('app_reviews', { p_business_id: biz.id, p_filter: f, p_limit: N, p_offset: off }), [biz.id, f]);
  const load = useCallback(async () => { const k = ++n.current; setE(null); try { const r = await get(0); if (k === n.current) set({ ...r, f, end: r.items.length < N }); } catch (x) { if (k === n.current) setE(x); } }, [get]);
  useEffect(() => { load(); return () => { n.current++; }; }, [load, rev]);
  const toggle = async v => { setFlip(v); await attempt(async () => { await rpc('save_business', { p_business_id: biz.id, p: { reviews_on: v } }); await reload(); }, v ? 'Відгуки увімкнено' : 'Відгуки вимкнено'); setFlip(null); };
  // Відповідь сервера лягає в той самий рядок; лічильники беремо свіжі. Клієнт щойно змінив відгук: показуємо нове
  const save = async (r, p, ok) => { const x = await attempt(async () => { try { return await rpc('set_review', { p_visit_id: r.visit_id, p_rev: r.rev, p }); } catch (y) { if (['VERSION_CONFLICT', 'NOT_FOUND'].includes(y.code)) load(); throw y; } }, ok); if (!x) return false; set(o => o && { ...o, shown: o.shown + (x.shown - r.shown), offer: o.offer + (r.stars >= 4 && r.text ? r.shown - x.shown : 0), items: o.items.map(i => i.visit_id === r.visit_id ? { ...i, shown: x.shown, reply: x.reply, rev: x.rev } : i) }); return true; };
  const more = async () => { const k = n.current, r = await attempt(() => get(d.items.length)); if (r && k === n.current) set(o => ({ ...o, items: [...o.items, ...r.items.filter(x => !o.items.some(y => y.visit_id === x.visit_id))], end: r.items.length < N })); };
  const tabs = d && [['all', 'Усі', d.count], ['offer', 'Радимо показати', d.offer], ['low', '1–3 зірки', d.low], ['shown', 'Бачать клієнти', d.shown]].filter(x => x[2] || x[0] === f || x[0] === 'all'), fresh = d && d.f === f;
  return <Screen back title="Відгуки" class="ln" sub="Оцінки, які клієнти лишають після візиту">
    <div class="card" style="padding:4px 16px">{isAdmin ? <Switch label="Збирати відгуки клієнтів" sub="Після візиту надішлемо лист, де можна поставити від 1 до 5 зірок. Потрібна пошта клієнта" checked={flip ?? on} disabled={flip !== null} onChange={toggle} /> : <div class="b-line"><span class="grow"><span class="t2" style="display:block;font-weight:500">{on ? 'Відгуки клієнтів збираємо' : 'Відгуки не збираємо'}</span><span class="sm dim" style="display:block;margin-top:2px">Вмикає власник або адміністратор</span></span></div>}</div>
    {!d ? <div style="margin-top:12px">{e ? <Fail e={e} retry={load} /> : <Skeleton h={132} n={3} />}</div> : !d.count ? <><Empty icon="star" title="Відгуків ще немає" text={on ? 'Перший зʼявиться після найближчого візиту. Відгук лишає лише той, хто справді приходив.' : 'Увімкни збір відгуків угорі, і після візиту клієнти зможуть поставити оцінку.'} />{on && <Rule n={0} me={isAdmin} />}</> : <>
      <section class="card" style="margin-top:8px;padding:20px" aria-label="Середня оцінка"><div class="rv-s"><div><div class="rv-n">{avgText(d.avg)}</div><div style="margin:8px 0 6px"><Stars n={d.avg} s={16} /></div><div class="xs dim">{cnt(d.count, 'відгук', 'відгуки', 'відгуків')}</div></div>
        <div class="rv-d">{[5, 4, 3, 2, 1].map(s => <div key={s} role="img" aria-label={`Оцінка ${s}: ${d.dist[s - 1]}`}><span>{s}</span><i><b style={{ width: d.dist[s - 1] / d.count * 100 + '%' }} /></i><span>{d.dist[s - 1]}</span></div>)}</div></div></section>
      {on ? <Rule n={d.count} me={isAdmin} /> : <p class="b-note" style="margin-top:8px">Збір вимкнено, тому клієнти відгуків не бачать. Усі попередні збережено.</p>}
      <div class="scroll-x" role="group" aria-label="Які відгуки показати" style="margin-top:20px">{tabs.map(([k, t, c]) => <button type="button" class="chip" key={k} aria-pressed={k === f} onClick={() => setF(k)}>{t}<span style="opacity:.7">{c}</span></button>)}</div>
      {f === 'offer' && isAdmin && <p class="sm dim" style="margin:12px 4px 0">Тут 4–5 зірок із текстом, яких клієнти ще не бачать. Увімкни «Показувати клієнтам» біля тих, що подобаються.</p>}
      <div class="col g8" style="margin-top:12px">{e && <Fail e={e} retry={load} />}{!fresh ? !e && <Skeleton h={180} n={3} /> : d.items.length ? d.items.map(r => <Item key={r.visit_id} r={r} {...{ today, isAdmin, save, on }} onReply={() => setReply(r)} />) : <Empty icon="star" title="Тут порожньо" text={f === 'offer' ? 'Усі хороші відгуки клієнти вже бачать.' : 'Таких відгуків зараз немає.'} />}
        {fresh && !d.end && <Btn kind="card" size="s" onClick={more}>Показати ще</Btn>}</div></>}
    {reply && <ReplySheet r={reply} onClose={() => setReply(null)} save={save} />}
  </Screen>;
}
const Rule = ({ n = 3, me }) => <p class="sm dim" style="margin:10px 4px 0;line-height:20px">Середню оцінку клієнти {n < 3 ? 'побачать на сторінці запису, коли назбирається 3 відгуки' : 'бачать на сторінці запису'}. У ній враховано всі відгуки. Тексти показуємо лише ті, які {me ? 'вибереш ти' : 'вибере власник або адміністратор'}.</p>;
function Item({ r, today, isAdmin, save, on, onReply }) {
  const { go } = useApp(), [flip, setFlip] = useState(null), low = r.stars < 4, shown = flip ?? r.shown;
  const show = async v => { setFlip(v); await save(r, { shown: v }, v ? 'Клієнти бачать цей відгук' : 'Клієнти більше не бачать цей відгук'); setFlip(null); };
  return <article class="card" style="padding:18px 18px 6px"><div class="row" style="justify-content:space-between"><Stars n={r.stars} s={20} /><span class="xs dim">{day(r.at, today)}</span></div>
    {r.text ? <p class="rv-t" style="margin-top:10px">{r.text}</p> : <p class="sm dim" style="margin-top:10px">Без тексту, лише оцінка</p>}
    {r.reply && <div class="rv-r" style="margin-top:10px"><span class="xs dim" style="display:block">Відповідь закладу</span>{r.reply}</div>}
    {low && <div class="rv-low" style="margin-top:12px"><p class="sm" style="line-height:20px">Клієнту щось не сподобалося. {r.phone ? 'Подзвони й запитай, що сталося.' : 'Відкрий запис і подивись, що це був за візит.'}</p><div class="row g8" style="margin-top:10px">{r.phone && <a class="btn pri xs grow" href={'tel:' + r.phone}><Icon n="phone" s={18} />Подзвонити</a>}<Btn kind="card" size="xs" class="grow" onClick={() => go('visit', { id: r.visit_id })}>Відкрити запис</Btn></div></div>}
    <button type="button" class="rv-w" style="margin:8px 0" onClick={() => go('visit', { id: r.visit_id })}><span class="grow"><span class="t2 cut" style="display:block">{r.client_name}</span><span class="sm dim cut" style="display:block">{[r.service, r.staff?.split(', ').map(x => x.split(' ')[0]).join(', '), dm(r.visit_at)].filter(Boolean).join(', ')}</span></span><Icon n="next" s={18} /></button>
    {isAdmin && r.text && <button type="button" role="switch" aria-checked={shown} disabled={flip !== null} class="rv-x" onClick={() => show(!shown)}><span class="grow"><span class="t2" style="display:block;font-weight:500">Показувати клієнтам</span><span class="xs dim" style="display:block">{shown && on ? 'На сторінці запису, підпис' : 'Зʼявиться з підписом'}: {r.public_name}</span></span><span class="tg" aria-hidden="true" aria-checked={shown} /></button>}
    {!isAdmin && r.shown && <div class="rv-x sm"><Icon n="check" s={18} />На сторінці запису</div>}
    {isAdmin && <button type="button" class="rv-x" onClick={onReply}><Icon n="chat" s={20} /><span class="grow t2" style="font-weight:500">{r.reply ? 'Змінити відповідь' : 'Відповісти'}</span><Icon n="next" s={18} /></button>}</article>;
}
function ReplySheet({ r, onClose, save }) {
  const [t, set] = useState(r.reply || ''), go = async (v, ok) => { if (await save(r, { reply: v }, ok)) onClose(); };
  return <Sheet title="Відповідь на відгук" sub={`${r.client_name}, ${r.stars} з 5`} onClose={onClose} footer={<>{r.reply && <Btn kind="sec" class="red" onClick={() => go(null, 'Відповідь прибрано')}>Прибрати</Btn>}<Btn class="grow" disabled={!t.trim() || t.trim() === r.reply} onClick={() => go(t.trim(), 'Відповідь збережено')}>Зберегти</Btn></>}>
    <Field label="Твоя відповідь" as="textarea" rows={5} maxLength={300} value={t} onInput={set} placeholder={r.stars > 3 ? 'Дякуємо! Чекаємо знову' : 'Нам прикро. Розкажіть, як це виправити'} /><p class="sm dim" style="margin:8px 4px 0;line-height:20px">Клієнт побачить її на сторінці свого візиту{r.text ? ', а якщо відгук показано на сторінці запису, то й усі' : ''}. Окремого листа не буде. {t.length} з 300</p></Sheet>;
}
export const SCREENS = { reviews: withCfg('Відгуки', Reviews, { can: a => a.isDesk }) };
/** На екрані запису: оцінка клієнта, якщо вже є. v.review */
export function VisitReview({ v }) {
  const { isDesk, go } = useApp(), r = v.review; if (!r) return null; const T = isDesk ? 'button' : 'section';
  return <T {...(isDesk ? { type: 'button', onClick: () => go('reviews') } : {})} class={isDesk ? 'card press' : 'card'} style="width:100%;border-radius:20px;color:var(--ink)" aria-label={isDesk ? `Відгук клієнта, оцінка ${r.stars} з 5. До всіх відгуків` : 'Відгук клієнта'}><span class="row" style="justify-content:space-between"><span class="sm dim">Відгук клієнта</span>{isDesk && <Icon n="next" s={18} />}</span><span style="display:block;margin-top:8px"><Stars n={r.stars} s={20} /></span>{r.text && <span class="rv-t" style="display:block;margin-top:8px">{r.text}</span>}{r.reply && <span class="rv-r" style="display:block;margin-top:10px"><span class="xs dim" style="display:block">Відповідь</span>{r.reply}</span>}</T>;
}
