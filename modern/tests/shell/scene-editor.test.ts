// The Playscene Editor's page, in a made-up one: what its tools do to the scene.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATTIC, bmp, disc, MEADOW, wav, writeScene as madeUp } from '@play/made-up-scenes';
import { nodeData } from '@play/node-data';
import { draftFile, readDraft } from '@/shell/kept-draft';
import { editorFiles, helpText, tipTexts, type EditorFiles } from '@/shell/editor-files';
import { showSceneEditor, type EditorEnd, type EditorNeeds } from '@/shell/scene-editor';
import type { Draft, StepName } from '@/shell/scene-steps';
import { lengthOfWav } from '@/platform/scene-media';
import { readScene, SCENE_VERSIONS } from '@/sim/files/scene-file';
import { readOwnPicture } from '@/sim/rooms/own-pictures';
import { gameColours, loadOurPicture } from '@/sim/toys/pictures';
import { madeUpPage, type PageElement } from '../helpers/page';
import { haveData } from '../helpers/port';

interface Chosen { readonly name: string; readonly size: number; readonly bytes: Uint8Array }
const chosen = (name: string, bytes: Uint8Array): Chosen => ({ name, size: bytes.length, bytes });
const waitFor = async (is: () => boolean): Promise<void> => { for (let i = 0; i < 200 && !is(); i++) await new Promise((r) => setTimeout(r, 5)); if (!is()) throw new Error('it never came'); };

describe.skipIf(!haveData)('the Playscene Editor', () => {
  let root: PageElement, end: Promise<EditorEnd>, last: Draft | null, saved: Map<string, Uint8Array>;
  beforeAll(() => loadOurPicture(nodeData() as never));
  beforeEach(() => { const page = madeUpPage(); root = page.root; for (const [k, v] of Object.entries(page.globals)) vi.stubGlobal(k, v); last = null; saved = new Map(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const open = (before: Draft | null = null, own: EditorNeeds['own'] = [], files: EditorFiles = editorFiles({}, () => Promise.reject(new Error('none')))): void => {
    end = showSceneEditor(root as never, {
      palette: gameColours().palette, audio: { stopListening() {}, enabled: true } as never, decode: async () => null, own, number: () => 77, maker: 'Ann', frameMs: 1, files,
      changed: (d) => { last = d; }, readFile: async (f) => (f as unknown as Chosen).bytes, download: (name, bytes) => { saved.set(name, bytes); },
    }, before);
  };
  const top = (): PageElement => root.querySelectorAll('dialog').at(-1)!;
  const press = async (words: string): Promise<void> => {
    const b = top().querySelectorAll('button').find((q) => q.textContent === words && !q.hidden);
    if (!b) throw new Error(`no button "${words}": ${top().querySelectorAll('button').map((q) => q.textContent).join(', ')}`);
    await b.fire('click');
  };
  const field = (words: string, tag = 'input'): PageElement => top().querySelectorAll('label').find((q) => q.textContent.startsWith(words))!.querySelector(tag)!;
  const set = async (words: string, value: string, tag = 'input', type = 'input'): Promise<void> => { const f = field(words, tag); f.value = value; await f.fire(type); };
  const pick = async (words: string, ...files: Chosen[]): Promise<void> => { const f = field(words); f.files = files; await f.fire('change'); };
  const step = async (name: StepName): Promise<void> => { const s = top().querySelector('select')!; s.value = name; await s.fire('change'); };
  const drag = async (from: [number, number], to: [number, number]): Promise<void> => {
    const at = ([clientX, clientY]: [number, number]): object => ({ clientX, clientY, pointerId: 1, pointerType: 'mouse', button: 0 }), lines = root.querySelector('svg')!;
    await lines.fire('pointerdown', at(from)); await lines.fire('pointermove', at(to)); await lines.fire('pointerup', at(to));
  };
  const plan = () => last!.plan;

  it('makes a scene from nothing to a file that can be read', async () => {
    open();
    await press('Create New Playscene');
    await pick('Browse...', chosen('hill.bmp', bmp(1024, 768, (_, y) => (y > 300 ? 1 : 2))));
    await step('horizon');
    await drag([400, 256], [400, 300]);
    await step('ledges');
    await press('New Ledge');
    await step('below');
    await press('New Area');
    await set('Footprint', '3', 'select', 'change');
    await step('sounds');
    await pick('Add sounds', chosen('birds.wav', wav(800)));
    await step('about');
    await set('About your playscene:', 'A hill.\nCome in!', 'textarea');
    await step('save');
    await press('Save');
    expect(top().textContent).toContain('You must give your playscene a name');
    await set('Playscene Name:', 'My Hill');
    await press('Save');
    const { save } = await end, read = readScene(save!.bytes);
    expect([save!.name, read.title, read.number, read.maker, read.about, read.background]).toEqual(['My Hill', 'My Hill', 77, 'Ann', 'A hill.\r\nCome in!', 'hill.bmp']);
    expect([read.horizon.points, read.ledges.length, read.grounds.map((q) => q.foot), read.timed[0], [...read.sounds.keys()]]).toEqual([[[0, 300], [1024, 300]], 1, [3], ['birds.wav'], ['birds.wav']]);
  });

  it('sends a sprite along a path', async () => {
    open();
    await press('Create New Playscene');
    await step('sprites');
    await press('New Path');
    await press('New Path');
    expect(plan().passers.map((q) => [q.points, q.speed, q.pause, q.pace, q.way, q.clear])).toEqual([[[[0, 75], [1024, 75]], 50, 14, 50, 0, -1], [[[0, 115], [1024, 115]], 50, 14, 50, 0, -1]]);
    await drag([512, 115], [500, 200]);
    await pick('Load Bitmap...', chosen('bird 10.bmp', disc(30, 20, 4)), chosen('bird 9.bmp', disc(30, 20, 3)));
    await set('Travel Direction', '2', 'select', 'change');
    await set('Frame Direction', '1', 'select', 'change');
    await set('Offscreen Pause', '0');
    await set('Transparent Color', '1', 'select', 'change');
    expect(plan().passers[1]).toMatchObject({ points: [[0, 115], [500, 200], [1024, 115]], names: ['bird 9.bmp', 'bird 10.bmp'], frames: [disc(30, 20, 3), disc(30, 20, 4)], way: 2, backAndForth: true, pause: 0, clear: -2 });
    await press('Start Sprite Now');
    await new Promise((r) => setTimeout(r, 20));
    await press('Delete This Path');
    expect(plan().passers).toHaveLength(1);
    await press('Close');
    await end;
  });

  it('makes an area that plays a sound and shows a bitmap', async () => {
    open();
    await press('Create New Playscene');
    await step('interactions');
    await press('New Interaction');
    expect(plan().switches).toEqual([{ points: [[80, 100], [180, 100], [180, 200], [80, 200], [80, 100]], after: 0, clear: -1, sounds: [], kind: 0, picture: null }]);
    await pick('Add sounds', chosen('ping.wav', wav(800)));
    await pick('Load Bitmap...', chosen('a.bmp', disc(40, 40, 3)), chosen('b.bmp', disc(60, 50, 4)));
    expect(plan().switches[0]).toMatchObject({ sounds: ['ping.wav'], picture: { rect: [80, 100, 140, 150], speed: 50, names: ['a.bmp', 'b.bmp'] } });
    await set('When it is clicked', '2', 'select', 'change');
    // the bitmap is dragged by itself, then the area
    await drag([110, 125], [310, 325]);
    expect([plan().switches[0]!.picture!.rect, plan().switches[0]!.points[0]]).toEqual([[280, 300, 340, 350], [80, 100]]);
    await drag([150, 170], [160, 190]);
    expect([plan().switches[0]!.picture!.rect, plan().switches[0]!.points[0]]).toEqual([[280, 300, 340, 350], [90, 120]]);
    // one bitmap cannot be played
    await pick('Load Bitmap...', chosen('c.bmp', disc(20, 20, 3)));
    expect(plan().switches[0]).toMatchObject({ kind: 1, picture: { rect: [300, 315, 320, 335], names: ['c.bmp'] } });
    await set('Transparent Color', '2', 'select', 'change');
    await set('Specify...', '#ffffff', 'input', 'change');
    expect(plan().switches[0]!.clear).toBe(0xfffffffd | 0);
    await press('Remove Bitmap');
    expect(plan().switches[0]!.picture).toBeNull();
    await press('Close');
    await end;
  });

  it('opens a scene, changes nothing by looking at it, and gives it back byte for byte', async () => {
    const bytes = madeUp({ ...MEADOW, full: true });
    open(null, [{ name: 'Meadow', bytes, isHere: false }]);
    await press('Change');
    for (let i = 0; i < 12; i++) {
      const items = top().querySelectorAll('button').filter((b) => b.attrs.has('aria-pressed'));
      for (const b of items) await b.fire('click');
      await press('Next');
    }
    expect(last!.step).toBe('save');
    await set('Playscene Name:', plan().title);
    await press('Save as a File');
    await press('Close');
    await end;
    expect([...saved.values()].map((b) => b.length === bytes.length && b.every((x, i) => x === bytes[i]))).toEqual([true]);
  });

  it('opens one of Petz 4.2, says nothing of its maker\'s folders, and writes it for either release', async () => {
    open(null, [{ name: 'Attic', bytes: madeUp(ATTIC), isHere: false }]);
    await press('Change');
    expect(top().textContent).toContain('attic.bmp');
    for (let i = 0; i < 12; i++) { expect(top().textContent).not.toMatch(/Users|Desktop|not in the file/); await press('Next'); }
    await set('Playscene Name:', 'Attic');
    const written = async (): Promise<ReturnType<typeof readScene>> => { await press('Save as a File'); const file = saved.get('Attic.env')!; expect(new TextDecoder('latin1').decode(file)).not.toMatch(/Users|Desktop/); return readScene(file); };
    expect(await written()).toMatchObject({ version: SCENE_VERSIONS['4.2'], background: 'attic.bmp', horizon: { points: ATTIC.horizon }, timed: ATTIC.timed });
    await set('For friends who have', '1', 'select', 'change');
    expect((await written()).version).toBe(SCENE_VERSIONS['4.0']);
    await press('Close');
    await end;
  });

  it('goes on with the draft that was kept, and does not give it up unasked', async () => {
    open();
    await press('Create New Playscene');
    await step('horizon');
    await drag([400, 256], [400, 300]);
    await press('Close');
    const { draft } = await end, again = readDraft(draftFile(draft!))!;
    expect(again).toEqual({ ...draft, kept: null });
    expect(readDraft(draftFile({ ...draft!, kept: draft!.plan }))!.kept).not.toBeNull();
    expect([readDraft(new Uint8Array(3)), readDraft(draftFile(draft!).slice(0, 200))]).toEqual([null, null]);
    open(again);
    void press('Create New Playscene');
    await waitFor(() => top().textContent.includes('Playscene NOT Saved'));
    await press('Keep');
    await press('Go on with your playscene');
    expect(top().querySelector('h2')!.textContent).toBe('Define Horizon');
    await press('Close');
    expect((await end).draft!.plan.horizon.points).toEqual([[0, 300], [1024, 300]]);
  });

  describe('with what came on the CD', () => {
    const CD: Record<string, Uint8Array> = {
      'Playscene_Editor/Backgrounds/Garden.bmp': bmp(1024, 768, () => 2),
      'Playscene_Editor/Clouds/cloud10.bmp': disc(40, 20, 3), 'Playscene_Editor/Clouds/cloud2.bmp': disc(40, 20, 4), 'Playscene_Editor/Icons/owl.bmp': disc(16, 16, 5),
      'Playscene_Editor/Sounds/Rain.WAV': wav(900), 'Playscene_Editor/Sounds/Hoot.wav': wav(700),
      'Area/Editor/TXT/ABOUT_EDITOR.txt': new TextEncoder().encode('Welcome to it! \r\n\r\nUse the wizard (the grey\r\ndialog box). Take\r\npictures.'), 'Area/Editor/TXT/BEVENT_EDITOR.txt': new TextEncoder().encode('Begin here.  \tX\t0\r\nChoose "Advanced Options"\tX\t0\r\nGo on! \tX\t0\r\n'),
    };
    const manifest: Record<string, string[]> = {};
    for (const path of Object.keys(CD)) (manifest[path.slice(0, path.lastIndexOf('/'))] ??= []).push(path.slice(path.lastIndexOf('/') + 1));
    let asked: string[], fails = false;
    const cd = (): EditorFiles => editorFiles(manifest, async (path) => { asked.push(path); if (fails) throw new Error('offline'); return CD[path]!.slice().buffer; });
    beforeEach(() => { asked = []; fails = false; });
    const FROM = 'From the Petz 4 CD...';
    const settled = (): Promise<void> => new Promise((done) => { setTimeout(done, 20); });
    /** (What the button does ends when a choice has been made.) */
    const choose = async (names: string[], within = 0): Promise<void> => {
      const done = top().querySelectorAll('button').filter((b) => b.textContent === FROM)[within]!.fire('click');
      await settled();
      const dialog = top();
      for (const name of names) {
        const file = dialog.querySelectorAll('button').find((b) => b.classes.has('pz-cd-file') && b.textContent === name);
        if (file) { await file.fire('click'); continue; }
        const tick = dialog.querySelectorAll('label').find((l) => l.textContent === name)!.querySelector('input')!;
        tick.checked = true;
        await tick.fire('change');
      }
      if (dialog.open) await press('OK');
      await done;
      await settled();
    };

    it('offers it where a file is chosen, and asks for nothing before', async () => {
      open(null, [], cd());
      await settled();
      expect(top().textContent).toContain('Welcome to it!\n\nTake pictures.Begin here.');
      expect(top().textContent).not.toContain('grey');
      await press('Create New Playscene');
      expect(asked.filter((path) => path.startsWith('Playscene_Editor'))).toEqual([]);
      await choose(['Garden.bmp']);
      expect([plan().background, plan().picture, plan().layout]).toEqual(['Garden.bmp', CD['Playscene_Editor/Backgrounds/Garden.bmp'], 2]);
      expect(asked.filter((path) => path.startsWith('Playscene_Editor'))).toEqual(['Playscene_Editor/Backgrounds/Garden.bmp']);
      await step('sprites');
      expect(top().textContent).toContain('Go on!');
      await press('New Path');
      await choose(['cloud10.bmp', 'cloud2.bmp']);
      expect(plan().passers[0]).toMatchObject({ names: ['cloud2.bmp', 'cloud10.bmp'], frames: [disc(40, 20, 4), disc(40, 20, 3)], clear: -2 });
      await step('interactions');
      await press('New Interaction');
      await choose(['Rain.WAV', 'Hoot.wav']);
      await choose(['owl.bmp'], 1);
      expect(plan().switches[0]).toMatchObject({ sounds: ['Hoot.wav', 'Rain.wav'], clear: -2, picture: { names: ['owl.bmp'], rect: [80, 100, 96, 116] } });
      // the same sound somewhere else is not in the file twice
      await step('sounds');
      await choose(['Rain.WAV']);
      expect([plan().timed[0], [...plan().sounds.keys()]]).toEqual([['Rain.wav'], ['Hoot.wav', 'Rain.wav']]);
      await step('icon');
      await choose(['owl.bmp']);
      expect([plan().iconFile, plan().icon]).toEqual(['owl.bmp', disc(16, 16, 5).slice(14)]);
      await press('Close');
      await end;
    });

    it('changes nothing when nothing is chosen, and tries again what did not come', async () => {
      open(null, [], cd());
      await press('Create New Playscene');
      const before = plan();
      fails = true;
      const done = top().querySelectorAll('button').find((b) => b.textContent === FROM)!.fire('click');
      await settled();
      expect(top().textContent).toContain('Not all of the pictures could be loaded.');
      await press('Cancel');
      await done;
      expect(plan()).toBe(before);
      fails = false;
      await choose(['Garden.bmp']);
      expect(plan().background).toBe('Garden.bmp');
      await press('Close');
      await end;
    });

    it('has no such list without the folder', async () => {
      open();
      await press('Create New Playscene');
      expect(top().textContent).not.toContain('CD');
      await press('Close');
      await end;
    });

    it('reads all that the data has', async () => {
      const data = nodeData(), real = editorFiles(await data.fetchJson('manifest.json'), (path) => data.fetchBuf(path));
      const pictures = (['Backgrounds', 'Clouds', 'Icons'] as const).flatMap((f) => real.list(f)), sounds = real.list('Sounds');
      if (!pictures.length) return;
      expect([pictures.length, sounds.length]).toEqual([15, 42]);
      for (const f of pictures) expect(readOwnPicture(await real.load(f)), f.name).not.toBeNull();
      for (const f of sounds) expect(lengthOfWav(await real.load(f)), f.name).toBeGreaterThan(0);
      const { help, tips } = await real.texts();
      expect([help.split('\n\n').length, tips.length]).toEqual([2, 2]);
      expect(help + tips.join()).not.toMatch(/dialog|advanced/i);
    });
    it('takes texts apart', () => { expect([helpText(''), tipTexts('')]).toEqual(['', []]); });
  });
});
