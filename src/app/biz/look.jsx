// Вигляд сторінки запису (логотип, обкладинка) і портфоліо.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Screen } from '../frame.jsx'; import { Btn, Icon, Sheet, Spin, cx, toast } from '../../shared/ui.jsx';
import { BizLogo, COVERS, Flower, Photo, coverClass, isPhoto, photoUrl, shrink } from '../../shared/photo.jsx';
import { ApiError, files } from '../../shared/api.js'; import { Sec, attempt, rpc, say, withCfg } from './lib.jsx';

const fresh = (biz, kind) => `${biz}/${kind}-${[...crypto.getRandomValues(new Uint8Array(12))].map(b => (b % 36).toString(36)).join('')}.jpg`;
const oops = e => { e.message === 'BAD_IMAGE' ? toast('Це фото не відкривається. Обери інше, у форматі JPG або PNG') : say(e); };
/** Стиснути й покласти у сховище; повертає назву файлу */
const upload = async (biz, kind, file) => { const small = await shrink(file, kind), path = fresh(biz, kind); await files.put(path, small); return path; };
/** Невидиме поле вибору файлу. Повертає [елемент, відкрити] */
function usePick(onFiles, many) {
  const r = useRef();
  return [<input ref={r} type="file" accept="image/*" multiple={many} hidden onChange={e => { const f = [...e.currentTarget.files]; e.currentTarget.value = ''; f.length && onFiles(f); }} />, () => r.current.click()];
}
const useLive = () => { const r = useRef(true); useEffect(() => () => { r.current = false; }, []); return r; };
const saver = a => async p => { await rpc('save_business', { p_business_id: a.cfg.business.id, p }); await a.reload(); };

export const Look = withCfg('Вигляд сторінки', ({ a }) => {
  const b = a.cfg.business, live = useLive(), save = saver(a), [now, setNow] = useState(b.cover || null), [mine, setMine] = useState(isPhoto(b.cover) ? b.cover : null), [busy, setBusy] = useState('');
  // Фото обкладинки лишається під рукою, навіть коли зараз обрано квітку
  useEffect(() => { files.list(b.id, 'cover').then(x => live.current && setMine(m => m || x[0] || null), () => {}); }, []);
  const choose = async (c, ok = 'Готово, клієнти вже бачать') => { if (c === now) return true; const was = now; setNow(c); const y = await attempt(() => save({ cover: c }), ok); if (!y && live.current) setNow(was); return !!y; };
  /** Нове фото: спершу файл, потім запис у базі, і лише тоді прибираємо старе */
  const swap = async (kind, file, use) => {
    if (busy) return; setBusy(kind);
    try { const old = await files.list(b.id, kind); if (old.length > 2) await files.drop(old.filter(x => x !== b[kind]).slice(0, old.length - 2)); const path = await upload(b.id, kind, file); if (await use(path)) files.drop(old.filter(x => x !== path)).catch(() => {}); else files.drop([path]).catch(() => {}); }
    catch (e) { oops(e); } finally { live.current && setBusy(''); }
  };
  const [coverIn, pickCover] = usePick(([f]) => swap('cover', f, async p => { if (!await choose(p, 'Фото на сторінці запису')) return false; live.current && setMine(p); return true; }));
  const [logoIn, pickLogo] = usePick(([f]) => swap('logo', f, p => attempt(() => save({ logo: p }), 'Логотип оновлено')));
  const dropCover = async () => { if (now === mine && !await choose(null, null)) return; if (await attempt(() => files.drop([mine]), 'Фото прибрано')) live.current && setMine(null); };
  const dropLogo = async () => { const old = b.logo; if (await attempt(() => save({ logo: null }), 'Логотип прибрано')) files.drop([old]).catch(() => {}); };
  return <Screen title="Вигляд сторінки" back>{coverIn}{logoIn}
    <p class="sm dim" style="margin:-4px 4px 16px;line-height:20px">Обери обкладинку, і вона одразу зʼявиться на сторінці запису та на головному екрані.</p>
    <section class={cx('cvp', coverClass(now))} aria-label="Як виглядає зараз">{isPhoto(now) ? <Photo key={now} src={photoUrl(now)} /> : <Flower key={now} size={330} turn={18} bloom />}{b.logo && <BizLogo biz={b} s={56} class="hl" />}<div><p class="cvp-t">{b.name}</p>{b.address && <p class="sm" style="margin-top:8px;color:var(--ti2)">{b.address}</p>}</div></section>
    <Sec>Логотип</Sec>
    <div class="card row g12"><BizLogo biz={b} s={64} /><span class="grow"><span class="t2" style="display:block">{b.logo ? 'Твій логотип' : 'Замість літери'}</span><span class="sm dim" style="display:block;margin-top:2px">У застосунку й на сторінці запису</span></span></div>
    <div class="row g8" style="margin-top:8px"><Btn kind="card" size="s" class="grow" icon="image" busy={busy === 'logo'} disabled={!!busy} onClick={pickLogo}>{b.logo ? 'Змінити' : 'Додати логотип'}</Btn>{b.logo && <Btn kind="card" size="s" class="grow red" icon="trash" disabled={!!busy} onClick={dropLogo}>Прибрати</Btn>}</div>
    <Sec>Обкладинка: своє фото</Sec>
    {mine ? <div class="card" style="padding:12px">
      <div class="cvw">
        <img src={photoUrl(mine)} alt="Твоє фото обкладинки" />
        {now === mine && <span class="cvw-on"><Icon n="check" s={14} w={2.4} />Зараз на сторінці</span>}
      </div>
      {now !== mine && <Btn kind="pri" size="s" style="width:100%;margin-top:8px" icon="check" disabled={!!busy} onClick={() => choose(mine, 'Фото на сторінці запису')}>Поставити це фото</Btn>}
      <div class="row g8" style="margin-top:8px"><Btn kind="sec" size="s" class="grow" icon="image" busy={busy === 'cover'} disabled={!!busy} onClick={pickCover}>Інше фото</Btn><Btn kind="sec" size="s" class="grow red" icon="trash" disabled={!!busy} onClick={dropCover}>Прибрати</Btn></div></div>
      : <button type="button" class="b-dash press" style="width:100%" disabled={!!busy} onClick={pickCover}><span class="av" style="width:48px;height:48px;background:var(--lil)">{busy === 'cover' ? <Spin /> : <Icon n="image" />}</span><span class="grow"><span class="t2" style="display:block">{busy === 'cover' ? 'Додаємо фото' : 'Додати фото'}</span><span class="sm dim" style="display:block;margin-top:2px">Інтерʼєр, робота або команда</span></span></button>}
    <Sec>{isPhoto(now) ? 'Або квітка замість фото' : 'Або квітка'}</Sec>
    <div class="cvg" role="group" aria-label="Колір квітки">{COVERS.map(([c, t]) => <button type="button" key={t} class={cx('cvs', coverClass(c))} aria-pressed={now === c} disabled={!!busy} onClick={() => choose(c, isPhoto(now) ? 'Тепер квітка. Фото можна повернути' : undefined)}><span class="cvs-b"><Flower size={104} turn={18} stamen={null} /><span class="cvs-c"><Icon n="check" s={14} w={2.4} /></span></span><span class="sm">{t}</span></button>)}</div>
  </Screen>;
}, { can: a => a.isAdmin });

const MAX = 20;
export const Works = withCfg('Портфоліо', ({ a }) => {
  const b = a.cfg.business, live = useLive(), save = saver(a), works = b.works || [], [step, setStep] = useState(null), [big, setBig] = useState(null), left = MAX - works.length;
  const add = async all => {
    if (step) return; const list = all.slice(0, left); if (all.length > left) toast(`Влізе ще ${left}, решту фото пропустимо`);
    let now = works, bad = 0, stop = null; setStep([1, list.length]);
    try {
      const lost = (await files.list(b.id, 'work')).filter(x => !works.includes(x)); if (lost.length) await files.drop(lost);     // сліди обірваних завантажень не займають місце
      for (let i = 0; i < list.length; i++) {
        live.current && setStep([i + 1, list.length]);
        try { const p = await upload(b.id, 'work', list[i]); try { await rpc('save_business', { p_business_id: b.id, p: { works: [...now, p] } }); now = [...now, p]; } catch (e) { files.drop([p]).catch(() => {}); throw e; } }
        catch (e) { if (e.message === 'BAD_IMAGE') { bad++; continue; } throw e; }
      }
    } catch (e) { stop = e; }
    const n = now.length - works.length; if (n) await a.reload();
    stop ? oops(stop) : bad ? n ? toast(`Додано ${n}, ще ${bad} не відкрилося. Підходять JPG і PNG`) : oops(new ApiError('BAD_IMAGE')) : toast(n > 1 ? `Додано ${n} фото` : 'Фото додано'); live.current && setStep(null);
  };
  const [input, pick] = usePick(add, true);
  const drop = async () => { if (await attempt(() => save({ works: works.filter(x => x !== big) }), 'Фото прибрано')) { files.drop([big]).catch(() => {}); live.current && setBig(null); } };
  const first = async () => { if (await attempt(() => save({ works: [big, ...works.filter(x => x !== big)] }), 'Тепер це фото перше')) live.current && setBig(null); };
  return <Screen title="Портфоліо" back>{input}
    <p class="sm dim" style="margin:-4px 4px 16px;line-height:20px">Клієнти гортають ці фото на сторінці запису. Можна додати до {MAX}, ми самі їх стиснемо.</p>
    <div class="wg">{works.map((w, i) => <button type="button" key={w} aria-label={`Фото ${i + 1}`} onClick={() => setBig(w)}><img src={photoUrl(w)} alt="" loading="lazy" decoding="async" /></button>)}
      {left > 0 && <button type="button" class="add" disabled={!!step} onClick={pick}>{step ? <Spin /> : <Icon n="plus" />}<span class="sm">{step ? `${step[0]} з ${step[1]}` : 'Додати'}</span></button>}</div>
    <p class="sm dim" style="margin:14px 4px 0" role="status">{step ? 'Завантажуємо, не закривай екран' : `${works.length} з ${MAX}`}</p>
    {big && <Sheet title={`Фото ${works.indexOf(big) + 1}`} onClose={() => setBig(null)} footer={<>{works[0] !== big && <Btn kind="sec" class="grow" onClick={first}>Зробити першим</Btn>}<Btn kind="sec" class="grow red" icon="trash" onClick={drop}>Прибрати</Btn></>}><img class="wbig" src={photoUrl(big)} alt="" /></Sheet>}
  </Screen>;
}, { can: a => a.isAdmin });
