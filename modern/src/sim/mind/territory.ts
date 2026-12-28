// Cats and dogs mark what is theirs. The last two marks count, wherever they were made; another pet that comes by marks
// that place too.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { tdiv } from '../math/petmath';
import type { Brain } from './brain';
import { distance } from './directions';
import type { Point, Run } from './sprites';

interface Mark { whose: number; at: Point; strength: number; time: number }
const MOST = 2;
const MARKS = new WeakMap<object, Mark[]>();
/** All areas of a session have the same. */
function marksOf(run: Run): Mark[] {
  const where = run.session ?? run;
  let marks = MARKS.get(where);
  if (!marks) MARKS.set(where, marks = []);
  return marks;
}
const nameOf = (b: Brain): number => b.sprite.sid || b.spriteToken(b.sprite);

/** The mark of another pet that is strongest from where it is; null when there is none. */
export function strongestMark(b: Brain): Point | null {
  const here = b.getSpriteLocation1(b.sprite), me = nameOf(b);
  let best: Mark | null = null, most = 0;
  for (const mark of marksOf(b.pet.run)) {
    if (mark.whose === me) continue;
    const strength = Math.max(tdiv(mark.strength, Math.max(tdiv(distance(here, mark.at), 10), 1)), 1);
    if (strength > most) { best = mark; most = strength; }
  }
  return best && [...best.at];
}

/**
 * Its mark is there from now on, in the place of the older one when there are two. The original means that too, but it compares
 * the time of the first with the number of the pet that made the second, which is nearly always less: so the first two marks
 * of a session fill the list, and from then on only the second is ever replaced (OB-30).
 */
export function mark(b: Brain, at: Point, strength: number): void {
  const marks = marksOf(b.pet.run), made: Mark = { whose: nameOf(b), at: [...at], strength, time: b.frame() };
  if (marks.length < MOST) { marks.push(made); return; }
  const [first, second] = marks as [Mark, Mark];
  const replacesSecond = isOn(fixesOf(b.pet.run), 'OB-30') ? second.time < first.time : first.time === 0 || first.time > second.whose;
  marks[replacesSecond ? 1 : 0] = made;
}
