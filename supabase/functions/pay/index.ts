// Оплата онлайн. Без ?m= це WayForPay, з ?m= це plata by mono (нижче).
// WayForPay стукає сюди двічі: сервер повідомляє про оплату (POST з JSON), а браузер клієнта повертається після неї (?v=запис).
// Відкрита функція, без JWT. Нічого не вирішує сама: підпис, суму й замовлення перевіряє база (prepay_callback), ключів магазинів тут немає.
// Повернення теж іде сюди, бо WayForPay може прислати браузер методом POST, а GitHub Pages на POST не відповідає.
const env = (k: string) => Deno.env.get(k) ?? '', BASE = env('WEB_URL') || 'https://bilanfreelance.github.io/hodynka/', MAX = 20000;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const home = (visit?: string | null) => new Response(null, { status: 303, headers: { Location: BASE + (/^[0-9a-f-]{36}$/i.test(visit ?? '') ? '#pay=' + visit : ''), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

/** Виклик бази від імені service_role; кидає, якщо база не відповіла */
async function db(fn: string, args: Record<string, unknown>) {
  const k = env('SUPABASE_SERVICE_ROLE_KEY');
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k, Authorization: `Bearer ${k}` }, body: JSON.stringify(args) });
  if (!r.ok) { await r.body?.cancel(); throw new Error(`${fn} ${r.status}`); }
  return await r.json();
}

// ---------- plata by mono: monobank.ua/api-docs/acquiring ----------
// Токен мерчанта приходить із бази лише на час запиту до банку: не пишемо його в журнал і нікуди не віддаємо.
/** Запит до банку: {code, body}; code 0, якщо банк не відповів */
async function bank(token: string, path: string, body?: unknown, ms = 10000): Promise<{ code: number; text: string; j: any }> {
  try {
    const r = await fetch((env('MONO_API') || 'https://api.monobank.ua') + '/api/merchant/' + path, { method: body ? 'POST' : 'GET', headers: { 'X-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms), redirect: 'error' });
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* порожня відповідь теж буває */ }
    return { code: r.status, text, j };
  } catch { return { code: 0, text: '', j: null }; }
}
const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0));
/** Підпис ECDSA від банку: DER → 64 байти (r і s по 32), як того чекає WebCrypto */
export function rawSign(der: Uint8Array) {
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error('der');
  const out = new Uint8Array(64); let p = 2;
  for (const end of [32, 64]) {
    const n = der[p + 1]; if (der[p] !== 2 || !n || p + 2 + n > der.length) throw new Error('der');
    let x = der.subarray(p + 2, p + 2 + n); while (x.length > 1 && x[0] === 0) x = x.subarray(1); if (x.length > 32) throw new Error('der');
    out.set(x, end - x.length); p += 2 + n;
  }
  if (p !== der.length) throw new Error('der'); return out;
}
/** key: base64 від PEM, як його віддає банк; sign: X-Sign; body: сирі байти тіла */
export async function signed(key: string | null, sign: string | null, body: Uint8Array) {
  try {
    if (!key || !sign || sign.length > 400) return false;
    const pem = new TextDecoder().decode(bytes(key)), spki = bytes(pem.replace(/-----[^-]+-----/g, ''));
    const k = await crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, rawSign(bytes(sign)), body);
  } catch { return false; }
}
/** Спитати банк про рахунок і передати відповідь базі */
async function look(ref: string, invoice: string, token: string, ms?: number) {
  const r = await bank(token, 'invoice/status?invoiceId=' + encodeURIComponent(invoice), undefined, ms);
  if (r.code === 200) { const a = await db('mono_apply', { p_ref: ref, p_body: r.text }); if (a.error) console.error('mono_apply', a.error); }
  else { console.error('mono status', r.code); if (r.code === 403) await db('mono_denied', { p_ref: ref }); }
}
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Клієнт натиснув «Сплатити»: створюємо рахунок (або беремо вже створений) і ведемо на сторінку банку */
async function go(req: Request) {
  const ref = new URLSearchParams((await req.text()).slice(0, 500)).get('order') ?? ''; let a = await db('mono_take', { p_ref: ref });
  for (let i = 0; a.wait && i < 16; i++) { await nap(500); a = await db('mono_take', { p_ref: ref }); }          // другий клік: рахунок уже створюють
  if (a.token) {
    const r = await bank(a.token, 'invoice/create', a.body), ok = r.code === 200 && r.j?.invoiceId && r.j?.pageUrl; if (!ok) console.error('mono create', r.code);
    a = await db('mono_made', { p_ref: ref, p_invoice: ok ? r.j.invoiceId : null, p_page: ok ? r.j.pageUrl : null, p_code: r.code });
  }
  return a.page ? new Response(null, { status: 303, headers: { Location: a.page, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } }) : home(a.visit);
}
/** Клієнт повернувся з банку. Сповіщення могло ще не дійти: питаємо статус самі */
async function back(ref: string) {
  const a = await db('mono_poll', { p_ref: ref });
  if (a.invoice) try { await look(ref, a.invoice, a.token, 5000); } catch { console.error('mono back'); }
  return home(a.visit);
}
/** Сповіщення банку. На все, крім 200, банк повторює до трьох разів; решту доженуть запити статусу */
async function hook(req: Request, ref: string) {
  const raw = new Uint8Array(await req.arrayBuffer()), sign = req.headers.get('x-sign'); if (!raw.length || raw.length > MAX) return json(400, { error: 'BAD_BODY' });
  const h = await db('mono_hook', { p_ref: ref }); if (h.error) return json(400, h);
  if (!await signed(h.key, sign, raw)) {
    // Банк міг змінити ключ: беремо новий, але не частіше ніж раз на хвилину, щоб підробками нас не змусили засипати банк запитами
    const f = await db('mono_hook', { p_ref: ref, p_fresh: true }); if (!f.token) return json(400, { error: 'BAD_SIGNATURE' });
    const r = await bank(f.token, 'pubkey'); if (r.code !== 200 || typeof r.j?.key !== 'string') return json(500, { error: 'RETRY' });
    if (r.j.key !== h.key) await db('mono_key', { p_ref: ref, p_key: r.j.key });
    if (!await signed(r.j.key, sign, raw)) return json(400, { error: 'BAD_SIGNATURE' });
  }
  const a = await db('mono_apply', { p_ref: ref, p_body: new TextDecoder().decode(raw) });
  if (a.error) { console.error('mono_apply', a.error); return json(a.error === 'RETRY' ? 500 : 400, { error: a.error }); }
  return json(200, { ok: true });
}
/** Справи за розкладом: звірити статуси, скасувати непотрібні рахунки */
async function tick(req: Request) {
  const jobs = await db('mono_jobs', { p_key: req.headers.get('x-pay-key') ?? '' }); if (!Array.isArray(jobs)) return json(403, { error: 'FORBIDDEN' });
  await Promise.all(jobs.map(async (x: any) => { try {
    if (x.act === 'drop' && (await bank(x.token, 'invoice/remove', { invoiceId: x.invoice })).code === 200) await db('mono_dropped', { p_ref: x.ref });
    else await look(x.ref, x.invoice, x.token);
  } catch (e) { console.error('mono tick', (e as Error).message); } }));
  return json(200, { done: jobs.length });
}
/** Власник підключає mono: чи приймає банк токен і чий він. Браузеру кажемо лише так чи ні */
async function check(req: Request) {
  const cors = (r: Response) => { r.headers.set('Access-Control-Allow-Origin', '*'); return r; }, ticket = new URLSearchParams((await req.text()).slice(0, 500)).get('ticket') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(ticket)) return cors(json(400, { error: 'NOT_FOUND' }));
  const t = await db('mono_check', { p_ticket: ticket }); if (!t.token) return cors(json(400, { error: 'NOT_FOUND' }));
  const [d, k] = await Promise.all([bank(t.token, 'details'), bank(t.token, 'pubkey')]);
  if (d.code === 403 || k.code === 403) { await db('mono_checked', { p_ticket: ticket, p_merchant: null, p_name: null, p_key: null }); return cors(json(200, { ok: false, error: 'MONO_TOKEN' })); }
  if (!d.j?.merchantId || !k.j?.key) { console.error('mono check', d.code, k.code); return cors(json(200, { ok: false, error: 'MONO_BANK' })); }
  const r = await db('mono_checked', { p_ticket: ticket, p_merchant: String(d.j.merchantId), p_name: String(d.j.merchantName ?? ''), p_key: k.j.key });
  return cors(json(200, r.ok ? { ok: true } : { ok: false, error: 'MONO_BANK' }));
}
async function mono(req: Request, m: string, ref: string) {
  try {
    if (m === 'back') return await back(ref);                                                                       // банк може повернути й GET, і POST
    if (req.method !== 'POST') return json(405, { error: 'POST' });
    if (Number(req.headers.get('content-length') ?? 0) > MAX) return json(413, { error: 'BAD_BODY' });
    if (m === 'hook') return await hook(req, ref); if (m === 'go') return await go(req); if (m === 'tick') return await tick(req); if (m === 'check') return await check(req);
    return json(404, { error: 'NOT_FOUND' });
  } catch (e) { console.error('mono', m, (e as Error).message); const r = m === 'go' || m === 'back' ? home() : json(500, { error: 'RETRY' }); if (m === 'check') r.headers.set('Access-Control-Allow-Origin', '*'); return r; }
}

/** Тіло як є: у підписі важить кожен символ суми. Якщо прийшла форма, складаємо з неї той самий JSON */
export function toJson(text: string) {
  const t = text.trim(); if (t.startsWith('{')) return t;
  const q = new URLSearchParams(t), first = [...q.keys()][0]?.trim() ?? '';
  if (first.startsWith('{')) { try { return decodeURIComponent(t.replace(/\+/g, ' ')).replace(/=$/, ''); } catch { return ''; } }     // JSON, підписаний як форма
  return q.has('orderReference') ? JSON.stringify(Object.fromEntries(q)) : '';
}

Deno.serve(async (req: Request) => {
  const q = new URL(req.url).searchParams, m = q.get('m'), v = q.get('v'); if (m !== null) return mono(req, m, q.get('o') ?? '');
  if (v !== null) return new Response(null, { status: 303, headers: { Location: BASE + (/^[0-9a-f-]{36}$/i.test(v) ? '#pay=' + v : ''), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  if (req.method !== 'POST') return json(405, { error: 'POST' });
  if (Number(req.headers.get('content-length') ?? 0) > MAX) return json(413, { error: 'BAD_BODY' });
  const body = toJson(await req.text()); if (!body || body.length > MAX) return json(400, { error: 'BAD_BODY' });
  const k = env('SUPABASE_SERVICE_ROLE_KEY');
  try {
    const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/prepay_callback`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k, Authorization: `Bearer ${k}` }, body: JSON.stringify({ p_body: body }) });
    if (!r.ok) { console.error('prepay_callback', r.status); await r.body?.cancel(); return json(500, { error: 'RETRY' }); }     // WayForPay повторить сам
    const a = await r.json(); if (a.error) { console.error('prepay_callback', a.error); return json(400, a); }
    return json(200, a);
  } catch { console.error('prepay_callback: немає звʼязку'); return json(500, { error: 'RETRY' }); }
});
