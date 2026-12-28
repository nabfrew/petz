// Shows whatever the game asks (Session.ui) and brings back the answer. One request is up at a
// time, except that a menu can stand over the pet's profile, which stays open between requests.
import type { PhotoPanel, ProfileAnswer, Session, TreeNode, UiRequest } from '@/engine/session';
import { PHOTO_AGAIN, PHOTO_ALL, PHOTO_CLOSE, PHOTO_OTHER, PHOTO_SAVE, PROFILE_PICK, PROFILE_TREE } from '@/engine/session';
import { CANCEL, OK } from '@/engine/dialogs';
import { h, pictureEl } from './dom';
import { openDialog, showDialog, type Shown } from './dialog-view';
import { showMenu, type MenuPlace } from './menu-view';

const MB = 1024 * 1024, LARGEST_FILE = 16 * MB;
/** Of a playscene, which has pictures and sounds in it. */
export const LARGEST_SCENE = 100 * MB;

/** What is in files the player chose; of one that is too large for what it should be, or cannot be read, nothing: the game then says that it is none. */
export const readFiles = (files: readonly File[], largest = LARGEST_FILE): Promise<{ name: string; bytes: Uint8Array }[]> => Promise.all(files.map(async (f) =>
  ({ name: f.name, bytes: f.size > largest ? new Uint8Array() : new Uint8Array(await f.arrayBuffer().catch(() => new ArrayBuffer(0))) })));
type Profile = Extract<UiRequest, { kind: 'profile' }>;

export class UiView {
  private showing: Promise<UiRequest> | null = null;
  private profile: { seq: number; shown: Shown; comment: HTMLTextAreaElement; edited: boolean; tree: HTMLElement; reply: ((a: ProfileAnswer) => void) | null } | null = null;
  private photo: { el: HTMLElement; url: string; auto: HTMLInputElement; background: HTMLInputElement } | null = null;

  constructor(private readonly root: HTMLElement, private readonly session: Session,
    private readonly page: { point(x: number, y: number): [number, number]; answered(): void; failed(e: unknown): void; /** A file for the player to keep. */ download(name: string, bytes: Uint8Array): void; /** The page's own items in the game's menus. False: it is none of them. */ command(id: number): boolean }) {}

  /** Call after every frame: shows a new request. */
  sync(): void {
    const ui = this.session.ui;
    if (!ui || ui === this.showing) return;
    this.showing = ui;
    ui.then((r) => this.ask(r)).then((answer) => {
      if (this.showing !== ui) return;
      this.showing = null;
      this.session.answer(answer);
      if (!this.session.ui) this.closeProfile();
      this.page.answered();
      this.sync();
    }).catch((e) => this.page.failed(e));
  }

  private async ask(ui: UiRequest): Promise<unknown> {
    if (this.profile && ui.kind !== 'profile' && !(ui.kind === 'menu' && ui.anchor)) this.closeProfile();
    switch (ui.kind) {
      case 'menu': {
        const id = await showMenu(this.root, ui.items, this.menuPlace(ui.at, ui.anchor));
        return id !== null && this.page.command(id) ? null : id;
      }
      case 'message': return this.message(ui);
      case 'dialog': return ui.model.answer(await showDialog(this.root, ui.model.spec));
      case 'profile': return this.showProfile(ui);
      case 'picture': return this.choosePicture(ui);
      case 'files': return this.chooseFiles(ui);
      case 'save': this.page.download(ui.name, ui.bytes); return true;
      case 'wait': return this.wait(ui);
      default: console.warn(`the game asked for something this version does not show: ${ui.what}`); return null;
    }
  }

  private menuPlace(at: [number, number] | null, anchor: number | null): MenuPlace | null {
    if (at) { const [x, y] = this.page.point(...at); return { x, y }; }
    const b = anchor && this.profile?.shown.el.querySelector(`[data-command="${anchor}"]`)?.getBoundingClientRect();
    return b ? { x: b.left, y: b.bottom } : null;
  }

  private async message(ui: Extract<UiRequest, { kind: 'message' }>): Promise<unknown> {
    const off = h('input', { type: 'checkbox' });
    const shown = openDialog(this.root, {
      title: ui.title, buttons: ui.yesNo ? [{ id: OK, label: 'Yes', primary: true }, { id: CANCEL, label: 'No' }] : [{ id: OK, label: 'OK', primary: true }],
      cancel: ui.yesNo ? CANCEL : OK,
    }, [h('p.pz-text', {}, ui.text), ...(ui.shutoff ? [h('label.pz-check', {}, off, h('span', {}, "Don't show this message again"))] : [])]);
    const yes = (await shown.result) === OK;
    return this.session.messageAnswer(yes, off.checked);
  }

  // ---------------------------------------------------------------- the pet's profile

  private showProfile(ui: Profile): Promise<ProfileAnswer> {
    if (this.profile?.seq !== ui.seq) { this.closeProfile(); this.openProfile(ui); }
    const p = this.profile!;
    p.tree.replaceChildren(...(ui.tree ? [treeEl(ui.tree)] : []));
    p.tree.hidden = !ui.tree;
    p.shown.el.classList.toggle('with-tree', !!ui.tree);
    if (ui.tree) p.tree.scrollIntoView({ block: 'nearest' });
    return new Promise((resolve) => { p.reply = resolve; });
  }

  private openProfile(ui: Profile): void {
    const { labels } = ui;
    const comment = h('textarea', { rows: 5 });
    comment.value = ui.comment;
    const tree = h('section.pz-tree', { hidden: true, tabindex: 0, 'aria-label': labels.tree });
    const say = (a: ProfileAnswer): void => { const r = this.profile?.reply; if (r) { this.profile!.reply = null; r(a); } };
    // The text goes back only once the player changed it.
    const text = (): string | null => (this.profile?.edited ? comment.value.replace(/\n/g, '\r\n') : null);
    comment.addEventListener('input', () => { if (this.profile) this.profile.edited = true; });
    const command = (id: number, label: string, cmd: () => number | 'treeClose'): HTMLElement =>
      h('button.pz-button.small', { type: 'button', 'data-command': id, onclick: () => say({ cmd: cmd(), comment: text() }) }, label);
    const shown = openDialog(this.root, {
      title: ui.title, look: 'profile', cancel: CANCEL,
      buttons: [{ id: OK, label: labels.ok, primary: true }, { id: CANCEL, label: labels.cancel }],
    }, [
      h('div.pz-profile-side', {},
        h('div.pz-portrait', {}, ui.portrait ? pictureEl(ui.portrait) : null),
        h('div.pz-profile-commands', {}, command(PROFILE_PICK, labels.pick, () => PROFILE_PICK),
          command(PROFILE_TREE, labels.tree, () => (tree.hidden ? PROFILE_TREE : 'treeClose'))),
        h('label.pz-field', {}, h('span', {}, labels.comments), comment)),
      h('section.pz-field', {}, h('span', {}, labels.info), h('div.pz-info', { tabindex: 0 }, ui.info)),
      tree,
    ]);
    shown.el.setAttribute('aria-label', labels.dialog);
    const mine = this.profile = { seq: ui.seq, shown, comment, edited: false, tree, reply: null };
    void shown.result.then((id) => {
      const reply = (mine as NonNullable<UiView['profile']>).reply;
      const edited = mine.edited ? comment.value.replace(/\n/g, '\r\n') : null;
      if (this.profile === mine) this.profile = null;
      reply?.({ id: id === OK ? OK : CANCEL, comment: edited });
    });
  }

  private closeProfile(): void {
    const p = this.profile;
    this.profile = null;
    if (p) { p.reply = null; p.shown.close(CANCEL); }
  }

  // ---------------------------------------------------------------- a picture for a frame

  private async choosePicture(ui: Extract<UiRequest, { kind: 'picture' }>): Promise<string | null> {
    let chosen: string | null = null;
    const file = h('input', { type: 'file', accept: '.bmp' });
    const saved = h('select', { size: Math.min(8, Math.max(2, ui.saved.length)) }, ...ui.saved.map((n) => h('option', { value: n }, n)));
    const PHOTO = 3;
    const shown = openDialog(this.root, { title: ui.title, cancel: CANCEL,
      buttons: [{ id: CANCEL, label: 'Cancel' }, ...(ui.saved.length ? [{ id: PHOTO, label: 'OK', primary: true }] : [])] },
    [...(ui.saved.length ? [h('label.pz-field', {}, h('span', {}, 'PetzPix'), saved)] : []), h('label.pz-field', {}, h('span', {}, 'BMP'), file)]);
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      chosen = this.session.addPicture(f.name, new Uint8Array(await f.arrayBuffer()));
      shown.close(OK);
    });
    if ((await shown.result) === PHOTO && saved.value) {
      const bytes = this.session.photoFile(saved.value);
      if (bytes) chosen = this.session.addPicture(saved.value, bytes);
    }
    return chosen;
  }

  // ---------------------------------------------------------------- pets from other games

  private async chooseFiles(ui: Extract<UiRequest, { kind: 'files' }>): Promise<{ name: string; bytes: Uint8Array }[] | null> {
    // (a phone does not know what a .pet file is, and may then let nobody choose one; the game says what is none)
    const phone = matchMedia('(pointer: coarse)').matches;
    const file = h('input', { type: 'file', accept: phone ? null : ui.accept, multiple: true });
    const shown = openDialog(this.root, { title: ui.title, cancel: CANCEL, buttons: [{ id: OK, label: 'OK', primary: true }, { id: CANCEL, label: 'Cancel' }] },
      [h('label.pz-field', {}, h('span', {}, 'Files'), file), ui.hint ? h('p.pz-text', {}, ui.hint) : null].filter((el) => el !== null));
    if ((await shown.result) !== OK || !file.files?.length) return null;
    return readFiles([...file.files], ui.accept === '.env' ? LARGEST_SCENE : LARGEST_FILE);
  }

  /** Nothing to answer: it goes by itself. */
  private async wait(ui: Extract<UiRequest, { kind: 'wait' }>): Promise<boolean> {
    const shown = openDialog(this.root, { title: '', buttons: [], cancel: null }, [h('p.pz-text', { role: 'status' }, ui.text)]);
    try { return await ui.until; } finally { shown.close(OK); }
  }

  // ---------------------------------------------------------------- the photo panel: beside the game, which goes on

  syncPhoto(): void {
    const p = this.session.photo, old = this.photo;
    if (!p) { this.closePhoto(); return; }
    // It is drawn again when a pet comes or goes, too: what the player ticked stays, and so does the focus.
    const focus = old ? [...old.el.querySelectorAll('button, input')].indexOf(document.activeElement!) : -1;
    const ticks = old ? { auto: old.auto.checked, background: old.background.checked } : p;
    this.closePhoto();
    const url = URL.createObjectURL(new Blob([p.picture.slice()], { type: 'image/bmp' }));
    const auto = h('input', { type: 'checkbox' }), background = h('input', { type: 'checkbox' });
    auto.checked = ticks.auto;
    background.checked = ticks.background;
    this.photo = { url, auto, background, el: this.photoPanel(p, url, auto, background) };
    background.addEventListener('change', () => this.session.photoWithScene(background.checked));
    this.photo.el.hidden = p.isHidden;
    this.root.append(this.photo.el);
    if (focus >= 0) this.photo.el.querySelectorAll<HTMLElement>('button, input')[focus]?.focus();
  }

  private closePhoto(): void {
    if (this.photo) { this.photo.el.remove(); URL.revokeObjectURL(this.photo.url); this.photo = null; }
  }

  private photoPanel(p: PhotoPanel, url: string, auto: HTMLInputElement, background: HTMLInputElement): HTMLElement {
    const button = (id: number, label: string, on = true, cls = ''): HTMLElement => h('button', { type: 'button', class: `pz-button small ${cls}`, disabled: !on,
      onclick: () => { if (this.session.modal) return; this.session.photoCommand(id, auto.checked, background.checked); this.page.answered(); this.sync(); } }, label);
    return h('aside.pz-photo', { 'aria-label': 'Petz Photo' },
      h('img', { src: url, alt: '' }),
      h('p.pz-text', {}, p.text),
      h('div.pz-photo-buttons', {}, button(PHOTO_AGAIN, 'Take Another Photo', p.enabled[0]), button(PHOTO_OTHER, 'Take Other Petz Photo', p.enabled[1]),
        button(PHOTO_ALL, 'Take Both Petz Photo', p.enabled[2])),
      h('label.pz-check', {}, background, h('span', {}, 'Include Background In Photo')),
      h('label.pz-check', {}, auto, h('span', {}, 'Auto Save Photos')),
      h('div.pz-dialog-buttons', {}, button(PHOTO_SAVE, 'Save', true, 'primary'), button(PHOTO_CLOSE, 'Cancel')));
  }

  /** The session is over: nothing it asked for stays. */
  close(): void {
    this.showing = null;
    this.closeProfile();
    this.closePhoto();
  }
}

/** The family tree: each pet with its parents to its right. */
function treeEl(n: TreeNode): HTMLElement {
  const [name = '', ...rest] = n.text.split('\n');
  return h('div.pz-tree-node', {},
    h('div', { class: `pz-tree-pet ${n.female ? 'female' : 'male'}` },
      h('div.pz-portrait', {}, n.portrait ? pictureEl(n.portrait) : null), h('strong', {}, name), ...rest.map((l) => h('span', {}, l))),
    n.parents.length ? h('div.pz-tree-parents', {}, ...n.parents.map((p) => (p ? treeEl(p) : null))) : null);
}
