// The toy car. It drives about by itself, forwards, backwards and round corners, and beeps; what it bumps into it
// pushes along. The arrow keys steer it.
import { withCursor } from '@/sim/scene/cursor';
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { CURSOR, F_AREAS, getAdj, isPet, isToy, type Point, type Rect, type Sprite } from '@/sim/mind/sprites';
import type { HandledPet } from '@/sim/mind/brain';
import { Attr, Event, Stuff } from '@/sim/mind/words';
import { setDirty } from '../stage/dirty';
import { toy, type ToyModule } from './describe';
import { contains, half, middle, overlap, shifted } from './geometry';
import { everything, isHeld, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { hostName, registry } from './host';
import { push } from './moving';
import { Color } from './nature';
import { horizonAt, setDrawRect, smoothHorizonAt, worldBoundary } from './place';
import { Sound, diceOf, playFoleySound, playSoundIndex, playSurfaceContactSound } from './sounds';
import { stateOf } from './state';
import { SceneSurroundings } from './surroundings';
import { Toy } from './toy';
import type { Oberon, ToyRun, ToySprite } from './types';

/** The four ways it can go, one after the other to the right, seen from above: down and to the right first. */
const WAYS = ['SE', 'SW', 'NW', 'NE'];
const STEPS: readonly Point[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
/** Where a thing goes that is hit on each of them, in half turns. */
const HITS = [0.25, 0.75, -0.75, -0.25];
const groups = (what: string): readonly string[] => WAYS.map((way) => what + way);
const GRABBED = groups('Grabbed'), DROPPED = groups('Dropped'), RESTING = groups('Resting'), DRIVING = groups('Driving'), BEEPING = groups('Beeping');
const turning = (from: number, to: number): string => `Turning${WAYS[from]}${WAYS[to]}`;

const Act = { rest: 0, forward: 1, back: 2, race: 3, turn: 4, beep: 5 } as const;
type Act = (typeof Act)[keyof typeof Act];
/** How fast it goes then, and by how much it gets faster or slower in a frame. */
const PACE = [0, 10, -10, 20, 10, 0], GAIN = 0.5;
const drives = (act: Act | null): boolean => act === Act.forward || act === Act.back || act === Act.race;
/** What it does by itself for a while; one time in five it is something else, by chance. */
const PLANS: readonly (readonly Act[])[] = [
  [Act.forward, Act.turn, Act.forward, Act.turn, Act.forward, Act.turn], [Act.back, Act.turn, Act.back, Act.turn, Act.back, Act.turn],
  [Act.forward, Act.forward, Act.turn], [Act.race, Act.race, Act.turn],
];

const Key = { left: 0x25, up: 0x26, right: 0x27, down: 0x28 } as const;
/** For so many plans after the last key it waits for another. */
const PATIENCE = 20;
/** Things as big as this stay where they are. */
const BIG = 100;
/** Frames between two bumps. */
const DAZED = 20;
/** There are twelve beeps; the last frightens the pets. */
const BEEPS = 12, FRIGHTENING = 11;
/** Its sounds: where they begin, and how many there are of each. */
const Noise = { pickedUp: [0, 5], putDown: [5, 5], bump: [10, 3], start: [13, 2], drive: [15, 2], stop: [17, 2], beep: [19, BEEPS], horror: [30, 1] } as const;

type Startled = HandledPet & { areWeAsleep(): boolean };

class Car extends Toy {
  private way = 1;
  private nextWay = -1;
  private act: Act | null = null;
  /** The pictures for that wait already. */
  private begun = true;
  private acts: Act[] = [];
  private pace = 0;
  private readonly beepsAsNew: number;
  private beep: number;
  /** Frames in which these come: it beeps. */
  private beepFrames: number[] = [];
  private steered = 0;
  private steeredLeft = false;
  /** The way it is turning to is not in the pictures yet. */
  private turned = false;
  private dazed = 0;
  /** The motor: is it running, and frames until its next sound. */
  private running = false;
  private quiet = 0;
  /** It frightens every pet it runs into. */
  private readonly nasty: boolean;
  private flies = false;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    const dice = diceOf(run, t, 'nature');
    this.beep = this.beepsAsNew = dice.int(BEEPS);
    this.nasty = dice.percent(25);
    stateOf(t).landsOnLedges = false;
  }
  private beepKey(t: ToySprite): string { return `${hostName(t)}'s Beep`; }
  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    // OB-171: the original looks for it under another name than the one it was kept under
    const kept = isOn(fixesOf(run as never), 'OB-171') ? this.beepKey(t) : `${t.sid ?? 0}'s Beep`;
    if (!first) this.beep = registry(run)?.get(kept, this.beepsAsNew) ?? this.beepsAsNew;
    this.beepFrames = BEEPING.map((group) => t.strip!.commentIndex(group) + 1);
  }
  destroy(ob: Oberon, _run: ToyRun, t: ToySprite): void {
    if (!(ob.shl.saves && ob.shl.fullGame) || !stateOf(t).saveable) return;
    if (ob.shl.ending) ob.reg.set(this.beepKey(t), this.beep); else ob.reg.delete(this.beepKey(t));
  }
  freed(ob: Oberon, run: ToyRun, t: ToySprite): void { this.destroy(ob, run, t); }

  /** (So that no butterfly sits down on it.) */
  getSpeed(): number { return 10; }

  private noise(run: ToyRun, t: ToySprite, [first, count]: readonly [number, number]): void {
    playSoundIndex(run, t, first + (count > 1 ? diceOf(run, t, 'sounds').int(count) : 0));
  }
  private frightens(run: ToyRun): boolean { return !run.shl?.screenSaver; }

  // ---------------------------------------------------------------- every frame

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    if (stateOf(t).holder === null) this.drive(run, t);
    if (this.beepFrames.includes(t.player!.cur)) {
      playSoundIndex(run, t, Noise.beep[0] + this.beep);
      run.event(t, 'petEvent', this.beep === FRIGHTENING && this.frightens(run) ? Event.loudNoise : Event.shaken);
    }
    this.hum(run, t);
    if (this.pace !== 0 && !(this.act === Act.turn && this.begun)) this.move(run, t);
    run.updateFilmstripAndRect(t);
  }

  private keys(run: ToyRun): boolean { return Object.values(Key).some((key) => run.keysDown.has(key)); }
  /** Nearer to a pace. False: it goes at that. */
  private towards(pace: number): boolean {
    if (this.pace === pace) return false;
    this.pace += this.pace > pace ? -Math.min(this.pace - pace, GAIN) : Math.min(pace - this.pace, GAIN);
    return true;
  }
  private show(t: ToySprite, group: string, times: number): void { for (let i = 0; i < times; i++) t.player!.pushGroup(group); }
  /** The turn is over. */
  private straighten(t: ToySprite): void {
    if (!this.turned) return;
    this.turned = false;
    t.player!.reset(false);
  }
  private halt(acts: Act[]): void {
    this.acts = acts;
    this.pace = 0;
    this.act = null;
    this.begun = true;
  }

  private drive(run: ToyRun, t: ToySprite): void {
    const film = t.player!, dice = diceOf(run, t, 'driving'), often = (most: number): number => (this.steered ? 1 : dice.int(most) + 1);
    if (this.keys(run) && !this.steered) this.begun = true;
    if (!film.empty() && this.act !== null) {
      const { act } = this;
      if (drives(act)) this.bump(run, t);
      this.towards(PACE[act]!);
    }
    if (film.empty() && !this.begun && this.act !== null) {
      if (drives(this.act)) this.begun = true;
      else {
        this.straighten(t);
        if (this.towards(PACE[this.act]!)) film.pushGroup(DRIVING[this.way]!);
        else {
          if (this.act === Act.rest) this.show(t, RESTING[this.way]!, often(5));
          else if (this.act === Act.turn) {
            film.pushGroup(turning(this.way, this.nextWay));
            this.way = this.nextWay;
            this.turned = true;
          } else this.show(t, BEEPING[this.way]!, dice.int(3) + 1);
          this.begun = true;
        }
      }
    }
    if (!film.empty() || !this.begun) return;
    this.begun = false;
    if (this.keys(run)) this.acts = [];
    if (!this.acts.length) this.plan(run, t);
    this.act = this.acts.shift()!;
    if (this.act === Act.turn) {
      const right = this.steered ? !this.steeredLeft : dice.int(2) === 1;
      this.nextWay = (this.way + (right ? 1 : 3)) % 4;
      run.event(t, 'petEvent', Event.shaken);
    } else if (drives(this.act)) {
      this.straighten(t);
      this.show(t, DRIVING[this.way]!, often(5));
    }
  }

  private plan(run: ToyRun, t: ToySprite): void {
    const { keysDown } = run, dice = diceOf(run, t, 'driving');
    if (this.keys(run)) {
      this.steered = PATIENCE;
      this.steeredLeft = keysDown.has(Key.left);
      this.acts.push(keysDown.has(Key.up) ? Act.forward : keysDown.has(Key.down) ? Act.back : Act.turn);
    } else if (this.steered) {
      this.steered--;
      this.acts.push(Act.rest);
    } else {
      const plan = PLANS[dice.int(PLANS.length + 1)];
      if (plan) { this.acts.push(...plan); return; }
      for (let i = 0; i < 5; i++) {
        const act = dice.int(6) as Act, twice = dice.int(2) === 1;
        this.acts.push(act);
        if (twice && act !== Act.turn) this.acts.push(act);
      }
    }
  }

  // ---------------------------------------------------------------- what it runs into

  /** It hit something: it stops, beeps, and goes the other way. */
  private crash(t: ToySprite): void {
    t.player!.reset(false);
    this.halt([Act.beep, this.pace > 0 ? Act.back : Act.forward, Act.turn]);
    this.quiet = 0;
    this.running = false;
  }
  private bump(run: ToyRun, t: ToySprite): void {
    if (this.dazed) { this.dazed--; return; }
    const [left, top, right, bottom] = t.rect, body: Rect = [left + 20, top + 40, right - 20, bottom - 20];
    const things: (Sprite | typeof CURSOR)[] = everything(run, F_AREAS);
    withCursor(run, things);                               // it runs into the hand, too
    const hit = things.find((thing) => thing !== t && overlap(body, thing === CURSOR ? run.cursorRect! : thing.rect));
    if (!hit) return;
    if (isPet(hit) && run.tick % 14 === 0) this.meet(run, t, hit.pet.brain as unknown as Startled | null);
    else if (isToy(hit) && getAdj(hit, Attr.size) < BIG && !isHeld(run, hit)) {
      const code = run.beh[hit.id];
      const heading = (diceOf(run, t, 'driving').int(101) - 50) * 0.01 + Math.PI * HITS[this.way]!;
      if (code) {
        if (!code.getRooted?.(run, hit)) push(hit as ToySprite, this.pace + this.pace, heading);
        code.setUsed(run, hit as ToySprite, t);
      }
      if (!this.steered) { this.crash(t); this.dazed = DAZED; }
    }
    this.noise(run, t, Noise.bump);
  }
  /** A pet is frightened, or tells another. */
  private meet(run: ToyRun, t: ToySprite, pet: Startled | null): void {
    const other = pet?.getOtherSuitablePet() ?? null;
    if (!pet || other === null) return;
    if ((this.nasty || pet.areWeAsleep()) && this.frightens(run)) {
      this.noise(run, t, Noise.horror);
      run.event(t, 'petEvent', Event.loudNoise);
    } else if (diceOf(run, t, 'driving').percent(40) && this.frightens(run)) pet.pushEvent(TELLS_OF_CAR, null, other);
  }

  private hum(run: ToyRun, t: ToySprite): void {
    if (this.quiet) { this.quiet--; return; }
    if (this.pace === 0 && !this.running) return;
    const starts = !this.running;
    this.running = this.pace !== 0;
    this.noise(run, t, starts ? Noise.start : this.running ? Noise.drive : Noise.stop);
    this.quiet = !starts && this.running ? 18 : 16;
  }

  /** A step on; at the edges of the scene it turns back. */
  private move(run: ToyRun, t: ToySprite): void {
    const n = Math.trunc(this.pace), [stepX, stepY] = STEPS[this.way]!, x = middle(t.rect)[0] + stepX * n;
    const now = t.rect = shifted(t.rect, stepX * n, stepY * n);
    setDirty(t, true);
    const world = worldBoundary(run);
    // (the horizon is asked for where it goes to)
    if (!stateOf(t).wasInAir) world[1] = horizonAt(run, x) - half(0, now[3] - now[1]);
    let r = now;
    if (r[2] > world[2]) r = shifted(r, world[2] - r[2], 0);
    if (r[3] > world[3]) r = shifted(r, 0, world[3] - r[3]);
    if (r[0] < world[0]) r = shifted(r, world[0] - r[0], 0);
    if (r[1] < world[1]) r = shifted(r, 0, world[1] - r[1]);
    if (r === now) return;
    setDrawRect(run, t, r);
    if (this.steered) return;
    this.crash(t);
    this.noise(run, t, Noise.bump);
  }

  /** Thrown, or let go of in the air, it falls like other toys. */
  override doPhysics(run: ToyRun, t: ToySprite): void {
    const [left, , right, bottom] = run.playpen, horizon = smoothHorizonAt(run), { speed } = stateOf(t);
    if (new SceneSurroundings(run, this).dropped(t)) this.flies = !(contains([left, horizon, right, bottom], middle(t.rect)) && !(speed > 0));
    if (!this.flies) return;
    if (speed === 0 && t.rect[3] > horizon) this.flies = false;
    else super.doPhysics(run, t);
  }

  // ---------------------------------------------------------------- the hand

  override runClicksGrabbed(run: ToyRun, t: ToySprite): void {
    toyRunClicksGrabbed(run, this, t, GRABBED[this.way]);
    this.halt([]);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite): void {
    toyRunClicksDropped(run, this, t, DROPPED[this.way], RESTING[this.way]);
    this.halt([Act.beep]);
    this.quiet = 0;
    this.running = false;
  }
  override remInHostExtra(run: ToyRun, t: ToySprite): void { super.remInHostExtra(run, t, GRABBED[this.way]!, GRABBED[this.way]!); }
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void {
    if (kind === Sound.pickedUp) this.noise(run, t, Noise.pickedUp);
    else if (kind === Sound.putDown) {
      playSurfaceContactSound(run, t);
      this.noise(run, t, Noise.putDown);
    } else if (kind === Sound.hits) this.noise(run, t, Noise.bump);
    else playFoleySound(run, t, kind, stuff);
  }
}
/** One pet says that to another. */
const TELLS_OF_CAR = 38;

export const CARS: Record<string, ToyModule> = {
  'Red Toy Car': toy(Car, { nature: { kind: 0, color: Color.red, stuff: Stuff.plastic, size: [35, 45], weight: [35, 45], roughness: [30, 34], bouncy: [25, 35], messy: [75, 85],
    throwable: 60, rideable: 100, alive: 60 } }),
};
