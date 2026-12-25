// Лише для розробки: справжня функція supabase/functions/pay у Node і несправжня сторінка WayForPay, щоб пройти оплату в браузері.
import fs from 'node:fs'; import path from 'node:path'; import { createHmac } from 'node:crypto'; import { transform } from 'esbuild'; import { ROOT } from './pg.mjs';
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
