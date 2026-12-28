// Game data for the engine: takes the place of the faithful version's assets.js, with the same exports. The files are in public/data (npm run data).
//
// A start asks for thousands of small files. They come in a few packs (packs.ts) when those have
// been made, else one by one. Either way the browser keeps what it got in Cache Storage: a cache per
// copy of the data, told apart by the packs' fingerprint of it, or by manifest.json's date.
import { Packs, readPackList, unpack, type PackList, type PackTable } from './packs';

const files = new Map<string, Promise<ArrayBuffer>>();

/** Listeners called with (path, first) on every request for a file: the loading progress. */
export const fetchHooks = new Set<(path: string, first: boolean) => void>();

const CACHE_PREFIX = 'petz-modern-data ';
/** Requests under way at once: browsers fail outright when asked for thousands together. */
const MAX_REQUESTS = 48;
let store: Cache | null = null;
let packs: Packs | null = null;
/** Which copy of the data: part of every address, so that no cache on the way answers with an older one's. */
let version = '';

/** A data file's address, also for pictures the page shows itself. */
export const dataUrl = (path: string): string => new URL(`data/${path}${version && `?v=${version}`}`, document.baseURI).href;
const packUrl = (file: string): string => new URL(`packs/${file}`, document.baseURI).href;
const LIST = 'packs.json';

/** (A development server answers a missing file with the page itself.) */
const found = (r: Response): boolean => r.ok && !r.headers.get('Content-Type')?.startsWith('text/html');

/** How much of the packs is here: bytes, and whether they come over the network. */
export interface Download { got: number; size: number; network: boolean }

/**
 * Opens the cache of the data that is there now, drops those of older copies, and begins to bring
 * the packs. `progress` hears of the packs' bytes.
 */
export async function openAssets(progress: (d: Download) => void = () => {}): Promise<void> {
  let list: PackList | null = null, offline = false;
  try {
    const r = await fetch(packUrl(LIST), { cache: 'no-cache' });
    if (found(r)) {
      list = readPackList(await r.text());
      if (!list) console.warn('packs.json cannot be read: the data comes file by file');
    }
  } catch { offline = true; }
  let stamp = list?.data ?? null;
  if (!list && !offline) {
    try {
      const r = await fetch(dataUrl('manifest.json'), { method: 'HEAD', cache: 'no-store' });
      if (found(r)) stamp = r.headers.get('Last-Modified') ?? r.headers.get('ETag');
    } catch { /* offline after all */ }
  }
  try {
    if (globalThis.caches) {
      const names = (await caches.keys()).filter((k) => k.startsWith(CACHE_PREFIX));
      // (nothing heard of the data: the copy kept is all there is)
      if (stamp === null && names.length === 1) stamp = names[0]!.slice(CACHE_PREFIX.length);
      if (stamp !== null) {
        for (const k of names) if (k !== CACHE_PREFIX + stamp) await caches.delete(k);
        store = await caches.open(CACHE_PREFIX + stamp);
      }
    }
  } catch (e) {
    console.warn('the game data is not kept between visits:', e);
    store = null;
  }
  version = stamp === null ? '' : encodeURIComponent(stamp);
  if (!list && offline) list = await store?.match(packUrl(LIST)).then((r) => r?.text()).then((t) => (t ? readPackList(t) : null)).catch(() => null) ?? null;
  if (list) await openPacks(list, progress);
}

async function openPacks(list: PackList, progress: (d: Download) => void): Promise<void> {
  const d: Download = { got: 0, size: list.packs.reduce((n, p) => n + p.size, 0), network: false };
  let table: PackTable;
  try { table = JSON.parse(new TextDecoder().decode(await packFile(list.table))) as PackTable; }
  catch (e) { console.warn(`${list.table}: the data comes file by file:`, e); return; }
  packs = new Packs(table, list.packs.length, async (i) => {
    const { file, size } = list.packs[i]!;
    let got = 0;
    const b = await packFile(file, (n, network) => { got += n; d.got += n; d.network ||= network; progress(d); });
    // (a server that packs or unpacks on the way sends another number of bytes)
    d.got += size - got;
    progress(d);
    return b;
  }, (i, e) => console.warn(`${list.packs[i]!.file}: its files come one by one:`, e));
  void keepList(list);
}

/** The list for a start without the network, and nothing of older packs. */
async function keepList(list: PackList): Promise<void> {
  try {
    if (!store) return;
    await store.put(packUrl(LIST), new Response(JSON.stringify(list)));
    const now = new Set([LIST, list.table, ...list.packs.map((p) => p.file)].map(packUrl)), folder = packUrl('');
    for (const k of await store.keys()) if (k.url.startsWith(folder) && !now.has(k.url)) await store.delete(k);
  } catch { /* (full) */ }
}

/** A file of the packs folder, unpacked: the one kept, else from the network. Only a sound one is kept. */
async function packFile(file: string, progress: (bytes: number, network: boolean) => void = () => {}): Promise<ArrayBuffer> {
  const url = packUrl(file);
  try {
    const kept = await store?.match(url);
    if (kept) {
      const out = await unpack(new Uint8Array(await kept.arrayBuffer()));
      progress(0, false);
      return out;
    }
  } catch { await store?.delete(url).catch(() => false); }
  const r = await request(url);
  if (!found(r)) throw new Error(`${file}: HTTP ${r.ok ? 404 : r.status}`);
  const bytes = await read(r, (n) => progress(n, true));
  const out = await unpack(bytes);
  store?.put(url, new Response(bytes)).catch(() => { /* (full: the next start asks again) */ });
  return out;
}

/** A response's bytes, telling of each piece as it comes. */
async function read(r: Response, progress: (bytes: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  for (const reader = r.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(pieces).arrayBuffer());
    pieces.push(value);
    progress(value.length);
  }
}

/** The start is over: what the packs have beyond it is let go. */
export function closePacks(): void { packs?.close(); }

let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(job: () => Promise<T>): Promise<T> {
  if (active >= MAX_REQUESTS) await new Promise<void>((go) => waiting.push(go));
  else active++;
  try { return await job(); }
  finally {
    const next = waiting.shift();              // (hands its place on)
    if (next) next(); else active--;
  }
}

/** A request the browser could not make at all is made again, for about 8 seconds. */
async function request(url: string): Promise<Response> {
  for (let wait = 250; ; wait *= 2) {
    try { return await fetch(url); }
    catch (e) {
      if (wait > 4000) throw e;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

async function load(path: string): Promise<ArrayBuffer> {
  if (packs) {
    const name = decodeURIComponent(path);
    if (packs.isAbsent(name)) throw new Error(`${path}: not in the data`);
    const packed = await packs.file(name);
    if (packed) return packed;
  }
  const url = dataUrl(path);
  const kept = await store?.match(url);
  if (kept) return kept.arrayBuffer();
  return slot(async () => {
    const r = await request(url);
    // (a server that answers with the game's own page has not got the file; but the Petz Publisher's templates are pages)
    if (!found(r) && !(r.ok && /\.html?$/i.test(path))) throw new Error(`${path}: HTTP ${r.ok ? 404 : r.status}`);
    store?.put(url, r.clone()).catch(() => { /* (full: the next start asks again) */ });
    return r.arrayBuffer();
  });
}

export function fetchBuf(path: string): Promise<ArrayBuffer> {
  for (const hook of fetchHooks) hook(path, !files.has(path));
  let file = files.get(path);
  if (!file) files.set(path, (file = load(path)));
  return file;
}

/** One that the game does without, for once: whoever asks keeps it, and may ask again when it did not come. */
export const fetchExtra = (path: string): Promise<ArrayBuffer> => load(path);

export const fetchText = async (path: string): Promise<string> => new TextDecoder('latin1').decode(await fetchBuf(path));
export const fetchJson = async (path: string): Promise<any> => JSON.parse(await fetchText(path));

export type Rgb = [number, number, number];
let manifest: Promise<any> | null = null;
export const getManifest = (): Promise<any> => (manifest ??= fetchJson('manifest.json'));
/** The game's 256 colours. */
export const getPalette = (): Promise<Rgb[]> => fetchJson('palette.json');
