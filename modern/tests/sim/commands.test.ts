import { describe, expect, it } from 'vitest';
import { Said } from '@/sim/mind/commands';
import { toyToFetch } from '@/sim/mind/find-toys';
import { Fetching, Status } from '@/sim/mind/goal-tokens';
import { T_EQ } from '@/sim/mind/sprites';
import { Attr, Emotion, Goal, Kind, Move, Plan, Show, Trait } from '@/sim/mind/words';
import { goalAt, planAt, same, world, type Roll, type World } from '../helpers/two-minds';

/** What the player said, as the recogniser has it: phrase n means n. */
function heard(w: World, words: number[], focus: unknown = null): void {
  w.run.session.voice = { focus, focusFrame: 0, phrase: words[0], adopted: () => [], dict: { getConcept: (c: number) => c !== 25, conceptForPhrase: (p: number) => p } };
  w.run.session.adopted = [];
  w.b.voice = words.map((phrase, i) => ({ phrase, frame: w.run.shl.frame - i * 200, handled: 0 }));
  w.b.gm.activeGoalToken().listens = 1;
}
const told = (w: World, what: string): unknown[][] => w.log.filter(([k]) => k === what).map((x) => x.slice(1));
/** Things for every word, that can be found. */
function furnish(w: World, roll: Roll): void {
  for (const t of w.toys) { t.vars!.adj![Attr.kind] = [Kind.ball, Kind.stick, Kind.shell, Kind.shell, Kind.brush][roll(5)]!; if (roll(3)) t.vars!.rooted = false; }
  w.b.doIKnowOfSprite = () => true;
}

describe('what is said to a pet, against the faithful version', () => {
  it('is understood the same', async () => {
    const { fails, seen } = await same(5000, (w, roll) => {
      heard(w, Array.from({ length: roll(6) }, () => roll(30) - 1), [null, null, w.b, w.other, {}][roll(5)]);
      furnish(w, roll);
      w.b.spokenTo = roll(2);
      w.b.mayLook = roll(2);
      if (!roll(4)) w.b.gm.activeGoalToken().listens = 0;
      if (!roll(4)) w.b.voice[0] && (w.b.voice[0].handled = 1);
      w.b.handleVoiceRecognition();
      const { focus, focusFrame } = w.run.session.voice;
      return [focus === w.b ? 'me' : focus === null ? 'nobody' : 'another', focusFrame, w.b.voice, w.b.getRandomNewTrickForThisGesture(roll(5))];
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('deleteAllGoalsBeyondIndex -1');
    for (const goal of [Goal.ReactToSound, Goal.ReactToYesNo, Goal.BringSpriteToSprite]) expect([...seen].some((s) => s.startsWith(`addGoal goal,${goal},`)), `${goal}`).toBe(true);
  });
  it('is answered the same', async () => {
    const goals = [Goal.ReactToSound, Goal.ReactToYesNo, Goal.BringSpriteToSprite];
    expect([...(await same(3000, (w, roll) => goalAt(w, roll, goals[roll(3)]!))).fails]).toEqual([]);
  });
  it('is shown to have been heard the same', async () => {
    const { fails, seen } = await same(2000, (w, roll) => {
      w.b.voice = roll(2) ? [] : [{ phrase: 1, frame: w.run.shl.frame - roll(200), handled: 1 }];
      return planAt(w, roll, Plan.ReactToSound, 3);
    });
    expect([...fails]).toEqual([]);
    expect(seen).toContain('bounceToRotation1 0');
  });
});

describe('what is said to a pet', () => {
  it('OB-57: means the toy that is named', () => {
    const goesFor = (said: number, on: boolean): unknown => {
      const w = world('ours', 3, { 'OB-57': on }), { b } = w;
      heard(w, [said]);
      b.voice.length = 1;
      b.doIKnowOfSprite = () => true;
      b.getSpriteHoldingSprite1 = () => null;
      b.traits[Trait.intelligence] = 100;
      w.toys.forEach((t, i) => { Object.assign(t.vars!.adj!, { [Attr.kind]: [Kind.ball, Kind.stick, Kind.shell, Kind.quirk, Kind.quirk][i]!, [Attr.size]: 20, [Attr.clothing]: i === 4 ? 100 : 0 }); t.vars!.rooted = false; });
      b.handleVoiceRecognition();
      return (told(w, 'addGoal')[0]![0] as unknown[])[3];
    };
    expect([Said.ball, Said.stick, Said.shell].map((s) => goesFor(s, false))).toEqual(['Toy2', 'Toy2', 'Toy2']);
    expect([Said.ball, Said.stick, Said.shell, Said.clothes, Said.milk].map((s) => goesFor(s, true))).toEqual(['Toy0', 'Toy1', 'Toy2', 'Toy4', 0]);
  });
  it('OB-50: a movement is not taken for a plan', () => {
    const plans = (on: boolean, order: number, order2: number): Set<number> => new Set(Array.from({ length: 60 }, (_, i) => {
      const w = world('ours', i + 1, { 'OB-50': on }), g = w.b.gm.activeGoalToken();
      Object.assign(g, { goal: Goal.ReactToSound, status: Status.fresh, stage: 0, sp1: w.toys[0], order: order, order2: order2, order3: 0 });
      w.goals[Goal.ReactToSound]!(w.b, g);
      return g.pt.plan as number;
    }));
    expect(plans(false, Move.knowsToy, 0)).toEqual(new Set([Plan.ReactToSound, Move.knowsToy]));
    expect(plans(true, Move.knowsToy, 0)).toEqual(new Set([Plan.ReactToSound]));
    expect(plans(true, Plan.FollowSprite, 45)).toEqual(new Set([Plan.ReactToSound, Plan.FollowSprite]));
  });
  it('an answer goes by the word that was said last', () => {
    const goesOn = (words: number[]): boolean => {
      const w = world('ours', 5), { b } = w, plan = b.gm.activeGoalToken().pt;
      b.voice = words.map((ago) => ({ phrase: 1, frame: w.run.shl.frame - ago, handled: 1 }));
      Object.assign(plan, { plan: Plan.ReactToSound, status: Status.running, step: 1 });
      w.plans[Plan.ReactToSound]!(b, plan);
      return !told(w, 'planFailure').length;
    };
    // (the last is in front)
    expect([goesOn([10]), goesOn([10, 500]), goesOn([200, 500])]).toEqual([true, true, false]);
  });
  it('CH-23: a pet that was praised is delighted', () => {
    const shows = (on: boolean): unknown[] => {
      const w = world('ours', 5, { 'CH-23': on }), { b } = w, g = b.gm.activeGoalToken();
      Object.assign(g, { goal: Goal.ReactToYesNo, status: Status.fresh, stage: 1, isPraised: 1 });
      w.goals[Goal.ReactToYesNo]!(b, g);
      return [g.pt.plan, g.pt.move];
    };
    expect(shows(false)).toEqual([Plan.Emotional, Emotion.happy]);
    expect(shows(true)).toEqual([Plan.Emotional, Show.delight]);
  });
});

describe('CH-18: a pet is told to fetch something', () => {
  /** A ball lies about, nothing keeps the pet. */
  function ready(seed: number, mind = 50): World {
    const w = world('ours', seed, { 'CH-18': true }), { b } = w;
    b.doIKnowOfSprite = () => true;
    b.getSpriteHoldingSprite1 = () => null;
    b.isSpriteAboveHorizon1 = b.isSpriteInStrongContainer1 = b.isSpriteInContainer1 = b.isSpriteBeingHeldByCursor1 = () => false;
    b.traits[Trait.intelligence] = mind;
    w.run.case = null;
    w.toys.forEach((t, i) => { Object.assign(t.vars!.adj!, { [Attr.kind]: [Kind.ball, Kind.stick, Kind.nap, Kind.brush, Kind.ball][i]!, [Attr.size]: i === 4 ? 100 : 20 }); t.vars!.rooted = false; });
    return w;
  }
  const tell = (w: World, what: number): unknown[] => { heard(w, [what]); w.b.voice.length = 1; w.run.session.voice.dict.getConcept = () => true; w.b.handleVoiceRecognition(); return told(w, 'addGoal')[0]![0] as unknown[]; };

  it('and goes for what is named, or for anything', () => {
    for (const [what, toy] of [[Said.ball, 'Toy0'], [Said.stick, 'Toy1'], [Said.doll, 'Toy2'], [Said.brush, 'Toy3']] as const) expect(tell(ready(1), Said.fetch + what)).toEqual(['goal', Goal.VoiceBringSprite, 100, toy, 'cursor', Fetching.thing, -1, -1]);
    expect(new Set(Array.from({ length: 40 }, (_, i) => tell(ready(i + 1), Said.fetch + Said.anything)[3])).size).toBeGreaterThan(2);
    // there is none
    expect(tell(ready(1), Said.fetch + Said.shell).slice(1, 6)).toEqual([Goal.VoiceBringSprite, 100, expect.anything(), 'cursor', Fetching.nothing]);
  });
  it('not for what it cannot get, rather for what it knows', () => {
    const finds = (change: (w: World) => void): unknown => { const w = ready(1); change(w); return toyToFetch(w.b, [Attr.kind, T_EQ, Kind.ball])?.id ?? null; };
    expect(finds(() => {})).toBe('Toy0');
    expect(finds((w) => { w.toys[0]!.vars!.rooted = true; })).toBeNull();
    const small = (w: World): void => { w.toys[4]!.vars!.adj![Attr.size] = 20; };
    expect(finds((w) => { small(w); w.b.doIKnowOfSprite = (t: unknown) => t === w.toys[4]; })).toBe('Toy4');
    expect(finds((w) => { w.b.doIKnowOfSprite = () => false; })).toBe('Toy0');
    // on a shelf on the wall; but the player may hold it up there
    expect(finds((w) => { w.b.isSpriteAboveHorizon1 = () => true; })).toBeNull();
    expect(finds((w) => { w.b.isSpriteAboveHorizon1 = () => true; w.b.userGrabSprite = w.toys[0]; })).toBe('Toy0');
  });

  /** Lets the goal go on, every plan ending as `ends` says -> the plans. */
  function carriedOut(w: World, what: { order?: number; mode?: (plan: number, w: World) => number }): string[] {
    const { b } = w, g = b.gm.activeGoalToken(), plans: string[] = [], nameOf = (p: number): string => Object.keys(Plan)[p]!;
    Object.assign(g, { goal: Goal.VoiceBringSprite, status: Status.fresh, stage: 0, tries: 0, sp1: what.order ? null : w.toys[0], sp2: 'cursor', order: what.order ?? Fetching.thing });
    for (let i = 0; i < 40; i++) {
      g.pt.initialize();
      w.goals[Goal.VoiceBringSprite]!(b, g);
      if (g.status === Status.over) return plans;
      if (g.status === Status.fresh && g.pt.plan === -1) continue;           // (again: it is asked once more)
      plans.push(nameOf(g.pt.plan));
      g.status = what.mode?.(g.pt.plan, w) ?? Status.succeeded;
    }
    throw new Error(`without end: ${plans.join()}`);
  }
  const took = (plan: number, w: World): number => { if (plan === Plan.PickUpSprite) w.b.getSpriteHoldingSprite1 = () => w.b.sprite; return Status.succeeded; };

  it('takes it and brings it, out of something if need be, and does not hit at it otherwise', () => {
    const w = ready(1, 100);
    expect(carriedOut(w, { mode: took }).filter((p) => p !== 'ReactToSound')).toEqual(['PickUpSprite', 'BringSpriteToSprite']);
    const inside = ready(1, 100);
    let isIn = true;
    inside.b.isSpriteInContainer1 = () => isIn;
    expect(carriedOut(inside, { mode: (p, x) => { if (p === Plan.SwatSprite) isIn = false; return took(p, x); } }).filter((p) => p !== 'ReactToSound')).toEqual(['SwatSprite', 'PickUpSprite', 'BringSpriteToSprite']);
  });
  it('the clever ones do it more often; the others leave it at a look', () => {
    const often = (mind: number): number => Array.from({ length: 400 }, (_, i) => carriedOut(ready(i + 1, mind), { mode: took })).filter((p) => p.includes('BringSpriteToSprite')).length / 400;
    // 10, 35 and 60 of 100 each time, up to three times
    for (const [mind, want] of [[0, 0.271], [50, 0.725], [100, 0.936]] as const) expect(Math.abs(often(mind) - want), `${mind}`).toBeLessThan(0.08);
    expect(Math.max(...Array.from({ length: 100 }, (_, i) => carriedOut(ready(i + 1, 0), {}).filter((p) => p === 'ReactToSound').length))).toBe(2);
  });
  it('does not try for ever', () => {
    const plans = carriedOut(ready(1, 100), { mode: () => Status.failed });
    expect(plans.filter((p) => p === 'PickUpSprite')).toHaveLength(8);
    const taken = ready(1, 100);
    taken.b.getSpriteHoldingSprite1 = () => taken.other.sprite;
    expect(carriedOut(taken, {})).toEqual([]);
  });
  it('looks for what is not there', () => {
    expect(carriedOut(ready(1), { order: Fetching.nothing })).toEqual(['ReactToSound', 'LookAroundAtToys']);
  });
});
