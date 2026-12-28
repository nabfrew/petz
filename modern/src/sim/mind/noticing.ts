// What a pet notices around it. Whoever comes near is noticed, again and again as long as they stay,
// and looked at for a moment.
import { fixesOf } from '@/sim/context';
import { isOn } from '@/core/fixes';
import { petDraws, type Brain } from './brain';
import { MiceMatch, PetzMatch, areaHost, attributeOf, collect, getAllToys, isMouse, isPet, isRooted, type Point, type Rect, type Sprite } from './sprites';
import { Attr, Event, Species, State } from './words';

/** What it goes by. */
export class Awareness {
  /** When it noticed whom last, by the sprite's number. It keeps count of 300 at most: any more are always new to it. */
  private readonly seen = new Map<number | Sprite, number>();
  /** How long it takes until it notices somebody again; how long it looks at them. In frames. */
  again = PAUSE;
  looksFor = 0;
  /** What it saw in the hand last, and when. */
  inHand: Sprite | null = null;
  inHandAt = 0;

  private key(s: Sprite): number | Sprite { return typeof s.sid === 'number' ? s.sid : s; }
  lastNoticed(s: Sprite): number { return this.seen.get(this.key(s)) ?? -1000; }
  notice(s: Sprite, frame: number): void { if (this.seen.has(this.key(s)) || this.seen.size < 300) this.seen.set(this.key(s), frame); }
}
const PAUSE = 70;

/** How far it notices pets, how far things; further off, those that move of themselves. */
const FAR = 300, NEAR = 150, FURTHER = { [Species.cat]: 500, [Species.dog]: 200 };
/** Frames between two looks at all toys, and at what the hand holds and the mice. */
const TOYS_EVERY = 42, HAND_EVERY = 5;

const wider = ([l, t, r, b]: Rect, by: number): Rect => [l - by, t - by, r + by, b + by];
export const overlap = (a: Rect, b: Rect): boolean => a[0] < b[2] && a[1] < b[3] && a[2] > b[0] && a[3] > b[1];
export const inRect = ([x, y]: Point, r: Rect): boolean => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];
const doing = (s: Sprite): number => (isMouse(s) ? s.state ?? 0 : isPet(s) ? s.pet.brain?.sm.cur ?? 0 : 0);

function lookAtFor(b: Brain, s: Sprite): void {
  const a = b.awareness, chance = petDraws(b, 'notice');
  b.glancesAt = s;
  a.looksFor = chance.range(10, 30);
  b.lookedAt = b.eyesOn;
  b.setHeadTracking(1, s, 0, 2500, 0);
  a.again = PAUSE + chance.range(-1, 4);
}

export function lookAround(b: Brain): void {
  const a = b.awareness, body = b.getSpriteDrawRect1(b.sprite), near = wider(body, NEAR);
  if (b.glancesAt !== null) {
    if (b.eyesOn !== null && b.eyesOn !== b.glancesAt) b.glancesAt = null;      // it looks at something else by now
    else if (b.frame() - a.lastNoticed(b.glancesAt) > a.looksFor) {
      b.glancesAt = null;
      b.setHeadTracking(b.lookedAt === null ? 0 : 1, b.lookedAt, 0, 2500, 0);
    }
  }
  noticePets(b, wider(body, FAR), near);
  noticeThings(b, wider(body, FAR + FURTHER[b.adjSpecies as 0 | 1]), near);
}

/**
 * It stops looking at somebody it has turned its head to, and looks at what it looked at before, if it has not looked at
 * something else since. In the original (OB-26) it stared on at them.
 */
export function lookBack(b: Brain): void {
  const at = b.glancesAt;
  b.mayLook = 0;
  if (at === null || at === undefined) return;
  b.glancesAt = null;
  if (b.eyesOn !== null && !(isOn(fixesOf(b.pet.run), 'OB-26') && b.eyesOn === at)) return;
  if (b.lookedAt === null || b.lookedAt === undefined) b.lookForward(); else b.setHeadTracking(1, b.lookedAt, 0, 2500, 0);
}

function noticePets(b: Brain, far: Rect, near: Rect): void {
  const a = b.awareness, { run } = b.pet;
  for (const other of collect(areaHost(run), new PetzMatch(), 0, run)) {
    const at = b.getSpriteDrawRect1(other), its = doing(other);
    if (other === b.sprite || !overlap(far, at)) continue;
    if (b.sm.cur === State.preExitDoor || its === State.preExitDoor || its === State.exitDoor) continue;
    if (b.frame() - a.lastNoticed(other) <= a.again) continue;
    b.pushEvent(Event.noticed, null, other);
    a.notice(other, b.frame());
    if (b.mayLook && overlap(near, at) && b.glancesAt === null) lookAtFor(b, other);
  }
}

function noticeThings(b: Brain, far: Rect, near: Rect): void {
  const a = b.awareness, { run } = b.pet, inHand = b.userGrabSprite;
  let things: (Sprite | null)[], event: number;
  if (b.justLetGo || b.framesOut % TOYS_EVERY === 0) {
    things = getAllToys(b);
    event = b.sm.cur === State.dropped ? Event.dropIn : Event.noticed;
  } else if (b.framesOut % HAND_EVERY === 0) {
    event = Event.offered;
    const mice = collect(areaHost(run), new MiceMatch(), 0, run).filter((m) => doing(m) !== 1 && overlap(b.getSpriteDrawRect1(m), b.shl.gameRect ?? [0, 0, 0, 0]));
    things = isPet(inHand) ? mice : [inHand, ...mice];
  } else return;
  for (const s of things) {
    if (s === null || b.isSpriteInShelf1(s) || (b.isSpriteInStrongContainer1(s) && !isRooted(s))) continue;
    const isAlive = isMouse(s) || attributeOf(s, Attr.alive) > 50;
    if (!inRect(b.getSpriteLocation1(s), isAlive ? far : near)) continue;
    const now = b.frame();
    if (event === Event.noticed && now - a.lastNoticed(s) <= a.again) continue;
    // what the hand goes on holding is news only every now and then
    if (s !== inHand || a.inHand !== inHand || now - a.inHandAt >= PAUSE) {
      b.pushEvent(event, s, b.cursorSprite);
      if (s === inHand) { a.inHand = inHand; a.inHandAt = now; }
    }
    a.notice(s, now);
    if (b.mayLook && b.glancesAt === null) lookAtFor(b, s);
  }
}
