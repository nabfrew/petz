// The place a thing is held by: that goes where the hand is, or to the mouth of a pet. Apart from handled.ts and
// hand.ts, because the mind asks for it while those are being loaded.
import type { BodyState } from '@/sim/body/body-state';
import type { Rect } from '@/sim/body/frames';
import type { ScriptPlayer } from '@/sim/body/script-player';
import { CURSOR, getAdj, isPet, type Point, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Attr } from '@/sim/mind/words';
import { half, middle } from './geometry';
import type { BallBody, ToyRun, ToySprite } from './types';

/** The pet that has it between its teeth or paws. */
export function holderPet(_run: unknown, t: Sprite): Sprite | null {
  const carrier = (t.vars as { carrier?: Thing } | undefined)?.carrier ?? null;
  return isPet(carrier) ? carrier : null;
}

/** What the faithful version's brain has of holding: the ball of a pet that what it holds is at. */
interface Holding { hangsFrom?: unknown; holdsBy?: number | null; mapFromUBall(which: number): number }
const holdingOf = (pet: Sprite): Holding | null => (pet as unknown as { pet: { brain?: Holding | null } }).pet.brain ?? null;
/** One of the balls every pet has: its jaw. */
const JAW = 3;

/** Of something that is made of balls: one of them, or the middle. */
export function scriptHoldPoint(thing: Sprite): Point {
  const { ballz } = thing as ToySprite;
  if (ballz && ballz.vm !== null) {
    const ball = (thing.vars as { holdingBall?: number | null }).holdingBall ?? -1;
    return ball > -1 ? (ballz as BallBody).ballOffset(ball) : middle(thing.rect);
  }
  if (!isPet(thing)) return middle(thing.rect);
  const holding = holdingOf(thing), ball = (holding && holding.hangsFrom != null ? holding.holdsBy : null) ?? -1;
  if (!(ball > -1)) return middle(thing.rect);
  const { vm } = thing.pet as unknown as { vm: ScriptPlayer & { nbs: BodyState } };
  return vm.fd.ballPoint(vm.nbs, thing.rect as Rect, ball) as Point;
}

/** Where in the frame of its pictures a toy is held, unless its class says otherwise. */
const MAGIC: Point = [128, 90];
/** What a pet has in its mouth by the upper edge is held so far below that. */
const BELOW = 10;

export function holdPoint(run: ToyRun, thing: Sprite | typeof CURSOR): Point {
  if (thing === CURSOR) return run.cursorPoint();
  const { player, strip } = thing as ToySprite;
  if (isPet(thing) || !player || getAdj(thing, Attr.body) === 100) return scriptHoldPoint(thing);
  const [x, y] = middle(thing.rect), pet = holderPet(run, thing), holding = pet && holdingOf(pet);
  if (holding && holding.holdsBy === holding.mapFromUBall(JAW)) return [x, thing.rect[1] + BELOW];
  const [magicX, magicY] = (run.beh[thing.id]?.constructor as { HOLD_MAGIC?: Point } | undefined)?.HOLD_MAGIC ?? MAGIC, picture = strip!.bounds(player.cur);
  return [magicX - half(picture[0], picture[2]) + x, magicY - half(picture[1], picture[3]) + y];
}
