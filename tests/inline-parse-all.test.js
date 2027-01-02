/* Glob inline-script parse test over ALL html in the repo (Batch 5).
   Includes root, pages/, site/ and backups — a bracket bug anywhere
   fails here. Non-JS blocks (JSON-LD etc.) are skipped by type. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
let n = 0;
function ok(c, m) { n++; if (!c) { console.error('FAIL:', m); process.exit(1); } }
function walk(d, out) {
  out = out || [];
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}
const files = walk(root);
let blocks = 0, skipped = 0; const fails = [];
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi; let m;
  while ((m = re.exec(s))) {
    if (/\bsrc=/.test(m[1])) continue;
    const t = (m[1].match(/type="([^"]+)"/) || [])[1];
    if (t && !/javascript|module/.test(t)) { skipped++; continue; }
    if (!m[2].trim()) continue;
    blocks++;
    try { new vm.Script(m[2], { filename: f }); }
    catch (e) { fails.push(path.relative(root, f) + ': ' + e.message.split('\n')[0]); }
  }
}
ok(files.length >= 180, 'glob covers repo html, got ' + files.length);
ok(blocks >= 500, 'inline JS blocks parsed, got ' + blocks);
ok(fails.length === 0, 'inline parse failures:\n' + fails.join('\n'));
console.log('inline-parse-all: ' + n + ' assertions, ' + files.length +
  ' html, ' + blocks + ' JS blocks, ' + skipped + ' non-JS skipped, 0 failures');
