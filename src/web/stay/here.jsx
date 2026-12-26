// «Ваш будиночок тут»: та сама карта, але яскраве лише своє, решта ледь видно. Якщо намальовано вʼїзд і доріжки, показуємо шлях
import { useMemo } from 'preact/hooks';
import { Pin, Territory } from '../../shared/territory.jsx'; import { way } from '../../shared/territory-way.js'; import { photoUrl } from '../../shared/photo.jsx';
import { kindIcon } from './kit.jsx';

const H = 1.25, line = l => 'M' + l.map(([x, y]) => `${x.toFixed(1)} ${(y * H).toFixed(1)}`).join('L');
/** ids: перший головний (сюди й шлях), решта теж ваші: чан, басейн. Немає на карті: нічого не показуємо */
export function Here({ biz, ids, title }) {
  const T = biz?.territory, us = biz?.units || [], pair = u => u && (u.map || us.find(x => x.id === u.pair)?.map), mine = ids.map(id => us.find(u => u.id === id)).filter(pair), main = mine[0], at = pair(main), sheet = at?.m ? T?.more?.find(m => m.id === at.m) : T, m = at?.m;
  const path = useMemo(() => sheet && !sheet.photo && at ? way(sheet.items || [], at) : null, [sheet, at?.x, at?.y]);
  if (!T || !sheet || !main) return null;
  const list = us.filter(u => u.map && u.map.m === m && !(u.by === 'hour' && us.some(x => x.id === u.pair && x.map)));
  return <section aria-label="Карта території"><div class="sech"><h2 class="h2">{title || `${main.name}: ви тут`}</h2></div><div class="su-m su-here"><Territory t={sheet} live photo={sheet.photo && photoUrl(sheet.photo)} many={list.length} keep={list.map(u => [u.map.x, u.map.y])} pins={list.map(u => ({ id: u.id, x: u.map.x, y: u.map.y, text: u.name }))}>
    {at => <>{path && <svg class="tr-way" viewBox="0 0 100 125" aria-hidden="true"><path d={line(path)} class="a" /><path d={line(path)} class="b" /></svg>}
    {list.map(u => { const on = mine.some(x => x.id === u.id || x.id === u.pair || x.pair === u.id); return <Pin key={u.id} at={at(u)} icon={kindIcon(u.kind)} name={u.name} label={u.name} sel={on} class={on ? '' : 'faint'} tabIndex={on ? 0 : -1} />; })}</>}</Territory></div>
    {path && <p class="sm dim" style="margin:10px 4px 0">Пунктир показує шлях від вʼїзду</p>}</section>;
}
