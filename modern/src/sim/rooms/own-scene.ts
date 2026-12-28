// A scene that a player made with the original's Playscene Editor, as a room to go to. Its file says all there is to it
// (files/scene-file.ts): a picture, how high the ground is and what it is made of, ledges, mouse holes, pictures that
// come and go, and sounds. What pets and toys do in it, they do by themselves; toys that are left there stay.
import { isOn } from '@/core/fixes';
import { fixesOf } from '../context';
import type { GroundKind, Outline, ScenePlan } from '../files/scene-file';
import { initLairHost } from '../keeping/records';
import { tdiv, timeGetTime } from '../math/petmath';
import { enterHole } from '../mice/holes';
import type { Mouse, MouseSession } from '../mice/mouse';
import type { Point, Rect } from '../mind/sprites';
import { Attr } from '../mind/words';
import { describe } from '../scene/making';
import type { Scene } from '../scene/scene';
import type { SceneSprite } from '../scene/types';
import { SurfaceMap } from '../toys/ground';
import type { Picture } from '../toys/pictures';
import { addLedge, ledgesOf, newLedge, type Ledge } from './ledges';
import { horizonOf, innerRect, isInside } from './outlines';
import { backgroundOf, PictureStrip } from './own-pictures';
import { chance, Passer, percent, RATES, SwitchPicture } from './own-scene-parts';
import { Room } from './room';

const CELL = 8;
const LAIR = { etype: 3, adj: [[Attr.color, 1], [Attr.stuff, -1], [Attr.size, 0], [Attr.weight, 0], [Attr.throwable, 60]] as [number, number][], name: 'Lair' };
const BEHIND = -50000, FIRST_NUMBER = 1000, SECOND = 1000;
/** Mice that live nowhere here wait in a hole outside of the picture. */
const OUTSIDE: Rect = [1100, 275, 1101, 276];
/** What can be dug, by the scene's numbers: the pictures of holes in sand, earth and grass (toys/dug.ts). */
const HOLES: Readonly<Record<number, string>> = { 1: 'HOLE_S1', 2: 'HOLE_D1', 3: 'HOLE_G1' };


/** Everywhere of the same kind; only how far things bounce goes by what the player drew. */
class OwnGround extends SurfaceMap {
  constructor(private readonly place: OwnPlace, [, , wide, high]: Rect, screen: Rect) {
    const cols = wide / CELL, flat = new Array<number>(cols).fill(0);
    super({ cellSize: CELL, cols, map: new Uint8Array(cols * high / CELL), horizon: flat }, screen);
  }
  setHorizon(heights: readonly number[]): void { heights.forEach((h, i) => { this.srf.horizon[i] = h; }); }
  override bouncey(x: number, y: number, amount: number): number { return (percent(this.place.belowAt(x, y).bounce) + 1) * 0.0099009900990099 * (amount * 0.01); }
}

function stripOf(frames: readonly Uint8Array[] = [], clear: number): PictureStrip | null {
  const strip = new PictureStrip(frames, clear);
  return strip.length ? strip : null;
}

export class OwnPlace {
  readonly sc;
  /** It is outdoors; things fall, and can fly far above it. */
  readonly physics2d = false;
  readonly climbable = false;
  readonly footsteps = true;
  readonly indoor = false;
  readonly grow = [0, -1000, 0] as const;
  readonly banner = true;
  readonly menu = true;
  /** What sounds there stops when the player leaves. */
  readonly stopsSound = true;

  private readonly switchStrips: readonly (PictureStrip | null)[];
  private readonly passerStrips: readonly (PictureStrip | null)[];
  // ---- of a visit
  private holes: SceneSprite[] = [];
  private ledges: Ledge[] = [];
  private switches: (SwitchPicture | null)[] = [];
  private passers: Passer[] = [];
  private pressed: number | null = null;
  // ---- of the session
  private holesMade = 0;
  private lastSecond = 0;
  private closesLines = false;

  /** `picture`: the background, where another than this engine had to read it. */
  constructor(readonly name: string, readonly plan: ScenePlan, private readonly picture: Picture | null = null) {
    this.sc = { background: '', ledges: [], toys: [],
      sprites: [{ id: 'lair', class: 'Sprite_Lair', alpo: LAIR, filmstrip: undefined, frame: null, rect: { rect: OUTSIDE }, z: BEHIND, sortFlag: true, stacked: true, draw: [] }] };
    this.switchStrips = plan.switches.map((q) => stripOf(q.picture?.names.length ? q.picture.frames : [], q.clear));
    this.passerStrips = plan.passers.map((q) => stripOf(q.frames, q.clear));
  }

  // ---------------------------------------------------------------- what others ask

  surface(run: Scene): SurfaceMap {
    this.closesLines = isOn(fixesOf(run), 'OB-292');
    return new OwnGround(this, run.playpen, run.playpen);
  }
  loadBackground(run: Scene & { readonly session: { loadTilePort(run: Scene): void } }): void { run.session.loadTilePort(run); }
  usesBackground(): boolean { return false; }

  lairs(run: Scene): SceneSprite[] { return [run.props.lair!, ...this.holes]; }
  hasMice(): boolean { return this.holes.length > 0; }
  /** They come out of the holes later, by themselves. */
  moveMice(ses: MouseSession, run: Scene): void { for (const m of ses.mice) enterHole(ses, m, run.props.lair!); }

  private within({ points }: Outline, [x, y]: Point): boolean { return isInside(points, x, y, this.closesLines); }
  belowAt(x: number, y: number): GroundKind { return this.plan.grounds.find((q) => this.within(q, [x, y])) ?? this.plan.ground; }
  /** The pictures of a hole that is dug there. */
  holeAt(x: number, y: number): string | undefined { return HOLES[this.belowAt(x, y).hole]; }

  /** One of the sounds that are in its file. */
  play(run: Pick<Scene, 'event'>, name: string): void { run.event(null, 'user_sound', name); }

  // ---------------------------------------------------------------- a visit

  furnish(run: Scene): void {
    const { plan } = this;
    for (const { points } of plan.ledges) this.ledges.push(this.ledgeAt(run, innerRect(points)));
    for (const { points } of plan.mouseHoles) this.holes.push(this.makeHole(run, innerRect(points)));
    this.switches = plan.switches.map((q, i) => {
      const strip = this.switchStrips[i];
      return strip ? new SwitchPicture(run, i, q, strip, (isOn) => run.session.reg.set(this.switchKey(i), isOn ? 1 : 0)) : null;
    });
    this.passers = plan.passers.map((q, i) => new Passer(run, i, q, this.passerStrips[i]!));
    run.bg ??= backgroundOf(plan, run.playpen, this.picture);
    this.loadBackground(run as never);
    this.switches.forEach((q, i) => { if (q && run.session.reg.get(this.switchKey(i), 0)) q.restore(run); });
    (run.surface as OwnGround).setHorizon(horizonOf(plan.horizon.points, run.playpen[2], isOn(fixesOf(run), 'OB-293')));
  }

  private switchKey(i: number): string { return `Playscene State_${this.name}_${this.plan.number}_${i}`; }

  /** It is removed: nothing is kept of it any more. */
  forget(run: Scene): void {
    const { reg } = run.session;
    this.plan.switches.forEach((_, i) => reg.delete(this.switchKey(i)));
    reg.delete(`Host Lair ${run.props.lair!.sid}'s OnceOnly`);
  }

  /** (Ledges are never taken away: between two visits they lie in a corner, and one of those is taken first.) */
  private ledgeAt(run: Scene, rect: Rect): Ledge {
    let ledge = ledgesOf(run as never).find((q) => q.rect[2] - q.rect[0] === 1);
    if (ledge) ledge.setBounds(rect); else addLedge(run as never, ledge = newLedge(run as never, rect, true));
    return ledge;
  }

  private makeHole(run: Scene, rect: Rect): SceneSprite {
    const s = run.prep({ id: `hole:${++this.holesMade}`, strip: null, frame: -1, rect, z: BEHIND, flag: true, draw: [], zfix: null, zmode: null, stacked: true });
    describe(s, LAIR);
    s.sid = run.session.newSessionId(FIRST_NUMBER);
    run.moveToArea(s);
    initLairHost(run.session as never, s);
    return s;
  }

  /** Everybody has left. */
  clear(run: Scene): void {
    const { reg } = run.session, [, , right, bottom] = run.playpen;
    this.switches.forEach((q, i) => { if (q) reg.set(this.switchKey(i), run.inArea(q.s) ? 1 : 0); });
    for (const ledge of this.ledges) ledge.setBounds([right - 1, bottom - 1, right, bottom]);
    for (const q of this.passers) q.end(run);
    for (const q of this.switches) q?.end(run);
    this.ledges = [];
    this.passers = [];
    this.switches = [];
    this.pressed = null;
    this.clearHoles(run);
  }

  /** In the original a mouse at home in one of them goes with it, for good (OB-294); here it waits outside of the picture. */
  private clearHoles(run: Scene): void {
    const session = run.session as unknown as MouseSession & Scene['session'], homeless: Mouse[] = [], stay = isOn(fixesOf(run), 'OB-294');
    while (this.holes.length) {
      const hole = this.holes.shift()!, n = this.holes.length + 1;
      for (const m of session.mice) {
        if (m.holeAt >= n) m.holeAt = m.getNewMouseholeIndex();
      }
      const inside = ((hole.vars.hosted ?? []) as { readonly mouseObj?: Mouse }[]).flatMap((s) => s.mouseObj ?? []);
      if (stay) for (const m of inside) enterHole(session, m, run.props.lair!); else homeless.push(...inside);
      hole.vars.hosted = [];
      run.areaRemove(hole);
      if (!run.shl.ending) session.reg.delete(`Host Lair ${hole.sid}'s OnceOnly`);
      delete run.beh[hole.id];
      delete run.props[hole.id];
    }
    for (const m of homeless) {
      Object.assign(m.s.vars, { delete: true, host_toy: null });
      run.crib.push(m.s as never);
      session.mice.splice(session.mice.indexOf(m), 1);
    }
  }

  // ---------------------------------------------------------------- a frame

  frame(run: Scene): void {
    if (run.mouse !== null && (run.vars.sUserGrab ?? null) === null && run.vars.sUserStop !== run.tick) this.click(run, run.mouse);
    if (!run.button && run.buttonPrev && this.pressed !== null) {
      if (this.plan.switches[this.pressed]!.kind === WHILE_HELD) this.switches[this.pressed]?.toggle(run);
      this.pressed = null;
    }
    for (const passer of this.passers) passer.frame(run);
    this.sounds(run);
  }

  private click(run: Scene, at: Point): void {
    this.plan.switches.forEach((q, i) => {
      if (!this.within(q, at)) return;
      this.playOne(run, q.sounds);
      this.switches[i]?.toggle(run);
      this.pressed = i;
    });
  }
  private playOne(run: Scene, names: readonly string[]): void { if (names.length) this.play(run, names[chance(run, names.length)]!); }

  /** Once in a second each of the four lists has its chance. */
  private sounds(run: Scene): void {
    const past = timeGetTime(run) - this.lastSecond;
    if (past <= SECOND) return;
    this.lastSecond += Math.trunc(past / SECOND) * SECOND;
    this.plan.timed.forEach((names, i) => {
      const rate = RATES[tdiv((RATES.length - 1) * percent(this.plan.rates[i]!), 100)]!;
      if (chance(run, rate) === 0 && names.length && (run.session.shl as { playsRoomSounds?: unknown }).playsRoomSounds) this.playOne(run, names);
    });
  }
}
const WHILE_HELD = 1;

export class OwnRoom extends Room {
  private get place(): OwnPlace { return this.scene.user as unknown as OwnPlace; }
  private get scene(): Scene { return this.run as unknown as Scene; }
  override furnish(): void { this.place.furnish(this.scene); }
  override clear(): void { this.place.clear(this.scene); }
  override frame(): void { this.place.frame(this.scene); }
}
