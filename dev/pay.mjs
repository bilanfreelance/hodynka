// Лише для розробки: справжня функція supabase/functions/pay у Node і несправжня сторінка WayForPay, щоб пройти оплату в браузері.
import fs from 'node:fs'; import path from 'node:path'; import { createHmac, generateKeyPairSync, randomUUID, sign as ecSign } from 'node:crypto'; import { transform } from 'esbuild'; import { ROOT } from './pg.mjs';
export const md5 = (key, ...p) => createHmac('md5', key).update(p.map(x => x ?? '').join(';')).digest('hex');
/** handler(Request) → Response з файлу функції */
export async function payFunction(env, name = 'pay') {
  const { code } = await transform(fs.readFileSync(path.join(ROOT, `supabase/functions/${name}/index.ts`), 'utf8'), { loader: 'ts', format: 'esm' });
  let h; const was = globalThis.Deno; globalThis.Deno = { env: { get: k => env[k] }, serve: f => { h = f; } };
  try { await import('data:text/javascript;base64,' + Buffer.from(code + '\n//' + Math.random()).toString('base64')); } finally { if (was) globalThis.Deno = was; }
  // функція читає env під час виклику
  return async r => { globalThis.Deno = { env: { get: k => env[k] } }; return h(r); };
}
/** Те, що WayForPay шле на serviceUrl */
export const callback = (key, f, status = 'Approved', more = {}) => { const b = { merchantAccount: f.merchantAccount, orderReference: f.orderReference, amount: +f.amount, currency: f.currency, authCode: status === 'Approved' ? '541963' : '', email: 'client@example.com', phone: '380501234567', createdDate: 1415379863, processingDate: 1415379871, cardPan: '41****8217', cardType: 'visa', issuerBankCountry: '980', issuerBankName: 'Test', recToken: '', transactionStatus: status, reason: status === 'Approved' ? 'ok' : status, reasonCode: { Approved: 1100, InProcessing: 1131, Pending: 1134, Declined: 1101 }[status] ?? 1100, fee: 0, paymentSystem: 'card', ...more }; return { ...b, merchantSignature: md5(key, b.merchantAccount, b.orderReference, b.amount, b.currency, b.authCode, b.cardPan, b.transactionStatus, b.reasonCode) }; };

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), hid = o => Object.entries(o).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
const html = b => `<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font:18px/1.5 system-ui;max-width:420px;margin:40px auto;padding:0 20px">${b}</body></html>`;
/** Повертає відповідь { status, html } на /dev/wayforpay[/do] */
export async function fakePay(pool, pathname, text) {
  const f = Object.fromEntries(new URLSearchParams(text)), key = (await pool.query('select secret from internal.prepay_keys where merchant=$1', [f.merchantAccount])).rows[0]?.secret;
  if (!key || md5(key, f.merchantAccount, f.merchantDomainName, f.orderReference, f.orderDate, f.amount, f.currency, f['productName[]'], f['productCount[]'], f['productPrice[]']) !== f.merchantSignature) return { status: 400, html: html('<h1>Invalid signature</h1>') };
  if (!pathname.endsWith('/do')) return { status: 200, html: html(`<p>Несправжня сторінка оплати (лише для розробки)</p><h1>${esc(f.amount)} ${esc(f.currency)}</h1><p>${esc(f['productName[]'])}</p><form method="post" action="/dev/wayforpay/do">${hid(f)}${[['Approved', 'Оплатити'], ['Declined', 'Відмова банку'], ['InProcessing', 'Банк думає'], ['', 'Повернутися без оплати']].map(([v, t]) => `<p><button name="do" value="${v}" style="font:inherit;padding:12px 20px">${t}</button></p>`).join('')}</form>`) };
  if (f.do) { const r = await fetch(f.serviceUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(callback(key, f, f.do)) }); console.log('serviceUrl', r.status, await r.text()); }
  return { status: 200, html: html(`<form id="f" method="post" action="${esc(f.returnUrl)}">${hid({ orderReference: f.orderReference })}<button>Назад</button></form><script>document.getElementById('f').submit()</script>`) };
}

// ---------- Несправжній monobank: рахунки, статуси й підпис ECDSA своєю парою ключів ----------
const pair = () => { const k = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); return { priv: k.privateKey, pub: Buffer.from(k.publicKey.export({ type: 'spki', format: 'pem' })).toString('base64') }; };
export const xsign = (key, body) => ecSign('sha256', Buffer.from(body), key.priv).toString('base64');
export function fakeMono({ merchants = {}, page = i => 'https://pay.test/' + i } = {}) {
  // merchants: { токен: { merchantId, merchantName } }
  const M = { key: pair(), merchants, inv: new Map(), calls: [], down: false, t: 0,
    rotate() { const old = M.key; M.key = pair(); return old; },
    stamp: () => new Date(Date.now() + (M.t += 1000)).toISOString().replace(/\.\d+Z$/, 'Z'),
    /** Змінити стан рахунку. Повертає тіло, яке банк пришле на webHookUrl */
    set(id, status, more = {}) { const x = M.inv.get(id); x.s = { ...x.s, status, modifiedDate: M.stamp(), ...(status === 'success' ? { finalAmount: x.s.amount } : status === 'reversed' ? { finalAmount: 0 } : {}), ...more }; return JSON.stringify(x.s); },
    /** Відповідь на /api/merchant/… */
    async api(method, path, token, text) {
      const u = new URL(path, 'http://x'), b = text ? JSON.parse(text) : null, out = (status, j) => ({ status, body: j === undefined ? '' : JSON.stringify(j) }), what = u.pathname.replace('/api/merchant/', ''); M.calls.push([what, b, token]);
      if (M.down) return out(500, { errCode: 'INTERNAL_ERROR', errText: 'unexpected' });
      const m = M.merchants[token]; if (!m) return out(403, { errCode: 'FORBIDDEN', errText: "forbidden" });
      if (what === 'details') return out(200, { edrpou: '1234567890', ...m }); if (what === 'pubkey') return out(200, { key: M.key.pub });
      if (what === 'invoice/create' && method === 'POST') {
        const id = 'p2_' + randomUUID().replace(/-/g, '').slice(0, 10); if (!Number.isInteger(b.amount) || b.amount < 1) return out(400, { errCode: 'BAD_REQUEST', errText: "invalid 'amount'" });
        M.inv.set(id, { token, req: b, until: Date.now() + (b.validity || 86400) * 1000, s: { invoiceId: id, status: 'created', amount: b.amount, ccy: b.ccy ?? 980, createdDate: M.stamp(), modifiedDate: M.stamp(), reference: b.merchantPaymInfo?.reference, destination: b.merchantPaymInfo?.destination } });
        return out(200, { invoiceId: id, pageUrl: page(id) }); }
      const x = M.inv.get(b?.invoiceId || u.searchParams.get('invoiceId')); if (!x || x.token !== token) return out(404, { errCode: 'NOT_FOUND', errText: 'invoice not found' });
      if (what === 'invoice/status') { if (x.s.status === 'created' && x.until < Date.now()) M.set(x.s.invoiceId, 'expired'); return out(200, x.s); }
      if (what === 'invoice/remove') { if (!['created', 'failure'].includes(x.s.status)) return out(400, { errCode: 'BAD_REQUEST', errText: 'invoice is paid' }); x.gone = true; M.set(x.s.invoiceId, 'expired'); return out(200); }
      return out(405, { errCode: 'METHOD_NOT_ALLOWED' });
    } };
  return M;
}
/** Сторінка несправжнього банку: /dev/mono/pay?i=рахунок */
export async function monoPage(M, url, text) {
  const id = url.searchParams.get('i'), x = M.inv.get(id), f = new URLSearchParams(text).get('do'); if (!x) return { status: 404, html: html('<h1>Рахунку немає</h1>') };
  if (f == null) return { status: 200, html: html(`<p>Несправжня сторінка plata by mono (лише для розробки)</p><h1>${x.s.amount / 100} грн</h1><p>${esc(x.s.destination)}</p>${x.gone || x.s.status === 'expired' ? '<p>Рахунок уже не діє</p>' : ''}<form method="post">${[['success', 'Оплатити'], ['failure', 'Відмова банку'], ['processing', 'Банк думає'], ['silent', 'Оплатити, але сповіщення загубити'], ['', 'Повернутися без оплати']].map(([v, t]) => `<p><button name="do" value="${v}" style="font:inherit;padding:12px 20px">${t}</button></p>`).join('')}</form>`) };
  if (f) { const b = M.set(id, f === 'silent' ? 'success' : f); if (f !== 'silent') { const r = await fetch(x.req.webHookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sign': xsign(M.key, b) }, body: b }); console.log('webHookUrl', r.status, await r.text()); } }
  return { status: 303, to: x.req.redirectUrl };
}
