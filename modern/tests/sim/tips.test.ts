// The tips, and the bar that shows them.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PORT_RULES } from '@/core/fixes';
import { madeFor } from '@play/port-names';
import { readTips, tell, tellGlobal, tipsOfPet, type Tip } from '@/sim/session/tips';
import { TipsBar } from '@/sim/session/tips-bar';
import type { Game } from '@/sim/session/game';
import { dataFile, dataFiles } from '../helpers/files';
import { Dice, oneStream } from '../helpers/mind';
import { FOR_RELEASE, haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

const textOf = (path: string): string => new TextDecoder('latin1').decode(dataFile(path));
const GLASSES = 'Clothes/Glasses/TXT/BEVENT_CLOT_GLASSES.txt', BOTTLE = 'Toyz/Clear_Message_Bottle/TXT/BEVENT_BTTL_C1.txt';

test('what is missing in a line is as in the one before', () => {
  expect(readTips('One\t\tX\t0\t1\t2\t-1\nTwo\tX\t0\nThree\n', PORT_RULES).map((t) => [t.text, t.kind, t.edition, t.species, t.place, t.frames])).toEqual(
    [['One', 0, 1, 2, -1, 0], ['Two', 0, 1, 2, -1, 0], ['Three', 0, 1, 2, -1, 0]]);
});

describe.skipIf(!haveData)('fixes', () => {
  test.each([[true, 6], [false, 5]])('OB-230: with the fix %s, a bottle has %i messages', (on, n) => {
    const tips = readTips(textOf(BOTTLE), { 'OB-230': on });
    expect(tips).toHaveLength(n);
    if (on) expect(tips[5]).toMatchObject({ kind: 0, place: 0, oneIn: 1, frames: 70 });
  });
  test.each([[true], [false]])('OB-231: with the fix %s, the tip about the glasses', (on) => {
    const [tip] = readTips(textOf(GLASSES), { 'OB-231': on });
    expect(tip).toMatchObject(on ? { place: 0, oneIn: 1, frames: 70 } : { place: -1 });
    expect(/!X$/.test(tip!.text)).toBe(!on);
  });
});

describe.skipIf(!haveData)('as the faithful version does it', () => {
  const NAMES = { kind: 0, edition: 1, species: 2, place: 3, oneIn: 11, frames: 12 } as const;
  const asOurs = (b: any): unknown => ({ text: b.text, ...Object.fromEntries(Object.entries(NAMES).map(([name, i]) => [name, b.n[i]])) });
  test.skipIf(!FOR_RELEASE)('all files', async () => {
    const { parseEvents } = await import('@port/banner.js' as string), files = dataFiles(/\/TXT\/(BEVENT|BCYCLE)_.*\.txt$/);
    expect(files.length).toBeGreaterThan(100);
    for (const f of files) expect(readTips(textOf(f), PORT_RULES), f).toEqual(parseEvents(textOf(f)).map(asOurs));
    // the fixes change nothing but those four files
    const changed = files.filter((f) => JSON.stringify(readTips(textOf(f), PORT_RULES)) !== JSON.stringify(readTips(textOf(f), { 'OB-230': true, 'OB-231': true })));
    expect(changed).toEqual([GLASSES, ...['Brown', 'Clear', 'Green'].map((c) => expect.stringContaining(`Toyz/${c}_Message_Bottle/`))]);
  });

  test.each([1, 2, 3])('which tip, when, how large and how it is drawn (%i)', async (seed) => {
    const original = await import('@port/banner.js' as string), roll = new Dice(seed * 77);
    const files = ['CYCLE', 'EVENT'].map((f) => textOf(`Petz_4_Rez/TXT/B${f}_GLOBAL.txt`));
    const side = (whose: 'ours' | 'port', Bar: any, read: (text: string) => unknown[]): any => {
      const dice = new Dice(seed), shl = madeFor(whose, 'shell', { wantsTips: 1, fullGame: 1, product: 2, place: 0, gameRect: [0, 0, 1024, 768] }), owner = { shl, crib: [] as unknown[] };
      const run = { rand: dice.rand, session: { streams: oneStream(dice), rng: dice }, area: [] as unknown[], beh: {}, props: {}, numberSprites() {}, areaRemove(s: unknown) { run.area = run.area.filter((q) => q !== s); } };
      return { bar: new Bar(owner, 1000, read(files[0]!), read(files[1]!), new Map()), run, shl, owner, dice };
    };
    const [port, ours] = [side('port', original.Banner, original.parseEvents), side('ours', TipsBar, (f) => readTips(f, PORT_RULES))];
    const shown = new Set<string>();
    for (let frame = 0; frame < 6000; frame++) {
      const said = roll.int(60), change = roll.int(400), place = roll.int(3), species = roll.int(3), wide = [400, 700, 1024][roll.int(3)]!;
      for (const { bar, run, shl } of [port, ours]) {
        if (change === 0) shl.place = place;
        if (change === 1) shl.product = species;
        if (change === 2) shl.fullGame ^= 1;
        if (change === 3) shl.wantsTips ^= 1;
        if (change === 4) shl.gameRect = [0, 0, wide, 768];
        if (said < 20) (bar === port.bar ? original.globalEvent : tellGlobal)({ banner: bar }, said);
        bar.runAlways(run, bar.s);
        if (bar.run) bar.update(run, bar.s);
        bar.areaRunUpdate(run);
      }
      const parts = (bar: any): unknown => bar.drawOps().map((p: any) => (p[0] === 'text' ? [p[1].text, p[1].rect, p[1].color, p[1].bg, p[1].font.size] : p));
      const look = ({ bar, run, owner, dice }: any): unknown => [parts(bar), bar.s.rect, bar.s.z, run.area.length, owner.crib.length, Object.keys(run.beh), dice.drawn, bar.s.xsDirty];
      expect(look(ours), `frame ${frame}`).toEqual(look(port));
      for (const s of [ours.bar.s, port.bar.s]) s.xsDirty = false;
      for (const part of ours.bar.drawOps()) if (part[0] === 'text') shown.add(part[1].text);
    }
    expect(shown.size).toBeGreaterThan(15);
  });
});

describe.skipIf(!haveData)('in the game', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  test('each new pet has a line of its breed, a mixed one another, and what is said last is shown', async () => {
    const g = await startSession(), { ob } = g, bar = ob.banner as TipsBar, game = ob as Game;
    const pet = (ancestry: object | null): object => ({ module: 'Catz/Calico', petzinfo: { saved: { ancestry } }, pet: { run: game.run, drawer: { breed: 'Catz/Calico' } } });
    expect(tipsOfPet(pet(null))).toHaveLength(1);
    expect(tipsOfPet(pet({ flags: 0 }))!.length).toBeGreaterThan(1);
    g.frames(5);
    const [first, last] = bar.global.slice(1, 3) as [Tip, Tip];
    tellGlobal(game, 1);
    tell(game.run, [last]);
    expect(first.text).not.toBe(last.text);
    expect(bar.waiting).toBe(last);
    // (pets that come out have a word to say too: it is said again until it is heard)
    g.until(() => { if (!bar.waiting) tell(game.run, [last]); return (bar.drawOps().find((p) => p[0] === 'text')?.[1] as { text: string } | undefined)?.text === last.text; }, 600);
  }, 60_000);

  test.each([[true], [false]])('CH-03: with the change %s, the tips about what is not here', async (on) => {
    const { makeTipsBar } = await import('@/sim/session/tips-bar'), { ob } = await startSession({ fixes: { 'CH-03': on } });
    const io = { manifest: ob.manifest, fetchBuf: dataFile };
    const texts = (bar: TipsBar): string[] => (bar as unknown as { general: Tip[] }).general.map((t) => t.text.trim());
    const shown = texts(await makeTipsBar(ob, io as never)), all = readTips(Buffer.from(dataFile('Petz_4_Rez/TXT/BCYCLE_GLOBAL.txt')).toString('latin1'), PORT_RULES).map((t) => t.text.trim());
    expect(all.filter((text) => !shown.includes(text))).toEqual(on ? ['The Petz Screen Saver also offers password protection.', 'Online Help provides answers to your questions about Petz 4.'] : []);
    expect(shown).toHaveLength(all.length - (on ? 2 : 0));
    expect(texts(ob.banner)).toHaveLength(shown.length);
    const box = readTips(Buffer.from(dataFile('Toyz/Music_Box/TXT/BEVENT_MBOX_H1.txt')).toString('latin1'), PORT_RULES), tunes = box.findIndex((t) => t.text.includes('Songz folder'));
    ob.banner.waiting = null;
    tell(ob, box, tunes);
    expect(ob.banner.waiting).toBe(on ? null : box[tunes]);
  });
  test.each([[true], [false]])('CH-12: with the change %s, what is said about a garment goes by the pets that are out', async (on) => {
    const { tellOfToy } = await import('@/sim/session/tips'), { ob } = await startSession({ fixes: { 'CH-12': on } });
    const [dog, cat, pig] = [{ isDogz: true, isCatz: false }, { isDogz: false, isCatz: true }, { isDogz: false, isCatz: false }];
    const cap = readTips(textOf('Clothes/Party_Hat/TXT/BEVENT_CLOT_HATPARTY.txt'), PORT_RULES), crown = readTips(textOf('Clothes/Crown/TXT/BEVENT_CLOT_HATCROWN.txt'), PORT_RULES);
    const said = (tips: Tip[], pets: object[], visitors: object[] = []): number => {
      ob.allPets = () => [...pets.map((pet) => ({ pet, amIHostChar: () => false })), ...visitors.map((pet) => ({ pet, amIHostChar: () => true }))];
      ob.banner.waiting = null;
      tellOfToy({ session: ob, toyKit: { get: () => ({ bevents: [tips] }) } }, { toy: 'a garment' });
      return tips.indexOf(ob.banner.waiting);
    };
    const all = [[dog], [dog, dog], [cat], [dog, cat], [pig], []];
    expect(all.map((pets) => said(cap, pets))).toEqual(on ? [0, 0, 1, 1, 1, 1] : [0, 0, 0, 0, 0, 0]);
    expect(all.map((pets) => said(crown, pets))).toEqual(on ? [1, 1, 0, 1, 1, 1] : [0, 0, 0, 0, 0, 0]);
    // visitors are not the player's
    expect(said(cap, [dog], [cat])).toBe(0);
    // no other file has a line for dogs or cats first and one for all behind it
    const two = dataFiles(/\/TXT\/BEVENT_.*\.txt$/).filter((f) => { const tips = readTips(textOf(f), PORT_RULES); return [1, 2].includes(tips[0]?.species ?? 0) && tips.some((t) => t.species === 0); });
    expect(two.map((f) => f.split('/')[1]).sort()).toEqual(['Blue_Baseball_Cap', 'Crown', 'Maroon_Sweater', 'Party_Hat', 'Pink_Bow', 'Plaid_Pants', 'Red_Sweater', 'White_Fedora']);
  }, 60_000);

  test.each([[true], [false]])('OB-60: with the fix %s, and a visitor before it, a pet gets its colours back', async (on) => {
    const g = await startSession({ fixes: { 'OB-60': on } }), { ob } = g, { restoreMenu, restoreColours } = await import('@/sim/session/original-colours');
    g.frames(5);
    const [visitor, own] = [3000, 3001].map((breed, place) => { ob.run.adpt.pick = place; return ob.run.adpt.loadPetz(breed, true, true); });
    ob.adopted.push({ id: own.petId, name: 'Ann', display: 'Persian', petzinfo: { ancestry: { flags: 1 } } });
    visitor.amIHostChar = () => true;
    ob.run.area.sort((a: any, b: any) => Number(b === visitor.pet.s) - Number(a === visitor.pet.s));
    expect(restoreMenu(ob).map((i) => i.text)).toEqual([expect.stringContaining('Ann')]);
    expect(ob.restorable).toEqual(on ? [own.petId] : [0, own.petId]);
    // (its portrait is taken again: that is how one can tell)
    const took = vi.fn();
    Object.defineProperty(own.pet, 'headShot', { set: took, get: () => null, configurable: true });
    restoreColours(ob, 0);
    expect(took.mock.calls.length).toBe(on ? 1 : 0);
  }, 60_000);
});
