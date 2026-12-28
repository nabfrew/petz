// The Desktop: the computer's own, here a make-believe one that a family had about 1999, with the Petz walking about on
// it. All of this is the page's; the game has only the pets, the toys and the carrying case on top of it (Stage: `open`).
import type { Session } from '@/engine/session';
import { h } from '../dom';
import './desktop.css';
import { drawing, type PictureName } from './pictures';
import { basket, bones, calendar, chat, computer, dial, display, find, homework, item, outside, paint, petz, readMe, run, shutDown, where, type Host, type PetHere, type Program } from './programs';
import { DRAWN, PHOTOS, SURPRISE, hang, nextPhoto, type Place } from './wallpapers';
import { Windows, type Pane, type Win } from './windows';

export interface Settings { setting<T>(key: string, fallback: T): T; setSetting(key: string, value: unknown): boolean }

const ICONS: readonly (readonly [string, PictureName, Program])[] = [
  ['This Computer', 'computer', computer], ['My Homework', 'folder', homework], ['My Drawings', 'paint', paint], ['Chat', 'chat', chat], ['Bone Finder', 'bone', bones],
  ['READ ME!!!', 'page', readMe], ['Outside', 'door', outside], ['Waste Basket', 'full', basket], ['Petz', 'paw', petz],
];
const START: readonly (readonly [string, PictureName, Program] | null)[] = [
  ['My Drawings', 'paint', paint], ['Bone Finder', 'bone', bones], ['Chat', 'chat', chat], ['Phone Line', 'phone', dial], null,
  ['Find...', 'find', find], ['Display...', 'monitor', display], ['Run...', 'run', run], null, ['Shut Down...', 'off', shutDown],
];
/** Every so many of the game's frames it is seen where the pets are. */
const LOOKS = 5;

export class Desktop implements Host {
  private readonly desk = h('div.dt-desk');
  private readonly paper = h('div.dt-paper');
  private readonly icons = h('div.dt-icons', { role: 'group', 'aria-label': 'Desktop' });
  private readonly layer = h('div.dt-layer');
  private readonly tabs = h('div.dt-tabs');
  private readonly clock = h('button.dt-clock', { type: 'button', onclick: () => calendar(this) });
  private readonly paws = h('button.dt-tray-paw', { type: 'button', 'aria-label': 'Petz that are out', title: 'Petz that are out', onclick: () => this.showPets() }, drawing('paw'));
  private readonly start = h('button.dt-start', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => { const wasOpen = this.start.getAttribute('aria-expanded') === 'true'; this.closeMenu(); if (!wasOpen) this.openStart(); } }, drawing('paw'), h('b', {}, 'Start'));
  private readonly bar: HTMLElement;
  private readonly windows: Windows;
  private readonly sizes: ResizeObserver;
  private menu: HTMLElement | null = null;
  private k = 1;
  private frames = 0;
  private boxes = 0;
  private readonly done = new AbortController();
  private readonly waits = new Set<ReturnType<typeof setTimeout>>();
  wallpaper: { choice: string; shown: string; place: Place };

  constructor(private readonly root: HTMLElement, stage: HTMLElement, private readonly session: Session, private readonly settings: Settings, private readonly leave: () => void) {
    const choice = this.setting<string>('desktop wallpaper', SURPRISE), last = this.setting<string | null>('desktop last', null);
    this.wallpaper = { choice, shown: choice === SURPRISE ? this.surprise(last) : choice, place: this.setting<Place>('desktop place', innerHeight > innerWidth ? 'tile' : 'centre') };
    this.bar = h('footer.dt-bar', {}, this.start, h('button.dt-back', { type: 'button', title: 'Back to the game', onclick: () => this.back() }, drawing('paw'), h('span.long', {}, 'Back to the game'), h('span.short', {}, 'Back')), this.tabs, h('div.dt-tray', {}, this.paws, this.clock));
    this.windows = new Windows(this.layer, this.tabs, () => this.desk.clientWidth < 620);
    this.icons.append(...ICONS.map(([name, picture, program]) => item(name, name === 'Waste Basket' && this.setting('desktop emptied', false) ? 'basket' : picture, () => program(this))));
    this.desk.append(this.paper, this.icons, this.layer);
    stage.prepend(this.desk);
    root.append(this.bar);
    this.sizes = new ResizeObserver(() => this.fit());
    this.sizes.observe(root);
    this.sizes.observe(this.desk);
    this.fit();
    this.listen();
    this.tick();
  }

  private listen(): void {
    const { signal } = this.done;
    // what is typed here is not for the game
    const keys = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { if (this.menu) this.closeMenu(true); else this.windows.front?.close(); }
      else if (this.icons.contains(e.target as Node) && e.key.startsWith('Arrow')) this.walk(e);
      if (!e.altKey && !e.metaKey) e.stopPropagation();
    };
    for (const el of [this.desk, this.bar]) el.addEventListener('keydown', keys, { signal });
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) { if (this.menu) this.closeMenu(true); else this.windows.front?.close(); } }, { signal });
    this.root.addEventListener('pointerdown', (e) => { if (this.menu && !this.menu.contains(e.target as Node) && !this.start.contains(e.target as Node)) this.closeMenu(); }, { capture: true, signal });
    this.desk.addEventListener('contextmenu', (e) => {
      if ((e.target as Element).closest('input, textarea, a')) return;
      e.preventDefault();
      if (!(e.target as Element).closest('.dt-win, .dt-dark')) this.openMenu([['Arrange Icons', null, () => this.arrange()], ['Next Wallpaper', null, () => this.hang(SURPRISE, this.wallpaper.place)], null, ['New Drawing', null, () => paint(this)], ['Where Are the Petz?', null, () => this.showPets()], null, ['Properties', null, () => display(this)]], e.clientX, e.clientY);
    }, { signal });
  }

  // ---------------------------------------------------------------- for the programs
  open(pane: Pane): Win { this.closeMenu(); return this.windows.add(pane); }
  close(id: string): void { this.windows.find(id)?.close(); }
  box(title: string, text: string | Node, picture: PictureName = 'note', buttons: readonly (readonly [string, (() => void)?])[] = [['OK']]): void {
    const id = `box ${++this.boxes}`;
    this.open({ id, title, picture, width: 24, isBox: true, body: h('div.dt-pad', {}, h('div.dt-says', {}, drawing(picture), typeof text === 'string' ? h('p', {}, text) : text),
      h('div.dt-row.end', {}, ...buttons.map(([label, act], i) => h('button.dt-btn', { type: 'button', 'data-first': i === 0, onclick: () => { this.close(id); act?.(); } }, label)))) });
  }
  get pets(): readonly string[] { const out = this.session.petsOut.map((p) => p.name); return [...out, ...this.session.petNames.filter((n) => !out.includes(n))]; }
  get here(): readonly PetHere[] { const [w, hgt] = this.session.size; return this.session.petsOut.map(({ name, isCat, rect: [l, t, r, b] }) => ({ name, isCat, x: (l + r) / 2 / w, y: (t + b) / 2 / hgt })); }
  setting<T>(key: string, fallback: T): T { return this.settings.setting(key, fallback); }
  setSetting(key: string, value: unknown): void { this.settings.setSetting(key, value); }
  emptied(): void { const old = [...this.icons.children].find((i) => i.textContent === 'Waste Basket')?.firstElementChild; old?.replaceWith(drawing('basket')); }
  back(): void { this.leave(); }

  private surprise(last: string | null): string {
    const id = nextPhoto(last);
    this.setSetting('desktop last', id);
    return id;
  }
  hang(choice: string, place: Place): void {
    const { shown } = this.wallpaper;
    this.wallpaper = { choice, place, shown: choice === SURPRISE ? this.surprise(PHOTOS.some((p) => p.id === shown) ? shown : null) : choice };
    this.setSetting('desktop wallpaper', choice);
    this.setSetting('desktop place', place);
    this.fit();
  }

  /** The screen is dark; or it comes on again with another picture. */
  turnOff(again: boolean): void {
    this.windows.closeAll();
    const lines = h('pre', {}), dark = h('div.dt-dark', { role: 'status' }, lines), on = (): void => { dark.remove(); this.bar.classList.remove('off'); this.start.focus(); };
    this.desk.append(dark);
    this.bar.classList.add('off');
    if (!again) {
      dark.classList.add('safe');
      dark.replaceChildren(h('p', {}, 'It is now safe to go back to your Petz.'), h('div.dt-row', {}, h('button.dt-btn', { type: 'button', 'data-first': true, onclick: () => this.back() }, 'Back to the game'), h('button.dt-btn', { type: 'button', onclick: on }, 'Turn it on again')));
      dark.querySelector('button')!.focus();
      return;
    }
    const out = this.here, says = ['Family Computer, about 1999', '', 'Memory ............. 64 MB, some of it about dolphins', 'Keyboard ........... found, sticky', `Mouse .............. ${out.some((p) => p.isCat) ? 'hiding from the cat' : 'found'}`, `Petz ............... ${out.length ? `${out.length} on the screen` : 'asleep in the case'}`, 'Homework ........... not found', '', 'Starting, please wait. Have a biscuit.'];
    says.forEach((s, i) => this.later(300 + i * 420, () => { lines.textContent += `${s}\n`; }));
    this.later(300 + says.length * 420 + 1300, () => { if (this.wallpaper.choice === SURPRISE) this.hang(SURPRISE, this.wallpaper.place); on(); });
  }
  private later(ms: number, act: () => void): void { const t = setTimeout(() => { this.waits.delete(t); act(); }, ms); this.waits.add(t); }

  // ---------------------------------------------------------------- menus
  private openStart(): void {
    const r = this.start.getBoundingClientRect();
    this.start.setAttribute('aria-expanded', 'true');
    this.openMenu([...START.map((e) => e && [e[0], e[1], () => e[2](this)] as const), ['Back to the game', 'paw', () => this.back()]], r.left, r.top, true);
  }
  private openMenu(items: readonly (readonly [string, PictureName | null, () => void] | null)[], x: number, y: number, isStart = false): void {
    if (!isStart) this.closeMenu();
    const menu = this.menu = h('div.dt-menu', { role: 'menu', class: isStart ? 'dt-menu dt-start-menu' : 'dt-menu' }, isStart && h('div.dt-side', { 'aria-hidden': 'true' }, 'FAMILY COMPUTER'),
      h('div', {}, ...items.map((e) => e ? h('button', { type: 'button', role: 'menuitem', onclick: () => { this.closeMenu(true); e[2](); } }, e[1] ? drawing(e[1]) : null, h('span', {}, e[0])) : h('hr'))));
    this.root.append(menu);
    const { innerWidth: w, innerHeight: hgt } = window;
    menu.style.left = `${Math.max(0, Math.min(x, w - menu.offsetWidth))}px`;
    menu.style.top = `${Math.max(0, isStart ? y - menu.offsetHeight : Math.min(y, hgt - menu.offsetHeight))}px`;
    const all = [...menu.querySelectorAll('button')];
    menu.addEventListener('keydown', (e) => {
      const at = all.indexOf(document.activeElement as HTMLButtonElement), to = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 } as Record<string, number | undefined>)[e.key];
      if (e.key === 'Escape') this.closeMenu(true); else if (e.key === 'Tab') this.closeMenu();
      if (to !== undefined) { e.preventDefault(); all.at(to % all.length)!.focus(); }
      e.stopPropagation();
    });
    all[0]!.focus({ preventScroll: true });
  }
  private closeMenu(goesBack = false): void {
    if (!this.menu) return;
    const wasStart = this.menu.classList.contains('dt-start-menu');
    this.menu.remove();
    this.menu = null;
    this.start.setAttribute('aria-expanded', 'false');
    if (goesBack) (wasStart ? this.start : this.icons.querySelector('button'))?.focus({ preventScroll: true });
  }
  private walk(e: KeyboardEvent): void {
    const all = [...this.icons.querySelectorAll('button')], from = document.activeElement!.getBoundingClientRect(), [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]!;
    e.preventDefault();
    const far = (el: Element): number => { const r = el.getBoundingClientRect(), x = r.left - from.left, y = r.top - from.top, along = x * dx + y * dy; return along <= 1 ? Infinity : along + 3 * Math.abs(x * dy + y * dx); };
    const next = all.reduce((a, b) => (far(b) < far(a) ? b : a));
    if (far(next) < Infinity) next.focus();
  }
  private arrange(): void {
    this.icons.append(...[...this.icons.children].sort((a, b) => a.textContent!.localeCompare(b.textContent!)));
  }
  private showPets(): void {
    const { here } = this;
    this.box('Petz', here.length ? here.map((p) => `${p.name}: ${where(p)}`).join('\n') : 'Nobody is out. Open the door of the carrying case and choose who may come onto the Desktop.', 'paw');
  }

  // ---------------------------------------------------------------- the page
  private fit(): void {
    const { width: w, height: hgt } = this.root.getBoundingClientRect(), k = this.k = Math.max(1, Math.min(2.4, Math.min(w / 1000, hgt / 700)));
    for (const el of [this.desk, this.bar, this.root]) el.style.setProperty('--dt', `${(12 * k).toFixed(2)}px`);
    this.icons.style.setProperty('--desk', DRAWN.find((d) => d.id === this.wallpaper.shown)?.colour ?? DRAWN[0]!.colour);
    hang(this.paper, this.wallpaper.shown, this.wallpaper.place, this.desk.clientWidth, this.desk.clientHeight, this.k);
  }
  get barHeight(): number { return this.bar.offsetHeight; }

  private tick(): void {
    const now = new Date(), text = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (this.clock.textContent === text) return;
    this.clock.textContent = text;
    this.clock.title = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
  /** After every frame of the game. */
  sync(): void {
    if (this.frames++ % LOOKS) return;
    this.tick();
    const { here } = this, r = this.desk.getBoundingClientRect();
    this.paws.classList.toggle('nobody', !here.length);
    for (const p of here) {
      const x = r.left + p.x * r.width, y = r.top + p.y * r.height, win = this.windows.at(x, y);
      if (!win?.pane.pet) continue;
      const b = win.body.getBoundingClientRect();
      win.pane.pet(p.name, x - b.left, y - b.top);
    }
  }
  /** Behind the screen saver it waits as it is. */
  hide(isHidden: boolean): void {
    if (isHidden) this.closeMenu();
    this.desk.hidden = this.bar.hidden = isHidden;
  }
  /** The player goes back to the game. */
  end(): void {
    this.closeMenu();
    this.windows.closeAll();
    this.waits.forEach(clearTimeout);
    this.done.abort();
    this.sizes.disconnect();
    this.desk.remove();
    this.bar.remove();
    this.root.style.removeProperty('--dt');
  }
}
