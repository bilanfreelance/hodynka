// «Ваш будиночок тут»: та сама карта, але яскраве лише своє, решта ледь видно. Якщо намальовано вʼїзд і доріжки, показуємо шлях
import { useMemo } from 'preact/hooks';
import { Territory } from '../../shared/territory.jsx'; import { branches, way } from '../../shared/territory-way.js'; import { photoUrl } from '../../shared/photo.jsx';
import { layout, nodeOf, rankOf } from '../../shared/territory-groups.js'; import { kindIcon } from './kit.jsx'; import { sheetOf, sheetsOf } from './places.jsx';

const H = 1.25, line = (l, R) => 'M' + l.map(p => R ? R.to(...p) : p).map(([x, y]) => `${x.toFixed(1)} ${(y * H).toFixed(1)}`).join('L');
/** ids: перший головний, решта теж ваші: інші будиночки, чан, басейн. Шлях веде до кожного. Немає на карті: нічого не показуємо */
export function Here({ biz, ids, title }) {
  const all = biz?.units || [], ms = [...new Set(ids.map(id => all.find(u => u.id === id)).filter(Boolean).map(u => sheetOf(biz, u)?.id || null))];
  return ms.map((m, i) => <Part key={m || 'main'} {...{ biz, ids, m }} title={ms.length > 1 ? `${title || 'Ваше місце тут'}: ${sheetsOf(biz).find(x => x.id === m)?.name}` : title} />);
}
function Part({ biz, ids, title, m }) {
  const T = biz?.territory, us = (biz?.units || []).filter(u => !(u.by === 'hour' && (biz?.units || []).some(x => x.id === u.pair))), all = biz?.units || [], own = id => { const u = all.find(x => x.id === id); return u && (us.find(x => x.id === u.id) || us.find(x => x.id === u.pair)); }, mine = ids.map(own).filter(Boolean), nodes = layout(us, biz?.houses || []).filter(n => n.map), home = mine.map(u => nodeOf(nodes, u.id)).filter(Boolean), node = home.find(n => (n.map.m || null) === m), sheet = m ? T?.more?.find(x => x.id === m) : T, main = node && mine.find(u => nodeOf(nodes, u.id) === node);
  // Шлях до кожного вашого місця на цій карті: спільну частину малюємо раз, далі відгалуження
  const goals = home.filter(n => (n.map.m || null) === m).map(n => n.map), paths = useMemo(() => { const l = sheet && !sheet.photo ? goals.map(p => way(sheet.items || [], p)).filter(Boolean) : []; return l.length ? [branches(l), l.length] : null; }, [sheet, goals.map(p => p.x + ',' + p.y).join()]);
  const path = paths?.[0]; if (!T || !sheet || !main) return null;
  const list = nodes.filter(n => (n.map.m || null) === m), on = u => mine.some(x => x.id === u.id), pins = list.map(n => { const yes = home.includes(n), u = n.u || n.house; return { id: n.id, rank: rankOf(n), pool: n.u?.kind === 'pool', x: n.map.x, y: n.map.y, keep: yes, label: u.name, sub: yes && n.rooms ? n.rooms.filter(on).map(r => r.name).join(', ') : '', p: { icon: n.u ? kindIcon(n.u) : 'hotel', pic: n.u?.photos?.[0], sel: yes, class: yes ? '' : 'faint', tabIndex: yes ? 0 : -1 }, sats: n.sats.map(s => ({ id: s.id, p: { icon: kindIcon(s), name: s.name, sel: on(s), class: yes || on(s) ? '' : 'faint', tabIndex: -1 } })) }; });
  return <section aria-label="Карта території" style="margin-top:20px"><div class="sech"><h2 class="h2">{title || `${main.name}: ви тут`}</h2></div><div class="su-m su-here"><Territory t={sheet === T ? T : { ...sheet, style: T.style, season: T.season, hour: T.hour, fall: T.fall, live: T.live }} live zoom hints photo={sheet.photo && photoUrl(sheet.photo)} keep={list.map(n => [n.map.x, n.map.y])} pins={pins}
    art={path && ((k, R) => <svg class="tr-way" viewBox="0 0 100 125" aria-hidden="true">{['a', 'b'].map(c => path.map((l, i) => <path d={line(l, R)} class={c} key={c + i} />))}</svg>)} /></div>
    {path && <p class="sm dim" style="margin:10px 4px 0">{goals.length > 1 && paths[1] === goals.length ? 'Пунктир показує шлях від вʼїзду до кожного вашого місця' : 'Пунктир показує шлях від вʼїзду'}</p>}</section>;
}
