// Jack O'Lantern: a ball, but one that says things, laughs in the dark now and then, and frightens pets.
import { EmotionToken } from '@/sim/mind/emotions';
import { brainOf } from '@/sim/mind/events';
import { traitOf } from '@/sim/mind/feelings';
import type { Brain } from '@/sim/mind/brain';
import { GoalToken } from '@/sim/mind/goal-tokens';
import { PetzMatch, getAdj } from '@/sim/mind/sprites';
import { Attr, Emotion, Goal, Kind, Priority, Show, Species, Trait } from '@/sim/mind/words';
import { toy, type ToyModule } from './describe';
import { everything, getGrabbing } from './hand';
import { Color } from './nature';
import { Sound, diceOf, playFoleySound, playSoundIndex } from './sounds';
import { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** Its lines; two more are laughs that go through and through. After a line it may say one or two more, so many frames later. */
const LINES = 9, LAUGHS = 2;
const SECOND = 14, THIRD = 28;
/** Frames that it is quiet at least when it is put down again and again; and from one time that it speaks up by itself to the next. */
const QUIET = 70, EVERY = 420;
const NEAR = 200;
/** What a pet does at the sound of a laugh. */
const TREMBLES = 0x1d9;

class Pumpkin extends Toy {
  /** The frame of its last line. */
  private spoke = 0;
  private laughs = false;
  private pets(run: ToyRun): Brain[] { return everything(run, 0, new PetzMatch()).map(brainOf).filter((brain) => brain !== null); }

  /** From the left or the right. */
  private say(run: ToyRun, t: ToySprite, lines = LINES): void {
    const dice = diceOf(run, t, 'lines'), line = dice.int(lines);
    playSoundIndex(run, t, line, false, 100, dice.int(2) ? 90 : -90);
  }

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (t.player!.empty()) t.player!.pushGroup(getGrabbing(t) != null ? 'GrabbedA' : 'RestingA');
    const dice = diceOf(run, t, 'lines'), since = run.tick - this.spoke;
    if (since === SECOND && dice.percent(50)) this.say(run, t);
    if (since === THIRD && dice.percent(50)) this.say(run, t, LINES + 1);
    if (run.tick % EVERY === 0 && dice.percent(50)) for (const pet of this.pets(run)) if (pet.getDistanceToSprite1(t) < NEAR) this.foley(run, t, Sound.putDown, -1);
    run.updateFilmstripAndRect(t);
  }

  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    const dice = diceOf(run, t, 'lines');
    if (kind === Sound.putDown && run.tick > this.spoke + QUIET && dice.percent(50)) {
      this.spoke = run.tick;
      this.laughs = dice.percent(10);
      if (this.laughs) playSoundIndex(run, t, dice.int(LAUGHS) + LINES + 1);
      else this.say(run, t);
      this.frighten(run, t);
    } else if (kind === Sound.pickedUp && dice.percent(25)) {
      this.say(run, t);
      this.laughs = false;
      this.frighten(run, t);
    }
    playFoleySound(run, t, kind, stuff);
  }

  /** Confident pets get angry at it, others run off, or come to look. */
  private frighten(run: ToyRun, t: ToySprite): void {
    const dice = diceOf(run, t, 'fright');
    for (const pet of this.pets(run)) {
      if (pet.behindDoor || !pet.gm.processing || pet.gm.activeGoalToken().priority >= Priority.must || pet.getIsNewborn() || pet.babyId !== -1) continue;
      const wish = (goal: number, priority: number = Priority.urgent, ...more: number[]): void => { pet.gm.addGoal(new GoalToken(goal, priority, t, null, ...more)); };
      if (traitOf(pet, Trait.confidence) >= 75 && dice.percent(pet.mapTraitToRange(Trait.confidence, 0, 50))) {
        pet.emotions.addEmotion(new EmotionToken(Emotion.angry, t, t, 0, 100));
        if (dice.percent(25) && getAdj(pet.sprite, Attr.species) === Species.dog) wish(Goal.BurySprite);
      } else if (this.laughs || !dice.percent(pet.mapTraitToRange(Trait.confidence, 50, 90))) {
        wish(Goal.Sprayed, Priority.now, this.laughs ? TREMBLES : Show.shakesOff, 0);
        pet.detachSprites(-1, 666);
        pet.emotions.addEmotion(new EmotionToken(Emotion.afraid, t, t, 0, this.laughs ? 100 : 99));
      } else {
        const goal = [Goal.WatchObject, Goal.FollowSprite, Goal.InvestigateSprite, Goal.InvestigateSprite][dice.int(4)]!;
        if (goal === Goal.FollowSprite) wish(goal, Priority.urgent, 150, 1, 0); else wish(goal);
      }
    }
  }
}

export const PUMPKINS: Record<string, ToyModule> = {
  "Jack O'Lantern": toy(Pumpkin, { nature: { kind: Kind.ball, color: Color.orange, stuff: 27, size: [40, 50], weight: [40, 50], roughness: [30, 40], treat: [45, 55], chewy: [55, 65], soft: [10, 20],
    throwable: [90, 100], bouncy: [25, 35], rolls: [15, 25], rideable: [50, 60] } }),
};
