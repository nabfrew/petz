// A session: pets are adopted, come along from room to room, and are out again when the game is played the next time.
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Fixes } from '@/core/fixes';
import { PrefixedStorage } from '@/platform/storage';
import { startSession, type TestSession } from '../helpers/session';
import { haveData } from '../helpers/port';

const storage = (values: Map<string, string>): PrefixedStorage => new PrefixedStorage({ get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null,
  getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); } }, '');
const HOME = 'Family Room', CENTER = 'Adoption Center';

describe.skipIf(!haveData)('a session', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  // (what goes wrong is printed: never whole pets)
  const ids = (pets: any[]): (number | null)[] => pets.map((b) => b?.petId ?? null);
  const go = (g: TestSession, name: string): void => {
    g.ob.goToAreaByName(name);
    g.until(() => g.s.area === name);
    g.frames(3);
  };
  /** Brings pets out onto the counter, and adopts them. A session starts there when the player has none. */
  const adopt = (g: TestSession, ...pets: [breed: string, name: string][]): any[] => {
    if (g.s.area !== CENTER) go(g, CENTER);
    g.frames(3);
    const board = g.ob.run.adpt;
    pets.forEach(([breed], place) => {
      board.pick = place;
      board.loadPetz(3000 + g.ob.downloads.petz.findIndex((p: any) => p.display === breed), true);
      g.ob.shl.nextPetIn = 1e9;
    });
    g.until(() => board.slots.every((b: any) => !b || b.behindDoor === 0));
    const out = board.slots.slice(0, pets.length);
    g.ob.pushRequest(4);
    for (const [, name] of pets) {
      g.until(() => g.ob.ui?.id === 163);
      g.s.answer([name, 'Player']);
      expect(g.ob.ui.id).toBe(164);
      g.s.answer(true);
    }
    g.until(() => g.s.area === HOME);
    g.frames(3);
    return out;
  };

  test('two pets are adopted, come along into another room, and are the player\'s the next time; the last one is out', async () => {
    const values = new Map<string, string>(), registry = storage(values);
    const g = await startSession({ registry }), { pets: files } = (g.s as any).opts.files;
    const [ann, bob] = adopt(g, ['Calico', 'Ann'], ['Labrador', 'Bob']);
    expect(g.s.petNames).toEqual(['Ann', 'Bob']);
    expect(ids(g.ob.case.pickSlots).sort()).toEqual(ids([ann, bob]));
    expect([ann.pet.s, bob.pet.s, g.ob.case.s].map((s) => g.ob.run.area.includes(s))).toEqual([true, true, true]);
    go(g, 'Kitchen');
    expect([ann.pet.run.name, bob.pet.run.name]).toEqual(['Kitchen', 'Kitchen']);
    expect(g.ob.find(HOME).run.area.includes(ann.pet.s)).toBe(false);
    g.s.quit();
    expect([...files.keys()].sort()).toEqual(['Ann.pet', 'Bob.pet']);
    vi.unstubAllGlobals();
    const h = await startSession({ registry, files: (g.s as any).opts.files });
    expect(h.s.area).toBe('Kitchen');
    expect(h.s.petNames).toEqual(['Ann', 'Bob']);
    h.until(() => h.ob.allPets().length > 0);
    expect(ids(h.ob.allPets())).toEqual([bob.petId]);
  }, 60_000);

  test('a name that is taken, or none, is asked for again; who is not adopted goes', async () => {
    const g = await startSession(), board = (g.frames(5), g.ob.run.adpt);
    adopt(g, ['Calico', 'Ann']);
    go(g, CENTER);
    for (const place of [0, 1]) { board.pick = place; board.loadPetz(3000, true); }
    g.ob.shl.nextPetIn = 1e9;
    g.until(() => board.slots.every((b: any) => b?.behindDoor === 0));
    const [one, other] = board.slots;
    g.ob.pushRequest(4);
    g.until(() => g.ob.ui?.id === 163);
    for (const wrong of ['ann', '  ']) {
      g.s.answer([wrong, 'Player']);
      expect(g.ob.ui.kind).toBe('message');
      g.s.answer(true);
      expect(g.ob.ui.id).toBe(163);
    }
    g.s.answer(['Cleo', 'Pl/ay?er ']);
    expect(g.ob.ui).toMatchObject({ id: 164, name: 'Cleo', user: 'Player' });
    g.s.answer(true);
    expect(g.ob.ui.id).toBe(163);
    g.s.answer(null);
    g.until(() => g.s.area === HOME);
    expect(g.s.petNames).toEqual(['Ann', 'Cleo']);
    expect([one, other].map((b) => g.ob.allPets().includes(b))).toEqual([true, false]);
  }, 60_000);

  test('toys that a far place is given lower than its ground come up into the picture', async () => {
    const g = await startSession(), { area } = g.ob.find('Arabia').run;
    expect(area.filter((s: any) => s.toy).map((s: any) => [s.toy, s.rect[3] <= 768])).toEqual(expect.arrayContaining([['Genie Lamp', true], ['Snake Basket', true]]));
  }, 60_000);

  test.each([[true], [false]])('OB-540: with the fix %s, whoever lives in Arabia is out the next time', async (fixed) => {
    const fixes: Fixes = { 'OB-540': fixed }, g = await startSession({ fixes }), [ann] = adopt(g, ['Calico', 'Ann']);
    let host: any;
    go(g, 'Arabia');
    g.until(() => (host = g.ob.allPets().find((b: any) => b.pet.hostChar)) !== undefined, 20_000);
    g.until(() => host.behindDoor === 0 && g.ob.allPets().includes(ann), 20_000);
    expect(host.petId).not.toBe(ann.petId);
    g.s.checkpoint();
    const kept = [...g.ob.reg.get('Pets in Playpen', [])];
    g.s.quit();
    expect(g.ob.reg.get('Pets in Playpen', [])).toEqual(kept);
    expect(kept).toEqual([ann.petId, fixed ? 0 : host.petId]);
  }, 60_000);
});
