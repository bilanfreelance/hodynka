// Хто давно не був.
import { Screen } from '../frame.jsx'; import { Empty } from '../../shared/ui.jsx'; import { withCfg } from '../biz/lib.jsx';
export const SCREENS = { lapsed: withCfg('Час повернутися', () => <Screen back title="Час повернутися"><Empty title="Скоро" /></Screen>, { can: a => a.isDesk }) };
/** На екрані «Клієнти»: скільки людей давно не було */
export const LapsedLink = () => null;
