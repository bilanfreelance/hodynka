// Фото бізнесу (обкладинка, логотип, портфоліо). У базі лише назви файлів, самі файли у сховищі.
// Обкладинка: null = лілова квітка, назва = квітка в іншому кольорі, «<бізнес>/<файл>.jpg» = фото.
import { useState } from 'preact/hooks';
import { bigIfNot, photoUrl, thumbUrl } from './config.js'; export { bigIfNot, photoUrl, thumbUrl };
import { Lily } from './ui.jsx'; import { initials } from './dates.js';

export const COVERS = [[null, 'Лілова'], ['rose', 'Рожева'], ['peach', 'Персикова'], ['lemon', 'Лимонна'], ['mint', 'Мʼятна'], ['sky', 'Блакитна'], ['night', 'Нічна']];
export const isPhoto = c => !!c && c.includes('/');
/** Клас задає кольори --c… для всього, що всередині */
export const coverClass = c => !c ? '' : isPhoto(c) ? 'cv-photo' : 'cv-' + c;

export const Flower = p => <Lily front="var(--cfront,#fff)" core="var(--ccore,var(--lem))" {...p} />;
/** Фото із затемненням під текстом. Якщо файл не відкрився, лишається рівне темне тло */
export function Photo({ src }) {
  const [ok, set] = useState(false);
  return <><img class="cv-img" key={src} src={src} alt="" decoding="async" style={{ opacity: ok ? 1 : 0 }} onLoad={() => set(true)} /><i class="cv-veil" aria-hidden="true" /></>;
}

/** Кружечок бізнесу: логотип, а поки його немає, перша літера */
/** Без логотипа: колір від самого бізнесу, щоб два з однаковими літерами не сплутати */
const LOOK = [{ background: 'var(--lil)', color: 'var(--ti)' }, { background: 'var(--blu)', color: 'var(--ti)' }, { background: 'var(--lem)', color: 'var(--ti)' }, { background: 'var(--ink)', color: 'var(--inv)' }];
export const BizLogo = ({ biz, s = 48, class: c }) => <span class={'av lg' + (c ? ' ' + c : '')} style={{ width: s, height: s, fontSize: Math.round(s / 3), ...(!biz.logo && biz.id && LOOK[parseInt(biz.id.slice(-2), 16) % 4]) }}>{biz.logo ? <img src={photoUrl(biz.logo)} alt="" width={s} height={s} decoding="async" /> : initials(biz.name)}</span>;

// ---------- стиснення перед відправленням ----------
const LIMIT = { mini: [240, 22e3], snag: [1000, 160e3], face: [360, 45e3], cover: [1600, 420e3], work: [1280, 230e3], unit: [1280, 230e3], svc: [1280, 230e3], logo: [320, 100e3], map: [1600, 420e3] };     // [довша сторона, скільки байтів хочемо]
const read = file => new Promise((ok, no) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { ok(i); URL.revokeObjectURL(u); }; i.onerror = () => { URL.revokeObjectURL(u); no(new Error('BAD_IMAGE')); }; i.src = u; });
/** Логотип на рівному тлі вписуємо цілим із полями, фотографію обрізаємо до квадрата */
function plain(i, w, h) {
  const c = document.createElement('canvas'); c.width = c.height = 24; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0, w, h, 0, 0, 24, 24);
  const d = x.getImageData(0, 0, 24, 24).data, at = (a, b) => [...d.slice((b * 24 + a) * 4, (b * 24 + a) * 4 + 4)], k = [at(0, 0), at(23, 0), at(0, 23), at(23, 23)];
  if (k.some(p => p[3] < 40)) return '#fff';
  return k.every(p => p.every((v, n) => Math.abs(v - k[0][n]) < 14)) ? `rgb(${k[0].slice(0, 3)})` : null;
}
/** Фото з телефона (5–10 МБ) стає легким JPEG; заодно зникають координати зйомки */
export async function shrink(file, kind) {
  const [side, want] = LIMIT[kind], i = await read(file), w = i.naturalWidth, h = i.naturalHeight, c = document.createElement('canvas'), x = c.getContext('2d'); if (!w || !h) throw new Error('BAD_IMAGE');
  if (kind === 'logo') {
    c.width = c.height = side; const bg = plain(i, w, h), k = bg ? side * .74 / Math.hypot(w, h) * Math.SQRT2 : side / Math.min(w, h); x.fillStyle = bg || '#fff'; x.fillRect(0, 0, side, side); x.imageSmoothingQuality = 'high'; x.drawImage(i, (side - w * k) / 2, (side - h * k) / 2, w * k, h * k);
  } else {
    const k = Math.min(1, side / Math.max(w, h)); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height);
  }
  return pack(c, want);
}
async function pack(c, want) {
  let b; for (const q of [.84, .76, .66, .55, .4]) { b = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); if (b && b.size <= want) return b; }
  if (!b || b.size > 6e5) throw new Error('BAD_IMAGE'); return b;
}
/** Квадратний кадр обличчя: x, y і сторона в пікселях самого фото */
export function crop(img, x, y, side) {
  const [n, want] = LIMIT.face, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = n; g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); g.imageSmoothingQuality = 'high'; g.drawImage(img, x, y, side, side, 0, 0, n, n); return pack(c, want);
}
