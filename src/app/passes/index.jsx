// Абонементи, сертифікати, знижки.
import { Screen } from '../frame.jsx'; import { Empty } from '../../shared/ui.jsx'; import { withCfg } from '../biz/lib.jsx';
export const SCREENS = { passes: withCfg('Абонементи', () => <Screen back title="Абонементи"><Empty title="Скоро" /></Screen>, { can: a => a.isDesk }) };
