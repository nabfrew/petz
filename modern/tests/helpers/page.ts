// As much of a browser's page as the Playscene Editor needs, for tests: elements that know their attributes, children and
// listeners. Nothing is laid out or drawn; the picture is as large on the page as in the game.
type Listener = (e: any) => void;

class El {
  parent: El | null = null;
  kids: (El | string)[] = [];
  readonly attrs = new Map<string, string>();
  readonly heard = new Map<string, Listener[]>();
  readonly dataset: Record<string, string | undefined> = {};
  readonly style: Record<string, string> = {};
  readonly classes = new Set<string>();
  readonly classList = {
    add: (...c: string[]) => c.forEach((n) => this.classes.add(n)), remove: (...c: string[]) => c.forEach((n) => this.classes.delete(n)), contains: (c: string) => this.classes.has(c),
    toggle: (c: string, on = !this.classes.has(c)) => { if (on) this.classes.add(c); else this.classes.delete(c); return on; },
  };
  hidden = false; disabled = false; checked = false; scrollTop = 0; id = ''; files: unknown[] = []; open = false; width = 0; height = 0;
  private own: string | null = null;
  constructor(readonly tag: string) {}
  get value(): string { return this.own ?? this.attrs.get('value') ?? ''; }
  set value(v: string) { this.own = v; }
  get className(): string { return [...this.classes].join(' '); }
  set className(v: string) { this.classes.clear(); v.split(' ').filter(Boolean).forEach((c) => this.classes.add(c)); }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); if (k === 'class') this.className = v; if (k === 'disabled') this.disabled = true; if (k.startsWith('data-')) this.dataset[k.slice(5)] = v; }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  append(...kids: (El | string)[]): void { for (const k of kids) { if (k instanceof El) { k.remove(); k.parent = this; } this.kids.push(k); } }
  replaceChildren(...kids: (El | string)[]): void { this.kids = []; this.append(...kids); }
  remove(): void { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); this.parent = null; }
  addEventListener(type: string, f: Listener): void { this.heard.set(type, [...this.heard.get(type) ?? [], f]); }
  removeEventListener(): void {}
  /** What its listeners do, those that wait too. */
  async fire(type: string, e: object = {}): Promise<void> { for (const f of this.heard.get(type) ?? []) await f({ preventDefault() {}, stopPropagation() {}, target: this, ...e }); }
  get textContent(): string { return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join(''); }
  set textContent(t: string) { this.kids = t ? [t] : []; }
  all(): El[] { return this.kids.flatMap((k) => (typeof k === 'string' ? [] : [k, ...k.all()])); }
  /** 'tag', '.class', '[attribute]', or some of them together. */
  querySelectorAll(what: string): El[] {
    const one = (el: El, s: string): boolean => (s.trim().match(/^[a-z][a-z0-9]*|\.[\w-]+|\[[^\]]+\]/g) ?? []).every((q) =>
      (q[0] === '.' ? el.classes.has(q.slice(1)) : q[0] === '[' ? ((k, v) => (v === undefined ? el.attrs.has(k!) : el.attrs.get(k!) === v))(...q.slice(1, -1).split('=') as [string, string?]) : el.tag === q));
    return this.all().filter((el) => what.split(',').some((s) => one(el, s)));
  }
  querySelector(what: string): El | null { return this.querySelectorAll(what)[0] ?? null; }
  closest(): null { return null; }
  getBoundingClientRect(): object { return { left: 0, top: 0, width: 1024, height: 768 }; }
  getContext(): object { return new Proxy({}, { get: (_, k) => (k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}), set: () => true }); }
  showModal(): void { this.open = true; }
  close(): void { this.open = false; }
  focus(): void {}
  select(): void {}
  setPointerCapture(): void {}
}
export type PageElement = El;

/** The page, and its names in the global scope: give them to vi.stubGlobal. */
export function madeUpPage(): { root: PageElement; globals: Record<string, unknown> } {
  const document = { createElement: (t: string) => new El(t), createElementNS: (_: string, t: string) => new El(t), addEventListener() {}, removeEventListener() {}, hidden: false };
  class ImageData { readonly data; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(4 * width * height); } }
  return { root: new El('div'), globals: { document, ImageData, HTMLInputElement: class {}, ResizeObserver: class { observe() {} disconnect() {} } } };
}
