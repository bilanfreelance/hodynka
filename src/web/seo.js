import { tr } from './lang.js';
import { doers, fromPrice, place, FRAMED, BASE } from './lib.js';
const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
function tag(sel, make) { let el = document.head.querySelector(sel); if (!el) { el = make(); document.head.append(el); } return el; }
const meta = (k, v, c) => { const el = tag(`meta[${k}="${v}"]`, () => { const m = document.createElement('meta'); m.setAttribute(k, v); return m; }); el.setAttribute('content', c); };
const drop = sel => document.head.querySelectorAll(sel).forEach(x => x.remove());

/** page: {title, text?, index?, url?, ld?}. Керування записом, кабінет і вбудована сторінка в пошук не йдуть */
export function seo({ title, text = '', index = false, url, ld }) {
  title = tr(title); text = tr(text); document.title = title;
  const open = index && !FRAMED;
  meta('name', 'robots', open ? 'index,follow' : 'noindex,nofollow');
  drop('link[rel=canonical],script[data-ld]');
  if (text) { meta('name', 'description', text); meta('property', 'og:description', text); } else drop('meta[name=description],meta[property="og:description"]');
  meta('property', 'og:title', title); meta('property', 'og:type', 'website');
  if (!open) return;
  if (url) { const l = document.createElement('link'); l.rel = 'canonical'; l.href = url; document.head.append(l); meta('property', 'og:url', url); }
  if (ld) { const s = document.createElement('script'); s.type = 'application/ld+json'; s.dataset.ld = '1'; s.textContent = JSON.stringify(ld).replace(/</g, '\\u003c'); document.head.append(s); }
}
export function bizSeo(biz, slug) {
  const addr = place(biz), url = BASE + '?b=' + encodeURIComponent(slug), names = [...new Set([...(biz.units || []).map(u => u.name), ...biz.services.filter(s => !s.is_class).map(s => s.name)])], rent = biz.units?.some(u => u.by === 'night');
  const hours = Object.entries(biz.hours || {}).flatMap(([d, list]) => (list || []).map(([a, b]) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/' + DAY[d - 1], opens: a, closes: b })));
  seo({
    title: `${biz.name}: онлайн-${rent ? 'бронювання' : 'запис'}`, index: biz.accepts_online, url,
    text: `${rent ? 'Забронюйте' : 'Запишіться'} онлайн: ${biz.name}${addr ? ', ' + addr : ''}. ${names.slice(0, 5).join(', ')}${names.length > 5 ? ' та інше' : ''}. ${rent ? 'Оберіть дати й одразу побачите вільні місця та ціну.' : 'Оберіть послугу, майстра й вільний час.'}`.slice(0, 300),
    ld: {
      '@context': 'https://schema.org', '@type': 'LocalBusiness', '@id': url, name: biz.name, url, ...(biz.phone ? { telephone: biz.phone } : {}), ...(addr ? { address: { '@type': 'PostalAddress', streetAddress: addr } } : {}),
      ...(biz.reviews?.avg ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: biz.reviews.avg, ratingCount: biz.reviews.count, bestRating: 5, worstRating: 1 } } : {}),
      ...(hours.length ? { openingHoursSpecification: hours } : {}), currenciesAccepted: biz.currency,
      makesOffer: biz.services.filter(s => !s.is_class).map(s => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name }, priceSpecification: { '@type': 'UnitPriceSpecification', minPrice: s.per_hour ? s.price : fromPrice(biz, s), priceCurrency: biz.currency, ...(s.per_hour ? { unitCode: 'HUR' } : {}) } })),
      ...(biz.staff.length ? { employee: biz.staff.filter(x => biz.services.some(s => doers(biz, s).includes(x))).map(x => ({ '@type': 'Person', name: x.name })) } : {}),
      potentialAction: { '@type': 'ReserveAction', target: url },
    },
  });
}
