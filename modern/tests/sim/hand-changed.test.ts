// Pets whose looks somebody changed by hand, with a tool of the players: what real files have and those of the faithful version do not.
import { beforeAll, describe, expect, test } from 'vitest';
import { MEM_LNZ } from '@port/lnz.js';
import * as PortFile from '@port/petfile.js';
import * as PortMath from '@port/petmath.js';
import * as PortPet from '@port/pet.js';
import * as PortPaint from '@port/paint.js';
import * as PortRender from '@port/render.js';
import { Rng } from '@/core/random';
import { nodeData } from '@play/node-data';
import { loadPaint } from '@/sim/draw/paint';
import { PetDrawer } from '@/sim/draw/pet-drawer';
import { StagePicture } from '@/sim/draw/picture';
import { Outlines } from '@/sim/draw/outlines';
import { BreedLibrary } from '@/sim/family/breed-library';
import { newbornLnz } from '@/sim/family/kit-names';
import { latin1, text } from '@/sim/files/bytes';
import { converted } from '@/sim/files/from-original';
import { readPetFile, type PetFile } from '@/sim/files/pet-file';
import { copyForOriginal } from '@/sim/files/to-original';
import { labelBytes, readLabels } from '@/sim/clothes/labels';
import { readyFor } from '../helpers/every-body';
import { dataFile } from '../helpers/files';
import { haveData } from '../helpers/port';
import { PortHousehold } from '../helpers/port-household';

const io = { fetchBuf: async (p: string) => dataFile(p), fetchJson: async (p: string) => JSON.parse(new TextDecoder().decode(dataFile(p))) };
const LIDS = 18, SAVED_LIDS = 95, SKI = { type: 2, dll: '\\Resource\\Clothes\\Made Up Pants.clo', clz: '\\Art\\Sprites\\Toyz\\Clot_MadeUp\\Clot_MadeUp.clz' };

/** Places in the list of colours where a player's Windows had its own, and that the portrait does not use. */
const OWN_TO_WINDOWS = [8, 9, 230, 243, 255];

/** Its description, covered with small spots that go around with the balls, and with pads under the paws that keep to their place (the last number: 0 and 1); a texture twice, and a kind of fur for the lids. */
function byHand(description: string): string {
  const r = new Rng(9), feet = [9, 10, 11, 12, 13, 20, 21, 22, 33, 34, 35, 36, 37, 44, 45, 46], spots: string[] = [];
  for (let ball = 0; ball < 60; ball++) {
    if (feet.includes(ball)) spots.push(`${ball} 62 0 0.957826 0.287348 39 -1 0 -1 -1 -1 1`);
    for (let i = 0; i < 20; i++) spots.push(`${ball} ${10 + r.int(5)} ${[0, 0, 0].map(() => (r.float() * 2 - 1).toFixed(6)).join(' ')} ${r.pick([33, 70, 6])} -1 0 -1 -1 0 0`);
  }
  const sections = description.split(/\n(?=\[)/).filter((s) => !s.startsWith('[Paint Ballz]') && !s.startsWith('[256 Eyelid'));
  const [first] = /\\\S+\.bmp.*/.exec(sections[0]!)!;
  sections[0] += `\n${first}`;
  return `${[...sections, `[256 Eyelid Color]\n${LIDS} 2`, `[Paint Ballz]\n${spots.join('\n')}`].join('\n').replace(/\n+/g, '\n')}\n`;
}

describe.skipIf(!haveData)('a pet that was changed by hand', () => {
  let library: BreedLibrary, pal: any, file: Uint8Array, was: any, pet: PetFile;
  beforeAll(async () => {
    library = await BreedLibrary.load(io);
    const h = await PortHousehold.start();
    pal = h.pal;
    const [rex] = await h.adopt(['Dogz/Great_Dane', 'Dogz/Mutt'], ['Rex', 'Ada']);
    was = PortFile.readPet(h.file(rex));
    const { lnz, pod } = was.petzinfo, own = library.own({ module: 'Dogz/Great_Dane', number: pod.f4c })!;
    expect(own).toHaveLength(2);
    const { writeLooks } = await import('@/sim/looks/write-looks');
    [lnz.linez_1e274, lnz.linez_3c4e8] = own.map((looks) => latin1(byHand(writeLooks(looks))));
    // the colours were saved before the change: nothing is painted, the lids are as they were
    Object.assign(pod.colors, { b0: 1, b1: 0, u4: SAVED_LIDS, bytes_008: new Uint8Array(0x200), words_208: new Array(15).fill(0xffffffff) });
    // somebody's own garment, which is in no game
    lnz.clothing_specs = labelBytes([SKI]);
    // and that player's Windows had other colours in the places that are its own
    const portrait = was.thumbs[0] as Uint8Array;
    for (const c of OWN_TO_WINDOWS) portrait.set([1, 2, 3], 40 + 4 * c);
    was.loadinfo.pad306.set([0xf5, 0x77]);
    file = PortFile.writePet(PortFile.seal(was));
    pet = readPetFile(converted(file, library, pal), library, pal);
  }, 120_000);

  test('keeps all that was changed, whatever its number says of its breed', () => {
    const { lnz } = was.petzinfo, { looks, clothes, pod } = pet.petzinfo;
    expect(looks).toMatchObject({ number: was.petzinfo.pod.f4c, described: { grown: text(lnz.linez_1e274), young: text(lnz.linez_3c4e8) } });
    expect(text(lnz.linez_1e274).match(/^\d+ \d+ .* [01]$/gm)!.length).toBeGreaterThan(1200);
    expect(clothes).toEqual([SKI]);
    expect(pod.colors).toMatchObject({ isThere: 1, lids: SAVED_LIDS });
  });

  test('goes out as it came in, but for what nobody sees', () => {
    const { bytes } = copyForOriginal(pet, 'Rex', library, pal), now = PortFile.readPet(bytes);
    expect(PortFile.checkChecksums(now)).toEqual([true, true]);
    expect(readLabels(now.petzinfo.lnz.clothing_specs)).toEqual([SKI]);
    // the colours of balls that are not painted, two bytes between two fields, and Windows' own colours in the portrait's list, of which it uses none
    expect([...new Set(now.thumbs[0].subarray(1064, 1064 + 108 * 80))].filter((c) => OWN_TO_WINDOWS.includes(c as number))).toEqual([]);
    for (const p of [was, now]) { p.petzinfo.pod.colors.words_244.fill(0); p.loadinfo.pad306.fill(0); p.thumbs[0].fill(0, 40, 1064); p.loadinfo.name.fill(0, 4); }
    expect(Buffer.compare(PortFile.writePet(PortFile.seal(was)), PortFile.writePet(PortFile.seal(now)))).toBe(0);
  });

  test('is drawn as the faithful version draws it, from all sides, with the lids that were saved', async () => {
    const [manifest, palette, exeTables] = await Promise.all(['manifest.json', 'palette.json', 'exe_tables.json'].map((f) => nodeData().fetchJson(f)));
    const all: any = { ...nodeData(), manifest, palette, exeTables }, grown = pet.petzinfo.looks.described!.grown, W = 420, H = 320;
    MEM_LNZ.set('BYHAND.LNZ', grown);
    const ours = await PetDrawer.create(all, newbornLnz('Dogz/Great_Dane', grown)!, { seed: 1 }), port = await PortPet.PetDrawer.create(all, 'Dogz/Great_Dane/LNZ/BYHAND.lnz', { seed: 1 });
    for (const [pd, Tables] of [[ours, Outlines], [port, PortRender.CircleTables]] as [any, any][]) { pd.rng = new (PortMath as any).MsvcRand(1); pd.tables = new Tables(pd.rng); }
    loadPaint(ours, pet.petzinfo.pod.colors);
    PortPaint.loadChangedColors(port, was.petzinfo.pod.colors);
    expect([ours.L.eyelidColor, port.L.eyelidColor]).toEqual([[SAVED_LIDS, LIDS, 2], [SAVED_LIDS, LIDS, 2]]);
    const r = new Rng(3), wrong: string[] = [];
    for (let n = 0; n < 16; n++) {
      const frame = r.int(5000), rot = r.int(256), tilt = n % 2 ? r.int(80) - 40 : 0, shown: Uint8Array[] = [];
      for (const [pd, Stage] of [[ours, StagePicture], [port, PortRender.StagePort]] as [any, any][]) {
        const st = pd.defaultState(frame, { rot, tilt }), stage = new Stage(W, H, [640, 480]), image = new Uint8Array(W * H).fill(246);
        await readyFor(pd.xb, st);
        stage.load(image);
        pd.drawInto(stage, st, [100, 60], { lid0: 50, lid1: 30 }, 0);
        stage.store(image);
        shown.push(image);
      }
      expect(shown[0]!.filter((c) => c !== 246).length).toBeGreaterThan(2000);
      if (Buffer.compare(shown[0]!, shown[1]!)) wrong.push(`${frame}, ${rot}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});
