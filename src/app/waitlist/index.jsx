// Лист очікування.
import { Screen } from '../frame.jsx'; import { Empty } from '../../shared/ui.jsx'; import { withCfg } from '../biz/lib.jsx';
export const SCREENS = { waitlist: withCfg('Лист очікування', () => <Screen back title="Лист очікування"><Empty title="Скоро" /></Screen>, { can: a => a.isDesk }) };
/** На екрані «Сьогодні»: є вільний час для когось із черги */
export const WaitHint = () => null;
