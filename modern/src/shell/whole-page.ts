// The screen saver, its Slide Show and the Desktop: the game fills the page, or the whole screen where the browser gives
// it one. They begin and end in the game (rooms/whole-screen.ts, session/screen-saver.ts); this makes room for them.
import type { Session } from '@/engine/session';
import type { Desktop } from './desktop/desktop';
import type { PointerInput } from './pointer';
import { SlideView } from './slide-view';
import type { Stage } from './stage';
import { wholeSize, type Size } from './view';

type Shows = 'saver' | 'slides' | 'desktop';
export interface WholePageHost {
  readonly root: HTMLElement;
  readonly stage: Stage;
  readonly input: PointerInput;
  session(): Session | null;
  /** Something else is going on: a dialog, a pause. */
  isBusy(): boolean;
  /** Everything as it is now is written down. */
  keep(): void;
  say(text: string): void;
  command(id: number): void;
  store: { setting<T>(key: string, fallback: T): T; setSetting(key: string, value: unknown): boolean };
}

/** The Desktop in the Go To menu. */
export const GO_DESKTOP = 11019;
/** The mouse may tremble so far (CSS pixels) before the screen saver hears of it. */
const TREMBLE = 4;
/** The game has so many frames to begin with what it was asked for. */
const PATIENCE = 40;

export class WholePage {
  private shows: Shows | null = null;
  /** Frames left until it must have begun. */
  private waiting = 0;
  private isStarting = false;
  /** The browser was asked for the whole screen here, and gives it back in the end. */
  private hasScreen = false;
  private wakeLock: { release(): Promise<void> } | null = null;
  private slides: SlideView | null = null;
  private desktop: Desktop | null = null;
  /** Where the mouse was when it began; null: it has not been seen since. */
  private mouse: readonly [number, number] | null = null;
  private lastInput = performance.now();

  constructor(private readonly host: WholePageHost) {
    const { root } = host;
    for (const what of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(what, () => { this.lastInput = performance.now(); }, { capture: true, passive: true });
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) return;
      this.hasScreen = false;
      // (Escape does this too, and on the Desktop that is for a window or a menu: it goes on in the page)
      if (this.shows !== 'desktop') this.end();
    });
    new ResizeObserver(() => this.measure()).observe(root);
    root.addEventListener('pointermove', (e) => {
      if (this.shows !== 'saver') return;
      this.mouse ??= [e.clientX, e.clientY];
      // (going to the whole screen moves the page under the mouse, too)
      if (Math.abs(e.clientX - this.mouse[0]) < TREMBLE && Math.abs(e.clientY - this.mouse[1]) < TREMBLE) e.stopPropagation();
      else { e.stopPropagation(); this.end(); }
    }, true);
    root.addEventListener('pointerdown', (e) => {
      if (this.shows !== 'saver') return;
      e.preventDefault(); e.stopPropagation();
      this.end();
    }, true);
  }

  /** "Activate Screen Saver Now", or (`byItself`) nobody was there for a while. */
  async startSaver(byItself = false): Promise<void> {
    if (await this.prepare(byItself) && !this.host.session()!.startSaver()) this.leave();
  }
  async goToDesktop(): Promise<void> {
    if (this.host.session()?.whole === 'desktop') return;
    if (await this.prepare(false)) this.host.command(GO_DESKTOP);
  }

  /** Room is made first: the game asks how large the screen is when one arrives. */
  private async prepare(byItself: boolean): Promise<boolean> {
    const { host } = this, s = host.session();
    if (!s || s.modal || s.travelling || this.isStarting || host.isBusy()) return false;
    this.isStarting = true;
    try {
      host.keep();
      if (!byItself) await this.takeScreen();
      if (s !== host.session()) return false;
      if (!this.shows) host.root.classList.add('whole');
      this.waiting = PATIENCE;
      this.measure();
      return !s.modal;
    } finally { this.isStarting = false; }
  }

  private async takeScreen(): Promise<void> {
    if (document.fullscreenElement || !document.fullscreenEnabled) return;
    const settled = new Promise<void>((resolve) => { addEventListener('resize', () => resolve(), { once: true }); setTimeout(resolve, 700); });
    // (without it, it is the page; and some browsers never say that they will not)
    const got = document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
      this.hasScreen = true;
      if (!this.shows && !this.waiting && !this.isStarting) this.leave();
      return true;
    }, () => false);
    if (!await Promise.race([got, new Promise<boolean>((resolve) => { setTimeout(resolve, 1500, false); })])) return;
    await settled;
  }

  /** Tells the game how large the screen is, when it needs to know. */
  private measure(): void {
    const s = this.host.session();
    if (!s || !this.shows && !this.waiting) return;
    const { width, height } = this.host.root.getBoundingClientRect(), size = wholeSize(width, height);
    if (width && height) s.setDesk(size, this.workOf(size, height));
  }
  /** What the task bar leaves. */
  private workOf([w, h]: Size, height: number): Size { return [w, Math.max(300, Math.round(h * (1 - (this.desktop?.barHeight ?? 0) / height)))]; }

  /** After every frame of the game. */
  sync(): void {
    const s = this.host.session();
    if (!s) { this.leave(); return; }
    const now: Shows | null = s.showsSlides ? 'slides' : s.whole;
    if (now !== this.shows) this.change(s, now);
    else if (!now && this.waiting && !--this.waiting) this.leave();
    if (this.shows !== 'slides') this.host.stage.setPicture(s.size, s.isOpen ? this.openOf(s) : null);
    this.slides?.sync();
    this.desktop?.sync();
    if (!s.modal && !this.host.isBusy() && !this.waiting && s.saverAfter && !s.holding && (!now || now === 'desktop') && !s.travelling
      && performance.now() - this.lastInput > s.saverAfter * 60_000) void this.startSaver(true);
  }
  private opens: { of: Session; what: { isOpenAt(x: number, y: number): boolean; isHolding(): boolean } } | null = null;
  private openOf(s: Session) {
    if (this.opens?.of !== s) this.opens = { of: s, what: { isOpenAt: (x, y) => s.isOpenAt(x, y), isHolding: () => s.holding } };
    return this.opens.what;
  }

  private change(s: Session, to: Shows | null): void {
    const { root, input, stage } = this.host, from = this.shows;
    this.shows = to;
    this.waiting = 0;
    this.mouse = null;
    this.lastInput = performance.now();
    input.forget();
    this.slides?.close();
    this.slides = null;
    root.classList.toggle('saver', to === 'saver' || to === 'slides');
    if (to === 'slides') {
      s.setActive(false);
      this.slides = new SlideView(root, s, () => this.end());
    } else if (from === 'slides') s.setActive(true);
    this.desktop?.hide(to !== 'desktop');
    if (to === 'desktop') void this.openDesktop(s);
    if (to === 'saver' || to === 'slides') void this.stayAwake(); else { void this.wakeLock?.release().catch(() => {}); this.wakeLock = null; }
    if (to) { root.classList.add('whole'); this.measure(); return; }
    this.leave();
    this.host.keep();
    stage.canvas.focus({ preventScroll: true });
  }

  /** (Nothing of it is loaded before.) */
  private async openDesktop(s: Session): Promise<void> {
    if (this.desktop) return;
    const { Desktop } = await import('./desktop/desktop');
    if (this.shows !== 'desktop' || this.desktop || s !== this.host.session()) return;
    this.desktop = new Desktop(this.host.root, this.host.stage.el, s, this.host.store, () => s.leaveWhole());
    this.measure();
  }

  private async stayAwake(): Promise<void> {
    try {
      const lock = await (navigator as { wakeLock?: { request(kind: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null;
      if (this.shows === 'saver' || this.shows === 'slides') this.wakeLock = lock; else await lock?.release();
    } catch { /* (the computer goes to sleep when it wants to) */ }
  }

  /** The player is back, or leaves the whole screen. */
  end(): void {
    const s = this.host.session();
    if (!s) return;
    if (this.shows === 'desktop') s.leaveWhole();
    else if (this.shows === 'slides') s.slideHears('key', 27);
    else if (this.shows === 'saver') s.keyDown(27);
  }

  /** Any key ends the screen saver; in the Slide Show the space bar asks for the next picture. True: it is not for the game. */
  key(e: KeyboardEvent): boolean {
    if (this.shows !== 'saver' && this.shows !== 'slides') return false;
    e.preventDefault();
    if (e.repeat) return true;
    if (this.shows === 'saver') this.end(); else this.host.session()?.slideHears('key', e.key === ' ' ? 0x20 : 27);
    return true;
  }

  /** The page is as it was. */
  private leave(): void {
    this.waiting = 0;
    if (this.shows) return;
    this.host.root.classList.remove('whole', 'saver');
    this.desktop?.end();
    this.desktop = null;
    if (this.hasScreen) { this.hasScreen = false; if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }
  }
  /** The session is over. */
  close(): void {
    this.shows = null;
    this.slides?.close();
    this.slides = null;
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    this.leave();
  }
}
