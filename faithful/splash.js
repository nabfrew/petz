// The start-up splash: page chrome, no session state and no rand().
// - CreateSplashScreen 0x004864E0: BITMAP 502 (Catz), 501 (Dogz) or 503 (both) of Petz 4.exe, the
//   modeless DIALOG 174 (SplashDlgProc 0x00486DF0) centred; a line of resource\catzsplash.txt /
//   dogzsplash.txt / petzsplash.txt (splashLine).
// - The gas gauge: BeginInitGasGuage 0x004557D0 (total = registry "Num Inits", 506 for one product,
//   578 for both), UpdateInitGasGuage 0x00455910 (count++), EndInitGasGuage 0x004558C0 ("Num Inits"
//   = the count). SplashDlgProc's WM_PAINT: the rect 0x00641D50 (21, 372, 380, 385) white, then
//   yellow (RGB 255, 255, 0) from the left to left + width * count / total; the line over it with
//   DrawText(DT_CENTER | DT_VCENTER | DT_SINGLELINE), transparent.
//   PORT: a count is one asset the loaders ask for (assets.js fetchBuf), not the original's
//   loader calls; the text colour is black and the font is shrunk until it fits (SmallFonts)
import { fetchText } from './assets.js';

export const GAUGE = [21, 372, 380, 385];
export const BITMAPS = { 0: 502, 1: 501, 2: 503 };      // shl+0x280 -> the BITMAP id
const FILES = { 0: 'catzsplash.txt', 1: 'dogzsplash.txt', 2: 'petzsplash.txt' };

// CreateSplashScreen 0x00486859: idx = "Splash Screen Text Count"; 0 <= idx < n: line idx, the count
// idx + 1; idx >= n: GetTickCount() % n, the count -1; idx < 0: GetTickCount() % n. The file's
// first line holds n; fgets in text mode, the last char (the newline) cut.
export function splashLine(reg, text, tick) {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  const n = parseInt(lines[0], 10) || 0;
  if (n <= 0) return '';
  let idx = reg.get('Splash Screen Text Count', 0);
  if (idx >= 0 && idx < n) reg.set('Splash Screen Text Count', idx + 1);
  else {
    if (idx >= n) reg.set('Splash Screen Text Count', -1);
    idx = (tick >>> 0) % n;
  }
  return lines[1 + idx] ?? '';
}

export class Splash {
  // product: shl+0x280 (0 Catz, 1 Dogz, 2 both); root: the element the splash goes over
  static async create(reg, product, root) {
    const sp = new Splash();
    sp.reg = reg;
    sp.total = reg.get('Num Inits', product === 2 ? 578 : 506);
    sp.count = 0;
    sp.line = splashLine(reg, await fetchText(`shell/${FILES[product]}`), Math.floor(performance.now()));
    sp.img = new Image();
    await new Promise((res) => {                 // (not decode(): it waits for a visible page)
      sp.img.onload = sp.img.onerror = res;
      sp.img.src = `../data/Petz_4/BITMAP/${BITMAPS[product]}.bmp`;
    });
    const w = sp.img.naturalWidth || 406, h = sp.img.naturalHeight || 396;
    sp.canvas = document.createElement('canvas');
    sp.canvas.width = w; sp.canvas.height = h;
    sp.canvas.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:90;'
      + 'border:1px solid #000;image-rendering:pixelated;cursor:wait;';
    root.append(sp.canvas);
    sp.paint();
    return sp;
  }

  update() {                                     // UpdateInitGasGuage
    this.count += 1;
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }

  paint() {
    const c = this.canvas.getContext('2d');
    c.drawImage(this.img, 0, 0);
    const [l, t, r, b] = GAUGE;
    c.fillStyle = '#fff';
    c.fillRect(l, t, r - l, b - t);
    const x = Math.min(r, l + Math.trunc((r - l) * this.count / Math.max(1, this.total)));
    c.fillStyle = '#ff0';
    c.fillRect(l, t, x - l, b - t);
    // the rounded ends: a column left of the bar once it has a width (0x00486F53), one right of the
    // gauge when it is full (0x00486F97), both a pixel shorter at the top and the bottom
    if (x > l) c.fillRect(l - 1, t + 1, 1, b - t - 2);
    if (x >= r) c.fillRect(x, t + 1, 1, b - t - 2);
    if (!this.line) return;
    let px = 11;
    c.font = `${px}px "MS Sans Serif", Tahoma, sans-serif`;
    while (px > 6 && c.measureText(this.line).width > r - l) { px -= 1; c.font = `${px}px "Small Fonts", Tahoma, sans-serif`; }
    c.fillStyle = '#000';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(this.line, (l + r) / 2, (t + b) / 2 + 0.5);
  }

  end() {                                        // EndInitGasGuage, DestroySplashScreen 0x00486D10
    this.reg.set('Num Inits', this.count);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.canvas.remove();
  }
}
