// Усі українські рядки коду, що їх бачить людина: для словників.   node dev/strings.mjs app|web  → JSON-масив ключів, яких немає в словнику
import * as espree from 'espree'; import fs from 'node:fs'; import path from 'node:path';
const what = process.argv[2] || 'app', UK = /[а-яіїєґ]/i, out = new Map();
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.jsx?$/.test(e.name) && e.name !== 'sw.js' ? [path.join(d, e.name)] : []);
const add = (s, f) => { if (UK.test(s) && !out.has(s)) out.set(s, f); };
for (const f of [...walk('src/' + what), ...walk('src/shared')]) {
  const ast = espree.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } });
  (function go(n) {
    if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(go);
    if (n.type === 'JSXText') { const l = n.value.split(/\n/).map((x, i, a) => (i ? x.trimStart() : x)[i < a.length - 1 ? 'trimEnd' : 'toString']()).filter(Boolean).join(' '); add(l, f); }
    else if (n.type === 'Literal' && typeof n.value === 'string') add(n.value, f);
    else if (n.type === 'TemplateLiteral') add(n.quasis.map(q => q.value.cooked).join('{}'), f);
    for (const k in n) if (k !== 'parent' && k !== 'loc' && k !== 'range') go(n[k]);
  })(ast);
}
const read = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}, dict = { ...read('src/web/en.json'), ...(what === 'app' ? read('src/app/en.json') : {}) };
const miss = [...out].filter(([s]) => dict[s] === undefined);
if (process.argv[3] === '-f') for (const [s, f] of miss) console.log(f.replace('src/', '') + '\t' + JSON.stringify(s)); else console.log(JSON.stringify(miss.map(x => x[0]), null, 0));
console.error(`${what}: усього ${out.size}, без перекладу ${miss.length}`);
