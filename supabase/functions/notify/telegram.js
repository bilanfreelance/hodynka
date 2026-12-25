// Повідомлення в Telegram. Тексти вже готові (база: tg_take), тут лише надсилання.
/** jobs: [{ id, body }]. Повертає { ok: [id], gone: [chat], off }. Що не надіслалося, база віддасть ще раз пізніше */
export async function sendTelegram(token, jobs, { api = 'https://api.telegram.org', pause = 1100, part = 20 } = {}) {
  const ok = [], gone = [], out = { ok, gone, off: false }; let stop = false;
  // Telegram дозволяє близько 30 повідомлень на секунду всім разом
  for (let i = 0; i < jobs.length && !stop; i += part) {
    if (i) await new Promise(r => setTimeout(r, pause));
    await Promise.all(jobs.slice(i, i + part).map(async j => {
      try {
        const r = await fetch(`${api}/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(j.body) }), a = await r.json();
        if (a.ok) return void ok.push(j.id);
        const why = String(a.description ?? '').slice(0, 120); console.error('telegram', r.status, why);
        if (r.status === 401) out.off = stop = true;                                                      // токен відкликали
        else if (r.status === 429) stop = true;
        else if (r.status === 403 || (r.status === 400 && /chat not found/i.test(why))) { ok.push(j.id); gone.push(j.body.chat_id); }
        else if (r.status === 400) ok.push(j.id);                                                         // такого тексту Telegram не прийме й удруге
      } catch { console.error('telegram: немає звʼязку'); }                                                // без подробиць: в адресі токен
    }));
  }
  return out;
}
