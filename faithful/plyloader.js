// The Petz Player's script on a published page: a classic script, so that the page also works from a folder
// (file://), where a browser lets a page neither fetch files nor load modules.  publishweb.js puts the archive in:
// deflated, then in base64: s32 the index's length, the index (JSON: {modules, files}: name -> [offset, length]) and the
// data.  The modules become blob: URLs that import each other by the names "petz/<file>" (an import map).
(function () {
  const DATA = '@DATA@';
  const unbase64 = (s) => { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };

  async function start(canvas) {
    const z = new Response(new Blob([unbase64(DATA)]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
    const all = new Uint8Array(await z.arrayBuffer()), n = new DataView(all.buffer).getInt32(0, true);
    const text = (b) => new TextDecoder().decode(b), index = JSON.parse(text(all.subarray(4, 4 + n)));
    const part = ([at, len]) => all.slice(4 + n + at, 4 + n + at + len);
    const imports = {};
    for (const [name, where] of Object.entries(index.modules)) {
      imports[`petz/${name}`] = URL.createObjectURL(new Blob([part(where)], { type: 'text/javascript' }));
    }
    document.head.append(Object.assign(document.createElement('script'), { type: 'importmap', textContent: JSON.stringify({ imports }) }));
    const files = new Map();
    const io = {
      async fetchBuf(path) {
        if (!Object.hasOwn(index.files, path)) throw new Error(`${path}: not in the player`);
        if (!files.has(path)) files.set(path, part(index.files[path]).buffer);
        return files.get(path);
      },
      fetchJson: async (path) => JSON.parse(text(await io.fetchBuf(path))),
      importToy: (name) => import(`petz/toybeh/${name.replace(/ /g, '_')}.js`),
    };
    io.manifest = await io.fetchJson('manifest.json');
    io.palette = await io.fetchJson('palette.json');
    io.exeTables = await io.fetchJson('exe_tables.json');
    await import('petz/oberon.js');                      // first: the modules import each other
    const player = await import('petz/plyplayer.js');
    await player.playOn(canvas, io, unbase64(window.PetzPly[canvas.dataset.ply]));
  }

  // PORT: one live pet a page (no template has more)
  const canvas = document.querySelector('canvas[data-ply]');
  if (!canvas) return;
  const g = canvas.getContext('2d'), say = (s) => {
    g.fillStyle = '#ffc71a';                             // the plug-in's own standby colour
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#000';
    g.font = '14px Tahoma, sans-serif';
    g.textAlign = 'center';
    g.fillText(s, canvas.width / 2, canvas.height / 2);
  };
  say('Loading...');
  setTimeout(() => start(canvas).catch((e) => { console.error(e); say('This pet cannot play in this browser.'); }), 0);
}());
