// Перші кроки нового закладу (business.setup) і посилання для запису одним дотиком: обидва стоять на «Головній» й угорі «Бізнесу».
import { useState } from 'preact/hooks';
import { useApp } from '../store.jsx'; import { Btn, Icon, Round, Sheet, cx } from '../../shared/ui.jsx'; import { bookingUrl } from '../../shared/config.js'; import { cnt } from '../../shared/dates.js';
import { attempt, copy, rpc, share } from './lib.jsx'; import { DEMO } from '../stay/demo.js'; import { objectsOf, onlyRent } from '../stay/tidy.js';

const send = b => share({ title: b.name, text: `Записатися онлайн: ${b.name}`, url: bookingUrl(b.slug) });
export function LinkCard() {
  const { cfg, go } = useApp(), b = cfg.business, url = bookingUrl(b.slug), on = b.online_enabled && b.status !== 'suspended';
  if (!on) return null;
  return <section class="lk" aria-label="Посилання для запису"><button type="button" class="grow" onClick={() => go('share')}><span class="xs dim">Посилання для клієнтів</span><span class="t2 cut">{url.replace(/^https?:\/\//, '')}</span></button><Round icon="copy" s={20} label="Копіювати посилання" onClick={() => copy(url, 'Посилання скопійовано')} /><Round icon="share" s={20} label="Поділитися посиланням" onClick={() => send(b)} /></section>;
}
/** Кроки зникають, щойно власник відкрив запис (setup = null) */
export function FirstSteps() {
  const { cfg, biz, isAdmin, go, reload } = useApp(), b = cfg.business, st = b.setup, [busy, setBusy] = useState(false), [open, setOpen] = useState(false), [ask, setAsk] = useState(false);
  if (!isAdmin || (!st && !open) || b.name === DEMO) return null;
  const lean = onlyRent(cfg), us = objectsOf(cfg), svc = cfg.services.length > 0, s = st || {}, mark = k => { if (!s[k]) rpc('save_business', { p_business_id: biz.id, p: { setup: { ...s, [k]: true } } }).then(reload, () => {}); };
  const steps = [svc && ['prices', 'scissors', 'Перевір послуги й ціни', `Підставили ${cnt(cfg.services.length, 'приклад', 'приклади', 'прикладів')}, зміни під себе`, 'services'],
    (lean || us.length > 0) && ['units', 'cabin', us.length ? 'Перевір ціни на оренду' : 'Додай, що здаєш', us.length ? 'Додай фото й зручності' : 'Будиночок, сауну чи зал', 'places'],
    svc && !cfg.staff.some(x => x.active) && ['team', 'users', 'Додай майстра', 'Без нього послуги не забронюють', 'team'],
    ['hours', 'clock', ...(lean ? ['Перевір графік', 'Години роботи й правила бронювання'] : ['Перевір години роботи', 'Коли до тебе можна записатися']), 'schedule'],
    ['contacts', 'phone', 'Додай контакти', 'Телефон, адреса, Instagram: клієнти бачать їх на сторінці', 'contacts']].filter(Boolean), did = { contacts: !!(b.phone || b.address), units: us.some(u => u.photos?.length) }, ok = k => k === 'team' ? false : !!s[k] || !!did[k], left = steps.filter(x => !ok(x[0])).length;
  const launch = async () => { setAsk(false); setBusy(true); if (await attempt(async () => { await rpc('save_business', { p_business_id: biz.id, p: { online_enabled: true, setup: null } }); setOpen(true); await reload(); })) setOpen(true); else setOpen(false); setBusy(false); };
  return <>{st && <section class="fs" aria-label="Перші кроки"><h2 class="t1">Перші кроки</h2><p class="sm">{left ? 'Клієнти поки не можуть записатися. Перевір головне й відкрий запис.' : 'Усе перевірено, можна відкривати.'}</p>
    <div>{steps.map(([k, ic, t, d, to]) => <button type="button" key={k} class={cx('fs-i', ok(k) && 'on')} onClick={() => { mark(k); go(to); }}><span class="av"><Icon n={ok(k) ? 'check' : ic} s={20} w={ok(k) ? 2.4 : undefined} /></span><span class="grow"><b class="t2">{t}</b><span class="sm">{ok(k) ? 'Готово' : d}</span></span><Icon n="next" s={18} /></button>)}</div>
    <Btn style="width:100%" busy={busy} disabled={busy} onClick={() => left ? setAsk(true) : launch()}>Відкрити онлайн-запис</Btn></section>}
    {ask && <Sheet title="Відкрити запис зараз?" onClose={() => setAsk(false)} footer={<><Btn kind="sec" class="grow" onClick={() => setAsk(false)}>Не зараз</Btn><Btn class="grow" onClick={launch}>Відкрити</Btn></>}><p style="line-height:24px">Ще не перевірено: {steps.filter(x => !ok(x[0])).map(x => x[2].toLowerCase()).join(', ')}. Клієнти побачать те, що є зараз.</p></Sheet>}
    {open && !st && <Sheet title="Запис відкрито" sub="Постав посилання в шапку Instagram або надішли клієнтам" onClose={() => setOpen(false)} footer={<Btn class="grow" onClick={() => setOpen(false)}>Готово</Btn>}><LinkCard /></Sheet>}</>;
}
