// What a mouse is up to. It waits in its hole until it feels like an outing, smells food and nobody is near; looks
// out; goes from one interesting thing to the next; carries cheese home; and flees when pets or the hand come close.
import { tellGlobal } from '@/sim/session/tips';
import { cursorOf, lookOfCursor } from '@/sim/scene/cursor';
import type { Target } from '@/sim/body/env';
import { Channel } from '@/sim/body/fudgers';
import { Reset } from '@/sim/body/script-player';
import { Word } from '@/sim/body/script-words';
import { atanAngle, cosT, normAngle, sinT, tdiv } from '@/sim/math/petmath';
import { pick } from '@/sim/mind/brain';
import { areWeAsleep } from '@/sim/mind/goal-manager';
import { AdjMatch, CASE, CURSOR, T_EQ, T_GE, T_LE, attributeOf, findByAttributes, getAdj, getAllToys, getSpriteHoldingSprite, isSprite, isSpriteInShelf,
  type Condition, type Point, type Rect, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Attr, Kind, Need, Stuff, Type } from '@/sim/mind/words';
import { contains, half, middle, overlap } from '@/sim/toys/geometry';
import { inHand, setGrabbing } from '@/sim/toys/hand';
import type { ToySprite } from '@/sim/toys/types';
import { use } from '../toys/holding';
import { enterHole, leaveHole } from './holes';
import { Ball, type Mouse } from './mouse';

/** What it does at the moment. Pets and toys know these numbers. */
export const Doing = { waits: 1, peeks: 2, walks: 3, sniffs: 4, looksAround: 5, dangles: 6, falls: 7, playsDead: 8 } as const;
export type Doing = (typeof Doing)[keyof typeof Doing];
/** And why. */
export const Outing = { home: 1, explores: 2, flees: 3 } as const;
export type Outing = (typeof Outing)[keyof typeof Outing];

/** Actions of the script of mice (MOUSE.scp). */
const Act = {
  strolls: 1, dangles: 4, sniffs: 7, squeaks: 10, takes: 11, plods: 0x13, whiskers: 0x15, peeks: 0x16, waits: 0x1c, looksAround: 0x1d, runs: 0x1e, nibbles: 0x1f,
  looksOn: 0x20, playsDead: 0x21, roachDangles: 0x28, startles: 0x29, looksLonger: 0x2b,
} as const;
const STANDING = 9;

/** Its own hole, as what it is after. */
const HOLE = 'hole';
type Aim = Thing | typeof HOLE;

const MICE_ROOMS = new Set(['Family Room', 'Back Yard', 'Arabia', 'South Seas Island']), ROACH_ROOMS = new Set(['Kitchen']);
/** Cockroaches come a week after the game was installed, and not in the first minutes. */
const A_WEEK = 7, SECONDS_A_DAY = 86400, FIRST_MINUTES = 0x41a0;

const CHEESE: Condition = [Attr.stuff, T_EQ, Stuff.mouse], FOOD: Condition = [Attr.food, T_GE, 2], SMALL: Condition = [Attr.size, T_LE, 20];
const TREATS: Condition = [Attr.kind, T_EQ, Kind.treatBox];
/** What cheese is. */
const FOOD_KIND = 14;

/** As far that way as `length` says; angles of 256 to a turn. */
function towards(dx: number, dy: number, length: number): Point {
  if (dx === 0 && dy === 0) return [0, 0];
  const angle = atanAngle(dy, dx);
  return [tdiv(cosT(angle) * length | 0, 256), tdiv(sinT(angle) * length | 0, 256)];
}
const around = ([x, y]: Point, r: number): Rect => [x - r, y - r, x + r, y + r];

export class MouseMind {
  doing: Doing | 0 = 0;
  outing: Outing | 0 = 0;
  target: Aim = null;
  /** Of the holes in the scene, the one that is its own. */
  hole = 0;
  private holeAt: Point = [0, 0];
  /** It has never been out: then food makes it bold. */
  newHere = false;
  /** Somebody has used bug spray. */
  poisoned = false;
  /** The player has been told that there are cockroaches. */
  private announced = false;
  /** Frames or steps of what it does; and after how many it decides again. */
  private count = 0;
  private patience = 0;
  /** It is in the hole; it has shown itself; it has landed. */
  private settled = false;

  constructor(private readonly m: Mouse) {}

  // ---------------------------------------------------------------- going from one to the next

  begin(doing: Doing): void {
    const { m } = this, { s, vm } = m, say = (n: number): void => { s.state = s.vars.mouseState = s.vars.mouse_state = n; };
    say(doing);
    if (this.doing === Doing.dangles) this.isLetGo();
    else if (this.doing === Doing.peeks) this.m.moveTo(this.findHole());   // (it comes out right there)
    this.doing = doing;
    this.step(true);
    say(this.doing);
    if (doing === Doing.dangles || doing === Doing.falls || (vm.nbs.tilt === 0 && vm.nbs.roll === 0)) return;
    vm.swing = null;                                           // upright again
    for (const [now, channel] of [[vm.nbs.tilt, Channel.Tilt], [vm.nbs.roll, Channel.Roll]] as const) {
      if (now === 0) continue;
      vm.fudgers[channel]!.setupAlign(0);
      vm.fudgers[channel]!.alignOverStepsGo(5);
    }
  }

  private step(begins: boolean): void {
    switch (this.doing) {
      case Doing.waits: this.wait(begins); break;
      case Doing.peeks: this.peek(begins); break;
      case Doing.walks: this.walk(begins); break;
      case Doing.sniffs: this.sniff(begins); break;
      case Doing.looksAround: this.lookAround(begins); break;
      case Doing.dangles: this.dangle(begins); break;
      case Doing.falls: this.comeDown(begins); break;
      case Doing.playsDead: this.playDead(); break;
    }
  }

  go(outing: Outing): void { this.outing = outing; this.pursue(true); }

  update(): void { this.pursue(false); this.step(false); }

  private pursue(begins: boolean): void {
    if (this.outing === Outing.home) { if (begins) this.stayHome(); } else if (this.outing === Outing.explores) this.explore(begins); else if (this.outing === Outing.flees) this.flee();
  }

  /** What it brought is eaten. */
  private stayHome(): void {
    const { m } = this, { held } = m;
    if (held !== null) {
      m.detachSprites();
      m.run.beh[held.id]?.setShouldIBeDeleted(m.run as never, held as ToySprite);
    }
    this.begin(Doing.waits);
  }

  private explore(begins: boolean): void {
    const { m } = this;
    if (begins) { this.begin(Doing.walks); return; }
    if (this.isInDanger()) { m.breakOff(); this.go(Outing.flees); return; }
    if (m.outing >= 10) return;
    this.findHole();
    if (this.target !== HOLE) { this.target = HOLE; this.begin(Doing.walks); }
  }

  private flee(): void {
    const { m } = this;
    if (this.isInAir || this.doing === Doing.playsDead) return;
    if (m.isHeldByPet) { m.breakOff(); m.playAlong(Act.squeaks); this.begin(Doing.dangles); return; }
    this.findHole();
    if (this.target === HOLE) return;
    m.breakOff();
    m.stopAlong();
    if (!m.roach) m.play(Act.startles);
    this.target = HOLE;
    this.begin(Doing.walks);
  }

  // ---------------------------------------------------------------- what it sees

  get isInAir(): boolean { return this.doing === Doing.dangles || this.doing === Doing.falls; }

  private get room(): string { return this.m.ses.current.name; }
  private livesHere(): boolean {
    if (this.m.roach) return ROACH_ROOMS.has(this.room);
    const user = this.m.ses.run.user;
    return user ? user.hasMice() : MICE_ROOMS.has(this.room);
  }

  anyHole(): number { const n = this.m.lairs.length; return n < 1 ? 0 : this.m.dice.int(n); }
  /** Where its hole is: in a screen saver, or where there is none, the left edge of the picture. */
  private findHole(): Point {
    const { lairs, ses, run } = this.m;
    if (ses.shl.screenSaver || lairs.length < 1) {
      const [left, top, , bottom] = run.playpen;
      return this.holeAt = [left - 25, half(bottom, -top) + top];
    }
    if (lairs.length <= this.hole) this.hole = this.anyHole();
    return this.holeAt = middle(lairs[this.hole]!.rect);
  }

  private placeOf(aim: Aim): Point { return aim === HOLE ? this.holeAt : this.m.placeOf(aim); }

  private isClose(thing: Thing): boolean { return this.m.distanceTo(this.m.placeOf(thing)) < 100 + half(this.m.fear, 0); }
  private isAnyPetClose(): boolean { return this.m.pets().some((p) => this.isClose(p)); }
  /** The hand does not count while it rests. */
  private isHandClose(): boolean { return !cursorOf(this.m.run).steady && this.isClose(CURSOR); }

  /** A frightened one takes every pet for a danger, others those that are awake, grown up and near. */
  private isInDanger(): boolean {
    const { m } = this;
    if (m.fear > 90) return true;
    for (const p of m.pets()) {
      if (m.fear > 49) return true;
      const brain = p.pet!.brain;
      if (!brain || m.distanceTo(m.placeOf(p)) > 200) continue;
      if (brain.getPetBiorhythm2(Need.age) > 19 && !(brain.gm && areWeAsleep(brain))) { m.fear = 50 + m.dice.int(50); return true; }
    }
    return false;
  }

  /** Whether its nose is at it. */
  private reaches(aim: Aim): boolean {
    const { m } = this, [x, y] = m.ballAt(Ball.snout), { tilt, rot } = m.vm.nbs, turn = normAngle(rot), tip = normAngle(tilt), ahead = 14;
    const nose = around([x - tdiv(sinT(turn) * cosT(tip) * ahead | 0, 65536), y - tdiv(sinT(tip) * ahead | 0, 256)], 20);
    if (aim === CURSOR) return overlap(nose, around(m.placeOf(CURSOR), 15));
    if (aim === HOLE) return overlap(nose, around(this.holeAt, 5));
    if (m.roach) return overlap(around(m.placeOf(aim), 1), m.s.rect);
    return aim !== null && overlap(nose, m.rectOf(aim));
  }

  private any(...conditions: Condition[]): Sprite | null {
    const { m } = this, all = m.sprites(new AdjMatch(0, conditions)), one = pick(m.dice, all);
    return one === null || !m.isAboveGround(one) ? one : all.find((s) => !m.isAboveGround(s)) ?? null;
  }

  /** Cheese, else food, a hole somebody has dug, a toy, the case or the hand. Not what is out of its reach, up on a wall. */
  somethingOfInterest(): Thing {
    const { roach } = this.m;
    return (roach ? null : this.any(CHEESE)) ?? this.any(FOOD) ?? (roach ? null : this.any([Attr.kind, T_EQ, Kind.hole])) ?? this.any([Attr.type, T_EQ, Type.toy])
      ?? (roach && this.m.isShelfHere() ? CASE : CURSOR);
  }

  private mayComeOut(): boolean {
    const { m } = this, { ses } = m, { shl } = ses;
    if (!this.livesHere()) return false;
    if (!m.roach) return !shl.coversHoles && shl.product !== 1;
    return !ses.mice.some((o) => o.roach && o.mind.poisoned) && shl.frame >= FIRST_MINUTES && Math.trunc((ses.timeNow() - shl.installedAt) * (1 / SECONDS_A_DAY)) >= A_WEEK;
  }

  /** Its feet are on the floor: not as it comes out of the wall. */
  staysOnGround(): boolean {
    const { m, doing } = this;
    if (doing === Doing.walks) {
      const [holeX, holeY] = this.findHole(), [x, y] = m.place;
      if (y > holeY - 50 && Math.abs(x - holeX) < 50) return false;
    }
    return !m.ses.shl.screenSaver && doing !== Doing.peeks && (doing !== Doing.falls || this.settled);
  }

  /** Something between 0 and 100 of an urge, spread over from `low` to `high`; or down from the one to the other. */
  private spread(urge: number, low: number, high: number): number {
    const part = urge * 0.01;
    return high > low ? low + Math.trunc(part * (high - low)) : high + Math.trunc((1 - part) * (low - high));
  }
  private twitch(percent: number): void { if (this.m.dice.percent(percent) && !this.m.playsAlong) this.m.playAlong(Act.whiskers); }

  // ---------------------------------------------------------------- what it does

  private wait(begins: boolean): void {
    const { m } = this;
    if (!this.livesHere()) return;
    if (begins) {
      m.vm.nbs.rot = 0;
      this.settled = false;
      this.count = 0;
      this.target = null;
      m.play(Act.waits);
      pick(m.dice, findByAttributes(m.eyes, [TREATS]));         // (nothing comes of it)
    }
    if (this.count <= 100) this.count++;
    else {
      this.count = 0;
      if (this.feelsLikeAnOuting()) return;
    }
    if (!m.playOn()) m.moveTo(this.findHole());
    else if (!this.settled) {
      this.settled = true;
      const mine = m.lairs[this.hole];
      if (mine) enterHole(m.ses, m, mine);
    }
  }

  private feelsLikeAnOuting(): boolean {
    const { m } = this, { dice, roach } = m;
    m.moveTo(this.findHole());
    m.outing += 5;
    const cheese = m.sprites(new AdjMatch(0, [CHEESE]));
    let food = pick(dice, findByAttributes(m.eyes, roach ? [FOOD] : [FOOD, SMALL]));
    if (m.isAboveGround(food)) food = null;
    let smells: Sprite | null = null;
    if (cheese.length === 0) {
      if (food !== null) {
        m.outing += 20;
        m.fear -= 20;
        m.full -= 20;
        smells = food;
      }
    } else {
      for (const c of cheese) {
        if (m.isAboveGround(c) || m.distanceTo(middle(c.rect)) >= 100) continue;
        m.outing += 10;
        m.fear -= 10;
        m.full -= 5;
      }
      const one = pick(dice, cheese)!;
      smells = m.isAboveGround(one) ? null : one;
    }
    if (smells !== null && this.newHere && dice.percent(90)) { m.outing = 100; m.fear = 10; m.full = 10; }

    if (roach) this.target = this.somethingOfInterest();
    if (dice.percent(this.spread(m.full, 100, 0)) && smells !== null) this.target = smells;
    else this.target = dice.percent(this.spread(m.curiosity, 0, 100)) ? this.somethingOfInterest() : null;
    const isBold = dice.percent(this.spread(m.fear, 100, m.ses.shl.screenSaver ? 70 : 0)) && m.fear < 50;
    if (!dice.percent(m.outing) || !this.mayComeOut() || this.target === null || !isBold || this.isInDanger() || this.isAnyPetClose() || this.isHandClose()) return false;
    if ((roach && food === null) || this.isOtherPeeking()) return false;
    if (roach && dice.percent(25)) { m.fear = 100; m.outing = 0; return false; }
    this.hole = this.anyHole();
    m.breakOff();
    m.vm.nbs.rot = 0;
    this.begin(Doing.peeks);
    return true;
  }

  /** The two mice do not come out together. */
  private isOtherPeeking(): boolean {
    const [first, second] = this.m.ses.mice;
    return (first === this.m ? second : first)?.mind.doing === Doing.peeks;
  }

  private peek(begins: boolean): void {
    const { m } = this, { ses, dice } = m;
    m.moveTo(this.findHole());
    if (begins) {
      this.count = 0;
      this.patience = 20;
      this.settled = false;
      if (m.roach && (!this.announced || dice.percent(10))) {
        tellGlobal(ses, 20);
        for (const o of ses.mice) if (o.roach) o.mind.announced = true;
      }
      this.newHere = false;
      leaveHole(ses, m);
      if (!m.roach && m.isShelfHere()) { m.s.zfix = ses.case.s.id; m.s.zmode = 0; m.s.flag = true; }
      m.grabber = null;
      if (m.roach || !ses.shl.fullGame || ses.shl.screenSaver) { this.go(Outing.explores); return; }
      m.play(Act.peeks);
    }
    const played = m.playOn();
    if (!this.mayComeOut()) { m.breakOff(); this.begin(Doing.waits); return; }
    if (this.count === 10) this.bumpToys();
    if (this.count < this.patience) this.count++;
    else {
      const inHandNow = inHand(m.run as never), isOfferedCheese = inHandNow !== null && getAdj(inHandNow, Attr.stuff) === Stuff.mouse;
      if (this.isInDanger() || this.isAnyPetClose() || (this.isHandClose() && !isOfferedCheese)) { m.breakOff(Reset.Blend); this.begin(Doing.waits); return; }
      if (dice.percent(80) && this.settled) { m.breakOff(Reset.Blend); this.go(Outing.explores); return; }
      this.count = 0;
      this.patience = dice.int(m.fear + 10);
      this.twitch(m.curiosity);
    }
    if (played) { this.settled = true; m.play(Act.peeks); m.playOn(); }
  }

  /** How fast it goes, and how; -1: it is home. */
  private pace(): [speed: number, action: number] | null {
    const { m } = this, atEase: [number, number] = [m.curiosity, m.outing < 26 ? Act.plods : Act.strolls];
    if (m.roach) return [100, Act.runs];
    if (this.target !== null && m.ses.shl.frame % 14 === 0) this.findHole();
    if (this.target === null || (this.target !== HOLE && m.ses.shl.frame % 14 === 0 && m.isAboveGround(this.target))) {
      this.target = this.somethingOfInterest();
      return atEase;
    }
    const hole = this.findHole();
    if (this.target !== HOLE) return attributeOf(this.target, Attr.stuff) === Stuff.mouse ? [this.spread(m.full, 100, 0), Act.strolls] : atEase;
    const [left, top, right, bottom] = m.run.playpen, isOut = ([l, t, r, b]: Rect): boolean => r <= left || b <= top || right <= l || bottom <= t;
    return isOut(around(hole, 0)) && isOut(m.s.rect) ? null : [m.fear, Act.runs];
  }

  private walk(begins: boolean): void {
    const { m } = this, { dice } = m;
    if (begins) this.count = 0;
    const { rot } = m.vm.nbs, played = m.playOn(), pace = this.pace();
    if (pace === null) { m.breakOff(Reset.Blend); this.go(Outing.home); return; }
    const [speed, action] = pace, isScared = this.turn(speed, rot);
    if (!played) return;
    if (this.count > 30 && action !== Act.runs) {
      if (!m.roach && m.curiosity > 49) { this.target = this.somethingOfInterest(); this.begin(Doing.looksAround); } else { this.findHole(); this.target = HOLE; this.begin(Doing.walks); }
      return;
    }
    this.twitch(50);
    if (!this.reaches(this.target)) {
      if (!m.roach) this.findHole();
      if (!m.roach && this.target !== HOLE && dice.percent(5)) { this.begin(Doing.looksAround); return; }
    } else {
      this.findHole();
      if (this.target === HOLE) {
        if (m.ses.shl.place === 0) m.fear = 100;
        m.breakOff(Reset.Blend);
        this.go(Outing.home);
        return;
      }
      if (!isScared && !isSpriteInShelf(m.eyes, this.target)) { this.begin(Doing.sniffs); return; }
    }
    m.play(action);
    this.count++;
    m.outing--;
    m.playOn();
    this.bumpToys();
  }

  /** Turns to where it is after, and away from everybody who is close; true: somebody is. Right there it stays as it was, `before`. */
  private turn(speed: number, before: number): boolean {
    const { m } = this, [x, y] = m.place, way: Point = [0, 0], haste = m.fear * 2;
    const add = ([dx, dy]: Point): void => { way[0] += dx; way[1] += dy; };
    const away = (from: Thing): void => { const [px, py] = m.placeOf(from); add(towards(x - px, y - py, haste)); };
    let isScared = false;
    for (const p of m.pets()) if (this.isClose(p)) { isScared = true; away(p); }
    if (this.isHandClose()) { isScared = true; away(CURSOR); }
    if (!isScared || m.dice.percent(this.spread(m.fear, 100, 0))) {
      const [toX, toY] = this.placeOf(this.target);
      add(towards(toX - x, toY - y, Math.max(speed, 25)));
    }
    const rot = way[0] || way[1] ? normAngle(atanAngle(way[1], way[0]) - 64) : before;
    m.vm.fudgers[Channel.Rotation]!.setAimTarget(rot);
    return isScared;
  }

  /** What is in its way is pushed about. */
  private bumpToys(): void {
    const { m } = this, { run, dice } = m;
    if (m.roach) return;
    const slack = this.doing === Doing.peeks ? 15 : 10, [left, top, right, bottom] = m.s.rect, body: Rect = [left + slack, top + slack, right - slack, bottom - slack];
    for (const t of getAllToys(m.eyes)) {
      if (t === this.target || getSpriteHoldingSprite(m.eyes, t) !== null || getAdj(t, Attr.size) >= 100 || !run.inArea(t) || !overlap(body, t.rect)) continue;
      if (!t.vars?.rooted) {
        const by = dice.range(2, 10), turn = m.vm.nbs.rot + dice.range(-40, 40), angle = turn > 128 ? turn - 256 : turn < -128 ? -256 - turn : turn;
        run.beh[t.id]?.setVelocity?.(t as ToySprite, -tdiv(sinT(angle) * by, 256), tdiv(cosT(angle) * by, 256));
      }
      if (dice.percent(25)) use(run, t, m.s);
    }
  }

  private sniff(begins: boolean): void {
    const { m } = this, { dice } = m;
    if (begins) m.play(Act.sniffs);
    const played = m.playOn(), on = (): void => { m.play(Act.sniffs); m.playOn(); };
    if (this.isAnyPetClose() || this.isHandClose() || !this.reaches(this.target)) { m.breakOff(Reset.Blend); this.begin(Doing.walks); return; }
    if (!played) return;
    const thing = this.target as Thing;
    if (attributeOf(thing, Attr.food) < 2) {
      m.outing -= 5;
      this.twitch(20);
      if (dice.percent(m.curiosity)) this.target = this.somethingOfInterest();
      if (dice.percent(10)) this.begin(Doing.looksAround); else on();
      return;
    }
    const loot = this.bite(thing);
    if (loot !== null) { this.makeOffWith(loot); return; }
    if (dice.percent(50) && !m.playsAlong) { m.playAlong(Act.nibbles); m.full += 10; }
    if (dice.int(30) + 70 <= m.full) { this.target = this.somethingOfInterest(); this.begin(Doing.looksAround); return; }
    on();
  }

  /** What it can carry off: something small, or a crumb of the cheese. */
  private bite(food: Thing): Thing {
    const { m } = this;
    if (m.roach) return null;
    const [left, top, right, bottom] = m.rectOf(food), isAtIt = contains([left - 5, top - 5, right + 5, bottom + 5], m.ballAt(Ball.nose));
    if (!isAtIt && Math.abs(m.vm.nbs.rot) < 97) return null;
    if (attributeOf(food, Attr.size) <= 10) return food;
    if (!isSprite(food) || getAdj(food, Attr.kind) !== FOOD_KIND) return null;
    const cheese = m.run.beh[food.id] as { getNewCrum?(run: unknown, t: Sprite): Sprite | null } | null | undefined, crumb = cheese?.getNewCrum?.(m.run, food) ?? null;
    if (crumb !== null) m.playAlong(Act.nibbles);
    return crumb;
  }

  private makeOffWith(loot: Thing): void {
    const { m } = this;
    if (inHand(m.run as never) === loot) {                      // out of the player's hand
      setGrabbing(m.run as never, loot as ToySprite, null);
      lookOfCursor(m.run).pushTransitionToNeutral(0);
    }
    if (isSprite(loot)) m.carry(loot);
    m.play(Act.takes);
    this.findHole();
    this.target = HOLE;
    this.begin(Doing.walks);
  }

  private lookAround(begins: boolean): void {
    const { m } = this;
    if (begins) m.play(m.dice.percent(20) ? Act.looksLonger : Act.looksAround);
    const played = m.playOn();
    if (this.isAnyPetClose() || this.isHandClose()) m.breakOff(Reset.Blend);
    else {
      if (!played) return;
      if (m.dice.percent(30)) { m.play(Act.looksOn); m.playOn(); return; }
    }
    this.begin(Doing.walks);
  }

  private playDead(): void {
    const { m } = this, played = m.playOn();
    if (m.grabber === null) this.begin(Doing.falls);
    else if (played) { m.play(Act.playsDead); m.playOn(); }
  }

  /** The hand has it by its tail, or a pet has it. */
  private dangle(begins: boolean): void {
    const { m } = this, { run, dice } = m, turning = m.vm.fudgers[Channel.Rotation]!;
    if (begins) {
      const by = m.grabber as Target, sid = isSprite(m.grabber) ? m.grabber.sid : null;
      m.playWords(Word.EnableSwing, m.vm.env.sessionId(by, Number.isInteger(sid) ? sid : null), Word.End);
      if (m.isHeldByPet) this.count = 0;
      else {
        m.fear += m.roach ? 100 : 45;
        lookOfCursor(run).jumpCutToCursor(0);
        lookOfCursor(run).pushTransitionToNeutral(1);
      }
      turning.aimOff = 0;
      turning.setDriftTarget(dice.int(3) - 4);
    }
    if (m.grabber === null || (m.grabber === CURSOR && !run.lhist[0] && !run.rhist[0])) { m.breakOff(); this.begin(Doing.falls); return; }
    if (m.playOn()) {
      if (!m.isHeldByPet) m.fear += 5;
      else if (this.count < dice.int(3) + 2) this.count++;
      else if (!m.roach) { this.begin(Doing.playsDead); return; }
      m.play(m.roach ? Act.roachDangles : Act.dangles);
      if (dice.percent(50)) m.playAlong(Act.whiskers);
      m.playOn();
    }
    const [tailX, tailY] = m.ballAt(Ball.tail), [handX, handY] = run.chist[0]!, [x, y] = m.place;
    m.moveTo([x + handX - tailX, y + handY - tailY]);
  }

  private isLetGo(): void {
    const { m } = this;
    m.setGrabbing(null);
    m.vm.swing = null;
    if (m.grabber === CURSOR) lookOfCursor(m.run).pushTransitionToNeutral(0);
  }

  private comeDown(begins: boolean): void {
    const { m } = this, turning = m.vm.fudgers[Channel.Rotation]!, kicking = m.roach ? Act.roachDangles : Act.dangles;
    if (begins) {
      m.grabber = null;
      m.playWords(Word.ThrowMe, Word.End);
      turning.setDriftTarget(0);
      turning.aimOff = 1;
      this.settled = !m.isHighUp();
      if (this.settled) m.getUp(STANDING); else m.play(kicking);
    }
    const played = m.playOn();
    if (!this.settled && !m.isHighUp()) { this.settled = true; m.breakOff(); m.play(Act.startles); }
    if (!played) return;
    if (this.settled) this.go(Outing.explores); else { m.play(kicking); m.playOn(); }
  }
}
