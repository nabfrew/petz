// Our ZIP files: read again by a reader of the test's own, and by Python's where there is one.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 as nodesOwn } from 'node:zlib';
import { expect, test, vi } from 'vitest';
import { crc32 } from '@/core/crc32';
import { zip, type ZipFile } from '@/core/zip';
import { unzip } from '../helpers/unzip';

const bytes = (...b: number[]): Uint8Array => Uint8Array.from(b);
const FILES: ZipFile[] = [
  { name: 'Travel Diary.dat', bytes: bytes(1, 2, 3), date: new Date(2026, 11, 28, 13, 45, 31) },
  { name: 'Diary Pictures/Łuna 🐈.bmp', bytes: Uint8Array.from({ length: 5000 }, (_, i) => i * 7 & 255) },
  { name: 'empty', bytes: bytes(), date: new Date(1970, 0, 1) },
];

test('the sum is the usual one', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  if (nodesOwn) expect(crc32(FILES[1]!.bytes)).toBe(nodesOwn(FILES[1]!.bytes));
});

test('every file is there as it was, with its name and time', async () => {
  const again = unzip(await zip(FILES));
  expect(again.map((f) => [f.name, f.bytes])).toEqual(FILES.map((f) => [f.name, f.bytes]));
  expect(again.map((f) => f.date)).toEqual([new Date(2026, 11, 28, 13, 45, 30), new Date(1980, 0, 1), new Date(1980, 0, 1)]);
  expect(unzip(await zip([]))).toEqual([]);
});

test('a file is packed where that makes it smaller, and only where the browser can', async () => {
  const size = (files: ZipFile[]): number => files.reduce((n, f) => n + f.bytes.length, 0);
  expect((await zip(FILES)).length).toBeLessThan(size(FILES) / 2);
  expect((await zip([FILES[0]!])).length).toBe(22 + 30 + 46 + 2 * 'Travel Diary.dat'.length + 3);
  vi.stubGlobal('CompressionStream', undefined);
  try {
    const plain = await zip(FILES);
    expect(plain.length).toBeGreaterThan(size(FILES));
    expect(unzip(plain).map((f) => f.bytes)).toEqual(FILES.map((f) => f.bytes));
  } finally { vi.unstubAllGlobals(); }
});

test('a name that leads elsewhere, or is there twice, is refused', async () => {
  for (const name of ['', '../a', 'a/../b', '/a', 'a/', 'a\\b', 'C:a', './a', 'a\0']) await expect(zip([{ name, bytes: bytes() }]), name).rejects.toThrow(RangeError);
  await expect(zip([{ name: 'a/B', bytes: bytes() }, { name: 'A/b', bytes: bytes() }])).rejects.toThrow(RangeError);
  await expect(zip(Array.from({ length: 0x10000 }, (_, i) => ({ name: String(i), bytes: bytes() })))).rejects.toThrow(RangeError);
});

const python = ['python', 'python3'].find((p) => spawnSync(p, ['-c', 'import zipfile']).status === 0);
test.skipIf(!python)('another program reads it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'petz-zip-')), file = join(folder, 'a.zip');
  try {
    writeFileSync(file, await zip(FILES));
    const said = spawnSync(python!, ['-I', '-c', 'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps([z.testzip(),[[i.filename,list(i.date_time),list(z.read(i))] for i in z.infolist()]]))', file], { encoding: 'utf8' });
    expect(JSON.parse(said.stdout)).toEqual([null, [[FILES[0]!.name, [2026, 12, 28, 13, 45, 30], [1, 2, 3]], [FILES[1]!.name, [1980, 1, 1, 0, 0, 0], [...FILES[1]!.bytes]], ['empty', [1980, 1, 1, 0, 0, 0], []]]]);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
