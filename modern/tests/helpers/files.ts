// The game data in public/data, for tests that read many files of a kind.
import { readFileSync, readdirSync } from 'node:fs';
import { haveData } from './port';

let all: string[] | null = null;
/** The files whose path matches, as the game names them ('Catz/Bunny/BHD/BN.bhd'). None without the data: a test that is skipped is still set up. */
export function dataFiles(which: RegExp): string[] {
  if (!haveData) return [];
  all ??= readdirSync('public/data', { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).sort();
  return all.filter((f) => which.test(f));
}

export function dataFile(path: string): ArrayBuffer {
  const b = readFileSync(`public/data/${path}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
