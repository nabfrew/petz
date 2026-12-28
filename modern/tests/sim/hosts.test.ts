// OB-281: the dog and the cat that live in a far place are the same ones at every visit, and remember.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { PrefixedStorage } from '@/platform/storage';
import { PETS_KNOWN, forgetLongAgo } from '@/sim/files/host-file';
import { AssociationMatrix, JUST_MET } from '@/sim/mind/memory';
import { Bond } from '@/sim/mind/feelings';
import { Need } from '@/sim/mind/words';
import { identHash, petIdent } from '@/sim/pet/pet-ids';
import { adopt, goTo } from '../helpers/adopt';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

const storage = (values: Map<string, string>): PrefixedStorage => new PrefixedStorage({ get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null,
  getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); } }, '');
const hex = (guid: Uint8Array): string => Buffer.from(guid).toString('hex');
const guidOf = (b: any): string => hex(b.pet.newpet.li.guid);
const DOG = 'petz4:Arabia DogHostInfo Key', CAT = 'petz4:Arabia CatHostInfo Key';
/** What makes it who it is, whatever it is doing. */
const nature = (b: any): unknown => ({ guid: guidOf(b), traits: b.personality.goalDesc.map((t: any) => [t.value, t.spread, t.offset]), likes: b.personality.spriteDesc.map((t: any) => [t.value, t.spread]),
  genes: b.personality.genome.a[1].map((g: any) => [g.value, g.spread]), sulksAt: b.petzinfo.sulksAt, registration: b.petzinfo.registration });

describe('whom a resident remembers', () => {
  const pet = (i: number): Uint8Array => identHash(`pet ${i}`), own = identHash('itself');
  it('are the pets it had to do with last; of the others it keeps what it learnt', () => {
    const m = new AssociationMatrix();
    m.affinities = [];
    m.reinforce(petIdent(own, 1), JUST_MET, 0, 0);
    m.reinforce('0|7', 5, 40, 0);
    for (let i = 0; i < PETS_KNOWN + 20; i++) { m.reinforce(petIdent(pet(i), 1), 5, 1, 100 + i); m.affinities.push({ guid: pet(i), a: [Bond.friends, 0], b: [Bond.friends, 0], flag: 0 }); }
    forgetLongAgo(m, own);
    expect([0, 19, 20, PETS_KNOWN + 19].map((i) => m.knows(petIdent(pet(i), 1)))).toEqual([false, false, true, true]);
    expect([m.knows(petIdent(own, 1)), m.goalAssociation('0|7', 5), m.goalAssociation('0|-1', 5), m.goalAssociation(petIdent(pet(30), 1), 5)]).toEqual([true, 40, 20, 1]);
    expect([m.affinities.length, m.values.length, m.stamps.length]).toEqual([PETS_KNOWN, PETS_KNOWN + 3, PETS_KNOWN + 3]);
    const before = structuredClone([m.spriteKeys, m.goalKeys, m.values, m.stamps]);
    forgetLongAgo(m, own);
    expect([m.spriteKeys, m.goalKeys, m.values, m.stamps]).toEqual(before);
  });
});

describe.skipIf(!haveData)('the residents of Arabia', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  interface Game { g: TestSession; /** Somebody comes; the player leaves. */ come(dog: boolean): any; leave(): void; values: Map<string, string>; files: any }
  async function game(fixes: Fixes, values = new Map<string, string>(), files?: any): Promise<Game> {
    vi.unstubAllGlobals();
    const g = await startSession({ fixes, registry: storage(values), ...(files ? { files } : {}) }), { Visitors } = await import('@/sim/rooms/visitors'), { Arabia } = await import('@/sim/rooms/far-places');
    let guests: InstanceType<typeof Visitors>;
    // (as the scene has it, only sooner)
    const come = (dog: boolean): any => {
      const { run } = g.ob, dice = { percent: (p: number) => p === 50 && dog, int: () => 0, range: (lo: number) => lo }, [its, hers] = Arabia.visitors;
      guests = new Visitors(run, dice as never, { dog: its, cat: hers, passesThrough: 0 });
      run.tick = Math.max(run.tick, 100);
      guests.beat();
      return (guests as any).guest;
    };
    return { g, come, leave: () => { guests.leave(); }, values, files: (g.s as any).opts.files };
  }

  it('come back as they were: to the player, to the pets and by the pets, also when the game was quit', async () => {
    const one = await game(APP_FIXES), { g, values, files } = one, [ann] = adopt(g, 'Calico');
    goTo(g, 'Arabia');
    const dog = one.come(true), was: any = nature(dog), costume = dog.pet.drawer.L.clothing;
    dog.matrixReinforce('cursor', JUST_MET, 37);
    dog.matrixReinforce(ann.sprite, JUST_MET, -20);
    dog.setFreshPetAffinity(ann.sprite); ann.setFreshPetAffinity(dog.sprite);
    dog.personality.matrix.affinities.at(-1).a = [Bond.enemies, 0];
    ann.personality.matrix.affinities.find((e: any) => hex(e.guid) === was.guid).a = [Bond.lovers, 0];
    dog.petzinfo.tricks[4][4] = 77;
    dog.bio[Need.neglect].setVal(95); dog.bio[Need.fullness].setVal(0); dog.bio[Need.age].setVal(100);
    const liked = dog.attitudeTowardsSprite('cursor');
    one.leave();
    expect(values.has(DOG)).toBe(true);
    expect(values.has(CAT)).toBe(false);
    g.frames(2);

    const check = (b: any, pet: any): void => {
      expect(nature(b)).toEqual(was);
      expect([b.attitudeTowardsSprite('cursor'), b.attitudeTowardsSprite(pet.sprite), b.petzinfo.tricks[4][4]]).toEqual([liked, 30, 77]);
      expect([b.getAffinity(pet.sprite), pet.getAffinity(b.sprite)]).toEqual([[true, [Bond.enemies, 0]], [true, [Bond.lovers, 0]]]);
      // it lives there: it has been fed and is not cross, however long it was
      expect([Need.neglect, Need.age, Need.fullness].map((n) => b.bio[n].getVal())).toEqual([0, 100, 50]);
      expect([b.petzinfo.female, b.petzinfo.litterGenes, b.petzinfo.baby, b.noSave, b.amIHostChar()]).toEqual([0, 0, null, true, true]);
      expect(b.pet.drawer.L.clothing === null).toBe(costume === null);
    };
    const again = one.come(true);
    expect(again).not.toBe(dog);
    check(again, ann);
    // the game ends while it is about
    g.s.quit();
    const kept = JSON.parse(values.get(DOG)!);
    expect(kept.guid).toBe(was.guid);
    expect(values.get(DOG)!.length).toBeLessThan(40_000);

    const two = await game(APP_FIXES, values, files);
    goTo(two.g, 'Arabia');
    two.g.until(() => two.g.ob.allPets().length > 0);
    two.g.ob.now += 400 * 86_400;
    check(two.come(true), two.g.ob.allPets()[0]);
    two.leave();
    two.g.frames(2);
    // the cat is somebody else, and is remembered for itself
    const cat = two.come(false), hers = guidOf(cat);
    expect(hers).not.toBe(was.guid);
    expect(cat.petzinfo.female).toBe(1);
    two.g.s.checkpoint();
    expect([DOG, CAT].map((k) => JSON.parse(values.get(k)!).guid)).toEqual([was.guid, hers]);
    // a pet has not remembered more of them than there are
    expect(two.g.ob.allPets().find((b: any) => !b.amIHostChar()).personality.matrix.spriteKeys.filter(([who]: [string]) => who.includes(was.guid)).length).toBeLessThanOrEqual(1);
  }, 180_000);

  it('and those of the four other places are kept each for itself', async () => {
    const { g, values } = await game(APP_FIXES), { invite } = await import('@/sim/rooms/visitor-pet');
    const [far, snow, circus, west] = await Promise.all([import('@/sim/rooms/far-places'), import('@/sim/rooms/snow-scene'), import('@/sim/rooms/gypsy-circus'), import('@/sim/rooms/wild-west')]);
    const places = { 'South Seas Island': far.SouthSeas, 'Snow Scene': snow.SnowScene, 'Gypsy Circus': circus.GypsyCircus, 'Wild West': west.WildWest }, all: string[] = [];
    for (const [place, { visitors }] of Object.entries(places)) {
      goTo(g, place);
      for (const isDog of [true, false]) {
        const come = (): any => invite(g.ob.run, { percent: (p: number) => p === 50 && isDog, int: () => 0, range: (lo: number) => lo } as never, visitors[0]!, visitors[1]!);
        const go = (b: any): void => { b.areaSetHostCharacterInfo(); b.setShouldIBeDeleted(); g.frames(2); };
        const first = come(), was: any = nature(first);
        go(first);
        const again = come();
        expect(nature(again), place).toEqual(was);
        go(again);
        all.push(was.guid);
      }
    }
    expect(new Set(all).size).toBe(8);
    expect([...values.keys()].filter((k) => k.endsWith('HostInfo Key')).length).toBe(8);
  }, 180_000);

  it('are strangers each time in the original, and nothing is kept', async () => {
    const { g, come, leave, values } = await game(PORT_RULES);
    goTo(g, 'Arabia');
    const first = nature(come(true));
    leave();
    g.frames(2);
    expect(nature(come(true))).not.toEqual(first);
    g.s.checkpoint();
    g.s.quit();
    expect([...values.keys()].filter((k) => k.includes('HostInfo'))).toEqual([]);
  }, 180_000);

  it('go home by themselves, and are remembered too', async () => {
    const { g, come, values } = await game(APP_FIXES), { giveIt, passThrough } = await import('@/sim/rooms/visitor-pet');
    goTo(g, 'Arabia');
    const dog = come(true), was = guidOf(dog);
    passThrough(dog, giveIt(g.ob.run, dog, 'Ruby'), 'cursor');
    g.until(() => dog.deleted, 6000);
    expect(JSON.parse(values.get(DOG)!).guid).toBe(was);
  }, 180_000);

  it.each<[string, (kept: string) => string]>([
    ['the four bytes of the original', () => '0'],
    ['what is no JSON', (kept) => kept.slice(0, 500)],
    ['something else', () => '{"a":[1]}'],
    ['what a newer version wrote', (kept) => kept.replace('"petz-modern":1', '"petz-modern":99')],
    ['a pet of another breed', (kept) => kept.replace('Dogz/Mutt', 'Dogz/Poodle')],
    ['one without a memory', (kept) => JSON.stringify({ ...JSON.parse(kept), memory: {} })],
    ['one without genes', (kept) => JSON.stringify({ ...JSON.parse(kept), genes: { mother: {}, father: {} } })],
    ['one that is nobody', (kept) => JSON.stringify({ ...JSON.parse(kept), guid: '0'.repeat(32) })],
  ])('are new ones after %s', async (_, spoil) => {
    const { g, come, leave, values } = await game(APP_FIXES);
    goTo(g, 'Arabia');
    const was = guidOf(come(true));
    leave();
    g.frames(2);
    values.set(DOG, spoil(values.get(DOG)!));
    const b = come(true);
    expect(b.amIHostChar()).toBe(true);
    expect(guidOf(b)).not.toBe(was);
    leave();
    expect(JSON.parse(values.get(DOG)!).guid).toBe(guidOf(b));
  }, 180_000);
});
