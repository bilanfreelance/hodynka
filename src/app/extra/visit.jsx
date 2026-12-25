// Картка запису: сертифікат, про який написав клієнт, і знижки за друга
import './extra.css'; import { useEffect, useState } from 'preact/hooks';
import { Btn, Icon } from '../../shared/ui.jsx'; import { rpc } from '../../shared/api.js'; import { money } from '../../shared/dates.js'; import { useApp } from '../store.jsx';
export function VisitExtra({ v, run }) {
  const { rev } = useApp(), [d, set] = useState(null), id = v.visit_id;
  useEffect(() => { let on = true; rpc('visit_extra', { p_visit_id: id }).then(x => on && set(x), () => {}); return () => { on = false; }; }, [id, v.version, v.total, v.discount, v.covered, v.paid, v.status, rev]);
  if (!d || v.status === 'cancelled' || !(d.cert || d.friend || d.reward)) return null;
  const c = d.cert, use = c?.state === 'active' && c.kind === 'money' && d.desk && !v.pay_until && !v.paid && v.total > (v.prepaid || 0);
  const text = c && { hidden: 'Спише адміністратор, коли клієнт платитиме', none: 'Такого сертифіката в тебе немає. Перепитай код у клієнта', 'visit-used': 'Уже списано на цей візит', cancelled: 'Цей сертифікат скасовано', expired: 'Його термін уже минув' }[c.state] || c && (c.state === 'used' ? 'На ньому вже нічого немає' : c.kind === 'visits' ? 'Це код абонемента. Спиши його нижче' : `На ньому ${money(c.left, v.currency)}`);
  const Row = ({ icon, t, sub, children }) => <div class="xt-v"><div class="row g12"><span class="av" style="width:44px;height:44px;background:var(--ti);color:var(--lem)"><Icon n={icon} s={20} /></span><div class="grow"><div class="t2">{t}</div><div class="sm">{sub}</div></div></div>{children}</div>;
  return <>{c && <Row icon="gift" t={`Клієнт має сертифікат ${c.code}`} sub={text}>{use && <Btn size="s" style="width:100%;margin-top:12px" onClick={() => run(() => rpc('use_pass', { p_visit_id: id, p_code: c.code }), 'Списано із сертифіката')}>Списати на цей візит</Btn>}</Row>}
    {d.friend && <Row icon="users" t={`Знижка від друга ${d.friend.percent}%`} sub={d.friend.from ? `Запросив клієнт: ${d.friend.from}` : 'Клієнта запросили'} />}
    {d.reward && <Row icon="percent" t={`Чекає знижка ${d.reward}%`} sub="Цей клієнт привів друга, і той уже був у тебе"><Btn size="s" style="width:100%;margin-top:12px" onClick={() => run(() => rpc('friend_use', { p_visit_id: id }), 'Знижку застосовано')}>Застосувати</Btn></Row>}</>;
}
