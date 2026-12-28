// Plush animals: a cat, a dog and a parrot. They sound when something comes near that such an animal would have
// something to say to. A pet that plays with one has a script for that, which comes with the toy, and a
// goal and a plan (plush-goals.ts) that are made known to the pets when the toy is made.
import { Attr, Event, Kind, Stuff, Type } from '@/sim/mind/words';
import { getAdj, isMouse, type Sprite } from '@/sim/mind/sprites';
import { classOf, type ToyModule } from './describe';
import { overlap } from './geometry';
import { everything } from './hand';
import { Color, type Nature } from './nature';
import { LentScripts, loadLent, type Lent } from './pet-goals';
import { registerPlushPlay, type PlushPlay } from './plush-goals';
import { Sound, diceOf, playSoundIndex } from './sounds';
import { Toy } from './toy';
import type { Io, ToyRun, ToySprite } from './types';

/** So many frames something has to be near it before it says something. */
const PATIENCE = 14;
const PLUSH = { stuff: Stuff.cloth, size: [65, 75], weight: [65, 75], roughness: [28, 32], treat: [65, 75], chewy: [90, 100], soft: [55, 65], cuddly: [55, 65], bouncy: [25, 35] } as const satisfies Nature;
/** What a cat and a dog have to say to a bowl. */
const FOOD = 2, WATER = 3;

abstract class Plush extends Toy {
  static override GRAB_CURS = 5;
  /** The pets' side of it. */
  static PLAY: PlushPlay;
  static LENT: Lent;
  /** How many frames it is quiet after each of its sounds. */
  static QUIET: readonly number[] = [];
  static async preload(io: Io): Promise<void> { await loadLent(io, this.LENT); }
  protected get kind(): typeof Plush { return this.constructor as typeof Plush; }

  protected near = 0;
  protected quiet = 0;
  /** The numbers under which the pets know them. */
  plan = -1;
  state = -1;
  readonly scripts = new LentScripts(this.kind.LENT);

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    Object.assign(this, registerPlushPlay(run, this.kind.PLAY));
  }
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    if (this.quiet !== 0) this.quiet--;
    else this.listen(run, t);
  }
  protected abstract listen(run: ToyRun, t: ToySprite): void;
  /** It says this, and all pets look. */
  protected say(run: ToyRun, t: ToySprite, sound: number): void {
    this.quiet = this.kind.QUIET[sound]!;
    playSoundIndex(run, t, sound);
    run.event(t, 'petEvent', Event.sight);
  }

  protected abstract move(run: ToyRun, t: ToySprite): string;
  override setUsed(run: ToyRun, t: ToySprite): void {
    if (t.player?.empty()) t.player.pushGroup(this.move(run, t));
    this.foley(run, t, Sound.putDown, -1);
  }
  /** Now and then it says something when it is handled. */
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    const dice = diceOf(run, t, 'sounds');
    if ((kind === Sound.pickedUp || kind === Sound.putDown || kind === Sound.used) && dice.percent(20) && this.quiet <= 0) this.say(run, t, dice.int(this.kind.QUIET.length));
    super.foley(run, t, kind, stuff);
  }
}

/** The cat and the dog. Their sounds: 0 for what they like best, and 1 when it has gone; 2 and 3 for a bowl of food and of water, 4 when that has gone; 5 for a brush. */
abstract class Pet extends Plush {
  private said: number | null = null;
  protected abstract answerTo(thing: Sprite): number | null;
  protected toBowl(bowl: Sprite): number | null {
    const stuff = getAdj(bowl, Attr.stuff);
    return stuff === Stuff.water ? WATER : stuff >= 0 && stuff <= 3 ? FOOD : null;
  }

  protected override listen(run: ToyRun, t: ToySprite): void {
    for (const thing of everything(run).reverse()) {
      const answer = overlap(thing.rect, t.rect) ? this.answerTo(thing) : null;
      if (answer === null) continue;
      if (this.near < PATIENCE) this.near++;
      else this.say(run, t, this.said = answer);
      return;
    }
    this.near = 0;
    if (this.said === 0) playSoundIndex(run, t, 1);
    else if (this.said === FOOD || this.said === WATER) playSoundIndex(run, t, 4);
    this.said = null;
  }
  protected override move(run: ToyRun, t: ToySprite): string { return `Chew${'ABC'[diceOf(run, t, 'moves').int(3)]}`; }
}
class PlushCat extends Pet {
  protected override answerTo(thing: Sprite): number | null {
    if (getAdj(thing, Attr.type) === Type.pet) return isMouse(thing) ? 0 : null;
    if (getAdj(thing, Attr.type) !== Type.toy) return null;
    const kind = getAdj(thing, Attr.kind);
    return kind === Kind.bowl ? this.toBowl(thing) : kind === Kind.brush ? 5 : null;
  }
}
class PlushDog extends Pet {
  protected override answerTo(thing: Sprite): number | null {
    const kind = getAdj(thing, Attr.kind);
    return kind === Kind.bone ? 0 : kind === Kind.bowl ? this.toBowl(thing) : kind === Kind.brush ? 5 : null;
  }
}

const PARROT_FOOD = 63;
const PARROT_MOVES = ['DroppedA', 'BlinkLeft', 'BlinkStraight', 'TurnLeft', 'TurnRight', 'TurnRight', 'LeanLeft', 'DroppedA', 'LeanRight', 'LeanRight', 'SquawkLeft'];
/** It says what comes to its mind. */
class PlushParrot extends Plush {
  protected override move(run: ToyRun, t: ToySprite): string { return PARROT_MOVES[diceOf(run, t, 'moves').int(PARROT_MOVES.length)]!; }

  /** To a bowl, to a brush, and now and then to a pet: once one of those has annoyed it, to all that is near. */
  protected override listen(run: ToyRun, t: ToySprite): void {
    let annoyed = false;
    for (const thing of [...run.area].reverse()) {
      if (thing === null || !overlap(thing.rect, t.rect)) continue;
      const type = getAdj(thing, Attr.type), kind = getAdj(thing, Attr.kind);
      if (type === Type.pet) annoyed = diceOf(run, t, 'moods').percent(10) || annoyed;
      else if (type !== Type.toy) continue;
      if (kind !== Kind.bowl && kind !== Kind.brush && kind !== PARROT_FOOD && !annoyed) continue;
      if (this.near < PATIENCE) { this.near++; return; }
      const sound = diceOf(run, t, 'sounds').int(this.kind.QUIET.length);
      this.quiet = this.kind.QUIET[sound]!;
      t.player!.pushGroup(this.move(run, t));
      playSoundIndex(run, t, sound);
      run.event(t, 'petEvent', Event.sight);
      return;
    }
  }
  override setUsed(run: ToyRun, t: ToySprite): void {
    if (t.player?.empty()) t.player.pushGroup(this.move(run, t));
    const dice = diceOf(run, t, 'sounds');
    if (dice.percent(40)) playSoundIndex(run, t, dice.int(this.kind.QUIET.length));
    else this.foley(run, t, Sound.putDown, -1);
  }
}

const PLUSH_CAT = 38, PLUSH_DOG = 39, PLUSH_PARROT = 71;
const lent = (animal: string, letter: string): Lent => ({ folder: `Toyz/${animal}_Plush`, name: `CHEW_${letter}1` });
export const PLUSH_ANIMALS: Record<string, ToyModule> = {
  'Catz Plush': { T: classOf(PlushCat, { fields: { QUIET: [50, 30, 35, 35, 20, 20], LENT: lent('Catz', 'C'),
    PLAY: { kind: PLUSH_CAT, goal: [0x4e91, 'catPlushToy_behavior'], plan: 'catPlushToy_plan', gently: 100000, drops: [0x61fe, 'StateCatPlushToyDropSprite'] } satisfies PlushPlay },
  nature: { kind: PLUSH_CAT, color: Color.orange, ...PLUSH } }) },
  'Dogz Plush': { T: classOf(PlushDog, { fields: { QUIET: [65, 20, 35, 45, 15, 45], LENT: lent('Dogz', 'D'),
    PLAY: { kind: PLUSH_DOG, goal: [0x4e92, 'dogPlushToy_behavior'], plan: 'DogPlushToy_plan', gently: 100000 } satisfies PlushPlay }, nature: { kind: PLUSH_DOG, color: Color.brown, ...PLUSH } }) },
  'Parrot Plush': { T: classOf(PlushParrot, { fields: { QUIET: [50, 50, 55, 25, 25, 50], LENT: lent('Parrot', 'P'),
    PLAY: { kind: PLUSH_PARROT, goal: [0x4e97, 'parrotPlushToy_behavior'], plan: 'parrotPlushToy_plan', gently: 100002 } satisfies PlushPlay }, nature: { kind: PLUSH_PARROT, color: Color.blue, ...PLUSH } }) },
};
