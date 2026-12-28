// A pet in a scene: its body, the scripts that move it, its brain, and where it is drawn.
//
// The names of its fields and methods are the faithful version's: its brain, its hosts and the scenes use them.
import { takeSteps } from './footsteps';
import { onBodyOf } from '../stage/on-body';
import { mindOfBreed } from '../mind/pig';
import { aroundOpening } from '../draw/body';
import { eyesOf, type BodyDrawer } from '../draw/drawer';
import { loadPaint, type SavedColours } from '../draw/paint';
import type { StagePicture } from '../draw/picture';
import { sessionEdges, type BodyScene } from '../draw/scene';
import type { Outlines } from '../draw/outlines';
import { HEAD_AREAS, Kind } from '../looks/body-parts';
import { BREEDS } from '../looks/breeds';
import type { Choices } from '../looks/variants';
import { registerGoal, registerPlan } from '../mind/goal-registry';
import type { Run, Sprite } from '../mind/sprites';
import { PetFudge, breedKey } from '../pet/petfudge';
import { stagePicture } from '../stage/size';
import { moveTo } from '../toys/moving';
import { clipToPlaypen, horizonAt } from '../toys/place';
import type { ToyRun, ToySprite } from '../toys/types';
import { middle } from './align';
import type { BallzBody } from './ballz-body';
import type { BodyState } from './body-state';
import { Env } from './env';
import { getBallPoint, moveFrameRect, moveFrameRectBall, type Clip } from './frame-rect';
import { Frames, type Point, type Rect } from './frames';
import type { ScriptFile } from './script-file';
import { ScriptPlayer, type BodySprite } from './script-player';

/** Goals, scripts and brains speak of balls by numbers that are the same for cats and dogs: for each the ball of the skeleton. */
const BALL_OF: Readonly<Record<number, readonly number[]>> = {
  [Kind.Cat]: [-1, 24, 36, 7, 49, 53, 22, 23, 34, 35, 37, 14, 15, 27, 28, 6, 2, 3, 43, 55, 66, 65, 67, 68, 69, 70, 71, 72, 73, 1000, 67],
  [Kind.Dog]: [-1, 52, 54, 51, 20, 45, 13, 37, 12, 36, 55, 8, 32, 14, 38, 50, 48, 49, 57, 63, 66, 65, 67, 68, 69, 70, 71, 72, 73, 1000, 67],
};
/** The four paws among them, and the bit a frame has for each that is in the air. */
const PAWS = [[0x08, 6], [0x10, 7], [0x20, 8], [0x40, 9]] as const;

/** States of the brain (src/sim/mind): in these the pet can be above the horizon, for it is held, climbs, falls, flies... */
const OFF_THE_GROUND = new Set([0x0a, 0x0d, 0x10, 0x11, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x41]);
/** ... in these it leaves no footprints, in this one it walks; and in these it goes in and out through the pet door. */
const WITHOUT_PRINTS = new Set([0x0d, 0x10, 0x28, 0x29]), WALKING = 4, IN_THE_DOOR = new Set([0x0e, 0x48]);
/** Poses of a cat that stands on its hind legs. */
const UPRIGHT = new Set([0x6f, 0xbe]);
/** Turned this far to the front or the back, a pet comes no nearer to the horizon. */
const TO_THE_FRONT = 0x50;
/** Of a pet this much must stay in the scene. */
const AT_THE_SIDE = 5;
/** Pets are drawn after what is a little nearer than they are. */
const IN_FRONT = 50;

/** The faithful version's brain, as far as a body asks it. */
interface PetBrain extends Clip {
  readonly shl: { readonly screenSaver?: unknown };
  /** On its way in or out through a door. */
  readonly behindDoor?: unknown;
  /** 0: not seen while it goes through the door. */
  readonly isShown?: number;
  readonly sm: { readonly cur: number };
  readonly adjSpecies: number;
  readonly host?: { readonly inside?: unknown } | null;
  getSpriteRotation1(): number;
  setDirty?(): void;
  setPetBiorhythm3(which: number, value: number): void;
  initLinezFileStuff(): void;
  start(): void;
  runClicks(): void;
  runUpdate(): void;
}

/** A pet that is made for good, new or out of its file: petinit.js draws the random numbers for that between the steps here. */
interface NewPet {
  coatSeed(run: PetRun): number;
  coatChoices?(run: PetRun): Choices | null;
  beforeScriptSprite(pet: PetSprite): void;
  afterScriptSprite(pet: PetSprite): void;
  afterLoadScripts(pet: PetSprite): void;
  readonly loaded: { readonly pod: { readonly colors: SavedColours | null } } | null;
}

type PetRun = Run & {
  readonly statics: Record<string, unknown> & { circles?: Outlines };
  stamp?(s: Sprite): void;
  event(s: Sprite, what: string, ...more: unknown[]): void;
};

interface Options {
  /** The looks of its breed, when the pet's own are a scene's (its host). */
  breed?: string | null;
  /** It lives in a scene. */
  host?: boolean;
  newpet?: NewPet | null;
  /** False: whoever has it starts its brain. */
  start?: boolean;
}

/** 'Catz/Calico/LNZ/CA.lnz' and '\sounds\casnd.txt' -> 'Catz/Calico/CASND' */
function soundsOf(looks: string, sounds: string): string | null {
  if (!sounds || !looks) return null;
  return `${breedKey(looks)}/${sounds.replaceAll('/', '\\').split('\\').pop()!.replace(/(.)\.[^.]*$/, '$1').toUpperCase()}`;
}

export class PetSprite implements BodySprite {
  readonly xb: BallzBody;
  /** 1 a cat, 2 a dog; the bunny and the pig are made like one but are neither. */
  readonly species: number;
  readonly isCatz: boolean;
  readonly isDogz: boolean;
  readonly vm: ScriptPlayer;
  readonly s: Sprite & Record<string, any>;
  readonly brain: PetBrain | null = null;
  readonly hostChar: 0 | 1;
  readonly newpet: NewPet | null;
  /** Its portrait (portrait.ts). */
  headShot: Uint8Array | null = null;
  /** How its sounds are played: volume, pan, pitch, whether over and over. Scripts change it, and it stays so. */
  readonly snd = [100, 0, 0, 0];

  /**
   * `drawer`: with all that is loaded for the pet. `at`: where a pet without a door comes into the scene.
   * `brain`: the tables its brain needs; null: it has none and goes on playing `actions`.
   */
  constructor(readonly run: PetRun, public drawer: BodyDrawer, movementsOf: (group: number) => ArrayBuffer, scripts: ScriptFile, readonly actions: readonly number[], private readonly at: Point,
    id = 'pet:0', brain: unknown = null, { breed = null, host = false, newpet = null, start = true }: Options = {}) {
    const looks = breed ?? drawer.lnzPath;
    if (newpet) this.drawer = drawer = drawer.withSeed(newpet.coatSeed(run), newpet.coatChoices?.(run));
    this.newpet = newpet;
    this.hostChar = host ? 1 : 0;
    drawer.rng = run.rng;
    drawer.dstate.lines = sessionEdges(run.statics);
    drawer.tables = run.statics.circles ?? drawer.tables;
    const xb = this.xb = drawer.xb, { L } = xb, own = BREEDS[drawer.breed ?? ''];
    this.species = xb.species;
    this.isCatz = this.species === Kind.Cat && !own?.odd;
    this.isDogz = this.species === Kind.Dog && !own?.odd;
    if (drawer.breed === 'Catz/Bunny') {                                    // a goal that never starts; but it is counted
      registerGoal(run, 'DEF ', 0x4e96, 'bunnyStuff', [0, 0, 0x4e, 0, 0, 0, 0, 0], null);
      registerPlan(run, 'BUN', 'bunnyStuff', null as never);
    }
    const env = new Env(run.rng), vm = this.vm = new ScriptPlayer(new Frames(xb, movementsOf), env);
    env.screen = () => this.run.playpen;                      // (it goes from place to place)
    newpet?.beforeScriptSprite(this);
    vm.initScriptSprite();
    newpet?.afterScriptSprite(this);
    vm.loadScripts(scripts);
    newpet?.afterLoadScripts(this);
    if (newpet?.loaded) loadPaint(drawer, newpet.loaded.pod.colors);
    [vm.nbs.pet_scale, vm.nbs.ball_scale] = L.defaultScales;
    new PetFudge(this, breedKey(looks));                                    // (it becomes vm.fudge)
    for (let layer = 0; layer < 3; layer++) vm.resetLayeredAction(layer);
    if (!brain) this.playAll();
    this.s = { id, pet: this, strip: null, frame: -1, rect: [0, 0, 0, 0], z: IN_FRONT, flag: false, draw: null, zfix: null, zmode: null, stacked: false, vars: {},
      armed: true, player: null, xsAlways: true, sounds: soundsOf(looks, L.sounds), petDraw: (to: { img: Uint8Array }) => this.draw(to) } as never;
    run.stamp?.(this.s);
    vm.sounded = () => this.forwardEvents(this.run, this.s);
    if (brain) {
      this.brain = new (mindOfBreed(drawer.breed))(this as never, brain as never) as unknown as PetBrain;
      this.brain.initLinezFileStuff();
      if (run.case) vm.sprite = this;                                       // (it is in a door from the beginning)
      if (start) this.brain.start();
    }
  }

  private playAll(): void { for (const a of this.actions) this.vm.pushStoredAction(a, -1); }

  // ------------------------------------------------------------------ where it is

  getDrawRect(): Rect { return [...this.s.rect]; }
  setDrawRect(rect: Rect): void {
    const { s, brain } = this;
    Object.assign(s.vars!, { moved: true, grabRect: [0, 0, 0, 0] });
    s.rect = [...rect];
    if (brain?.setDirty) brain.setDirty(); else s.xsDirty = s.xsWhole = true;
    clipToPlaypen(this.run as unknown as ToyRun, s as unknown as ToySprite);
  }
  moveFrameRect(rect: Rect, next: BodyState, now: BodyState): void { moveFrameRect(this.xb, rect, next, now, this.brain); }
  moveFrameRectBall(rect: Rect, next: BodyState, now: BodyState, ball: number): void { moveFrameRectBall(this.xb, rect, next, now, ball, this.brain); }

  mapFromUBall(ball: number): number { return BALL_OF[this.species]![ball]!; }
  /** `paw`: its bit, see PAWS. */
  pawInAir(paw: number): boolean { return (this.vm.fd.flags(this.vm.nbs.frame) & paw) !== 0; }

  /** Must it stay below the horizon? */
  shouldDoHorizon(): boolean {
    const b = this.brain;
    return !b || !(b.shl.screenSaver || b.behindDoor || OFF_THE_GROUND.has(b.sm.cur));
  }
  /** Even with a paw that is in the air. */
  mustDoHorizon(): boolean {
    const b = this.brain;
    return b?.sm.cur === WALKING && !(b.adjSpecies === 1 && UPRIGHT.has(this.vm.startPose)) && Math.abs(b.getSpriteRotation1()) > TO_THE_FRONT;
  }

  /** Keeps the rectangle in the scene: the paws on the ground, and some of the pet to be seen. */
  locationClipping(rect: Rect): void {
    const { run, brain } = this, vars = this.s.vars as { host_toy?: Sprite | null; hostPet?: Sprite | null };
    if (vars.host_toy || vars.hostPet || brain?.host?.inside) return;       // what it is in moves it
    const [left, top, right, bottom] = run.playpen, ground = (x: number): number => horizonAt(run as never, x);
    const move = (dx: number, dy: number): void => { rect[0] += dx; rect[1] += dy; rect[2] += dx; rect[3] += dy; };
    if (this.shouldDoHorizon() && rect[1] < ground(middle(rect)[0])) {
      const all = this.mustDoHorizon() || rect[2] - left < AT_THE_SIDE || right - rect[0] < AT_THE_SIDE;
      const above = PAWS.filter(([paw]) => all || !this.pawInAir(paw)).map(([, ball]) => {
        const [x, y] = getBallPoint(this.xb, this.vm.nbs, this.s.rect, this.mapFromUBall(ball));
        return ground(x) - y;
      });
      move(0, Math.max(0, ...above));
    }
    if (rect[2] < left) move(left - rect[2], 0);
    if (rect[3] < top) move(0, top - rect[3]);
    if (rect[0] > right) move(right - rect[0], 0);
    if (rect[1] > bottom) move(0, bottom - rect[1]);
  }

  footstepCues(cues: number): void {
    const b = this.brain, prints = !!b && !(b.shl.screenSaver || b.behindDoor || WITHOUT_PRINTS.has(b.sm.cur));
    takeSteps(this.run as never, this, cues, this.isDogz, prints);
  }

  // ------------------------------------------------------------------ each frame

  click(): void {
    if (!this.brain) return;
    this.brain.runClicks();
    this.forwardEvents(this.run, this.s);
  }

  update(): void {
    const { vm, s, brain } = this, first = vm.sprite === null, step = (): number | null => vm.petPopScript(this.run.tick);
    if (brain) {
      // (its first step finds it on the screen, though it has no size yet)
      if (first && s.rect.every((n) => n === 0)) s.rect = [...this.at, ...this.at];
      brain.runUpdate();
      if (first) this.appearAt(middle(s.rect));
    } else {
      const done = step();
      if (first) this.appearAt(this.at);
      if (done !== null && done & 1) { this.playAll(); step(); }
    }
    this.forwardEvents(this.run, s);
  }

  private appearAt([x, y]: Point): void {
    this.xb.getCartesian(this.vm.nbs);
    const [l, t, r, b] = this.vm.nbs.bounds as Rect;
    this.s.rect = [0, 0, r - l, b - t];
    moveTo(this.s, [x, y]);
    this.vm.sprite = this;
  }

  /** What its scripts did goes into the scene's log, and its sounds are played. */
  forwardEvents(run: PetRun, s: Sprite): void {
    const { snd } = this, { events } = this.vm;
    this.vm.events = [];
    for (const e of events) {
      const [what, n] = e as [string, number];
      run.event(s, 'pet', ...e);
      if (what === 'soundSetVolume') snd[0] = n;
      else if (what === 'soundSetPan') snd[1] = n;
      else if (what === 'soundSetPitch') snd[2] = n;
      else if (what === 'soundLoop') snd[3] = n ? 1 : 0;
      else if (what === 'soundPlay') run.sound!(s, n, snd[3]!, snd[0]!, snd[1]!, snd[2]!);
    }
  }

  // ------------------------------------------------------------------ drawn

  /** How many balls its head has. */
  headTotal(): number {
    const { xb } = this;
    let n = 0;
    for (let i = 0; i < xb.nb + xb.nadd; i++) if (HEAD_AREAS.has(xb.area(i))) n++;
    return n;
  }

  draw(to: { img: Uint8Array }): void {
    const { brain, s, vm: { nbs } } = this;
    if (brain && brain.isShown === 0 && IN_THE_DOOR.has(brain.sm.cur)) return;
    const picture = stagePicture(this);
    picture.load(to.img);
    this.drawer.drawInto(picture, nbs, s.rect, eyesOf(nbs), nbs.tick, onBodyOf(this.run as never, s, this.headTotal()), this.clipOf(picture));
    picture.store(to.img);
  }

  /** Held in front of something, a pet is cut off at an opening: what is drawn of it before its parts that come out of it is taken away outside of there. */
  private clipOf(picture: StagePicture): BodyScene['clip'] {
    const b = this.brain;
    if (!b?.clipOn) return null;
    const before = aroundOpening(this.s.rect, b.clipRect).map((part) => picture.keep(part));
    return { threshold: b.clipBottom + b.clipTop, held: { rect: [...this.s.rect], opening: [...b.clipRect] }, fn: () => { for (const putBack of before) putBack(); } };
  }
}
