// Забирає з бази готові завдання і відправляє: сигнали на телефони закладу (Firebase) і листи клієнтам (SMTP).
// Секрети лише в налаштуваннях Supabase: FIREBASE_KEY (JSON сервісного акаунта), SMTP_PASS і TELEGRAM_BOT_TOKEN.
// Викликає тільки база: ключ із заголовка перевіряє вона сама (notify_take).
import nodemailer from 'npm:nodemailer@7.0.11';
import { letter } from './letter.js';
import { sendTelegram } from './telegram.js';
import { newKeys, webPush } from './webpush.js';

const env = (k: string) => Deno.env.get(k) ?? '', BASE = 'https://bilanfreelance.github.io/hodynka/';
const rpc = async (fn: string, args: unknown) => {
  const k = env('SUPABASE_SERVICE_ROLE_KEY'), r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: k, Authorization: `Bearer ${k}` }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
};

// ---------- Firebase ----------
const b64 = (x: string | ArrayBuffer) => btoa(typeof x === 'string' ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let pass = { token: '', until: 0 };
async function googleToken(key: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000); if (pass.until > now + 60) return pass.token;
  const body = `${b64('{"alg":"RS256","typ":"JWT"}')}.${b64(JSON.stringify({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))}`;
  const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']), sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(body));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${b64(sig)}` }) }), j = await r.json();
  if (!r.ok) throw new Error('google token: ' + j.error); pass = { token: j.access_token, until: now + j.expires_in }; return pass.token;
}
/** Порожній сигнал «є новини»: імена й послуги через Google не проходять. Повертає ok | dead | retry */
async function push(key: { project_id: string; client_email: string; private_key: string }, token: string) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${key.project_id}/messages:send`, { method: 'POST', headers: { Authorization: 'Bearer ' + await googleToken(key), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { token, data: { k: 'news' }, android: { priority: 'HIGH', ttl: '3600s' } } }) });
  if (r.ok) { await r.body?.cancel(); return 'ok'; }
  const t = await r.text(); if (r.status === 404 || /UNREGISTERED|SENDER_ID_MISMATCH/.test(t)) return 'dead';
  console.error('push', r.status, t.slice(0, 300)); return 'retry';
}

type Job = { id: number; kind: string; tokens?: string[]; email?: string; manage?: string; lang?: string; visit?: Record<string, unknown>; info?: Record<string, unknown> };
Deno.serve(async req => {
  const p_key = req.headers.get('x-notify-key') ?? ''; if (req.method !== 'POST' || !p_key) return new Response('', { status: 404 });
  let jobs: Job[]; try { jobs = await rpc('notify_take', { p_key }); } catch (e) { console.error(String(e)); return new Response('', { status: 403 }); }
  const ok: number[] = [], dead: string[] = [];
  // Ключі для сповіщень у браузері: створюємо один раз, далі беремо з бази
  const vapid = async () => (await rpc('notify_vapid', { p_key })) ?? rpc('notify_vapid', { p_key, p: await newKeys() });
  const ring = async (all: string[]) => {
    const web = all.filter(t => t.startsWith('https://')), phones = all.filter(t => !t.startsWith('https://')), fail = (e: unknown) => { console.error(String(e)); return 'retry'; };
    const keys = await vapid(), fb = env('FIREBASE_KEY') ? JSON.parse(env('FIREBASE_KEY')) : null; if (!fb && phones.length) console.error('FIREBASE_KEY не задано');
    const res = new Map<string, string>(), by: Record<string, string[]> = {}; web.forEach(t => (by[new URL(t).origin] ??= []).push(t));
    await Promise.all([...phones.map(async t => res.set(t, fb ? await push(fb, t).catch(fail) : 'retry')),
      ...Object.values(by).map(async l => { for (const t of l) res.set(t, await webPush(keys, t, 'mailto:hodynka@bilandesign.site', (pass: unknown) => rpc('notify_vapid', { p_key, p: { pass } })).catch(fail)); })]);
    return res;
  };
  const pushes = async () => {
    const list = jobs.filter(j => j.kind === 'push'); if (!list.length) return void await vapid();
    const res = await ring([...new Set(list.flatMap(j => j.tokens!))]);
    for (const [t, r] of res) if (r === 'dead') dead.push(t);
    for (const j of list) if (j.tokens!.every(t => res.get(t) !== 'retry')) ok.push(j.id);
  };
  const mails = async () => {
    const list = jobs.filter(j => j.email); if (!list.length) return;
    if (!env('SMTP_PASS')) return console.error('SMTP_PASS не задано');
    const user = env('SMTP_USER') || 'hodynka@bilandesign.site', box = nodemailer.createTransport({ host: env('SMTP_HOST') || 'mail.adm.tools', port: 465, secure: true, pool: true, maxConnections: 2, auth: { user, pass: env('SMTP_PASS') } });
    await Promise.all(list.map(async j => {
      try { const l = letter(j as never, BASE); await box.sendMail({ from: { name: l.from, address: user }, to: j.email, subject: l.subject, html: l.html, text: l.text, headers: { 'Auto-Submitted': 'auto-generated', ...(l as { headers?: Record<string, string> }).headers } }); ok.push(j.id); }
      catch (e) { console.error('mail', j.kind, (e as { responseCode?: number }).responseCode ?? '', String((e as Error).message).replace(/\S+@\S+/g, '…').slice(0, 200)); if ([550, 551, 553].includes((e as { responseCode?: number }).responseCode ?? 0)) ok.push(j.id); }
    }));
    box.close();
  };
  // Токена немає або його прибрали: кнопки на сторінках запису зникають, решта працює як раніше
  const telegram = async () => {
    const t = env('TELEGRAM_BOT_TOKEN').trim(); if (!t) return void await rpc('bot_ready', { p_name: null });
    const list = await rpc('tg_take', { p_key, p_base: env('WEB_URL') || BASE }); if (!list.length) return;
    const r = await sendTelegram(t, list, { api: env('TELEGRAM_API') || undefined });
    if (r.off) await rpc('bot_ready', { p_name: null });
    if (r.ok.length || r.gone.length) await rpc('tg_done', { p_key, p_ok: r.ok, p_gone: r.gone });
  };
  await Promise.all([telegram().catch(e => console.error(String(e))), pushes().catch(e => console.error(String(e))), mails().catch(e => console.error(String(e)))]);
  if (ok.length || dead.length) await rpc('notify_done', { p_key, p_ok: ok, p_dead: dead });
  return Response.json({ taken: jobs.length, done: ok.length });
});
