// The snowball: the snow field (rooms/snow-scene.ts) makes it in the hand, where it may grow, and it bursts on what it hits.
import type { Brain } from '@/sim/mind/brain';
import { brainOf } from '@/sim/mind/events';
import { extendRegistry, registerGoal } from '@/sim/mind/goal-registry';
import { GoalToken, Status } from '@/sim/mind/goal-tokens';
import { F_AREAS, isPet, isToy, type Run, type Sprite } from '@/sim/mind/sprites';
import { Attr, Priority, Stuff } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { contains, middle, overlap } from './geometry';
import { distance, everything, getGrabbing, runClicks, toyRunClicksGrabbed } from './hand';
import { announceLetGo } from './handled';
import { across } from './heading';
import { Color } from './nature';
import { EVERYTHING, PORT, toyDice } from './pet-goals';
import { horizonAt } from './place';
import { Sound, diceOf, playSoundIndex } from './sounds';
import { stateOf } from './state';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

const SNOWBALL = 51;
const Phase = { new: 0, grows: 1, flies: 2, lies: 3, ready: 4, bursts: 5 } as const;
/** The hand has to pull it that far in a frame for it to become a big one; it can so long, in turns of its pictures. */
const PULL = 20, CHANCES = 14;
const SLOW = 1, BURSTS_FROM = 3;
/** It bursts on what stands across its way: it flies this flat at least, and so much faster than that (squared). */
const FLAT = 0.707, CLOSING = 256;
/** What is small, or can be thrown, it flies past; and what is this big or heavy it does not move. */
const SMALL = 40, LIGHT = 70, HEAVY = 90;
/** Its sounds, from the first to the last. */
const Sounds = { lands: [0, 1], bursts: [2, 5], made: [6, 9], taken: [10, 11] } as const;

class Snowball extends Toy {
  static override GRAB_CURS = 5;
  private phase: number = Phase.new;
  private big = false;
  private chances = 0;
  private goal = -1;
  /** Its pictures come in two sizes. */
  private pictures(name: string): string { return name + (this.big ? 'B' : 'A'); }
  private show(t: ToySprite, ...names: string[]): void { t.player!.reset(false); this.then(t, ...names); }
  private then(t: ToySprite, ...names: string[]): void { for (const name of names) t.player!.pushGroup(this.pictures(name)); }
  private noise(run: ToyRun, t: ToySprite, [from, to]: readonly [number, number]): void { playSoundIndex(run, t, diceOf(run, t, 'sounds').range(from, to)); }

  override initResources(_run: ToyRun, t: ToySprite): void { t.frame = t.player!.cur = t.strip!.commentIndex('GrowingA'); }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    this.goal = registerGoal(run as unknown as Run, PORT, 0x4ea0, 'snowball_hitBySnowball', [0, 0, 1, 0, 1, 0, 0, 1], isHit);
  }
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind === Sound.pickedUp) this.noise(run, t, Sounds.taken);
    else if (kind === Sound.putDown || kind === Sound.hits) { this.surfaceContactSound(run, t); this.noise(run, t, Sounds.lands); }
    else super.foley(run, t, kind, stuff);
  }

  override remInHostExtra(run: ToyRun, t: ToySprite): void { super.remInHostExtra(run, t, this.pictures('Grabbed'), this.pictures('Resting')); }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, this.pictures('Grabbed')); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void {
    announceLetGo(run, this, t);
    this.phase = Phase.flies;
    this.show(t, 'Throw');
  }

  /** In the hand: it grows when it is pulled through the snow. */
  override click(run: ToyRun, t: ToySprite): void {
    runClicks(run, this, t);
    if (this.phase !== Phase.grows || getGrabbing(t) === null || !t.player!.empty()) return;
    this.chances++;
    const [x, y] = middle(t.rect), horizon = horizonAt(run, x);
    if (distance(run as never) > PULL && y > horizon) {
      this.big = true;
      this.then(t, 'Growing', 'Grabbed');
      run.updateFilmstripAndRect(t);
      this.phase = Phase.ready;
    } else if (y < horizon || this.chances > CHANCES || diceOf(run, t, 'growing').percent(50)) this.phase = Phase.ready;
  }

  override update(run: ToyRun, t: ToySprite): void {
    if (this.phase === Phase.new) { this.show(t, 'Growing'); this.noise(run, t, Sounds.made); this.phase = Phase.grows; }
    super.update(run, t);
    if (getGrabbing(t) === null) {
      if (this.phase === Phase.flies) this.fly(run, t);
      else if (this.phase === Phase.bursts && t.player!.empty()) this.setShouldIBeDeleted(run, t);
    }
    run.updateFilmstripAndRect(t);
  }
  private fly(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t), hit = this.whatItHits(run, t), [x, y] = middle(t.rect);
    if (s.bounced) { this.show(t, 'Dropped', 'Resting'); return; }
    if (s.speed < SLOW && horizonAt(run, x) > y) { this.phase = Phase.lies; this.show(t, 'Dropped', 'Resting'); return; }
    if (hit && s.speed > BURSTS_FROM) {
      if (!isPet(hit) && isToy(hit) && this.of(run, hit, Attr.size) < HEAVY && this.of(run, hit, Attr.weight) < HEAVY) run.beh[hit.id]!.setUsed(run, hit as ToySprite, t);
      this.burst(run, t);
      if (isPet(hit)) this.surprise(run, hit);
      return;
    }
    if (!t.player!.empty()) return;
    if (s.speed < SLOW) { this.phase = Phase.lies; this.then(t, 'Resting'); } else this.then(t, 'Throw');
  }
  private burst(run: ToyRun, t: ToySprite): void {
    const s = stateOf(t), left = across(s.heading, 1) < 0;
    s.speed = 0;
    this.phase = Phase.bursts;
    this.show(t, left ? 'SplatLeft' : 'SplatRight');
    this.noise(run, t, Sounds.bursts);
  }
  private surprise(run: ToyRun, pet: Sprite): void {
    const b = brainOf(pet) as unknown as Brain | null;
    if (!b || b.behindDoor || !b.gm.processing || b.getIsNewborn()) return;
    extendRegistry(b.gm.registry, run as unknown as Run);
    b.gm.addGoal(new GoalToken(this.goal, Priority.now, null, null, -1, -1, -1));
  }

  private of(run: ToyRun, thing: Sprite, attr: number): number { return run.beh[thing.id]!.getAdj(thing as ToySprite, attr); }
  private whatItHits(run: ToyRun, t: ToySprite): Sprite | null {
    const { speed, heading } = stateOf(t), at = middle(t.rect), shelf = run.case?.s ?? null;
    if (Math.abs(across(heading, 1)) < FLAT) return null;
    const isInTheWay = (thing: Sprite): boolean => {
      if (thing === shelf) return overlap(t.rect, thing.rect);
      if (isPet(thing)) return contains(thing.rect, at);
      return isToy(thing) && !!(run.beh[thing.id] as { getPhysical?(run: ToyRun, t: Sprite): boolean } | undefined)?.getPhysical?.(run, thing) && this.of(run, thing, Attr.throwable) < LIGHT
        && this.of(run, thing, Attr.size) > SMALL && overlap(t.rect, thing.rect);
    };
    return everything(run, F_AREAS).find((thing) => {
      if (thing === t || !isInTheWay(thing)) return false;
      const its = stateOf(thing), both = across(heading - its.heading, its.speed) * speed;
      return speed * speed + its.speed * its.speed - 2 * both > CLOSING;
    }) ?? null;
  }
}

/** What a pet does that it has hit: it lets go of what it has, shows its fright, and then shakes itself. */
const SHOWS = 0x36, FRIGHT = 0x1d9, SHAKES = 0x1ca;
function isHit(b: Brain, g: GoalToken): void {
  if (g.status === Status.fresh) {
    g.pt.plan = SHOWS;
    if (g.stage === 0) {
      if (toyDice(b, 'snowball').percent(75)) b.detachSprites(10, EVERYTHING);
      g.pt.move = FRIGHT;
    } else if (g.stage === 1) {
      g.givesWay = 1;
      g.priority = Priority.must;
      Object.assign(g.pt, { move: SHAKES, busy: 0, makesRoom: 0 });
    }
  } else if (g.status === Status.succeeded) {
    if (g.stage >= 1) { g.status = Status.over; return; }
    g.stage += 1;
    b.gm.activeGoalToken().status = Status.fresh;
    b.gm.updateGoals();
  } else if (g.status === Status.failed) g.status = Status.over;
}

export const SNOWBALLS: Record<string, ToyModule> = {
  Snowballz: toy(Snowball, { nature: { kind: SNOWBALL, color: Color.white, stuff: Stuff.water, size: [20, 30], weight: [15, 25], treat: [0, 10], soft: [20, 25], throwable: [90, 100], bouncy: [0, 10],
    rolls: [15, 25], roughness: [40, 50] } }),
};
