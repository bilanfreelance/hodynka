// Аналітика: виручка, послуги, майстри, години.
import { Screen } from '../frame.jsx'; import { Empty } from '../../shared/ui.jsx'; import { withCfg } from '../biz/lib.jsx';
export const SCREENS = { stats: withCfg('Аналітика', () => <Screen back title="Аналітика"><Empty title="Скоро" /></Screen>, { can: a => a.isAdmin }) };
