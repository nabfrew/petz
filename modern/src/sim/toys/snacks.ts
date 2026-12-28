// Things to eat with something of their own to them: cheese, of which mice break off crumbs, and sweets with a
// message on them.
import { tellOfToy, tipsOfToy } from '../session/tips';
import { Box, CARDBOARD, Treat } from './box';
import { classOf, type ToyModule } from './describe';
import { justTaken, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { middle } from './geometry';
import { moveTo } from './moving';
import { Color, giveNature } from './nature';
import { diceOf } from './sounds';
import { stateOf } from './state';
import { preloadStrip, wearStrip } from './strips';
import { Toy } from './toy';
import type { Io, ToyRun, ToySprite } from './types';

// ---------------------------------------------------------------- cheese

const CHEESE = 14, CRUMB = 15, CHEESY = 7;
const CRUMBS = 'CRUM_C1';

class Cheese extends Toy {
  /** (Mice ask for one, and carry it home.) */
  getNewCrum(run: ToyRun, t: ToySprite): ToySprite {
    const crumb = run.dllNew(t.toy, 1);
    run.initToy(crumb, true);
    moveTo(crumb, middle(t.rect));
    return crumb;
  }
}

class Crumb extends Toy {
  static nameOf(): string { return 'Cheese Crumb'; }
  static preload(io: Io, _run: ToyRun, cheese: string): Promise<void> { return preloadStrip(io, cheese, CRUMBS); }
  /** Which of the two it looks like. */
  private look: 'A' | 'B' = 'A';

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).caseable = stateOf(t).saveable = false;
  }
  override initResources(run: ToyRun, t: ToySprite): void { wearStrip(run, t, CRUMBS); }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    this.look = diceOf(run, t, 'looks').int(2) ? 'B' : 'A';
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, `Grabbed${this.look}`); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void { toyRunClicksDropped(run, this, t, `Dropped${this.look}`, `Resting${this.look}`); }
}

// ---------------------------------------------------------------- candy hearts

const HEARTS = [{ strip: 'TREA_H1', color: Color.pink }, { strip: 'TREA_H2', color: Color.white }, { strip: 'TREA_H3', color: Color.yellow }] as const;

/** Whoever takes it reads what is on it. */
class CandyHeart extends Treat {
  static override nameOf(): string { return 'Candy Heart'; }
  static override async preload(io: Io, _run: ToyRun, box: string): Promise<void> { for (const { strip } of HEARTS) await preloadStrip(io, box, strip); }
  private heart: (typeof HEARTS)[number] = HEARTS[0];
  private message = 0;

  override initResources(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'looks');
    this.heart = HEARTS[dice.int(HEARTS.length)]!;
    wearStrip(run, t, this.heart.strip);
    this.message = dice.int((tipsOfToy(run, t) as unknown[]).length);
  }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    if (first) giveNature(run, this, t, { color: this.heart.color });
    super.initExtra(run, t, first);
  }
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    if (justTaken(t)) tellOfToy(run, t, this.message);
  }
}

const SWEET = 5, TREAT_BOX = 32, TREAT = 33;
export const SNACKS: Record<string, ToyModule> = {
  Cheese: {
    T: classOf(Cheese, { nature: { kind: CHEESE, color: Color.yellow, stuff: CHEESY, size: [35, 45], weight: [35, 45], roughness: [28, 32], treat: [90, 100], food: 100, nutritious: [90, 100],
      chewy: [15, 25], soft: [35, 45], bouncy: [15, 25] } }),
    CLASSES: { 1: classOf(Crumb, { nature: { kind: CRUMB, color: Color.yellow, stuff: CHEESY, size: [5, 15], weight: [5, 15], roughness: [28, 32], treat: [85, 95], food: 100, nutritious: [90, 100],
      chewy: [15, 25], soft: [35, 45], bouncy: [15, 25] } }) },
  },
  'Candy Hearts': {
    T: classOf(Box, { sounds: CARDBOARD, nature: { kind: TREAT_BOX, color: Color.brown, stuff: SWEET, size: [55, 65], weight: [55, 65], roughness: [28, 32], treat: [90, 100], chewy: [15, 25], bouncy: [5, 15] } }),
    CLASSES: { 1: classOf(CandyHeart, { nature: { kind: TREAT, stuff: SWEET, size: [5, 10], weight: [5, 15], roughness: [28, 32], treat: [90, 100], food: 100, nutritious: [90, 100], soft: [15, 25],
      bouncy: [15, 25], love: 5 } }) },
  },
};
