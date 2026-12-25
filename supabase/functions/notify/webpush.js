// Web Push без вмісту: досить підпису VAPID (RFC 8292), шифрувати нічого.
const b64 = x => btoa(typeof x === 'string' ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
export async function newKeys() {
  const k = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  return { pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)), priv: await crypto.subtle.exportKey('jwk', k.privateKey) };
}
/** Перепустка на 12 годин для одного сервера сповіщень */
export async function pass(keys, origin, sub, now = Math.floor(Date.now() / 1000)) {
  const exp = now + 12 * 3600, body = `${b64('{"typ":"JWT","alg":"ES256"}')}.${b64(JSON.stringify({ aud: origin, exp, sub }))}`;
  const k = await crypto.subtle.importKey('jwk', keys.priv, ALG, false, ['sign']);
  return { t: `${body}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, new TextEncoder().encode(body)))}`, exp };
}
/** Повертає ok | dead | retry */
export async function webPush(keys, url, sub, save, send = fetch) {
  const origin = new URL(url).origin, now = Math.floor(Date.now() / 1000); let p = keys.passes[origin];
  if (!p || p.exp < now + 1800) { p = keys.passes[origin] = await pass(keys, origin, sub); await save({ [origin]: p }); }
  const r = await send(url, { method: 'POST', redirect: 'error', headers: { TTL: '3600', Urgency: 'high', 'Content-Length': '0', Authorization: `vapid t=${p.t}, k=${keys.pub}` } });
  if (r.ok) { await r.body?.cancel(); return 'ok'; }
  const t = await r.text(); if (r.status === 404 || r.status === 410 || /VapidPkHashMismatch/.test(t)) return 'dead';
  console.error('webpush', origin, r.status, t.slice(0, 200)); return 'retry';
}
