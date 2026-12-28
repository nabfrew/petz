// A pet that has got out of sight comes back by itself, whatever it was doing.
import { tdiv } from '../math/petmath';
import { overlap } from '../toys/geometry';
import { Reset } from '../body/script-player';
import type { Brain } from './brain';
import { directionTo } from './directions';
import { areWeAsleep } from './goal-manager';
import { Goal, Move } from './words';

/** A dog rolls over in its sleep. */
const ROLL_OVER = 188;

/** Whether it is about to come back now: once for every time that happened is set to 0. A baby calls its mother, and a mother fetches hers first. */
export function comeBackOnScreen(b: Brain): boolean {
  const { run } = b.pet, screen = run.playpen;
  let [left, top, right, bottom] = b.getSpriteDrawRect1(b.sprite);
  if (right - left > 20) { left += 10; right -= 10; }
  if (bottom - top > 20) { top += 10; bottom -= 10; }
  if (overlap([left, top, right, bottom], screen) || b.happened) return false;
  b.happened = 1;

  let baby: Brain | null = null, fetches = false;
  if (b.getIsNewborn()) {
    if (!b.carriedBy) { b.iLoveYouMom(Goal.CarryPet); return false; }
  } else if (b.babyId !== -1) {
    baby = b.findPetById(b.babyId);
    const its = baby?.sprite ?? null;
    if (its !== (b.getPetIAmCarrying() || null)) {
      if (overlap(b.getSpriteDrawRect1(its), screen)) return false;
      fetches = true;
    } else baby = null;
  }

  const here = b.getSpriteLocation1(b.sprite), [x0, y0, x1, y1] = screen, far = b.reach;
  const outX = right < x0 ? x0 + far : left > x1 ? x1 - far : null, outY = bottom < y0 ? y0 + far : top > y1 ? y1 - far : null;
  const there: [number, number] = [outX ?? here[0], outY ?? here[1]];
  b.rotation = directionTo(here, there);
  if (fetches && (outX !== null || outY !== null) && b.carryBaby()) {
    b.pushUAction(Move.fetchBaby);
    baby?.gm.deleteAllGoalsBeyondIndex(-1, false);
    return true;
  }
  b.resetStack(Reset.AtOnce, 5);
  b.vm.suppress = 1;
  if (b.adjSpecies === 1 && areWeAsleep(b)) {
    let [x, y] = b.getDrawPoint();
    b.eyes('closed');
    const w = tdiv(b.reach, 2), h = tdiv(b.height, 2);
    if (right - 10 < x0) x -= w; else if (left + 10 > x1) { x += w; y += w; }
    if (bottom - 10 < y0) { x -= h; y -= h; } else if (top + 10 > y1) { x += h; y += h; }
    b.setDrawPoint(x, y);
    b.vm.pushStoredAction(ROLL_OVER, -1);
  } else b.pushUAction(b.getIsAdult() ? Move.run : Move.scamper);
  return true;
}
