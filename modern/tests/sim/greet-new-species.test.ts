// CH-19: a cat and a dog say hello when they meet for the first time.
import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { petBrains } from '@/sim/mind/events';
import { Bond } from '@/sim/mind/feelings';
import { Status } from '@/sim/mind/goal-tokens';
import { greetsNewSpecies } from '@/sim/mind/goals/greet-new-species';
import { Goal, Move, Plan, Priority } from '@/sim/mind/words';
import { adoptTwo } from '../helpers/adopting';
import { pause } from '../helpers/pause';
import { startSession } from '../helpers/session';
import { world, type World } from '../helpers/two-minds';
import { haveData } from '../helpers/port';

describe('a pet says hello', () => {
  /** A cat and a dog that do not know each other, grown up and idle. */
  function strangers(on = true): World {
    const w = world('ours', 1, { 'CH-19': on });
    w.run.sprites = [];
    for (const [i, b] of [w.b, w.other].entries()) {
      Object.assign(b, { adjSpecies: i, carries: 0, carriedBy: 0, behindDoor: 0, hostIsArea: () => true, getIsDependent: () => false, getAffinity: () => [false, [Bond.friends, 0]], isSpriteBeingHeldByCursor1: () => false });
      Object.assign(b.gm.activeGoalToken(), { goal: Goal.Idle, priority: Priority.normal });
    }
    return w;
  }
  const says = (change: (w: World) => void = () => {}, on = true): boolean => { const w = strangers(on); change(w); return greetsNewSpecies(w.b, w.other.sprite); };

  it('to one of the other kind that it does not know, once', () => {
    const w = strangers();
    expect([greetsNewSpecies(w.b, w.other.sprite), greetsNewSpecies(w.b, w.other.sprite)]).toEqual([true, false]);
    expect(greetsNewSpecies(w.other, w.b.sprite)).toBe(true);
    expect(says(() => {}, false)).toBe(false);
  });
  it.each<[string, (w: World) => void]>([
    ['of the same kind', (w) => { w.other.adjSpecies = 0; }],
    ['that it has met', (w) => { w.b.getAffinity = () => [true, [Bond.friends, 0]]; }],
    ['that cannot stand it', (w) => { w.other.getAffinity = () => [true, [Bond.enemies, 0]]; }],
    ['that is a baby', (w) => { w.other.getIsDependent = () => true; }],
    ['when it is one itself', (w) => { w.b.getIsDependent = () => true; }],
    ['that is held', (w) => { w.other.isSpriteBeingHeldByCursor1 = () => true; }],
    ['that is carried', (w) => { w.other.carriedBy = w.baby.sprite; }],
    ['when it carries one', (w) => { w.b.carries = w.baby.sprite; }],
    ['that is asleep', (w) => { Object.assign(w.other.gm.activeGoalToken(), { goal: Goal.Sleep, order: 1 }); }],
    ['when it is busy', (w) => { w.b.gm.activeGoalToken().priority = Priority.urgent; }],
    ['that is not out yet', (w) => { w.other.behindDoor = 1; }],
    ['that is somewhere else', (w) => { w.other.hostIsArea = () => false; }],
    ['of the house', (w) => { w.other.amIHostChar = () => true; }],
  ])('not to one %s', (_, change) => { expect(says(change)).toBe(false); });
  it('with the movement that nobody has seen, looking at the other', () => {
    const w = strangers(), { b } = w, g = b.gm.activeGoalToken();
    Object.assign(g, { goal: Goal.GreetNewSpecies, status: Status.fresh, sp1: null, sp2: w.other.sprite });
    g.pt.copySprites(g);
    w.goals[Goal.GreetNewSpecies]!(b, g);
    expect(g.pt).toMatchObject({ plan: Plan.Metascript, order: Move.greetNewSpecies, order2: 1, order3: 0 });
    expect(g.pt.sp2).toBe(w.other.sprite);
    g.status = Status.succeeded;
    w.goals[Goal.GreetNewSpecies]!(b, g);
    expect(g.status).toBe(Status.over);
  });
});

describe.skipIf(!haveData)('in the game', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** Who says hello to whom, and to whom they do then what all pets do who meet. */
  async function meeting(breeds: [string, string], seed: number, fixes: Fixes): Promise<{ hello: string[]; later: number; know: boolean[] }> {
    const t = await startSession({ seed, fixes }), begun = new Set<string>(), minds = (): any[] => petBrains(t.ob.run.forMinds), { frame } = t.s;
    let on: any[] = [], times = 0;
    t.s.frame = function (...a) {
      const more = frame.apply(this, a), now = minds().filter((b) => b.gm.activeGoalToken().goal === Goal.GreetNewSpecies);
      for (const b of now) if (!on.includes(b)) { times++; begun.add(b.adjSpecies ? 'dog' : 'cat'); }
      on = now;
      return more;
    };
    const pets = await adoptTwo(t, breeds, ['Mimi', 'Rex']), know = (): boolean[] => pets.map((b, i) => b.getAffinity(pets[1 - i].sprite)[0]);
    for (let i = 0; i < 40 && !know().every(Boolean); i++) { t.frames(200); await pause(); }
    // as when they are out the next day
    for (const b of pets) b.saidHello = undefined;
    const before = times, met = know();
    for (let i = 0; i < 5; i++) { t.frames(200); await pause(); }
    return { hello: [...begun].sort(), later: times - before, know: met };
  }

  test('they do it when they meet, and never again', async () => {
    const all = [await meeting(['Calico', 'Dalmatian'], 1, APP_FIXES), await meeting(['Calico', 'Dalmatian'], 3, APP_FIXES)];
    expect(all.map((m) => m.later)).toEqual([0, 0]);
    expect(all.flatMap((m) => m.hello).length).toBeGreaterThan(1);
    expect(all.flatMap((m) => m.know)).toEqual([true, true, true, true]);
  }, 300_000);
  test('two cats do not, nor does anybody in the original', async () => {
    expect((await meeting(['Calico', 'Siamese'], 1, APP_FIXES)).hello).toEqual([]);
    expect((await meeting(['Calico', 'Dalmatian'], 1, PORT_RULES)).hello).toEqual([]);
  }, 300_000);
});
