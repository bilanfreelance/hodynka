import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { BizTabs, Screen } from '../frame.jsx';
import { Face, Btn, Empty, Field, Icon, Round, Segmented, Sheet, Spin, cx, tint, toast } from '../../shared/ui.jsx';
import { cnt, dur, hm, initials, money } from '../../shared/dates.js';
import { Step } from '../stay/kit.jsx'; import { files } from '../../shared/api.js'; import { photoUrl, shrink, thumbUrl } from '../../shared/photo.jsx'; import { fresh, oops, useLive, usePick, AddBtn, Confirm, DurChips, DurSheet, Go, LEVEL, Price, Sec, Switch, Tick, attempt, badge, digits, durOf, priceOf, priceRange, rpc, say, useGuard, withCfg } from './lib.jsx';
import { objectsOf } from '../stay/tidy.js';

const rentText = s => s.min_duration_min ? (s.min_duration_min === s.max_duration_min ? dur(s.min_duration_min) : s.min_duration_min % 60 || s.max_duration_min % 60 ? `від ${dur(s.min_duration_min)} до ${dur(s.max_duration_min)}` : `${s.min_duration_min / 60}–${s.max_duration_min / 60} год`) : dur(s.duration_min);
/** Тривалість для кольорової мітки: [число, одиниця] */
const tag = s => { const a = s.min_duration_min || s.duration_min, b = s.max_duration_min || a; return b > a ? a % 60 || b % 60 ? [hm(a).replace(/^0/, '') + '+', 'год'] : [`${a / 60}–${b / 60}`, 'год'] : a < 60 ? [a, 'хв'] : a % 60 ? [`${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`, 'год'] : [a / 60, 'год']; };
const TONE = ['var(--lil)', 'var(--blu)', 'var(--lem)'];
const hasLevels = s => Object.values(s.levels).some(l => l.price != null || l.duration_min != null);

function Card({ s, a, i, open, toggle }) {
  const { cfg } = a, m = useMaps(), cur = cfg.business.currency, team = cfg.staff.filter(x => x.active && s.staff[x.id]), rooms = cfg.rooms.filter(r => r.active && s.room_ids.includes(r.id)), own = team.filter(x => s.staff[x.id].price != null);
  const group = cfg.business.classes?.[s.id], pause = s.buffer_after_min, base = s.min_duration_min || s.duration_min;
  // Рівні показуємо лише ті, що справді є серед виконавців: інакше ціни виглядають як люди, яких немає в команді
  const tiers = s.needs_staff && hasLevels(s) ? cfg.levels.filter(l => team.some(x => x.level_id === l.id)) : [], many = tiers.length > 1;
  const set = [...new Set(s.needs_staff && team.length ? team.map(x => priceOf(s, x)) : [s.price])], same = set.length === 1 ? set[0] : null;
  const [n, u] = tag(s), who = s.needs_staff ? team.length ? team.length > 2 ? cnt(team.length, 'майстер', 'майстри', 'майстрів') : team.map(x => x.name.split(' ')[0]).join(', ') : 'Майстра ще не обрано' : rooms.map(r => r.name).join(', ') || 'Оренда';
  return <article class={cx('card sv-c', open && 'on')}>
    <button type="button" class="sv-h" aria-expanded={open} onClick={toggle}>
      <span class={cx('sv-k', s.photo && 'ph')} style={{ background: TONE[i % 3] }} aria-label={rentText(s)}>{s.photo && <img src={thumbUrl(s.photo)} alt="" decoding="async" />}{!s.photo && <><b>{n}</b>{u}</>}</span>
      <span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{s.name}</span><span class="sm dim cut" style="display:block;margin-top:2px">{s.photo && `${rentText(s)}, `}{!s.online ? s.photo ? 'записуєш лише ти' : 'Записуєш лише ти' : group ? `${s.photo ? 'група' : 'Група'} до ${group.seats}, ${who}` : who}</span></span>
      <span class="t2" style="white-space:nowrap">{priceRange(s, cfg)}</span>
      <span class="b-chev"><Icon n="down" s={20} /></span>
    </button>
    {open && <div class="in" style="padding:4px 16px 16px">
      {(pause > 0 || s.min_duration_min) && <div style={{ marginBottom: 16, display: 'grid', gridTemplateColumns: pause ? `minmax(0,1fr) ${Math.round(Math.min(45, Math.max(20, pause / (pause + base) * 100)))}%` : '1fr', columnGap: 4, rowGap: 6 }}>
        <div class="row g8 t2" style="height:44px;border-radius:999px;background:var(--mut);padding:0 14px"><Icon n="clock" s={20} /><span class="cut">{rentText(s)}</span></div>{pause > 0 && <div class="b-hatch" style="height:44px;border-radius:999px" />}
        <div class="xs dim" style="padding-left:14px">{s.min_duration_min ? 'Скільки можна орендувати' : 'Тривалість'}</div>{pause > 0 && <div class="xs dim" style="display:flex;justify-content:flex-end;white-space:nowrap">Пауза {dur(pause)}</div>}
      </div>}
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: many ? `repeat(${tiers.length % 2 && tiers.length > 1 ? 3 : 2},minmax(0,1fr))` : '1fr' }}>{many
        ? tiers.map((l, i) => { const t = LEVEL[i % LEVEL.length], x = s.levels[l.id] || {}, d = x.duration_min; return <div class="b-tile" key={l.id} style={{ background: t[0], color: t[1] }}><div class="xs cut" style={{ color: t[2] }}>{l.name}</div><Price n={x.price ?? s.price} c={cur} />{d != null && d !== s.duration_min && <div class="xs" style={{ color: t[2], marginTop: 4 }}>{dur(d)}</div>}</div>; })
        : <div class="b-tile" style="background:var(--blu);color:var(--ti)"><div class="xs" style="color:var(--ti2)">{s.per_hour ? 'Ціна за годину' : group ? 'Ціна за місце' : 'Ціна'}</div>{same == null ? <div class="h2">{priceRange(s, cfg)}</div> : <Price n={same} c={cur} />}</div>}</div>
      <div class="col g8" style="margin-top:16px">
        {s.needs_staff && <div class="row g12" style="justify-content:space-between;min-height:36px"><span class="sm dim">Виконують</span>{team.length ? <span class="row g8" style="flex-wrap:wrap;justify-content:flex-end">{team.map(x => { const t = tint(m.staffIndex(x.id)); return <span class="av" role="img" aria-label={x.name} title={x.name} key={x.id} style={{ width: 36, height: 36, background: t[0], color: t[1], fontSize: 12, fontWeight: 700 }}>{initials(x.name)}{x.photo && <Face photo={x.photo} />}</span>; })}</span> : <span class="sm" style="color:var(--red);text-align:right">Ще нікого не обрано</span>}</div>}
        {rooms.length > 0 && <div class="row g12" style="justify-content:space-between;min-height:36px"><span class="sm dim">{s.needs_staff ? 'Кабінети' : 'Зал'}</span><span class="row g8" style="flex-wrap:wrap;justify-content:flex-end">{rooms.length > 1 || /\d/.test(rooms[0].name) ? rooms.map(r => <span class="av" role="img" aria-label={r.name} title={r.name} key={r.id} style="min-width:36px;height:36px;padding:0 6px;background:var(--mut);color:var(--ink);font-size:14px">{badge(r.name)}</span>) : <span class="sm">{rooms[0].name}</span>}</span></div>}
        {own.length > 0 && <div class="sm dim">Своя ціна: {own.map(x => `${x.name.split(' ')[0]} ${money(s.staff[x.id].price, cur)}`).join(', ')}</div>}
        {!s.online && <div class="sm dim">Клієнти не бачать цю послугу. Записуєш лише ти й команда</div>}
      </div>
      {group && <Btn size="s" icon="calendar" style="width:100%;margin-top:16px" onClick={() => a.go('classes', { service_id: s.id })}>Розклад занять</Btn>}
      {a.isAdmin && <Btn kind="sec" size="s" icon="edit" style={`width:100%;margin-top:${group ? 8 : 16}px`} onClick={() => a.go('service', { id: s.id })}>Змінити послугу</Btn>}
    </div>}
  </article>;
}

export const Services = withCfg('Послуги', ({ a }) => {
  const live = a.cfg.services.filter(s => s.active), old = a.cfg.services.filter(s => !s.active), [open, set] = useState(null), [arc, setArc] = useState(false);
  const restore = async s => { if (await attempt(async () => { await rpc('save_service', { p_business_id: a.biz.id, p: { ...s, active: true } }); await a.reload(); }, 'Послугу повернуто')) setArc(false); };
  return <Screen title="Послуги" back nav class="b-scr" right={a.isAdmin && <AddBtn aria-label="Додати послугу" onClick={() => a.go('service')} />}><BizTabs />
    <div class="col g8">{live.map((s, i) => <Card key={s.id} i={i} s={s} a={a} open={open === s.id} toggle={() => set(open === s.id ? null : s.id)} />)}
      {!live.length && <Empty icon="scissors" title="Послуг ще немає" text={a.isAdmin ? 'Додай першу, і клієнти зможуть записатися самі' : 'Їх додає власник бізнесу'}>{a.isAdmin && <Btn icon="plus" onClick={() => a.go('service')}>Додати послугу</Btn>}</Empty>}</div>
    {a.isAdmin && old.length > 0 && <Btn kind="sec" size="xs" style="margin:16px auto 0" onClick={() => setArc(true)}>{`В архіві ${cnt(old.length, 'послуга', 'послуги', 'послуг')}`}</Btn>}
    <div class="card b-list" style="margin-top:16px;padding:4px 16px"><Go icon="link" tone="var(--lil2)" label="Твоє посилання" sub="QR-код і кнопка для сайту" onClick={() => a.go('share')} />{a.isAdmin && a.cfg.business.works && <Go icon="image" tone="var(--lil2)" label="Фото й кольори сторінки" sub="Логотип і обкладинка" onClick={() => a.go('look')} />}{a.isAdmin && a.cfg.business.works && <Go icon="grid" tone="var(--lil2)" label="Фото робіт" sub={a.cfg.business.works?.length ? cnt(a.cfg.business.works.length, 'фото', 'фото', 'фото') : 'Покажи свої роботи клієнтам'} onClick={() => a.go('works')} />}<Go icon="settings" label="Налаштування" sub={a.isAdmin ? 'Назва, адреса, сповіщення, тема' : 'Сповіщення, тема, вихід'} onClick={() => a.go('settings')} /></div>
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
  // Без майстра бувають лише старі послуги-оренди: усе нове, що здають, додають в «Обʼєктах оренди»
  const rent = !!s && !s.needs_staff, c = s && cfg.business.classes?.[s.id];
  return { name: s?.name || '', photo: s?.photo || null, rent, group: !!c, seats: c?.seats || 10, min_people: c?.min_people || 0, price: s ? S(s.price) : '', per_hour: s ? s.per_hour : rent, duration_min: s?.duration_min || 60, buffer_after_min: s ? s.buffer_after_min : rent ? 15 : 10, step_min: s?.step_min || 30, min: s?.min_duration_min || 60, max: s?.max_duration_min || 240, dstep: s?.duration_step_min || 60, byLevel: s ? hasLevels(s) : false, levels: l, staff: w, room_ids: s?.room_ids || [], online: s ? s.online : true, stay_free: !!s?.stay_free, stay_time: !!s?.stay_time, stay_alone: !!s?.stay_alone }; };
const Num = ({ value, onInput, label, bad, ph, unit }) => <label class={cx('b-num', bad && 'bad')}><input inputMode="numeric" aria-label={label} value={value} placeholder={ph} onInput={e => { e.currentTarget.value = digits(e.currentTarget.value); onInput(e.currentTarget.value); }} /><span aria-hidden="true" class="dim">{unit}</span></label>;

/** Підказки назв для нової послуги: [назва, хвилини] */
const IDEAS = {
  beauty: [['Манікюр', 90], ['Педикюр', 90], ['Стрижка', 60], ['Фарбування', 120], ['Оформлення брів', 45], ['Нарощування вій', 120], ['Макіяж', 60], ['Укладка', 45]],
  medical: [['Консультація', 30], ['Масаж', 60], ['Огляд', 30], ['Процедура', 45], ['Повторний прийом', 20]], fitness: [['Персональне тренування', 60], ['Йога', 60], ['Пілатес', 60], ['Розтяжка', 60], ['Пробне заняття', 45]],
  education: [['Урок', 60], ['Пробний урок', 30], ['Консультація', 45], ['Розмовна практика', 60]], auto: [['Діагностика', 30], ['Заміна мастила', 45], ['Шиномонтаж', 60], ['Мийка', 30], ['Хімчистка салону', 180]],
  repair: [['Діагностика', 30], ['Ремонт', 60], ['Виїзд майстра', 120], ['Консультація', 30]], guests: [['Масаж', 60], ['Екскурсія', 120], ['Майстер-клас', 90], ['Прогулянка на конях', 60]], rooms: [['Оренда зали', 60], ['Оренда студії', 60], ['Переговорна', 60]], other: [['Консультація', 30], ['Зустріч', 60], ['Послуга', 60]],
};
/** Готові назви для груп */
const GROUPS = { fitness: [['Йога', 60], ['Пілатес', 60], ['Розтяжка', 60], ['Функціональне тренування', 60]], education: [['Група для початківців', 60], ['Розмовний клуб', 60], ['Підготовка до іспиту', 90]], other: [['Майстер-клас', 120], ['Лекція', 90], ['Йога', 60]] };
/** Рядок «Додатково»: згорнуто показує поточне значення */
export const Fold = ({ icon, label, sub, children }) => { const [open, set] = useState(false); return <div class="sv-f"><button type="button" class="b-line" aria-expanded={open} onClick={() => set(!open)}><span class="av" style="width:44px;height:44px;background:var(--lil2);color:var(--ink)"><Icon n={icon} s={20} /></span><span class="grow"><span class="t2" style="display:block">{label}</span><span class="sm dim cut" style="display:block;margin-top:2px">{sub}</span></span><Icon n="down" s={20} class="b-chev" /></button>{open && <div class="in" style="padding:4px 0 16px">{children}</div>}</div>; };
/** Велика тривалість: − / + по 15 хв, швидкі варіанти, дотик до часу відкриває точний вибір */
function Length({ value, quick, onChange }) {
  const [own, set] = useState(false), step = d => onChange(Math.min(720, Math.max(5, d > 0 ? (value < 15 ? 15 : Math.floor(value / 15) * 15 + 15) : value <= 15 ? value - 5 : Math.ceil(value / 15) * 15 - 15)));
  return <div class="card"><div class="row g12"><Round icon="minus" label="Менше часу" class="sv-r" disabled={value <= 5} onClick={() => step(-1)} /><button type="button" class="grow sv-d" aria-label={`Тривалість ${dur(value)}, обрати точно`} onClick={() => set(true)}><span class="h2" aria-live="polite">{dur(value)}</span></button><Round icon="plus" label="Більше часу" class="sv-r" disabled={value >= 720} onClick={() => step(1)} /></div>
    <div class="sv-q" role="group" aria-label="Швидкий вибір">{quick.map(q => <button type="button" class="chip" key={q} aria-pressed={q === value} onClick={() => onChange(q)}>{q % 60 && q > 60 ? `${Math.floor(q / 60)}:${String(q % 60).padStart(2, '0')}` : dur(q)}</button>)}</div>{own && <DurSheet title="Тривалість" value={value} onPick={onChange} onClose={() => set(false)} />}</div>;
}
/** Ціна великими цифрами; поле росте разом із числом */
export function BigPrice({ label, value, unit, error, onInput }) {
  const r = useRef(), g = useRef(); useLayoutEffect(() => { r.current.style.width = g.current.offsetWidth + 4 + 'px'; }, [value]);
  return <><label class={cx('sv-p', error && 'bad')}><span class="xs dim">{label}</span><span class="row g8"><input ref={r} inputMode="numeric" value={value} placeholder="0" aria-invalid={!!error || undefined} onInput={e => { e.currentTarget.value = digits(e.currentTarget.value); onInput(e.currentTarget.value); }} /><b>{unit}</b><i ref={g} aria-hidden="true">{value || '0'}</i></span></label>{error && <div class="bad-t" role="alert">{error}</div>}</>;
}

/** Одне фото послуги. Файл іде у сховище одразу; не зберегли форму, прибираємо його */
function usePhoto(a, photo, set) {
  const added = useRef([]), kept = useRef(false), live = useLive(), [busy, setBusy] = useState(false);
  useEffect(() => () => { if (!kept.current && added.current.length) files.drop(added.current).catch(() => {}); }, []);
  const [input, pick] = usePick(async ([x]) => {
    setBusy(true);
    try { const path = fresh(a.cfg.business.id, 'svc'); await files.put(path, await shrink(x, 'svc')); await files.put(path.replace('/svc-', '/svm-'), await shrink(x, 'mini')); if (!live.current) return files.drop([path]).catch(() => {}); added.current.push(path); set(path); }
    catch (e) { oops(e); } finally { live.current && setBusy(false); }
  });
  return { busy, stay: () => { kept.current = true; }, /** зберегли: прибрати старе й зайві спроби */ keep: old => { kept.current = true; const l = [...new Set([old, ...added.current])].filter(x => x && x !== photo); if (l.length) files.drop(l).catch(() => {}); },
    view: <div class="sv-ph">{input}<button type="button" class={cx('sv-pp', photo && 'on')} aria-label={photo ? 'Замінити фото' : 'Додати фото'} disabled={busy} onClick={pick}>{photo && <img src={photoUrl(photo)} alt="" />}{busy ? <Spin /> : !photo && <Icon n="image" s={26} />}</button><span class="grow"><b class="t2">{photo ? 'Фото' : 'Додай фото'}</b><span class="sm dim">Клієнт побачить його біля назви. Необовʼязково</span><span class="row g8"><button type="button" class="b-lnk" disabled={busy} onClick={pick}>{photo ? 'Замінити' : 'Обрати фото'}</button>{photo && <button type="button" class="b-lnk red" onClick={() => set(null)}>Прибрати</button>}</span></span></div> };
}
// Чернетка, поки ходимо додавати зал або майстра: введене не губиться
let draft = null;
const Form = withCfg('Послуга', ({ a, p }) => {
  const { cfg } = a, m = useMaps(), src = p.id && cfg.services.find(s => s.id === p.id), cur = cfg.business.currency, unit = money(0, cur).slice(-1) === 'ł' ? 'zł' : money(0, cur).slice(-1);
  const [init] = useState(() => { const f = start(src, cfg); return !src && p.group ? { ...f, group: true } : f; }), [f, setF] = useState(() => { const d = draft; draft = null; if (!d || d.id !== p.id) return init; const add = (list, had) => list.filter(x => x.active && !had.includes(x.id)).map(x => x.id); return { ...d.f, room_ids: [...d.f.room_ids, ...add(cfg.rooms, d.had)], staff: { ...d.f.staff, ...Object.fromEntries(add(cfg.staff, d.had).map(id => [id, { price: '', duration_min: null }])) } }; }), [tried, setTried] = useState(false), [levels, setLevels] = useState(false), [arch, setArch] = useState(false), [one, setOne] = useState(null), [ld, setLd] = useState(null), [saved, setSaved] = useState(false);
  const up = x => setF(o => ({ ...o, ...x })), dirty = !saved && JSON.stringify(f) !== JSON.stringify(init), [leave, guard] = useGuard(dirty), pic = usePhoto(a, f.photo, photo => up({ photo }));
  const team = cfg.staff.filter(s => s.active), rooms = [...cfg.rooms.filter(r => r.active), ...(f.rent ? [] : objectsOf(cfg).map(u => ({ id: u.resource_id, name: u.name })))], isPart = id => cfg.rooms.some(r => r.child_ids.includes(id));
  if (p.id && !src) return <Screen title="Послуга" back><Empty icon="scissors" title="Послугу не знайдено" text="Можливо, її щойно видалили" /></Screen>;
  const E = {
    name: !f.name.trim() && 'Впиши назву', price: f.price === '' && !(f.stay_free && !f.stay_alone && objectsOf(cfg).some(u => u.by === 'night')) && 'Впиши ціну. Якщо безкоштовно, постав 0',
    staff: !f.rent && team.length > 0 && !team.some(s => f.staff[s.id]) && 'Обери, хто виконує послугу', rooms: f.rent && !f.room_ids.some(id => m.rooms[id]?.active) && 'Для оренди обери зал',
    max: f.rent && f.max < f.min && 'Найдовша оренда коротша за найменшу',
  }, bad = k => tried && E[k];
  const eff = { price: N(f.price) ?? 0, duration_min: f.duration_min, levels: f.byLevel ? Object.fromEntries(Object.entries(f.levels).map(([k, x]) => [k, { price: N(x.price), duration_min: x.duration_min }])) : {}, staff: Object.fromEntries(Object.entries(f.staff).map(([k, x]) => [k, { price: N(x.price), duration_min: x.duration_min }])) };
  const save = async () => {
    if (pic.busy) return toast('Зачекай, фото ще завантажується');
    setTried(true); const k = Object.keys(E).find(x => E[x]);
    if (k) { requestAnimationFrame(() => document.querySelector(`[data-k=${k}]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); return toast(E[k]); }
    const body = { ...(src && { id: src.id }), name: f.name.trim(), photo: f.photo, active: true, is_class: f.group, ...(f.group && { seats: f.seats, min_people: f.min_people || null }), online: f.online, stay_free: f.stay_free, stay_time: f.stay_time, stay_alone: f.stay_alone, price: eff.price, per_hour: f.rent && f.per_hour, duration_min: f.rent ? f.min : f.duration_min, buffer_after_min: f.buffer_after_min, step_min: f.step_min, min_duration_min: f.rent ? f.min : null, max_duration_min: f.rent ? f.max : null, ...(f.rent && { duration_step_min: f.dstep }), needs_staff: !f.rent, levels: f.rent ? {} : Object.fromEntries(Object.entries(eff.levels).filter(([id, x]) => m.levels[id] && (x.price != null || x.duration_min != null))), staff: f.rent ? {} : eff.staff, room_ids: f.room_ids.filter(id => m.rooms[id]?.active) };
    let made; if (await attempt(async () => { made = await rpc('save_service', { p_business_id: a.biz.id, p: body }); await a.reload(); }, src ? 'Збережено' : !f.rent && !cfg.staff.some(x => x.active) ? 'Послугу додано. Тепер додай майстра в «Команді»' : f.group ? 'Групу додано' : 'Послугу додано')) { setSaved(true); pic.keep(init.photo); if (f.group && !init.group && doing.length) a.go('classplan', { service_id: src?.id || made?.id || made }, { replace: true }); else a.back(); }
  };
  const archive = async () => { if (await attempt(async () => { await rpc('delete_service', { p_id: src.id }); await a.reload(); }, 'Послуга в архіві')) { setSaved(true); a.back(); } };
  const st = one && m.staff[one], quick = f.rent ? [30, 60, 120, 180, 240] : [30, 45, 60, 90, 120], aside = to => { pic.stay(); draft = { id: p.id, f, had: [...cfg.rooms, ...cfg.staff].map(x => x.id) }; a.go(to); };
  const kind = <Segmented label="Скільки людей" value={f.group} options={[[false, 'Один клієнт'], [true, 'Група']]} onChange={v => up({ group: v })} />, lodge = objectsOf(cfg).length > 0, extra = !f.rent && !f.group && objectsOf(cfg).some(u => u.by === 'night');
  const doing = team.filter(s => f.staff[s.id]), costs = !f.rent && doing.length ? doing.map(s => priceOf(eff, s)) : [eff.price], low = Math.min(...costs), cost = extra && f.stay_free ? 'Входить у ціну' : f.price === '' ? 'Ціна' : (Math.max(...costs) > low ? 'від ' : '') + money(low, cur) + (f.rent && f.per_hour ? '/год' : '');
  const taken = cfg.services.map(s => s.name.toLowerCase()), ideas = src ? [] : (f.group ? GROUPS[cfg.business.sphere] || GROUPS.other : IDEAS[cfg.business.sphere === 'rooms' && lodge ? 'guests' : cfg.business.sphere] || IDEAS.other).filter(x => !taken.includes(x[0].toLowerCase()));
  const where = <>{rooms.length ? <><div class="b-chips mut" role="group" aria-label="Кабінети">{rooms.map(r => <button type="button" class="chip" key={r.id} style="max-width:100%" aria-pressed={f.room_ids.includes(r.id)} onClick={() => up({ room_ids: f.room_ids.includes(r.id) ? f.room_ids.filter(x => x !== r.id) : [...f.room_ids, r.id] })}><span class="cut">{isPart(r.id) ? `${cfg.rooms.find(x => x.child_ids.includes(r.id)).name}: ${r.name}` : r.name}</span></button>)}</div><p class="sm dim" style="margin-top:12px;line-height:20px">{f.rent ? 'Клієнт обере один із позначених' : f.room_ids.length ? `${f.group ? 'Заняття' : 'Запис'} займе щось одне з позначеного, і туди вже ніхто інший не потрапить` : 'Не обовʼязково. Без кабінету зважаємо лише на графік майстра'}</p></> : <Go icon="door" label="Додати зал" sub={f.rent ? 'Без нього оренди не буде' : 'Якщо кабінетів менше, ніж майстрів'} onClick={() => aside('room')} />}</>;
  return <Screen title={src ? f.group ? 'Група' : 'Послуга' : f.group ? 'Нова група' : 'Нова послуга'} back={leave} class="b-scr1 ln" bar={<Btn style="width:100%" onClick={save}>{src ? 'Зберегти' : f.group ? 'Додати групу' : 'Додати послугу'}</Btn>}>
    {!f.rent && <div class="b-fit">{kind}</div>}
    <div data-k="name" style="margin-top:8px"><Field label="Назва" value={f.name} maxLength={80} placeholder={f.group ? 'Наприклад, йога для початківців' : lodge ? 'Наприклад, масаж' : 'Наприклад, манікюр'} error={bad('name')} onInput={v => up({ name: v })} /></div>
    {ideas.length > 0 && !f.name.trim() && <div class="scroll-x" role="group" aria-label="Готові назви" style="margin-top:8px">{ideas.map(([n, d]) => <button type="button" class="chip sv-i" key={n} onClick={() => up({ name: n, ...(f.rent ? {} : { duration_min: d }) })}><Icon n="plus" s={16} />{n}</button>)}</div>}
    {!f.rent && pic.view}
    {f.group && <p class="sm dim" style="padding:8px 4px 0;line-height:20px">Клієнти записуються на готові заняття з розкладу. Розклад складеш одразу після збереження.</p>}
    {f.rent ? <><Sec>Скільки можна орендувати</Sec><div class="card col g12" data-k="max"><span class="sm dim">Найменше</span><DurChips label="Найменша оренда" value={f.min} quick={quick} max={24} onChange={v => up({ min: v, max: Math.max(v, f.max) })} /><span class="sm dim" style="margin-top:4px">Найбільше</span><DurChips label="Найдовша оренда" value={f.max} quick={quick} max={24} onChange={v => up({ max: v })} />{bad('max') && <div class="bad-t" style="padding:0">{E.max}</div>}{f.max > f.min && <><span class="sm dim" style="margin-top:4px">Клієнт додає час по</span><div class="b-chips mut" role="group" aria-label="Крок тривалості">{[...new Set([30, 60, f.dstep])].sort((x, y) => x - y).map(x => <button type="button" class="chip" key={x} aria-pressed={f.dstep === x} onClick={() => up({ dstep: x })}>{dur(x)}</button>)}</div></>}</div></>
      : <><Sec>Тривалість</Sec><Length value={f.duration_min} quick={quick} onChange={v => up({ duration_min: v })} /></>}
    <Sec>{extra ? 'Скільки коштує' : 'Ціна'}</Sec>
    {extra && <div class="b-fit" style="margin-bottom:8px"><Segmented label="Скільки коштує" value={f.stay_free} options={[[false, 'Платно'], [true, 'Входить у ціну']]} onChange={v => up({ stay_free: v })} /></div>}{extra && f.stay_free && <p class="sm dim" style="padding:0 4px;line-height:20px">Гість нічого не доплачує: послуга вже в ціні проживання.</p>}
    <div data-k="price" hidden={extra && f.stay_free && !f.stay_alone}><BigPrice label={f.rent && f.per_hour ? 'За годину' : f.rent ? 'За всю оренду' : f.group ? 'За одне місце' : extra && f.stay_free ? 'Для тих, хто не проживає' : f.byLevel ? 'Звичайна ціна' : 'За послугу'} unit={unit} value={f.price} error={bad('price')} onInput={v => up({ price: v })} /></div>
    {f.rent && <div class="card" style="margin-top:8px;padding:4px 16px"><Switch label="Ціна за годину" sub={f.per_hour ? 'Більше годин, більша сума' : 'Одна сума за всю оренду'} checked={f.per_hour} onChange={v => up({ per_hour: v })} /></div>}
    {extra && <><Sec>Коли</Sec><div class="b-fit"><Segmented label="Коли" value={f.stay_time} options={[[false, 'Домовитесь на місці'], [true, 'Гість обирає час']]} onChange={v => up({ stay_time: v })} /></div><p class="sm dim" style="padding:8px 4px 0;line-height:20px">{f.stay_time ? 'Гість обере вільний час майстра в дні свого проживання.' : 'Гість просто додає послугу до проживання, а час узгодите, коли приїде.'}</p>
      <div class="card" style="margin-top:8px;padding:4px 16px"><Switch label="Можна прийти без проживання" sub={f.stay_alone ? 'Записатися може будь-хто, на вільний час майстра' : 'Лише разом із проживанням'} checked={f.stay_alone} onChange={v => up({ stay_alone: v })} /></div></>}
    <section class="sv-v" style="margin-top:8px" aria-label="Так побачать клієнти"><span class="xs">Так побачать клієнти</span><div><span class="grow"><span class={cx('t2', !f.name.trim() && 'dim')} style="display:block;overflow-wrap:anywhere">{f.name.trim() || 'Назва'}</span><span class="row g8" style="margin-top:3px;flex-wrap:wrap"><span class={cx('t2', f.price === '' && 'dim')}>{cost}</span><span class="sm dim sv-t"><Icon n="clock" s={16} />{f.rent && f.max > f.min ? `від ${dur(f.min)} до ${dur(f.max)}` : dur(f.rent ? f.min : f.duration_min)}</span></span></span><span class="sv-m" aria-hidden="true"><Icon n="plus" s={18} /></span></div></section>
    {f.group && <><Sec>Скільки місць</Sec><div class="card" style="padding:4px 8px 4px 16px"><Step label="Місць у групі" sub="На окремому занятті можна змінити" value={f.seats} max={500} onChange={v => up({ seats: v, min_people: Math.min(v, f.min_people) })} /><Step label="Мінімум людей" sub={f.min_people ? 'Підкажемо, якщо записалося менше. Саме заняття не скасується' : 'Проводиш за будь-якої кількості'} min={0} value={f.min_people} max={f.seats} text={v => v || 'Ні'} onChange={v => up({ min_people: v })} /></div></>}
    {f.rent ? <><Sec>Який зал</Sec><div class="card" data-k="rooms">{where}</div>{bad('rooms') && <div class="bad-t">{E.rooms}</div>}</>
      : <><Sec right={team.length > 1 && `${doing.length} з ${team.length}`}>{f.group ? 'Хто проводить' : 'Хто виконує'}</Sec><div class="col g8" data-k="staff">{team.map(s => { const on = !!f.staff[s.id], x = f.staff[s.id], pr = priceOf(eff, s), t = tint(m.staffIndex(s.id)), own = on && (x.price !== '' || x.duration_min); return <div class={cx('sv-s', on && 'on')} key={s.id}><button type="button" aria-pressed={on} onClick={() => { const w = { ...f.staff }; if (on) delete w[s.id]; else w[s.id] = init.staff[s.id] || { price: '', duration_min: null }; up({ staff: w }); }}><span class="av" style={{ width: 44, height: 44, background: t[0], color: t[1], fontSize: 15 }}>{initials(s.name)}{s.photo && <Face photo={s.photo} />}</span><span class="grow"><span class="t2" style="display:block;overflow-wrap:anywhere">{s.name}</span>{m.levels[s.level_id] && <span class="sm dim" style="display:block">{m.levels[s.level_id].name}</span>}</span><Tick /></button>{on && f.price !== '' && <button type="button" class="sv-o" onClick={() => setOne(s.id)}><span class="grow">{own ? 'Своя ціна' : f.byLevel ? 'Ціна за рівнем' : 'Звичайна ціна'}</span><b>{money(pr, cur)}</b>{x.duration_min ? <span>{dur(x.duration_min)}</span> : null}<Icon n="edit" s={16} /></button>}</div>; })}{!team.length && <div class="card" style="padding:4px 16px"><Go icon="user" label="У команді ще нікого" sub="Спершу додай майстра" onClick={() => aside('member')} /></div>}</div>{bad('staff') && <div class="bad-t">{E.staff}</div>}</>}
    <Sec>Додатково</Sec><div class="card b-list" style="padding:4px 16px">
      <div><Switch label="Клієнти записуються самі" sub={f.online ? f.group ? 'Групу видно на сторінці запису' : 'Послугу видно на сторінці запису' : f.group ? 'Групу бачиш лише ти й команда' : 'Послугу бачиш лише ти й команда'} checked={f.online} onChange={v => up({ online: v })} /></div>
      <Fold icon="clock" label={f.rent ? 'Прибирання після' : f.group ? 'Пауза після заняття' : 'Пауза після візиту'} sub={f.buffer_after_min ? dur(f.buffer_after_min) : 'Без паузи'}><DurChips label={f.rent ? 'Прибирання після' : 'Пауза після візиту'} value={f.buffer_after_min} zero max={4} quick={f.rent ? [0, 10, 15, 30, 60] : [0, 5, 10, 15, 30]} onChange={v => up({ buffer_after_min: v })} /><p class="sm dim" style="margin-top:12px;line-height:20px">{f.buffer_after_min ? `Наступний клієнт зможе записатися через ${dur((f.rent ? f.min : f.duration_min) + f.buffer_after_min)} від початку` : 'Записи можуть іти один за одним'}</p></Fold>
      {f.online && !f.group && <Fold icon="calendar" label="Який час пропонувати" sub={`Початок кожні ${dur(f.step_min)}`}><div class="b-chips mut" role="group" aria-label="Крок часу">{[...new Set([10, 15, 30, 60, f.step_min])].sort((x, y) => x - y).map(x => <button type="button" class="chip" key={x} aria-pressed={f.step_min === x} onClick={() => up({ step_min: x })}>{dur(x)}</button>)}</div><p class="sm dim" style="margin-top:12px;line-height:20px">Наприклад: {[0, 1, 2].map(i => `${10 + Math.floor(i * f.step_min / 60)}:${String(i * f.step_min % 60).padStart(2, '0')}`).join(', ')}</p></Fold>}
      {!f.rent && !f.group && (team.length > 1 || f.byLevel) && <Fold icon="card" label="Ціна за рівнем майстра" sub={f.byLevel ? 'Різна' : 'Однакова для всіх'}><Switch label="Різна ціна за рівнем" checked={f.byLevel} onChange={v => { up({ byLevel: v }); if (v && !cfg.levels.length) setLevels(true); }} />
        {f.byLevel && <>{cfg.levels.map(l => { const x = f.levels[l.id] || { price: '', duration_min: null }, put = y => up({ levels: { ...f.levels, [l.id]: { ...x, ...y } } }); return <div class="b-line" key={l.id}><span class="grow"><span class="t2" style="display:block;font-weight:500">{l.name}</span><button type="button" class="b-lnk" style="display:block;padding:0;min-width:60px;margin-bottom:-8px;text-align:left;font-weight:500" onClick={() => setLd(l.id)}>{dur(x.duration_min ?? f.duration_min)}</button></span><Num label={`Ціна, ${l.name}`} value={x.price} ph={f.price || '0'} unit={unit} onInput={v => put({ price: v })} /></div>; })}<button type="button" class="b-line" onClick={() => setLevels(true)}><Icon n="edit" s={20} /><span class="grow t2">{cfg.levels.length ? 'Змінити рівні' : 'Додати рівні'}</span></button></>}</Fold>}
      {!f.rent && <Fold icon="door" label={lodge ? 'Кабінет або обʼєкт' : 'Кабінет'} sub={f.room_ids.map(id => m.rooms[id]?.name).filter(Boolean).join(', ') || 'Не обовʼязково'}>{where}</Fold>}

    </div>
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
