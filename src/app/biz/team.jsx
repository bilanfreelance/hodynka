import { useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { BizTabs, Screen } from '../frame.jsx';
import { Avatar, Btn, Empty, Field, Icon, Round, Segmented, Sheet, Skeleton, cx, tint, toast, useLoad } from '../../shared/ui.jsx';
import { FacePick } from './face.jsx'; import { ApiError, cached } from '../../shared/api.js'; import { inviteUrl } from '../../shared/config.js';
import { addDays, cnt, diffDays, dm, dur, hm, mins, money, time } from '../../shared/dates.js';
import { Confirm, Fail, Go, Sec, Switch, Tick, attempt, axisOf, blockSpans, copy, dayHours, local, offText, ownWeek, priceOf, rpc, say, share, useAuto, visitSpans, withCfg } from './lib.jsx';

/** Календар проміжку: кеш лише для «сьогодні» */
export const useCal = (a, from, to = from) => useLoad(cb => a.cfg && cached(`cal.${a.biz.id}.biz.${diffDays(a.today, from)}.${diffDays(a.today, to)}`, () => rpc('app_calendar', { p_business_id: a.biz.id, p_from: from, p_to: to }).then(d => { a.setOffline(false); return { ...d, from }; }, e => { if (e.code === 'OFFLINE') a.setOffline(true); throw e; }), (d, m) => d.from === from && cb(d, m)).then(d => { if (d?.from === from) return d; throw new ApiError('OFFLINE'); }), [a.biz?.id, from, to, a.rev]);
export const firstName = s => s.trim().split(/\s+/)[0];

/** Де майстер зараз: [підпис, чи вільно] */
function status(hours, vis, blk, now) {
  const b = blk.find(x => x[0] <= now && now < x[1]);
  if (b) return [b[1] >= 1440 ? b[2].reason || 'Не працює' : `${b[2].reason || 'Не працює'} до ${hm(b[1])}`];
  if (!hours.length) return ['Вихідний'];
  let v = vis.find(x => x[0] <= now && now < x[1]);
  if (v) { let end = v[1]; for (const x of vis) if (x[0] <= end && x[1] > end) end = x[1]; return [`Зайнято до ${hm(end)}`]; }
  if (now < hours[0][0]) return [`Почне о ${hm(hours[0][0])}`];
  if (now >= hours[hours.length - 1][1]) return ['День завершено'];
  const h = hours.find(x => x[0] <= now && now < x[1]); if (!h) return [`Перерва до ${hm(hours.find(x => x[0] > now)[0])}`];
  const next = [...vis, ...blk].map(x => x[0]).filter(x => x > now); return [`Вільно до ${hm(Math.min(h[1], ...next))}`, true];
}
const Now = ({ now }) => <span class="row g8 sm dim" style="flex:none"><span style="width:3px;height:18px;border-radius:9px;background:var(--vio)" />Зараз {time(now)}</span>;

function Day({ s, a, cal, ax, i, level, invited }) {
  const t = tint(i), hours = dayHours(a.cfg, s.id, a.today), vis = visitSpans(cal, s.id, a.today, a.tz), blk = blockSpans(cal, s.id, a.today), now = mins(a.now), sees = a.seesAll || a.cfg.me.resource_id === s.id;
  const gaps = hours.slice(1).map((h, k) => [hours[k][1], h[0]]), work = hours.reduce((x, h) => x + h[1] - h[0], 0) - hours.reduce((x, h) => x + blk.reduce((y, b) => y + Math.max(0, Math.min(h[1], b[1]) - Math.max(h[0], b[0])), 0), 0), busy = vis.reduce((x, v) => x + v[1] - v[0], 0), pct = work > 0 ? Math.min(100, Math.round(busy / work * 100)) : busy ? 100 : 0, n = new Set(vis.map(v => v[2].visit_id)).size;
  const [text, free] = status(hours, vis, blk, now);
  const bar = ([x, y], style, k) => { const l = Math.max(0, ax.x(x)), r = Math.min(100, ax.x(y)); return r > l && <span key={k} style={{ position: 'absolute', top: 0, bottom: 0, left: l + '%', width: r - l + '%', ...style }} />; };
  return <>
    <span class="row g12 b-head"><Avatar name={s.name} bg={t[0]} fg={t[1]} photo={s.photo} /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{s.name}</span><span class="dim" style="display:block;margin-top:2px;font-size:13px;line-height:16px;font-weight:500">{[level, a.cfg.me.resource_id === s.id && 'це ти', !s.online && 'без онлайн-запису'].filter(Boolean).join(', ') || cnt(s.service_ids.length, 'послуга', 'послуги', 'послуг')}</span></span>
      <span class="col g4 b-st">{sees && cal && <span class={cx('b-tag', free && 'blu')} style="white-space:normal;text-align:right">{text}</span>}{invited && <span class="b-tag lil">Запрошено</span>}</span></span>
    {sees && cal && <><span role="img" aria-label={hours.length ? `Зайнято ${pct} відсотків робочого часу` : 'Вихідний'} style="display:block;position:relative;margin-top:16px;height:16px"><span style="position:absolute;inset:0;border-radius:99px;overflow:hidden;background:var(--mut)">{hours.length > 0 && gaps.map((g, k) => bar(g, { background: 'var(--hatch),var(--card)' }, 'g' + k))}{!hours.length && bar([ax.a, ax.b], { background: 'var(--hatch),var(--card)' })}{hours.length > 0 && blk.map((g, k) => bar(g, { background: 'var(--hatch),var(--card)' }, 'b' + k))}{vis.map((v, k) => bar(v, { background: 'var(--ink)', borderRadius: 99, borderLeft: '1px solid var(--mut)', borderRight: '1px solid var(--mut)', backgroundClip: 'padding-box' }, k))}</span>{now >= ax.a && now <= ax.b && <span style={{ position: 'absolute', left: ax.x(now) + '%', top: -4, bottom: -4, width: 7, marginLeft: -3.5, borderRadius: 99, background: 'var(--vio)', border: '2px solid var(--card)' }} />}</span>
      <span class="row xs dim" style="margin-top:8px;justify-content:space-between"><span>{n ? `${cnt(n, 'запис', 'записи', 'записів')}, ${dur(busy)}` : 'Записів сьогодні немає'}</span>{work > 0 && <span style="font-weight:700;color:var(--ink)">{pct}%</span>}</span></>}
  </>;
}

export const Team = withCfg('Команда', ({ a }) => {
  const { cfg } = a, m = useMaps(), [cal, err, retry] = useCal(a, a.today), [add, setAdd] = useState(false), [drop, setDrop] = useState(null), [link, setLink] = useState(null);
  const team = cfg.staff.filter(s => s.active), gone = cfg.staff.filter(s => !s.active), invites = cfg.invites || [], pend = s => !s.member && invites.find(i => i.resource_id ? i.resource_id === s.id : i.name === s.name), rest = invites.filter(i => !team.some(s => pend(s)?.id === i.id));
  const ax = axisOf(team.flatMap(s => [...dayHours(cfg, s.id, a.today), ...visitSpans(cal, s.id, a.today, a.tz)]));
  const desk = (cfg.members || []).filter(x => !x.resource_id), ROLE = { owner: 'Власник', admin: 'Керує бізнесом', receptionist: 'Адміністратор' }, [who, setWho] = useState(null), offAcc = async () => { if (await attempt(async () => { await rpc('remove_member', { p_business_id: a.biz.id, p_user_id: who.user_id }); await a.reload(); }, 'Доступ забрано')) setWho(null); };
  const can = s => a.isDesk || cfg.me.resource_id === s.id;
  const revoke = async () => { if (await attempt(async () => { await rpc('revoke_invite', { p_invite_id: drop.id }); await a.reload(); }, 'Запрошення скасовано')) setDrop(null); };
  return <Screen title="Команда" back nav class="b-scr" right={<Now now={a.now} />}><BizTabs />
    {err && !cal && <div class="card" style="margin-bottom:8px"><Fail e={err} retry={retry} /></div>}
    <div class="col g8">{!cal && !err ? <Skeleton h={138} n={Math.max(1, team.length)} /> : team.map(s => { const p = { s, a, cal, ax, i: m.staffIndex(s.id), level: s.title || m.levels[s.level_id]?.name, invited: !!pend(s) }; return can(s) ? <button type="button" class="card press" key={s.id} style="display:block;width:100%" onClick={() => a.go('member', { id: s.id })}><Day {...p} /></button> : <article class="card" key={s.id}><Day {...p} /></article>; })}
      {!team.length && <Empty icon="users" title="У команді ще нікого" text={a.isAdmin ? 'Додай себе або майстра, щоб відкрити запис' : null} />}
      {desk.map(x => <article class="card row g12" key={x.user_id}><Avatar name={x.name} bg="var(--lem)" /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{x.name}</span><span class="dim" style="display:block;margin-top:2px;font-size:13px;line-height:16px;font-weight:500">{ROLE[x.role] || 'Має вхід'}, без свого календаря</span></span>{x.role !== 'owner' && x.user_id !== a.uid && <button type="button" class="b-lnk" aria-label={`Забрати доступ: ${x.name}`} onClick={() => setWho(x)}>Забрати</button>}</article>)}
      {rest.map(i => { const old = local(i.expires_at, a.tz) <= a.now; return <article class="b-dash" key={i.id}><Avatar name={i.name} bg="var(--mut)" fg="var(--ink2)" /><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{i.name}</span><span class="dim" style="display:block;margin-top:2px;font-size:13px;line-height:16px;font-weight:500">{old ? 'Запрошення вже не діє' : `${i.role === 'receptionist' ? 'Адміністратор, запрошено' : 'Запрошено'} до ${dm(local(i.expires_at, a.tz))}`}</span></span><button type="button" class="b-lnk" aria-label={`Скасувати запрошення: ${i.name}`} onClick={() => setDrop(i)}>{old ? 'Прибрати' : 'Скасувати'}</button></article>; })}
      {a.isAdmin && <Btn icon="plus" style="width:100%;margin-top:8px" onClick={() => setAdd(true)}>Додати в команду</Btn>}
      {a.isAdmin && gone.length > 0 && <Back a={a} list={gone} />}</div>
    {add && <Add a={a} onClose={() => setAdd(false)} onLink={x => { setAdd(false); setLink(x); }} />}
    {link && <InviteLink a={a} {...link} onClose={() => { const id = link.id; setLink(null); if (id) a.go('member', { id }); }} />}
    {who && <Confirm title="Забрати доступ?" text={`${who.name} більше не зайде в застосунок цього бізнесу.`} yes="Забрати" onYes={offAcc} onClose={() => setWho(null)} />}
    {drop && <Confirm title="Скасувати запрошення?" text={`Посилання для ${drop.name} перестане працювати.`} yes="Скасувати" onYes={revoke} onClose={() => setDrop(null)} />}
  </Screen>;
}, { nav: true });

function Back({ a, list }) {
  const [open, set] = useState(false);
  const back = async s => { if (await attempt(async () => { await rpc('save_staff', { p_business_id: a.biz.id, p: { id: s.id, name: s.name, level_id: s.level_id, active: true, online: s.online, service_ids: s.service_ids } }); await a.reload(); }, `${firstName(s.name)} знову в команді`)) set(false); };
  return <><Btn kind="sec" size="xs" style="margin:8px auto 0" onClick={() => set(true)}>{`Колишні, ${list.length}`}</Btn>{open && <Sheet title="Колишні майстри" sub="Їхні записи збереглися в календарі" onClose={() => set(false)}><div class="card b-list" style="padding:4px 16px">{list.map(s => <div class="b-line" key={s.id}><span class="grow t2">{s.name}</span><Btn kind="sec" size="xs" onClick={() => back(s)}>Повернути</Btn></div>)}</div></Sheet>}</>;
}

function Add({ a, onClose, onLink }) {
  const { cfg } = a, [name, setN] = useState(''), [level, setL] = useState(cfg.levels[Math.floor((cfg.levels.length - 1) / 2)]?.id || null), [how, setHow] = useState('none'), [made, setMade] = useState(null), [title, setTitle] = useState(''), nm = name.trim().replace(/\s+/g, ' '), ok = nm.length > 1;
  const desk = how === 'desk', app = how !== 'none', run = async () => {
    let id = made;
    try {
      if (desk) { const r = await rpc('invite_staff', { p_business_id: a.biz.id, p_name: nm, p_role: 'receptionist' }); await a.reload(); return onLink({ token: r.token, name: nm }); }
      if (!id) { id = (await rpc('save_staff', { p_business_id: a.biz.id, p: { name: nm, title: neat(title) || null, level_id: level, active: true, online: true, service_ids: cfg.services.filter(s => s.active && s.needs_staff).map(s => s.id) } })).id; setMade(id); }
      const inv = app && await rpc('invite_staff', { p_business_id: a.biz.id, p_name: nm, p_role: 'staff', p_level_id: level, p_resource_id: id });
      await a.reload(); if (inv) onLink({ id, token: inv.token, name: nm }); else { toast(`${firstName(nm)} у команді. Перевір послуги й графік`); onClose(); a.go('member', { id }); }
    } catch (e) { say(e); }
  };
  return <Sheet title="Додати в команду" onClose={onClose} footer={<Btn class="grow" disabled={!ok} onClick={run}>{app ? 'Створити запрошення' : 'Додати'}</Btn>}><div class="col g8">
    <Field label="Імʼя та прізвище" value={name} maxLength={80} disabled={!!made} placeholder="Як підписати в команді" onInput={setN} />
    {!desk && !made && <Post a={a} value={title} onInput={setTitle} />}
    {!desk && cfg.levels.length > 1 && <p class="sm dim" style="margin:8px 4px 0">Ціновий рівень, впливає на ціну</p>}
    {!desk && cfg.levels.length > 1 && (cfg.levels.length < 4 ? <div class="b-fit"><Segmented label="Рівень майстра" value={level} options={cfg.levels.map(l => [l.id, l.name])} onChange={setL} /></div> : <div class="b-chips" role="group" aria-label="Рівень майстра">{cfg.levels.map(l => <button type="button" class="chip" key={l.id} aria-pressed={l.id === level} onClick={() => setL(l.id)}>{l.name}</button>)}</div>)}
    <div class="card b-list" role="radiogroup" aria-label="Як додати" style="padding:4px 16px">{[['none', 'Майстер без входу', 'Його записи ведеш ти'], ['app', 'Майстер зі своїм входом', 'Бачитиме свій календар у телефоні'], ...(made ? [] : [['desk', 'Адміністратор', 'Веде записи всіх, сам не приймає']])].map(([v, t, s]) => <button type="button" role="radio" class="b-line" key={t} aria-checked={how === v} style="min-height:64px" onClick={() => setHow(v)}><Tick /><span class="grow"><span class="t2" style="display:block">{t}</span><span class="sm dim" style="display:block;margin-top:2px">{s}</span></span></button>)}</div>
  </div></Sheet>;
}

function InviteLink({ a, token, name, onClose }) {
  const url = inviteUrl(token);
  return <Sheet title="Запрошення готове" sub={`Надішли це посилання, ${firstName(name)} увійде зі свого телефона`} onClose={onClose} footer={<><Btn kind="sec" class="grow" icon="copy" onClick={() => copy(url, 'Посилання скопійовано')}>Копіювати</Btn><Btn class="grow" icon="share" onClick={() => share({ title: 'Запрошення в Hodynka', text: `${a.cfg.business.name} запрошує тебе в команду. Відкрий посилання, щоб бачити свої записи:`, url })}>Поділитися</Btn></>}><p class="b-code">{url}</p><p class="sm dim" style="padding:12px 4px 0;line-height:20px">Спрацює один раз протягом 7 днів. Більше його не покажемо: якщо загубиться, скасуй запрошення і створи нове.</p></Sheet>;
}

// ---------- посада ----------
const POSTS = { beauty: ['Стажер', 'Майстер', 'Топ-майстер', 'Стиліст'], medical: ['Лікар', 'Асистент', 'Медсестра', 'Масажист'], fitness: ['Тренер', 'Топ-тренер', 'Інструктор', 'Стажер'], education: ['Викладач', 'Репетитор', 'Куратор', 'Асистент'], auto: ['Майстер', 'Старший майстер', 'Механік', 'Стажер'], repair: ['Майстер', 'Старший майстер', 'Інженер', 'Стажер'], other: ['Стажер', 'Спеціаліст', 'Старший спеціаліст', 'Експерт'] };
/** Готові варіанти й своє слово. На ціну не впливає */
const Post = ({ a, value, onInput }) => <div><Field label="Посада, необовʼязково" value={value} maxLength={40} placeholder="Обери або впиши свою" onInput={onInput} /><div class="b-chips" role="group" aria-label="Готові посади" style="margin-top:8px">{(POSTS[a.cfg.business.sphere] || POSTS.other).map(x => <button type="button" class="chip" key={x} style={value.trim() === x ? undefined : 'background:var(--card)'} aria-pressed={value.trim() === x} onClick={() => onInput(value.trim() === x ? '' : x)}>{x}</button>)}</div></div>;
const neat = s => s.trim().replace(/\s+/g, ' ');

// ---------- картка майстра ----------
export const Member = withCfg('Майстер', ({ a, p }) => { const s = a.cfg.staff.find(x => x.id === p.id); return s ? <One key={s.id} a={a} s={s} /> : <Screen title="Майстер" back><Empty icon="user" title="Майстра не знайдено" /></Screen>; });
function One({ a, s }) {
  const { cfg } = a, m = useMaps(), t = tint(m.staffIndex(s.id)), me = cfg.me.resource_id === s.id, ed = a.isAdmin, cur = cfg.business.currency;
  const [v, up] = useAuto({ name: s.name, title: s.title || null, level_id: s.level_id, online: s.online, service_ids: s.service_ids }, async x => { await rpc('save_staff', { p_business_id: a.biz.id, p: { id: s.id, active: true, ...x } }); await a.reload(); });
  const acc = s.member, [ac, setAc] = useAuto({ all: !!acc?.can_see_all, sch: !!acc?.can_edit_schedule }, async x => { await rpc('set_member_access', { p_business_id: a.biz.id, p_user_id: acc.user_id, p_role: acc.role, p_can_see_all: x.all, p_can_edit_schedule: x.sch }); await a.reload(); });
  const [cal] = useCal(a, a.today), [name, setName] = useState(null), [title, setTitle] = useState(''), [sheet, setSheet] = useState(null), [link, setLink] = useState(null), [opt, setOpt] = useState({ all: false, sch: false });
  const n = new Set(visitSpans(cal, s.id, a.today, a.tz).map(x => x[2].visit_id)).size, list = cfg.services.filter(x => x.active && x.needs_staff), st = { ...s, ...v }, pend = !acc && (cfg.invites || []).find(i => i.resource_id ? i.resource_id === s.id : i.name === s.name), own = !!ownWeek(cfg, s.id), role = { owner: 'Власник бізнесу', admin: 'Керує всім бізнесом', receptionist: 'Веде записи всієї команди' }[acc?.role];
  const invite = async () => { try { if (pend) await rpc('revoke_invite', { p_invite_id: pend.id }).catch(e => { if (e.code !== 'INVITE_USED') throw e; }); const r = await rpc('invite_staff', { p_business_id: a.biz.id, p_name: v.name, p_role: 'staff', p_level_id: v.level_id, p_resource_id: s.id, p_can_see_all: opt.all, p_can_edit_schedule: opt.sch }); setSheet(null); setLink(r.token); a.reload(); } catch (e) { say(e); } };
  const future = async () => { setSheet({ k: 'drop', n: null }); try { const c = await rpc('app_calendar', { p_business_id: a.biz.id, p_from: a.today, p_to: addDays(a.today, 60) }); setSheet(x => x?.k === 'drop' ? { k: 'drop', list: c.visits.filter(x2 => x2.staff_ids?.includes(s.id) && x2.local_start > a.now && ['confirmed', 'cancel_requested'].includes(x2.status)) } : x); } catch { setSheet(x => x?.k === 'drop' ? { k: 'drop', list: null, fail: true } : x); } };
  const drop = async () => { if (await attempt(async () => { await rpc('save_staff', { p_business_id: a.biz.id, p: { id: s.id, name: v.name, level_id: v.level_id, online: v.online, service_ids: v.service_ids, active: false } }); if (acc && acc.role !== 'owner' && ed) await rpc('remove_member', { p_business_id: a.biz.id, p_user_id: acc.user_id }); await a.reload(); }, 'Прибрано з команди')) a.back(); };
  const revoke = async () => { if (await attempt(async () => { await rpc('remove_member', { p_business_id: a.biz.id, p_user_id: acc.user_id }); await a.reload(); }, 'Доступ забрано')) setSheet(null); };
  const chips = cfg.levels.length > 3, edit = () => { setTitle(v.title || ''); setName(v.name); };
  return <Screen back title="Майстер" right={ed && <Round icon="edit" s={20} label="Змінити імʼя й посаду" onClick={edit} />}>
    <div class="row g12" style="justify-content:space-between"><div class="grow"><h1 class="h1" style="overflow-wrap:anywhere">{v.name}</h1>{v.title ? <p class="t2" style="margin-top:4px;overflow-wrap:anywhere">{v.title}</p> : ed && s.active && <button type="button" class="b-lnk" style="text-align:left;padding:0" onClick={edit}>Додати посаду</button>}<p class="dim" style="margin-top:4px">{!s.active ? 'Вже не в команді' : cal ? n ? `Сьогодні ${cnt(n, 'запис', 'записи', 'записів')}` : 'Сьогодні без записів' : '\u00a0'}</p></div>{s.active && (ed || me) ? <FacePick a={a} s={s} size={88} /> : <Avatar name={v.name} s={88} bg={t[0]} fg={t[1]} photo={s.photo} />}</div>
    {cfg.levels.length > 0 && ed && <Sec right="Впливає на ціну">Ціновий рівень</Sec>}
    {cfg.levels.length > 0 && (ed ? <div class="b-fit">{chips ? <div class="b-chips" role="group" aria-label="Рівень майстра">{cfg.levels.map(l => <button type="button" class="chip" key={l.id} aria-pressed={l.id === v.level_id} onClick={() => up({ level_id: l.id })}>{l.name}</button>)}</div> : <div class="seg lem" role="group" aria-label="Рівень майстра" style="background:var(--card);padding:4px">{m.levels[v.level_id] && <i style={{ top: 4, bottom: 4, left: 4, width: `calc((100% - 8px)/${cfg.levels.length})`, transform: `translateX(${cfg.levels.findIndex(l => l.id === v.level_id) * 100}%)` }} />}{cfg.levels.map(l => <button type="button" class="cut" style="height:48px" key={l.id} aria-pressed={l.id === v.level_id} onClick={() => up({ level_id: l.id })}>{l.name}</button>)}</div>}</div> : m.levels[v.level_id] && <span class="b-tag" style="margin-top:16px;background:var(--lem);color:var(--ti)">{m.levels[v.level_id].name}</span>)}
    <Sec right={list.length > 0 && `${list.filter(x => v.service_ids.includes(x.id)).length} з ${list.length}`}>Послуги</Sec>
    <div class="card" style="padding:8px 16px">{list.map(x => { const on = v.service_ids.includes(x.id), T = ed ? 'button' : 'div', pr = priceOf(x, st), mine = x.staff[s.id]?.price != null; return <T type={ed ? 'button' : undefined} class="b-line" key={x.id} aria-pressed={ed ? on : undefined} onClick={ed ? () => up({ service_ids: on ? v.service_ids.filter(y => y !== x.id) : [...v.service_ids, x.id] }) : undefined}>{ed && <Tick />}<span class={cx('grow t2', !on && 'dim')} style="font-weight:500">{x.name}{on && mine && <span class="sm dim" style="display:block">Своя ціна</span>}</span>{on ? <span class="t2 in" key={pr} style="white-space:nowrap">{money(pr, cur)}</span> : <span class="dim" style="white-space:nowrap;font-weight:500">Не виконує</span>}</T>; })}{!list.length && <p class="sm dim" style="padding:12px 0">Послуг ще немає</p>}</div>
    {ed && <div class="card" style="margin-top:8px;padding:4px 16px"><Switch label="Онлайн-запис" sub={v.online ? 'Клієнти можуть обрати цього майстра' : 'Записати можна лише вручну'} checked={v.online} onChange={x => up({ online: x })} /></div>}
    <Sec>Час</Sec><div class="card b-list" style="padding:4px 16px"><Go icon="calendar" label="Графік" sub={own ? 'Свій графік' : 'Як у бізнесу'} onClick={() => a.go('schedule', { resource_id: s.id })} />{(a.isDesk || (me && cfg.me.can_edit_schedule)) && <Go icon="sun" label="Відпустка або вихідний" sub={offNow(cal, s.id) || 'Закрити час для запису'} onClick={() => a.go('timeoff', { resource_id: s.id })} />}</div>
    {ed && <><Sec>Доступ</Sec>{acc ? role ? <div class="card row g12"><span class="av" style="width:44px;height:44px;background:var(--lem)"><Icon n="user" s={20} /></span><span class="grow"><span class="t2" style="display:block">{role}</span><span class="sm dim" style="display:block;margin-top:2px">Має вхід у застосунок</span></span></div>
      : <div class="card" style="padding:4px 16px"><Switch label="Бачить лише свої записи" checked={!ac.all} onChange={x => setAc({ all: !x })} /><Switch label="Може змінювати свій графік" checked={ac.sch} onChange={x => setAc({ sch: x })} /></div>
      : <button type="button" class="press row g12" style="width:100%;min-height:80px;padding:12px 16px;border-radius:28px;background:var(--lil2);color:var(--ink)" onClick={() => setSheet({ k: 'invite' })}><span class="av" style="width:48px;height:48px;background:var(--vio);color:var(--viot)"><Icon n="link" /></span><span class="grow"><span class="t2" style="display:block">{pend ? 'Надіслати нове запрошення' : 'Запросити у застосунок'}</span><span class="sm dim" style="display:block;margin-top:2px">{pend ? `Попереднє діє до ${dm(local(pend.expires_at, a.tz))}` : `${firstName(v.name)} увійде зі свого телефона`}</span></span></button>}
      {!acc && s.active && !cfg.me.resource_id && <Btn kind="sec" style="width:100%;margin-top:8px" icon="user" onClick={() => attempt(async () => { await rpc('save_staff', { p_business_id: a.biz.id, p: { id: s.id, me: true } }); await a.loadMe(); await a.reload(); }, 'Тепер це ти')}>Це я</Btn>}
      {s.active && <div class="col g8" style="margin-top:16px">{acc && acc.role !== 'owner' && !me && <Btn kind="card" class="red" onClick={() => setSheet({ k: 'access' })}>Забрати доступ</Btn>}{acc?.role !== 'owner' && <Btn kind="card" class="red" icon="trash" onClick={future}>Прибрати з команди</Btn>}{acc?.role === 'owner' && <p class="sm dim" style="padding:0 16px">Не приймаєш клієнтів? Вимкни онлайн-запис вище.</p>}</div>}</>}
    {name !== null && <Sheet title="Імʼя й посада" sub="Так їх бачать клієнти" onClose={() => setName(null)} footer={<Btn class="grow" disabled={name.trim().length < 2} onClick={() => { up({ name: neat(name), title: neat(title) || null }); setName(null); }}>Готово</Btn>}><div class="col g8"><Field label="Імʼя та прізвище" value={name} maxLength={80} onInput={setName} /><Post a={a} value={title} onInput={setTitle} /></div></Sheet>}
    {sheet?.k === 'invite' && <Sheet title={`Запросити, ${firstName(v.name)}`} sub="Що буде видно після входу. Це можна змінити будь-коли" onClose={() => setSheet(null)} footer={<Btn class="grow" onClick={invite}>Створити посилання</Btn>}><div class="card" style="padding:4px 16px"><Switch label="Бачить лише свої записи" checked={!opt.all} onChange={x => setOpt({ ...opt, all: !x })} /><Switch label="Може змінювати свій графік" checked={opt.sch} onChange={x => setOpt({ ...opt, sch: x })} /></div>{pend && <p class="sm dim" style="padding:12px 4px 0">Попереднє посилання перестане працювати.</p>}</Sheet>}
    {link && <InviteLink a={a} token={link} name={v.name} onClose={() => setLink(null)} />}
    {sheet?.k === 'access' && <Confirm title="Забрати доступ?" text={`${v.name} більше не зайде в застосунок цього бізнесу. Записи й графік залишаться.`} yes="Забрати" onYes={revoke} onClose={() => setSheet(null)} />}
    {sheet?.k === 'drop' && <Confirm title="Прибрати з команди?" yes="Прибрати" onYes={drop} onClose={() => setSheet(null)}>{sheet.list ? sheet.list.length ? <><p class="b-note">{`Попереду ${cnt(sheet.list.length, 'запис', 'записи', 'записів')} до ${s.member ? 'цього майстра' : v.name}. Вони залишаться в календарі, тож спершу краще їх перенести.`}</p><Btn kind="card" style="width:100%;margin-top:8px" icon="sun" onClick={() => a.go('timeoff', { resource_id: s.id, from: a.today, to: lastOf(sheet.list) })}>Спершу перенести записи</Btn></> : <p style="line-height:24px">Майбутніх записів немає. Клієнти більше не зможуть обрати цього майстра, а історія залишиться.</p> : sheet.fail ? <p style="line-height:24px">Не вдалося перевірити майбутні записи. Якщо вони є, залишаться в календарі.</p> : <Skeleton h={64} n={1} />}{acc && <p class="sm dim" style="padding:12px 4px 0">Вхід у застосунок теж закриємо.</p>}</Confirm>}
  </Screen>;
}
const lastOf = l => l.map(v => v.local_start.slice(0, 10)).sort().pop();
const offNow = (cal, id) => { const b = (cal?.blocks || []).find(x => x.resource_id === id && x.kind !== 'booking'); return b && `${b.reason || 'Не працює'}: ${offText(b)}`; };
