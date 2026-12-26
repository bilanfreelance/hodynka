// Обʼєкт оренди = прихована послуга + кімната, які створює база (018_stay). Тут, в одному місці, прибираємо їх зі списків
// послуг і залів, тож жоден старий екран їх не бачить. Повні списки лишаються в cfg.all: ними користується useMaps, коли треба назва за id.
export function tidy(cfg) {
  const b = cfg?.business, own = [...(b?.units || []), ...(b?.units_gone || [])]; if (!own.length) return cfg;
  const s = new Set(own.map(u => u.service_id)), r = new Set(own.map(u => u.resource_id));
  return { ...cfg, all: { services: cfg.services, rooms: cfg.rooms }, services: cfg.services.filter(x => !s.has(x.id)), rooms: cfg.rooms.filter(x => !r.has(x.id)) };
}
export const unitsOf = cfg => cfg?.business.units || [];
/** Один рядок на обʼєкт: коли будиночок здають і на ночі, і на години, його погодинні умови лежать у полі hour, а не окремим рядком */
export const objectsOf = cfg => { const l = unitsOf(cfg), by = Object.fromEntries(l.map(u => [u.id, u])); return l.filter(u => !(u.by === 'hour' && by[u.pair])).map(u => u.pair && by[u.pair] ? { ...u, hour: by[u.pair] } : u); };
/** Обʼєкт, до якого належить рядок (для погодинного рядка парного будиночка це сам будиночок) */
export const objectOf = (cfg, id) => id == null ? undefined : objectsOf(cfg).find(u => u.id === id || u.hour?.id === id);
/** Заклад лише здає місця: послуг майстрів немає навіть в архіві. Щойно зʼявиться перша, розділи про майстрів повернуться самі */
export const onlyRent = cfg => !!cfg && !cfg.services.length && (unitsOf(cfg).length > 0 || cfg.business.sphere === 'rooms');
