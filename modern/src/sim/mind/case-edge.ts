// A pet's paws and the carrying case. The case stands in the scene, open at the top: a pet at its lower
// edge walks in front of it or behind it, and pushes it along when it walks against it.
import { petDraws, type Brain } from './brain';
import { isInfant, isNewborn } from './needs';
import { overlap } from './noticing';
import { isShelfHere, type CarryingCase, type Point, type Thing } from './sprites';
import { Need, Species, State } from './words';

const half = (n: number): number => Math.trunc(n / 2);
const limit = (n: number, most: number): number => Math.max(-most, Math.min(most, n));
/** Which way it came to the edge; drawn right before the case, or right behind it. */
const FROM_BELOW = 1, FROM_ABOVE = 2, IN_FRONT = 0, BEHIND = 3;
/** Where the feet are (balls that all pets have). */
const Foot = { left: 6, right: 7, leftPaw: 8, rightPaw: 9 } as const;
/** While it does these the case is out of its way. */
const AWAY: number[] = [State.exitDoor, State.enterDoor, State.held, State.dropped, State.jumpToEdge, State.jumpToLedge, State.onLedge];

/** `thing` is where it can touch the case. Not `strictly`: or lower on the screen than its middle. */
export function isAtCase(b: Brain, thing: Thing, strictly: boolean): boolean {
  if (thing === null || !isShelfHere(b)) return false;
  const r = b.spriteRect(thing), c = b.pet.run.case!.s.rect, within = (x: number): boolean => c[0] <= x && x <= c[2];
  if ((within(r[0]) || within(r[2])) && c[1] - half(r[3] - r[1]) < r[3] && r[3] < c[3]) return true;
  return !strictly && half(r[1] + r[3]) > half(c[1] + c[3]);
}

/** One of the two is at the case and the other is not: then a pet does not get to the other, however near it is. */
export const isCaseBetween = (b: Brain, thing: Thing): boolean =>
  b.isShelfHere() && b.isSpriteJuxtaposedWithShelf1(thing, true) !== b.isSpriteJuxtaposedWithShelf1(b.sprite, true);

/** The foot it stands on, as seen from the front (the lower one) or from behind; a paw in the air when it is at the case. */
function foot(b: Brain): Point {
  const reaches = isAtCase(b, b.sprite, false), at = (ball: number): Point => b.getBallPoint(b.sprite, b.mapFromUBall(ball));
  const left = at(reaches && b.getIfPawIsInAir(8) ? Foot.leftPaw : Foot.left), right = at(reaches && b.getIfPawIsInAir(16) ? Foot.rightPaw : Foot.right);
  const facesUs = Math.abs(b.getSpriteRotation1(b.sprite)) <= 64;
  return (facesUs ? left[1] > right[1] : left[1] < right[1]) ? left : right;
}

export function handleCaseEdge(b: Brain): void {
  const kase = b.pet.run.case ?? null, held = b.isSpriteBeingHeldByCursor1(kase?.s ?? 'case');
  b.atCaseEdge = 0;
  if (held) b.cameToCase = 0;
  const busy = AWAY.includes(b.sm.cur) || (b.sm.cur === State.potatoBug && b.getGrabbing() !== null);
  if (kase && isShelfHere(b) && b.mindsCase && !held && !b.shl.screenSaver && !b.behindDoor && !busy && b.hostAlpo() === null) meetCase(b, kase, foot(b));
  b.lastFoot = foot(b);
  passOnDepth(b);
}

function meetCase(b: Brain, kase: CarryingCase, at: Point): void {
  const [left, , right, edge] = kase.s.rect, [x, y] = at, before = b.lastFoot[1];
  const goesUp = y <= edge + 2 && before >= edge - 2, goesDown = y >= edge - 2 && before <= edge + 2;
  const near = left - 25 < x && x < right + 25 && (goesUp || goesDown);
  if (near) {
    b.atCaseEdge = goesUp ? FROM_BELOW : FROM_ABOVE;
    b.cameToCase ||= b.atCaseEdge;
  }
  if (b.cameToCase !== 0) push(b, kase, at);
  else {
    // it has left the case, which slides on a little
    if (b.casePush[0] !== 0 || b.casePush[1] !== 0) kase.setVelocity(...b.casePush);
    b.casePush = [0, 0];
  }
  const touches = overlap(kase.s.rect, b.sprite.rect);
  if (!touches) b.cameToCase = 0;
  if (!near && !touches) return;
  const above = b.cameToCase === FROM_ABOVE || (b.cameToCase !== FROM_BELOW && foot(b)[1] < kase.s.rect[3]);
  b.drawnWith = kase.s;
  b.drawnHow = above ? IN_FRONT : BEHIND;
  b.toSort = 1;
  b.sprite.flag = true;
}

/** It moves the case along with its foot, by a pixel or two a frame. Children are too weak, and at the back of the scene it stays put. */
function push(b: Brain, kase: CarryingCase, [x, y]: Point): void {
  const chance = petDraws(b, 'case'), [left, top, right, bottom] = kase.s.rect, turned = b.getSpriteRotation1(b.sprite);
  let strength = 0;
  if (!isNewborn(b) && !isInfant(b)) strength = chance.percent(25) ? 1 : Math.trunc(b.bio[Need.age]!.val / 50);
  if (bottom - b.areaHorizonAt(half(left + right), half(top + bottom)) < 75) strength = 0;
  const [px, py] = b.casePush;
  let dx = limit(x - b.lastFoot[0], Math.min(strength, Math.abs(px) + 1)) + 0, dy = limit(y - b.lastFoot[1], Math.min(strength, Math.abs(py) + 1)) + 0;
  if (dy > 0 ? b.cameToCase === FROM_BELOW : dy < 0 && b.cameToCase === FROM_ABOVE) dy = 0;
  if (dx > 0 ? turned > 0 : dx < 0 && turned <= 0) dx = 0;
  const [cx, cy] = kase.getDrawPoint();
  kase.setDrawPoint(cx + dx, cy + dy);
  kase.fixRects(false);
  if ((dx > 0 || dy > 0) && b.frame() % 5 === 0) b.playSoundIndex(chance.int(7) + (b.adjSpecies === Species.cat ? 306 : 357), 0, 90, 0, 0);
  // its foot stays at the edge, unless it is turned the way that takes it off
  const off = kase.s.rect[3] - y, turn = Math.abs(turned);
  if (!((b.cameToCase === FROM_ABOVE && off > 0 && turn > 96) || (b.cameToCase === FROM_BELOW && off < 0 && turn < 32))) {
    const [sx, sy] = b.getDrawPoint();
    b.setDrawPoint(sx, sy + off);
  }
  b.casePush = [dx, dy];
}

/** Tells the scene what the pet is drawn right before or behind. */
function passOnDepth(b: Brain): void {
  const { sprite, drawnWith: next } = b;
  if (b.toSort) { b.toSort = 0; sprite.flag = true; }
  if (next === null && (sprite.zfix ?? null) === null) return;
  sprite.zfix = next !== null && typeof next === 'object' ? next.id : null;
  sprite.zmode = next !== null ? b.drawnHow : null;
}
