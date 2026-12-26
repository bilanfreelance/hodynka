// Що стоїть на карті разом. Однакова логіка для власника й гостя:
// номери готелю живуть у своїй будівлі (одна позначка), чан чи сауна одного житла стоять малим значком біля нього.
export const SLEEP = ['cabin', 'flat', 'bed', 'bunk', 'dome', 'tent'];
/** До чого привʼязаний погодинний обʼєкт: id житла або його будівлі. Спільний для кількох або для всіх стоїть сам, тоді null */
export function hostOf(u, units, houses = []) {
  if (u.by !== 'hour' || u.shared || u.access === 'free' || !u.for_units?.length) return null; const s = new Set();
  for (const id of u.for_units) { const x = units.find(y => y.id === id); if (x) s.add(houses.some(h => h.id === x.house_id) ? x.house_id : x.id); }
  return s.size === 1 ? [...s][0] : null;
}
/** Входить у ціну свого житла: окремо часу не просить. Те саме правило, що internal.sole у базі */
/** Лише до проживання і лише за добу: окремо на години не бронюють */
export const dayOnlyStay = u => !u.shared && u.access === 'stay' && u.ticket === 'day';
/** Беруть лише ті, хто проживає: окремого запису на години немає */
export const stayOnly = (u, units) => u.by === 'hour' && u.access === 'stay' && units.some(x => x.by === 'night');
/** Житло, біля якого стоїть обʼєкт і для чиїх гостей він */
export const homeOf = (u, units) => u.for_units?.length === 1 ? units.find(x => x.id === u.for_units[0]) : undefined;
export const isSole = u => u.by === 'hour' && !u.shared && u.access === 'stay' && !!u.guest_free && u.for_units?.length === 1;
/** Чан за добу: гість бере його на все проживання */
export const isWhole = u => !u.shared && u.ticket === 'day';
/** Як це бере той, хто проживає: на години, за добу (разом із ночами), а буває, що і так, і так. Ціни для нього: stay_price і day_price, коли вони є */
export const hourly = h => !!h.shared || h.ticket !== 'day', daily = h => !h.shared && (h.ticket === 'day' || h.day_price != null), hourPrice = h => h.stay_price ?? h.price, dayPrice = h => h.day_price ?? h.price;
/** Стоїть біля одного житла: у картці цього житла воно перше */
export const isOwn = (h, stay) => h.by === 'hour' && !h.shared && h.access !== 'free' && h.for_units?.length === 1 && h.for_units[0] === stay.id;
/** units без повторів → [{id, u | house + rooms, map, sats: [обʼєкти поруч]}]. map.own: власник відʼєднав чан на карті, тоді він стоїть окремо */
export function layout(units, houses = []) {
  const H = houses.filter(h => units.some(u => u.house_id === h.id)), nodes = [...H.map(h => ({ id: h.id, house: h, rooms: units.filter(u => u.house_id === h.id), map: h.map, sats: [] })), ...units.filter(u => !H.some(h => h.id === u.house_id)).map(u => ({ id: u.id, u, map: u.map, sats: [] }))];
  for (const u of units) { const id = !u.map?.own && hostOf(u, units, H), n = id && nodes.find(x => x.id === id), me = n?.map && nodes.findIndex(x => x.id === u.id); if (n?.map && me >= 0) { n.sats.push(u); nodes.splice(me, 1); } }
  return nodes;
}
/** Де на карті обʼєкт id: сам, у будівлі або поруч із житлом */
export const nodeOf = (nodes, id) => nodes.find(n => n.id === id || n.rooms?.some(r => r.id === id) || n.sats.some(s => s.id === id));
export const WORD = { tub: 'чан', sauna: 'сауна', gazebo: 'альтанка', pool: 'басейн', lake: 'озеро', hall: 'зал', court: 'корт' };
/** «+ чан, сауна»: що стоїть поруч */
export const plusText = sats => sats.length ? '+ ' + [...new Set(sats.map(s => WORD[s.kind] || s.name))].join(', ') : '';
/** Чий підпис важливіший, коли місця мало: житло, погодинне, тоді все, що лише показуємо */
export const rankOf = n => n.house || n.u.by === 'night' ? 0 : n.u.access === 'free' ? 2 : 1;
