// «Ваш будиночок тут»: та сама карта, але яскраве лише своє, решта ледь видно. Якщо намальовано вʼїзд і доріжки, показуємо шлях
import { useMemo } from 'preact/hooks';
import { Territory } from '../../shared/territory.jsx'; import { way } from '../../shared/territory-way.js'; import { photoUrl } from '../../shared/photo.jsx';
import { layout, nodeOf, rankOf } from '../../shared/territory-groups.js'; import { kindIcon } from './kit.jsx';

const H = 1.25, line = (l, R) => 'M' + l.map(p => R ? R.to(...p) : p).map(([x, y]) => `${x.toFixed(1)} ${(y * H).toFixed(1)}`).join('L');
/** ids: перший головний (сюди й шлях), решта теж ваші: чан, басейн. Немає на карті: нічого не показуємо */
export function Here({ biz, ids, title }) {
  const T = biz?.territory, us = (biz?.units || []).filter(u => !(u.by === 'hour' && (biz?.units || []).some(x => x.id === u.pair))), all = biz?.units || [], own = id => { const u = all.find(x => x.id === id); return u && (us.find(x => x.id === u.id) || us.find(x => x.id === u.pair)); }, mine = ids.map(own).filter(Boolean), nodes = layout(us, biz?.houses || []).filter(n => n.map), home = mine.map(u => nodeOf(nodes, u.id)).filter(Boolean), node = home[0], at = node?.map, sheet = at?.m ? T?.more?.find(m => m.id === at.m) : T, m = at?.m || null, main = mine.find(u => nodeOf(nodes, u.id));
  const path = useMemo(() => sheet && !sheet.photo && at ? way(sheet.items || [], at) : null, [sheet, at?.x, at?.y]);
  if (!T || !sheet || !main) return null;
  const list = nodes.filter(n => (n.map.m || null) === m), on = u => mine.some(x => x.id === u.id), pins = list.map(n => { const yes = home.includes(n), u = n.u || n.house; return { id: n.id, rank: rankOf(n), pool: n.u?.kind === 'pool', x: n.map.x, y: n.map.y, keep: yes, label: u.name, sub: yes && n.rooms ? n.rooms.filter(on).map(r => r.name).join(', ') : '', p: { icon: n.u ? kindIcon(n.u) : 'hotel', pic: n.u?.photos?.[0], sel: yes, class: yes ? '' : 'faint', tabIndex: yes ? 0 : -1 }, sats: n.sats.map(s => ({ id: s.id, p: { icon: kindIcon(s), name: s.name, sel: on(s), class: yes || on(s) ? '' : 'faint', tabIndex: -1 } })) }; });
  return <section aria-label="Карта території" style="margin-top:20px"><div class="sech"><h2 class="h2">{title || `${main.name}: ви тут`}</h2></div><div class="su-m su-here"><Territory t={sheet === T ? T : { ...sheet, style: T.style, season: T.season, hour: T.hour, fall: T.fall, live: T.live }} live zoom hints photo={sheet.photo && photoUrl(sheet.photo)} keep={list.map(n => [n.map.x, n.map.y])} pins={pins}
    art={path && ((k, R) => <svg class="tr-way" viewBox="0 0 100 125" aria-hidden="true"><path d={line(path, R)} class="a" /><path d={line(path, R)} class="b" /></svg>)} /></div>
    {path && <p class="sm dim" style="margin:10px 4px 0">Пунктир показує шлях від вʼїзду</p>}</section>;
}
