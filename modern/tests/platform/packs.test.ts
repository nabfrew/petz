// The packs of start-up files: reading them, and what happens when one is missing or damaged.
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PACK_FORMAT, Packs, readPackList, unpack } from '@/platform/packs';

const bytes = (t: string): Uint8Array<ArrayBuffer> => new Uint8Array(new TextEncoder().encode(t));
const text = (b: ArrayBuffer | null): string | null => (b ? new TextDecoder().decode(b) : null);
const table = { files: { 'a.txt': [0, 0, 3], 'b c.txt': [0, 3, 2], 'same.txt': [0, 0, 3], 'z.txt': [1, 0, 4] } as Record<string, [number, number, number]>, absent: ['none.flm'] };
const contents = ['aaabb', 'zzzz'];
const good = async (i: number): Promise<ArrayBuffer> => bytes(contents[i]!).buffer;

describe('readPackList', () => {
  it('takes a list of this format only', () => {
    const list = { format: PACK_FORMAT, data: 'd', table: 't.bin', packs: [{ file: 'p.bin', size: 1 }] };
    expect(readPackList(JSON.stringify(list))).toEqual(list);
    expect(readPackList(JSON.stringify({ ...list, format: PACK_FORMAT + 1 }))).toBeNull();
    for (const t of ['', '<!doctype html>', '{}', 'null']) expect(readPackList(t)).toBeNull();
  });
});

describe('unpack', () => {
  it('unpacks, and leaves what is not packed as it is', async () => {
    expect(text(await unpack(new Uint8Array(gzipSync('hello'))))).toBe('hello');
    expect(text(await unpack(bytes('hello')))).toBe('hello');
  });
  it('refuses a file cut short, or with a wrong byte', async () => {
    const z = new Uint8Array(gzipSync('hello hello hello'));
    await expect(unpack(z.slice(0, -4))).rejects.toThrow();
    const wrong = z.slice(); wrong[z.length - 6]! ^= 1;               // (its checksum)
    await expect(unpack(wrong)).rejects.toThrow();
  });
});

describe('Packs', () => {
  it('gives each file its own copy', async () => {
    const p = new Packs(table, 2, good);
    expect(text(await p.file('a.txt'))).toBe('aaa');
    expect(text(await p.file('b c.txt'))).toBe('bb');
    expect(text(await p.file('z.txt'))).toBe('zzzz');
    expect(await p.file('same.txt')).not.toBe(await p.file('a.txt'));
    expect(await p.file('other.txt')).toBeNull();
    expect(await p.file('constructor')).toBeNull();
    expect([p.isAbsent('none.flm'), p.isAbsent('a.txt')]).toEqual([true, false]);
  });
  it('has nothing for the files of a pack that is missing or of another length, and brings the rest', async () => {
    for (const broken of [async () => { throw new Error('404'); }, async () => new ArrayBuffer(3)]) {
      const told: number[] = [];
      const p = new Packs(table, 2, (i) => (i === 0 ? broken() : good(i)), (i) => told.push(i), 1);
      expect(await p.file('a.txt')).toBeNull();
      expect(text(await p.file('z.txt'))).toBe('zzzz');
      expect(told).toEqual([0]);
    }
  });
  it('brings the packs in order, so many at a time', async () => {
    const begun: number[] = [], finish: (() => void)[] = [];
    new Packs({ files: {}, absent: [] }, 5, (i) => { begun.push(i); return new Promise((r) => { finish[i] = () => r(new ArrayBuffer(0)); }); }, () => {}, 2);
    expect(begun).toEqual([0, 1]);
    finish[1]!();
    await vi.waitFor(() => expect(begun).toEqual([0, 1, 2]));
    finish[2]!();
    await vi.waitFor(() => expect(begun).toEqual([0, 1, 2, 3]));
  });
  it('lets go of everything when closed', async () => {
    const p = new Packs(table, 2, good);
    p.close();
    expect(await p.file('a.txt')).toBeNull();
  });
});

// assets.ts itself, with a server and a cache made of Maps.
describe('the game data through the packs', () => {
  const server = new Map<string, Uint8Array<ArrayBuffer>>(), caches = new Map<string, Map<string, Uint8Array<ArrayBuffer>>>();
  let asked: string[] = [], online = true;
  const key = (u: string): string => u.replace('http://x/', '');

  beforeEach(() => {
    server.clear(); caches.clear(); asked = []; online = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('document', { baseURI: 'http://x/' });
    vi.stubGlobal('fetch', async (u: string) => {
      if (!online) throw new TypeError('no network');
      const k = key(u);
      asked.push(k);
      const b = server.get(k.replace(/\?.*/, ''));
      return b ? new Response(b, { headers: { 'Last-Modified': 'then' } }) : new Response(null, { status: 404 });
    });
    vi.stubGlobal('caches', {
      keys: async () => [...caches.keys()], delete: async (n: string) => caches.delete(n),
      open: async (n: string) => {
        const m = caches.get(n) ?? new Map<string, Uint8Array<ArrayBuffer>>();
        caches.set(n, m);
        return {
          match: async (u: string) => { const b = m.get(u); return b && new Response(b); },
          put: async (u: string, r: Response) => { m.set(u, new Uint8Array(await r.arrayBuffer())); },
          keys: async () => [...m.keys()].map((url) => ({ url })), delete: async (u: string | { url: string }) => m.delete(typeof u === 'string' ? u : u.url),
        };
      },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const files = { 'manifest.json': '{"T":["b c.txt"]}', 'T/b c.txt': 'new' };
  function serve(data: string): void {
    let at = 0;
    const t = { files: Object.fromEntries(Object.entries(files).map(([k, v]) => { const e = [k, [0, at, v.length]]; at += v.length; return e; })), absent: ['T/none.txt'] };
    server.set(`packs/t-${data}.bin`, new Uint8Array(gzipSync(JSON.stringify(t))));
    server.set(`packs/p-${data}.bin`, new Uint8Array(gzipSync(Object.values(files).join(''))));
    server.set('packs/packs.json', bytes(JSON.stringify({ format: PACK_FORMAT, data, table: `t-${data}.bin`, packs: [{ file: `p-${data}.bin`, size: 9 }] })));
    for (const [k, v] of Object.entries({ ...files, 'late.txt': 'later' })) server.set(`data/${k.replace(' ', '%20')}`, bytes(v));
  }
  /** A page of its own. */
  async function visit(): Promise<typeof import('@/platform/assets')> {
    vi.resetModules();
    asked = [];
    const a = await import('@/platform/assets');
    await a.openAssets();
    return a;
  }
  const settled = (): Promise<unknown> => new Promise((r) => setTimeout(r, 30));

  it('asks for the packs only, and at the next visit for nothing but their list', async () => {
    serve('1');
    let a = await visit();
    expect(await a.fetchText('T/b%20c.txt')).toBe('new');
    await expect(a.fetchBuf('T/none.txt')).rejects.toThrow('not in the data');
    expect(asked.sort()).toEqual(['packs/p-1.bin', 'packs/packs.json', 'packs/t-1.bin']);
    await settled();
    a = await visit();
    expect(await a.fetchText('T/b%20c.txt')).toBe('new');
    expect(asked).toEqual(['packs/packs.json']);
    online = false;
    a = await visit();
    expect(await a.fetchText('T/b%20c.txt')).toBe('new');
  });
  it('asks for a file that is in no pack by itself, with the version in its address', async () => {
    serve('1');
    const a = await visit();
    expect(await a.fetchText('late.txt')).toBe('later');
    expect(asked).toContain('data/late.txt?v=1');
  });
  it('forgets the old copy when the data is another one', async () => {
    serve('1');
    await (await visit()).fetchText('late.txt');
    await settled();
    serve('2');
    await (await visit()).fetchText('late.txt');
    await settled();
    expect([...caches.keys()]).toEqual(['petz-modern-data 2']);
    expect(asked).toEqual(expect.arrayContaining(['packs/p-2.bin', 'data/late.txt?v=2']));
  });
  it('goes on file by file without packs, or with a missing or damaged one', async () => {
    const damage: (() => void)[] = [() => server.delete('packs/packs.json'), () => server.delete('packs/t-1.bin'), () => server.delete('packs/p-1.bin'),
      () => server.set('packs/p-1.bin', server.get('packs/p-1.bin')!.slice(0, 20)), () => server.set('packs/packs.json', bytes('<html>'))];
    for (const d of damage) {
      caches.clear();
      serve('1');
      d();
      const a = await visit();
      expect(await a.fetchText('T/b%20c.txt')).toBe('new');
      expect(asked.some((k) => k.startsWith('data/T/b%20c.txt'))).toBe(true);
    }
  });
  it('brings a kept pack anew when it is damaged', async () => {
    serve('1');
    await (await visit()).fetchText('T/b%20c.txt');
    await settled();
    caches.get('petz-modern-data 1')!.set('http://x/packs/p-1.bin', new Uint8Array([0x1f, 0x8b, 1, 2, 3]));
    expect(await (await visit()).fetchText('T/b%20c.txt')).toBe('new');
    expect(asked).toEqual(['packs/packs.json', 'packs/p-1.bin']);
  });
});
