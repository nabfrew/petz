// The page around the game: start-up, the frame loop, pausing, saving, the tool bar, and what is
// shown when something goes wrong.
import { canvasPainter } from '@/sim/draw/text';
import { MENU_OPTIONS, MENU_PETZ, MENU_VOICE, Session, type SessionEvent } from '@/engine/session';
import { GameAudio } from '@/platform/audio';
import { OnDeviceSpeech } from '@/platform/on-device-speech';
import { closePacks, dataUrl, fetchExtra, fetchJson, getManifest, openAssets, type Download } from '@/platform/assets';
import { decodePicture } from '@/platform/decode-picture';
import { NewerSaveError, SaveStore } from '@/platform/storage';
import { APP_FIXES } from '@/core/fixes';
import { GAME_PACE, frameMs, isPace, type Pace } from '@/core/pace';
import { PORT_NEGLECT, isNeglect, type Neglect } from '@/core/neglect';
import { Rng } from '@/core/random';
import { h, icon, type IconName } from './dom';
import { mindKeyboard } from './dialog-view';
import { FrameClock } from './frame-clock';
import { SharpWatch } from './sharp-watch';
import { showMenu } from './menu-view';
import { NEGLECT_COMMAND, PACE_COMMAND, SHARP_COMMAND, askNeglect, askPace, withOurs } from './pace-view';
import { PointerInput } from './pointer';
import { Stage } from './stage';
import { LISTEN_COMMAND, NO_FILES, TROUBLE, TalkPanel, WORDS_COMMAND, askToListen, talkMenu } from './talk-view';
import { Talking } from './talking';
import { showPublisher } from './publisher-view';
import { showDiary } from './diary-view';
import { BRING_BACK_COMMAND, showLeft, withBringBack } from './left-view';
import { LOAD_COMMAND, SAVE_COMMAND, showLoad, showSave } from './save-view';
import { TUNES_COMMAND, showTunes } from './tunes-view';
import { LARGEST_SCENE, UiView, readFiles } from './ui-view';
import { askToLeave } from './leave-view';
import { PETZ, openPage, siteOf, withLinks, type Site } from './web-site';
import { FUN_PACK, PUBLISHER, PUBLISHER_TOO, SAVER_NOW, SCENE_EDITOR, TRAVEL_DIARY, WEB_SITE, WEB_SITE_TOO } from '@/engine/menus';
import { GO_DESKTOP, WholePage } from './whole-page';
import { writeScene } from '@/sim/files/scene-writer';
import { draftFile, readDraft } from './kept-draft';
import { editorFiles } from './editor-files';
import { showSceneEditor } from './scene-editor';
import type { Draft } from './scene-steps';

/** Everything is put away this often, so a page that dies loses no more than that. */
const KEEP_EVERY_MS = 60_000;
/** Pixels to one of the game's in the picture with sharp Petz: what the user chose from stills. More looks finer and costs more. */
const SHARP_SCALE = 2;
/** The keys the game reads as held, and what Windows calls them. */
const KEYS: Record<string, number> = { ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28, Enter: 0x0D };

export class App {
  private readonly bar: HTMLElement;
  private readonly stage: Stage;
  private readonly screen: HTMLElement;
  private readonly note: HTMLElement;
  /** Its steps are as long as the engine's frames: made anew for the session. */
  private clock = new FrameClock(frameMs());
  private readonly input: PointerInput;
  private store: SaveStore | null = null;
  private session: Session | null = null;
  private audio: GameAudio | null = null;
  private ui: UiView | null = null;
  private sinceKept = 0;
  private cannotKeep = false;
  private askedToStay = false;
  private frameTimes: number[] = [];
  private startTime = 0;

  constructor(private readonly root: HTMLElement) {
    this.input = new PointerInput({
      move: (x, y) => this.session?.move(x, y),
      press: (x, y, b, d) => this.session?.press(x, y, b, d),
      release: (x, y, b) => this.session?.release(x, y, b),
      holding: () => this.session?.holding ?? false,
      modal: () => this.session?.modal ?? true,
    }, () => navigator.vibrate?.(15));
    this.bar = h('nav.pz-bar', { 'aria-label': 'Game', hidden: true });
    root.append(this.bar);
    this.stage = new Stage(root, this.input, () => this.gesture());
    this.screen = h('div.pz-screen', { hidden: true });
    this.stage.el.append(this.screen);
    this.note = h('div.pz-note', { role: 'status', hidden: true });
    this.stage.el.append(this.note);
    this.whole = new WholePage({
      root, stage: this.stage, input: this.input, session: () => this.session, isBusy: () => this.clock.isHeld() || !!document.querySelector('dialog[open]'), keep: () => this.keep(), say: (text) => this.say(text),
      command: (id) => { this.session?.command(id); this.ui?.sync(); },
      store: { setting: (key, fallback) => this.store!.setting(key, fallback), setSetting: (key, value) => this.store!.setSetting(key, value) },
    });
    mindKeyboard(root);
    root.addEventListener('click', this.followLink);
  }

  // ---------------------------------------------------------------- start-up

  async start(): Promise<void> {
    const t0 = performance.now();
    try {
      if (!await onlyOne()) { this.showOpenElsewhere(); return; }
      this.store = await SaveStore.open().catch((e) => { throw e instanceof NewerSaveError ? e : new NoStorageError('nothing can be saved', { cause: e }); });
      const loading: Loading = { game: 0, packs: null, show: () => {} };
      await openAssets((d) => { loading.packs = d; loading.show(); });
      const progress = await this.showLoading(this.store, loading);
      const file = (n: 'pets' | 'photos' | 'pictures' | 'unreadable' | 'older' | 'scenes' | 'left') => this.store!.folder(n);
      const session = await Session.start({
        registry: this.store.engine,
        files: { pets: file('pets'), photos: file('photos'), pictures: file('pictures'), unreadable: file('unreadable'), older: file('older'), scenes: file('scenes'), left: file('left') },
        decodePicture,
        sounds: (manifest, toyBase) => (this.audio = new GameAudio(manifest, toyBase, this.store!.setting('sound', true), APP_FIXES, (tune) => this.store!.tunes.read(tune))),
        painter: canvasPainter(APP_FIXES),
        seed: seed(),
        pace: this.chosenPace,
        neglect: this.chosenNeglect,
        ownTunes: () => this.store!.tunes.names,
        fixes: APP_FIXES,
        onError: (e) => this.fail(e),
      }, progress);
      while (this.loadingGame) await this.loadingGame;
      this.stage.prepare(session.palette, await fetchJson('cursors.json').catch(() => null));
      closePacks();
      this.clock = new FrameClock(session.frameMs);
      this.sharpWatch = new SharpWatch(session.frameMs);
      session.timeSharp(() => performance.now());
      this.session = session;
      this.draft = this.store.draft.before && readDraft(this.store.draft.before);
      if (this.sharp) session.showSharp(SHARP_SCALE);
      this.ui = new UiView(this.root, session, {
        point: (x, y) => this.stage.pagePoint(x, y),
        answered: () => this.keepFiles(),
        failed: (e) => this.fail(e),
        command: (id) => this.ownCommand(id),
        download: (name, bytes) => this.download(name, bytes),
      });
      this.talkPanel = new TalkPanel(this.root, session, this.talking, () => void this.toggleListening());
      this.buildBar(session);
      this.bindPage();
      this.showScreen(null);
      this.settleWeb();
      this.keepFiles();
      this.startTime = performance.now() - t0;
      if (document.hidden) this.clock.hold('hidden');
      requestAnimationFrame(this.refresh);
    } catch (e) { this.fail(e); }
  }

  private async showLoading(store: SaveStore, loading: Loading): Promise<(done: number) => void> {
    const meter = h('progress', { max: 1, value: 0, 'aria-label': 'Loading' });
    const tip = h('p.pz-tip');
    this.showScreen(h('div.pz-loading', {}, h('div.pz-splash', { style: `background-image:url("${dataUrl('Petz_4/BITMAP/503.bmp')}")`, role: 'img', 'aria-label': 'Dogz 4 Catz' }), meter, tip));
    try { tip.append(...withLinks(await Session.tip(store.engine, Math.floor(performance.now()), APP_FIXES, this.talking.listener.isHere))); }
    catch { throw new MissingDataError(); }
    tip.after(this.loadButton());
    let shown = 0;
    loading.show = () => {
      const { game, packs } = loading;
      // While the packs are downloaded, nearly all of the time goes there.
      const done = packs?.network ? 0.85 * packs.got / packs.size + 0.15 * game : game;
      // (the last stretch builds the areas, which asks for nothing)
      if (done > shown + 0.005) { shown = done; meter.value = done * 0.97; }
    };
    return (done) => { loading.game = done; loading.show(); };
  }

  // ---------------------------------------------------------------- the loop

  private readonly refresh = (now: number): void => {
    if (!this.session) return;
    requestAnimationFrame(this.refresh);
    try {
      const start = performance.now(), sharp = this.session.sharpTime, frames = this.clock.run(now, () => { if (this.session) this.step(now); });
      if (!frames) return;
      this.draw();
      if (this.session) this.watchSharp(frames, performance.now() - start, this.session.sharpTime - sharp);
    } catch (e) { this.fail(e); }
  };

  /** The screen saver and the Desktop. */
  private readonly whole: WholePage;

  private step(now: number): void {
    const s = this.session!;
    const t = performance.now();
    this.input.beforeFrame(now);
    const events = s.frame();
    this.frameTimes.push(performance.now() - t);
    if (this.frameTimes.length > 600) this.frameTimes.shift();
    this.handle(events);
    if (!this.session) return;
    if (s.modal) this.input.cancel();
    this.ui!.sync();
    this.talkPanel!.sync();
    this.whole.sync();
    if (++this.sinceKept * s.frameMs >= KEEP_EVERY_MS) this.keep(); else this.keepFiles();
    if (!this.askedToStay && s.petNames.length) { this.askedToStay = true; void this.store!.askToStay(); }
  }

  private draw(): void {
    const s = this.session;
    if (!s) return;
    this.stage.show(s.pixels, s.sharp);
    if (s.sharpTrouble && !this.troubled) {
      this.troubled = true;
      console.error('Petz are drawn as in the game: sharp drawing failed.', s.sharpTrouble);
    }
    this.stage.setCursor(s.cursor);
  }

  private handle(events: SessionEvent[]): void {
    for (const e of events) {
      if (e.type === 'photo') this.ui!.syncPhoto();
      else if (e.type === 'photoSaved') this.savePhoto(e.name);
      else if (e.type === 'exit') void this.exit();
    }
  }

  /** What the frames cost, for development: milliseconds. */
  get timing(): { start: number; mean: number; p95: number; worst: number; frames: number } {
    const t = [...this.frameTimes].sort((a, b) => a - b), n = t.length;
    return { start: Math.round(this.startTime), mean: t.reduce((a, b) => a + b, 0) / Math.max(1, n), p95: t[Math.floor(n * 0.95)] ?? 0, worst: t[n - 1] ?? 0, frames: n };
  }
  /** Runs frames by hand, for development: a page the browser does not show gets next to none. */
  async advance(frames: number): Promise<void> {
    this.clock.hold('by hand');
    try {
      for (let i = 0; i < frames && this.session; i++) {
        this.step(performance.now());
        if (i % 5 === 4) await new Promise((r) => setTimeout(r, 0));
      }
      this.draw();
    } catch (e) { this.fail(e); } finally { this.clock.release('by hand'); }
  }
  get game(): Session | null { return this.session; }

  // ---------------------------------------------------------------- saving

  /** Files the game has changed go to the database at once; when that fails, again with the next keep(). */
  private keepFiles(): void {
    if (this.cannotKeep) return;
    this.store?.flush().catch((e) => { this.cannotKeep = true; console.error(e); this.say('Your Petz could not be saved. Is this browser out of space? To be safe, choose "Save Game to a File" in the Options menu.', 12_000); });
  }

  /** Everything as it is now. */
  private keep(): void {
    this.sinceKept = 0;
    this.cannotKeep = false;
    try { this.session?.checkpoint(); } catch (e) { console.error('not saved:', e); this.say('Your Petz could not be saved.'); }
    this.keepFiles();
  }

  private savePhoto(name: string): void {
    const bytes = this.session?.photoFile(name);
    if (!bytes) return;
    this.download(name, bytes, 'image/bmp');
  }
  private download(name: string, file: Uint8Array | Blob, type = 'application/octet-stream'): void {
    const url = URL.createObjectURL(file instanceof Blob ? file : new Blob([file.slice()], { type }));
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  /** The whole game to a file. Works without a session too: then it is as it was left. */
  private async saveGame(): Promise<void> {
    this.hold('asking');
    if (this.session) this.keep();
    this.keepDraft();
    await showSave(this.root, this.store!, (name, file) => this.download(name, file));
    this.release('asking');
    this.stage.canvas.focus({ preventScroll: true });
  }
  /** While the player is at it, before the game has started: that waits. */
  private loadingGame: Promise<void> | null = null;
  private loadGame(): void { this.loadingGame ??= this.toLoadGame().catch((e) => this.fail(e)).finally(() => { this.loadingGame = null; }); }
  private async toLoadGame(): Promise<void> {
    this.hold('loading');
    if (this.session) this.keep();
    this.keepDraft();
    if (await showLoad(this.root, this.store!, () => this.saveGame())) {
      this.end();
      location.reload();
      await new Promise(() => {});
    }
    this.release('loading');
    this.stage.canvas.focus({ preventScroll: true });
  }
  private loadButton(): HTMLElement { return h('button.pz-button.small', { type: 'button', onclick: () => this.loadGame() }, 'Load Game from a File...'); }
  private saveButton(): HTMLElement { return h('button.pz-button.small', { type: 'button', onclick: () => void this.saveGame() }, 'Save Game to a File...'); }

  private async exit(): Promise<void> {
    const s = this.session;
    if (!s) return;
    if (!s.quit()) { this.say('You are on your way: exit once you have arrived.'); return; }
    this.end();
    await this.saveAndLeave();
  }

  private async saveAndLeave(): Promise<void> {
    try {
      await this.store!.flush();
      this.showScreen(h('div.pz-message', {}, h('h1', {}, 'Your Petz are saved'), h('p', {}, 'You can close this page.'),
        h('button.pz-button.primary', { onclick: () => location.reload() }, 'Play again'),
        h('p.pz-more', {}, this.saveButton(), this.loadButton())));
    } catch (e) {
      console.error(e);
      this.showScreen(h('div.pz-message', {}, h('h1', {}, 'Your Petz could not be saved'),
        h('p', {}, 'This browser may be out of space. Make some room and try again, or save your game to a file; what changed is lost if you close this page now.'),
        h('button.pz-button.primary', { onclick: () => void this.saveAndLeave() }, 'Try again'), h('p.pz-more', {}, this.saveButton())));
    }
  }

  private end(): void {
    this.talking.close();
    this.talkPanel?.close();
    this.session = null;
    this.whole.close();
    this.ui?.close();
    this.audio?.stopAll();
    this.bar.hidden = true;
  }

  // ---------------------------------------------------------------- the page's own events

  private gesture(): void {
    this.audio?.unlock();
  }

  private bindPage(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.talking.close(); this.keep(); this.keepDraft(); this.hold('hidden'); } else this.release('hidden');
    });
    addEventListener('pagehide', () => { this.talking.close(); this.keep(); this.keepDraft(); });
    addEventListener('beforeunload', (e) => { if (this.session && !this.draftHasRoom && this.hasUnsavedScene()) e.preventDefault(); });
    // (a phone may bring the page back as it was)
    addEventListener('pageshow', () => { if (!document.hidden) this.release('hidden'); });
    addEventListener('focus', () => this.session?.setActive(true));
    addEventListener('blur', () => { this.input.cancel(); this.session?.setActive(false); });
    this.root.addEventListener('pointerdown', () => { this.root.classList.remove('by-keys'); this.gesture(); if (this.session) this.session.setActive(true); }, true);
    // (of a finger, browsers count only the end of a tap as leave to make sounds)
    this.root.addEventListener('pointerup', () => this.gesture(), true);
    addEventListener('keydown', (e) => { if (e.key === 'Tab') this.root.classList.add('by-keys'); }, true);
    addEventListener('keydown', (e) => {
      const s = this.session;
      if (!s || e.altKey || e.metaKey || document.querySelector('dialog[open]')) return;
      this.gesture();
      if (this.whole.key(e)) return;
      if (e.ctrlKey) {
        if (e.key.toLowerCase() === 'e' && !this.clock.isHeld() && !s.modal && !s.travelling) { e.preventDefault(); void this.editScenes(); }
        else if (/^[a-z]$/i.test(e.key) && !this.clock.isHeld() && s.accelerator(e.key)) e.preventDefault();
        return;
      }
      if (/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName ?? '')) return;
      if (e.key in KEYS) { e.preventDefault(); s.keyDown(KEYS[e.key]!); }
      else if (e.key === ' ') { e.preventDefault(); if (!e.repeat && !this.clock.isHeld()) s.camera(); }
      else if (e.key.toLowerCase() === 'p' && !e.repeat) this.togglePause();
    });
    // (a file dropped on a page would otherwise take its place)
    addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
    addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      void this.dropped([...e.dataTransfer.files]);
    });
    addEventListener('keyup', (e) => { if (e.key in KEYS) this.session?.keyUp(KEYS[e.key]!); });
  }

  /** Playscenes: whatever else it is, the game says so. */
  private async dropped(files: File[]): Promise<void> {
    const read = await readFiles(files, LARGEST_SCENE), s = this.session;
    if (!s) return;
    if (this.clock.isHeld() || !s.addScenes(read)) { this.say('Not now: finish what is open first, then drop the file again.'); return; }
    this.ui!.sync();
  }

  // ---------------------------------------------------------------- pausing

  private hold(reason: string): void { this.input.cancel(); this.clock.hold(reason); this.sharpWatch.reset(); this.audio?.hold(true); }
  private release(reason: string): void { this.clock.release(reason); if (!this.clock.isHeld()) this.audio?.hold(false); }

  private pauseButton: HTMLButtonElement | null = null;
  private togglePause(): void {
    if (!this.session) return;
    const pause = !this.clock.isHeld('paused');
    if (pause) {
      this.talking.close();
      this.hold('paused');
      this.keep();
      this.showScreen(h('div.pz-message', {}, h('h1', {}, 'Paused'), h('button.pz-button.primary', { onclick: () => this.togglePause() }, 'Go on')), true);
    } else {
      this.release('paused');
      this.showScreen(null);
      this.stage.canvas.focus({ preventScroll: true });
    }
    this.pauseButton?.replaceChildren(icon(pause ? 'play' : 'pause'));
    this.pauseButton?.setAttribute('aria-label', pause ? 'Go on' : 'Pause');
  }

  // ---------------------------------------------------------------- the game's pace

  /** What the next start plays at. */
  private get chosenPace(): Pace {
    const p = this.store!.setting<unknown>('pace', GAME_PACE);
    return isPace(p) ? p : GAME_PACE;
  }

  private async choosePace(): Promise<void> {
    this.hold('asking');
    const pace = await askPace(this.root, this.session!.pace, this.chosenPace);
    this.release('asking');
    this.stage.canvas.focus({ preventScroll: true });
    if (pace && pace !== this.chosenPace && !this.store!.setSetting('pace', pace)) this.say('The game speed could not be saved. Is this browser out of space?');
  }

  // ---------------------------------------------------------------- neglected Petz

  private get chosenNeglect(): Neglect {
    const n = this.store!.setting<unknown>('neglect', PORT_NEGLECT);
    return isNeglect(n) ? n : PORT_NEGLECT;
  }

  private async chooseNeglect(): Promise<void> {
    this.hold('asking');
    const session = this.session!, mode = await askNeglect(this.root, session.neglect);
    if (mode && mode !== session.neglect) {
      session.setNeglect(mode);
      if (!this.store!.setSetting('neglect', mode)) this.say('Your choice counts for this game only: it could not be saved. Is this browser out of space?');
    }
    this.release('asking');
    this.stage.canvas.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- own tunes, the Travel Diary, and the way out

  private async chooseTunes(): Promise<void> {
    this.hold('asking');
    await showTunes(this.root, this.store!.tunes, this.audio!);
    this.release('asking');
    this.stage.canvas.focus({ preventScroll: true });
  }

  /** Petz that ran away or were given back. */
  private async bringBack(): Promise<void> {
    this.hold('asking');
    const session = this.session!, key = await showLeft(this.root, session);
    this.release('asking');
    this.stage.canvas.focus({ preventScroll: true });
    if (!this.session) return;
    if (key !== null) { if (session.bringBack(key)) this.ui!.sync(); else this.say('Not now: finish what is open first, or wait until you have arrived.'); }
    this.keepFiles();
  }

  private async openDiary(): Promise<void> {
    this.hold('asking');
    const store = this.store!;
    try { await showDiary(this.root, store.diary, store.folder('photos'), (name, bytes) => this.download(name, bytes)); }
    catch (e) { console.error(e); this.say('Your Travel Diary could not be opened.'); }
    this.release('asking');
    this.stage.canvas.focus({ preventScroll: true });
  }

  private async openPublisher(): Promise<void> {
    this.hold('asking');
    const store = this.store!;
    try { await showPublisher(this.root, { session: this.session!, folder: store.publisher, photos: store.folder('photos'), download: (name, file) => this.download(name, file) }); }
    catch (e) { console.error(e); this.say('The Petz Publisher could not be opened.'); }
    this.release('asking');
    this.keepFiles();
    this.stage.canvas.focus({ preventScroll: true });
  }

  /** Items that are the page's, in whichever menu. */
  private ownCommand(id: number): boolean {
    if (id === WEB_SITE || id === WEB_SITE_TOO) void this.toWebSite(PETZ).then(() => this.stage.canvas.focus({ preventScroll: true }));
    else if (id === FUN_PACK) openPage(dataUrl('Web Fun Pack/intro.htm'));
    else if (id === SAVER_NOW) void this.whole.startSaver();
    else if (id === GO_DESKTOP) void this.whole.goToDesktop();
    else if (id === PUBLISHER || id === PUBLISHER_TOO) void this.openPublisher();
    else if (id === SCENE_EDITOR) void this.editScenes(); else return false;
    return true;
  }

  /** The playscene that is being made. It is kept until it is saved in the game, or another is begun. */
  private draft: Draft | null = null;
  /** A moment after the last change, or when the page is left. */
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  private draftHasRoom = true;
  private draftChanged(draft: Draft): void {
    this.draft = draft;
    this.draftTimer ??= setTimeout(() => this.keepDraft(), 1500);
  }
  private keepDraft(): void {
    if (this.draftTimer === null || !this.store) return;
    clearTimeout(this.draftTimer);
    this.draftTimer = null;
    const { draft } = this;
    this.store.draft.write(draft && draftFile(draft)).then(() => { this.draftHasRoom = true; }, (e) => {
      console.error('the playscene that is being made is not kept:', e);
      if (this.draftHasRoom) this.say('There is no room to keep the playscene that you are making. Save it before you close this page.');
      this.draftHasRoom = false;
    });
  }
  private hasUnsavedScene(): boolean {
    const { draft, session } = this;
    if (!draft || !session) return false;
    const bytes = writeScene(draft.plan), known = session.ownScenes.find((s) => s.name.toLowerCase() === draft.name.toLowerCase())?.bytes;
    if (known?.length !== bytes.length || !known.every((b, i) => b === bytes[i])) return draft.kept !== draft.plan;
    draft.kept = draft.plan;
    // (it is in the game now)
    this.draft = null;
    this.draftTimer ??= setTimeout(() => this.keepDraft());
    return false;
  }

  private async editScenes(): Promise<void> {
    const session = this.session!, store = this.store!;
    this.hold('asking');
    this.hasUnsavedScene();
    const { draft, save } = await showSceneEditor(this.root, {
      palette: session.palette, audio: this.audio!, decode: decodePicture, own: session.ownScenes, number: () => Rng.freshSeed() | 0 || 1, frameMs: session.frameMs, changed: (draft) => this.draftChanged(draft), maker: store.setting('scene maker', ''),
      files: editorFiles(await getManifest(), fetchExtra), readFile: async (file, largest) => (await readFiles([file], largest))[0]!.bytes, download: (name, bytes) => this.download(name, bytes),
    }, this.draft);
    this.draft = draft;
    this.keepDraft();
    if (draft?.plan.maker) store.setSetting('scene maker', draft.plan.maker);
    this.release('asking');
    this.stage.canvas.focus({ preventScroll: true });
    if (!save || !this.session) return;
    if (session.saveScene(save.name, save.bytes)) this.ui!.sync(); else this.say('Not now: finish what is open first, then save your playscene again.');
  }

  /** (Opened at once where nothing is asked: browsers let a page open another one only right after a click.) */
  private async toWebSite(site: Site): Promise<void> {
    if (!this.asksBeforeWeb) { openPage(site.page); return; }
    if (this.isLeaving) return;
    this.isLeaving = true;
    if (this.session) this.hold('leaving');
    const { leaves, asksAgain } = await askToLeave(this.root, site);
    if (leaves) openPage(site.page);
    if (!asksAgain) this.asksNoMore = true;
    this.isLeaving = false;
    this.settleWeb();
  }
  /** The question about a page of the web is open. A tip has a link too, so that can be before the game has started. */
  private isLeaving = false;
  /** So the player said, and the game does not know yet. */
  private asksNoMore = false;
  private get asksBeforeWeb(): boolean { return !this.asksNoMore && (this.session?.asksBeforeWeb ?? Session.asksBeforeWeb(this.store!.engine)); }
  private settleWeb(): void {
    if (!this.session) return;
    if (this.isLeaving) this.hold('leaving'); else this.release('leaving');
    if (this.asksNoMore) { this.session.asksBeforeWeb = false; this.asksNoMore = false; }
  }
  /** Links in the game's own texts: the same question first. */
  private readonly followLink = (e: Event): void => {
    const site = siteOf(e.target);
    if (!site || !this.asksBeforeWeb) return;
    e.preventDefault();
    void this.toWebSite(site);
  };

  // ---------------------------------------------------------------- sharp Petz

  private troubled = false;
  /** Petz are drawn at twice the game's size, with smooth edges. A look at the game only: it goes on as it would without. */
  private get sharp(): boolean { return this.store!.setting('sharp', true); }
  private setSharp(on: boolean): void {
    this.store!.setSetting('sharp', on);
    this.troubled = false;
    this.session!.showSharp(on ? SHARP_SCALE : 0);
    this.draw();
  }

  private sharpWatch = new SharpWatch(frameMs());
  /** They were switched off here once because of the time they take. After that only the player switches them. */
  private wasTooSlow = false;
  private watchSharp(frames: number, work: number, sharp: number): void {
    if (!this.session!.sharp || this.session!.travelling) { this.sharpWatch.reset(); return; }
    if (!this.sharpWatch.note(frames, work, sharp) || this.wasTooSlow || this.store!.setting('sharp was too slow', false)) return;
    this.wasTooSlow = true;
    this.store!.setSetting('sharp was too slow', true);
    this.setSharp(false);
    this.say('Sharp Petz are off now, because they made the game slow here. To turn them on again: Options, Sharp Petz.', 12_000);
  }

  // ---------------------------------------------------------------- talking to the pets

  /** The microphone: closed at each start, and again when the page is hidden, the game paused or left. */
  private readonly talking = new Talking(new OnDeviceSpeech(), () => this.session, () => !!this.session && !this.session.modal && !this.clock.isHeld(),
    () => this.showTalking(), (why) => this.say(TROUBLE[why]));
  private talkPanel: TalkPanel | null = null;
  private talkButton: HTMLButtonElement | null = null;

  private showTalking(): void {
    const { microphone } = this.talking, b = this.talkButton, label = microphone === 'open' ? 'The microphone is on: turn it off' : 'Listen to Me';
    this.talkPanel?.sync();
    if (!b) return;
    if (microphone === 'open') {
      b.hidden = false;                                     // (from the first time on)
      this.note.hidden = true;                              // (that it is getting ready)
    }
    b.setAttribute('aria-pressed', String(microphone !== 'closed'));
    b.classList.toggle('open', microphone === 'open');
    b.setAttribute('aria-label', label);
    b.title = label;
  }

  private gettingReady = false;
  private async toggleListening(): Promise<void> {
    if (this.talking.microphone !== 'closed') { this.talking.close(); return; }
    if (this.gettingReady) return;
    this.gettingReady = true;
    try {
      this.keep();                                          // (see Listener.possible)
      const possible = await this.talking.possible();
      if (possible !== 'ready') {
        this.hold('asking');
        const goOn = await askToListen(this.root, possible);
        this.release('asking');
        if (!goOn) return;
        this.say('The browser is getting ready to listen.');
        if (!await this.talking.listener.install()) { this.say(NO_FILES); return; }
      }
      // (it may have taken a while)
      if (this.session && !document.hidden && !this.clock.isHeld()) this.talking.open();
    } finally { this.gettingReady = false; }
  }

  // ---------------------------------------------------------------- the tool bar

  private buildBar(session: Session): void {
    const menu = (title: string, items: () => ReturnType<Session['menu']>): HTMLElement => {
      const b = h('button.pz-bar-menu', { type: 'button', 'aria-haspopup': 'menu', onclick: async () => {
        if (session.modal || this.clock.isHeld() || !this.session) return;
        const list = items();
        if (!list.length) return;
        const r = b.getBoundingClientRect();
        b.setAttribute('aria-expanded', 'true');
        const id = await showMenu(this.root, list, { x: r.left, y: r.bottom + 2 }, title);
        b.removeAttribute('aria-expanded');
        if (id === null || !this.session) return;
        if (id === PACE_COMMAND) { await this.choosePace(); return; }
        if (id === NEGLECT_COMMAND) { await this.chooseNeglect(); return; }
        if (id === LISTEN_COMMAND) { await this.toggleListening(); return; }
        if (id === WORDS_COMMAND) { this.talkPanel!.open(); return; }
        if (id === TUNES_COMMAND) { await this.chooseTunes(); return; }
        if (id === SAVE_COMMAND) { await this.saveGame(); return; }
        if (id === LOAD_COMMAND) { this.loadGame(); return; }
        if (id === BRING_BACK_COMMAND) { await this.bringBack(); return; }
        if (id === TRAVEL_DIARY) { await this.openDiary(); return; }
        if (this.ownCommand(id)) return;
        if (id === SHARP_COMMAND) this.setSharp(!this.sharp);
        else try { session.command(id); this.ui!.sync(); } catch (e) { this.fail(e); }
        this.stage.canvas.focus({ preventScroll: true });
      } }, title);
      return b;
    };
    const tool = (name: IconName, label: string, onclick: (b: HTMLButtonElement) => void, pressed?: boolean): HTMLButtonElement => {
      const b = h('button.pz-tool', { type: 'button', 'aria-label': label, title: label, 'aria-pressed': pressed === undefined ? null : String(pressed), onclick: () => onclick(b) }, icon(name));
      return b;
    };
    const hand = tool('hand', 'Touch picks Petz up', (b) => {
      this.input.grab = !this.input.grab;
      b.setAttribute('aria-pressed', String(this.input.grab));
    }, false);
    hand.classList.add('touch-only');
    const zoom = tool('zoom', 'Closer', (b) => {
      this.stage.toggleZoom();
      b.setAttribute('aria-pressed', String(this.stage.magnified));
    }, false);
    zoom.classList.add('touch-only');
    const on = this.audio!.enabled;
    const sound = tool(on ? 'sound' : 'mute', 'Sound', (b) => {
      const a = this.audio!;
      a.enabled = !a.enabled;
      this.store!.setSetting('sound', a.enabled);
      b.setAttribute('aria-pressed', String(a.enabled));
      b.replaceChildren(icon(a.enabled ? 'sound' : 'mute'));
    }, on);
    this.talkButton = tool('mic', 'Listen to Me', () => void this.toggleListening(), false);
    this.talkButton.classList.add('pz-mic');
    this.talkButton.hidden = true;
    this.pauseButton = tool('pause', 'Pause', () => this.togglePause());
    this.bar.replaceChildren(
      h('div.pz-bar-menus', {}, menu('Go To', () => session.goToMenu()), ...session.menuBar().map((m) => menu(m.title, () => (m.index === MENU_OPTIONS ? withOurs(session.menu(m.index), this.sharp) : m.index === MENU_PETZ ? withBringBack(session.menu(m.index)) : m.index === MENU_VOICE ? talkMenu(this.talking.microphone) : session.menu(m.index))))),
      h('div.pz-bar-tools', {}, hand, zoom, this.talkButton, sound,
        document.fullscreenEnabled ? tool('full', 'Full screen', () => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); }) : null,
        this.pauseButton, tool('exit', 'Save and exit', () => { if (!session.modal) void this.exit(); })));
    this.bar.hidden = false;
  }

  // ---------------------------------------------------------------- screens over the stage

  private showScreen(content: HTMLElement | null, over = false): void {
    this.screen.hidden = content === null;
    this.screen.classList.toggle('over', over);
    this.screen.replaceChildren(...(content ? [content] : []));
    content?.querySelector('button')?.focus();
  }

  private noteTimer = 0;
  private say(text: string, ms = 6000): void {
    this.note.textContent = text;
    this.note.hidden = false;
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => { this.note.hidden = true; }, ms);
  }

  private showOpenElsewhere(): void {
    this.showScreen(h('div.pz-message', {}, h('h1', {}, 'Petz is open in another tab'),
      h('p', {}, 'Only one page at a time can look after your Petz. Close the other one, then try again.'),
      h('button.pz-button.primary', { onclick: () => location.reload() }, 'Try again')));
  }

  private failed = false;
  private fail(e: unknown): void {
    console.error(e);
    if (this.failed) return;
    this.failed = true;
    this.end();
    const again = h('button.pz-button.primary', { onclick: () => location.reload() }, 'Start again');
    if (e instanceof MissingDataError) {
      this.showScreen(h('div.pz-message', {}, h('h1', {}, 'The game data is missing'),
        h('p', {}, 'Extract it from your own copy of the game first (see README.md).'), again));
      return;
    }
    if (e instanceof NoStorageError) {
      this.showScreen(h('div.pz-message', {}, h('h1', {}, 'Your Petz cannot be kept here'),
        h('p', {}, 'This browser does not let the game save anything, so it does not start. A private window can be the reason, or a setting that blocks cookies or site data. Allow them for this page, or play in another window or browser.'), again));
      return;
    }
    if (e instanceof NewerSaveError) {
      this.showScreen(h('div.pz-message', {}, h('h1', {}, 'These Petz need a newer version'), h('p', {}, e.message), again));
      return;
    }
    this.showScreen(h('div.pz-message', {}, h('h1', {}, 'Something went wrong'),
      h('p', {}, 'The game had to stop. Your Petz are as they were last saved, at most a minute ago.'),
      again, this.store ? h('p.pz-more', {}, this.saveButton(), this.loadButton()) : null, h('details', {}, h('summary', {}, 'Details'), h('pre', {}, e instanceof Error ? e.stack ?? e.message : String(e)))));
  }
}

/** How far the start is: what the game has asked for, 0..1, and the download. */
interface Loading { game: number; packs: Download | null; show(): void }

class MissingDataError extends Error {}
class NoStorageError extends Error {}

/** `?seed=N` makes a run that can be repeated. (The engine takes a time in milliseconds / 17.) */
function seed(): number {
  const asked = Number(new URLSearchParams(location.search).get('seed') ?? NaN);
  return Number.isInteger(asked) && asked > 0 ? asked : 1 + Rng.freshSeed() % 5_000_000;
}

/** Two pages would overwrite each other's pets. False: another one has them. */
async function onlyOne(): Promise<boolean> {
  if (!navigator.locks) return true;
  return new Promise((resolve) => {
    // ("AbortSignal.timeout" is not in the browsers of before 2022)
    const patience = new AbortController(), timer = setTimeout(() => patience.abort(), 3000);
    // (a page that is just being reloaded takes a moment to let go)
    navigator.locks.request('petz-modern', { signal: patience.signal }, () => { clearTimeout(timer); resolve(true); return new Promise(() => {}); })
      .catch(() => resolve(false));
  });
}
