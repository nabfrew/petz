// The Playscene Editor: a playscene of the player's own is made or changed. The original's is a room with a window beside
// it that leads through some twenty pages; here it is one page over the game: the picture, and one tool at a time beside
// it or, on a phone held upright, below it. What it makes is a file as the original's writes them (sim/files/scene-writer.ts).
import type { GameAudio } from '@/platform/audio';
import { iconOfCanvas, LARGEST_PICTURE, LARGEST_SOUND, LONGEST_SOUND, sceneBackground, sceneIcon, scenePictures, sceneSound, type SoundTrouble } from '@/platform/scene-media';
import { CLEAR_CORNER, clearColour, colourOfClear, emptyScene, FIRST_SPEED, NO_CLEAR, outlineOf, PLAIN_GROUND, PLAIN_PASSER, PLAIN_SWITCH, PLAIN_WALL, soundNames, withoutPaths, withoutSound, withSound } from '@/sim/files/scene-draft';
import { addCorner, boxAt, corners, dropped, FIRST_HORIZON, HIGH, holdAt, middles, moveAll, moveBox, moveCorner, newPath, placeFor, WIDE, type Hold, type Points } from '@/sim/files/scene-drawing';
import { readScene, SCENE_VERSIONS, type GroundKind, type Outline, type PasserPlan, type ScenePlan, type SwitchPlan } from '@/sim/files/scene-file';
import { inLetters, writeScene } from '@/sim/files/scene-writer';
import type { Point, Rect } from '@/sim/mind/sprites';
import { asIcon, backgroundOf, fromTrueColours, readIcon, readOwnPicture, type DecodePicture } from '@/sim/rooms/own-pictures';
import { framesBetween, PAUSES, RATES } from '@/sim/rooms/own-scene-parts';
import { PasserPreview } from '@/sim/rooms/passer-preview';
import { legalName, whyNot } from '@/sim/session/own-scenes';
import { chooseCdFiles, FROM_CD, painted } from './cd-files-view';
import { openDialog } from './dialog-view';
import { h } from './dom';
import type { CdFolder, EditorFiles } from './editor-files';
import { noFlicks } from './pointer';
import { STEPS, type Draft, type Lines, type StepName } from './scene-steps';

export interface EditorNeeds {
  readonly palette: readonly (readonly number[])[];
  readonly audio: GameAudio;
  readonly decode: DecodePicture;
  /** Those that are in the game. */
  readonly own: readonly { readonly name: string; readonly bytes: Uint8Array; readonly isHere: boolean }[];
  /** A number for a new one. */
  readonly number: () => number;
  /** How long a frame of the game is, in milliseconds. */
  readonly frameMs: number;
  /** The player has changed something: to be kept should the page be closed. */
  readonly changed: (draft: Draft) => void;
  /** Whoever made the last one. */
  readonly maker: string;
  readonly readFile: (file: File, largest: number) => Promise<Uint8Array>;
  /** What came with the original's editor. */
  readonly files: EditorFiles;
  readonly download: (name: string, bytes: Uint8Array) => void;
}
/** `save`: it is to be saved in the game. */
export interface EditorEnd { readonly draft: Draft | null; readonly save: { readonly name: string; readonly bytes: Uint8Array } | null }

type Step = 'start' | StepName;
/** A file that the player has chosen, of his own or of the CD's. */
interface Chosen { readonly name: string; readonly size: number; readonly isCds: boolean; readonly read: (largest: number) => Promise<Uint8Array> }
const ALL_LINES: readonly Lines[] = ['above', 'grounds', 'switches', 'ledges', 'mouseHoles', 'passers', 'horizon'];

const FEET = ['None', 'Light', 'Dirt', 'Sand', 'Water'], HOLES = ['None', 'Light', 'Dark', 'Grassy'];
const LAYOUTS = ['Stretch', 'Tile', 'Center', 'Center Lower', 'Center Upper', 'Upper Left', 'Upper Right', 'Lower Left', 'Lower Right'];
const SHOWN = ['Toggle on Click', 'Show While Clicked', 'Play Animation Once'], WAYS = ['Left to Right', 'Right to Left', 'Back and Forth', 'Random'], FRAME_WAYS = ['Forwards', 'Back and Forth'], CLEAR = ['None', 'Upper Left Corner', 'Specify...'];
const WHILE_CLICKED = 1, ONCE = 2, SPECIFY = 2;
const STRETCH = 0, CENTER = 2;
const NOT_ASKED = 'The file keeps this. The game itself takes no notice of it.';
const LARGEST_SCENE_KEPT = 100 * 1024 * 1024;

const CLOSE = 2, SAVE = 1, YES = 1, NO = 2;
/** How near is near enough, in points of the page: a finger is not a mouse. */
const REACH = { mouse: 12, touch: 26 } as const;
const HANDLE = 8;
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

const everyRate = (rate: number): number => Math.min(RATES.length - 1, Math.trunc((RATES.length - 1) * Math.max(0, Math.min(100, rate)) / 100));
/** The smallest that stands for it. */
const everyPause = (pause: number): number => Math.trunc(PAUSES.length * Math.max(0, Math.min(100, pause)) / 101);
const pauseFor = (i: number): number => Math.ceil(101 * i / PAUSES.length);
const rateFor = (i: number): number => Math.ceil(100 * i / (RATES.length - 1));
const inWords = (seconds: number): string => (seconds >= 60 ? `${seconds / 60} ${seconds === 60 ? 'Minute' : 'Minutes'}` : `${seconds} ${seconds === 1 ? 'Second' : 'Seconds'}`);

export async function showSceneEditor(root: HTMLElement, needs: EditorNeeds, before: Draft | null): Promise<EditorEnd> {
  const editor = new SceneEditor(root, needs, before);
  return editor.result();
}

const ask = async (root: HTMLElement, title: string, text: string, yes: string, no = 'Cancel'): Promise<boolean> =>
  await openDialog(root, { title, cancel: NO, buttons: [{ id: YES, label: yes, primary: true }, { id: NO, label: no }] }, [h('p.pz-text', {}, text)]).result === YES;

class SceneEditor {
  private readonly shown;
  private readonly canvas = h('canvas.pz-scene-picture', { width: WIDE, height: HIGH, 'aria-hidden': 'true' });
  /** The small pictures, in front of the background. */
  private readonly sprites = h('canvas.pz-scene-picture', { width: WIDE, height: HIGH, 'aria-hidden': 'true' });
  private readonly drawing = svg('svg', { viewBox: `0 0 ${WIDE} ${HIGH}`, class: 'pz-scene-lines', role: 'img', tabindex: 0 }) as SVGSVGElement;
  private readonly panel = h('div.pz-scene-panel');
  private readonly said = h('p.pz-text', { role: 'status' });
  private readonly steps = h('select', { 'aria-label': 'Step', onchange: () => this.go(this.steps.value as StepName) }, ...STEPS.map(({ name, title }) => h('option', { value: name }, title)));
  private readonly back = h('button.pz-button.small', { type: 'button', onclick: () => this.turn(-1) }, 'Prev');
  private readonly next = h('button.pz-button.small', { type: 'button', onclick: () => this.turn(1) }, 'Next');
  /** The original's own texts take their places when they are here. */
  private readonly help = this.text('Make a playscene of your very own: with a picture of yours, and what your Petz can do in it.');
  private readonly howToBegin = this.text('');
  private readonly goFurther = this.text('');
  private draft: Draft | null;
  private step: Step = 'start';
  /** The line that is chosen, and its corner that was last taken hold of. */
  private chosen = -1;
  private corner = -1;
  private save: EditorEnd['save'] = null;
  private busy = false;

  constructor(private readonly root: HTMLElement, private readonly needs: EditorNeeds, before: Draft | null) {
    this.draft = before;
    void needs.files.texts().then(({ help, tips }) => {
      if (help) this.help.textContent = help;
      this.howToBegin.textContent = tips[0] ?? '';
      this.goFurther.textContent = tips[1] ?? '';
    });
    const top = h('div.pz-scene-top', {}, this.back, this.steps, this.next, h('button.pz-button.small', { type: 'button', onclick: () => this.shown.close(CLOSE) }, 'Close'));
    this.shown = openDialog(root, { title: '', cancel: CLOSE, look: 'editor', buttons: [] }, [top, h('div.pz-scene-stage', {}, this.canvas, this.sprites, this.drawing), this.panel]);
    this.shown.el.setAttribute('aria-label', 'Playscene Editor');
    this.bindDrawing();
    this.showPicture();
    this.go('start');
  }

  async result(): Promise<EditorEnd> {
    const sizes = new ResizeObserver(() => this.draw());
    sizes.observe(this.canvas);
    const hidden = (): void => { if (document.hidden) this.quiet(); };
    document.addEventListener('visibilitychange', hidden);
    await this.shown.result;
    document.removeEventListener('visibilitychange', hidden);
    sizes.disconnect();
    this.quiet();
    this.step = 'start';
    this.stopPreview();
    return { draft: this.draft, save: this.save };
  }

  // ---------------------------------------------------------------- steps

  private get plan(): ScenePlan { return this.draft!.plan; }
  private set plan(plan: ScenePlan) { this.draft!.plan = plan; this.needs.changed(this.draft!); }
  private change(with_: Partial<ScenePlan>): void { this.plan = { ...this.plan, ...with_ }; }

  private get tool(): (typeof STEPS)[number] | undefined { return STEPS.find((s) => s.name === this.step); }
  private turn(by: number): void {
    const at = STEPS.findIndex((s) => s.name === this.step) + by;
    this.go(STEPS[at]?.name ?? 'start');
  }

  private go(step: Step): void {
    this.quiet();
    this.step = step;
    if (step !== 'start' && this.draft!.step !== step) { this.draft!.step = step; this.needs.changed(this.draft!); }
    this.chosen = this.tool?.lines === 'horizon' ? 0 : -1;
    this.stopPreview();
    this.corner = -1;
    const started = step !== 'start';
    this.steps.hidden = !started;
    this.back.hidden = this.next.hidden = !started;
    this.next.disabled = step === 'save';
    this.steps.value = started ? step : '';
    this.say('');
    this.fill();
    this.draw();
  }

  /** The tool's own controls. */
  private fill(): void {
    const { step } = this, content: Node[] = step === 'start' ? this.start() : step === 'picture' ? this.picture() : step === 'ground' ? this.wholeGround() : step === 'sounds' ? this.backgroundSounds()
      : step === 'icon' ? this.icon() : step === 'about' ? this.about() : step === 'save' ? this.saving() : this.lines();
    this.panel.replaceChildren(h('h2', {}, this.tool?.title ?? 'Playscene Editor'), ...content, this.said);
    this.panel.scrollTop = 0;
  }
  private refill(): void { const { scrollTop } = this.panel; this.fill(); this.panel.scrollTop = scrollTop; }
  private say(...lines: string[]): void { this.said.textContent = lines.join('\n'); }

  private text(words: string): HTMLElement { return h('p.pz-text', {}, words); }
  private button(words: string, act: () => void, more: Record<string, string | boolean> = {}): HTMLButtonElement {
    return h('button.pz-button.small', { type: 'button', ...more, onclick: () => { if (!this.busy) act(); } }, words);
  }
  /** `cd`: what of the CD's can be chosen as well. */
  private file(words: string, accept: string, act: (files: Chosen[]) => Promise<void>, { multiple = false, cd = [] }: { multiple?: boolean; cd?: readonly CdFolder[] } = {}): HTMLElement {
    const { files, readFile, palette } = this.needs, input = h('input', { type: 'file', accept, multiple });
    const take = async (chosen: Chosen[]): Promise<void> => {
      if (!chosen.length || this.busy) return;
      this.busy = true;
      this.say('One moment...');
      try { await act(chosen); } catch (e) { console.error(e); this.say('That did not work.'); } finally { this.busy = false; input.value = ''; }
    };
    input.addEventListener('change', () => take([...input.files ?? []].map((f) => ({ name: f.name, size: f.size, isCds: false, read: (largest) => readFile(f, largest) }))));
    const own = h('label.pz-field', {}, h('span', {}, words), input);
    if (!cd.some((folder) => files.list(folder).length)) return own;
    return h('div.pz-scene-files', {}, own, this.button(`${FROM_CD}...`, async () => {
      this.quiet();
      const chosen = await chooseCdFiles(this.root, { files, palette, listenButton: (f, say) => this.listenButton(f.name, { sound: () => files.load(f), key: `CD ${f.name}`, say }) }, cd, multiple);
      this.quiet();
      await take(chosen.map((f) => ({ name: f.name, size: 0, isCds: true, read: () => files.load(f) })));
    }));
  }
  private select(words: string, options: readonly string[], value: number, act: (n: number) => void): HTMLElement {
    const known = value in options, input = h('select', { onchange: () => act(Number(input.value)) }, ...options.map((o, i) => h('option', { value: i }, o)), known ? null : h('option', { value }, String(value)));
    input.value = String(value);
    return h('label.pz-field', {}, h('span', {}, words), input);
  }
  private check(words: string, value: boolean, act: (on: boolean) => void): HTMLElement {
    const input = h('input', { type: 'checkbox', onchange: () => act(input.checked) });
    input.checked = value;
    return h('label.pz-check', {}, input, h('span', {}, words));
  }
  private slider(words: string, value: number, last: number, say: (n: number) => string, act: (n: number) => void): HTMLElement {
    const told = h('span.pz-scene-told', {}, say(value)), input = h('input', { type: 'range', min: 0, max: last, step: 1, oninput: () => { const n = Number(input.value); told.textContent = say(n); input.setAttribute('aria-valuetext', say(n)); act(n); } });
    input.value = String(value);
    input.setAttribute('aria-valuetext', say(value));
    return h('label.pz-field', {}, h('span', {}, words, told), input);
  }

  // ---------------------------------------------------------------- beginning

  private get isKept(): boolean { return !this.draft || this.draft.kept === this.draft.plan; }

  private start(): Node[] {
    const { draft } = this, { own } = this.needs, called = (name: string): string => (name ? `"${name}"` : 'your playscene');
    const goesOn = draft && !(this.isKept && own.some((s) => s.name === draft.name));
    const rows = [...own].sort((a, b) => Number(b.isHere) - Number(a.isHere)).map(({ name, bytes }) => h('li', {}, h('span.pz-tune', {}, name), this.button('Change', () => void this.begin(name, () => bytes), { 'aria-label': `Change ${name}` })));
    return [
      this.help, this.howToBegin,
      ...(goesOn ? [h('div.pz-scene-buttons', {}, this.button(`Go on with ${called(draft.name)}`, () => this.go(draft.step)))] : []),
      h('div.pz-scene-buttons', {}, this.button('Create New Playscene', () => void this.begin('', null))),
      ...(rows.length ? [h('h3', {}, 'Your playscenes'), h('ul.pz-tunes', {}, ...rows)] : []),
      this.file('Open a playscene from a file (.env)', '.env', async ([f]) => { const bytes = await f!.read(LARGEST_SCENE_KEPT); await this.begin(legalName(f!.name.replace(/\.env$/i, '')), () => bytes, true); }),
    ];
  }

  private async begin(name: string, bytes: (() => Uint8Array) | null, whileBusy = false): Promise<void> {
    let plan: ScenePlan;
    try {
      plan = bytes ? withoutPaths(readScene(bytes())) : emptyScene(this.needs.number(), this.needs.maker);
      plan = { ...plan, icon: asIcon(plan.icon) };
    } catch (e) { this.say(whyNot(e, name)); return; }
    if (!this.isKept && !await ask(this.root, 'Playscene NOT Saved', `${this.draft!.name ? `"${this.draft!.name}"` : 'The playscene that you were making'} has changes that are not saved. Do you want to give them up?`, 'Give up', 'Keep')) { if (whileBusy) this.say(''); return; }
    // (a scene from a file is not in the game yet, but it is in that file)
    this.draft = { plan, name, kept: plan, step: 'picture' };
    this.needs.changed(this.draft);
    this.showPicture();
    this.go('picture');
  }

  // ---------------------------------------------------------------- the picture

  private pictureNumber = 0;
  /** As the game will show it, in the game's colours. */
  private showPicture(): void {
    const number = ++this.pictureNumber, plan = this.draft?.plan ?? emptyScene(1), file = plan.background ? plan.picture : null, screen = [0, 0, WIDE, HIGH] as [number, number, number, number];
    const show = (img: Uint8Array): void => {
      const { palette } = this.needs, to = new ImageData(WIDE, HIGH);
      for (let i = 0; i < img.length; i++) { const c = palette[img[i]!]!; to.data[4 * i] = c[0]!; to.data[4 * i + 1] = c[1]!; to.data[4 * i + 2] = c[2]!; to.data[4 * i + 3] = 255; }
      this.canvas.getContext('2d')!.putImageData(to, 0, 0);
    };
    show(backgroundOf(plan, screen));
    if (file && !readOwnPicture(file)) void this.needs.decode(file).then((p) => { if (p && number === this.pictureNumber) show(backgroundOf(plan, screen, fromTrueColours(p))); }, () => {});
  }

  private picture(): Node[] {
    const { background, picture, layout } = this.plan;
    return [
      this.text('First we need to import a background: a bitmap, a jpeg, or another picture that this browser can show. For best results, use one sized 1024 x 768. The game shows it in its own 256 colours.'),
      this.file('Browse...', 'image/*,.bmp,.jpg,.jpeg', async ([f]) => {
        const made = await f!.read(LARGEST_PICTURE).then(sceneBackground);
        if (!made) { this.say(`"${f!.name}" is not a picture that can be used.`); return; }
        this.change({ background: inLetters(f!.name) || 'background.bmp', picture: made.bytes, layout: made.covers ? CENTER : STRETCH });
        this.showPicture();
        this.say('');
        this.refill();
      }, { cd: ['Backgrounds'] }),
      this.text(picture && background ? background : 'No Bitmap Selected'),
      ...(picture && background ? [this.select('Bitmap Placement:', LAYOUTS, layout, (n) => { this.change({ layout: n }); this.showPicture(); })] : []),
    ];
  }

  // ---------------------------------------------------------------- the lines

  private all(of: Lines): readonly Outline[] { return of === 'horizon' ? [this.plan.horizon] : this.plan[of]; }
  private put(of: Lines, all: readonly Outline[]): void { this.change(of === 'horizon' ? { horizon: all[0]! } : { [of]: all }); }
  private putPoints(i: number, points: Points): void {
    const of = this.tool!.lines!;
    if (this.moving?.passer) this.stopPreview();
    this.put(of, this.all(of).map((q, k) => (k === i ? { ...q, points } : q)));
    this.draw();
  }
  private choose(i: number, corner = -1): void {
    const other = i !== this.chosen;
    this.chosen = i;
    this.corner = corner;
    if (other) { this.movesBitmap = false; this.stopPreview(); this.refill(); }
    this.draw();
  }

  private lines(): Node[] {
    const { step } = this;
    if (step === 'horizon') return [
      this.text('Drag the line to where the floor begins and the wall ends. Toyz and Petz cannot be placed above the Horizon. Drag the small dots to bend it; drop a dot on the one beside it to remove it.'),
      h('div.pz-scene-buttons', {}, this.button('Reset', () => this.putPoints(0, FIRST_HORIZON))), this.keys()];
    const words = {
      ledges: { one: 'Ledge', all: 'Remove All Ledges', say: 'Ledges are anything that Petz can jump onto, or that you can place toyz on. Drag a ledge into place, and its corners to set its size.' },
      holes: { one: 'Mousehole', all: 'Clear All', say: 'Mice come in and out of mouseholes, unless they are covered up. You can have as many as you like. Be sure to place the mousehole below the horizon, or mice won\'t be able to get to it!' },
      below: { one: 'Area', all: 'Remove All', say: 'Here you can define smaller regions with different properties. Drag an area and its corners into place; drag the small dots for more corners, and drop a corner on the one beside it to remove it. Where two areas overlap, the first one counts.' },
      sprites: { one: 'Path', all: 'Remove All', say: 'You can describe sprites that periodically move around the screen. Drag the path that a sprite follows, and its corners, into place; drag the small dots for more corners, and drop a corner on the one beside it to remove it. A sprite whose path begins at the edge of the picture comes in from outside.' },
      interactions: { one: 'Interaction', all: 'Remove All', say: 'You can define interact areas that play sounds or display bitmaps when they are clicked. Drag an area and its corners into place.' },
      above: { one: 'Area', all: 'Remove All', say: 'Petz will like to watch areas described as "Gazeable". You can hang things like pictures and clocks from areas described as "Hangable".' },
    }[step as 'ledges' | 'holes' | 'below' | 'above' | 'sprites' | 'interactions'], of = this.tool!.lines!, all = this.all(of);
    const list = all.map((_, i) => this.button(`${words.one} ${i + 1}`, () => this.choose(i), { 'aria-pressed': String(i === this.chosen) }));
    return [this.text(words.say), ...(step === 'sprites' || step === 'interactions' ? [this.goFurther] : []),
      h('div.pz-scene-buttons', {}, this.button(`New ${words.one}`, () => this.make(of)), all.length > 1 ? this.button(words.all, async () => {
        if (await ask(this.root, words.all, `All ${all.length} are removed from your playscene.`, 'Remove')) { this.put(of, []); this.choose(-1); this.refill(); }
      }) : null),
      ...(list.length ? [h('div.pz-scene-buttons', { role: 'group', 'aria-label': 'Choose one' }, ...list)] : []),
      ...(all[this.chosen] ? [
        ...(of === 'grounds' ? this.groundControls(this.plan.grounds[this.chosen]!, (with_) => this.put(of, this.plan.grounds.map((q, k) => (k === this.chosen ? { ...q, ...with_ } : q)))) : []),
        ...(of === 'above' ? this.wallControls() : []),
        ...(of === 'passers' ? this.passerControls(this.plan.passers[this.chosen]!) : []),
        ...(of === 'switches' ? this.switchControls(this.plan.switches[this.chosen]!) : []),
        h('div.pz-scene-buttons', {}, this.button(`Delete This ${words.one}`, () => { this.put(of, all.filter((_, k) => k !== this.chosen)); this.choose(-1); this.refill(); })), this.keys()] : []),
    ];
  }
  private keys(): HTMLElement { return h('p.pz-text.pz-scene-keys', {}, 'With a keyboard: the arrow keys move what is chosen, with Shift further; Enter goes from corner to corner.'); }

  private make(of: Lines): void {
    const others = this.all(of).map((q) => q.points), floor = Math.min(...this.plan.horizon.points.map((p) => p[1]));
    if (of === 'passers') { this.change({ passers: [...this.plan.passers, { ...PLAIN_PASSER, ...outlineOf(newPath(others)) }] }); this.choose(others.length); return; }
    const [size, top] = ({ switches: [[100, 100], 100], ledges: [[200, 20], floor + 80], mouseHoles: [[60, 50], Math.max(...this.plan.horizon.points.map((p) => p[1])) + 20], grounds: [[260, 160], floor + 160], above: [[200, 140], 60], horizon: [[1, 1], 0] } as Record<Exclude<Lines, 'passers'>, [Point, number]>)[of];
    const line = outlineOf(placeFor(size, top, others)), { ground, wall } = this.plan;
    this.put(of, [...this.all(of), of === 'grounds' ? { ...PLAIN_GROUND, ...ground, ...line } : of === 'above' ? { ...PLAIN_WALL, ...wall, ...line } : of === 'switches' ? { ...PLAIN_SWITCH, ...line } : line]);
    this.choose(others.length);
  }

  private wallControls(): Node[] {
    const { watched, hangs } = this.plan.above[this.chosen]!, put = (with_: object): void => this.put('above', this.plan.above.map((q, k) => (k === this.chosen ? { ...q, ...with_ } : q)));
    return [this.check('Hangable', hangs !== 0, (on) => put({ hangs: on ? 1 : 0 })), this.check('Gazeable', watched !== 0, (on) => put({ watched: on ? 1 : 0 })), this.text(NOT_ASKED)];
  }
  private groundControls(ground: GroundKind, put: (with_: Partial<GroundKind>) => void): Node[] {
    return [
      this.select('Footprint', FEET, ground.foot, (foot) => put({ foot })), this.select('Hole', HOLES, ground.hole, (hole) => put({ hole })),
      this.slider('Bounciness', ground.bounce, 100, String, (bounce) => put({ bounce })),
      h('fieldset.pz-group', {}, h('legend', {}, 'Contact Sound'), this.text('When toyz and Petz touch the ground. You can select a few sounds: one will be played randomly.'), ...this.soundChoice(ground.sounds, (sounds) => { put({ sounds }); })),
      h('fieldset.pz-group', {}, h('legend', {}, 'Petz and plants'), this.check('Petz enjoy rolling here', ground.rolls !== 0, (on) => put({ rolls: on ? 1 : 0 })), this.check('Plants can grow here', ground.grows !== 0, (on) => put({ grows: on ? 1 : 0 })), this.text(NOT_ASKED)),
    ];
  }
  private wholeGround(): Node[] {
    return [this.text('Describe the overall playscene. In the next step you can assign different descriptions to smaller regions that you define.'), ...this.groundControls(this.plan.ground, (with_) => this.change({ ground: { ...this.plan.ground, ...with_ } }))];
  }

  // ---------------------------------------------------------------- what comes and goes

  private putPasser(with_: Partial<PasserPlan>): void { if (this.moving) clearInterval(this.moving.timer); this.moving = null; this.change({ passers: this.plan.passers.map((q, k) => (k === this.chosen ? { ...q, ...with_ } : q)) }); this.draw(); }
  private putSwitch(with_: Partial<SwitchPlan>): void { this.change({ switches: this.plan.switches.map((q, k) => (k === this.chosen ? { ...q, ...with_ } : q)) }); this.draw(); }

  private loadBitmaps(names: readonly string[], put: (names: string[], frames: readonly Uint8Array[], clear: boolean) => void): Node[] {
    // (the CD's have a ground of one colour around them)
    return [this.file('Load Bitmap...', 'image/*,.bmp,.jpg,.jpeg', async (files) => {
      const inOrder = files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), bytes: Uint8Array[] = [];
      for (const f of inOrder) bytes.push(await f.read(LARGEST_PICTURE));
      const made = await scenePictures(bytes);
      if (typeof made === 'number') { this.say(`"${inOrder[made]!.name}" is not a picture that can be used.`); return; }
      this.say('');
      put(inOrder.map((f, i) => inLetters(f.name) || `${i + 1}.bmp`), made.frames, made.clear || inOrder.every((f) => f.isCds));
      this.refill();
    }, { multiple: true, cd: ['Clouds', 'Icons'] }), this.text(names.length ? names.join(', ') : 'No Bitmap Selected'), this.text('Several bitmaps, chosen at once, follow each other by their names and make an animation.')];
  }
  /** `clear`: as the scene says it. */
  private clearControls(clear: number, put: (clear: number) => void): Node[] {
    const now = clear === NO_CLEAR ? 0 : clear === CLEAR_CORNER ? 1 : SPECIFY, known = clear < 0 ? colourOfClear(clear) : this.needs.palette[clear & 0xff]!;
    const colour = h('input', { type: 'color', onchange: () => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.value.slice(i, i + 2), 16)); put(clearColour(r!, g!, b!)); } });
    colour.value = `#${known.slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('')}`;
    return [this.select('Transparent Color', CLEAR, now, (n) => { put(n === SPECIFY ? clearColour(255, 0, 255) : n === 1 ? CLEAR_CORNER : NO_CLEAR); this.refill(); }),
      ...(now === SPECIFY ? [h('label.pz-field', {}, h('span', {}, 'Specify...'), colour)] : [])];
  }

  private passerControls(q: PasserPlan): Node[] {
    const pause = (n: number): string => (n ? inWords(PAUSES[n]!) : 'None');
    return [
      ...this.loadBitmaps(q.names, (names, frames, clear) => this.putPasser({ names, frames, ...(clear ? { clear: CLEAR_CORNER } : {}) })),
      ...(q.frames.length ? [h('div.pz-scene-buttons', {}, this.button('Start Sprite Now', () => this.startPreview()))] : []),
      this.slider('Travel Speed', q.speed, 100, String, (speed) => this.putPasser({ speed })), this.slider('Offscreen Pause', everyPause(q.pause), PAUSES.length - 1, pause, (n) => this.putPasser({ pause: pauseFor(n) })),
      this.select('Travel Direction', WAYS, q.way, (way) => this.putPasser({ way })), this.slider('Frame Rate', q.pace, 100, String, (pace) => this.putPasser({ pace })),
      this.select('Frame Direction', FRAME_WAYS, q.backAndForth ? 1 : 0, (n) => this.putPasser({ backAndForth: n === 1 })), ...this.clearControls(q.clear, (clear) => this.putPasser({ clear })),
    ];
  }
  private switchControls(q: SwitchPlan): Node[] {
    const { picture } = q, kinds = picture && picture.frames.length < 2 ? SHOWN.slice(0, ONCE) : SHOWN;
    const mover = (words: string, bitmap: boolean): HTMLElement => this.button(words, () => { this.movesBitmap = bitmap; this.refill(); this.draw(); }, { 'aria-pressed': String(this.movesBitmap === bitmap) });
    return [
      h('fieldset.pz-group', {}, h('legend', {}, 'Play Sound'), this.text('You can select a few sounds: one will be played randomly.'), ...this.soundChoice(q.sounds, (sounds) => this.putSwitch({ sounds }))),
      h('fieldset.pz-group', {}, h('legend', {}, 'Show Bitmap'),
        ...this.loadBitmaps(picture?.names ?? [], (names, frames, clear) => {
          // (its place is that of its last bitmap; a new one begins where the area does, others stay around the same middle)
          const { w, h: high } = readOwnPicture(frames[frames.length - 1]!)!, xs = q.points.map((p) => p[0]), ys = q.points.map((p) => p[1]);
          const [left, top] = picture ? [Math.round((picture.rect[0] + picture.rect[2] - w) / 2), Math.round((picture.rect[1] + picture.rect[3] - high) / 2)] : [Math.min(...xs), Math.min(...ys)];
          this.putSwitch({ picture: { rect: [left, top, left + w, top + high], speed: picture?.speed ?? FIRST_SPEED, names, frames }, ...(clear ? { clear: CLEAR_CORNER } : {}), ...(frames.length < 2 && q.kind === ONCE ? { kind: WHILE_CLICKED } : {}) });
          this.movesBitmap = true;
        }),
        ...(picture ? [
          h('div.pz-scene-buttons', { role: 'group', 'aria-label': 'What is dragged' }, mover('Move Interaction', false), mover('Move Bitmap', true)),
          this.select('When it is clicked', kinds, q.kind, (kind) => this.putSwitch({ kind })),
          ...(picture.frames.length > 1 ? [this.slider('Frame Rate', picture.speed, 100, String, (speed) => { const now = this.plan.switches[this.chosen]!; this.putSwitch({ picture: { ...now.picture!, speed } }); })] : []),
          ...this.clearControls(q.clear, (clear) => this.putSwitch({ clear })),
          h('div.pz-scene-buttons', {}, this.button('Remove Bitmap', () => { this.movesBitmap = false; this.putSwitch({ picture: null }); this.refill(); this.draw(); }))] : [])),
    ];
  }

  // ---------------------------------------------------------------- their pictures

  /** What is dragged of the interaction that is chosen. */
  private movesBitmap = false;
  private readonly painted = new WeakMap<Uint8Array, { readonly clear: number; readonly canvas: HTMLCanvasElement | null }>();
  private paint(frame: Uint8Array, clear: number): HTMLCanvasElement | null {
    const known = this.painted.get(frame);
    if (known?.clear === clear) return known.canvas;
    const canvas = painted(frame, clear, this.needs.palette);
    this.painted.set(frame, { clear, canvas });
    return canvas;
  }

  /** The frames of the game while something moves: a sprite on its way, or the bitmaps of an interaction. */
  private moving: { readonly passer: PasserPreview | null; readonly timer: ReturnType<typeof setInterval> } | null = null;
  private stopPreview(): void { if (this.moving) clearInterval(this.moving.timer); this.moving = null; this.drawSprites(); }
  private startPreview(): void {
    this.stopPreview();
    const q = this.plan.passers[this.chosen]!, passer = new PasserPreview(q, this.needs.number(), this.needs.frameMs, [WIDE, HIGH]);
    this.moving = { passer, timer: setInterval(() => {
      const now = passer.next();
      if (now) this.drawSprites(now); else this.stopPreview();
    }, this.needs.frameMs) };
  }
  private count = 0;
  private playBitmaps(): void {
    this.count = 0;
    this.moving = { passer: null, timer: setInterval(() => { this.count++; this.drawSprites(); }, this.needs.frameMs) };
  }

  private drawSprites(now: { readonly picture: number; readonly rect: Rect } | null = null): void {
    const to = this.sprites.getContext('2d')!, { step } = this;
    to.clearRect(0, 0, WIDE, HIGH);
    if (!this.draft || (step !== 'sprites' && step !== 'interactions')) return;
    const put = (frame: Uint8Array | undefined, clear: number, [x, y]: Point, isChosen: boolean): void => {
      const picture = frame && this.paint(frame, clear);
      to.globalAlpha = isChosen ? 1 : 0.5;
      if (picture) to.drawImage(picture, Math.round(x - picture.width / 2), Math.round(y - picture.height / 2));
    };
    const middle = ([left, top, right, bottom]: Rect): Point => [(left + right) / 2, (top + bottom) / 2];
    if (step === 'sprites') this.plan.passers.forEach((q, i) => {
      const isChosen = i === this.chosen, first = corners(q.points)[0];
      if (isChosen && now) put(q.frames[now.picture], q.clear, middle(now.rect), true); else if (first && !(isChosen && this.moving)) put(q.frames[0], q.clear, first, isChosen);
    });
    else {
      const frames = this.plan.switches[this.chosen]?.picture?.frames.length ?? 0;
      if (frames < 2 && this.moving) { clearInterval(this.moving.timer); this.moving = null; }
      if (frames > 1 && !this.moving && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this.playBitmaps();
      this.plan.switches.forEach(({ picture, clear }, i) => {
        if (!picture) return;
        const isChosen = i === this.chosen, n = picture.frames.length, each = Math.max(1, framesBetween(picture.speed));
        put(picture.frames[isChosen && this.moving && n > 1 ? Math.trunc(this.count / each) % n : n - 1], clear, middle(picture.rect), isChosen);
      });
    }
  }

  /** The bitmap of the chosen interaction, when it is under this point. `more`: so near is near enough to one that is small. */
  private bitmapAt([x, y]: Point, more: number): SwitchPlan['picture'] {
    const picture = this.step === 'interactions' ? this.plan.switches[this.chosen]?.picture ?? null : null;
    if (!picture) return null;
    const [left, top, right, bottom] = picture.rect, wide = Math.max(0, more - (right - left) / 2), high = Math.max(0, more - (bottom - top) / 2);
    return x >= left - wide && x < right + wide && y >= top - high && y < bottom + high ? picture : null;
  }
  private moveBitmap(rect: Rect, by: Point): void {
    const { picture } = this.plan.switches[this.chosen]!;
    this.putSwitch({ picture: { ...picture!, rect: moveBox(rect, by) } });
  }

  // ---------------------------------------------------------------- drawing them

  /** So many of the picture's points are one of the page's. */
  private get scale(): number { return WIDE / Math.max(1, this.canvas.getBoundingClientRect().width); }

  private draw(): void {
    const { drawing, tool } = this, { scale } = this;
    drawing.replaceChildren();
    this.drawSprites();
    if (!this.draft || this.step === 'start') return;
    drawing.classList.toggle('active', !!tool?.lines);
    drawing.setAttribute('aria-label', tool?.lines ? `The picture, with what can be moved: ${tool.title}` : 'The picture');
    for (const of of ALL_LINES) if (of !== tool?.lines) for (const { points } of this.all(of)) drawing.append(this.line(points, `other ${of}`));
    if (!tool?.lines) return;
    this.all(tool.lines).forEach(({ points }, i) => { if (i !== this.chosen) drawing.append(this.line(points, tool.lines!), this.number(points, i)); });
    const points = this.all(tool.lines)[this.chosen]?.points;
    if (!points) return;
    drawing.append(this.line(points, `${tool.lines} chosen`));
    if (tool.lines !== 'horizon') drawing.append(this.number(points, this.chosen));
    const picture = tool.lines === 'switches' ? this.plan.switches[this.chosen]!.picture : null;
    if (picture) drawing.append(this.line(boxAt(picture.rect), this.movesBitmap ? 'bitmap moves' : 'bitmap'));
    for (const [cx, cy] of middles(points, tool.kind!)) drawing.append(svg('circle', { cx, cy, r: HANDLE * 0.55 * scale, class: 'middle' }));
    corners(points).forEach(([cx, cy], i) => drawing.append(svg('circle', { cx, cy, r: HANDLE * scale, class: i === this.corner ? 'corner held' : 'corner' })));
  }
  /** (Twice: light on dark, so that it is seen on any picture.) */
  private line(points: Points, look: string): SVGElement {
    const g = svg('g', { class: `line ${look}` }), at = points.map((p) => p.join(',')).join(' ');
    g.append(svg('polyline', { points: at, class: 'under' }), svg('polyline', { points: at, class: 'over' }));
    return g;
  }
  private number(points: Points, i: number): SVGElement {
    const all = corners(points), at = (k: 0 | 1): number => all.reduce((sum, p) => sum + p[k], 0) / Math.max(1, all.length);
    const label = svg('text', { x: at(0), y: at(1), 'font-size': 15 * this.scale, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    label.textContent = String(i + 1);
    return label;
  }

  private bindDrawing(): void {
    const el = this.drawing;
    let drag: { id: number; hold: Hold | null; from: Point; points: Points; bitmap: Rect | null } | null = null;
    const placeOf = (e: PointerEvent): Point => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) * WIDE / r.width, (e.clientY - r.top) * HIGH / r.height]; };
    noFlicks(el, () => !!this.tool?.lines);
    el.addEventListener('pointerdown', (e) => {
      const { tool } = this;
      if (!tool?.lines || drag || e.button !== 0) return;
      e.preventDefault();
      el.focus({ preventScroll: true });
      const from = placeOf(e), shapes = this.all(tool.lines).map((q) => q.points), reach = (e.pointerType === 'mouse' ? REACH.mouse : REACH.touch) * this.scale, hold = holdAt(shapes, this.chosen, from, reach, tool.kind!);
      const bitmap = this.bitmapAt(from, reach), onArea = hold?.shape === this.chosen;
      if (bitmap && (this.movesBitmap || !onArea)) {
        if (!this.movesBitmap) { this.movesBitmap = true; this.refill(); }
        this.corner = -1;
        this.draw();
        drag = { id: e.pointerId, hold: null, from, points: [], bitmap: bitmap.rect };
        el.setPointerCapture(e.pointerId);
        return;
      }
      if (this.movesBitmap && onArea) { this.movesBitmap = false; this.refill(); }
      if (!hold) { if (tool.lines !== 'horizon') this.choose(-1); return; }
      let points = shapes[hold.shape]!;
      let its: Hold = hold;
      if (hold.part === 'middle') { points = addCorner(points, hold.at, from, tool.kind); its = { shape: hold.shape, part: 'corner', at: hold.at + 1 }; this.putPoints(hold.shape, points); }
      this.choose(hold.shape, its.part === 'corner' ? its.at : -1);
      drag = { id: e.pointerId, hold: its, from, points, bitmap: null };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const at = placeOf(e), { hold, from, points, bitmap } = drag, kind = this.tool!.kind!;
      if (bitmap) this.moveBitmap(bitmap, [at[0] - from[0], at[1] - from[1]]);
      if (!hold) return;
      if (hold.part === 'all') this.putPoints(hold.shape, moveAll(points, [at[0] - from[0], at[1] - from[1]], kind));
      else {
        // (from where the corner is, not from where the finger came down beside it)
        const start = corners(points)[hold.at]!;
        this.putPoints(hold.shape, moveCorner(points, hold.at, [start[0] + at[0] - from[0], start[1] + at[1] - from[1]], kind));
      }
    });
    const end = (e: PointerEvent): void => {
      if (!drag || e.pointerId !== drag.id) return;
      const { hold } = drag;
      drag = null;
      if (hold?.part !== 'corner') return;
      const points = this.all(this.tool!.lines!)[hold.shape]!.points, left = dropped(points, hold.at, this.tool!.kind!);
      if (left !== points && left.length < points.length) { this.corner = -1; this.putPoints(hold.shape, left); }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
      const { tool } = this, points = tool?.lines && this.all(tool.lines)[this.chosen]?.points;
      if (!points) return;
      const n = corners(points).length, by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const bitmap = this.movesBitmap ? this.plan.switches[this.chosen]?.picture : null;
      if (bitmap && by) this.moveBitmap(bitmap.rect, by.map((d) => d * (e.shiftKey ? 20 : 2)) as [number, number]);
      else if (bitmap) return;
      else if (e.key === 'Enter') { this.corner = this.corner + 1 >= n ? -1 : this.corner + 1; this.draw(); } else if (by) {
        const [dx, dy] = by.map((d) => d * (e.shiftKey ? 20 : 2)) as [number, number], at = corners(points)[this.corner];
        this.putPoints(this.chosen, at ? moveCorner(points, this.corner, [at[0] + dx, at[1] + dy], tool!.kind!) : moveAll(points, [dx, dy], tool!.kind!));
      } else return;
      e.preventDefault();
    });
  }

  // ---------------------------------------------------------------- sounds

  private playing: string | null = null;
  private quiet(): void { this.playing = null; this.needs.audio.stopListening(); }

  /** Without more: for a sound of the scene. */
  private listenButton(name: string, { sound = () => Promise.resolve(this.plan.sounds.get(name)!), key = name, say = (words: string) => this.say(words) }: { sound?: () => Promise<Uint8Array>; key?: string; say?: (words: string) => void } = {}): HTMLButtonElement {
    const b = this.button('Listen', async () => {
      const again = this.playing === key;
      this.quiet();
      for (const other of this.root.querySelectorAll('[data-sound]')) other.textContent = 'Listen';
      if (again) return;
      if (!this.needs.audio.enabled) { say('The sound is off. Turn it on with the loudspeaker at the top, then listen.'); return; }
      this.playing = key;
      b.textContent = 'Stop';
      const over = (): void => { if (this.playing !== key) return; this.playing = null; b.textContent = 'Listen'; };
      if (!await this.needs.audio.listenTo(sound(), over).catch(() => false) && this.playing === key) { over(); say(`Could not play sound "${name}".`); }
    }, { 'data-sound': key, 'aria-label': `Listen ${name}` });
    if (key === name && !this.plan.sounds.has(name)) b.disabled = true;
    return b;
  }

  /** All that the scene has, those of this list with a tick; and a way to add more, which get one. */
  private soundChoice(chosen: readonly string[], put: (names: readonly string[]) => void): Node[] {
    let now = chosen;
    const rows = soundNames(this.plan).map((name) => h('div.pz-scene-sound', {},
      this.check(this.plan.sounds.has(name) ? name : `${name} (not in the file)`, now.includes(name), (on) => { now = on ? [...now, name] : now.filter((n) => n !== name); put(now); }), this.listenButton(name)));
    return [...(rows.length ? rows : [this.text('NO SOUNDS SELECTED')]), this.addSounds((names) => put([...new Set([...now, ...names])]))];
  }
  private addSounds(added: (names: string[]) => void): HTMLElement {
    return this.file('Add sounds (.wav, .mp3, .ogg, .m4a)', 'audio/*,.wav,.mp3,.ogg,.m4a', async (files) => {
      const names: string[] = [], troubles: string[] = [], why: Record<SoundTrouble, string> = { large: `it is larger than ${LARGEST_SOUND / 1024 / 1024} megabytes.`, long: `it is longer than ${LONGEST_SOUND} seconds.`, unreadable: 'this browser cannot play it.' };
      for (const f of files) {
        const made = await sceneSound(await f.read(LARGEST_SOUND));
        if (typeof made === 'string') { troubles.push(`"${f.name}" was not added: ${why[f.size > LARGEST_SOUND ? 'large' : made]}`); continue; }
        const { plan, name } = withSound(this.plan, f.name, made);
        this.plan = plan;
        names.push(name);
      }
      if (names.length) added(names);
      this.refill();
      this.say(...troubles);
    }, { multiple: true, cd: ['Sounds'] });
  }

  private backgroundSounds(): Node[] {
    const { timed, rates } = this.plan, open = new Set([...this.panel.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => Number(d.dataset.group)));
    const all = soundNames(this.plan);
    return [
      this.text('These are sounds that periodically play in your new playscene. You can define up to four groups of sounds. If "Play Environment Sounds" in General Options is turned off, these sounds won\'t play.'),
      ...timed.map((names, i) => {
        const title = h('summary'), entitle = (): void => { const n = this.plan.timed[i]!.length; title.textContent = `Group ${i + 1}: ${n ? `${n} ${n === 1 ? 'sound' : 'sounds'}, once every ${inWords(RATES[everyRate(this.plan.rates[i]!)]!)}` : 'None'}`; };
        entitle();
        return h('details.pz-group', { 'data-group': i, open: open.has(i) || (!open.size && i === 0) }, title,
          this.slider('Once Every:', everyRate(rates[i]!), RATES.length - 1, (n) => inWords(RATES[n]!), (n) => { this.change({ rates: this.plan.rates.map((r, k) => (k === i ? rateFor(n) : r)) }); entitle(); }),
          ...this.soundChoice(names, (chosen) => { this.change({ timed: this.plan.timed.map((q, k) => (k === i ? chosen : q)) }); entitle(); }));
      }),
      ...(all.length ? [h('h3', {}, 'Sounds in this playscene'), h('ul.pz-tunes', {}, ...all.map((name) => h('li', {}, h('span.pz-tune', {}, name), this.listenButton(name), this.button('Remove', async () => {
        if (await ask(this.root, 'Remove', `"${name}" is removed from your playscene, wherever it is used in it.`, 'Remove')) { this.quiet(); this.plan = withoutSound(this.plan, name); this.refill(); }
      }, { 'aria-label': `Remove ${name}` }))))] : []),
    ];
  }

  // ---------------------------------------------------------------- the rest

  private icon(): Node[] {
    const { icon, iconFile } = this.plan, picture = icon && readIcon(icon), put = (bytes: Uint8Array | null, name: string, why: string): void => {
      if (!bytes) { this.say(why); return; }
      this.change({ icon: bytes, iconFile: inLetters(name) });
      this.say('');
      this.refill();
    };
    const shown = h('canvas.pz-scene-icon', { width: picture?.w ?? 32, height: picture?.h ?? 32, role: 'img', 'aria-label': 'Icon' });
    if (picture) {
      const to = new ImageData(picture.w, picture.h);
      picture.img.forEach((c, i) => to.data.set([...this.needs.palette[c]!.slice(0, 3), 255], 4 * i));
      shown.getContext('2d')!.putImageData(to, 0, 0);
    }
    return [
      this.text('Choose an Icon for your playscene. It is for the original Petz 4, which shows it with the playscene: the Go To menu here has no icons.'),
      this.file('Browse...', 'image/*,.bmp,.jpg,.jpeg', async ([f]) => put(await f!.read(LARGEST_PICTURE).then(sceneIcon), f!.name, `"${f!.name}" is not a picture that can be used.`), { cd: ['Icons', 'Clouds'] }),
      picture ? shown : this.text('No Icon Selected'), ...(icon && iconFile ? [this.text(iconFile)] : []),
      h('div.pz-scene-buttons', {}, this.button('Copy From Background', () => put(iconOfCanvas(this.canvas), this.plan.background, 'That did not work.')), icon ? this.button('Remove', () => { this.change({ icon: null, iconFile: '' }); this.refill(); }) : null)];
  }

  private about(): Node[] {
    const maker = h('input', { type: 'text', maxlength: 60, autocomplete: 'off', spellcheck: 'false', oninput: () => this.change({ maker: maker.value }) }), about = h('textarea', { rows: 6, oninput: () => this.change({ about: about.value.replace(/\r?\n/g, '\r\n') }) });
    maker.value = this.plan.maker;
    about.value = this.plan.about.replace(/\r\n?/g, '\n');
    return [this.text('You created it. Now describe it. Both can be read in the playscene, under Help, About Area.'), h('label.pz-field', {}, h('span', {}, 'Your Name:'), maker), h('label.pz-field', {}, h('span', {}, 'About your playscene:'), about)];
  }

  private saving(): Node[] {
    const { draft } = this, name = h('input', { type: 'text', maxlength: 60, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    name.value = draft!.name;
    name.addEventListener('input', () => { draft!.name = legalName(name.value); this.needs.changed(draft!); });
    const written = (): { name: string; bytes: Uint8Array } | null => {
      if (!draft!.name) { this.say('You must give your playscene a name before you can save it'); name.focus(); return null; }
      if (this.plan.title !== draft!.name) this.change({ title: draft!.name });
      return { name: draft!.name, bytes: writeScene(this.plan) };
    };
    return [
      this.text('Give your playscene a name, and save it. It is in the Go To menu then, under Custom Scenes, where you can try it out; to change it, come back here.'),
      h('label.pz-field', {}, h('span', {}, 'Playscene Name:'), name),
      ...(this.plan.picture ? [] : [this.text('(It has no background yet.)')]),
      h('div.pz-scene-buttons', {}, h('button.pz-button.primary', { type: 'button', onclick: () => { this.save = written(); if (this.save) this.shown.close(SAVE); } }, 'Save')),
      this.text('As a file you can keep it, or give it to others, also to those who have the original Petz 4. The pictures and sounds are in it.'),
      this.select('For friends who have Petz version', Object.keys(SCENE_VERSIONS), Object.values<number>(SCENE_VERSIONS).indexOf(this.plan.version), (n) => this.change({ version: Object.values(SCENE_VERSIONS)[n]! })),
      this.text('Petz 4.0, as it is on the CD, and the later Petz 4.2 each open only their own playscenes. Most who play it today have 4.2. Here both can be opened.'),
      h('div.pz-scene-buttons', {}, this.button('Save as a File', () => {
        const file = written();
        if (!file) return;
        this.needs.download(`${file.name}.env`, file.bytes);
        draft!.kept = this.plan;
        this.needs.changed(draft!);
        this.say(`"${file.name}.env" goes where this browser puts its downloads.`);
      })),
    ];
  }
}
