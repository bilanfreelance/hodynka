// WayForPay стукає сюди двічі: сервер повідомляє про оплату (POST з JSON), а браузер клієнта повертається після неї (?v=запис).
// Відкрита функція, без JWT. Нічого не вирішує сама: підпис, суму й замовлення перевіряє база (prepay_callback), ключів магазинів тут немає.
// Повернення теж іде сюди, бо WayForPay може прислати браузер методом POST, а GitHub Pages на POST не відповідає.
const env = (k: string) => Deno.env.get(k) ?? '', BASE = env('WEB_URL') || 'https://bilanfreelance.github.io/hodynka/', MAX = 20000;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

/** Тіло як є: у підписі важить кожен символ суми. Якщо прийшла форма, складаємо з неї той самий JSON */
export function toJson(text: string) {
  const t = text.trim(); if (t.startsWith('{')) return t;
  const q = new URLSearchParams(t), first = [...q.keys()][0]?.trim() ?? '';
  if (first.startsWith('{')) { try { return decodeURIComponent(t.replace(/\+/g, ' ')).replace(/=$/, ''); } catch { return ''; } }     // JSON, підписаний як форма
  return q.has('orderReference') ? JSON.stringify(Object.fromEntries(q)) : '';
}

Deno.serve(async (req: Request) => {
  const v = new URL(req.url).searchParams.get('v');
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
