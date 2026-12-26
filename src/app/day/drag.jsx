// Перетягнути запис мишкою на інший час, день або до іншого майстра. Спершу питаємо, зайняте місце запис не приймає
import { useEffect, useRef, useState } from 'preact/hooks';
import { rpc } from '../../shared/api.js'; import { diffDays, dm, hm, toUtc, WDF, wd } from '../../shared/dates.js'; import { Btn, Sheet, toast } from '../../shared/ui.jsx';
import { useApp } from '../store.jsx'; import { SmsSheet, TEXTS, isOver, say } from './util.jsx';

/** Стовпці мають data-col (id майстра, у тижні порожньо) і data-date. A: перша хвилина сітки, HH: пікселів на годину, bl: блоки, off(date): закритий час */
export function useDrag({ A, B, HH, bl, off, cols }) {
  const { wide, now, isDesk, cfg } = useApp(), [g, setG] = useState(null), [drop, setDrop] = useState(null), cur = useRef(), box = useRef({}); box.current = { A, B, HH, bl, off, cols };
  const can = b => wide && !b.v.part && !b.v.stay && b.v.status === 'confirmed' && !isOver(b.v, now) && (isDesk || b.v.items.every(i => i.resources.every(r => r.kind !== 'staff' || r.id === cfg.me.resource_id)));
  const spot = (ev, s) => {
    const { A, B, HH, bl, off, cols } = box.current, el = document.elementsFromPoint(ev.clientX, ev.clientY).find(e => e.dataset?.date); if (!el) return null;
    const r = el.getBoundingClientRect(), len = s.b.b - s.b.a, m = Math.max(A, Math.min(Math.max(A, B - len), Math.round((A + (ev.clientY - s.dy - r.top) / HH * 60) / 15) * 15)), c = el.dataset.col, to = c && c !== s.b.col ? cols.find(x => x.id === c) : null, date = el.dataset.date, col = to ? to.id : s.b.col, one = new Set(s.b.v.items.flatMap(i => i.resources).filter(x => x.kind === 'staff').map(x => x.id)).size === 1;
    const over = l => l.some(x => x.a < m + len && x.b > m), wrong = to && (to.kind !== 'staff' || !one || !isDesk), past = `${date}T${hm(m)}` < now;
    const why = wrong ? 'Сюди не переноситься' : past ? 'Цей час уже минув' : over(bl.filter(x => x.date === date && x.col === col && x.v.visit_id !== s.b.v.visit_id)) || over((off(date) || []).filter(x => x.resource_id === col)) ? 'Тут уже зайнято' : '';
    return { left: r.left, width: r.width, top: r.top + (m - A) / 60 * HH, height: Math.max(26, len / 60 * HH - 3), m, date, to, why, same: date === s.b.date && m === s.b.a && !to };
  };
  const down = b => can(b) ? { class: ' grab', onPointerDown: ev => { if (ev.button || ev.pointerType !== 'mouse') return; cur.current = { b, x: ev.clientX, y: ev.clientY, dy: ev.clientY - ev.currentTarget.getBoundingClientRect().top }; } } : {};
  useEffect(() => {
    const move = ev => { const s = cur.current; if (!s) return; if (!s.on) { if (Math.hypot(ev.clientX - s.x, ev.clientY - s.y) < 6) return; s.on = true; document.body.classList.add('dragging'); } ev.preventDefault(); s.at = spot(ev, s); setG(s.at && { ...s.at, b: s.b }); };
    const end = ok => { const s = cur.current; cur.current = null; document.body.classList.remove('dragging'); setG(null); if (!s?.on) return; const stop = e => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true), 60); if (ok !== true || !s.at || s.at.same) return; if (s.at.why) return toast(s.at.why); setDrop({ b: s.b, at: s.at }); };
    const up = () => end(true), key = e => { if (e.key === 'Escape' && cur.current?.on) { e.stopPropagation(); end(); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', end); addEventListener('keydown', key, true);
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', end); removeEventListener('keydown', key, true); document.body.classList.remove('dragging'); };
  }, []);
  return [down, <>{g && <div class={'dg' + (g.why ? ' bad' : '')} style={{ left: g.left, top: g.top, width: g.width, height: g.height }}>{g.why || `${hm(g.m)}–${hm(g.m + g.b.b - g.b.a)}`}{g.height > 40 && <span class="cut">{g.b.v.client_name}</span>}</div>}{drop && <DropSheet {...drop} onClose={() => setDrop(null)} />}</>];
}
function DropSheet({ b, at, onClose }) {
  const { tz, touch, cfg } = useApp(), { v } = b, [busy, setBusy] = useState(false), [told, setTold] = useState(null), [outside, setOut] = useState(false);
  const base = Date.parse(v.local_start + ':00Z') + ((diffDays(b.date, at.date) * 1440) + at.m - b.a) * 6e4, local = new Date(base).toISOString().slice(0, 16), from = at.to && v.items.flatMap(i => i.resources).find(r => r.kind === 'staff')?.id;
  const save = async () => { setBusy(true); try { const r = await rpc('visit_drag', { p_visit_id: v.visit_id, p_new_start: toUtc(local, tz), p_from: from || null, p_to: at.to?.id || null, p_expected_version: v.version, p_allow_outside_hours: outside }); touch(); if (v.client_phone) setTold(r); else { toast('Запис перенесено'); onClose(); } } catch (e) { setBusy(false); if (e.code === 'OUTSIDE_HOURS' && !outside) return setOut(true); toast(e.code === 'SLOT_TAKEN' ? 'Не вміщається: зайнятий майстер, кабінет або пауза між записами' : say(e)); if (e.code === 'VERSION_CONFLICT') { touch(); onClose(); } } };
  if (told) return <SmsSheet title="Перенесено. Повідомити клієнта?" phone={v.client_phone} name={v.client_name} text={TEXTS.moved({ ...v, ...told }, cfg.business)} onClose={onClose} />;
  return <Sheet title="Перенести запис?" sub={v.client_name} onClose={onClose} footer={<><Btn kind="sec" class="grow" onClick={onClose}>Лишити</Btn><Btn class="grow" busy={busy} onClick={save}>{outside ? 'Усе одно перенести' : 'Перенести'}</Btn></>}><div style="line-height:26px;padding:0 4px"><p class="dim">Було: {WDF[wd(v.local_start) - 1].toLowerCase()}, {dm(v.local_start)}, {v.local_start.slice(11, 16)}</p><p class="t1">Стане: {WDF[wd(local) - 1].toLowerCase()}, {dm(local)}, {local.slice(11)}{at.to && `, ${at.to.name}`}</p>{outside && <p class="sm" style="margin-top:8px;color:var(--red)">Це поза робочими годинами.</p>}</div></Sheet>;
}
