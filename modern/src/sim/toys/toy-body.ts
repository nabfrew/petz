// The body of a toy that is made of balls: its files, how it is made and turned, its scripts, and how it is drawn.
// Built of the same parts as a pet (body/, draw/). Bones, bottles, the dirt a dog digs up, and hats have one (body-toy.ts).
//
// Loaded before hand.ts: it must not import that.
import { draws } from '../context';
import { copyBodyState, type BodyState } from '../body/body-state';
import { BallzBody } from '../body/ballz-body';
import { Channel, newFudgers, stepFudgers } from '../body/fudgers';
import { Env } from '../body/env';
import { takeSteps } from '../body/footsteps';
import { getBallPoint, moveFrameRect, moveFrameRectBall, statesDiffer } from '../body/frame-rect';
import { Frames } from '../body/frames';
import { PetFudge, type Owner } from '../body/pet-fudge';
import { parseScp, type ScriptFile } from '../body/script-file';
import { ScriptPlayer, type BodySprite } from '../body/script-player';
import { BallzHeader } from '../body/ballz-files';
import { BodyDrawer, artOf, colourTables, eyesOf, nobodys, type ArtIo, type ColourTables, type LooseIo } from '../draw/drawer';
import { Outlines } from '../draw/outlines';
import type { PortRng } from '../draw/rough';
import { DrawingMemory, sessionEdges } from '../draw/scene';
import { Texture, readTexture, type ShadeTables } from '../draw/textures';
import { findTextureFile } from '../looks/art-files';
import { Description, fileText } from '../looks/description';
import { Looks } from '../looks/looks';
import { Variants } from '../looks/variants';
import type { Point, Rect } from '../mind/sprites';
import { stagePicture } from '../stage/size';
import type { Canvas8 } from '../body/filmstrip';
import { setDrawRect } from './place';
import type { BallBody, ToyRun, ToySprite } from './types';

// ------------------------------------------------------------------ its files

/** Bodies that a scene may need at any moment: what a dog digs up, by the ground, and what a garment is worn on that lies about. */
const ALWAYS = ['DIRT', 'GRASS', 'SAND', 'CLOTHES'];
const COMMON = 'Petz_4_Rez';

interface BodyKit { io: ArtIo; name: string; dir: string; looksFile: string; looks: string; header: ArrayBuffer; scripts: ScriptFile; movements: Map<number, ArrayBuffer>; textures: (Texture | null)[] }

const looksOf = ({ looks, looksFile, header }: Pick<BodyKit, 'looks' | 'looksFile' | 'header'>, number: number): Looks => {
  const description = new Description(new Variants(number));
  description.read(looks, looksFile);
  return new Looks(description, new BallzHeader(header).numBallz).load();
};

/** All that is loaded, by upper-case name. */
export class BodyKits {
  readonly kits = new Map<string, BodyKit>();
  readonly colours: ColourTables;
  constructor(private readonly io: ArtIo) { this.colours = colourTables(io.palette); }

  static async open(io: LooseIo): Promise<BodyKits> {
    const all = new BodyKits(await artOf(io));
    for (const name of ALWAYS) await all.load(name, null);
    return all;
  }

  /** `folder`: the toy's own; what is not in there is the game's. */
  async load(name: string, folder: string | null): Promise<void> {
    const { io } = this, { manifest } = io;
    name = name.toUpperCase();
    if (this.kits.has(name)) return;
    const dir = folder && (manifest[`${folder}/LNZ`] ?? []).some((f) => f.toUpperCase() === `${name}.LNZ`) ? folder : COMMON, looksFile = `${dir}/LNZ/${name}.lnz`;
    const read = (kind: string, file: string): Promise<ArrayBuffer> => io.fetchBuf(`${dir}/${kind}/${file}`);
    const looks = fileText(await io.fetchBuf(looksFile)), header = await read('BHD', `${name}.bhd`), scripts = parseScp(await read('SCP', `${name}.scp`), `${name}.scp`);
    const movements = new Map<number, ArrayBuffer>();
    for (const file of manifest[`${dir}/BDT`] ?? []) { const group = new RegExp(`^${name}(\\d+)\\.bdt$`, 'i').exec(file)?.[1]; if (group) movements.set(Number(group), await read('BDT', file)); }
    const shades: ShadeTables = [io.exeTables.remapA, io.exeTables.remapB];
    const textures: (Texture | null)[] = [];
    // (no variant of theirs has other textures)
    for (const t of looksOf({ looks, looksFile, header }, 1).textureList) {
      let file: string;
      try { file = findTextureFile(t.file, manifest, [dir]); } catch { textures.push(null); continue; }
      textures.push(new Texture(readTexture(await io.fetchBuf(file), this.colours.pal, this.colours.itable), t.flag, t.p1, t.p2, shades));
    }
    this.kits.set(name, { io, name, dir, looksFile, looks, header, scripts, movements, textures });
  }
}

const opened = new WeakMap<object, Promise<BodyKits>>();
export function bodyKits(io: LooseIo): Promise<BodyKits> {
  let kits = opened.get(io);
  if (!kits) opened.set(io, kits = BodyKits.open(io));
  return kits;
}

/** For toys outside of a session. */
let outlines: Outlines | null = null;

class ToyDrawer extends BodyDrawer {
  constructor(kit: BodyKit, colours: ColourTables, number: number) {
    super();
    Object.assign(this, colours);
    this.io = kit.io;
    this.lnzPath = kit.looksFile;
    this.library = [kit.dir, kit.name];
    this.L = looksOf(kit, number);
    this.xb = this.bodyOf(kit.header, this.L);
    Object.assign(this.xb.libs[0]!, { dir: kit.dir, prefix: kit.name });
    this.tables = outlines ??= new Outlines(nobodys(1));
    this.dstate = new DrawingMemory();
    this.textures = [...kit.textures];                     // (a garment adds its own)
    this.rebuildScene();
  }
  protected bodyOf(movements: ArrayBuffer, looks: Looks): BallzBody { return new BallzBody(movements, looks); }
  protected another(): this { throw new Error('a toy is not made again'); }
}

// ------------------------------------------------------------------ how it moves

/** Also a mouse's: what their scripts ask is answered by chance. */
export class ToyScripts extends ScriptPlayer {
  override handleCallbacks(question: number, percent: number): number {
    if (question === 0) return this.env.draws.percent(percent) ? 1 : 0;
    return question === 1 ? this.env.draws.int(2) : 0;
  }
}

const HEFT = 6;
/** Its fudgers have no limits and no speeds of their own, and it has no eyes. */
export class ToyFudgers extends PetFudge {
  constructor(body: Owner) {
    super(body);
    this.fudgers = newFudgers();
    this.vm.swingAutoLen = 0;
    this.vm.heft = HEFT;
  }
  override update(): void { stepFudgers('toy', this.pet.xb.L.defaultScales, this.fudgers, this.vm.nbs); }
}

const TURNS = [Channel.Tilt, Channel.Rotation, Channel.Roll];
/** Half a turn to either side. */
const MOST_TURN = 128;

export type BodyRun = ToyRun & { readonly statics: Record<string, unknown> & { circles?: Outlines }; readonly rng: PortRng };

export class ToyBody implements BallBody, BodySprite {
  readonly drawer: BodyDrawer;
  readonly xb: BodyDrawer['xb'];
  readonly vm: ScriptPlayer;
  /** It is somewhere: then it stays in the scene. While it is made it is nowhere. */
  private hosted = false;

  /** Makes `s` a toy that has this body. `run`: a toy goes from one scene to another, and the faithful version's case then sets this. `resting`: how it lies, which is asked last. */
  constructor(public run: BodyRun, readonly s: ToySprite, name: string, resting: () => [tilt: number, turn: number, roll: number]) {
    Object.assign(s, { ballz: this, xsAlways: true, petDraw: (to: Canvas8) => this.draw(to) });
    const { kits, colours } = run.toyBallz, kit = kits.get(name.toUpperCase())!, number = Math.max(draws(run, 'toys/bodies').int(0x8000), 1);
    const drawer = this.drawer = new ToyDrawer(kit, colours, number);
    drawer.rng = run.rng;
    drawer.dstate.lines = sessionEdges(run.statics);
    drawer.tables = run.statics.circles ?? drawer.tables;
    this.xb = drawer.xb;
    const env = new Env(run.rng), vm = this.vm = new ToyScripts(new Frames(this.xb, (group) => kit.movements.get(group)!), env);
    env.screen = () => this.run.playpen;
    vm.initScriptSprite();
    const { fudgers } = new ToyFudgers(this as unknown as Owner);
    vm.loadScripts(kit.scripts);
    for (const i of TURNS) fudgers[i]!.setLowerLim(-MOST_TURN);
    for (const i of TURNS) fudgers[i]!.setUpperLim(MOST_TURN);
    [vm.nbs.pet_scale, vm.nbs.ball_scale] = this.xb.L.defaultScales;
    this.setXyzRotation(...resting());
    vm.cbs = copyBodyState(vm.nbs);
    vm.sprite = this;
    this.popScript();
    this.hosted = true;
  }

  // ---------------------------------------------------------------- turned

  setXyzRotation(tilt: number, turn: number, roll: number, now = true): void { this.vm.fudge.setXyzRotation(tilt, turn, roll, now); }
  aim(channel: number, to: number): void { this.vm.fudgers[channel]!.setAimTarget(to); }
  drift(channel: number, by: number): void { this.vm.fudgers[channel]!.setDriftTarget(by); }
  setFudgerNow(channel: number, to: number): void { this.vm.fudgers[channel]!.setFudgerNow(to); }
  clearAimOffs(): void { for (const i of TURNS) this.vm.fudgers[i]!.aimOff = 0; }

  // ---------------------------------------------------------------- its scripts

  popScript(): number | null { const done = this.vm.popScript(); this.forwardEvents(); return done; }
  /** A step without them: it only turns and swings. */
  popScriptLight(): void {
    const { vm, s } = this, before = this.getDrawRect(), rect = [...before] as Rect, swingsIn = (s.vars as { swingsIn?: Parameters<PetFudge['updateSwing']>[0] | null }).swingsIn ?? null;
    if (swingsIn !== null) vm.fudge.updateSwing(swingsIn);
    vm.fudge.update();
    moveFrameRect(this.xb, rect, vm.nbs, vm.cbs);
    vm.cbs.tick = vm.nbs.tick;
    if (rect.some((n, i) => n !== before[i]) || statesDiffer(vm.cbs, vm.nbs)) this.setDrawRect(rect);
    vm.cbs = copyBodyState(vm.nbs);
  }
  getNumFramesRemaining(): number { return this.vm.getNumFramesRemaining(); }
  pushStoredAction(action: number): void { this.vm.pushStoredAction(action, -1); this.forwardEvents(); }
  resetStack(kind: number, most: number): void { this.vm.resetStack(kind, most); this.forwardEvents(); }
  private forwardEvents(): void {
    const { events } = this.vm;
    this.vm.events = [];
    for (const e of events) this.run.event(this.s, 'toy', ...e);
  }

  // ---------------------------------------------------------------- where it is

  ballOffset(ball: number, rect: Rect = this.s.rect): Point { return getBallPoint(this.xb, this.vm.nbs, rect, ball); }
  getDrawRect(): Rect { return [...this.s.rect]; }
  setDrawRect(rect: Rect): void { setDrawRect(this.run, this.s, rect, this.hosted); }
  moveFrameRect(rect: Rect, next: BodyState, now: BodyState): void { moveFrameRect(this.xb, rect, next, now); }
  moveFrameRectBall(rect: Rect, next: BodyState, now: BodyState, ball: number): void { moveFrameRectBall(this.xb, rect, next, now, ball); }
  /** It has no paws: whatever is asked for is its first ball. */
  mapFromUBall(_ball: number): number { return 0; }
  footstepCues(cues: number): void { takeSteps(this.run as never, this, cues); }
  locationClipping(rect: Rect): void {
    const v = this.s.vars, [left, top, right, bottom] = this.run.playpen;
    if (!this.hosted || v.hostPet || v.host_toy || v.in_case) return;
    const move = (dx: number, dy: number): void => { rect[0] += dx; rect[1] += dy; rect[2] += dx; rect[3] += dy; };
    if (rect[2] < left) move(left - rect[2], 0);
    if (rect[3] < top) move(0, top - rect[3]);
    if (rect[0] > right) move(right - rect[0], 0);
    if (rect[1] > bottom) move(0, bottom - rect[1]);
  }

  draw(to: Canvas8): void {
    const picture = stagePicture(this), { nbs } = this.vm;
    picture.load(to.img);
    this.drawer.drawInto(picture, nbs, this.s.rect, eyesOf(nbs), nbs.tick);
  }
}

