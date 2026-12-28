// Names in letters that the original does not have are kept whole: a pet's own, its ancestors', its owner's, and what
// the player writes about it (src/sim/family/letters.ts).
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as PortFile from '@port/petfile.js';
import { textSize } from '@/sim/draw/text';
import { cstr, pad, strcpy } from '@/sim/family/identity';
import { asOnce, letters } from '@/sim/family/letters';
import { text } from '@/sim/files/bytes';
import { Need } from '@/sim/mind/words';
import { adoptTwo } from '../helpers/adopting';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

const MOTHER = '\u0141una', FATHER = '\u30df\u30b1 \u{1f431}', CHILD = '\u0100da', OWNER = '\u0141ukasz', WORDS = 'Lubi \u015bmietan\u0119 \u{1f95b}\nbardzo';

test('a text has a byte for a letter as long as that is enough', () => {
  expect(letters('Zo\xeb')).toEqual(Uint8Array.of(0x5a, 0x6f, 0xeb));
  for (const name of [MOTHER, FATHER, CHILD, WORDS]) {
    expect(letters(name)).toBeInstanceOf(Uint16Array);
    expect([text(letters(name)), cstr(strcpy(pad('Jester', 256), name)), cstr(strcpy(strcpy(pad('Jester', 256), name), 'Rex'))]).toEqual([name, name, 'Rex']);
  }
  expect([MOTHER, CHILD, 'Zo\xeb'].map(asOnce)).toEqual(['Auna', '', 'Zo\xeb']);
  // "Rex" over "Jester" leaves "er" behind it, as in the original
  expect([...strcpy(pad('Jester', 8), 'Rex')]).toEqual([...pad('Rex\0er', 8)]);
});

test('and is as wide in the game\'s picture as the nearest letters that the game has', () => {
  const font = { size: 1, bold: true }, wide = (name: string): number => textSize(name, font)[0];
  expect([wide(MOTHER), wide('Zoe\u0301'), wide('\u30df')]).toEqual([wide('Luna'), wide('Zoe'), wide('M')]);
});

const says = (file: Uint8Array): any => JSON.parse(new TextDecoder().decode(file));
const treeOf = (t: TestSession, name: string): any => { const e = t.ob.adopted.find((x: any) => x.name === name); return e.brain?.petzinfo.saved?.ancestry ?? e.petzinfo.ancestry; };
const names = (tree: any): string[] => [tree.parent0, tree.parent1].flatMap((p) => [cstr(p.name), cstr(p.adopter)]);

describe.skipIf(!haveData)('names in any letters', () => {
  async function family(): Promise<TestSession> {
    const t = await startSession(), { s, ob } = t;
    const [mother, father] = await adoptTwo(t, ['Calico', 'Siamese'], [MOTHER, FATHER]);
    t.until(() => !s.modal && !s.travelling);
    const [{ mate }, { deliver }, { askForName }] = await Promise.all([import('@/sim/pet/breeding'), import('@/sim/family/birth'), import('@/sim/family/family-dialogs')]);
    for (const [i, b] of [mother, father].entries()) { b.petzinfo.female = i === 0 ? 1 : 0; b.bio[Need.age].setVal(100); }
    ob.shl.playerName = OWNER;
    for (const b of [mother, father]) b.ancestryAdopter = b.adoptText = OWNER;
    expect(mate(mother, father)).toBe(true);
    for (let i = 0; i < 100; i++) await new Promise((r) => setTimeout(r, 5));
    deliver(ob as never, mother as never);
    s.frame();
    if (s.ui) s.answer([CHILD, OWNER]); else ob.startTask(askForName(ob, 2));
    if (!ob.adopted.some((e: any) => e.name === CHILD)) s.answer([CHILD, OWNER]);
    return t;
  }

  test('are the same in the game, in its files, the next time, and in a copy as near as the original has them', async () => {
    const t = await family();
    expect(t.s.petNames).toEqual([MOTHER, FATHER, CHILD]);
    expect(names(treeOf(t, CHILD))).toEqual([MOTHER, OWNER, FATHER, OWNER]);
    // what the player writes in the profile
    t.s.command(28000);
    t.s.answer({ comment: WORDS });
    t.s.checkpoint();
    expect([...t.files.pets.keys()].sort()).toEqual([`${MOTHER}.pet`, `${FATHER}.pet`].sort());
    const j = says(t.files.pets.get(`${MOTHER}.pet`)!);
    // (a build from before reads such a file too: nothing in it has another form than it had)
    expect([j['petz-modern'], j.name, j.owner, j.profile[0], j.baby.family.name, j.baby.family.father.name, j.baby.family.father.adopter]).toEqual([1, MOTHER, OWNER, WORDS, CHILD, FATHER, OWNER]);

    const next = await startSession({ files: t.files });
    expect([...next.s.petNames].sort()).toEqual([MOTHER, FATHER, CHILD].sort());
    expect(names(treeOf(next, CHILD))).toEqual([MOTHER, OWNER, FATHER, OWNER]);
    expect(cstr(next.ob.adopted.find((e: any) => e.name === MOTHER).petzinfo.comment.text)).toBe(WORDS);

    const { copyForOriginal } = await import('@/sim/files/to-original'), { readFile } = await import('@/sim/files/household-files'), { ob } = next;
    const { file, bytes } = copyForOriginal(readFile(t.files.pets.get(`${MOTHER}.pet`)!, ob.geneticsLib, ob.pal), MOTHER, ob.geneticsLib, ob.pal), pet = PortFile.readPet(bytes), kit = pet.petzinfo.dependent_pet;
    expect(file).toBe('Luna.pet');
    expect(PortFile.checkChecksums(pet)).toEqual([true, true]);
    expect([pet.loadinfo.name, pet.petzinfo.text, pet.petzinfo.comment.text, kit.ancestry.name, kit.ancestry.parent0.name, kit.ancestry.parent1.name, kit.ancestry.parent1.adopter].map(text))
      .toEqual(['Luna', 'Lukasz', 'Lubi smietane ?\nbardzo', 'Ada', 'Luna', 'Siamese', 'Lukasz']);
  }, 180_000);

  test('that were spoilt in a family tree are put right where the parent is still there, and only there', async () => {
    const t = await family();
    t.s.checkpoint();
    const file = `${MOTHER}.pet`, j = says(t.files.pets.get(file)!), { family: tree } = j.baby;
    tree.mother.name = asOnce(MOTHER);
    tree.father.name = asOnce(FATHER);
    tree.father.adopter = asOnce(OWNER);
    t.files.pets.delete(`${FATHER}.pet`);
    t.files.pets.set(file, new TextEncoder().encode(JSON.stringify(j)));
    expect(names(treeOf(await startSession({ files: t.files }), CHILD))).toEqual([MOTHER, OWNER, asOnce(FATHER), asOnce(OWNER)]);
    // a name that is not what would have become of hers stays: she had it when the young one was born
    tree.mother.name = 'Mimi';
    t.files.pets.set(file, new TextEncoder().encode(JSON.stringify(j)));
    expect(names(treeOf(await startSession({ files: t.files }), CHILD))[0]).toBe('Mimi');
  }, 180_000);
});
