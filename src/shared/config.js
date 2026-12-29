// Публічні значення: ключ publishable безпечно тримати в коді, доступ обмежує база (RLS + функції).
const dev = typeof location !== 'undefined' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
export const API = dev ? 'http://127.0.0.1:54321' : 'https://gpsupcfvroxbudeynkhv.supabase.co';
export const KEY = 'sb_publishable_IMo7g3-Rg-BvJKpFAyTF-A_2cC6uI7M';
export const photoUrl = p => `${API}/storage/v1/object/public/photos/${p}`;
/** Мініатюра фото обʼєкта (240 px): для карти й списків. Старі фото її не мають, тоді картинка сама бере велике */
export const thumbUrl = p => photoUrl(p.replace('/unit-', '/mini-').replace('/svc-', '/svm-'));
export const bigIfNot = p => e => { const i = e.currentTarget; if (i.dataset.big) return false; i.dataset.big = 1; i.src = photoUrl(p); return true; };
export const WEB = dev ? 'http://127.0.0.1:5173/' : 'https://bilanfreelance.github.io/hodynka/';
export const native = typeof window !== 'undefined' ? window.HodynkaAndroid : null;
/** Сторінка одного запису для клієнта: там він сам переносить чи скасовує */
export const visitUrl = (id, token) => `${WEB}#v=${id}.${token}`;
export const bookingUrl = slug => WEB + '?b=' + encodeURIComponent(slug);
export const inviteUrl = token => WEB + 'app/?invite=' + encodeURIComponent(token);
export const widgetCode = slug => `<script src="${WEB}widget.js" data-hodynka="${slug}" async></script>`;
// У WebView системний буфер надійніший за браузерний
if (native?.copy) try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { native.copy(String(t)); return Promise.resolve(); } } }); } catch { /* лишається браузерний */ }
// Карта розташування: звичайні плитки OpenStreetMap. Умови (operations.osmfoundation.org/policies/tiles): видима атрибуція, Referer, без масового завантаження.
// Адреси тримаємо тут, щоб за потреби змінити постачальника одним рядком
export const TILES = dev ? API + '/dev/tile/{z}/{x}/{y}.svg' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const GEOCODE = dev ? API + '/dev/geocode' : 'https://nominatim.openstreetmap.org/search';
