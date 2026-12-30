// Згода на листи з пропозиціями: окрема від згоди на обробку даних, за замовчуванням вимкнена
import { unq } from '../../shared/tr.js';
import { Btn, Icon } from '../../shared/ui.jsx';
import { BASE, bookUrl, href } from '../lib.js';
import { Letter, LetterBusy, useKey } from './wait.jsx';
export const PromoAgree = ({ f, put }) => f.email.trim() ? <label class="ok" style="margin-top:4px"><input id="promo" type="checkbox" checked={!!f.promo} onChange={e => put({ promo: e.currentTarget.checked })} /><i><Icon n="check" s={18} w={2.2} /></i><span>Надсилайте мені пропозиції й новини закладу. Відписатися можна будь-коли</span></label> : null;
/** Посилання з листа #u=<ключ>: відписатися. Саме відкриття нічого не змінює, бо пошта сама перевіряє посилання */
export function Unsubscribe({ token }) {
  const { d, e, busy, done, reload, run } = useKey('get_promo', 'stop_promo', token);
  if (e?.code === 'NOT_FOUND') return <Letter title="Посилання не працює"><p class="p dim">Відкрийте його ще раз із листа. Якщо не допоможе, напишіть у заклад, і вас відпишуть.</p><a class="btn sec" {...href(BASE)}>На головну Hodynka</a></Letter>;
  if (!d) return <LetterBusy e={e} retry={reload} />;
  return d.on ? <Letter key="ask" title="Відписатися від листів?" seoTitle="Відписатися"><p class="p dim">«{unq(d.business)}» більше не надсилатиме вам запрошень і пропозицій. Листи про ваші записи приходитимуть, як і раніше.</p><Btn disabled={busy} onClick={run}>{busy ? 'Хвилинку' : 'Відписатися'}</Btn></Letter>
    : <Letter key="done" icon="check" title={done ? 'Готово, вас відписано' : 'Вас уже відписано'} seoTitle="Відписатися"><p class="p dim">Запрошень від «{unq(d.business)}» більше не буде. Якщо передумаєте, поставте позначку під час наступного запису.</p><a class="btn sec" {...href(bookUrl(d.slug))}>Сторінка запису</a></Letter>;
}
