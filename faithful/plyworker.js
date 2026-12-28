// A worker of its own for each petzplayer.js (publishweb.js playerScript): what the player asks for is what goes in,
// and the engine's modules keep what they loaded once, so that only a fresh copy of them asks for everything.
import { fetchBuf, fetchJson, getManifest, getPalette } from './assets.js';
import './oberon.js';                                  // first: the modules import each other
import { playerScript } from './publishweb.js';

onmessage = async ({ data: { ply, size } }) => {
  try {
    const io = { fetchBuf, fetchJson, manifest: await getManifest(), palette: await getPalette(), exeTables: await fetchJson('exe_tables.json') };
    const source = async (f) => { const r = await fetch(new URL(f, import.meta.url)); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.text(); };
    const out = await playerScript(io, ply, size, source);
    postMessage({ out }, [out.buffer]);
  } catch (e) { postMessage({ error: e.stack || String(e) }); }
};
postMessage({ ready: true });
