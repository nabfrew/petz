// Putting clothes on a pet and taking them off by hand. Meanwhile it stays where it is on the screen, although a hat
// makes the rectangle around it higher: the ball that it stands or sits on does not move.
import { getBallPoint } from '../body/frame-rect';
import type { BodyState } from '../body/body-state';
import type { BallzBody } from '../body/ballz-body';
import { Area } from '../looks/body-parts';
import { xround } from '../math/petmath';
import type { Point, Rect } from '../mind/sprites';
import { shifted } from '../toys/geometry';
import type { Garment } from './garment';
import { labelOf } from './labels';
import { Outfit, ballsChanged, type Label, type Wearer } from './outfit';
import type { Kit } from './wardrobe';

/** As much of a pet as this needs. */
export interface Dressable {
  readonly drawer: Wearer;
  readonly s: { rect: Rect };
  readonly vm: { readonly nbs: BodyState; readonly cbs: BodyState; getGlueBall(ball: number): number };
  setDrawRect(rect: Rect): void;
}

function inPlace(pet: Dressable, change: () => void): void {
  const { drawer, vm, s } = pet, where = (): Point => getBallPoint(drawer.xb, vm.cbs, s.rect, vm.getGlueBall(-1));
  const [x, y] = where();
  change();
  ballsChanged(drawer);
  const [x2, y2] = where();
  pet.setDrawRect(shifted(s.rect, x - x2, y - y2));
}

/** The ball of the body that it is on, or on first. */
const ballUnder = (g: Garment): number => (g.kind === 'flat' ? g.balls[0]?.[0] : Math.abs(g.balls[0]?.base ?? 0)) ?? 0;

/** Puts on the one of these whose place is free and nearest to `at`. False: there is none. */
export function putOnNearest(pet: Dressable, kit: Kit, garments: readonly Garment[], at: Point): boolean {
  const { L, xb } = pet.drawer, outfit = Outfit.of(L), { balls, bbox } = xb.getCartesian(pet.vm.nbs), [left, top] = pet.s.rect;
  const distance = (g: Garment): number => {
    const [x, y, z] = balls[ballUnder(g)] as [number, number, number], dx = x - bbox[0]! + left - at[0], dy = y - bbox[1]! + top - at[1];
    return xround(Math.sqrt(z * z + dy * dy + dx * dx));
  };
  const [nearest] = garments.filter((g) => !outfit.has(g.type)).map((g) => [distance(g), g] as const).sort(([a], [b]) => a - b);
  if (!nearest) return false;
  inPlace(pet, () => { outfit.addTo(nearest[1], labelOf(kit, nearest[1]), pet.drawer); });
  return true;
}

/** Takes off what is on that ball, and says what it was. */
export function takeOffAt(pet: Dressable, ball: number): Label | null {
  const { L } = pet.drawer, outfit = Outfit.of(L), item = outfit.on(L, ball);
  if (!item) return null;
  inPlace(pet, () => { outfit.remove(item); });
  return item.label;
}

/** The ball at that point, the frontmost; but rather one with something on it, even if the point is beside it by `margin`. -1: none. */
export function clothedBallAt(xb: BallzBody, rect: Rect, state: BodyState, [x, y]: Point, margin: number): number {
  const { L } = xb, { balls, radii, bbox } = xb.getCartesian(state), left = rect[0] - bbox[0]!, top = rect[1] - bbox[1]!;
  let first = -1;
  for (let i = L.numBallz + L.numAddBallz - 1; i >= 0; i--) {
    const ball = xb.order[i]!, shown = ball < xb.nb || xb.addActive[ball - xb.nb]! > 0;
    if (!shown || L.omit[ball] || ball >= balls.length) continue;
    const dx = Math.abs(balls[ball]![0]! + left - x), dy = Math.abs(balls[ball]![1]! + top - y), hits = (r: number): boolean => dx < r && dy < r, r = radii[ball]!;
    if (first < 0 && hits(r)) first = ball;
    if ((L.bodyArea[ball] === Area.Extra || L.bodyArea[ball] === Area.ExtraHead || L.clothing?.flags[ball]) && hits(r + margin)) return ball;
  }
  return first;
}
