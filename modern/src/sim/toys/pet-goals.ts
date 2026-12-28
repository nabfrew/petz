// What toys that pets do something special with have in common (the plush animals, the music box, the sled, the
// snowball): they make a goal, a plan and a state of the body known to the pets, and some bring scripts along, that is
// movements which only a pet that plays with them can do.
import '../pet/petbrain';                                // (first: the modules of the mind load each other in circles)
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { parseScp, type ScriptFile } from '@/sim/body/script-file';
import type { BallzBody } from '@/sim/body/ballz-body';
import type { ScriptPlayer } from '@/sim/body/script-player';
import { petDraws, type Brain } from '@/sim/mind/brain';
import { isFineWith, isFit, isTooFineFor } from '@/sim/mind/feelings';
import type { GoalFlags } from '@/sim/mind/goal-registry';
import { Status, type GoalToken, type PlanToken } from '@/sim/mind/goal-tokens';
import { PetzMatch, areaHost, attributeOf, collect, isSprite, type Rect, type Sprite, type Thing } from '@/sim/mind/sprites';
import { Attr, Occasion, Species, Type } from '@/sim/mind/words';
import { timeGetTime } from '@/sim/math/petmath';
import { removeDirt } from '../mind/goals/metascript';
import { mayAtItsAge } from '../rooms/goals';
import type { Io, ToyRun } from './types';

/** What these goals ask of a mind besides what `Brain` has: names and fields are the faithful version's. */
export interface PlayingPet extends Brain {
  readonly vm: Brain['vm'] & ScriptPlayer;
  shl30(): number;
  /** What the body's state is about, and what it counts. */
  about: Thing; other: Thing; move: number; count: number; happened: number; variant: number; noted: number; number: number; attendsTo: Thing;
  /** How it walks: how near it has to come, from which side (least and most angle it is turned by, and how far off its target), whether it looks about on the way, must take a step at all, and may go to where there is no ground. */
  nearEnough: number; facesFrom: number; facesTo: number; offBy: number; looksAround: number; atLeastAStep: number; waitsForNothing: number;
  target: [x: number, y: number];
  resetLocomoteVariables0(): void;
  locomoteToSprite1(thing: unknown): void;
  popScript(): [played: boolean, result: number];
  cued(cue: number): boolean;
  newState(state: number): void;
  setPlanStepStatus(status: number): void;
  pushUAction(action: number): void;
  pushDogAction(action: number): void;
  pushCatAction(action: number): void;
  playDogAction4Full(action: number, busy: number, first: Thing, second: Thing): void;
  playCatAction4(action: number, busy: number, first: Thing, second: Thing): void;
  dropSprite2(action: number, onto: Thing): void;
  setPetBiorhythm3(need: number, value: number): void;
  getControlSprite(): Sprite | null;
  isSpriteInContainer1(thing: Thing): boolean;
  isShelfHere(): boolean;
  myGet1AlpoByAdj(everywhere: boolean, where: Thing, ...terms: number[]): Sprite | null;
  attitudeTowardsSprite(thing: Thing): number;
  lookAt(thing: Thing): void;
  lookAtUser(): void;
  lookAtRandomPoint(): void;
  makeVocalSound(about: null, isNull: boolean): void;
  setUsed(thing: Thing): void;
  setDrawRect(rect: Rect): void;
  getDrawRect(): Rect;
  ifOffscreenThenAnimateOnscreen(): void;
  stopAnySocialDiversion(): void;
}
export const playing = (b: Brain): PlayingPet => b as PlayingPet;

/** Whoever makes these known to the game (the original's mark for them). */
export const PORT = 'DEF ';
/** Remembered when broken off; for grown-ups without a baby to look after. */
export const TOY_GOAL: GoalFlags = [0, 0, 1, 0, 1, 0, 0, 0];
export const EVERYTHING = 0x29a;

export const isDog = (b: Brain): boolean => b.adjSpecies === Species.dog;
export const toyDice = (b: Brain, what: string): ReturnType<typeof petDraws> => petDraws(b, `toys/${what}`);
/** In so many percent of the cases a pet acts by its nature. */
export const NEARLY_ALWAYS = 90;

/** Something has happened with a toy of that kind, and nothing speaks against playing with it. `there`: where it is, and how. */
export function wouldPlayWith(b: Brain, occasion: number, thing: Thing, kind: number, there: (toy: Sprite) => boolean): thing is Sprite {
  if (!mayAtItsAge(b, TOY_GOAL) || occasion !== Occasion.event || playing(b).shl30() === 0 || !isFit(b)) return false;
  if (!isSprite(thing) || [Type.prop, Type.marker].includes(attributeOf(thing, Attr.type) as never)) return false;
  return attributeOf(thing, Attr.kind) === kind && there(thing) && isFineWith(b, thing) && !isTooFineFor(b, thing);
}

/** When it has last done that, in sixtieths of a second; null: not that it remembers. */
export function sinceLast(b: Brain, name: string): number | null {
  const goal = b.gm.registry.goals.find((g) => g.name === name), last = goal ? b.gm.getGoalFromHistory(goal.index) : null;
  return last === null ? null : b.gm.clock() - last;
}

/** A goal that has carried out its plan is over, however that went. */
export const isOver = (g: GoalToken): boolean => { if (g.status === Status.succeeded || g.status === Status.failed) g.status = Status.over; return g.status !== Status.fresh; };

/** A step of a plan has just begun; or goes on. */
export const STEP = 4;
export const goesOn = (pt: PlanToken): boolean => pt.step % STEP === 1;

/** It plays an action with something, in a state that the toy has brought along. */
export function beginState(b: PlayingPet, state: number, action: number, first: Thing, second: Thing): void {
  b.variant = 0;
  b.resetStack(0, 5);
  b.move = 0;
  b.about = first;
  b.other = second;
  if (isDog(b)) b.pushDogAction(action); else b.pushCatAction(action);
  b.newState(state);
}
/** The end of such a state. */
export function endState(b: PlayingPet): void {
  if (b.earth !== null) { removeDirt(b); b.earth = null; }
  b.stopAnySocialDiversion();
  b.ev!('fudger.setDriftTarget', 0x1e0, 0);
}

// ---------------------------------------------------------------- scripts that a toy lends

/** Where they are: `folder/SCP/_CAT_<name>.scp` and `_DOG_`; and new frames for dogs in `BHD` and `BDT`. */
export interface Lent { readonly folder: string; readonly name: string; readonly framesForDogs?: boolean }
interface Loaded { readonly cat: ScriptFile; readonly dog: ScriptFile; readonly frames: { readonly header: ArrayBuffer; readonly group: ArrayBuffer } | null }
const loaded = new Map<string, Loaded>();

export async function loadLent(io: Io, { folder, name, framesForDogs }: Lent): Promise<void> {
  if (loaded.has(name)) return;
  const scripts = async (stem: string): Promise<ScriptFile> => parseScp(await io.fetchBuf(`${folder}/SCP/${stem}.scp`), `${stem}.scp`);
  const cat = await scripts(`_CAT_${name}`), dog = await scripts(`_DOG_${name}`);
  const frames = framesForDogs ? { header: await io.fetchBuf(`${folder}/BHD/_DOG_${name}.bhd`), group: await io.fetchBuf(`${folder}/BDT/_DOG_${name}0.bdt`) } : null;
  loaded.set(name, { cat, dog, frames });
}

/** The version that the game wants of a header, and where that says its own. */
const VERSION = 15, VERSION_AT = 4;
export function asCurrent(file: ArrayBuffer): ArrayBuffer {
  const copy = file.slice(0);
  new DataView(copy).setUint16(VERSION_AT, VERSION, true);
  return copy;
}

/** A pet that has had them gets them again after three seconds only. */
const PAUSE = 180;
/** The original has room for four pets, by their places among those in the scene. */
const PETS = 4;

/** The scripts of one toy, and who had them when. */
export class LentScripts {
  private readonly lentAt = new Array<number>(PETS).fill(0);
  constructor(private readonly what: Lent) {}

  /** Gives them to a pet; false when it cannot have them now. */
  lendTo(run: ToyRun, b: Brain): boolean {
    const at = collect(areaHost(run as never), new PetzMatch(), 0, run as never).indexOf(b.sprite), i = at >= 0 && at < PETS ? at : 0;
    if (b.scripts > 0 || b.scriptEnds || b.behindDoor || !b.gm.processing) return false;
    const now = Math.trunc(timeGetTime(run as never) / 17);
    if (this.lentAt[i]! + PAUSE >= now) return false;
    this.lentAt[i] = now;
    const { cat, dog, frames } = loaded.get(this.what.name)!, { vm } = playing(b);
    if (!isDog(b)) return vm.loadDownloadedScripts(cat);
    if (!frames) return vm.loadDownloadedScripts(dog);
    // OB-69: the frames are of an older version than the game accepts, though nothing in them is different
    const header = isOn(fixesOf(run as never), 'OB-69') ? asCurrent(frames.header) : frames.header;
    return vm.loadDownloadedScripts(dog, () => { (vm.fd.xb as BallzBody).borrowFrames(header, [frames.group], `_DOG_${this.what.name}`); });
  }
}

/** The code of a toy with a goal of its own: the numbers of its plan and its state, and its scripts. */
export interface PlayedWith { readonly plan: number; readonly state: number; readonly scripts: LentScripts }
export const codeOfToy = (b: Brain, toy: Thing): PlayedWith | null =>
  (isSprite(toy) ? (b.pet.run.beh as unknown as Record<string, PlayedWith | null>)[toy.id] ?? null : null);

/** A pet begins to play with a toy: it gets the scripts, which go again with the goal. */
export function playWith(b: Brain, g: GoalToken, kind: number): void {
  const code = b.scripts > 0 ? null : codeOfToy(b, g.sp1);
  if (!code?.scripts?.lendTo(b.pet.run as unknown as ToyRun, b)) { g.status = Status.over; return; }
  b.scriptGoal = b.gm.activeGoalToken().goal;
  g.givesWay = 1;
  if (attributeOf(g.sp1, Attr.kind) === kind) g.pt.plan = code.plan; else g.status = Status.over;
}
