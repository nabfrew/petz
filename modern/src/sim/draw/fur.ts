// What happens to a body's balls while it plays: fur that is ruffled or wet, and balls that are shown or hidden.
import { Area } from '../looks/body-parts';
import { MOST_BALLS, type Looks } from '../looks/looks';
import type { Thing } from '../mind/sprites';

type HasLooks = { readonly drawer?: { readonly L?: Looks | null } | null } | null | undefined;

/** Makes a ball more ragged by `more`; not what is worn. */
export function ruffle(looks: Looks, ball: number, more: number): void {
  const area = looks.bodyArea[ball];
  if (area === Area.Extra || area === Area.ExtraHead || looks.clothing?.flags?.[ball]) return;
  (looks.extraFuzz ??= new Array<number>(MOST_BALLS).fill(0))[ball] = more;
}
export function smooth(looks: Looks): void { looks.extraFuzz?.fill(0, 0, looks.numBallz + looks.numAddBallz); }

/** Of a pet or a toy with a body. */
export function showBall(sprite: Thing | undefined, ball: number, show: boolean | number): void {
  if (!sprite || typeof sprite !== 'object') return;
  const looks = ((sprite.pet ?? sprite.ballz) as HasLooks)?.drawer?.L;
  if (looks) looks.omit[ball] = !show;
}

/** The looks of a brain's pet; null in a test without any. */
export const looksOf = (brain: { readonly pet?: HasLooks } | null | undefined): Looks | null => brain?.pet?.drawer?.L ?? null;
