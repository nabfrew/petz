// The small files of public/data in one, for the tests: a start asks for about 4000 files, and Windows takes seconds to open
// so many, in every process anew. tests/helpers/bundle-data.ts makes it, before the tests, from the files as they are then.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

/** Larger ones are read by themselves: they are few, and most of the bytes. */
const SMALL = 64_000;
interface Index { from: string; file: string; /** Where each begins and how long it is; null: only that there is one. */ files: Record<string, [at: number, size: number] | null> }
const INDEX = 'index.json';

/** Makes it in this folder, unless there is one of the very same files (by their sizes and dates). */
export function makeBundle(dataDir: string, folder: string): void {
  const names = readdirSync(dataDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dataDir.length + 1).replaceAll('\\', '/')).sort();
  const hash = createHash('sha256').update(`1 ${SMALL}\n`), sizes = new Map<string, number>();
  for (const name of names) { const s = statSync(join(dataDir, name)); sizes.set(name, s.size); hash.update(`${name} ${s.size} ${s.mtimeMs}\n`); }
  const from = hash.digest('hex').slice(0, 16), index = join(folder, INDEX), old = readIndex(folder);
  if (old?.from === from && existsSync(join(folder, old.file))) return;
  mkdirSync(folder, { recursive: true });
  rmSync(index, { force: true });
  const file = `${from}-${process.pid}.bin`, out = openSync(join(folder, file), 'w'), files: Index['files'] = {};
  let at = 0;
  for (const name of names) {
    if (sizes.get(name)! > SMALL) { files[name] = null; continue; }
    const b = readFileSync(join(dataDir, name));
    for (let n = 0; n < b.length;) n += writeSync(out, b, n);
    files[name] = [at, b.length];
    at += b.length;
  }
  closeSync(out);
  // (whole, or not there: other processes may be reading)
  writeFileSync(`${index}.${process.pid}`, JSON.stringify({ from, file, files } satisfies Index));
  renameSync(`${index}.${process.pid}`, index);
  for (const other of readdirSync(folder)) if (other.endsWith('.bin') && other !== file) try { rmSync(join(folder, other)); } catch { /* (somebody still reads it) */ }
}

function readIndex(folder: string): Index | null {
  try { return JSON.parse(readFileSync(join(folder, INDEX), 'utf8')) as Index; } catch { return null; }
}

export interface Bundle {
  /** A file of the data by its exact name; null if it is not in here: it can be there all the same. */
  read(name: string): Buffer<ArrayBuffer> | null;
  /** Certainly no file, however it is spelt. */
  isAbsent(name: string): boolean;
}

let opened: Bundle | null | undefined;
/** The one that this run has made, if it has. */
export function dataBundle(folder = process.env.PETZ_DATA_BUNDLE): Bundle | null {
  if (opened !== undefined) return opened;
  const index = folder ? readIndex(folder) : null;
  if (!index) return opened = null;
  let file: number;
  try { file = openSync(join(folder!, index.file), 'r'); } catch { return opened = null; }
  const files = new Map(Object.entries(index.files)), anyCase = new Set(Object.keys(index.files).map((f) => f.toLowerCase()));
  return opened = {
    read(name) {
      const where = files.get(name);
      if (!where) return null;
      const [at, size] = where, b = Buffer.from(new ArrayBuffer(size));
      for (let n = 0; n < size;) {
        const got = readSync(file, b, n, size - n, at + n);
        if (!got) throw new Error(`${name}: the bundle of the data ends too early (${index.file})`);
        n += got;
      }
      return b;
    },
    isAbsent: (name) => /^[\w .&'()!,/-]+$/.test(name) && !/(^|\/)\.*(\/|$)/.test(name) && !anyCase.has(name.toLowerCase()),
  };
}
