// The screen saver's Slide Show: the photos that were saved, one after the other, each somewhere else on the screen.
import { TITLE } from '@/sim/session/screen-saver';
import type { Session } from '@/engine/session';
import { dataUrl } from '@/platform/assets';
import { h } from './dom';

const BORDER = '#404040', NAG_MOVES_MS = 10_000;

/** The size in a bitmap's head, or null. */
export function bitmapSize(b: Uint8Array | undefined): readonly [number, number] | null {
  if (!b || b.length < 26 || b[0] !== 0x42 || b[1] !== 0x4d) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), w = v.getInt32(18, true), high = Math.abs(v.getInt32(22, true));
  return w > 0 && high > 0 ? [w, high] : null;
}

export class SlideView {
  private readonly el = h('canvas.pz-slides', { role: 'img', 'aria-label': 'Slide Show' });
  private movedAt = -NAG_MOVES_MS;
  private url = '';
  private closed = false;

  constructor(root: HTMLElement, private readonly session: Session, end: () => void) {
    root.append(this.el);
    this.el.addEventListener('pointerdown', (e) => { e.preventDefault(); session.slideHears('button'); if (!session.showsSlides) end(); });
    let first: readonly [number, number] | null = null;
    this.el.addEventListener('pointermove', (e) => { first ??= [e.clientX, e.clientY]; session.slideHears('move', e.clientX - first[0], e.clientY - first[1]); });
  }

  /** After every frame of the game. */
  sync(): void {
    const { el, session } = this, now = performance.now(), dpr = devicePixelRatio || 1, w = innerWidth, high = innerHeight;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(high * dpr)) Object.assign(el, { width: Math.round(w * dpr), height: Math.round(high * dpr) });
    const slide = session.slide(now, w, high, (photo) => bitmapSize(session.photoFile(photo)));
    if (slide) void this.paint(slide, dpr, w, high).catch((e) => console.error('a photo of the Slide Show:', e));
    const nag = document.querySelector<HTMLElement>('dialog.pz-dialog[open]');
    if (!nag || now - this.movedAt < NAG_MOVES_MS) return;
    // nobody is there to be shown: that is said in a dialog, and it does not stay in one place either
    this.movedAt = now;
    const at = session.slidePlace(w, high, [nag.offsetWidth, nag.offsetHeight]);
    if (at) Object.assign(nag.style, { margin: '0', inset: 'auto', left: `${at[0]}px`, top: `${at[1]}px` });
  }

  private async paint(slide: NonNullable<ReturnType<Session['slide']>>, dpr: number, w: number, high: number): Promise<void> {
    const isTitle = slide.picture === TITLE, bytes = isTitle ? null : this.session.photoFile(slide.picture), img = new Image();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = bytes ? URL.createObjectURL(new Blob([bytes.slice()], { type: 'image/bmp' })) : '';
    img.src = this.url || dataUrl('Petz_4_scr/BITMAP/503.bmp');
    await img.decode();
    const behind = this.session.slideBackground, tile = behind && new Image();
    if (tile) { tile.src = dataUrl(behind); await tile.decode(); }
    if (this.closed) return;
    const g = this.el.getContext('2d')!, { rect: [l, t, r, b], frame } = slide;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = tile ? g.createPattern(tile, 'repeat')! : '#000';
    g.fillRect(0, 0, w, high);
    g.fillStyle = BORDER;
    if (frame) g.fillRect(l - frame, t - frame, r - l + 2 * frame, b - t + 2 * frame);
    g.drawImage(img, l, t, r - l, b - t);
    if (slide.saysWhy) this.write(g, this.session.noPhotos, l - 25, b + 7, r - l + 50);
  }

  private write(g: CanvasRenderingContext2D, text: string, x: number, y: number, wide: number): void {
    Object.assign(g, { fillStyle: '#fff', font: 'bold 13px "MS Sans Serif", Tahoma, sans-serif', textAlign: 'center', textBaseline: 'top' });
    let line = '';
    for (const word of [...text.split(/\s+/), null]) {
      const more = line && word !== null ? `${line} ${word}` : word ?? '';
      if (word !== null && (!line || g.measureText(more).width <= wide)) { line = more; continue; }
      g.fillText(line, x + wide / 2, y);
      y += 16;
      line = word ?? '';
    }
  }

  close(): void {
    this.closed = true;
    this.el.remove();
    if (this.url) URL.revokeObjectURL(this.url);
  }
}
