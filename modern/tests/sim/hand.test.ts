// What the hand does to a pet, in the game itself: stroking, picking up, throwing.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { HandledPet } from '@/sim/mind/brain';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import type { EngineSession } from '@play/adapter';
import { portAdapter } from '@play/port-adapter';
// (after the adapter: the faithful version's modules import each other in a circle that only works from there)
import { lookOfCursor } from '@/sim/scene/cursor';
import { pettedBall } from '@/sim/mind/petting';
import { Attr, CatAct, HandState, Species, State, Trait } from '@/sim/mind/words';
import { haveData } from '../helpers/port';

describe.skipIf(!haveData)('the hand and a pet', () => {
  let game: EngineSession & { ob: any }, cat: HandledPet, dog: HandledPet, run: any;
  const frames = async (n: number): Promise<void> => { for (let i = 0; i < n; i++) { await game.prepare(); game.step(); } };
  const start = async (seed = 1): Promise<void> => {
    game = await portAdapter().createSession({ seed, area: 'Family Room', pets: [{ breed: 'Calico', name: 'Cleo' }, { breed: 'Labrador', name: 'Rex' }] }) as typeof game;
    await frames(250);
    const pets = game.ob.allPets() as HandledPet[];
    cat = pets.find((b) => b.getAdjValue(Attr.species) === Species.cat)!;
    dog = pets.find((b) => b !== cat)!;
    run = game.ob.run;
  };
  beforeAll(() => start(), 60_000);
  afterEach(() => { vi.restoreAllMocks(); });

  /** The fixes belong to the session: this one plays by those. */
  const by = (fixes: Fixes): void => { game.ob.fixes = fixes; };
  const middle = (b: HandledPet): [number, number] => b.getSpriteLocation1(b.sprite);
  /** The hand is on the pet, wherever that goes, and the left button is down. */
  let ball = 0;
  const strokes = async (b: HandledPet, n: number): Promise<void> => {
    const back = (): [number, number] => b.getBallPoint(b.sprite, ball) as [number, number];
    game.pointer('move', ...back(), 'left');
    await frames(1);
    game.pointer('press', ...back(), 'left');
    for (let i = 0; i < n; i++) { const [x, y] = back(); game.pointer('move', x + (i >> 2) % 2 * 10 - 5, y, 'left'); await frames(1); }
  };
  /** Finds a place where it likes to be stroked. */
  const finds = async (b: HandledPet): Promise<void> => {
    for (ball = 0; ball < 60; ball++) {
      await strokes(b, 3);
      if (b.sm.cur === HandState.petted) return;
      await letsGo(b);
      await frames(60);
    }
    throw new Error('it likes nothing');
  };
  const letsGo = async (b: HandledPet): Promise<void> => { game.pointer('release', ...middle(b), 'left'); await frames(1); };

  it('strokes a pet: it is pleased, and happier the longer that goes on', async () => {
    let best = 0;
    for (let seed = 1; seed <= 6 && best < 3; seed++) {      // (one cat in four or so has had enough before it is that happy)
      if (seed > 1) await start(seed);
      await finds(cat);
      expect(cat.sm.cur).toBe(HandState.petted);
      expect(cat.petting.moods[0]).toBe(2);
      for (let i = 0; i < 15 && best < 3; i++) { await strokes(cat, 60); best = Math.max(best, ...cat.petting.moods); }
      await letsGo(cat);
    }
    expect(best).toBeGreaterThanOrEqual(3);
  }, 180_000);

  it('strokes a pet that sits on a ledge and never was stroked before', () => {
    dog.petting = { moods: [], from: null, before: 0 };
    const { sm } = dog, { cur } = sm;
    (sm as { cur: number }).cur = State.onLedge;
    const { shl } = dog, was = shl.leftDown, balls = Array.from({ length: 60 }, (_, i) => i);
    let at: [number, number] = [0, 0];
    vi.spyOn(dog, 'getSpriteLocation1').mockImplementation(() => at);
    vi.spyOn(dog, 'getIsBehindCase').mockReturnValue(false);    // (inside the case it could not be reached)
    shl.leftDown = 1;
    expect(balls.some((n) => { at = dog.getBallPoint(dog.sprite, n) as [number, number]; return pettedBall(dog) >= 0; })).toBe(true);
    const hand = lookOfCursor(run), moves = vi.spyOn(hand, 'pushStoredAction').mockImplementation(() => {});
    vi.spyOn(hand, 'isCursorStackEmpty').mockReturnValue(true);
    for (let i = 0; i < 6; i++) dog.handlePetting();
    expect(moves).toHaveBeenCalled();                        // the hand does what it does for a pet that is not in any mood yet
    expect(dog.sm.cur).toBe(State.onLedge);                  // and the pet stayed as it was
    shl.leftDown = was;
    (sm as { cur: number }).cur = cur;
  });

  it('OB-35: a happy pet that looks at the player does not look away in the same moment', async () => {
    for (const [fixes, does] of [[PORT_RULES, true], [APP_FIXES, false]] as const) {
      by(fixes);
      let looks = 0, away = 0;
      for (let i = 0; i < 1000; i++) {
        const calls: string[] = [];
        if (i % 30 === 0) { await strokes(cat, 1); if (cat.sm.cur !== HandState.petted) cat.newState(HandState.petted); }
        cat.petting.moods.fill(3);
        vi.spyOn(cat, 'lookAtUser').mockImplementation(() => { calls.push('user'); });
        vi.spyOn(cat, 'lookForward').mockImplementation(() => { calls.push('forward'); });
        await frames(1);
        if (calls[0] === 'user') { looks++; if (calls[1] === 'forward') away++; }
      }
      expect(looks).toBeGreaterThan(5);
      // (in another mood it only looks at the player, and once in a while it turns its head for another reason in that moment)
      expect(away / looks > 0.15).toBe(does);
    }
    await letsGo(cat);
  }, 120_000);

  /** Lets go of the cat above the middle of the floor while the hand moves that fast. */
  const drop = (dx: number, dy: number): number[] => {
    const { shl } = cat, acts: number[] = [], pushed = vi.spyOn(cat, 'pushCatAction').mockImplementation((act) => { acts.push(act); });
    const [x, y] = [600, 600];
    cat.drowsiness = 0;
    cat.alpoSetDrawPoint(x, y);
    Object.assign(shl, { handX: x, handY: y, handXBefore: x - dx, handYBefore: y - dy });
    vi.spyOn(cat, 'getSpriteRotation1').mockReturnValue(0);
    vi.spyOn(cat, 'areaHorizonAt').mockReturnValue(y);
    cat.newState(State.dropped);
    pushed.mockRestore();
    return acts;
  };
  it('OB-34: a cat thrown to the left turns in the air as one thrown to the right', () => {
    const turns = [CatAct.twistInAir, CatAct.twistInAirToo] as number[], down = (dx: number): boolean => drop(dx, 55).some((act) => turns.includes(act));
    const upwards = (dx: number): number => { drop(dx, -5); return cat.move; };
    by(PORT_RULES);
    expect([down(60), down(-60)]).toEqual([true, true]);
    expect([upwards(60), upwards(-60)]).toEqual([upwards(60), 0]);
    by(APP_FIXES);
    expect([down(60), down(-60)]).toEqual([true, true]);
    expect(upwards(-60)).toBe(upwards(60));
  });

  it('OB-370: a pet that is put down makes room for every other pet', () => {
    const others = [{ id: 'far' }, { id: 'near' }] as never[];
    for (const [fixes, sees] of [[PORT_RULES, false], [APP_FIXES, true]] as const) {
      by(fixes);
      vi.spyOn(cat, 'otherPets').mockReturnValue([]);
      vi.spyOn(cat, 'getOtherPetSprites').mockReturnValue(others);
      vi.spyOn(cat, 'hostAlpoOf').mockReturnValue(null);
      const rect = cat.getSpriteDrawRect1(cat.sprite);
      vi.spyOn(cat, 'getSpriteDrawRect1').mockImplementation((s) => ((s as { id?: string }).id === 'far' ? [0, 0, 1, 1] : rect));
      vi.spyOn(cat, 'setHeadTracking').mockImplementation(() => {});
      cat.newState(HandState.givesWay);
      expect(cat.tooClose).toBe(sees ? others[1] : null);
      vi.restoreAllMocks();
    }
  });

  it('carries a pet about, and puts it down', async () => {
    by(PORT_RULES);
    await start();
    const at = cat.getBallPoint(cat.sprite, cat.mapFromUBall(2)) as [number, number];
    game.pointer('move', ...at, 'left'); await frames(1);
    const now = cat.getBallPoint(cat.sprite, cat.mapFromUBall(2)) as [number, number];
    game.pointer('press', ...now, 'right'); await frames(2);
    expect(cat.sm.cur).toBe(State.held);
    expect(run === game.ob.run && cat.userGrabSprite).toBe(cat.sprite);
    game.pointer('move', 500, 300, 'left'); await frames(5);
    expect(Math.hypot(middle(cat)[0] - 500, middle(cat)[1] - 300)).toBeLessThan(150);
    game.pointer('release', 500, 300, 'right'); await frames(2);
    expect(cat.sm.cur).toBe(State.dropped);
    expect(cat.getGrabbing()).toBeNull();
    expect(cat.getTraitValue2(cat.sprite, Trait.kindness)).toBeGreaterThanOrEqual(0);
  }, 60_000);
});
