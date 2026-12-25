import { useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { BizTabs, Screen } from '../frame.jsx';
import { Btn, Empty, Field, Icon, Round, Segmented, Sheet, cx, tint, toast } from '../../shared/ui.jsx';
import { cnt, dur, initials, money } from '../../shared/dates.js';
import { AddBtn, Confirm, DurChips, DurSheet, Go, LEVEL, Price, Sec, Switch, Tick, attempt, badge, digits, durOf, priceOf, priceRange, rpc, say, useGuard, withCfg } from './lib.jsx';

const rentText = s => s.min_duration_min ? (s.min_duration_min === s.max_duration_min ? dur(s.min_duration_min) : s.min_duration_min % 60 || s.max_duration_min % 60 ? `${dur(s.min_duration_min)} – ${dur(s.max_duration_min)}` : `${s.min_duration_min / 60}–${s.max_duration_min / 60} год`) : dur(s.duration_min);
const hasLevels = s => Object.values(s.levels).some(l => l.price != null || l.duration_min != null);

function Card({ s, a, open, toggle }) {
  const { cfg } = a, m = useMaps(), cur = cfg.business.currency, team = cfg.staff.filter(x => x.active && s.staff[x.id]), rooms = cfg.rooms.filter(r => r.active && s.room_ids.includes(r.id)), own = team.filter(x => s.staff[x.id].price != null);
  const pause = s.buffer_after_min, base = s.min_duration_min || s.duration_min;
  return <article class="card" style="padding:0;position:relative">
    <button type="button" class="row g8" aria-expanded={open} onClick={toggle} style={{ width: '100%', minHeight: 72, padding: open && a.isAdmin ? '12px 100px 12px 16px' : '12px 16px', borderRadius: 28 }}>
      <span class="grow"><span class={open ? 't1' : 't2'} style="display:block;overflow-wrap:anywhere">{s.name}</span>{!open && <span class="sm dim" style="display:block;margin-top:2px">{rentText(s)}{!s.online && ', лише через тебе'}</span>}</span>
      {!open && <span class="t2" style="font-weight:500;white-space:nowrap">{priceRange(s, cfg)}</span>}
      <span class="b-chev" style={open ? 'position:absolute;right:16px;top:24px' : ''}><Icon n="down" s={20} /></span>
    </button>
    {open && a.isAdmin && <span style="position:absolute;top:12px;right:44px"><Round icon="edit" s={20} label={`Змінити послугу ${s.name}`} style="background:none" onClick={() => a.go('service', { id: s.id })} /></span>}
    {open && <div class="in" style="padding:0 16px 16px">
      <div style={{ display: 'grid', gridTemplateColumns: pause ? `minmax(0,1fr) ${Math.round(Math.min(45, Math.max(20, pause / (pause + base) * 100)))}%` : '1fr', columnGap: 4, rowGap: 6 }}>
        <div class="row g8 t2" style="height:44px;border-radius:999px;background:var(--mut);padding:0 14px"><Icon n="clock" s={20} /><span class="cut">{rentText(s)}</span></div>{pause > 0 && <div class="b-hatch" style="height:44px;border-radius:999px" />}
        <div class="xs dim" style="padding-left:14px">{s.min_duration_min ? 'Скільки можна орендувати' : 'Тривалість'}</div>{pause > 0 && <div class="xs dim" style="text-align:right;white-space:nowrap">Пауза {dur(pause)}</div>}
      </div>
      <div style={{ marginTop: 16, display: 'grid', gap: 8, gridTemplateColumns: hasLevels(s) && s.needs_staff ? `repeat(${[1, 2, 4].includes(cfg.levels.length) ? Math.min(2, cfg.levels.length) : 3},minmax(0,1fr))` : '1fr' }}>{hasLevels(s) && s.needs_staff ? cfg.levels.map((l, i) => { const t = LEVEL[i % LEVEL.length], x = s.levels[l.id] || {}, d = x.duration_min; return <div class="b-tile" key={l.id} style={{ background: t[0], color: t[1] }}><div class="xs cut" style={{ color: t[2] }}>{l.name}</div><Price n={x.price ?? s.price} c={cur} />{d != null && d !== s.duration_min && <div class="xs" style={{ color: t[2], marginTop: 4 }}>{dur(d)}</div>}</div>; }) : <div class="b-tile" style="background:var(--blu);color:var(--ti)"><div class="xs" style="color:var(--ti2)">{s.per_hour ? 'Ціна за годину' : 'Ціна'}</div><Price n={s.price} c={cur} /></div>}</div>
      <div class="col g8" style="margin-top:16px">
        {s.needs_staff && <div class="row g12" style="justify-content:space-between;min-height:36px"><span class="sm dim">Виконують</span>{team.length ? <span class="row g8" style="flex-wrap:wrap;justify-content:flex-end">{team.map(x => { const t = tint(m.staffIndex(x.id)); return <span class="av" role="img" aria-label={x.name} title={x.name} key={x.id} style={{ width: 36, height: 36, background: t[0], color: t[1], fontSize: 12, fontWeight: 700 }}>{initials(x.name)}</span>; })}</span> : <span class="sm" style="color:var(--red);text-align:right">Ще нікого не обрано</span>}</div>}
        {rooms.length > 0 && <div class="row g12" style="justify-content:space-between;min-height:36px"><span class="sm dim">{s.needs_staff ? 'Кабінети' : 'Зал'}</span><span class="row g8" style="flex-wrap:wrap;justify-content:flex-end">{rooms.length > 1 || /\d/.test(rooms[0].name) ? rooms.map(r => <span class="av" role="img" aria-label={r.name} title={r.name} key={r.id} style="min-width:36px;height:36px;padding:0 6px;background:var(--mut);color:var(--ink);font-size:14px">{badge(r.name)}</span>) : <span class="sm">{rooms[0].name}</span>}</span></div>}
        {own.length > 0 && <div class="sm dim">Своя ціна: {own.map(x => `${x.name.split(' ')[0]} ${money(s.staff[x.id].price, cur)}`).join(', ')}</div>}
        {!s.online && <div class="sm dim">Онлайн не записатися, лише через тебе</div>}
      </div>
    </div>}
  </article>;
}

export const Services = withCfg('Послуги', ({ a }) => {
  const live = a.cfg.services.filter(s => s.active), old = a.cfg.services.filter(s => !s.active), [open, set] = useState(live[0]?.id), [arc, setArc] = useState(false);
  const restore = async s => { if (await attempt(async () => { await rpc('save_service', { p_business_id: a.biz.id, p: { ...s, active: true } }); await a.reload(); }, 'Послугу повернуто')) setArc(false); };
  return <Screen title="Послуги" nav class="b-scr" right={a.isAdmin && <AddBtn aria-label="Додати послугу" onClick={() => a.go('service')} />}><BizTabs />
    <div class="col g8">{live.map(s => <Card key={s.id} s={s} a={a} open={open === s.id} toggle={() => set(open === s.id ? null : s.id)} />)}
      {!live.length && <Empty icon="scissors" title="Послуг ще немає" text={a.isAdmin ? 'Додай першу, і клієнти зможуть записатися самі' : 'Їх додає власник бізнесу'}>{a.isAdmin && <Btn icon="plus" onClick={() => a.go('service')}>Додати послугу</Btn>}</Empty>}</div>
    {a.isAdmin && old.length > 0 && <Btn kind="sec" size="xs" style="margin:16px auto 0" onClick={() => setArc(true)}>{`В архіві ${cnt(old.length, 'послуга', 'послуги', 'послуг')}`}</Btn>}
    <div class="card b-list" style="margin-top:16px;padding:4px 16px"><Go icon="link" tone="var(--lil2)" label="Посилання для запису" sub="QR-код і кнопка для сайту" onClick={() => a.go('share')} />{a.isAdmin && a.cfg.business.works && <Go icon="image" tone="var(--lil2)" label="Вигляд сторінки" sub="Логотип і обкладинка" onClick={() => a.go('look')} />}{a.isAdmin && a.cfg.business.works && <Go icon="grid" tone="var(--lil2)" label="Портфоліо" sub={a.cfg.business.works?.length ? cnt(a.cfg.business.works.length, 'фото', 'фото', 'фото') : 'Покажи свої роботи клієнтам'} onClick={() => a.go('works')} />}<Go icon="settings" label="Налаштування" sub={a.isAdmin ? 'Назва, адреса, вхід, тема' : 'Вхід, тема'} onClick={() => a.go('settings')} /></div>
    {arc && <Sheet title="Архів послуг" sub="Клієнти їх не бачать" onClose={() => setArc(false)}><div class="card b-list" style="padding:4px 16px">{old.map(s => <div class="b-line" key={s.id}><span class="grow t2">{s.name}</span><Btn kind="sec" size="xs" onClick={() => restore(s)}>Повернути</Btn></div>)}</div></Sheet>}
  </Screen>;
}, { nav: true });

// ---------- рівні ----------
function Levels({ a, onClose, onDone }) {
  const [rows, set] = useState(a.cfg.levels.length ? a.cfg.levels.map(l => ({ ...l })) : [{ name: '' }]), [err, setErr] = useState(false), was = Object.fromEntries(a.cfg.levels.map(l => [l.id, l.name]));
  const used = id => a.cfg.staff.filter(s => s.active && s.level_id === id).length;
  const save = async () => {
    if (rows.some(r => !r.name.trim())) return setErr(true);
    try {
      for (const l of a.cfg.levels) if (!rows.some(r => r.id === l.id)) await rpc('delete_level', { p_id: l.id });
      for (const r of rows) if (!r.id || was[r.id] !== r.name.trim()) await rpc('save_level', { p_business_id: a.biz.id, p: { ...(r.id && { id: r.id }), name: r.name.trim() } });
      await a.reload(); onDone?.(); onClose(true);
    } catch (e) { say(e); await a.reload(); }
  };
  return <Sheet title="Рівні майстрів" sub="Для кожного рівня можна поставити свою ціну" onClose={onClose} footer={<Btn class="grow" onClick={save}>Зберегти рівні</Btn>}><div class="col g8">{rows.map((r, i) => <div class="row g8" key={r.id || 'n' + i} style="align-items:flex-start"><div class="grow"><Field label={`Рівень ${i + 1}`} value={r.name} maxLength={40} placeholder="Наприклад, Топ-майстер" error={err && !r.name.trim() && 'Впиши назву'} onInput={v => set(rows.map((x, j) => j === i ? { ...x, name: v } : x))} /></div><Round icon="trash" s={20} label={`Видалити рівень ${r.name}`} style="margin-top:6px" onClick={() => { const n = r.id && used(r.id); if (n) return toast(`Цей рівень має ${cnt(n, 'майстер', 'майстри', 'майстрів')}. Спершу зміни рівень у команді`); set(rows.filter((_, j) => j !== i)); }} /></div>)}<Btn kind="sec" size="s" icon="plus" onClick={() => set([...rows, { name: '' }])}>Додати рівень</Btn></div></Sheet>;
}

// ---------- форма послуги ----------
const S = v => v == null ? '' : String(v), N = v => v === '' || v == null ? null : +v;
const start = (s, cfg) => { const l = {}, w = {}; for (const [k, x] of Object.entries(s?.levels || {})) l[k] = { price: S(x.price), duration_min: x.duration_min ?? null }; if (s) for (const [k, x] of Object.entries(s.staff)) w[k] = { price: S(x.price), duration_min: x.duration_min ?? null }; else cfg.staff.filter(x => x.active).forEach(x => { w[x.id] = { price: '', duration_min: null }; });
  const rent = s ? !s.needs_staff : cfg.business.sphere === 'rooms';
  return { name: s?.name || '', rent, price: s ? S(s.price) : '', per_hour: s ? s.per_hour : rent, duration_min: s?.duration_min || 60, buffer_after_min: s ? s.buffer_after_min : rent ? 15 : 10, step_min: s?.step_min || 30, min: s?.min_duration_min || 60, max: s?.max_duration_min || 240, dstep: s?.duration_step_min || 60, byLevel: s ? hasLevels(s) : false, levels: l, staff: w, room_ids: s?.room_ids || [], online: s ? s.online : true }; };
const Num = ({ value, onInput, label, bad, ph, unit }) => <label class={cx('b-num', bad && 'bad')}><input inputMode="numeric" aria-label={label} value={value} placeholder={ph} onInput={e => { e.currentTarget.value = digits(e.currentTarget.value); onInput(e.currentTarget.value); }} /><span aria-hidden="true" class="dim">{unit}</span></label>;

const Form = withCfg('Послуга', ({ a, p }) => {
  const { cfg } = a, m = useMaps(), src = p.id && cfg.services.find(s => s.id === p.id), cur = cfg.business.currency, unit = money(0, cur).slice(-1) === 'ł' ? 'zł' : money(0, cur).slice(-1);
  const [init] = useState(() => start(src, cfg)), [f, setF] = useState(init), [tried, setTried] = useState(false), [levels, setLevels] = useState(false), [arch, setArch] = useState(false), [one, setOne] = useState(null), [ld, setLd] = useState(null), [saved, setSaved] = useState(false);
  const up = x => setF(o => ({ ...o, ...x })), dirty = !saved && JSON.stringify(f) !== JSON.stringify(init), [leave, guard] = useGuard(dirty);
  const team = cfg.staff.filter(s => s.active), rooms = cfg.rooms.filter(r => r.active), isPart = id => cfg.rooms.some(r => r.child_ids.includes(id));
  if (p.id && !src) return <Screen title="Послуга" back><Empty icon="scissors" title="Послугу не знайдено" text="Можливо, її щойно видалили" /></Screen>;
  const E = {
    name: !f.name.trim() && 'Впиши назву, яку побачать клієнти', price: f.price === '' && 'Впиши ціну. Якщо безкоштовно, постав 0',
    staff: !f.rent && team.length > 0 && !team.some(s => f.staff[s.id]) && 'Обери, хто виконує послугу', rooms: f.rent && !f.room_ids.some(id => m.rooms[id]?.active) && 'Для оренди обери зал',
    max: f.rent && f.max < f.min && 'Найдовша оренда коротша за найменшу',
  }, bad = k => tried && E[k];
  const eff = { price: N(f.price) ?? 0, duration_min: f.duration_min, levels: f.byLevel ? Object.fromEntries(Object.entries(f.levels).map(([k, x]) => [k, { price: N(x.price), duration_min: x.duration_min }])) : {}, staff: Object.fromEntries(Object.entries(f.staff).map(([k, x]) => [k, { price: N(x.price), duration_min: x.duration_min }])) };
  const save = async () => {
    setTried(true); const k = Object.keys(E).find(x => E[x]);
    if (k) { requestAnimationFrame(() => document.querySelector(`[data-k=${k}]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); return toast(E[k]); }
    const body = { ...(src && { id: src.id }), name: f.name.trim(), active: true, online: f.online, price: eff.price, per_hour: f.rent && f.per_hour, duration_min: f.rent ? f.min : f.duration_min, buffer_after_min: f.buffer_after_min, step_min: f.step_min, min_duration_min: f.rent ? f.min : null, max_duration_min: f.rent ? f.max : null, ...(f.rent && { duration_step_min: f.dstep }), needs_staff: !f.rent, levels: f.rent ? {} : Object.fromEntries(Object.entries(eff.levels).filter(([id, x]) => m.levels[id] && (x.price != null || x.duration_min != null))), staff: f.rent ? {} : eff.staff, room_ids: f.room_ids.filter(id => m.rooms[id]?.active) };
    if (await attempt(async () => { await rpc('save_service', { p_business_id: a.biz.id, p: body }); await a.reload(); }, src ? 'Збережено' : 'Послугу додано')) { setSaved(true); a.back(); }
  };
  const archive = async () => { if (await attempt(async () => { await rpc('delete_service', { p_id: src.id }); await a.reload(); }, 'Послуга в архіві')) { setSaved(true); a.back(); } };
  const st = one && m.staff[one], quick = f.rent ? [30, 60, 120, 180, 240] : [30, 45, 60, 90, 120];
  return <Screen title={src ? src.name : 'Нова послуга'} back={leave} class="b-scr1" bar={<Btn style="width:100%" onClick={save}>{src ? 'Зберегти' : 'Додати послугу'}</Btn>}>
    <div data-k="name"><Field label="Назва" value={f.name} maxLength={80} placeholder="Як її побачать клієнти" error={bad('name')} onInput={v => up({ name: v })} /></div>
    <div class="b-fit" style="margin-top:8px"><Segmented label="Тип послуги" value={f.rent} options={[[false, 'З майстром'], [true, 'Оренда без майстра']]} onChange={v => up({ rent: v, ...(!src && { per_hour: v, buffer_after_min: v ? 15 : 10 }) })} /></div>
    {f.rent ? <><Sec>Скільки можна орендувати</Sec><div class="card col g12" data-k="max"><span class="sm dim">Найменше</span><DurChips label="Найменша оренда" value={f.min} quick={quick} max={24} onChange={v => up({ min: v, max: Math.max(v, f.max) })} /><span class="sm dim" style="margin-top:4px">Найбільше</span><DurChips label="Найдовша оренда" value={f.max} quick={quick} max={24} onChange={v => up({ max: v })} />{bad('max') && <div class="bad-t" style="padding:0">{E.max}</div>}{f.max > f.min && <><span class="sm dim" style="margin-top:4px">Клієнт додає час по</span><div class="b-chips mut" role="group" aria-label="Крок тривалості">{[...new Set([30, 60, f.dstep])].sort((x, y) => x - y).map(x => <button type="button" class="chip" key={x} aria-pressed={f.dstep === x} onClick={() => up({ dstep: x })}>{dur(x)}</button>)}</div></>}</div></>
      : <><Sec>Тривалість</Sec><div class="card"><DurChips label="Тривалість" value={f.duration_min} quick={quick} onChange={v => up({ duration_min: v })} /></div></>}
    <Sec>{f.rent ? 'Прибирання після' : 'Пауза після'}</Sec><div class="card"><DurChips label={f.rent ? 'Прибирання після' : 'Пауза після'} value={f.buffer_after_min} zero max={4} quick={f.rent ? [0, 10, 15, 30, 60] : [0, 5, 10, 15, 30]} onChange={v => up({ buffer_after_min: v })} /><p class="sm dim" style="margin-top:12px">{f.buffer_after_min ? `Наступний клієнт зможе записатися через ${dur((f.rent ? f.min : f.duration_min) + f.buffer_after_min)} від початку` : 'Записи можуть іти один за одним'}</p></div>
    <Sec>Ціна</Sec>
    <div data-k="price"><Field label={f.rent && f.per_hour ? `За годину, ${unit}` : `${f.byLevel && !f.rent ? 'Звичайна ціна' : 'Ціна'}, ${unit}`} inputMode="numeric" value={f.price} placeholder="0" error={bad('price')} onInput={v => up({ price: digits(v) })} /></div>
    <div class="card b-list" style="margin-top:8px;padding:4px 16px">{f.rent ? <Switch label="Ціна за годину" sub={f.per_hour ? 'Більше годин, більша сума' : 'Одна сума за всю оренду'} checked={f.per_hour} onChange={v => up({ per_hour: v })} /> : <Switch label="Різна ціна за рівнем" checked={f.byLevel} onChange={v => { up({ byLevel: v }); if (v && !cfg.levels.length) setLevels(true); }} />}
      {!f.rent && f.byLevel && <>{cfg.levels.map(l => { const x = f.levels[l.id] || { price: '', duration_min: null }, put = y => up({ levels: { ...f.levels, [l.id]: { ...x, ...y } } }); return <div class="b-line" key={l.id}><span class="grow"><span class="t2" style="display:block;font-weight:500">{l.name}</span><button type="button" class="b-lnk" style="display:block;padding:0;min-width:60px;margin-bottom:-8px;text-align:left;font-weight:500" onClick={() => setLd(l.id)}>{dur(x.duration_min ?? f.duration_min)}</button></span><Num label={`Ціна, ${l.name}`} value={x.price} ph={f.price || '0'} unit={unit} onInput={v => put({ price: v })} /></div>; })}<button type="button" class="b-line" onClick={() => setLevels(true)}><Icon n="edit" s={20} /><span class="grow t2">{cfg.levels.length ? 'Змінити рівні' : 'Додати рівні'}</span></button></>}</div>
    {!f.rent && <><Sec right={team.length > 0 && `${team.filter(s => f.staff[s.id]).length} з ${team.length}`}>Хто виконує</Sec><div class="card b-list" data-k="staff" style="padding:4px 16px">{team.map(s => { const on = !!f.staff[s.id], pr = priceOf(eff, s); return <div class="row g8" key={s.id}><button type="button" class="b-line grow" aria-pressed={on} onClick={() => { const w = { ...f.staff }; if (on) delete w[s.id]; else w[s.id] = init.staff[s.id] || { price: '', duration_min: null }; up({ staff: w }); }}><Tick /><span class={cx('grow', !on && 'dim')}><span class="t2" style="display:block;font-weight:500">{s.name}</span>{m.levels[s.level_id] && <span class="sm dim" style="display:block">{m.levels[s.level_id].name}</span>}</span></button>{on && f.price !== '' && <button type="button" class="b-lnk" aria-label={`Своя ціна для ${s.name}: ${money(pr, cur)}`} style={f.staff[s.id].price === '' && !f.staff[s.id].duration_min ? 'text-decoration-style:dotted;font-weight:500' : ''} onClick={() => setOne(s.id)}>{money(pr, cur)}</button>}</div>; })}{!team.length && <Go icon="user" label="У команді ще нікого" sub="Спершу додай майстра" onClick={() => a.go('team')} />}</div>{bad('staff') ? <div class="bad-t">{E.staff}</div> : team.length > 0 && f.price !== '' && <p class="sm dim" style="padding:8px 16px 0">Натисни на ціну, щоб поставити майстру свою</p>}</>}
    <Sec>{f.rent ? 'Який зал' : 'Де'}</Sec><div class="card" data-k="rooms">{rooms.length ? <><div class="b-chips mut" role="group" aria-label="Кабінети">{rooms.map(r => <button type="button" class="chip" key={r.id} style="max-width:100%" aria-pressed={f.room_ids.includes(r.id)} onClick={() => up({ room_ids: f.room_ids.includes(r.id) ? f.room_ids.filter(x => x !== r.id) : [...f.room_ids, r.id] })}><span class="cut">{isPart(r.id) ? `${cfg.rooms.find(x => x.child_ids.includes(r.id)).name}: ${r.name}` : r.name}</span></button>)}</div><p class="sm dim" style="margin-top:12px">{f.rent ? 'Клієнт обере один із позначених' : f.room_ids.length ? 'Запис займе один із позначених кабінетів' : 'Не обовʼязково. Без кабінету стежимо лише за часом майстра'}</p></> : <Go icon="door" label="Залів ще немає" sub={f.rent ? 'Спершу додай зал' : 'Не обовʼязково'} onClick={() => a.go('room')} />}</div>{bad('rooms') && <div class="bad-t">{E.rooms}</div>}
    <Sec>Онлайн-запис</Sec><div class="card" style="padding:4px 16px"><Switch label="Клієнти записуються самі" sub={f.online ? null : 'Послугу бачиш лише ти й команда'} checked={f.online} onChange={v => up({ online: v })} />{f.online && <div style="padding:4px 0 12px"><p class="sm dim" style="margin-bottom:8px">Пропонувати час кожні</p><div class="b-chips mut" role="group" aria-label="Крок часу">{[...new Set([10, 15, 30, 60, f.step_min])].sort((x, y) => x - y).map(x => <button type="button" class="chip" key={x} aria-pressed={f.step_min === x} onClick={() => up({ step_min: x })}>{dur(x)}</button>)}</div></div>}</div>
    {src?.active && <Btn kind="card" class="red" icon="trash" style="width:100%;margin-top:24px" onClick={() => setArch(true)}>Прибрати в архів</Btn>}
    {guard}
    {levels && <Levels a={a} onClose={ok => { setLevels(false); if (ok !== true && !cfg.levels.length) up({ byLevel: false }); }} onDone={() => up({ byLevel: true })} />}
    {ld && <DurSheet title={m.levels[ld]?.name} value={f.levels[ld]?.duration_min ?? f.duration_min} onClose={() => setLd(null)} onPick={v => up({ levels: { ...f.levels, [ld]: { price: '', ...f.levels[ld], duration_min: v === f.duration_min ? null : v } } })} />}
    {st && <Own s={st} x={f.staff[one]} def={{ ...eff, staff: {} }} unit={unit} onClose={() => setOne(null)} onSave={x => { up({ staff: { ...f.staff, [one]: x } }); setOne(null); }} />}
    {arch && <Confirm title="Прибрати послугу?" text="Клієнти більше не зможуть її обрати. Уже створені записи залишаться, а послугу можна повернути з архіву." yes="Прибрати" onYes={archive} onClose={() => setArch(false)} />}
  </Screen>;
}, { can: a => a.isAdmin });

function Own({ s, x, def, unit, onSave, onClose }) {
  const [v, set] = useState(x.price), [d, setD] = useState(x.duration_min), [pick, setPick] = useState(false), dd = durOf(def, s);
  return <><Sheet title={s.name} sub="Своя ціна й тривалість для цієї послуги" onClose={onClose} footer={<><Btn kind="sec" class="grow" onClick={() => onSave({ price: '', duration_min: null })}>Як за рівнем</Btn><Btn class="grow" onClick={() => onSave({ price: v, duration_min: d })}>Готово</Btn></>}><Field label={`Ціна, ${unit}`} inputMode="numeric" value={v} placeholder={String(priceOf(def, s))} onInput={z => set(digits(z))} /><div class="card" style="margin-top:8px;padding:4px 16px"><button type="button" class="b-line" onClick={() => setPick(true)}><Icon n="clock" s={20} /><span class="grow t2" style="font-weight:500">Тривалість</span><span class="t2">{dur(d ?? dd)}</span><Icon n="next" s={18} /></button></div></Sheet>{pick && <DurSheet title="Тривалість" value={d ?? dd} onPick={z => setD(z === dd ? null : z)} onClose={() => setPick(false)} />}</>;
}
export const Service = Form;
