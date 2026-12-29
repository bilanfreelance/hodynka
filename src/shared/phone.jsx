// Поле телефону: код країни окремо, далі лише цифри й не більше, ніж має номер у цій країні.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, cx } from './ui.jsx';

const NB = '\u00a0';
export const CC = [['380', 'Україна', 9, 9, [2, 3, 2, 2], '67 123 45 67'], ['48', 'Польща', 9, 9, [3, 3, 3], '512 345 678'], ['420', 'Чехія', 9, 9, [3, 3, 3], '601 123 456'], ['421', 'Словаччина', 9, 9, [3, 3, 3], '901 123 456'], ['49', 'Німеччина', 6, 11, [3, 4, 4], '151 2345 6789'], ['370', 'Литва', 8, 8, [3, 5], '612 34567'], ['373', 'Молдова', 8, 8, [2, 3, 3], '62 123 456'], ['40', 'Румунія', 9, 9, [3, 3, 3], '712 345 678'], ['39', 'Італія', 8, 11, [3, 3, 4], '312 345 6789'], ['34', 'Іспанія', 9, 9, [3, 3, 3], '612 345 678'], ['33', 'Франція', 9, 9, [1, 2, 2, 2, 2], '6 12 34 56 78'], ['44', 'Велика Британія', 10, 10, [4, 6], '7400 123456'], ['1', 'США, Канада', 10, 10, [3, 3, 4], '201 555 0123'], ['', 'Інша країна', 9, 15, [3, 3, 3, 3, 3], 'код країни й номер']];
const ccOf = c => CC.find(x => x[0] === c) || CC[CC.length - 1];
export const phoneMask = (cc, d) => { const out = []; let i = 0; for (const n of ccOf(cc)[4]) { if (i >= d.length) break; out.push(d.slice(i, i += n)); } return out.join(' ') + d.slice(i); };
/** Розбирає введене чи вставлене: 067…, +48 …, 00420 … */
export function phoneParse(text, cc) {
  let t = text.replace(/[^\d+]/g, ''); if (/^00[1-9]\d{9,}/.test(t)) t = '+' + t.slice(2);     // «00380…» вставили цілим; самі нулі країну не міняють
  else if (!cc && !t.startsWith('+')) t = '+' + t;
  if (t.startsWith('+')) { const d = t.slice(1).replace(/\D/g, ''), f = CC.filter(x => x[0] && d.startsWith(x[0])).sort((a, b) => b[0].length - a[0].length)[0]; if (f) return { cc: f[0], d: d.slice(f[0].length, f[0].length + f[3]) }; return { cc: '', d: d.slice(0, 15) }; }
  t = t.replace(/\D/g, ''); const f = ccOf(cc);
  if (cc && t.length > f[3] && t.startsWith(cc)) t = t.slice(cc.length);
  else if (cc === '380' && t.length > 9 && t.startsWith('80')) t = t.slice(2);
  if (cc && cc !== '39' && cc !== '1') t = t.replace(/^0+/, '');
  return { cc, d: t.slice(0, f[3]) };
}
/** Інша країна для того самого номера: цифри лишаються */
export const phoneTo = (p, cc) => { let d = p.d; if (!p.cc && cc && d.startsWith(cc)) d = d.slice(cc.length); if (cc && cc !== '39' && cc !== '1') d = d.replace(/^0+/, ''); return { cc, d: d.slice(0, ccOf(cc)[3]) }; };
export const phoneFull = p => p.d ? '+' + p.cc + p.d : '';
export function phoneErr(p) {
  const f = ccOf(p.cc), k = f[2] - p.d.length;
  if (!p.d) return 'Додайте номер, щоб заклад міг з вами звʼязатися';
  if ((/^(\d)\1*$/.test(p.d) || p.cc === '380' && p.d[0] === '1') && k <= 0) return 'Такого номера немає. Перевірте цифри';
  if (!p.cc && p.d[0] === '0') return 'Почніть із коду країни, наприклад 48';
  return k > 0 ? `У номері бракує ${k}${NB}${k === 1 ? 'цифри' : 'цифр'}` : '';
}
export const showPhone = s => { const p = phoneParse(s || '', '380'); return s ? '+' + p.cc + (p.cc ? NB : '') + phoneMask(p.cc, p.d).replace(/ /g, NB) : ''; };
/** Повний номер «+380…» або null, якщо цифр бракує */
export const phoneNorm = s => { const p = phoneParse(s || '', '380'); return p.d && !phoneErr(p) ? phoneFull(p) : null; };
export const phoneHint = s => phoneErr(phoneParse(s || '', '380'));

export function Phone({ value, onChange, error, id = 'phone', label = 'Телефон', inputRef, bad = 'err', auto = 'tel', icon }) {
  const own = useRef(), r = inputRef || own, at = useRef(null), c = CC.find(x => x[0] === value.cc) || CC[CC.length - 1], text = phoneMask(value.cc, value.d);
  useLayoutEffect(() => { const n = at.current; at.current = null; if (n == null || document.activeElement !== r.current) return; let i = 0, left = n; while (i < text.length && left > 0) { if (/\d/.test(text[i])) left--; i++; } r.current.setSelectionRange(i, i); });
  const input = e => { const el = e.currentTarget, v = el.value, p = phoneParse(v, value.cc), cut = (v.replace(/\D/g, '').length - p.d.length); at.current = Math.max(0, v.slice(0, el.selectionStart).replace(/\D/g, '').length - cut); const same = p.cc === value.cc && p.d === value.d; onChange(p); if (same) { el.value = text; const n = at.current; let i = 0, left = n; while (i < text.length && left > 0) { if (/\d/.test(text[i])) left--; i++; } el.setSelectionRange(i, i); } };
  return <div><div class={cx('fld', error && 'bad', icon && 'ic')} onClick={e => e.target === e.currentTarget && r.current.focus()}>{icon}<label for={id}><span class="xs dim" style="display:block">{label}</span></label><div class="tel"><span class="cc"><span aria-hidden="true">{'+' + value.cc}</span><select aria-label="Код країни" value={value.cc} onChange={e => { onChange(phoneTo(value, e.currentTarget.value)); r.current.focus(); }}>{CC.map(x => <option value={x[0]} key={x[0]}>{x[1]}{x[0] ? ' +' + x[0] : ''}</option>)}</select></span><input ref={r} id={id} type="tel" inputMode="tel" autoComplete={auto} placeholder={c[5]} value={text} onInput={input} aria-invalid={!!error || undefined} aria-describedby={error ? id + '-e' : undefined} /></div></div>{error && <p class={bad} id={id + '-e'} role="alert" style="margin:6px 0 4px">{error}</p>}</div>;
}
/** Те саме для форм застосунку: значення одним рядком «+380671234567», '' коли порожньо */
export function PhoneField({ value, onInput, error, ...p }) {
  const parse = v => v ? phoneParse(v, '380') : null, [s, set] = useState(() => parse(value) || { cc: '380', d: '' });
  useEffect(() => { if ((value || '') !== phoneFull(s)) set(parse(value) || { cc: s.cc, d: '' }); }, [value]);
  return <Phone value={s} onChange={v => { set(v); onInput(phoneFull(v)); }} error={error} bad="bad-t" {...p} />;
}
