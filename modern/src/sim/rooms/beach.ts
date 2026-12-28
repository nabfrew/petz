// The Beach: clouds and a plane, birds, waves that wash things ashore and take others with them, and in some
// visits a hermit crab or a shell.
import { isOn } from '@/core/fixes';
import { fixesOf, type Draws } from '@/sim/context';
import { AdjMatch, M_ALL, T_EQ, T_NE, attributeOf, isPet, type Rect, type Sprite } from '@/sim/mind/sprites';
import { Attr, Event, Kind, Type } from '@/sim/mind/words';
import { middle, overlap } from '@/sim/toys/geometry';
import { glide, moveTo } from '@/sim/toys/moving';
import { stateOf } from '@/sim/toys/state';
import type { ToySprite } from '@/sim/toys/types';
import { Chorus, hear, isBeat } from './ambience';
import { RoomToy, strewToy } from './left-behind';
import { Passing } from './passing';
import { Room, roomDice, type Fixture, type RoomRun, type SceneryCode } from './room';
import { showFrom } from './scenery';

const SHELL = 26;
const SCENE: Rect = [0, 0, 1024, 768];
/** How low things fly. */
const SKY = 75;

// ---------------------------------------------------------------- the sky

/** Flies across the sky, to the right or to the left, and is gone. */
abstract class Flying implements SceneryCode {
  protected readonly dice: Draws;
  constructor(run: RoomRun, protected readonly p: Fixture) { this.dice = roomDice(run, p.id); }

  /** Sets off outside the scene. `room`: how far down it can start, for a picture of that height. */
  protected setOff(run: RoomRun, group: string, z: number, right: boolean, speed: number, room: (height: number) => readonly [range: number, up: number]): void {
    const { p, dice } = this;
    p.z = z;
    p.flag = true;
    p.player.reset(false);
    const [left, top, r, bottom] = showFrom(p, group), [range, up] = room(bottom), y = dice.int(range) - up;
    const dx = right ? SCENE[0] - r : SCENE[2] - left;
    p.rect = [left + dx, top + y, r + dx, bottom + y];
    const state = stateOf(p);
    state.speed = dice.int(40) * 0.01 + speed;
    state.heading = right ? 0 : Math.PI;
    p.frame = p.player.cur;
    run.moveToArea(p);
  }
  update(run: RoomRun, p: Fixture): void {
    const { speed, heading } = stateOf(p);
    glide(p, speed, heading);
    if (!overlap(p.rect, SCENE)) run.moveToCrib(p);
  }
}

/** Near, farther, far: the farther the slower. */
const CLOUDS = [{ group: 'PropA', z: -51000, speed: 1.2 }, { group: 'PropB', z: -52000, speed: 0.8 }, { group: 'PropC', z: -53000, speed: 0.4 }] as const;
class Cloud extends Flying {
  private kind: (typeof CLOUDS)[number] = CLOUDS[0];

  start(run: RoomRun, right: boolean): void {
    this.dice.int(1);                                      // (which sky: there is one)
    if (run.inArea(this.p)) return;
    this.kind = CLOUDS[this.dice.percent(50) ? this.dice.int(2) : this.dice.int(3)]!;
    const { group, z, speed } = this.kind;
    this.setOff(run, group, z, right, speed, (height) => { const half = Math.trunc(height / 2); return [SKY - half, half]; });
  }
  override update(run: RoomRun, p: Fixture): void {
    if (p.player.empty()) p.player.pushGroup(this.kind.group);
    super.update(run, p);
    if (run.tick % 5 === 0) run.updateFilmstripAndRect(p);
  }
}

class Plane extends Flying {
  start(run: RoomRun, fast: boolean, right: boolean): void {
    this.dice.int(1);
    if (run.inArea(this.p)) return;
    const group = right ? (fast ? 'PropA' : 'PropB') : fast ? 'PropC' : 'PropD';
    this.setOff(run, group, -50000, right, fast ? 2 : 1.6, (height) => [SKY - height, 0]);
  }
}

// ---------------------------------------------------------------- the waves

/** Every corner of it, edges included. */
const isWithin = (r: Rect, q: Rect): boolean => q[0] <= r[0] && r[2] <= q[2] && q[1] <= r[1] && r[3] <= q[3];
/** The lightest things only: what is bigger stays. */
const MAX_SIZE = 50;

/** What a wave brings: one of two, or what the next line says. */
function washedAshore(dice: Draws): string {
  const or = (a: string, b: string): string => (dice.percent(50) ? a : b);
  if (dice.percent(50)) {
    if (dice.percent(95)) return or('Driftwood', 'Fish Bone');
    return dice.percent(50) ? or('Red Boomerang', 'Plate of Leftovers') : or('Catz Plush', 'Dogz Plush');
  }
  return dice.percent(50) ? or('Red Shell', 'White Shell') : or('Hermit Crab', 'Purple Shell');
}
const WASHED_ASHORE = ['Driftwood', 'Fish Bone', 'Red Boomerang', 'Plate of Leftovers', 'Catz Plush', 'Dogz Plush', 'Red Shell', 'White Shell', 'Hermit Crab', 'Purple Shell'];

class Wave extends Passing {
  /** The picture in which it is farthest up. */
  private highest = 0;
  /** The toy it takes out to sea: where that is, how fast it sinks, how far its middle is below its top. */
  private takes: { toy: ToySprite; x: number; y: number; sinks: number; height: number } | null = null;

  override start(run: RoomRun): void {
    super.start(run, 1);
    const { p, dice } = this;
    this.highest = p.player.cur + Math.trunc(p.strip.commentCount(p.player.cur) / 2);
    const x = dice.int(SCENE[2]), range = dice.percent(25) ? 50 : 25;
    moveTo(p, [x, SCENE[3] + dice.int(range)]);
    p.xsErase = true;
    run.updateFilmstripAndRect(p);
  }

  override update(run: RoomRun, p: Fixture): void {
    super.update(run, p);
    if (isBeat(run)) for (const pet of run.area.filter(isPet)) if (overlap(p.rect, pet!.rect!)) run.event(p, 'pushEvent', Event.sprayed, pet!.id);
    if (p.player.cur === this.highest) this.wash(run, p);
    this.pull(run);
  }

  private wash(run: RoomRun, p: Fixture): void {
    const { dice } = this, [x, y] = middle(p.rect), toys: Sprite[] = [];
    const loose = new AdjMatch(M_ALL, [[Attr.type, T_EQ, Type.toy], [Attr.kind, T_NE, Kind.hole], [Attr.kind, T_NE, 28]]);
    for (const s of run.area) if (s && loose.screenAlpo(s) !== null) toys.push(s);
    if ((toys.length <= 5 && dice.percent(4)) || (toys.length <= 10 && dice.percent(2))) {
      const toy = run.dllNew(washedAshore(dice)), code = (run.initToy(toy, true), run.placeToy(toy, x, y), run.beh[toy.id]!);
      code.setVelocity(toy, dice.range(-5, 5), -30);
      code.setUsed(run, toy, p);
      return;
    }
    const wave: Rect = [...p.rect], middlePart: Rect = [x - 60, Math.min(wave[1] + 30, wave[3] - 1), x + 60, wave[3]];
    let dx = dice.range(-5, 5), dy = dice.range(-5, 5);
    for (const toy of toys as ToySprite[]) {
      if (this.takes === null && isWithin(toy.rect, middlePart) && attributeOf(toy, Attr.size) <= MAX_SIZE && attributeOf(toy, 4) !== 100) {
        const [toyX, toyY] = middle(toy.rect);
        this.takes = { toy, x: toyX, y: toyY, sinks: 0, height: toyY - toy.rect[1] };
      } else if (isWithin(toy.rect, wave)) {
        dx += dice.range(-2, 2);
        dy += dice.range(-2, 2);
        run.beh[toy.id]!.setVelocity(toy, dx, dy);
        if (dice.percent(20)) run.beh[toy.id]!.setUsed(run, toy, p);
      }
    }
  }

  private pull(run: RoomRun): void {
    const { takes } = this;
    if (takes === null) return;
    const { toy } = takes;
    if (takes.y - takes.height >= (run.playpen as Rect)[3]) {
      run.beh[toy.id]!.setShouldIBeDeleted(run, toy);
      this.takes = null;
      return;
    }
    if (takes.sinks < 4) takes.sinks++;
    takes.x += this.dice.range(-1, 1);
    takes.y += takes.sinks;
    moveTo(toy, [takes.x, takes.y]);
  }
}

// ---------------------------------------------------------------- the room

const SHELLS = ['Green Shell', 'Purple Shell', 'Red Shell', 'White Shell'];
/** How long a gull cries, in frames: the next one waits for it. */
const GULLS = [126, 126, 182, 126, 182, 84];

export class Beach extends Room {
  static override readonly scenery = { cloud0: Cloud, cloud1: Cloud, cloud2: Cloud, plane: Plane, wave: Wave };
  static override readonly toys = [...new Set([...WASHED_ASHORE, ...SHELLS])];
  private readonly birds: Chorus;
  private readonly crab: RoomToy;
  /** When the next gull cries and the next wave comes, and in how many frames there is a cloud and a plane. */
  private gull = 0;
  private wave = 0;
  private cloud = 0;
  private plane = 0;
  private windFromLeft = false;

  constructor(run: RoomRun) {
    super(run);
    const dice = this.dice('birds');
    this.birds = new Chorus(run, dice, { starts: 5, goesOn: 90, sounds: [[40, [246, 14]]] }, dice.percent(25));
    this.crab = new RoomToy(run);
  }

  override enter(): void {
    const sky = this.dice('sky');
    this.wave = this.run.tick + 14 * (this.dice('waves').int(10) + 5);
    this.windFromLeft = sky.int(2) === 1;
    this.cloud = 140 + sky.int(140);
    this.plane = 420 + sky.int(420);
  }

  override furnish(): void {
    const { run } = this, dice = this.dice('toys');
    if (dice.percent(30)) this.crab.set(strewToy(run, dice, 'Hermit Crab'));
    if (dice.percent(30)) strewToy(run, dice, SHELLS[dice.int(4)]!);
  }

  /** The original deletes the crab even from the case, where the player has put it (OB-250). */
  private get crabGoes(): ToySprite | null { return isOn(fixesOf(this.run), 'OB-250') ? this.crab.here : this.crab.toy; }
  private get shells(): ToySprite[] { return this.run.area.filter((s): s is ToySprite => s !== null && attributeOf(s, Attr.kind) === SHELL); }
  override goingToys(): ToySprite[] { return [this.crabGoes, ...this.shells].filter((t) => t !== null); }
  override clear(): void {
    const { run, crabGoes } = this;
    if (crabGoes) run.deleteAlpo(crabGoes);
    this.crab.toy = null;
    for (const shell of this.shells) run.beh[shell.id]!.setShouldIBeDeleted(run, shell);
  }

  override frame(): void {
    const { run } = this, sky = this.dice('sky');
    if (this.cloud > 0) this.cloud--;
    else {
      this.cloud = 140 + sky.int(140);
      (run.beh[`cloud${sky.int(3)}`] as unknown as Cloud | undefined)?.start(run, this.windFromLeft);
    }
    if (this.plane > 0) this.plane--;
    else {
      this.plane = 1386 + sky.int(1386);
      if (sky.percent(25)) {
        const fast = sky.percent(50);
        (run.beh.plane as unknown as Plane | undefined)?.start(run, fast, !this.windFromLeft);
        if (!fast) hear(run, sky, [261, 1], 'anywhere');
      }
    }
    if (!isBeat(run)) return;
    const waves = this.dice('waves'), birds = this.dice('birds');
    if (run.tick > this.wave) {
      (run.beh.wave as unknown as Wave | undefined)?.start(run);
      hear(run, waves, [262, 5]);
      const soon = waves.percent(25);
      this.wave = run.tick + 14 * ((soon ? 10 : 20) + waves.int(20));
    }
    if (run.tick > this.gull) {
      const which = birds.int(GULLS.length);
      hear(run, birds, [240 + which]);
      this.gull = run.tick + GULLS[which]!;
    }
    this.birds.beat();
    if (birds.percent(10) && birds.percent(5)) hear(run, birds, [260, 1], 'anywhere');
  }
}
