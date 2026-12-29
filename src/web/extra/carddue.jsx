import './pay.css'; import { Btn, Icon, toast } from '../../shared/ui.jsx'; import { dm, money } from '../../shared/dates.js'; import { cardFmt } from '../../shared/card.js'; import { call, copy, errVy, nb } from '../lib.js'; import { useState } from 'preact/hooks'; import { nowIn } from '../../shared/dates.js';

/** Момент на годиннику закладу: «2027-01-05T14:30» */
const localAt = (iso, tz) => { const now = Date.now(), off = Date.parse(nowIn(tz).slice(0, 16) + ':00Z') - Math.floor(now / 6e4) * 6e4; return new Date(Date.parse(iso) + off).toISOString().slice(0, 16); };

/** Передоплата переказом: сума, картка й одна кнопка, щоб скопіювати номер. Зникає, щойно заклад позначить оплату */
export function CardDue({ c: c0, cur, v, token, tz }) {
  const [told, set] = useState(null), [busy, wait] = useState(false), c = told || c0, till = c.until && localAt(c.until, tz), say = async () => { wait(true); try { set(await call('card_told', { p_visit_id: v.visit_id, ...(token ? { p_token: token } : {}) })); toast('Дякуємо! Заклад перевірить оплату'); } catch (e) { toast(errVy(e)); } wait(false); };
  return <section class="cd-u" aria-label="Передоплата"><p class="sm">Передоплата, щоб закріпити бронювання</p><p class="su-t">{money(c.sum, cur)}</p><div class="su-code"><span class="grow"><span class="xs">{/^U/.test(c.number) ? 'IBAN' : 'Номер картки'}</span><b class={/^U/.test(c.number) ? 'ib' : ''} translate="no">{cardFmt(c.number)}</b>{c.name && <span class="sm" translate="no">{c.name}</span>}</span><Btn class="dark s" onClick={async () => toast(await copy(c.number) ? 'Номер скопійовано' : 'Не вдалося скопіювати')}><Icon n="copy" s={18} />Копія</Btn></div>
    {c.note && <p class="sm" style="overflow-wrap:anywhere" translate="no">{c.note}</p>}<p class="sm">{c.rest > 0 ? `Решту, ${nb(money(c.rest, cur))}, сплатите на місці. ` : ''}{c.told ? 'Ви повідомили про переказ. Заклад перевірить і позначить оплату.' : 'Щойно гроші надійдуть, заклад позначить оплату.'}</p>{till && !c.told && <p class="t2">{`Місце тримаємо до ${dm(till)}, ${till.slice(11, 16)}`}</p>}{v && !c.told && <Btn class="m full" busy={busy} onClick={say}><Icon n="check" s={18} />Я переказав</Btn>}</section>;
}
