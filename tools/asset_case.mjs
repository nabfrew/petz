// Every file under data that a node program reads, compared letter for letter with its name on disk: Windows opens
// "X.TXT" for "X.txt", a Linux web server does not.  Loaded in front of any run, e.g. the tests (from the repo root):
//   CASE_OUT=work/case.txt NODE_OPTIONS="--import=./tools/asset_case.mjs" npm test; grep BAD work/case.txt
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url'; import path from 'node:path';
const dirs = new Map(), OUT = process.env.CASE_OUT; let n = 0; const bad = new Set();
const rd = fs.readdirSync;
function check(p) {
  try {
    if (p instanceof URL) p = fileURLToPath(p); if (typeof p !== 'string') return;
    p = path.resolve(p); const parts = p.split(path.sep), i = parts.lastIndexOf('data'); if (i < 0) return; n++;
    let d = parts.slice(0, i + 1).join(path.sep);
    for (const s of parts.slice(i + 1)) {
      if (!dirs.has(d)) { let l = null; try { l = new Set(rd(d)); } catch {} dirs.set(d, l); }
      const l = dirs.get(d); if (!l) return;
      if (!l.has(s)) { const hit = [...l].find((x) => x.toLowerCase() === s.toLowerCase()); if (hit) { const m = parts.slice(i + 1).join('/') + '  real: ' + hit; if (!bad.has(m)) { bad.add(m); fs.appendFileSync(OUT, 'BAD ' + m + '\n'); } } return; }
      d += path.sep + s;
    }
  } catch {}
}
for (const [o, k] of [[fs, 'readFileSync'], [fs, 'readFile'], [fsp, 'readFile'], [fs, 'openSync'], [fsp, 'open']]) { const f = o[k]; o[k] = function (p, ...a) { check(p); return f.call(this, p, ...a); }; }
syncBuiltinESMExports();
process.on('exit', () => { if (n) fs.appendFileSync(OUT, [`reads ${n}`].join('\n') + '\n'); });
