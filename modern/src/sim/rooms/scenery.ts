// What pieces of scenery have in common.
import { clickTaken, inHand } from '@/sim/toys/hand';
import { contains, shifted } from '@/sim/toys/geometry';
import type { Rect } from '@/sim/mind/sprites';
import type { Fixture, RoomRun, RoomSession } from './room';

/** The hand has just pressed its button, and nobody has taken that click yet. */
export const freshClick = (run: RoomRun): boolean => run.mouse != null && inHand(run as never) === null && !clickTaken(run as never);
export const isUnderHand = (run: RoomRun, rect: Rect): boolean => run.mouse != null && contains(rect, run.mouse);
export const clickedOn = (run: RoomRun, rect: Rect): boolean => freshClick(run) && isUnderHand(run, rect);

/** Where a part of a picture is on the screen: strips have separate pictures for knobs and doors. */
export function partRect(p: Fixture, group: string): Rect {
  const now = p.strip.bounds(p.player.cur);
  return shifted(p.strip.bounds(p.strip.commentIndex(group)), p.rect[0] - now[0], p.rect[1] - now[1]);
}

/** Starts the pictures of a group from the first one, at the place the strip was drawn for; says where that is. */
export function showFrom(p: Fixture, group: string): Rect {
  const first = p.strip.commentIndex(group);
  if (first >= 0) p.player.jumpCut(first);
  p.player.pushGroup(group);
  return p.strip.bounds(first);
}

/** Something of a piece of scenery that is kept between visits and games, such as "Fire 1000's Burn". */
const keyOf = (p: Fixture, what: string): string => `${p.vars.name} ${p.sid}'s ${what}`;
export function recall<T>(run: RoomRun, p: Fixture, what: string, unset: T): T {
  p.sid ??= run.session.newSessionId(1000);
  return run.session.reg.get(keyOf(p, what), unset);
}
export const keep = (ob: RoomSession, p: Fixture, what: string, value: unknown): void => ob.reg.set(keyOf(p, what), value);
