// Відгуки
import './review.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Btn, Icon, Round, cx, toast } from '../../shared/ui.jsx'; import { StarPick, Stars, avgText } from '../../shared/stars.jsx'; import { MON, cnt, dm } from '../../shared/dates.js';
import { call, errVy, route } from '../lib.js'; import { Field2 } from '../parts.jsx';

const Reply = ({ text, long }) => <div class="rw-q"><div class="xs dim">Відповідь закладу</div><p class={cx('rw-t', !long && 'rw-5')} style="margin-top:2px;font-size:14px;line-height:20px" translate="no">{text}</p></div>;
function Card({ r }) {
  const [all, open] = useState(false), long = r.text.length > 170 || r.text.split('\n').length > 5 || (r.reply || '').length > 170;
  return <article><Stars n={r.stars} /><p class={cx('rw-t', !all && long && 'rw-5')} translate="no">{r.text}</p>{r.reply && <Reply text={r.reply} long={all || !long} />}{long && <button type="button" class="lnk sm" style="align-self:flex-start;min-height:44px;margin:-12px 0" aria-expanded={all} onClick={() => open(!all)}>{all ? 'Згорнути' : 'Читати все'}</button>}
    <div class="rw-f"><span class="t2 cut">{r.name}</span><span class="xs dim" style="white-space:nowrap">{MON[+r.date.slice(5, 7) - 1].toLowerCase()} {r.date.slice(0, 4)}</span></div></article>;
}
/** Крок 1 сторінки запису: середня оцінка й вибрані відгуки. biz.reviews */
export function ReviewsShow({ biz }) {
  const r = biz.reviews, el = useRef(), [edge, setEdge] = useState([true, true]);
  const look = () => { const x = el.current; if (!x) return; const a = x.scrollLeft < 8, z = x.scrollLeft + x.clientWidth > x.scrollWidth - 8; setEdge(e => e[0] === a && e[1] === z ? e : [a, z]); };
  useEffect(() => { look(); window.addEventListener('resize', look); return () => window.removeEventListener('resize', look); }, [r]);
  if (!r || (r.avg == null && !r.items.length)) return null;
  const by = k => el.current.scrollBy({ left: k * (el.current.firstChild.offsetWidth + 8), behavior: 'smooth' });
  return <section class="rw-s" aria-label="Відгуки"><div class="sech"><h2 class="h2">Відгуки</h2>{!(edge[0] && edge[1]) && <div class="rw-n"><Round icon="back" label="Попередній відгук" s={18} disabled={edge[0]} onClick={() => by(-1)} /><Round icon="next" label="Наступний відгук" s={18} disabled={edge[1]} onClick={() => by(1)} /></div>}</div>
    {r.avg != null && <div class="rw-a"><b>{avgText(r.avg)}</b><div class="grow"><Stars n={r.avg} s={20} /><div class="sm dim" style="margin-top:4px">Середнє з {cnt(r.count, 'оцінки', 'оцінок', 'оцінок')}</div></div></div>}
    {r.items.length > 0 && <div class="rw-l" ref={el} tabIndex={edge[0] && edge[1] ? undefined : 0} role="group" aria-label="Відгуки клієнтів" onScroll={look}>{r.items.map((x, i) => <Card key={x.date + i} r={x} />)}</div>}</section>;
}

const WORD = ['', 'Погано', 'Так собі', 'Нормально', 'Добре', 'Чудово'];
/** Візит точно відбувся: ті самі умови, що в базі */
const happened = v => v.status === 'completed' || (v.status === 'confirmed' && !v.pay_until && Date.parse(v.ends_at) < Date.now() - 72e5);
/** Сторінка запису після візиту: оцінити. v.review. Зірка з листа (&r=5) лише підставляється, надсилає людина сама */
export function ReviewCard({ v, token, reload }) {
  const [own, setOwn] = useState(null), r = own || v.review, can = r && Date.parse(r.edit_until) > Date.now(), [want] = useState(() => route().rate || 0);
  const [stars, setStars] = useState(want), [text, setText] = useState(''), [edit, setEdit] = useState(false), [err, setErr] = useState(''), box = useRef();
  const change = n => { setStars(n || r.stars); setText(r.text || ''); setErr(''); setEdit(true); };
  useEffect(() => { if (want) box.current?.scrollIntoView({ block: 'start' }); }, []);
  useEffect(() => { if (want && can && want !== r.stars) change(want); }, [!!r]);
  if (!v.reviews_on || !happened(v)) return null;
  const send = async () => {
    setErr('');
    try { const x = await call('leave_review', { p_visit_id: v.visit_id, p_token: token, p_stars: stars, p_text: text.trim() || null }); setOwn(x); setEdit(false); if (route().rate) history.replaceState(history.state, '', location.href.replace(/&r=\d$/, '')); toast(r ? 'Відгук змінено' : 'Відгук надіслано'); reload(); box.current?.scrollIntoView({ block: 'nearest' }); }
    catch (e) { setErr(errVy(e) + '.'); if (e.code === 'REVIEW_LATE') { setEdit(false); toast(errVy(e)); } }
  };
  if (r && !edit) return <section class="rw-c" ref={box} aria-label="Ваш відгук"><h2 class="h2" role="status">Дякуємо за відгук</h2><div style="margin-top:12px"><Stars n={r.stars} s={24} /></div>{r.text && <p class="rw-t" style="margin-top:10px" translate="no">{r.text}</p>}{r.reply && <Reply text={r.reply} long />}
    {can && <div class="row g8" style="justify-content:space-between;margin-top:12px"><span class="sm dim">Змінити можна до {dm(r.edit_until)}</span><Btn kind="sec" size="xs" onClick={() => change()}>Змінити</Btn></div>}</section>;
  return <section class="rw-c" ref={box} aria-label="Відгук про візит"><h2 class="h2">{r ? 'Змінити відгук' : 'Як пройшов візит?'}</h2><p class="sm dim" style="margin-top:4px" aria-live="polite">{WORD[stars] || 'Поставте оцінку: одне натискання на зірку'}</p>
    <StarPick value={stars} onChange={n => { setStars(n); setErr(''); }} label="Оцінка візиту" />
    {stars > 0 && <div class="in"><Field2 id="review" as="textarea" rows={Math.min(8, Math.max(3, Math.ceil(text.length / 34)))} maxLength={500} label="Кілька слів, необовʼязково" placeholder={stars < 4 ? 'Що можна покращити?' : 'Що сподобалося?'} value={text} onInput={setText} />
      <p class="xs dim" style="margin:8px 4px 12px">Оцінка входить у середню. Заклад може показати ваш відгук на своїй сторінці й підпише його імʼям і першою літерою прізвища{text.length > 400 ? `. Лишилося ${cnt(500 - text.length, 'знак', 'знаки', 'знаків')}` : ''}</p>
      {err && <p class="err" role="alert" style="padding:0 4px 12px">{err}</p>}
      <div class="row g8">{r && <Btn kind="sec" class="m" onClick={() => setEdit(false)}>Не змінювати</Btn>}<Btn class="m grow" onClick={send}>Надіслати</Btn></div></div>}</section>;
}
