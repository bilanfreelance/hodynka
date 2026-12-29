import { build } from 'esbuild'; import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, rmSync, cpSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { dirname, relative, resolve } from 'node:path';
const OUT = process.env.OUT; // своя папка для перевірок: android/assets тоді не чіпаємо
const F = { cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116', 'cyrillic-ext': 'U+0460-052F,U+20B4', 'latin-ext': 'U+0100-02BA,U+20A0-20AB,U+20AD-20B3,U+20B5-20C0', latin: 'U+0000-00FF,U+02BB-02BC,U+2000-206F,U+20AC,U+2122,U+2212' };
const font = Object.entries(F).map(([k, r]) => `@font-face{font-family:Mulish;font-weight:200 1000;font-display:swap;src:url(data:font/woff2;base64,${readFileSync(`src/shared/fonts/mulish-${k}-wght-normal.woff2`, 'base64')}) format('woff2');unicode-range:${r}}`).join('');
// логотип у вкладці браузера: ті самі дванадцять пелюсток, що й Logo в src/shared/ui.jsx
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200"><circle r="100" fill="#6D50E0"/>${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30}) translate(0 -38)" d="M0 0C12.65-8 23-26 0-50C-23-26-12.65-8 0 0Z" fill="${i === 2 ? '#FBFC7C' : '#fff'}"/>`).join('')}</svg>`;
const favicon = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${Buffer.from(ICON).toString('base64')}">`;
// Застосунок як іконка на початковому екрані iPhone чи компʼютера. У APK це не потрібно
const PWA = '<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><meta name="apple-mobile-web-app-title" content="Hodynka">';
// Оренда на сторінці клієнта: окремий файл stay-<відбиток>.js. Спільне (preact, ui, lib…) він бере зі сторінки через globalThis.__hdk,
// тож закладам без оренди додається лише короткий перелік. Перелік збираємо самі: дивимося, що саме просять файли src/web/stay
const HOST = /^(preact(\/.*)?|\.\.\/(?!stay\/|\.\.\/shared\/territory).*|\.\/(ui\.jsx|dates\.js))$/, opts = { bundle: true, minify: true, write: false, outdir: 'x', target: ['chrome87', 'safari14'], charset: 'utf8', jsx: 'automatic', jsxImportSource: 'preact', loader: { '.css': 'css' }, define: { 'process.env.NODE_ENV': '"production"' } };
async function stay() {
  const need = {}, key = (from, dir) => from.startsWith('.') ? relative('src', resolve(dir, from)) : from;
  const put = (k, n) => { (need[k] ||= new Set()).add(n); };
  const files = [...readdirSync('src/web/stay').filter(f => f.endsWith('.jsx') && f !== 'load.jsx').map(f => 'src/web/stay/' + f), 'src/shared/territory.jsx', 'src/shared/territory-live.js', 'src/shared/territory-view.js', 'src/shared/territory-spread.js', 'src/shared/territory-groups.js', 'src/shared/territory-geo.js', 'src/shared/territory-styles.js', 'src/shared/territory-real.js', 'src/shared/live/layer.jsx', 'src/shared/live/kit.js', 'src/shared/live/scene.js'];
  ['jsx', 'jsxs', 'Fragment'].forEach(n => put('preact/jsx-runtime', n));
  for (const f of files) for (const [, names, from] of readFileSync(f, 'utf8').matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) if (HOST.test(from)) names.split(',').map(x => x.trim().split(' as ')[0]).filter(Boolean).forEach(n => put(key(from, dirname(f)), n));
  const plug = { name: 'host', setup(b) {
    b.onResolve({ filter: /^[p.]/ }, a => !HOST.test(a.path) || a.path.endsWith('.css') || a.kind === 'entry-point' ? null : { path: key(a.path, a.resolveDir), namespace: 'host' });
    b.onLoad({ filter: /.*/, namespace: 'host' }, a => ({ contents: `const h=globalThis.__hdk[${JSON.stringify(a.path)}];` + [...need[a.path] || []].map(n => `export const ${n}=h.${n};`).join('') }));
  } };
  const r = await build({ ...opts, entryPoints: ['src/web/stay/index.jsx'], format: 'esm', plugins: [plug] }), css = r.outputFiles.find(f => f.path.endsWith('.css'))?.text || '';
  const js = r.outputFiles.find(f => f.path.endsWith('.js')).text + `;{const s=document.createElement('style');s.textContent=${JSON.stringify(css)};document.head.append(s)}`, name = `stay-${createHash('sha256').update(js).digest('hex').slice(0, 10)}.js`;
  const src = Object.entries(need).map(([k, v], i) => [`import {${[...v].map(n => `${n} as ${n}_${i}`)}} from ${JSON.stringify(k.startsWith('shared') || k.startsWith('web') ? './src/' + k : k)};`, `${JSON.stringify(k)}:{${[...v].map(n => `${n}:${n}_${i}`)}}`]);
  return { js, name, host: src.map(x => x[0]).join('') + `globalThis.__hdk={${src.map(x => x[1])}};` };
}
async function page(dir, title, out, extra = '', part) {
  if (!existsSync(`src/${dir}/main.jsx`)) return console.log('skip', dir);
  const r = await build({ ...opts, entryPoints: [`src/${dir}/main.jsx`], define: { ...opts.define, __STAY__: JSON.stringify(part?.name || ''), __EN__: JSON.stringify(part?.en || '') }, plugins: part?.host ? [{ name: 'part', setup(b) { b.onResolve({ filter: /^stay:host$/ }, () => ({ path: 'host', namespace: 'part' })); b.onLoad({ filter: /.*/, namespace: 'part' }, () => ({ contents: part.host, resolveDir: '.' })); } }] : [], alias: { react: 'preact/compat', 'react-dom': 'preact/compat' } });
  const js = r.outputFiles.find(f => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script'), css = r.outputFiles.find(f => f.path.endsWith('.css'))?.text || '';
  const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${title}</title><meta name="theme-color" content="#F7F7F9"><meta name="referrer" content="no-referrer">${favicon}${extra}<style>${font}${css}</style></head><body><div id="app"></div><noscript>Щоб записатися, увімкніть JavaScript.</noscript><script>${js}</script></body></html>`;
  for (const o of out) { mkdirSync(o.slice(0, o.lastIndexOf('/')), { recursive: true }); writeFileSync(o, o.startsWith('android/') ? html.replace(PWA, '') : html); } console.log(dir, Math.round(html.length / 1024) + ' KB', Math.round(js.length / 1024) + ' KB js');
}
const D = OUT || 'dist'; mkdirSync(D, { recursive: true });
// Словник застосунку: спільний зі сторінкою запису плюс свій. В APK лежить поруч із index.html
const put = (dicts, to) => { const js = `globalThis.__en=${JSON.stringify(Object.assign({}, ...dicts.map(f => JSON.parse(readFileSync(f, 'utf8')))))}`, name = `en-${createHash('sha256').update(js).digest('hex').slice(0, 10)}.js`; for (const d of to) { mkdirSync(d, { recursive: true }); for (const f of readdirSync(d)) if (/^en-\w+\.js$/.test(f)) rmSync(`${d}/${f}`); writeFileSync(`${d}/${name}`, js); } console.log('english', Math.round(js.length / 1024) + ' KB'); return name; };
await page('app', 'Hodynka', OUT ? [`${D}/app/index.html`] : ['dist/app/index.html', 'android/assets/index.html'], '<meta name="robots" content="noindex"><meta name="apple-mobile-web-app-capable" content="yes">' + PWA, { en: put(['src/web/en.json', 'src/app/en.json'], OUT ? [`${D}/app`] : ['dist/app', 'android/assets']) });
await build({ entryPoints: ['src/app/sw.js'], bundle: true, minify: true, outfile: `${D}/app/sw.js`, target: ['es2020'], charset: 'utf8' });
for (const s of [180, 192, 512]) writeFileSync(`${D}/app/icon-${s}.png`, readFileSync(`src/app/icons/icon-${s}.png`));
writeFileSync(`${D}/app/manifest.webmanifest`, JSON.stringify({ id: './', name: 'Hodynka', short_name: 'Hodynka', description: 'Записи, графік і команда', lang: 'uk', start_url: './', scope: './', display: 'standalone', background_color: '#F7F7F9', theme_color: '#F7F7F9', icons: [192, 512].map(s => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' })) }));
for (const f of readdirSync(D)) if (/^stay-\w+\.js$/.test(f)) rmSync(`${D}/${f}`);
const part = await stay(); writeFileSync(`${D}/${part.name}`, part.js); part.en = put(['src/web/en.json'], [D]); console.log('оренда', Math.round(part.js.length / 1024) + ' KB js');
await page('web', 'Онлайн-запис', [`${D}/index.html`], '', part);
if (existsSync('src/web/widget.js')) { await build({ entryPoints: ['src/web/widget.js'], bundle: true, minify: true, outfile: `${D}/widget.js`, target: ['es2017'] }); }
cpSync('src/web/real', `${D}/real`, { recursive: true }); // картинки місцевості для реалістичної карти
writeFileSync(`${D}/.nojekyll`, '');
