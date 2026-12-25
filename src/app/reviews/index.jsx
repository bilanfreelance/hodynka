// Відгуки клієнтів.
import { Screen } from '../frame.jsx'; import { Empty } from '../../shared/ui.jsx'; import { withCfg } from '../biz/lib.jsx';
export const SCREENS = { reviews: withCfg('Відгуки', () => <Screen back title="Відгуки"><Empty title="Скоро" /></Screen>, { can: a => a.isDesk }) };
/** На екрані запису: оцінка клієнта, якщо вже є. v.review */
export const VisitReview = () => null;
