// Приклад бізнесу з готовими даними: подивитися, як усе працює, ще до того, як вписувати своє. Окремий бізнес, для гостей закритий, видаляється в налаштуваннях.
import { rpc, uid } from '../../shared/api.js'; import { addDays, nowIn } from '../../shared/dates.js'; import { uuid } from './kit.jsx'; import { READY, spotFor } from './map-kit.js';

export const DEMO = 'Приклад: Лісовий хутір';
/** onStep: рядок про те, що саме робимо зараз. Повертає id нового бізнесу */
export async function makeDemo(owner, onStep = () => {}) {
  const [a, b, c, d, sauna, tub, gaz] = Array.from({ length: 7 }, uuid), P = { pets: true, kids: true }, cabin = (new_id, name, price, guests, x = {}) => ({ new_id, kind: 'cabin', by: 'night', name, price, guests, gap_min: 120, amenities: ['net', 'pot', 'shower', 'parking'], rules: P, ...x });
  onStep('Додаю будиночки');
  const r = await rpc('start_business', { p_name: DEMO, p_slug: 'pryklad-' + uid().replace(/-/g, '').slice(0, 8).toLowerCase(), p_sphere: 'rooms', p_owner_name: owner || 'Власник', p_address: null, p_phone: null, p_owner_works: false, p_units: [
    cabin(a, 'Будиночок 1', 2400, 4), cabin(b, 'Будиночок 2', 2400, 4, { min_nights: 2 }), cabin(c, 'Будиночок біля води', 3200, 6, { cleaning: 400 }), { new_id: d, kind: 'dome', by: 'night', name: 'Купол', price: 2900, guests: 2, gap_min: 120, amenities: ['net', 'flame'] },
    { new_id: sauna, kind: 'sauna', by: 'hour', name: 'Сауна', price: 800, guests: 6 }, { new_id: tub, kind: 'tub', by: 'hour', name: 'Чан', price: 0, guests: 4, access: 'stay', for_units: [c], guest_free: true }, { new_id: gaz, kind: 'gazebo', by: 'hour', name: 'Альтанка', price: 250, guests: 10 }] }), id = r.business_id, soft = f => f.catch(() => null);
  onStep('Малюю карту');
  await soft(rpc('save_business', { p_business_id: id, p: { online_enabled: false, setup: {}, territory: { on: true, live: true, style: null, items: READY[0][2] } } }));
  const pins = []; for (const u of [c, a, b, d, sauna, tub, gaz]) { const p = spotFor(READY[0][2], pins, u === tub ? [pins[0].x, pins[0].y] : [50, 48]); pins.push(p); await soft(rpc('save_unit', { p_business_id: id, p: { id: u, map: p } })); }
  await Promise.all([['Сніданок', 220, { meal: 'breakfast', icon: 'sun' }], ['Дрова', 150, { per: 'once', piece: 'пачка', max_qty: 10, icon: 'flame' }]].map(([name, price, x]) => soft(rpc('save_addon', { p_business_id: id, p: { name, price, ...x } }))));
  onStep('Заселяю гостей');
  const today = nowIn(r.tz || 'Europe/Kyiv').slice(0, 10), book = (unit_id, from, to, name, guests, x = {}) => soft(rpc('staff_stay', { p_business_id: id, p_client: { name: name + ' (приклад)', phone: null }, p: { unit_id, from: addDays(today, from), to: addDays(today, to), guests, kids: 0, ...x }, p_idempotency_key: uid() }));
  const here = await book(a, 0, 2, 'Оксана Вербова', 2), gone = await book(b, 0, 1, 'Тарас Мельник', 3); await book(c, 0, 3, 'Ірина Сокіл', 4, { kids: 1 }); await book(b, 3, 5, 'Марко Лисенко', 2); await book(b, 6, 9, 'Софія Гай', 4); await book(d, 1, 3, 'Юля Квітка', 2); await book(a, 5, 7, 'Андрій Бондар', 4);
  if (here) { await soft(rpc('add_payment', { p_visit_id: here.visit_id, p_amount: 1500, p_till: 'card', p_due: here.total })); await soft(rpc('stay_state', { p_visit_id: here.visit_id, p: { state: 'in' } })); }
  if (gone) { await soft(rpc('set_visit_paid', { p_visit_id: gone.visit_id, p_paid: true, p_till: 'cash' })); await soft(rpc('stay_state', { p_visit_id: gone.visit_id, p: { state: 'in' } })); await soft(rpc('stay_state', { p_visit_id: gone.visit_id, p: { state: 'out' } })); }
  return id;
}
