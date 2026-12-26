import { BizLogo, Flower, Photo, coverClass, isPhoto, photoUrl } from '../../shared/photo.jsx';
import { useState } from 'preact/hooks';
import { addDays, cnt, dm, full, money, plural, relDay, time } from '../../shared/dates.js';
import { Btn, Icon, Round, Skeleton } from '../../shared/ui.jsx'; import { useApp } from '../store.jsx'; import { Screen } from '../frame.jsx';
import { Ava, Pill, Retry, cash, first, inWords, isOver, mem, minsLeft, openText, paidSum, place, services, span, tel, tintOf, useCal, vocative, who } from './util.jsx'; import { useNews } from './news.jsx'; import { IphoneHint } from '../webpush.jsx'; import { BizPick } from '../desk.jsx'; import { AskHint } from '../qr/asks.jsx'; import { WaitHint } from '../waitlist/index.jsx'; import { StayToday, useStayDay } from '../stay/today.jsx'; import { hasVisits, range } from '../stay/dates.jsx'; import { classVisits } from './calendar.jsx'; import { FirstSteps, LinkCard } from '../biz/start.jsx';

export function Requests({ list }) {
  const { go, today, cfg } = useApp(); if (!list.length) return null;
  return <section class="card" style="margin-top:16px;padding:16px 16px 8px" aria-label="Запити на скасування"><div class="row g8"><i style="width:8px;height:8px;border-radius:9px;background:var(--red)" /><h2 class="t2 grow">{list.length === 1 ? 'Клієнт просить скасувати запис' : `Просять скасувати запис: ${list.length}`}</h2></div>
    {list.map(v => <button type="button" key={v.visit_id} class="vrow" onClick={() => go('visit', { id: v.visit_id, visit: v })}><Ava name={v.client_name} t={tintOf(v, cfg)} /><span class="grow"><span class="t2 cut" style="display:block">{v.client_name}</span><span class="sm dim cut" style="display:block">{v.stay ? `${v.stay.unit}, ${range(v.stay.from, v.stay.to)}` : `${relDay(v.local_start, today)} о ${time(v.local_start)}, ${who(v)}`}</span></span><Icon n="next" s={18} /></button>)}</section>;
}
/** Кожен запис дня як кружечок: із галочкою завершений, фіолетовий теперішній, порожній майбутній. Понад 12 — тонка шкала */
function Tiles({ list: own, stays = [], seesAll, now }) {
  // Гроші за проживання рахуємо в день заїзду, як і в аналітиці
  const { isAdmin, go } = useApp(), Cash = isAdmin ? 'button' : 'section', list = own, money$ = [...own, ...stays], real = list.filter(v => v.status !== 'no_show'), n = real.length, done = real.filter(v => isOver(v, now)).length, live = real.filter(v => !isOver(v, now) && v.local_start <= now).length, next = n - done - live, sum = cash(money$), paid = paidSum(money$);
  const said = [done > 0 && `${done}\u00a0завершено`, live > 0 && `${live}\u00a0зараз`, next > 0 && `${next}\u00a0попереду`].filter(Boolean).join(', '), ok = t => <span class="row" style="gap:6px;font-weight:600"><Icon n="check" s={16} w={2.2} />{t}</span>;
  return <div class="tiles" style={{ gridTemplateColumns: seesAll && list.length ? 'repeat(2,minmax(0,1fr))' : '1fr' }}>
    {list.length > 0 && <section class="tile" aria-label="Записи сьогодні"><div class="sm tl-d">Записи сьогодні</div><div class="tl-n">{n}</div>
      <div class="tl-f">{n > 12 ? <Scale part={done / n} /> : <div class="dots" aria-hidden="true">{real.map((v, i) => <i key={v.visit_id} class={i < done ? 'done' : i < done + live ? 'live' : ''}>{i < done && <Icon n="check" s={11} w={3} />}</i>)}</div>}<div class="xs tl-d">{n > 0 && done === n ? ok('Усі завершено') : said || 'Сьогодні без візитів'}</div></div></section>}
    {seesAll && <Cash class="tile cash" aria-label={isAdmin ? 'Оплати сьогодні, відкрити аналітику' : 'Оплати сьогодні'} {...(isAdmin && { type: 'button', onClick: () => go('stats') })}><div class="sm tl-d row" style="justify-content:space-between">Оплати сьогодні{isAdmin && <Icon n="arrow" s={18} />}</div><div class="tl-n cut">{money(sum)}</div>
      <div class="tl-f">{sum > 0 && paid < sum && <Scale part={paid / sum} />}<div class="xs tl-d">{!sum ? 'Оплат сьогодні немає' : paid >= sum ? ok('Усе оплачено') : <>Оплачено <span class="nw">{money(paid)}</span> із <span class="nw">{money(sum)}</span></>}</div></div></Cash>}</div>;
}
const Scale = ({ part }) => <div class="scale" aria-hidden="true"><i style={{ width: `${part > 0 ? Math.max(6, part * 100) : 0}%` }} /></div>;
function Next({ v, now }) {
  const { go, cfg } = useApp(), cv = cfg.business.cover, left = minsLeft(now, v.local_start), p = place(v) || who(v), open = () => go('visit', { id: v.visit_id, visit: v });
  return <section aria-label={left > 0 ? 'Наступний запис' : 'Поточний запис'} class={'nx ' + coverClass(cv)}>{isPhoto(cv) ? <Photo src={photoUrl(cv)} /> : <Flower size={300} turn={18} bloom />}
    <button type="button" aria-label={`Відкрити запис: ${v.client_name}`} onClick={open} style="position:absolute;inset:0;border-radius:28px" />
    <div class="nx-t"><Pill bg="var(--ti)" fg="var(--nfg,var(--lil))">{left > 0 ? left <= 180 ? inWords(left) : `О ${time(v.local_start)}` : 'Зараз'}</Pill><h2>{v.client_name}</h2><p>{services(v)}</p></div>
    <span aria-hidden="true" class="rb" style="position:absolute;right:12px;top:12px;background:var(--ti);color:var(--nfg,var(--lil));pointer-events:none"><Icon n="arrow" /></span>
    <div class="nx-b"><div style="flex:none"><div class="xs" style="opacity:.84">Час</div><div class="t2" style="line-height:20px">{span(v)}</div></div>{p && <div class="grow"><div class="xs" style="opacity:.84">{place(v) ? 'Де' : 'Майстер'}</div><div class="t2 cut" style="line-height:20px">{p}</div></div>}{v.client_phone && <Round icon="phone" label={`Подзвонити: ${v.client_name}`} href={tel(v.client_phone)} style="margin-left:auto;pointer-events:auto" />}</div></section>;
}
export const VisitRow = ({ v, end = true }) => { const { go, cfg } = useApp(), t = tintOf(v, cfg); return <button type="button" class="vrow" onClick={() => go('visit', { id: v.visit_id, visit: v })}><span style="width:44px;flex:none"><span class="t2" style="display:block;line-height:20px">{time(v.local_start)}</span>{end && <span class="xs dim" style="display:block">{time(v.local_end)}</span>}</span><Ava name={v.client_name} t={t} /><span class="grow"><span class="t2 cut" style="display:block;line-height:20px">{v.client_name}</span><span class="sm dim cut" style="display:block">{[...new Set([services(v), who(v)])].filter(Boolean).join(', ')}</span></span>{v.status === 'cancel_requested' && <span class="xs" style="color:var(--red)">запит</span>}</button>; };

export function Today() {
  const app = useApp(), { cfg, me, biz, today, now, seesAll, go, theme, setTheme, wide } = app, [pick, setPick] = useState(false);
  const far = addDays(today, Math.min(7, Math.ceil((cfg.business.cancel_deadline_min || 0) / 1440) + 1)), [d, e, reload] = useCal(today, far), news = useNews(), st = useStayDay(), only = st.on && !hasVisits(cfg);
  const all = [...(d?.visits || []).filter(v => v.status !== 'waitlisted'), ...classVisits(d, cfg)].sort((a, b) => a.local_start < b.local_start ? -1 : 1), list = all.filter(v => v.local_start.slice(0, 10) === today), left = list.filter(v => !isOver(v, now)), next = left[0], rest = left.slice(1), soon = all.find(v => v.local_start.slice(0, 10) > today), many = me.businesses.length > 1;
  const plan = (title, l, note) => <section class="td-l" style="margin-top:20px"><div class="row" style="justify-content:space-between;align-items:baseline"><h2 class="t1">{title}</h2><span class="sm dim">{note || cnt(l.length, 'запис', 'записи', 'записів')}</span></div><div style="margin-top:4px">{l.map(v => <VisitRow key={v.visit_id} v={v} />)}</div></section>;
  // На компʼютері список поруч: решта сьогоднішніх, а як їх уже немає, найближчий день із записами
  const near = soon && all.filter(v => v.local_start.slice(0, 10) === soon.local_start.slice(0, 10)), openDay = !next && soon && <Btn kind="card" size="s" style="width:100%;margin-top:8px" icon="calendar" onClick={() => { mem.cal = { view: 'day', date: soon.local_start.slice(0, 10) }; go('calendar'); }}>Відкрити {relDay(soon.local_start, today).toLowerCase()}, {dm(soon.local_start)}</Btn>;
  const side = wide && !only && (rest.length > 0 ? plan('Далі сьогодні', rest) : near ? <>{plan(`Записи: ${relDay(soon.local_start, today).toLowerCase()}`, near)}{openDay}</> : <section class="td-l"><h2 class="t1">{next ? 'Далі сьогодні' : 'Найближчі записи'}</h2><p class="sm dim" style="margin-top:8px">{next ? 'Після цього запису на сьогодні більше нікого.' : 'На найближчі дні записів ще немає.'}</p></section>);
  const main = d && <>
      <Requests list={[...all, ...(st.d?.stays || []).filter(v => v.client_name)].filter(v => v.status === 'cancel_requested' && !(v.local_end <= now))} />
      <AskHint /><WaitHint /><IphoneHint />
      {st.on && <StayToday st={st} />}
      {(list.length > 0 || (st.x.in.length > 0 && seesAll)) && <Tiles list={list} stays={st.x.in} seesAll={seesAll} now={now} />}
      {next && <Next v={next} now={now} />}
      {!wide && rest.length > 0 && plan('Далі сьогодні', rest)}
      {!next && !(st.on && (only || list.length || st.x.in.length || st.x.out.length)) && <section class={coverClass(cfg.business.cover)} style={{ position: 'relative', overflow: 'hidden', marginTop: list.length ? 8 : 16, minHeight: 330, borderRadius: 28, background: 'var(--cbg,var(--lil))', color: 'var(--ti)', padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}><Flower size={280} turn={18} bloom style="position:absolute;right:-84px;top:-96px" /><h2 style="position:relative;font-size:32px;line-height:34px;font-weight:500;letter-spacing:-.05em">{list.length ? 'На сьогодні все' : 'Сьогодні вільно'}</h2><p class="sm" style="position:relative;margin:6px 0 16px;color:var(--ti2);max-width:250px">{soon ? `Далі: ${soon.client_name}, ${relDay(soon.local_start, today).toLowerCase()} о ${time(soon.local_start)}` : cfg.business.online_enabled ? 'Надішли клієнтам посилання, і вони запишуться самі.' : 'Записів поки немає.'}</p><div class="col g8" style="position:relative"><Btn size="s" icon="plus" onClick={() => go('new')}>Новий запис</Btn></div></section>}
      {!wide && openDay}</>;
  return <Screen nav top={!wide && <header class="row g8" style="height:48px"><button type="button" class="row grow g12" style="height:48px" aria-label={many ? `${biz.name}, обрати бізнес` : `${biz.name}, налаштування`} onClick={() => many ? setPick(true) : go('settings')}><BizLogo biz={cfg.business} /><span class="grow"><span class="row g4"><span class="t2 cut" style="line-height:20px">{cfg.business.name}</span>{many && <Icon n="down" s={16} />}</span><span class="xs dim cut" style="display:block">{openText(cfg, today, now)}</span></span></button>
      <Round icon={theme === 'dark' ? 'sun' : 'moon'} label={theme === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} /><Round icon="bell" label={news.unread ? `Події, нових: ${news.unread}` : 'Події'} dot={news.unread > 0} onClick={() => go('news')} /></header>}>
    <div style="margin-top:20px"><h1 class="h1" style="overflow-wrap:anywhere">Вітаю{me.user.name && `, ${vocative(me.user.name)}`}!</h1><div class="dim" style="margin-top:4px;font-weight:500">{full(today)}</div></div>
    <FirstSteps />{app.isDesk && <LinkCard />}
    {!d ? <div style="margin-top:16px">{e ? <Retry e={e} onClick={reload} /> : <div class="col g8"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div class="sk" style="height:140px" /><div class="sk" style="height:140px" /></div><div class="sk" style="height:236px;border-radius:28px" /><Skeleton h={56} n={3} /></div>}</div> : <>
      {wide && side ? <div class="td2"><div>{main}</div><div>{side}</div></div> : main}</>}
    {pick && <BizPick onClose={() => setPick(false)} />}
  </Screen>;
}
