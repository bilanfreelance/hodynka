// Час повернутися: хто давно не був, і як запросити їх без навʼязливості.
import '../waitlist/wait.css'; import './lapsed.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc, store } from '../../shared/api.js'; import { bookingUrl } from '../../shared/config.js';
import { cnt, diffDays, dm, plural } from '../../shared/dates.js';
import { Btn, Empty, Field, Icon, Round, Sheet, Skeleton, tint, toast } from '../../shared/ui.jsx';
import { Screen } from '../frame.jsx'; import { useApp } from '../store.jsx';
import { Confirm, Fail, Sec, attempt, digits, withCfg } from '../biz/lib.jsx'; import { Ava, SmsSheet, tel } from '../day/util.jsx';
import { DEFAULT } from '../../../supabase/functions/notify/letters/promo.js';

const MIN = 7, MAX = 365, DAYS = [14, 30, 45, 60, 90];     // межі тримає база: businesses.return_days
const N = 30, KEEP = 45 * 6e4, key = id => `hdk.c.lapsed.${id}`, people = n => cnt(n, 'клієнт', 'клієнти', 'клієнтів');
const ago = n => n <= 0 ? 'сьогодні' : n === 1 ? 'учора' : `${cnt(n, 'день', 'дні', 'днів')} тому`;
const date = (l, today) => dm(l) + (l.slice(0, 4) !== today.slice(0, 4) ? ` ${l.slice(0, 4)}` : '');

function Lapsed({ a }) {
  const b = a.cfg.business, [muted, setMuted] = useState(false), [d, setD] = useState(), [e, setE] = useState(), [sms, setSms] = useState(), [ask, setAsk] = useState(false), [edit, setEdit] = useState(false), [terms, setTerms] = useState(false), [days, setDays] = useState(b.return_days), n = useRef(0), busy = useRef(false);
  const get = (off, lim = N) => rpc('app_lapsed', { p_business_id: b.id, p_muted: muted, p_limit: lim, p_offset: off });
  const load = async quiet => { const id = ++n.current; if (!quiet) { setD(undefined); setE(null); } try { const v = await get(0, quiet ? Math.min(100, Math.max(N, d?.items.length || 0)) : N); if (id !== n.current) return; setD(v); if (!muted) store.set(key(b.id), { n: v.total, t: Date.now() }); } catch (x) { if (id === n.current && !quiet) setE(x); } };
  const fresh = useRef(); fresh.current = load;                                       // «Повернути» у сповіщенні можуть натиснути вже на іншому списку
  useEffect(() => { load(); return () => { n.current++; }; }, [b.id, muted, a.rev]);
  const once = async f => { if (busy.current) return; busy.current = true; try { return await f(); } finally { busy.current = false; } };
  const patch = (id, p) => setD(x => ({ ...x, items: x.items.map(c => c.id === id ? { ...c, ...p } : c) }));
  const mark = (c, kind) => attempt(() => rpc('lapsed_mark', { p_client_id: c.id, p_kind: kind }));
  const more = () => once(async () => { const v = await attempt(() => get(d.items.length)); if (v) setD(x => ({ ...v, items: [...x.items, ...v.items.filter(i => !x.items.some(y => y.id === i.id))] })); });
  const setTerm = v => once(async () => { const was = days; setDays(v); if (await attempt(async () => { await rpc('save_business', { p_business_id: b.id, p: { return_days: v } }); await a.reload(); })) load(); else setDays(was); });
  const wrote = async c => { setSms(null); if (await mark(c, 'sms')) { patch(c.id, { invited: a.now, via: 'sms', can_mail: false }); toast('Позначено: SMS сьогодні', ['Не надсилав', async () => { if (await mark(c, 'undo')) fresh.current(true); }]); load(true); } };
  const mail = c => once(async () => { const r = await attempt(() => rpc('lapsed_invite', { p_business_id: b.id, p_client_id: c.id })); if (r) { toast(r.sent ? 'Лист надсилаємо' : 'Сьогодні листів уже досить. Цей піде завтра'); load(true); } });
  const all = () => once(async () => { setAsk(false); const r = await attempt(() => rpc('lapsed_invite', { p_business_id: b.id })); if (r) { toast(r.later ? r.sent ? `Надсилаємо ${r.sent}, ще ${r.later} підуть завтра` : `На сьогодні досить. ${r.later} підуть завтра` : `Надсилаємо ${cnt(r.sent, 'лист', 'листи', 'листів')}`); load(true); } });
  const mute = async (c, on) => { if (!await mark(c, on ? 'mute' : 'unmute')) return; setD(x => ({ ...x, total: x.total - 1, muted: x.muted + (on ? 1 : -1), items: x.items.filter(y => y.id !== c.id) })); toast(on ? 'Не турбуємо до наступного візиту' : 'Повернуто до списку', on ? ['Повернути', async () => { if (await mark(c, 'unmute')) fresh.current(true); }] : undefined); if (d.muted === 1 && !on) setMuted(false); };
  const stop = () => once(async () => { const r = await attempt(() => rpc('lapsed_stop', { p_business_id: b.id })); if (r) { toast('Решту листів зупинено'); load(true); } });
  const text = `Вітаємо! Це ${b.name}. ${d?.text || DEFAULT}${b.online_enabled ? ` Записатися: ${bookingUrl(b.slug)}` : ' Напишіть або зателефонуйте нам.'}`;
  const N$ = n => cnt(n, 'день', 'дні', 'днів'), own = !DAYS.includes(days);
  return <Screen class="ln" back={muted ? () => setMuted(false) : true} title={muted ? 'Кого не турбуємо' : 'Хто давно не був'} sub={muted ? 'До наступного візиту цих людей не запрошуємо' : 'Клієнти, які перестали приходити й нічого не запланували. Запроси їх знову'}>
    {!muted && <div class="card lp-t"><div><h2 class="t2">Скільки днів людина не приходила</h2><p class="sm dim" style="margin-top:2px">{a.isAdmin ? `Зараз показуємо тих, кого не було понад ${N$(days)}` : `Понад ${N$(days)}. Змінити може власник`}</p></div>{a.isAdmin && <div class="b-chips mut" role="group" aria-label="Скільки днів">{DAYS.map(x => <button type="button" class="chip" key={x} aria-pressed={x === days} onClick={() => x !== days && setTerm(x)}>{N$(x)}</button>)}<button type="button" class="chip" aria-pressed={own} onClick={() => setTerms(true)}>{own ? N$(days) : 'Своє число'}<Icon n="edit" s={16} /></button></div>}</div>}
    {!d ? <div style="margin-top:12px">{e ? <Fail e={e} retry={() => load()} /> : <Skeleton h={132} n={4} />}</div> : !d.items.length ? <Empty icon="heart" title={muted ? 'Тут порожньо' : 'Усі були нещодавно'} text={muted ? 'Нікого не приховано.' : `Немає клієнтів, які не приходили понад ${N$(days)}.`}>{!muted && d.muted > 0 && <Btn kind="card" size="s" onClick={() => setMuted(true)}>Кого не турбуємо: {d.muted}</Btn>}</Empty> : <>
      {!muted && (d.mail > 0 || d.queued > 0) && <section class="lp-m" aria-label="Листи"><span class="av"><Icon n="mail" s={20} /></span><div class="grow">{d.queued > 0 ? <><h2 class="t2">Ще {cnt(d.queued, 'лист чекає', 'листи чекають', 'листів чекають')}</h2><p class="sm" style="margin-top:2px">{d.today > 0 ? `За добу надіслано ${d.today}. ` : ''}Щодня надсилаємо обмежену кількість, решта піде завтра сама.</p></> : <><h2 class="t2">{people(d.mail)} {plural(d.mail, 'погодився', 'погодилися', 'погодилися')} на листи</h2><p class="sm" style="margin-top:2px">{d.mail === 1 ? 'Надішлемо' : 'Надішлемо кожному'} одне коротке запрошення.</p></>}</div>
        <div class="lp-a">{d.mail > 0 && <Btn size="s" class="grow" onClick={() => setAsk(true)}>{d.mail === 1 ? 'Запросити' : 'Запросити всіх'}</Btn>}{d.queued > 0 && <Btn size="s" kind="card" class="grow" onClick={stop}>Зупинити</Btn>}{a.isAdmin && <Btn size="s" kind="card" icon="edit" onClick={() => setEdit(true)}>Текст</Btn>}</div></section>}
      <Sec>{people(d.total)}</Sec>{!muted && <p class="sm dim" style="margin:-4px 16px 10px">Угорі ті, хто ходив найчастіше: їх повернути найлегше.</p>}
      <div class="wl">{d.items.map(c => <Row key={c.id} {...{ c, a, muted, mail, mute }} sms={() => setSms(c)} />)}</div>
      {d.items.length < d.total && <Btn kind="card" size="s" style="width:100%;margin-top:12px" onClick={more}>Показати ще</Btn>}
      {!muted && <div class="b-chips" style="margin-top:16px;justify-content:center">{a.isAdmin && !(d.mail || d.queued) && <button type="button" class="b-lnk" onClick={() => setEdit(true)}>Змінити текст запрошення</button>}{d.muted > 0 && <button type="button" class="b-lnk" onClick={() => setMuted(true)}>Кого не турбуємо: {d.muted}</button>}</div>}</>}
    {sms && <SmsSheet phone={sms.phone} name={sms.name} text={text} title="Запросити" onClose={ok => ok === true ? wrote(sms) : setSms(null)} />}
    {ask && <Confirm red={false} title={`Надіслати ${cnt(d.mail, 'лист', 'листи', 'листів')}?`} yes="Надіслати" no="Ні" onClose={() => setAsk(false)} onYes={all}><p style="line-height:24px">Лише тим, хто сам погодився на листи й кому не писали останні 30 днів. У кожному є кнопка для запису й посилання, щоб відписатися.</p><p class="b-note" style="margin-top:12px;white-space:pre-line">{d.text || DEFAULT}</p></Confirm>}
    {terms && <Term value={days} onClose={() => setTerms(false)} onSave={v => { setTerms(false); if (v !== days) setTerm(v); }} />}
    {edit && <Words a={a} value={d.text} onClose={() => setEdit(false)} onSaved={t => { setD({ ...d, text: t }); setEdit(false); }} />}
  </Screen>;
}

function Row({ c, a, muted, sms, mail, mute }) {
  const i = parseInt(c.id.slice(0, 2), 16) % 3, w = c.invited && diffDays(c.invited.slice(0, 10), a.today);
  return <article class="wl-c" aria-label={c.name}>
    <button type="button" class="lp-n" onClick={() => a.go('client', { id: c.id })}><Ava name={c.name} t={tint(i)} /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{c.name}</span><span class="sm dim" style="display:block;margin-top:2px">{cnt(c.visits, 'візит', 'візити', 'візитів')}, останній {date(c.last_local, a.today)}</span></span><Icon n="next" s={18} /></button>
    <p class="sm" style="overflow-wrap:anywhere">{c.services}{c.staff && `, ${c.staff.name}`}</p>
    {(c.invited || c.queued) && <p class="lp-w"><Icon n="check" s={16} w={2.2} />{c.queued ? 'Лист чекає черги' : `Написано ${ago(w)}, ${c.via === 'sms' ? 'SMS' : 'лист'}`}</p>}
    <div class="lp-b">{muted ? <Btn size="s" kind="sec" class="grow" onClick={() => mute(c, false)}>Повернути до списку</Btn> : <>
      {c.can_mail && <Btn size="xs" kind="sec" onClick={() => mail(c)} aria-label={`Надіслати лист: ${c.name}`}>Лист</Btn>}
      {c.phone && !c.invited && <Btn size="xs" kind="sec" onClick={sms} aria-label={`SMS: ${c.name}`}>SMS</Btn>}
      {c.phone && <Round icon="phone" s={20} label={`Подзвонити: ${c.name}`} href={tel(c.phone)} style="width:44px;height:44px;background:var(--mut)" />}
      <button type="button" class="b-lnk" onClick={() => mute(c, true)}>Не турбувати</button></>}</div>
  </article>;
}

function Term({ value, onClose, onSave }) {
  const [t, set] = useState(String(value)), [tried, setTried] = useState(false), n = +t, bad = !(n >= MIN && n <= MAX) && `Впиши число від ${MIN} до ${MAX}`, go = () => { setTried(true); if (!bad) onSave(n); };
  return <Sheet title="Своє число днів" sub="Покажемо тих, хто не приходив довше" onClose={onClose} footer={<Btn class="grow" onClick={go}>{bad ? 'Зберегти' : `Зберегти, ${cnt(n, 'день', 'дні', 'днів')}`}</Btn>}><Field label={`Скільки днів, від ${MIN} до ${MAX}`} inputMode="numeric" value={t} error={tried && bad} placeholder="Наприклад, 21" onInput={v => set(digits(v, 3))} onKeyDown={e => { if (e.key === 'Enter') go(); }} /></Sheet>;
}
function Words({ a, value, onClose, onSaved }) {
  const [t, set] = useState(value || DEFAULT), busy = useRef(false);
  const save = async () => { if (busy.current) return; busy.current = true; const v = t.trim() === DEFAULT ? '' : t.trim(); if (await attempt(() => rpc('save_return_text', { p_business_id: a.cfg.business.id, p_text: v }), 'Збережено')) onSaved(v || null); busy.current = false; };
  return <Sheet title="Текст запрошення" sub="Для листів і SMS. Назву закладу, кнопку запису й відписку додамо самі" onClose={onClose} footer={<Btn class="grow" disabled={!t.trim()} onClick={save}>Зберегти</Btn>}>
    <Field label={`Текст, ще ${300 - t.length} ${plural(300 - t.length, 'знак', 'знаки', 'знаків')}`} as="textarea" rows={6} maxLength={300} value={t} onInput={set} />{t !== DEFAULT && <button type="button" class="b-lnk" style="margin-top:4px" onClick={() => set(DEFAULT)}>Повернути звичайний текст</button>}</Sheet>;
}
export const SCREENS = { lapsed: withCfg('Хто давно не був', Lapsed, { can: a => a.isDesk }) };

/** На екрані «Клієнти»: скільки людей давно не було. Рахуємо не частіше ніж раз на 45 хвилин */
export const LapsedLink = () => { const a = useApp(); return a.isDesk ? <Link key={a.cfg.business.id} a={a} /> : null; };
function Link({ a }) {
  const id = a.cfg.business.id, [s, set] = useState(() => store.get(key(id)));
  useEffect(() => { let on = true; if (!s || Date.now() - s.t > KEEP) rpc('lapsed_count', { p_business_id: id }).then(r => { const v = { n: r.n, t: Date.now() }; store.set(key(id), v); on && set(v); }, () => {}); return () => { on = false; }; }, [id]);
  return s?.n > 0 ? <button type="button" class="wl-h lp-l" onClick={() => a.go('lapsed')}><span class="av"><Icon n="heart" s={20} /></span><span class="grow"><span class="t2" style="display:block">{people(s.n)} давно не {plural(s.n, 'був', 'були', 'були')}</span><span class="sm" style="display:block">Запроси їх повернутися</span></span><Icon n="next" s={18} /></button> : null;
}
