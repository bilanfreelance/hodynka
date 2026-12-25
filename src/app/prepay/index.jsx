// Передоплата під час запису.
import { Screen } from '../frame.jsx'; import { Empty } from '../../shared/ui.jsx'; import { withCfg } from '../biz/lib.jsx';
export const SCREENS = { prepay: withCfg('Передоплата', () => <Screen back title="Передоплата"><Empty title="Скоро" /></Screen>, { can: a => a.isOwner }) };
/** На екрані запису: сплачено онлайн або чекаємо на оплату. v.prepaid, v.pay_until */
export const PrepayLine = () => null;
