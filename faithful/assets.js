// Asset access for the web port. ../data/ is made by extract/extract.py
// from the original game's resources (never committed).

const BASE = new URL('../data/', import.meta.url);
const cache = new Map();
// the page's listeners, (path, first) on every fetchBuf: index.html's gas gauge
export const fetchHooks = new Set();
// a Cache (Cache Storage) the page opened: the files (and the missing ones) kept between visits
let store = null;
export function setAssetCache(c) { store = c; }

// a request the browser could not make at all (Windows out of socket buffers: ERR_NO_BUFFER_SPACE, seen on a busy
// machine while the page asks for its thousands of files) is made again, up to 6 times over about 8 seconds
async function request(url) {
  for (let wait = 250; ; wait *= 2) {
    try { return await fetch(url); }
    catch (e) {
      if (wait > 4000) throw e;
      await new Promise((r) => { setTimeout(r, wait); });
    }
  }
}

async function load(path) {
  const url = new URL(path, BASE);
  let r = store ? await store.match(url) : undefined;
  if (!r) {
    r = await request(url);
    if (store && (r.ok || r.status === 404)) store.put(url, r.clone()).catch(() => {});   // (not awaited)
  }
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.arrayBuffer();
}

export async function fetchBuf(path) {
  for (const h of fetchHooks) h(path, !cache.has(path));
  if (!cache.has(path)) cache.set(path, load(path));
  return cache.get(path);
}

export async function fetchText(path) {
  return new TextDecoder('latin1').decode(await fetchBuf(path));
}

export async function fetchJson(path) {
  return JSON.parse(await fetchText(path));
}

let manifest = null;
export async function getManifest() {
  if (!manifest) manifest = await fetchJson('manifest.json');
  return manifest;
}

let palette = null;
// 256 [r, g, b] entries: the colour table of BMP PALETTE in Petz 4.exe.
export async function getPalette() {
  if (!palette) palette = await fetchJson('palette.json');
  return palette;
}
