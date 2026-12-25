// Згода на листи з пропозиціями: окрема від згоди на обробку даних, за замовчуванням вимкнена
import { Icon } from '../../shared/ui.jsx';
export const PromoAgree = ({ f, put }) => f.email.trim() ? <label class="ok" style="margin-top:4px"><input id="promo" type="checkbox" checked={!!f.promo} onChange={e => put({ promo: e.currentTarget.checked })} /><i><Icon n="check" s={18} w={2.2} /></i><span>Надсилайте мені нагадування й пропозиції закладу. Відписатися можна будь-коли</span></label> : null;
/** Посилання з листа #u=<ключ>: відписатися */
export const Unsubscribe = () => null;
