// What a pet does with a plush animal or a music box when it does not simply play with it.
import { areWeAsleep } from '@/sim/mind/goal-manager';
import { traitOf } from '@/sim/mind/feelings';
import { GoalToken } from '@/sim/mind/goal-tokens';
import type { Brain } from '@/sim/mind/brain';
import type { Thing } from '@/sim/mind/sprites';
import { CASE } from '@/sim/mind/sprites';
import { Goal, Priority, Trait } from '@/sim/mind/words';
import { isDog, NEARLY_ALWAYS, playing, toyDice } from './pet-goals';

/** One that sleeps wakes for it if it is lively; the timid ones mostly do. */
export function wakesFor(b: Brain): boolean {
  if (!areWeAsleep(b)) return true;
  const energy = traitOf(b, Trait.energy), playfulness = traitOf(b, Trait.playfulness), independence = traitOf(b, Trait.independence);
  let percent = 10;
  if (energy > 75 && playfulness < 25 && independence > 75) percent = 100;
  if (traitOf(b, Trait.confidence) < 50) percent = 75;
  if (energy < 25 && playfulness > 75 && independence < 25) percent = 2;
  return toyDice(b, 'moods').percent(percent);
}

const FOOD = 12;
/** Something to eat to bring to the toy: the best there is, here or in the open case. */
function food(b: Brain): Thing {
  const pet = playing(b), shelf = b.pet.run.case ? CASE : null, look = (where: Thing, least: number, most: number): Thing => pet.myGet1AlpoByAdj(false, where, FOOD, least, most, -1);
  const here = look(null, 0, 100);
  if (here !== null || !pet.isShelfHere()) return here;
  const there = look(shelf, 0, 100);
  if (there !== null && !b.isSpriteInStrongContainer1(there)) return there;
  const more = look(null, 1, 50);
  if (more !== null) return more;
  const last = look(shelf, 1, 50);
  return b.isSpriteInStrongContainer1(last) ? null : last;
}

const HOWL = 0x1f1;
/** It has something else in mind for the toy. `music`: that is what it hears. */
export function doSomethingElse(b: Brain, toy: Thing, music: boolean): void {
  const dice = toyDice(b, 'moods'), feels = (yes: boolean): boolean => yes && dice.percent(NEARLY_ALWAYS), cat = !isDog(b);
  const add = (goal: number, order = -1, order2 = -1, sp1 = toy, sp2: Thing = null): void => { b.gm.addGoal(new GoalToken(goal, Priority.urgent, sp1, sp2, order, order2, -1)); };
  const independent = feels(traitOf(b, Trait.independence) >= 50), afraid = feels(traitOf(b, Trait.confidence) < 50), finicky = music && feels(traitOf(b, Trait.finickiness) > 50);
  if (afraid) { add(Goal.RunAwayFromSprite, 0); return; }
  if (independent) {
    if (music && dice.percent(cat ? 10 : 30)) add(Goal.Emotional, HOWL, 1);
    else if (cat) add((music ? finicky : dice.percent(50)) ? Goal.SnubSprite : Goal.StalkAttackSprite);
    else add(dice.percent(20) ? Goal.BurySprite : Goal.ChaseSprite);
    return;
  }
  const treat = music ? null : food(b);
  if (treat !== null && dice.percent(50)) add(Goal.BringSpriteToSprite, 0, -1, treat, toy);
  else add(Goal.PlayWithSprite);
}
