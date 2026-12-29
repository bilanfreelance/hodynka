// Дві великі анімації на весь екран: перше відкриття сторінки й «Заброньовано!». Шар живе поза сторінкою, тому переживає перехід від форми до бронювання
import { render } from 'preact'; import { useEffect, useRef, useState } from 'preact/hooks';
import { store } from '../shared/api.js'; import { Lily, calm, cx } from '../shared/ui.jsx'; import { chime } from './cheer.jsx'; import { EMBED } from './lib.js'; import { coverClass, isPhoto } from '../shared/photo.jsx';

const wait = ms => new Promise(r => setTimeout(r, ms)), box = el => { const r = el?.getBoundingClientRect(); return r?.width > 20 && r.bottom > 0 && r.top < innerHeight ? r : null; };
const clip = r => r ? `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round ${Math.min(28, r.height / 2)}px)` : 'inset(0 0 0 0 round 0px)';
let host = null, set = null, cur = null;
const PARTS = Array.from({ length: 12 }, (_, i) => i);

function Layer({ first }) {
  const [s, put] = useState(first), fl = useRef(); set = p => put(x => ({ ...x, ...p }));
  // Квітка летить туди, де стоятиме на сторінці
  const t = s.land && fl.current && (() => { const a = fl.current.parentElement.getBoundingClientRect(), b = s.land; return `translate(${b.left + b.width / 2 - a.left - a.width / 2}px,${b.top + b.height / 2 - a.top - a.height / 2}px) scale(${b.width / a.width})`; })();
  return <div class={cx('show', s.cls, s.kind, s.gone && 'gone')} style={{ clipPath: s.clip }} aria-hidden="true" onClick={() => s.skip?.()}>
    <div class="show-in"><div class="show-f"><div ref={fl} class={cx('show-l', s.breath && 'br')} style={t ? { transform: t } : null}><Lily size={240} class={cx('lily', s.spin && 'spinin')} open={s.open} check={s.check} front="var(--cfront,#fff)" core="var(--ccore,var(--lem))" /></div>{s.burst && <span class="show-b">{PARTS.map(i => <i key={i} style={{ '--r': i * 30 + 15 + 'deg' }} />)}</span>}</div>
      <div class={cx('show-t', s.text && 'on')}><b translate={s.kind === 'open' ? 'no' : undefined}>{s.title}</b><span>{s.sub}</span></div></div></div>;
}
const up = first => { close(); host = document.createElement('div'); document.body.append(host); render(<Layer first={first} />, host); };
const close = () => { if (host) { render(null, host); host.remove(); host = null; set = null; } document.documentElement.classList.remove('showing'); };
/** Пелюстки одна за одною; жовта остання */
const bloom = async (from, to, ms, me) => { const d = from < to ? 1 : -1; for (let n = from; n !== to; n += d) { if (cur !== me) return; set?.({ open: n + d }); await wait(ms); } };
/** Шар стискається до блока на сторінці й віддає їй місце */
async function land(me, block, flower, open) {
  if (cur !== me) return; const b = box(block), f = box(flower); if (!b) { set?.({ gone: true }); await wait(320); if (cur === me) { cur = null; close(); } return; }
  document.documentElement.classList.add('arrive'); setTimeout(() => document.documentElement.classList.remove('arrive'), 1500);
  set?.({ clip: clip(b), text: false, land: f, open, burst: false }); await wait(820); set?.({ gone: true }); await wait(260); if (cur === me) { cur = null; close(); }
}
const until = async (find, ms) => { for (const t = Date.now(); Date.now() - t < ms;) { const x = find(); if (x) return x; await wait(40); } return null; };

// ---------- перше відкриття сторінки ----------
let opened = null;
/** Перший візит: близько двох секунд. Далі лише тоді, коли сторінка ще вантажиться. Повертає true, якщо шар уже на екрані */
export function useOpening(slug, biz) {
  useEffect(() => {
    if (EMBED || opened === slug || document.querySelector('.show')) return; opened = slug; const seen = store.get('hdk.seen.' + slug), me = cur = {};
    const find = () => { const s = document.querySelector('.stp'), v = s?.querySelector('.stp-f svg'); if (v && box(v)) return [s, v, 4]; const h = document.querySelector('.hero:not(.sk)'); return h ? [h, h.querySelector(':scope>svg'), document.querySelector('.stp.led') ? 4 : 12] : document.querySelector('.stp,.none') ? [] : null; };
    (async () => {
      if (seen || calm()) { await wait(350); if (find()) { cur = cur === me ? null : cur; return; } }
      if (cur !== me) return; up({ kind: 'open', clip: clip(), open: 0, spin: !calm(), text: false, cls: '', title: '', sub: '', skip: () => { me.skip = true; } }); const t0 = Date.now();
      await wait(60); const b = await until(() => name.current, 30000); if (cur !== me) return; if (b === true || !b) { set?.({ gone: true }); await wait(300); cur = null; return close(); }
      set?.({ cls: coverClass(isPhoto(b.cover) ? null : b.cover), title: b.name, sub: 'працює на Hodynka', text: true });
      await bloom(0, 12, calm() || seen ? 30 : 75, me); store.set('hdk.seen.' + slug, 1);
      const got = await until(find, 20000); await document.fonts?.ready; if (!seen) await until(() => me.skip || Date.now() - t0 > 1750, 2000); await land(me, got?.[0], got?.[1], got?.[2] ?? 12);
    })();
  }, [slug]);
  const name = useRef(null); name.current = biz ? biz.missing ? true : biz : null;
}
/** Сторінка не відкрилася: шар не має закривати помилку */
export const dropOpening = () => { if (cur && document.querySelector('.show.open')) { cur = null; close(); } };

// ---------- «Заброньовано!» ----------
let from = null;
/** Кнопка розростається на весь екран; пелюстки дихають, поки чекаємо на відповідь сервера */
export function cheerStart(btn, cover) {
  if (EMBED === 'inline') return; const me = cur = { t: Date.now() }; from = clip(box(btn)); up({ kind: 'yes wait', clip: from, open: 0, breath: true, cls: coverClass(isPhoto(cover) ? null : cover), text: false });
  document.documentElement.classList.add('showing'); requestAnimationFrame(() => requestAnimationFrame(() => cur === me && set?.({ clip: clip(), kind: 'yes' })));
}
/** Не вийшло: назад у кнопку, дані форми на місці */
export async function cheerFail() { if (!cur || !document.querySelector('.show.yes')) return; const me = cur; cur = null; set?.({ clip: from || clip(), kind: 'yes wait', gone: Date.now() - me.t > 500 }); await wait(450); if (!cur) close(); }
/** Готово, але святкувати ще нічого: черга чи очікування оплати */
export async function cheerQuiet() { if (!cur) return; const me = cur; await until(() => document.querySelector('.hero.done:not(.sk)'), 4000); set?.({ gone: true }); await wait(320); if (cur === me) { cur = null; close(); } }
/** Сервер підтвердив. Без попереднього cheerStart (повернулися з оплати) починаємо з центру */
export async function cheerDone(title, sub, cover) {
  if (EMBED === 'inline') return; if (!cur || !document.querySelector('.show.yes')) cheerStart(null, cover); const me = cur; let skip = false; const quick = calm();
  await wait(Math.max(0, 560 - (Date.now() - me.t))); if (cur !== me) return; set?.({ breath: false, spin: !quick, title, sub, skip: () => { skip = true; } }); await bloom(0, 12, quick ? 0 : 70, me); if (cur !== me) return; chime(); set?.({ check: true, burst: !quick, text: true });
  await until(() => skip, 1350); const h = await until(() => document.querySelector('.hero.done:not(.sk)'), 4000); if (h) window.scrollTo(0, 0); await land(me, h, h?.querySelector(':scope>svg'), 12);
}
