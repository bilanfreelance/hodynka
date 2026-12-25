// Фото працівника: вибір файлу, кадрування в круг, заміна й прибирання.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useMaps } from '../store.jsx'; import { Avatar, Btn, Icon, Sheet, Spin, tint, toast } from '../../shared/ui.jsx';
import { crop, photoUrl } from '../../shared/photo.jsx'; import { files } from '../../shared/api.js'; import { attempt, fresh, oops, rpc, useLive, usePick } from './lib.jsx';

const S = 280, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Кадр: тягнути пальцем, наближати двома пальцями, повзунком або коліщатком */
function Crop({ file, onClose, onDone }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]), img = useRef(), box = useRef(), pts = useRef(new Map()), [at, set] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const fix = (a, z = a.z, cx = S / 2, cy = S / 2) => { z = clamp(z, 1, 5); const q = z / a.z, w = a.w * z, h = a.h * z; return { ...a, z, x: clamp(cx - (cx - a.x) * q, S - w, 0), y: clamp(cy - (cy - a.y) * q, S - h, 0) }; };
  const load = () => { const w = img.current.naturalWidth, h = img.current.naturalHeight; if (!w || !h) return bad(); const k = S / Math.min(w, h); set({ w: w * k, h: h * k, k, z: 1, x: (S - w * k) / 2, y: (S - h * k) * .25 }); };     // на портретах обличчя ближче до верху
  const bad = () => { oops(new Error('BAD_IMAGE')); onClose(); };
  const spot = e => { const r = box.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = e => { box.current.setPointerCapture(e.pointerId); pts.current.set(e.pointerId, spot(e)); };
  const move = e => { const m = pts.current, was = m.get(e.pointerId); if (!was || !at) return; const now = spot(e), other = [...m].find(([id]) => id !== e.pointerId)?.[1]; m.set(e.pointerId, now);
    set(a => other ? fix(a, a.z * Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2) : fix({ ...a, x: a.x + now[0] - was[0], y: a.y + now[1] - was[1] })); };
  const up = e => pts.current.delete(e.pointerId);
  useLayoutEffect(() => { const el = box.current, f = e => { e.preventDefault(); set(a => a && fix(a, a.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), ...spot(e))); }; el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f); }, []);
  const key = e => { const d = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]; if (d) { e.preventDefault(); set(a => a && fix({ ...a, x: a.x + d[0], y: a.y + d[1] })); } };
  const save = async () => { if (busy) return; setBusy(true); const k = at.k * at.z; try { await onDone(await crop(img.current, -at.x / k, -at.y / k, S / k)); } catch (e) { oops(e); } finally { setBusy(false); } };
  return <Sheet title="Обличчя в кадрі" sub="Посунь і наблизь фото" onClose={onClose} footer={<Btn class="grow" disabled={!at} busy={busy} onClick={save}>Готово</Btn>}>
    <div class="fcb" ref={box} tabIndex={0} role="img" aria-label="Кадр фото, рухай стрілками" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}><img ref={img} src={url} alt="" draggable={false} onLoad={load} onError={bad} style={at ? { width: at.w, height: at.h, transform: `translate(${at.x}px,${at.y}px) scale(${at.z})` } : { opacity: 0 }} /><i /></div>
    <label class="fcz"><Icon n="user" s={16} /><input type="range" min="1" max="5" step=".01" value={at?.z || 1} aria-label="Наблизити" onInput={e => { const z = +e.currentTarget.value; set(a => a && fix(a, z)); }} /><Icon n="user" s={26} /></label>
  </Sheet>;
}

/** Велике фото, яке можна змінити. s: працівник із app_config */
export function FacePick({ a, s, size = 72, label }) {
  const t = tint(useMaps().staffIndex(s.id)), live = useLive(), [file, setFile] = useState(null), [menu, setMenu] = useState(false), [busy, setBusy] = useState(false), [input, pick] = usePick(([f]) => { setMenu(false); setFile(f); });
  const put = async photo => { const r = await rpc('set_staff_photo', { p_resource_id: s.id, p_photo: photo }); await a.reload(); if (r.old && r.old !== photo) files.drop([r.old]).catch(() => {}); };
  const done = async blob => {
    setBusy(true); const path = fresh(a.biz.id, 'face');
    try { await files.put(path, blob); try { await put(path); } catch (e) { files.drop([path]).catch(() => {}); throw e; } toast('Фото додано, клієнти вже бачать'); live.current && setFile(null); }
    finally { live.current && setBusy(false); }
  };
  const drop = async () => { setMenu(false); setBusy(true); await attempt(() => put(null), 'Фото прибрано'); live.current && setBusy(false); };
  return <>{input}<button type="button" class="fcp press" aria-label={`${s.photo ? 'Змінити фото' : 'Додати фото'}: ${s.name}`} disabled={busy} onClick={() => s.photo ? setMenu(true) : pick()}><Avatar name={s.name} s={size} bg={t[0]} fg={t[1]} photo={s.photo} /><span class="fcp-b">{busy && !file ? <Spin /> : <Icon n={s.photo ? 'edit' : 'plus'} s={16} />}</span>{label && <span class="sm cut">{label}</span>}</button>
    {menu && <Sheet title="Фото" sub={s.name} onClose={() => setMenu(false)} footer={<><Btn kind="sec" class="grow red" icon="trash" onClick={drop}>Прибрати</Btn><Btn class="grow" icon="image" onClick={pick}>Інше фото</Btn></>}><img class="fcv" src={photoUrl(s.photo)} alt="" /></Sheet>}
    {file && <Crop file={file} onClose={() => !busy && setFile(null)} onDone={done} />}</>;
}
