import './pay.css'; import { Btn, Icon, toast } from '../../shared/ui.jsx'; import { money } from '../../shared/dates.js'; import { cardFmt } from '../../shared/card.js'; import { copy, nb } from '../lib.js';

/** Передоплата переказом: сума, картка й одна кнопка, щоб скопіювати номер. Зникає, щойно заклад позначить оплату */
export function CardDue({ c, cur }) {
  return <section class="cd-u" aria-label="Передоплата"><p class="sm">Передоплата, щоб закріпити бронювання</p><p class="su-t">{money(c.sum, cur)}</p><div class="su-code"><span class="grow"><span class="xs">{/^U/.test(c.number) ? 'IBAN' : 'Номер картки'}</span><b class={/^U/.test(c.number) ? 'ib' : ''} translate="no">{cardFmt(c.number)}</b>{c.name && <span class="sm" translate="no">{c.name}</span>}</span><Btn class="dark s" onClick={async () => toast(await copy(c.number) ? 'Номер скопійовано' : 'Не вдалося скопіювати')}><Icon n="copy" s={18} />Копія</Btn></div>
    {c.note && <p class="sm" style="overflow-wrap:anywhere" translate="no">{c.note}</p>}<p class="sm">{c.rest > 0 ? `Решту, ${nb(money(c.rest, cur))}, сплатите на місці. ` : ''}Щойно гроші надійдуть, заклад позначить оплату.</p></section>;
}
