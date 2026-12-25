// Місце для оренди = прихована послуга + кімната, які створює база (018_stay). Тут, в одному місці, прибираємо їх зі списків
// послуг і залів, тож жоден старий екран їх не бачить. Повні списки лишаються в cfg.all: ними користується useMaps, коли треба назва за id.
export function tidy(cfg) {
  const b = cfg?.business, own = [...(b?.units || []), ...(b?.units_gone || [])]; if (!own.length) return cfg;
  const s = new Set(own.map(u => u.service_id)), r = new Set(own.map(u => u.resource_id));
  return { ...cfg, all: { services: cfg.services, rooms: cfg.rooms }, services: cfg.services.filter(x => !s.has(x.id)), rooms: cfg.rooms.filter(x => !r.has(x.id)) };
}
export const unitsOf = cfg => cfg?.business.units || [];
/** Заклад лише здає місця: послуг майстрів немає навіть в архіві. Щойно зʼявиться перша, розділи про майстрів повернуться самі */
export const onlyRent = cfg => !!cfg && !cfg.services.length && (unitsOf(cfg).length > 0 || cfg.business.sphere === 'rooms');
