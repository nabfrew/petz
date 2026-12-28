// The game's mouse pointers as CSS cursors: what XCursor::ChangeCursorImage 0x00434D10 gives Windows
// (cursorsprite.js classCursor), from the CURSOR resources (data/cursors.json).
//
// PORT: a CSS cursor cannot invert the screen (AND 1, XOR 1: none of the game's 98 has such a pixel), is not scaled
// with the canvas (a page narrower than the 1024 pixels of the game shows the hand too big for it; its hot spot stays
// right), and Windows shows its arrow over the page's own elements, dialogs and menus among them.  The hand
// that SetCursor flashes over an open dialog until the mouse moves is not shown.
import { SYSTEM } from './cursorsprite.js';

const SIZE = 32;
const CSS = { 0x7F00: 'default', 0x7F02: 'wait', 0x7F84: 'ew-resize', 0x7F85: 'ns-resize', 0x7F82: 'nwse-resize', 0x7F83: 'nesw-resize' };

// [hot x, hot y, AND, XOR] (the bitmaps top down, hex) -> 32 x 32 RGBA
export function decodeCursor([, , and, xor]) {
  const bit = (s, i) => (parseInt(s[i >> 2], 16) >> (3 - (i & 3))) & 1;
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const m = bit(and, i), v = bit(xor, i);
    if (m && v) throw new Error('an inverted pixel');
    if (!m) out.set(v ? [255, 255, 255, 255] : [0, 0, 0, 255], 4 * i);
  }
  return out;
}

export class CursorImages {
  // data: cursors.json; toUrl(rgba, size): the picture's URL
  constructor(data, toUrl = canvasUrl) {
    this.data = data;
    this.toUrl = toUrl;
    this.made = new Map();
  }

  // a CursorType -> the CSS `cursor` value
  css(t) {
    if (t in SYSTEM) return CSS[SYSTEM[t]];
    if (!this.made.has(t)) {
      const c = this.data[t];
      this.made.set(t, c ? `url("${this.toUrl(decodeCursor(c), SIZE)}") ${c[0]} ${c[1]}, default` : 'default');
    }
    return this.made.get(t);
  }

  // the pointer over the game's picture: called after every frame
  show(el, t) {
    const v = this.css(t);
    if (el.gameCursor !== v) { el.gameCursor = v; el.style.cursor = v; }
  }
}

function canvasUrl(rgba, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').putImageData(new ImageData(rgba, size, size), 0, 0);
  return c.toDataURL();
}

// The page's; without cursors.json (an export older than it) the browser's own arrow stays
export async function loadCursorImages(fetchJson) {
  try { return new CursorImages(await fetchJson('cursors.json')); }
  catch (e) { console.warn('no cursors.json: extract the game data again (extract/extract.py)', e); return new CursorImages({}); }
}
