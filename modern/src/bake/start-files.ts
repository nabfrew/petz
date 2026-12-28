// Which files of the game data a start asks for, in their order: found out by starting the game's
// session for real, with a `fetch` that answers from the disk. For scripts/pack-data.mjs.
import { Session } from '@/engine/session';
import { FileMap, type KeyValues } from '@/platform/storage';

export interface StartFiles { /** Paths in the data, as it spells them. */ files: string[]; /** Asked for, but not there. */ absent: string[] }

/** What the page itself reads through fetchBuf before and after Session.start (src/shell/app.ts). */
const OF_THE_PAGE = ['cursors.json'];

/** `read`: a data file, or null. Takes over the global `fetch` and `document` meanwhile. */
export async function startFiles(read: (path: string) => Uint8Array<ArrayBuffer> | null): Promise<StartFiles> {
  const files = new Set<string>(), absent = new Set<string>();
  const base = 'http://data.invalid/', g = globalThis as Record<string, unknown>, before = { fetch: g.fetch, document: g.document };
  g.document = { baseURI: base };
  g.fetch = async (url: string): Promise<Response> => {
    const path = decodeURIComponent(new URL(url).pathname.slice('/data/'.length));
    const bytes = read(path);
    (bytes ? files : absent).add(path);
    return bytes ? new Response(bytes) : new Response(null, { status: 404 });
  };
  let failed: unknown = null;
  try {
    const registry = memory(), folder = (): FileMap => new FileMap();
    await Session.tip(registry, 0);
    const s = await Session.start({
      registry, files: { pets: folder(), photos: folder(), pictures: folder(), unreadable: folder(), older: folder() },
      sounds: () => ({ handle: () => {}, stopAreaSounds: () => {} }), painter: () => {}, seed: 1,
      onError: (e) => { failed ??= e; },
    }, () => {});
    // (a few frames in case the first ones load something)
    for (let i = 0; i < 40; i++) { s.frame(); await new Promise((r) => setTimeout(r, 0)); }
  } finally { Object.assign(g, before); }
  if (failed) throw failed;
  for (const p of OF_THE_PAGE) if (read(p)) files.add(p);
  return { files: [...files], absent: [...absent] };
}

function memory(): KeyValues {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
