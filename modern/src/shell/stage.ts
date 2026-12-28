// The stage: the game's picture on a canvas that fits the window, and the pointer over it.
import type { Rgb } from '@/platform/assets';
import { noFlicks, type PointerInput, type PointerPoint, type GameButton } from './pointer';
import { GAME_H, GAME_W, buttonZoom, enlargement, fitView, pinch, placePicture, smoothing, toGame, toPage, type Size, type View } from './view';
import { h } from './dom';
import { POINTER_SIZE, PointerPictures, type PointerFile } from './pointer-pictures';
import { OPEN, type SharpView } from '@/sim/stage/sharp-view';

/** A carried thing this near the edge (CSS pixels) moves a magnified picture along, so far each time it is drawn. */
const EDGE = 34, EDGE_STEP = 7;
const BUTTONS: Record<number, GameButton | undefined> = { 0: 'left', 2: 'right' };

function newCanvas(): CanvasRenderingContext2D {
  const g = h('canvas', { width: GAME_W, height: GAME_H }).getContext('2d');
  if (!g) throw new Error('This browser gives the page no canvas to draw on.');
  return g;
}

export class Stage {
  readonly el: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly picture: CanvasRenderingContext2D;
  private readonly enlarged: CanvasRenderingContext2D;
  private image!: ImageData;
  private words!: Uint32Array;
  /** How large the game's picture is now. */
  private size: Size = [GAME_W, GAME_H];
  /** On the Desktop: the page's desktop is seen, and can be used, where the game has nothing. */
  private open: { isOpenAt(x: number, y: number): boolean; isHolding(): boolean } | null = null;
  /** The larger picture, when that is shown. */
  private sharp: { from: SharpView; g: CanvasRenderingContext2D; image: ImageData } | null = null;
  private view: View = fitView(GAME_W, GAME_H, 1);
  private place = placePicture(this.view, GAME_W, GAME_H, { zoom: 1, x: 0.5, y: 0.5 });
  private box = { w: GAME_W, h: GAME_H };
  /** The fingers on the picture, where they are in the window. */
  private readonly fingers = new Map<number, PointerEvent>();
  private pinching = false;
  private colors: Uint32Array | null = null;
  private palette: readonly Rgb[] | null = null;
  private cursors: { scale: number; pictures: PointerPictures } | null = null;
  private cursorData: PointerFile | null = null;
  private cursor = '';

  constructor(parent: HTMLElement, private readonly input: PointerInput, private readonly gesture: () => void) {
    this.g = newCanvas();
    this.picture = newCanvas();
    this.enlarged = newCanvas();
    this.canvas = this.g.canvas;
    this.canvas.className = 'pz-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Petz 4');
    this.makeImage();
    this.el = h('main.pz-stage', {}, this.canvas);
    parent.append(this.el);
    new ResizeObserver(() => this.fit()).observe(this.el);
    this.watchDensity();
    this.bind();
    this.fit();
  }

  private makeImage(): void {
    this.image = this.picture.createImageData(...this.size as [number, number]);
    this.words = new Uint32Array(this.image.data.buffer);
  }
  /** The picture is another one from now on: so large, and with that behind it. */
  setPicture(size: Size, open: Stage['open'] = null): void {
    if (this.open !== open) {
      this.open = open;
      this.colors = this.palette && coloursOf(this.palette, !!open);
      this.canvas.style.pointerEvents = open ? 'none' : '';
    }
    if (`${size}` === `${this.size}`) return;
    this.size = size;
    Object.assign(this.picture.canvas, { width: size[0], height: size[1] });
    this.sharp = null;
    this.makeImage();
    this.place = { ...this.place, look: { zoom: 1, x: 0.5, y: 0.5 } };
    this.fit();
  }

  /** Browser zoom, or a move to another screen, changes the pixel density without a resize. */
  private watchDensity(): void {
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { this.fit(); this.watchDensity(); }, { once: true });
  }

  private fit(): void {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const [w, h] = this.size, v = fitView(r.width, r.height, devicePixelRatio || 1, this.size, w !== GAME_W || h !== GAME_H);
    this.view = v;
    this.box = { w: r.width, h: r.height };
    this.look(this.place.look);
    if (this.canvas.width !== v.w || this.canvas.height !== v.h) {
      this.canvas.width = v.w;
      this.canvas.height = v.h;
      this.paint();
    }
  }

  /** Magnifies the picture and moves it about. (The canvas keeps its pixels: they only get larger.) */
  private look(look: { zoom: number; x: number; y: number }): void {
    const p = this.place = placePicture(this.view, this.box.w, this.box.h, look), s = this.canvas.style;
    s.left = `${p.left}px`; s.top = `${p.top}px`;
    s.width = `${p.width}px`; s.height = `${p.height}px`;
  }
  get magnified(): boolean { return this.place.look.zoom > 1.01; }
  /** The button: the whole picture, or a part of it that fills the height; the part last touched. */
  toggleZoom(): void {
    if (this.magnified) this.look({ zoom: 1, x: 0.5, y: 0.5 });
    else this.look({ zoom: buttonZoom(this.view, this.box.h), ...this.touched });
  }
  private touched = { x: 0.5, y: 0.7 };

  /** Something carried to the edge of a magnified picture goes on into the rest of it. */
  private follow(): void {
    const e = this.magnified && !this.pinching && this.input.carrying ? [...this.fingers.values()][0] : undefined;
    if (!e) return;
    const r = this.el.getBoundingClientRect(), p = this.place;
    const step = (at: number, size: number): number => (at < EDGE ? -EDGE_STEP : at > size - EDGE ? EDGE_STEP : 0);
    const dx = step(e.clientX - r.left, r.width), dy = step(e.clientY - r.top, r.height);
    if (!dx && !dy) return;
    this.look({ zoom: p.look.zoom, x: p.look.x + dx / p.width, y: p.look.y + dy / p.height });
    this.input.move(this.point(e));
  }

  private point(e: PointerEvent): PointerPoint {
    const [x, y] = toGame(e.clientX, e.clientY, this.canvas.getBoundingClientRect(), this.size);
    return { id: e.pointerId, x, y, px: e.clientX, py: e.clientY, time: e.timeStamp };
  }

  /** Two fingers magnify and move the picture; the game hears nothing of them. True: not for the game. */
  private twoFingers(e: PointerEvent): boolean {
    if (e.pointerType !== 'touch' || this.open) return false;
    const before = [...this.fingers.values()].slice(0, 2);
    if (e.type === 'pointerdown') {
      if (this.fingers.size === 1 && !this.input.carrying) { this.input.cancel(); this.pinching = true; }
      this.fingers.set(e.pointerId, e);
      if (!this.pinching) this.touched = { x: this.point(e).x / this.size[0], y: this.point(e).y / this.size[1] };
      return this.pinching;
    }
    const was = this.pinching;
    if (e.type === 'pointermove') {
      if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, e);
      const now = [...this.fingers.values()].slice(0, 2);
      if (was && now.length === 2) {
        const r = this.el.getBoundingClientRect();
        this.look(pinch(this.place, this.box.w, this.box.h, [...before, ...now].map((f) => [f.clientX - r.left, f.clientY - r.top] as const)));
      }
    } else {
      this.fingers.delete(e.pointerId);
      if (!this.fingers.size) this.pinching = false;
    }
    return was;
  }

  /** The game's colours and mouse pointers, once they are loaded. */
  prepare(palette: readonly Rgb[], cursors: unknown): void {
    this.palette = palette;
    this.colors = coloursOf(palette, !!this.open);
    this.cursorData = cursors as PointerFile | null;
  }

  /** Shows a picture of colour numbers, as large as setPicture has said; or `sharp`, the same picture in a larger size, if there is one. */
  show(pixels: Uint8Array, sharp: SharpView | null = null): void {
    const { words, colors } = this;
    if (!colors || pixels.length !== words.length) return;
    if (sharp) this.takeSharp(sharp);
    else {
      for (let i = 0; i < words.length; i++) words[i] = colors[pixels[i]!]!;
      this.picture.putImageData(this.image, 0, 0);
      this.sharp = null;
    }
    this.paint();
    this.follow();
  }

  /** Only what has changed since the last time goes to the canvas. */
  private takeSharp(from: SharpView): void {
    const { width, height, scale, changed } = from;
    if (this.sharp?.from !== from) {
      const g = this.sharp?.g ?? newCanvas();
      if (g.canvas.width !== width || g.canvas.height !== height) Object.assign(g.canvas, { width, height });
      this.sharp = { from, g, image: new ImageData(from.rgba, width, height) };
      changed.clear();
      changed.realAppend([0, 0, ...this.size]);
    }
    for (const [l, t, r, b] of changed.rectList()) this.sharp.g.putImageData(this.sharp.image, 0, 0, l * scale, t * scale, (r - l) * scale, (b - t) * scale);
    changed.clear();
  }

  private paint(): void {
    const { g, view } = this;
    let from = (this.sharp?.g ?? this.picture).canvas;
    const times = enlargement(view, from.width);
    if (times > 1) {
      const e = this.enlarged, width = from.width * times, height = from.height * times;
      if (e.canvas.width !== width || e.canvas.height !== height) Object.assign(e.canvas, { width, height });
      e.imageSmoothingEnabled = false;
      if (this.open) e.clearRect(0, 0, width, height);
      e.drawImage(from, 0, 0, width, height);
      from = e.canvas;
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = smoothing(view, from.width);
    if (this.open) g.clearRect(0, 0, view.w, view.h);
    g.drawImage(from, 0, 0, view.w, view.h);
  }

  /** The game's mouse pointer, as large as the picture makes everything else. */
  setCursor(type: number): void {
    if (!this.cursorData) return;
    // (browsers show no pointer picture over 128 pixels; on a dense screen they enlarge it themselves)
    const scale = Math.max(0.75, Math.min(4, Math.round(4 * this.view.cssW / this.size[0]) / 4));
    if (this.cursors?.scale !== scale) this.cursors = { scale, pictures: new PointerPictures(this.cursorData, scale, (pixels) => scaledUrl(pixels, POINTER_SIZE, scale)) };
    const css = this.cursors.pictures.css(type);
    if (css !== this.cursor) this.canvas.style.cursor = this.cursor = css;
  }

  /** A place in the game's picture on the page. */
  pagePoint(x: number, y: number): [number, number] { return toPage(x, y, this.canvas.getBoundingClientRect(), this.size); }

  private bind(): void {
    const c = this.canvas;
    const point = (e: PointerEvent): PointerPoint => this.point(e);
    // While one mouse button is down, the others come as moves with a `button`.
    let down = 0;
    const mouse = (e: PointerEvent): void => {
      for (const [n, bit] of [[0, 1], [2, 2]] as const) {
        const now = e.buttons & bit;
        if (now && !(down & bit)) this.input.down(point(e), BUTTONS[n]!, false);
        if (!now && down & bit) this.input.up(point(e), BUTTONS[n]);
      }
      down = e.buttons & 3;
    };
    const press = (e: PointerEvent): void => {
      this.gesture();
      e.preventDefault();
      c.focus({ preventScroll: true });
      try { c.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
      if (this.twoFingers(e)) return;
      if (e.pointerType === 'mouse') mouse(e); else this.input.down(point(e), 'left', true);
    };
    c.addEventListener('pointerdown', press);
    this.bindOpen(press);
    c.addEventListener('pointermove', (e) => {
      if (this.twoFingers(e)) return;
      if (e.pointerType === 'mouse' && down !== (e.buttons & 3) && c.hasPointerCapture(e.pointerId)) mouse(e);
      this.input.move(point(e));
    });
    c.addEventListener('pointerup', (e) => { this.gesture(); if (this.twoFingers(e)) return; if (e.pointerType === 'mouse') mouse(e); else this.input.up(point(e)); });
    noFlicks(c);
    // A tap is followed by a click where it was, by then perhaps on a menu that the tap opened.
    c.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    c.addEventListener('pointercancel', (e) => { this.twoFingers(e); down = 0; this.input.cancel(); });
    // (a dialog that opens takes the pointer away without a word)
    c.addEventListener('lostpointercapture', (e) => { if (this.twoFingers(e)) return; down = 0; this.input.cancel(); });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** On the Desktop the canvas lies over the page's own things, and takes the pointer only where there is something of the game, or nothing at all (`.dt-paper`): a double click there calls the Petz. */
  private bindOpen(press: (e: PointerEvent) => void): void {
    const { el, canvas } = this;
    /** The press was the game's: so is the click that comes of it (but not one of the keyboard's, which counts 0). */
    let took = false;
    const isGames = (e: PointerEvent): boolean => {
      const { open } = this, on = e.target as Element;
      if (!open || on.closest?.('dialog, .pz-note, .pz-screen')) return false;
      const { x, y } = this.point(e);
      if (open.isHolding() || !open.isOpenAt(x, y)) return true;
      const below = on === canvas ? document.elementsFromPoint(e.clientX, e.clientY).find((o) => o !== canvas) : on;
      return e.button !== 2 && !!below?.classList.contains('dt-paper');
    };
    el.addEventListener('pointermove', (e) => {
      if (!this.open || e.target === canvas && canvas.hasPointerCapture(e.pointerId)) return;
      const games = isGames(e);
      if (!e.buttons || games) canvas.style.pointerEvents = games ? 'auto' : 'none';
      if (e.target !== canvas) this.input.move(this.point(e));
    }, true);
    el.addEventListener('pointerdown', (e) => {
      if (!this.open) return;
      took = isGames(e);
      if (e.target === canvas) { if (took) return; canvas.style.pointerEvents = 'none'; e.stopPropagation(); return; }
      if (took) { e.stopPropagation(); press(e); }
    }, true);
    for (const what of ['click', 'dblclick', 'contextmenu']) el.addEventListener(what, (e) => { if (this.open && took && e.target !== canvas && ((e as MouseEvent).detail || what === 'contextmenu')) { e.preventDefault(); e.stopPropagation(); } }, true);
  }
}

/** The game's colours as the canvas has them. `isOpen`: that of nothing is seen through. */
function coloursOf(palette: readonly Rgb[], isOpen: boolean): Uint32Array {
  const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const colours = Uint32Array.from(palette, ([r, g, b]) => (little ? (0xff << 24) | (b << 16) | (g << 8) | r : (r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0);
  if (isOpen) colours[OPEN] = 0;
  return colours;
}

function scaledUrl(rgba: Uint8ClampedArray<ArrayBuffer>, size: number, scale: number): string {
  const small = h('canvas', { width: size, height: size });
  small.getContext('2d')!.putImageData(new ImageData(rgba, size, size), 0, 0);
  const n = Math.round(size * scale), big = h('canvas', { width: n, height: n });
  const g = big.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(small, 0, 0, n, n);
  return big.toDataURL();
}
