// Міст між сторінкою і частиною оренди (src/web/stay/index.jsx → stay-<відбиток>.js). Вантажимо її, лише коли в закладу є місця.
// Усе, що ця частина бере зі сторінки, збирає build.mjs (модуль stay:host)
import { useEffect, useState } from 'preact/hooks'; import { Btn, Icon, Skeleton } from '../../shared/ui.jsx'; import { BASE } from '../lib.js';
let mod = null, wait = null;
const load = again => wait ||= import(BASE + __STAY__ + (again ? '?r=' + Date.now() : '')).then(m => { mod = m; return m; }, e => { wait = null; throw e; });
/** undefined = вантажиться, null = не вдалося */
export function useStay(on) {
  const [m, set] = useState(mod || undefined);
  useEffect(() => { if (on && !mod) load().catch(() => new Promise(r => setTimeout(r, 1200)).then(() => load(true))).then(set, () => set(null)); }, [on]);
  return on ? m || mod || m : null;
}
export function StayPart(p) {
  const m = useStay(true);
  if (m) return <m.Stay {...p} />;
  return m === null ? <div class="lay" style="justify-content:center"><div class="none" role="alert"><Icon n="wifi" s={28} /><h1 class="t1" style="margin-top:14px">Сторінка не завантажилася</h1><p class="p dim" style="margin:6px 0 20px">Перевірте інтернет і відкрийте її ще раз.</p><Btn class="dark m" onClick={() => location.reload()}>Оновити сторінку</Btn></div></div>
    : <div class="lay s1" aria-busy="true"><div class="side"><div class="sk hero" style="background:var(--mut)" /></div><div class="main"><div class="body" style="padding-top:72px"><Skeleton h={82} n={4} /></div></div></div>;
}
