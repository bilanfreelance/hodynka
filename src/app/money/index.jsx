// Гроші: прибуток, витрати, зарплата. Лише власник.
import { Screen } from '../frame.jsx'; import { Empty } from '../../shared/ui.jsx'; import { withCfg } from '../biz/lib.jsx';
export const SCREENS = { money: withCfg('Гроші', () => <Screen back title="Гроші"><Empty title="Скоро" /></Screen>, { can: a => a.isOwner }) };
