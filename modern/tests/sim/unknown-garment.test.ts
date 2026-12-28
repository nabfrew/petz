// Garments that players made, and that the game does not have (CH-36): a pet that came in with one keeps it, unseen.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import * as PortFile from '@port/petfile.js';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { putOnNearest } from '@/sim/clothes/dressing';
import { labelBytes, readLabels } from '@/sim/clothes/labels';
import { Outfit, type Label } from '@/sim/clothes/outfit';
import { kitOf, loadGarment } from '@/sim/clothes/wardrobe';
import { readOriginal } from '@/sim/files/from-original';
import { readPetFile } from '@/sim/files/pet-file';
import { dressForTest } from '../helpers/clothes';
import { haveData } from '../helpers/port';
import { PortHousehold } from '../helpers/port-household';
import { startSession, type TestSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

const COPY = 25000, IMPORT = 20039, PLAYER = 189;
const HAT = 'Bowler Hat', SWEATER = 'Argyle Sweater', PANTS = 'Plaid Pants';
const madeUp = (type: number): Label => ({ type, dll: '\\Resource\\Clothes\\Made Up Pants.clo', clz: '\\Art\\Sprites\\Toyz\\Clot_MadeUp\\Clot_MadeUp.clz' });
const namesOf = (labels: readonly Label[]): string[] => labels.map(({ dll }) => dll.replace(/^.*\\|\.clo$/g, '').replaceAll('_', ' '));

/** Answers all that is asked until nothing is -> what was told, and the file that was given. */
async function through({ s, ob }: TestSession, command: number, files: Record<string, Uint8Array> = {}): Promise<{ told: string[]; bytes: Uint8Array | null }> {
  const told: string[] = [];
  let bytes: Uint8Array | null = null;
  expect(s.command(command)).toBe(true);
  while (ob.ui) {
    const { ui } = ob;
    if (ui.kind === 'message') told.push(ui.text);
    if (ui.kind === 'save') bytes = ui.bytes;
    s.answer(ui.kind === 'files' ? Object.entries(files).map(([name, b]) => ({ name, bytes: b })) : ui.kind === 'wait' ? await ui.until : ui.id === PLAYER ? 'Player' : true);
  }
  return { told, bytes };
}
function comesOut(t: TestSession, name: string): any {
  const e = t.ob.adopted.find((one: any) => one.name === name);
  t.ob.goToAreaByName('Family Room');
  t.until(() => t.s.area === 'Family Room');
  t.ob.case.pick = 0;
  t.ob.command(e.id);
  t.until(() => !!e.brain);
  t.frames(200);
  return e.brain.pet;
}

describe.skipIf(!haveData)('a garment that the game does not have', () => {
  let tom: Uint8Array, mother: Uint8Array, unknown: Label;
  beforeAll(async () => {
    const h = await PortHousehold.start(), files = await h.everyKind();
    await loadGarment(h.ob.io, PANTS);
    unknown = madeUp(kitOf(PANTS)!.for(1)[0]!.type);
    const wearing = (file: Uint8Array, change: (p: any) => void): Uint8Array => { const pet = PortFile.readPet(file); change(pet.petzinfo); return PortFile.writePet(PortFile.seal(pet)); };
    tom = wearing(files.dressed!, ({ lnz }) => { lnz.clothing_specs = labelBytes([...readLabels(lnz.clothing_specs), unknown]); });
    mother = wearing(files.mother!, (p) => { p.dependent_pet.lnz.clothing_specs = labelBytes([unknown]); });
  }, 180_000);

  test('is kept, unseen, whatever else it puts on and off, and is in the copy where it was; the player hears of it once', async () => {
    const t = await startSession({ fixes: APP_FIXES }), { ob, s } = t, was = readLabels(PortFile.readPet(tom).petzinfo.lnz.clothing_specs);
    expect(namesOf(was)).toEqual(expect.arrayContaining([HAT, SWEATER, 'Made Up Pants']));
    const saved = (): Label[] => { s.checkpoint(); return readPetFile(t.files.pets.get('Tom.pet')!, ob.geneticsLib, ob.pal).petzinfo.clothes; };
    const { told } = await through(t, IMPORT, { 'Tom.pet': tom });
    expect(told).toEqual(['Tom also wears "Made Up Pants", which this game does not have: you will not see it, but Tom keeps it until you put something else on in its place.']);
    expect(saved()).toEqual(was);

    const pet = comesOut(t, 'Tom'), outfit = Outfit.of(pet.drawer.L);
    expect([namesOf(outfit.labels).sort(), saved()]).toEqual([[SWEATER, HAT], was]);
    // undressed of all that can be seen, and dressed with something else
    for (const item of outfit.all) outfit.remove(item);
    expect([outfit.isWorn, saved()]).toEqual([false, [unknown]]);
    await loadGarment(ob.io, 'Glasses');
    dressForTest(pet, ['Glasses']);
    const now = saved();
    expect(namesOf(now).sort()).toEqual(['Glasses', 'Made Up Pants']);
    expect(now.map((l) => l.type)).toEqual(now.map((l) => l.type).sort((a, b) => a - b));

    const { bytes } = await through(t, COPY), copy = PortFile.readPet(bytes!);
    expect(PortFile.checkChecksums(copy)).toEqual([true, true]);
    expect(PortFile.readPet(bytes!).petzinfo.lnz.clothing_specs).toEqual(labelBytes(now));
    expect(readOriginal(bytes!, ob.geneticsLib).petzinfo.clothes).toEqual(now);

    // the next day: nothing is said, and it is there
    const next = await startSession({ fixes: APP_FIXES, files: t.files });
    expect(next.ob.ui ?? null).toBeNull();
    const again = comesOut(next, 'Tom'), its = Outfit.of(again.drawer.L);
    expect([namesOf(its.labels), its.unseen]).toEqual([['Glasses'], [unknown]]);

    // its place is free for what the player puts there, and then it is gone
    await loadGarment(next.ob.io, PANTS);
    const kit = kitOf(PANTS)!, [left, top] = again.s.rect;
    expect(putOnNearest(again, kit, kit.for(again.species), [left, top])).toBe(true);
    next.s.checkpoint();
    expect(namesOf(readPetFile(next.files.pets.get('Tom.pet')!, next.ob.geneticsLib, next.ob.pal).petzinfo.clothes).sort()).toEqual(['Glasses', PANTS]);
  }, 180_000);

  test('is kept by a baby too, also while its mother is about', async () => {
    const t = await startSession({ fixes: APP_FIXES }), { told } = await through(t, IMPORT, { 'Mimi.pet': mother });
    expect(told).toEqual([expect.stringMatching(/^Kit also wears "Made Up Pants"/)]);
    comesOut(t, 'Mimi');
    t.s.checkpoint();
    const { petzinfo } = readPetFile(t.files.pets.get('Mimi.pet')!, t.ob.geneticsLib, t.ob.pal);
    expect([petzinfo.clothes, petzinfo.dependent_pet!.clothes]).toEqual([[], [unknown]]);
  }, 120_000);

  test('is forgotten under the faithful version\'s rules once the pet has been out, and nothing is said', async () => {
    const t = await startSession({ fixes: PORT_RULES }), { told } = await through(t, IMPORT, { 'Tom.pet': tom });
    expect(told).toEqual([]);
    comesOut(t, 'Tom');
    t.s.checkpoint();
    expect(namesOf(readPetFile(t.files.pets.get('Tom.pet')!, t.ob.geneticsLib, t.ob.pal).petzinfo.clothes).sort()).toEqual([SWEATER, HAT]);
  }, 120_000);
});
