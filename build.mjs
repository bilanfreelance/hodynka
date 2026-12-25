import { build } from 'esbuild'; import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
const OUT = process.env.OUT; // своя папка для перевірок: android/assets тоді не чіпаємо
const F = { cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116', 'cyrillic-ext': 'U+0460-052F,U+20B4', 'latin-ext': 'U+0100-02BA,U+20A0-20AB,U+20AD-20B3,U+20B5-20C0', latin: 'U+0000-00FF,U+02BB-02BC,U+2000-206F,U+20AC,U+2122,U+2212' };
const font = Object.entries(F).map(([k, r]) => `@font-face{font-family:Mulish;font-weight:200 1000;font-display:swap;src:url(data:font/woff2;base64,${readFileSync(`src/shared/fonts/mulish-${k}-wght-normal.woff2`, 'base64')}) format('woff2');unicode-range:${r}}`).join('');
// логотип у вкладці браузера: ті самі дванадцять пелюсток, що й Logo в src/shared/ui.jsx
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200"><circle r="100" fill="#6D50E0"/>${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30}) translate(0 -38)" d="M0 0C12.65-8 23-26 0-50C-23-26-12.65-8 0 0Z" fill="${i === 2 ? '#FBFC7C' : '#fff'}"/>`).join('')}</svg>`;
const favicon = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${Buffer.from(ICON).toString('base64')}">`;
// Застосунок як іконка на початковому екрані iPhone чи компʼютера. У APK це не потрібно
const PWA = '<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><meta name="apple-mobile-web-app-title" content="Hodynka">';
async function page(dir, title, out, extra = '') {
  if (!existsSync(`src/${dir}/main.jsx`)) return console.log('skip', dir);
  const r = await build({ entryPoints: [`src/${dir}/main.jsx`], bundle: true, minify: true, write: false, outdir: 'x', target: ['chrome87', 'safari14'], charset: 'utf8', jsx: 'automatic', jsxImportSource: 'preact', loader: { '.css': 'css' }, define: { 'process.env.NODE_ENV': '"production"' }, alias: { react: 'preact/compat', 'react-dom': 'preact/compat' } });
  const js = r.outputFiles.find(f => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script'), css = r.outputFiles.find(f => f.path.endsWith('.css'))?.text || '';
  const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${title}</title><meta name="theme-color" content="#F7F7F9"><meta name="referrer" content="no-referrer">${favicon}${extra}<style>${font}${css}</style></head><body><div id="app"></div><noscript>Щоб записатися, увімкніть JavaScript.</noscript><script>${js}</script></body></html>`;
  for (const o of out) { mkdirSync(o.slice(0, o.lastIndexOf('/')), { recursive: true }); writeFileSync(o, o.startsWith('android/') ? html.replace(PWA, '') : html); } console.log(dir, Math.round(html.length / 1024) + ' KB', Math.round(js.length / 1024) + ' KB js');
}
const D = OUT || 'dist'; mkdirSync(D, { recursive: true });
await page('app', 'Hodynka', OUT ? [`${D}/app/index.html`] : ['dist/app/index.html', 'android/assets/index.html'], '<meta name="robots" content="noindex"><meta name="apple-mobile-web-app-capable" content="yes">' + PWA);
await build({ entryPoints: ['src/app/sw.js'], bundle: true, minify: true, outfile: `${D}/app/sw.js`, target: ['es2020'], charset: 'utf8' });
for (const s of [180, 192, 512]) writeFileSync(`${D}/app/icon-${s}.png`, readFileSync(`src/app/icons/icon-${s}.png`));
writeFileSync(`${D}/app/manifest.webmanifest`, JSON.stringify({ id: './', name: 'Hodynka', short_name: 'Hodynka', description: 'Записи, графік і команда', lang: 'uk', start_url: './', scope: './', display: 'standalone', background_color: '#F7F7F9', theme_color: '#F7F7F9', icons: [192, 512].map(s => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' })) }));
await page('web', 'Онлайн-запис', [`${D}/index.html`]);
if (existsSync('src/web/widget.js')) { await build({ entryPoints: ['src/web/widget.js'], bundle: true, minify: true, outfile: `${D}/widget.js`, target: ['es2017'] }); }
writeFileSync(`${D}/.nojekyll`, '');
