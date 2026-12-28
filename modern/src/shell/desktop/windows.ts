// The windows of the Desktop: they open, move, shrink into the task bar, fill the screen and close.
import { h } from '../dom';
import { drawing, type PictureName } from './pictures';

export interface Pane {
  /** Only one of each is open. */
  id: string;
  title: string;
  picture: PictureName;
  body: HTMLElement;
  /** In em; without a height it is as high as what is in it. */
  width: number;
  height?: number;
  isBox?: boolean;
  /** A pet is in front of it, at that place of its body (CSS pixels). Called some three times a second. */
  pet?(name: string, x: number, y: number): void;
  closed?(): void;
}

export class Win {
  readonly el: HTMLElement;
  readonly tab: HTMLButtonElement;
  readonly body: HTMLElement;
  constructor(private readonly all: Windows, readonly pane: Pane) {
    const { title, picture, isBox } = pane;
    const button = (cls: string, label: string, text: string, act: () => void): HTMLElement => h('button', { type: 'button', class: cls, 'aria-label': label, title: label, onclick: act }, text);
    const bar = h('header.dt-title', {}, drawing(picture), h('span.dt-name', {}, title),
      !isBox && button('dt-min', 'Minimise', '_', () => this.hide()), !isBox && button('dt-max', 'Maximise', '\u25a1', () => this.toggleLarge()), button('dt-close', 'Close', '\u00d7', () => this.close()));
    this.body = h('div.dt-body', {}, pane.body);
    this.el = h('section.dt-win', { role: 'dialog', 'aria-label': title, tabindex: '-1', class: isBox ? 'dt-win dt-box' : 'dt-win' }, bar, this.body);
    this.el.style.width = `${pane.width}em`;
    if (pane.height) this.el.style.height = `${pane.height}em`;
    this.tab = h('button.dt-tab', { type: 'button', onclick: () => (this.isFront && !this.isHidden ? this.hide() : this.show()) }, drawing(picture), h('span', {}, title));
    this.el.addEventListener('pointerdown', () => this.all.raise(this), true);
    this.el.addEventListener('focusin', () => this.all.raise(this));
    this.moves(bar);
    bar.addEventListener('dblclick', (e) => { if (!isBox && !(e.target as Element).closest('button')) this.toggleLarge(); });
  }
  get isHidden(): boolean { return this.el.hidden; }
  get isFront(): boolean { return this.all.front === this; }

  private moves(bar: HTMLElement): void {
    let from: { x: number; y: number; left: number; top: number } | null = null;
    bar.addEventListener('pointerdown', (e) => {
      if (e.button || (e.target as Element).closest('button') || this.el.classList.contains('large')) return;
      from = { x: e.clientX, y: e.clientY, left: this.el.offsetLeft, top: this.el.offsetTop };
      try { bar.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
    });
    bar.addEventListener('pointermove', (e) => { if (from) this.moveTo(from.left + e.clientX - from.x, from.top + e.clientY - from.y); });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) bar.addEventListener(end, () => { from = null; });
  }
  /** Some of its title stays in reach. */
  moveTo(left: number, top: number): void {
    const { clientWidth: w, clientHeight: hgt } = this.all.layer, reach = 60;
    this.el.style.left = `${Math.round(Math.max(reach - this.el.offsetWidth, Math.min(w - reach, left)))}px`;
    this.el.style.top = `${Math.round(Math.max(0, Math.min(hgt - reach / 2, top)))}px`;
  }
  toggleLarge(): void { this.el.classList.toggle('large'); }
  hide(): void { this.el.hidden = true; this.all.settle(); }
  show(): void { this.el.hidden = false; this.all.raise(this); this.focus(); }
  focus(): void { (this.body.querySelector<HTMLElement>('[data-first]') ?? this.el).focus({ preventScroll: true }); }
  close(): void { this.all.remove(this); this.pane.closed?.(); }
}

export class Windows {
  private readonly open: Win[] = [];
  private from = new Map<Win, Element | null>();
  constructor(readonly layer: HTMLElement, private readonly tabs: HTMLElement, private readonly isNarrow: () => boolean) {}
  /** The one in front that is not hidden. */
  get front(): Win | null { return this.open.filter((w) => !w.isHidden).at(-1) ?? null; }
  find(id: string): Win | undefined { return this.open.find((w) => w.pane.id === id); }

  add(pane: Pane): Win {
    const old = this.find(pane.id);
    if (old) { old.show(); return old; }
    const win = new Win(this, pane);
    this.from.set(win, document.activeElement);
    this.open.push(win);
    this.layer.append(win.el);
    this.tabs.append(win.tab);
    if (this.isNarrow() && !pane.isBox) win.el.classList.add('large');
    const { clientWidth: w, clientHeight: hgt } = this.layer, { offsetWidth, offsetHeight } = win.el, n = (this.open.length - 1) % 6, step = 26;
    win.moveTo(pane.isBox || this.isNarrow() ? (w - offsetWidth) / 2 : Math.max(8, Math.min(w - offsetWidth - 8, w * 0.28 + n * step)), Math.max(4, pane.isBox ? (hgt - offsetHeight) / 2 : Math.min(hgt - offsetHeight - 8, hgt * 0.08 + n * step)));
    this.raise(win);
    win.focus();
    return win;
  }
  raise(win: Win): void {
    const at = this.open.indexOf(win);
    if (at < 0) return;
    this.open.splice(at, 1);
    this.open.push(win);
    this.settle();
  }
  remove(win: Win): void {
    const at = this.open.indexOf(win), from = this.from.get(win);
    if (at < 0) return;
    this.open.splice(at, 1);
    this.from.delete(win);
    win.el.remove();
    win.tab.remove();
    this.settle();
    if (this.front) this.front.focus(); else if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
  }
  closeAll(): void { for (const w of [...this.open]) w.close(); }
  settle(): void {
    const { front } = this;
    this.open.forEach((w, i) => {
      w.el.style.zIndex = String(i + 1);
      w.el.classList.toggle('front', w === front);
      w.tab.setAttribute('aria-pressed', String(w === front));
    });
  }
  /** The window that is seen at that place of the page. */
  at(x: number, y: number): Win | null {
    return this.open.filter((w) => { const r = w.el.getBoundingClientRect(); return !w.isHidden && x >= r.left && x < r.right && y >= r.top && y < r.bottom; }).at(-1) ?? null;
  }
}
