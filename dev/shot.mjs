// Знімки екранів у справжньому Chrome для перевірки очима.
//   PORT_BASE=100 node dev/shot.mjs кроки.json [тека]      сервер має вже працювати з --seed і тим самим PORT_BASE
// кроки.json: [{ "as": "olena"|"mariia"|null, "url": "/app/", "dark": false, "w": 360, "h": 800, "do": [["go","stats"],["click","Текст"],["type","Підпис поля","значення"],["wait",300],["drag",[[x,y],…]],["touch","код, що повертає точки"],["key","ArrowLeft"],["js","код"],["shot","назва"],["full","назва на всю висоту"]] }]
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const N = +(process.env.PORT_BASE || 0), WEB = `http://127.0.0.1:${5173 + N}`, API = `http://127.0.0.1:${54321 + N}`, PORT = +(process.env.CDP || 9300 + N / 100), out = process.argv[3] || '/tmp/shots', plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.mkdirSync(out, { recursive: true }); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdk-chrome-')), nap = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME || 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
let bad = 0;
try {
  let tabs; for (let i = 0; i < 60 && !tabs; i++) { await nap(150); tabs = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()).catch(() => null); }
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  let id = 0; const wait = new Map(), send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const [ok, no] = wait.get(d.id); wait.delete(d.id); d.error ? no(new Error(d.error.message)) : ok(d.result); } else if (d.method === 'Runtime.exceptionThrown') { bad++; console.log('  ✗ помилка на сторінці:', d.params.exceptionDetails.exception?.description?.slice(0, 300)); } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') console.log('  console.error:', d.params.args.map(a => a.value || a.description).join(' ').slice(0, 300)); };
  const js = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'js'); return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable'); const AGENT = await js('navigator.userAgent');
  for (const s of plan) {
    const w = s.w || 390, h = s.h || 844; await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s.scale || 1, mobile: w < 700 });
    await send('Emulation.setUserAgentOverride', { userAgent: s.ua || AGENT, platform: s.ua ? 'iPhone' : '' }); await send('Page.navigate', { url: WEB + '/404-порожньо' }); await nap(200); await js('localStorage.clear(); sessionStorage.clear()');
    if (s.as) { const r = await fetch(`${API}/auth/v1/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: s.as + '@test.ua', token: '123456', type: 'email' }) }).then(x => x.json()); await js(`localStorage.setItem('hdk.session', ${JSON.stringify(JSON.stringify(r))})`); }
    await js(`localStorage.setItem('hdk.theme', ${JSON.stringify(JSON.stringify(s.dark ? 'dark' : 'light'))})`);
    await send('Page.navigate', { url: WEB + (s.url || '/app/') }); await nap(1500);
    for (const [a, x, y] of s.do) try {
      if (a === 'go') { await js(`window.__open(${JSON.stringify('hodynka://go/' + x)})`); await nap(900); }
      else if (a === 'drag' || a === 'touch') {                                   // справжні події вказівника: x = [[x,y],…] у пікселях вікна або код, що їх повертає
        const l = typeof x === 'string' ? await js(x) : x, T = a === 'touch', ev = (type, [px, py]) => T ? send('Input.dispatchTouchEvent', { type: { mousePressed: 'touchStart', mouseMoved: 'touchMove', mouseReleased: 'touchEnd' }[type], touchPoints: type === 'mouseReleased' ? [] : [{ x: px, y: py }] }) : send('Input.dispatchMouseEvent', { type, x: px, y: py, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
        if (T) await send('Emulation.setTouchEmulationEnabled', { enabled: true }); await ev('mousePressed', l[0]); for (let i = 1; i < l.length; i++) for (let k = 1; k <= 6; k++) { await ev('mouseMoved', l[i].map((v, c) => l[i - 1][c] + (v - l[i - 1][c]) * k / 6)); await nap(8); } if (y !== 'hold') await ev('mouseReleased', l[l.length - 1]); await nap(250); }
      else if (a === 'key') { const M = { Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Escape: 27 }; for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: x, code: x, windowsVirtualKeyCode: M[x] }); await nap(120); }
      else if (a === 'click') { const ok = await js(`(() => { const t = ${JSON.stringify(x)}, l = [...document.querySelectorAll('button,a,[role=button],label,select')].filter(e => e.offsetParent && !e.disabled), f = l.find(e => (e.getAttribute('aria-label') || e.innerText).trim() === t) || l.filter(e => ((e.getAttribute('aria-label') || '') + ' ' + e.innerText).includes(t)).sort((p, q) => p.innerText.length - q.innerText.length)[0]; if (!f) return false; f.scrollIntoView({ block: 'center' }); f.click(); return true; })()`); if (!ok) throw new Error('немає кнопки'); await nap(700); }
      else if (a === 'type') { const ok = await js(`(() => { const t = ${JSON.stringify(x)}, l = [...document.querySelectorAll('label')].find(e => e.innerText.includes(t) && e.querySelector('input,textarea')), i = l ? l.querySelector('input,textarea') : [...document.querySelectorAll('input,textarea')].find(e => (e.placeholder + (e.getAttribute('aria-label') || '')).includes(t)); if (!i) return false; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i), 'value').set.call(i, ${JSON.stringify(y ?? '')}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); if (!ok) throw new Error('немає поля'); await nap(150); }
      else if (a === 'wait') await nap(x); else if (a === 'js') console.log('  js:', JSON.stringify(await js(x)));
      else if (a === 'shot' || a === 'full') {
        let H = h; if (a === 'full') { H = Math.min(4000, Math.max(h, await js(`(() => { const b = document.querySelector('.scr-b'); return b ? b.scrollHeight + (document.querySelector('.scr-f')?.offsetHeight || 0) + 40 : document.documentElement.scrollHeight; })()`))); await send('Emulation.setDeviceMetricsOverride', { width: w, height: H, deviceScaleFactor: s.scale || 1, mobile: w < 700 }); await nap(400); }
        const wide = await js('document.documentElement.scrollWidth - innerWidth'); if (wide > 0) { bad++; console.log(`  ✗ ${x}: вміст ширший за екран на ${wide} пікселів`); }
        fs.writeFileSync(path.join(out, x + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); console.log('  ' + path.join(out, x + '.png'));
        if (a === 'full') { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s.scale || 1, mobile: w < 700 }); await nap(150); }
      }
    } catch (e) { bad++; console.log(`  ✗ ${a} ${x}: ${e.message.slice(0, 200)}`); }
  }
  ws.close();
} finally { chrome.kill(); }
await nap(300); process.exit(bad ? 1 : 0);
