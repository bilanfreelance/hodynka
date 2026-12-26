// Рухи карти зупиняються, коли її не видно, коли людина просить менше руху чи сідає батарея
import { useEffect, useState } from 'preact/hooks';
export function useCalm(ref, on) {
  const [calm, set] = useState(true);
  useEffect(() => {
    if (!on || !ref.current) return set(true); const less = matchMedia('(prefers-reduced-motion:reduce)'); let seen = false, low = false, bat;
    const f = () => set(less.matches || low || document.hidden || !seen), b = () => { low = !bat.charging && bat.level <= .2; f(); };
    const o = new IntersectionObserver(l => { seen = l[l.length - 1].isIntersecting; f(); }); o.observe(ref.current); document.addEventListener('visibilitychange', f); less.addEventListener?.('change', f);
    navigator.getBattery?.().then(x => { bat = x; bat.addEventListener('levelchange', b); bat.addEventListener('chargingchange', b); b(); }).catch(() => {});
    return () => { o.disconnect(); document.removeEventListener('visibilitychange', f); less.removeEventListener?.('change', f); bat?.removeEventListener('levelchange', b); bat?.removeEventListener('chargingchange', b); };
  }, [on]);
  return calm;
}
