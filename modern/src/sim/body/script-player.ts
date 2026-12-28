// Plays the animation scripts of a body, a pet's, a mouse's or a toy's. The mind pushes actions; every step
// of the game popScript reads on to the next frame, does what the words on the way say, and works out the
// body's next state: layers on top, a blend from the movement before, the fudgers, and where on the screen the
// body is then. The parts: script-file.ts (the scripts), script-stack.ts (what is still to play), fudgers.ts,
// pet-fudge.ts (where it looks), align.ts (being at a certain place at a certain time).
import { isOn } from '@/core/fixes';
import { fixesOf } from '../context';
import { normAngle } from '../math/petmath';
import { processAlign, startAlign, startThrow, type AlignGoal, type AlignMove } from './align';
import { copyBodyState, freshBodyState, type BodyState } from './body-state';
import type { Env, PortRng, Target } from './env';
import type { Frames, Rect } from './frames';
import type { Fudger } from './fudger';
import { Channel, channelsOf } from './fudgers';
import type { PetFudge } from './pet-fudge';
import { wholeShare } from './rounding';
import { FIRST_ADDED, ScriptLibrary, Transitions, type ScriptAction, type ScriptFile } from './script-file';
import { Stack } from './script-stack';
import { WORD, Word } from './script-words';

/** The sprite a body is, as this file needs it: the faithful version's PetSprite, ToyBallz or Mouse. */
export interface BodySprite {
  s: { rect: Rect };
  getDrawRect(): Rect;
  setDrawRect(rect: Rect): void;
  /** Move `rect` along as the body goes over from one state to the next: its middle, or that ball, stays where it is. */
  moveFrameRect(rect: Rect, next: BodyState, now: BodyState): void;
  moveFrameRectBall(rect: Rect, next: BodyState, now: BodyState, ball: number): void;
  locationClipping(rect: Rect): void;
  footstepCues?(cues: number): void;
}

/** How to break off what is being played. */
export const Reset = {
  /** Let the action end, forget what comes after it. */
  AfterAction: 0,
  /** The same, but an action that has only just begun is broken off, and blended into what comes next. */
  Blend: 1,
  /** Now. */
  AtOnce: 2,
} as const;

/** What a script can ask in a BlockIf or PlayLayeredIf. */
const Question = { Chance: 0, SoundsGrown: 1, ScreenSaver: 2 } as const;

/** Where two pets that do something together are. An action that goes first is `First`, the other `Second`. */
export const Talk = { None: 0, Told: 1, Listens: 2, First: 3, Second: 4 } as const;
const DIALOG = [Talk.First, Talk.Second] as const;

const MAIN_STACKS = 6, LAYERS = 5, VARIANTS = 150, MOST_BLENDED = 100, FOREVER = 999;
/** The numbers a script's variant is picked by. */
const VARIANT_RANGE = 8192;

/** A layer: a movement added on top of the main one. */
interface Layer {
  stack: Stack;
  /** The frame its movement counts from; -1: the layer is not in use. */
  base: number;
  action: number;
  /** How often it is still to be played; 999: until it is stopped. */
  times: number;
  /** What the last question in it came to. */
  answer: number;
}

/** What the words on the way to a frame leave for the end of the step. */
interface Step {
  /** The ball that stays in place, -1 for none. */
  glue: number;
  lookUser: boolean;
  align: AlignGoal | null;
  letGo: boolean;
}

/** An event for the faithful version's log, which also plays the sounds: 'soundPlay', 'soundSetVolume', 'log'. */
type PlayerEvent = [what: string, ...args: (number | string)[]];

/**
 * When a pet thinks a movement through, goalexec.js copies every enumerable field, plays on, and puts them
 * back. So all that changes is a plain field, and what must not be copied has one of the names it leaves out
 * (fd, env, rng, events, sprite, actions, matrix, tracked, target, swing) or is not enumerable.
 */
export class ScriptPlayer {
  readonly rng: PortRng;
  events: PlayerEvent[] = [];
  /** null until the body has its place on the screen. */
  sprite: BodySprite | null = null;
  /** Set by the constructor of PetFudge, before the first step. */
  fudge!: PetFudge;
  /** Called as soon as a sound was played, so that it comes before what else happens in this step. */
  sounded: (() => void) | null = null;

  /** The state before, and the one it is drawn in. */
  cbs: BodyState = freshBodyState();
  nbs: BodyState = freshBodyState();
  /** The state before is up to date already. */
  private advanced = true;

  // -- the scripts
  declare private library: ScriptLibrary;
  /** The species' and breed's, some of them replaced by a toy's while the pet plays with it; and those the toy adds. */
  actions: readonly ScriptAction[] = [];
  dlActions: ScriptAction[] = [];
  /** Those that have gone again, by the same numbers. */
  private readonly returned: ScriptAction[] = [];
  dlCount = 0;
  /** 1: the toy's scripts are to go as soon as the body is not in one. That was so in the last action. */
  dlRemove = 0;
  dlSafe = 1;
  private matrix!: Transitions;
  /** Random numbers drawn ahead, which pick an action's variant: what is played again, is played the same. */
  declare private variants: number[];
  private variantAt = 0;
  /** The variant that was stored for an action, by its number. */
  private stored: Record<number, number> = {};

  // -- what is played
  /** An action inside an action plays on the next stack. */
  private stacks = Array.from({ length: MAIN_STACKS }, () => new Stack());
  private depth = 0;
  cur: Stack = this.stacks[0]!;
  private layers: Layer[] = Array.from({ length: LAYERS }, () => ({ stack: new Stack(), base: -1, action: -1, times: 0, answer: -1 }));
  /** The action that plays, -1 between two. How many steps it has played. */
  action = -1;
  framesPlayed = 0;
  /** The pose at the end of all that was pushed, and the pose the playing action started from. */
  private pose = 0;
  startPose = 0;
  /** 1: the next action is not led up to by a transition. */
  suppress = 0;
  /** The last step ended in the middle of a movement that must not be broken off. */
  private inAction = false;
  /** The blocks it is in: how often each is still to be done, and where it starts. */
  private blockDepth = 0;
  private blocks: { times: number; start: number }[] = [];
  /** Per depth, the answer to the last question there: a BlockElse needs it. */
  private answers: number[] = [];
  /** A block that waits for the other pet: which stack it is on, and where it ends. */
  private waiting = { depth: 0, end: 0 };
  dialog = 0;
  private lastTick = -1;

  // -- moving over from one movement to the next
  private alignPending = false;
  /** The frames of the movement that was broken off, and how many of them were blended into the new one already. */
  private blendFrames: number[] = [];
  private blended = 0;
  private blendGlue = -1;
  private pivot = -2;
  /** Bits: what happened in this step, by the number of the cue; in the layers. */
  cueMain = 0;
  cueLayer = 0;

  // -- where it looks: see pet-fudge.ts
  tracked: Target | null = null;
  trackEyesOnly = false;
  headTrackMode = 0;
  /** How far away something must be for the head to turn: small numbers turn it more. */
  headTrackAcuteness = 0x18;
  reverseHeadTrack = 0;
  /** What it turns toward, and what it hangs from. */
  target: Target | null = null;
  swing: Target | null = null;
  /** The length of that, and whether it depends on the size of the body. */
  swingLen = 0x93;
  swingAutoLen = 0;

  // -- being somewhere at a certain time: see align.ts
  alignGoal: AlignGoal | null = null;
  alignMove: AlignMove | null = null;
  /** How fast it gets slower when it is thrown. */
  heft = 6;

  constructor(readonly fd: Frames, readonly env: Env) {
    this.rng = env.rng;
    fd.xb.layersGlide = isOn(fixesOf(env.rng), 'OB-41');
    for (const name of ['library', 'variants']) Object.defineProperty(this, name, { value: null, writable: true });
  }

  /** The faithful version's modules write these as if they were the body's own. 1: the movement alone decides which way it is turned. */
  get turnsByItself(): number { return this.fudge.fudgers[Channel.Rotation]!.aimOff; }
  set turnsByItself(v: number) { this.fudge.fudgers[Channel.Rotation]!.aimOff = v; }
  get lookMode(): number { return this.nbs.look_mode; }
  set lookMode(v: number) { this.nbs.look_mode = v; }
  get fudgers(): Fudger[] { return this.fudge.fudgers; }
  set fudgers(v: Fudger[]) { this.fudge.fudgers = v; }

  ev(...event: PlayerEvent): void { this.events.push(event); }
  private log(what: string): void { this.ev('log', what); }

  // ------------------------------------------------------------------ the scripts

  initScriptSprite(): void {
    this.variants = Array.from({ length: VARIANTS }, () => this.env.draws.int(VARIANT_RANGE));
  }

  loadScripts(file: ScriptFile): void {
    this.library = ScriptLibrary.of(file);
    this.variantAt = this.env.draws.int(VARIANTS);
    this.actions = this.library.actions;
    this.matrix = this.library.transitions;
    this.pose = this.startPose = this.library.startPose;
    this.nbs.look_mode = 1;
    this.nbs.blend_frame = -1;
  }

  /** The scripts for playing with a toy, and with them maybe new frames; false when they are not to be had. */
  loadDownloadedScripts(file: ScriptFile | null, loadFrames: (() => void) | null = null): boolean {
    this.unloadDownloadedScripts();
    try {
      loadFrames?.();
      if (!file) throw new Error('no such file');
      const actions = [...this.actions];
      for (const a of file.actions) {
        const action = { ...a, downloaded: true };
        if (a.id < actions.length) actions[a.id] = action; else this.dlActions.push(action);
      }
      this.actions = actions;
      this.dlCount = this.dlActions.length;
      if (file.actions.some((a) => a.isTransition)) {
        this.matrix = new Transitions([...actions.entries(), ...this.dlActions.map((a, i) => [FIRST_ADDED + i, a] as const)]);
      }
    } catch (e) {
      this.log(`a toy's scripts were not loaded: ${(e as Error).message}`);
      this.unloadDownloadedScripts();
    }
    return this.dlCount > 0;
  }

  private unloadDownloadedScripts(): void {
    // A stack that is not in use may still name one of them, and takes it up again when the other pet is done talking
    // (stopWaitingForOtherPet). The original forgets only how many there are, and finds it where it was.
    this.dlActions.forEach((action, i) => { this.returned[i] = action; });
    this.dlRemove = this.dlCount = 0;
    this.dlActions = [];
    this.actions = this.library.actions;
    this.matrix = this.library.transitions;
    const { movements } = this.fd.xb;
    movements.giveBack();
    if (!movements.has(this.cbs.frame)) this.cbs.frame = 0;
    if (!movements.has(this.nbs.frame)) this.nbs.frame = this.cbs.frame;
  }

  /** At the end of an action: a toy's scripts go once two actions in a row had nothing to do with them. */
  private maybeUnload(): void {
    if (!this.dlRemove || this.env.envSaved) return;
    const { movements } = this.fd.xb;
    const safe = this.action >= 0 && this.action < this.actions.length && !this.actionOf(this.action).downloaded
      && !movements.isBorrowed(this.cbs.frame) && !movements.isBorrowed(this.nbs.frame);
    if (safe && this.dlSafe && this.depth === 0 && this.cur.empty()) this.unloadDownloadedScripts();
    else this.dlSafe = safe ? 1 : 0;
  }

  private actionOf(a: number): ScriptAction {
    const action = this.actions[a] ?? this.dlActions[a - FIRST_ADDED] ?? this.returned[a - FIRST_ADDED];
    if (!action) throw new Error(`no action ${a}`);
    return action;
  }

  private nextVariant(): number {
    if (this.variantAt >= VARIANTS) this.variantAt = 0;
    return this.variants[this.variantAt++]!;
  }

  getGlueBall(ball: number): number { return this.fd.glueBall(ball); }

  // ------------------------------------------------------------------ pushing

  private push(stack: Stack, words: readonly number[]): void {
    stack.compress();
    for (let i = 0; i < words.length && words[i] !== Word.End; i++) {
      if (words[i] !== Word.Sequence) { stack.append(words[i]!); continue; }
      const from = words[++i]!, to = words[++i]!, by = to < from ? -1 : 1;
      for (let frame = from; frame !== to + by; frame += by) stack.append(frame);
    }
  }

  pushScriptElements(...words: number[]): void { this.push(this.cur, words); }

  /** An action, and before it what leads to the pose it starts from. `variant` -1: any. Returns the variant it is. */
  pushStoredAction(a: number, variant: number): number {
    const action = this.actionOf(a), k = (variant === -1 ? this.nextVariant() : variant) % action.scripts.length;
    this.pushTransitionToNeutralPos(action.fromPose);
    this.push(this.cur, [Word.ActionStart, a]);
    this.push(this.cur, action.scripts[k]!);
    this.push(this.cur, [Word.AlignScripts, Word.ActionDone]);
    if (action.toPose !== this.library.anyPose) {
      this.suppress = 0;
      this.pose = action.toPose;
    }
    return k;
  }

  /** What leads from the pose everything pushed ends in to that one. False when nothing has to. */
  pushTransitionToNeutralPos(pose: number): boolean {
    const { startPose, anyPose } = this.library, from = this.pose;
    if (pose === from || this.suppress || pose === anyPose || from === anyPose) return false;
    if (pose === startPose || from === startPose) {
      this.pose = startPose;
      return false;
    }
    const way = this.matrix.way(from, pose);
    if (!way) this.log(`no transition from pose ${from} to ${pose}`);
    for (const a of way ?? []) this.pushStoredAction(a, -1);
    return true;
  }

  /** An action on top of the main one. */
  pushLayeredAction(a: number, variant: number, times: number, layer: number, base: number): void {
    if (times === 0) return;
    const l = this.layers[layer]!, { scripts } = this.actionOf(a);
    l.times = times;
    l.action = a;
    this.push(l.stack, [Word.LayerBase, base, layer]);
    this.push(l.stack, scripts[(variant === -1 ? this.nextVariant() : variant) % scripts.length]!);
    if (l.base < 0) l.base = 0;
  }

  resetLayeredAction(layer: number): void {
    const l = this.layers[layer]!;
    l.stack.clear();
    l.base = -1;
    l.times = 0;
    this.nbs.diff_a[layer] = -1;                // at once: not only when the next step is worked out
  }

  /** 1 if the layer still has a frame to show. */
  layeredFramesRemaining(layer: number): number { return this.layers[layer]!.stack.nextFrame() === undefined ? 0 : 1; }

  /** The frames that are left of the current action. */
  getNumFramesRemaining(): number { return this.cur.framesUntil(Word.ActionDone).length; }

  private openStack(): void {
    this.cur.pose = this.pose;
    this.cur.action = this.action;
    if (++this.depth >= MAIN_STACKS) throw new Error('too many actions inside of each other');
    this.cur = this.stacks[this.depth]!;
    this.cur.clear();
    this.pose = this.startPose;
  }

  private closeStack(): void {
    this.cur = this.stacks[--this.depth]!;
    this.pose = this.cur.pose;
    this.action = this.cur.action;
  }

  /** Breaks off what is played. `kind`: see Reset; `most`: how many frames of it may be blended into what comes next. */
  resetStack(kind: number, most: number): void {
    this.fudge.fudgers[Channel.FrontLegs]!.reset();
    this.blockDepth = 0;
    this.dialog = Talk.None;
    const action = this.action < 0 ? null : this.actionOf(this.action);
    const mustEnd = kind === Reset.Blend && this.framesPlayed > 1 && (this.inAction || action?.isTransition);
    if (kind === Reset.AfterAction || mustEnd) {
      const { cur } = this;
      cur.count = cur.look((w) => w === Word.ActionDone);
      cur.compress();
      [this.stacks[this.depth], this.stacks[0]] = [this.stacks[0]!, cur];
      this.depth = 0;
      this.pose = action ? action.toPose : this.startPose;
      this.push(cur, [Word.DisableFudgeAim, Channel.Rotation, Word.ResumeLayerRotation, -1, Word.AlignScripts]);
      return;
    }
    this.nbs.blend_frame = -1;
    this.nbs.blend_pct = 0;
    if (action) {
      const left = this.cur.framesUntil(Word.ActionDone);
      this.startPose = this.framesPlayed < left.length ? action.fromPose : action.toPose;
      this.blendFrames = kind === Reset.AtOnce ? [] : left.slice(0, Math.min(most, MOST_BLENDED));
      this.blended = 0;
      this.blendGlue = action.glue;
    }
    this.pose = this.startPose;
    this.suppress = 0;
    this.depth = 0;
    this.cur = this.stacks[0]!;
    this.cur.clear();
    this.alignGoal = this.alignMove = null;
    if (action) this.push(this.cur, [Word.ActionDone]);
    this.push(this.cur, [Word.DisableFudgeAim, Channel.Rotation, Word.GlueBall, this.fd.glueBall(action ? action.glue : -1)]);
  }

  /** The other pet is done talking: this one goes on after the block in which it waited, if it did. */
  stopWaitingForOtherPet(): void {
    if (this.dialog < Talk.Listens) return;
    this.dialog = this.dialog === Talk.Second ? Talk.Listens : Talk.Told;
    if (this.action >= 0) {
      this.blendFrames = this.cur.framesUntil(Word.ActionDone).slice(0, 5);
      this.blended = 0;
    }
    this.stacks[this.waiting.depth]!.cursor = this.waiting.end;
    this.depth = this.waiting.depth + 1;
    this.cur = this.stacks[this.depth]!;
    this.cur.clear();
    this.action = this.cur.action;
    this.push(this.cur, [Word.ActionDone, Word.Glue]);
  }

  /**
   * Keeps everything that a trial run changes (align.ts); what is returned puts it back. `layersToo`: also what
   * the layers still have to play.
   */
  remember(layersToo: boolean): () => void {
    const { cursor } = this.cur, rect = this.sprite?.s.rect, fudgers = this.fudge.remember();
    const all = { ...this }, copies = {
      cbs: copyBodyState(this.cbs), nbs: copyBodyState(this.nbs), stacks: [...this.stacks],
      layers: this.layers.map((l) => ({ ...l, stack: layersToo ? l.stack.copy() : l.stack })),
      blocks: this.blocks.map((b) => ({ ...b })), answers: [...this.answers], blendFrames: [...this.blendFrames],
    };
    return () => {
      Object.assign(this, all, copies);
      this.cur.cursor = cursor;
      if (rect) this.sprite!.s.rect = [...rect];
      fudgers?.();
    };
  }

  // ------------------------------------------------------------------ a step

  /** A step, unless there was one in this frame of the game already (then null). */
  petPopScript(tick: number): number | null {
    if (this.lastTick === tick) return null;
    const done = this.popScript();
    if (!done) this.lastTick = tick;
    return done;
  }

  /** The next frame. Returns 1 when there is nothing left to play after it. */
  popScript(): number {
    const { nbs, sprite, env, fudge } = this, rect = sprite?.getDrawRect() ?? null;
    if (!this.advanced) this.advanceToNextBallState(true);
    this.advanced = false;
    this.cueMain = this.cueLayer = 0;

    const step: Step = { glue: -1, lookUser: false, align: null, letGo: false };
    while (this.findNext()) {
      const word = this.read();
      if (word >= WORD) this.play(word, step);
      else if (!this.alignPending) { nbs.frame = word; break; } else this.goOverTo(word, step, rect);
    }

    this.framesPlayed++;
    nbs.pivot = this.pivot;
    const done = this.cur.empty();
    if (done) this.pose = this.startPose;
    if (this.target !== null) fudge.turnTo(this.target);
    if (this.blend()) step.glue = this.fd.glueBall(this.blendGlue);
    if (this.tracked !== null) fudge.track(this.tracked);
    if (this.swing !== null) fudge.updateSwing(this.swing);
    this.stepLayers();
    fudge.update();
    nbs.heading = normAngle(nbs.rot - this.fd.turnOf(nbs.frame) + 64);
    if (step.glue >= 0 && step.glue < this.fd.xb.nb) {
      this.keepTurn(step);
      if (rect) sprite!.moveFrameRectBall(rect, nbs, this.cbs, step.glue);
    } else if (rect) sprite!.moveFrameRect(rect, nbs, this.cbs);
    processAlign(this, rect);
    fudge.moveThrown(rect);
    if (rect && !env.envSaved) {
      sprite!.locationClipping(rect);
      if (this.cueMain || this.cueLayer) sprite!.footstepCues?.(this.cueMain);
    }
    if (rect) sprite!.setDrawRect(rect);

    if (done) this.push(this.cur, [Word.AlignScripts]);
    if (step.align) startAlign(this, step.align);
    if (step.letGo) startThrow(this);
    return done ? 1 : 0;
  }

  /** Back to the action around the one that ended, if need be. False when everything was played. */
  private findNext(): boolean {
    while (this.cur.empty()) {
      if (this.depth === 0) return false;
      this.closeStack();
    }
    return true;
  }

  /** From the last frame of one movement to the first of the next, in which the body may be turned and placed differently. */
  private goOverTo(frame: number, step: Step, rect: Rect | null): void {
    const { nbs, cbs, sprite } = this, ball = this.fd.glueBall(-1);
    this.alignPending = false;
    if (rect) sprite!.moveFrameRect(rect, nbs, cbs);
    nbs.frame = frame;
    this.keepTurn(step);
    if (rect) sprite!.moveFrameRectBall(rect, nbs, cbs, ball);
    this.advanceToNextBallState(false);
  }

  /** The state it is drawn in becomes the one before. The faithful version's stage says so as soon as the body was drawn (xstage.js). */
  advanceToNextBallState(count: boolean): void {
    this.cbs = copyBodyState(this.nbs);
    this.advanced = true;
    if (count) this.nbs.tick += 1;
  }

  /** Turns the body so that it faces the way it did, though the frame is one that faces another. */
  private keepTurn(step: Step): void {
    const { nbs } = this, turn = this.fd.checkAlignment(nbs.frame, this.cbs.frame);
    if (Math.abs(turn) <= 6) return;
    nbs.rot = normAngle(nbs.rot + turn);
    if (step.lookUser) this.fudge.headToUser();
  }

  /** One step of the blend from the movement that was broken off. True in the step after the last. */
  private blend(): boolean {
    const { nbs, blendFrames: old } = this;
    if (this.blended !== 0 && this.blended === old.length) {
      this.blended++;
      nbs.blend_frame = -1;
      nbs.blend_pct = 0;
      return true;
    }
    if (this.blended < old.length) {
      nbs.blend_frame = old[this.blended++]!;
      if (this.blended === 1) {
        nbs.blend_off = this.fd.offset(nbs.frame, nbs.blend_frame, this.fd.glueBall(this.blendGlue));
        old.length = Math.min(old.length, this.getNumFramesRemaining());
      }
      nbs.blend_pct = wholeShare(this.blended * 100, old.length + 1);
    }
    return false;
  }

  private stepLayers(): void {
    this.layers.forEach((l, i) => {
      if (l.base < 0) return;
      const { diff_a, diff_b } = this.nbs;
      while (!l.stack.empty()) {
        const word = l.stack.read(this.env.draws);
        if (word < WORD) {
          diff_a[i] = l.base;
          diff_b[i] = word;
          return;
        }
        if (word === Word.Cue) this.cueLayer = (this.cueLayer | 1 << l.stack.read(this.env.draws)) >>> 0;
        else if (word === Word.LayerBase) {
          const frame = l.stack.read(this.env.draws), other = l.stack.read(this.env.draws), of = other === -1 ? l : this.layers[other]!;
          of.base = frame === -1 ? of.stack.nextFrame() ?? 0 : frame;
        } else if (word === Word.BlockIf) {
          const question = l.stack.read(this.env.draws);
          l.answer = this.handleCallbacks(question, l.stack.read(this.env.draws));
          if (l.answer === 0) l.stack.skipBlock();
        } else if (word === Word.BlockElse) {
          if (l.answer !== 0) l.stack.skipBlock();
        // (other blocks are not known in a layer: a mouse always squeaks as it sniffs, though its script says every other time)
        } else if (!this.playSound(word, l.stack)) l.stack.skipArguments(word);
      }
      if (--l.times < 1) {
        diff_a[i] = diff_b[i] = l.base = l.action = -1;
        return;
      }
      if (l.times === FOREVER - 1) l.times = FOREVER;
      this.pushLayeredAction(l.action, -1, l.times, i, -1);
    });
  }

  // ------------------------------------------------------------------ the words

  private read(): number { return this.cur.read(this.env.draws); }

  /** What a script asks. Toys and mice answer differently (toys/toy-body.ts). */
  handleCallbacks(question: number, percent: number): number {
    if (question === Question.Chance) return this.env.draws.percent(percent) ? 1 : 0;
    if (question === Question.SoundsGrown) return this.env.adultFn?.() ? 1 : 0;
    return question === Question.ScreenSaver && this.env.shl30 === 0 ? 1 : 0;
  }

  private playSound(word: number, stack: Stack): boolean {
    if (word === Word.SoundVolume) {
      this.ev('soundSetVolume', stack.read(this.env.draws));
      return true;
    }
    if (word < Word.PlaySound1 || word > Word.PlaySound5) return false;
    const sounds = Array.from({ length: word - Word.PlaySound1 + 1 }, () => stack.read(this.env.draws)).filter((s) => s >= 0);
    if (sounds.length && !this.env.envSaved) {
      this.ev('soundPlay', sounds[this.env.draws.int(sounds.length)]!);
      this.sounded?.();
    }
    return true;
  }

  private play(word: number, step: Step): void {
    const { env, fudge } = this;
    switch (word) {
      case Word.Start: case Word.AlignStop: return;
      case Word.ResumeLayerRotation: this.read(); return;

      case Word.ActionStart: this.startAction(this.read()); return;
      case Word.ActionDone: this.endAction(); return;
      case Word.PlayAction: case Word.PlayActionRecall: case Word.PlayActionStore: this.playAction(word); return;
      case Word.PlayTransition: {
        const a = this.read();
        this.openStack();
        this.pushTransitionToNeutralPos(this.actionOf(a).fromPose);
        return;
      }
      case Word.PlayLayered: {
        const a = this.read(), times = this.read(), layer = this.read();
        this.pushLayeredAction(a, -1, times, layer, -1);
        return;
      }
      case Word.PlayLayeredIf: {
        const question = this.read(), yes = this.read(), no = this.read(), times = this.read(), layer = this.read();
        this.pushLayeredAction(this.handleCallbacks(question, 0) ? yes : no, -1, times, layer, -1);
        return;
      }
      // Only means something in a layer: here it would have to say which.
      case Word.LayerBase: { const frame = this.read(), layer = this.read(); if (layer >= 0 && this.layers[layer]!.base >= 0) this.layers[layer]!.base = frame; return; }

      case Word.BlockLoop: this.block(this.read()); return;
      case Word.BlockIf: { const question = this.read(); this.block(this.handleCallbacks(question, this.read())); return; }
      case Word.BlockChance: this.block(env.draws.percent(this.read()) ? 1 : 0); return;
      case Word.BlockElse: this.block(this.answers[this.blockDepth] === 0 ? 1 : 0); return;
      case Word.BlockUntilTold: this.blockUntilTold(); return;
      case Word.BlockListen: this.dialog = Talk.Listens; this.wait(); return;
      case Word.EndBlock: this.endBlock(); return;
      case Word.DoneTalking: case Word.DoneTalkingBefore:
        if (word === Word.DoneTalkingBefore) this.read();
        this.dialog = Talk.None;
        env.partner()?.stopWaitingForOtherPet();
        return;

      case Word.AlignScripts: this.alignPending = true; return;
      case Word.Glue: step.glue = this.fd.glueBall(-1); return;
      case Word.GlueBall: step.glue = this.fd.glueBall(this.read()); return;
      case Word.RotationPivot: this.pivot = this.read(); return;
      case Word.Cue: this.cueMain = (this.cueMain | 1 << this.read()) >>> 0; return;
      case Word.AlignBallSetup: this.alignGoal = { ball: this.read(), at: [this.read(), this.read()] }; step.align = null; return;
      case Word.AlignFudgerSetup: {
        const which = this.read(), value = this.read();
        this.alignGoal = 'fudgers';
        for (const i of channelsOf(which)) fudge.fudgers[i]!.setupAlign(value);
        return;
      }
      case Word.AlignGo: step.align = this.alignGoal ?? step.align; this.alignGoal = null; return;

      case Word.DisableFudgeAim: this.tellFudgers((f) => { f.aimOff = 1; }); return;
      case Word.EnableFudgeAim: this.tellFudgers((f) => { f.aimOff = 0; }); return;
      case Word.ResetFudger: this.tellFudgers((f) => f.reset()); return;
      case Word.SetFudgerDrift: this.tellFudgers((f, v) => f.setDriftTarget(v), true); return;
      case Word.SetFudgerRate: this.tellFudgers((f, v) => f.setAimRate(v), true); return;
      case Word.SetFudgerTarget: this.tellFudgers((f, v) => f.setAimTarget(v), true); return;

      case Word.LookAtSprite: fudge.follow(env.sprite(this.read()) ?? env.sprite(1)!); return;
      case Word.LookAtUser: fudge.lookAtUser(); step.lookUser = true; return;
      case Word.LookForward: fudge.lookForward(); return;
      case Word.LookAtRandomPoint: fudge.lookAt(this.randomPoint()); return;
      case Word.EyesAtPoint: fudge.eyesAt([this.read(), this.read()]); return;
      case Word.EyesAtRandomPoint: fudge.eyesAt(this.randomPoint()); return;
      case Word.EyesForward: fudge.eyesAt(null); return;
      case Word.ReverseHeadTrack: this.reverseHeadTrack = this.read(); return;

      case Word.TargetSprite: {
        const sprite = this.read();
        for (let i = 0; i < 3; i++) this.read();
        this.target = sprite === 0 ? null : env.sprite(sprite);
        return;
      }
      case Word.EnableSwing: this.swing = env.sprite(this.read()); fudge.startSwing(); return;
      case Word.ThrowMe:
        step.letGo = true;
        for (const i of [Channel.Tilt, Channel.Roll]) fudge.fudgers[i]!.state = 'idle';
        return;
      default: if (!this.playSound(word, this.cur)) throw new Error(`script: word ${word - WORD} has no place here`);
    }
  }

  private tellFudgers(tell: (f: Fudger, value: number) => void, hasValue = false): void {
    const which = this.read(), value = hasValue ? this.read() : 0;
    for (const i of channelsOf(which)) tell(this.fudge.fudgers[i]!, value);
  }

  private randomPoint(): [number, number] {
    const [left, top, right, bottom] = this.env.screen() as Rect, { draws } = this.env;
    return [left + draws.int(right - left), top + draws.int(bottom - top)];
  }

  private startAction(a: number): void {
    const action = this.actionOf(a);
    this.action = a;
    this.framesPlayed = 0;
    this.inAction = true;
    if (action.fromPose !== this.library.anyPose) this.startPose = action.fromPose;
    if (this.dialog === Talk.None) this.dialog = DIALOG[action.dialog] ?? Talk.None;
  }

  private endAction(): void {
    if (this.action >= 0) {
      const { toPose } = this.actionOf(this.action);
      if (toPose !== this.library.anyPose) this.startPose = toPose;
      if (this.depth === 0) {
        this.dialog = Talk.None;
        const partner = this.env.partner();
        if (partner?.dialog === Talk.Listens) partner.stopWaitingForOtherPet();
      }
    }
    this.inAction = false;
    this.turnsByItself = 1;
    this.pivot = -2;
    this.maybeUnload();
    this.action = -1;
  }

  private playAction(word: number): void {
    const a = this.read(), times = this.read();
    // "done talking" right after it belongs to it: it is to happen inside of it
    const next = this.cur.peek();
    let before: number | null = null;
    if (next === Word.DoneTalking || next === Word.DoneTalkingBefore) {
      this.read();
      before = next === Word.DoneTalking ? 0 : this.read();
    }
    if (times > 0) {
      this.openStack();
      const stored = word === Word.PlayActionRecall ? this.stored[a] ?? -1 : -1;
      let variant = -1;
      for (let i = 0; i < times; i++) variant = this.pushStoredAction(a, stored);
      if (word === Word.PlayActionStore) for (const player of [this, this.env.partner()]) if (player && a < player.actions.length) player.stored[a] = variant;
    } else if (before === 0) this.openStack();
    if (before === null) return;
    if (before > 0) {
      // so many frames before the end, but not before the first frame
      const { cur } = this, ends: number[] = [];
      cur.look((w, end) => { if (w < WORD) ends.push(end); }, 0);
      if (ends.length && ends[0]! < cur.count) {
        cur.insertAt(Math.max(ends.at(-before) ?? 0, ends[0]! + 1), Word.DoneTalking);
        return;
      }
    }
    this.cur.compress();
    this.cur.append(Word.DoneTalking);
  }

  /** Starts a block that is to be done so many times. */
  private block(times: number): void {
    this.answers[this.blockDepth] = times;
    if (times === 0) this.cur.skipBlock();
    else this.blocks[++this.blockDepth] = { times, start: this.cur.cursor };
  }

  private endBlock(): void {
    const b = this.blocks[this.blockDepth];
    if (this.blockDepth === 0 || !b) return;
    if (b.times !== FOREVER) b.times--;
    if (b.times < 1) this.blockDepth--; else this.cur.cursor = b.start;
  }

  /** Does a block over and over until the other pet calls stopWaitingForOtherPet. */
  private wait(): void {
    const start = this.cur.cursor;
    this.cur.skipBlock();
    this.waiting = { depth: this.depth, end: this.cur.cursor };
    this.cur.cursor = start;
    this.block(FOREVER);
  }

  private blockUntilTold(): void {
    const partner = this.env.partner();
    if (partner?.dialog !== Talk.First && partner?.dialog !== Talk.Second) { this.wait(); return; }
    // the other one has begun too: neither needs to wait
    partner.stopWaitingForOtherPet();
    if (this.dialog === Talk.First) this.dialog = Talk.Told; else if (this.dialog === Talk.Second) this.dialog = Talk.Listens;
    this.block(0);
  }
}
