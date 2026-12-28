// The state of a pet's mind, and what it can ask of its body and the world.
//
// The object is made by pet-brain.ts. All goal modules build on this one type: add to it what they need, in words.
import type { EdgePlace } from './edges';
import type { Swats } from './swatting';
import { draws, type Draws } from '@/sim/context';
import type { Match, PetBody, Point, Rect, Run, ScriptMachine, Sprite, Thing } from './sprites';
import type { GoalManager } from './goal-manager';
import type { GoalToken, MaybeNobody } from './goal-tokens';
import type { Need } from './words';
import type { DataValue } from './genes';
import type { Personality } from './character';
import type { Relationship } from './feelings';
import type { XBrain } from './needs';
import type { EmotionManager } from './emotions';
import type { EventToken } from './events';
import type { Awareness } from './noticing';
import type { Spot } from './places';
import type { KnownTrick } from './trick-memory';
import type { Walk, WalkOrders } from './walking';
import type { Eyelids } from '../body/pet-fudge';
import type { StateMachine } from './body-states';
import type { Fidgets } from './fidgets';
import type { Duet, Waiting } from './goals/face-to-face';
import type { Moment } from './goals/idle';
import type { ScriptPlayer } from '../body/script-player';
import type { BallzBody } from '../body/ballz-body';

/** What the player's window is doing. */
export interface Shell {
  /** 0: the Adoption Center. 2: a scene with the player's pets. */
  place: number;
  /** This is the whole game, not its screen saver alone. */
  fullGame?: unknown;
  /** The screen saver is on. */
  screenSaver: number;
  /** The part of the screen where the scene is. */
  gameRect?: Rect;
  /** How soon the next pet comes out by itself. */
  nextPetIn?: number;
  /** The player has the mouse holes covered. */
  coversHoles?: unknown;
  /** The left button is down. */
  leftDown?: number;
  /** Counts frames. */
  frame?: number;
  /** Set while the pets are not to start on anything of their own accord. */
  dialogsOpen: number;
  /** In the frame before; the other button now and then. */
  leftBefore?: number;
  rightDown?: number;
  rightBefore?: number;
  /** Where the hand is, and where it was in the frame before. */
  handX?: number;
  handY?: number;
  handXBefore?: number;
  handYBefore?: number;
  /** How many young all pets have had so far, and since when. */
  conceptions?: number;
  installedAt?: number;
}

/** What is remembered of a pet from one session to the next, besides its body and character. */
export interface PetInfo {
  /** 1 until it has been made ready for its first time out. */
  newDay: number;
  /** From this much `neglect` on it feels neglected; from this much on it leaves for good. */
  sulksAt: number;
  leavesAt: number;
  /** For how many more times it will not be taught. */
  slights?: number;
  /** What it knows of tricks (trick-memory.ts). */
  tricks?: KnownTrick[];
  /** When it was last played with; since when it has been left alone. In seconds. */
  lastPlayed: number;
  aloneSince: number;
  /** When it last ate. */
  lastFed?: number;
  /** How much a scolding adds to `neglect`; since when it may count again. */
  scoldedStep?: number;
  lastStrike?: number;
  /** She is expecting. */
  litterGenes?: number | object | null;
  /** It is a female; neutered; how many young it has had. */
  female?: number;
  neutered?: number;
  /** It is a baby that is being looked after. */
  dependent?: number;
  young?: number;
  /** A number it is given for life, for destiny to go by. */
  registration?: number;
  /** When its love last went a step on, and when back. */
  loveGrewAt?: number;
  loveShrankAt?: number;
  /** Whom it has had young with, and when, the last one last. */
  lovers?: { guid: Uint8Array; time?: number }[];
  /** What was saved: its parents, 0 the mother and 1 the father, for one that was born here. */
  saved?: { ancestry?: { parent0: { guid: Uint8Array } | null; parent1: { guid: Uint8Array } | null } | null } | null;
}

export interface Brain extends WalkOrders {
  readonly pet: PetBody;
  /** The pet's own sprite, the same as `pet.s`. */
  readonly sprite: Sprite;
  readonly cursorSprite: 'cursor';
  /** What the player holds, whoever asks. */
  readonly userGrabSprite: Sprite | null;
  readonly vm: ScriptMachine;
  readonly gm: GoalManager;
  /** What the body is doing: `cur` is one of State. clock: the time in sixtieths of a second. */
  readonly sm: StateMachine;
  /** The faithful version's own random stream: only for what its modules call with a brain. */
  readonly rng: { rand(): number };
  readonly shl: Shell;
  /** A cat or a dog, as goals see it; the Bunny and the Pig are neither to getIsCatz and getIsDogz. */
  readonly adjSpecies: number;
  petzinfo: PetInfo;

  // ---- its age
  /** Frames since it came out. */
  framesOut: number;
  /** Frames since its last birthday; the age that its body has been given, -1 for none yet. */
  sinceBirthday: number;
  bodyAge: number;
  readonly newborn: boolean;
  readonly infant: boolean;
  readonly adult: boolean;

  // ---- its needs
  /** By Need. */
  bio: XBrain[];
  /** What they were when it was saved; what the faithful version keeps of them for a pet that is put away; how many minutes ago that was. */
  PORT_SAVED_BIO: Readonly<Record<number, number>>;
  PORT_SAVED_BRAINS?: [prev: number, next: number, phase: number][] | null;
  PORT_MINUTES_SINCE_SAVE: number;
  /** Frames until it looks at how it feels again. */
  feelsIn: number;
  /** When it last forgot a little of what was bad. */
  relaxedAt: number;
  /** The fatness that its looks were last made for, -1 for none yet; how fat it looks, 50 is neither way. */
  shownFatness: number;
  fatness: number | null;
  /** It is content, and says so when it blinks. */
  content: number;
  /** It purrs: 1, or louder 2; it has been stroked so long that it is drowsy, at 100 nearly asleep. */
  purring: number;
  drowsiness: number;
  /** It has just eaten something. */
  hasEaten: number;
  /** It has eaten catnip this frame, and which. */
  gotCatnip: number;
  catnip: Sprite | null;

  // ---- what it hears and sees
  /** The events of this frame. */
  eventsQ: EventToken[];
  /** What the player has said to it lately; and that he has said something. */
  voice: { phrase: number; frame: number; handled: number }[];
  spokenTo: number;
  /** A newborn that knows nothing of most events yet. */
  knowsNothing: number;
  awareness: Awareness;
  /** The cats, for a dog, and dogs, for a cat, that it has said hello to (greet-new-species.ts). */
  saidHello?: WeakSet<object>;
  /** Whom it has turned its head to for a moment, whom it looked at before, and whom it looks at now. */
  glancesAt: Sprite | null;
  lookedAt: Thing;
  readonly eyesOn: Thing;
  /** Goes up when it is shaken, and down by one a frame. */
  shaken: number;
  /** When it last came to or left the edge that a window makes: for five seconds it feels nothing. */
  numbSince: number;

  // ---- families
  /** 0: it is not to be seen for now: while the heart is up, or behind the door until its baby has a name. */
  isShown?: number;
  /** Where it carries what it hoards. */
  hoardAt?: Point;
  /** In a basket: 1 while it looks out. */
  basketHow?: number;
  /** The number of the baby it looks after, -1 for none; that of its mother. */
  babyId: number;
  motherId: number;
  /** The pet it carries in its mouth. */
  carries: Sprite | null | 0;
  /** The pet that carries it. */
  carriedBy: Sprite | null | 0;

  // ---- what it is doing
  /** It is behind the pet door, or on its way through it. */
  behindDoor: number;
  /** Frames until it is itself again in a new scene. */
  settlesIn: number;
  /** The trick it is being taught, -1 for none. */
  trick: number;
  /** The treat and the gesture it was asked for a trick with, for it to learn whether that was right. */
  treatShown: number;
  gestureShown: number;
  /** The other pet, while the two do something together. */
  partner?: Thing;
  /** What they do; what it waits for them to do (face-to-face.ts); it nips at them, or they at it, and it is not over. */
  duet: Duet;
  /** The presents that it and its lover have given each other so far (give-presents.ts). */
  presents: Thing[];
  waiting: Waiting;
  nips: boolean;
  /** The toys it has picked from last. */
  toys: Sprite[];
  /** Those it is about to hide behind the case. */
  toHide: Sprite[];
  /** It may look at things while it does something else. */
  mayLook: number;
  /** A cat that is given to hairballs. */
  hairballs: number;

  // What a state of the body keeps for itself from one frame to the next, `move` to `region`. Each state has its own use for
  // these and says so where it is; what stands here is what most of them do.
  /** The movement it plays, a Move, 0 for one of the species' own; what it is about: the thing or pet itself, and the other. */
  move: number;
  about: Thing;
  other: Thing;
  /** Yes or no: in the movements for sleep, it is asleep. */
  noted: number;
  /** Another: on its way out of the scene, it is that. */
  notedToo: number;
  /** How often, or how many are left. */
  count: number;
  /** What it waited for has happened: in a walk, it has been close enough to its place to try it. */
  happened: number;
  /** Another way to do it: in a walk, it may turn on the spot before the next step. */
  variant: number;
  /** Any number: which way, how far or how often. */
  number: number;
  number2: number;
  number3: number;
  /** A place, and a part of the scene (goals/favourite-spots.ts). */
  place: Point;
  region: number[];
  /** The earth that flies while it digs. */
  earth: Sprite | null;
  readonly fidgets: Fidgets;
  /** A cat's moment, while it has one. */
  moment: Moment;

  // ---- its body
  /** How far back it is drawn. */
  depth: number;
  /** The way it is turned next. */
  rotation: number;
  /** How far it reaches, in pixels: about its own length; and about its height. */
  reach: number;
  height: number;
  /** The ball that holds what is in its mouth (or paw), -1 for none. */
  holdsBy: number;
  /** What it holds there. */
  controlSprite: Sprite | null;
  /** The same, when it hangs from the ball holdsBy. */
  hangsFrom: Thing;
  /** The ball and the end of a toy of balls that it holds that by, -1 none. */
  gripBall: number;
  gripEnd: number;
  /** The sprite it is drawn right before or behind while it does something with it, and which; -1 neither. */
  drawnWith: Thing;
  drawnHow: number;
  /** They have changed: the scene is to be sorted again. */
  toSort: number;
  /** What it let go of last frame. */
  letGoOf: Sprite | null;
  /** The case, while a goal takes the pet to it: until it is over the pet may stay at the very back. */
  headsForCase: Thing;

  // ---- its body and the hand
  /** The hand strokes it: it has begun to, it may, it goes on after a trick, and more of the faithful version's. */
  strokedBalls: number[];
  ruffled: number[];
  fellAsleep: number;
  f4A79: number;
  handPauses: number;
  strokedSpot: number;
  strokedInBasket: number;
  justTaught: number;
  /** It is being tugged at. */
  tugged: number;
  /** The hand has just let go of it: it looks at all toys around at once. */
  justLetGo: number;
  /** It was dropped by the pet that carried it. */
  wasDropped: number;
  /** It has been scolded once too often. */
  fedUp: number;
  /** The frames of its last scoldings, the latest first, and how often they were far too many. */
  scoldedAt: number[];
  strikes: number;
  /** When it last snubbed food (CH-13), by timeNow; 0: never. */
  snubbedAt: number;
  /** What happened to it on its ledge last: the event, -1 for none, and its sprite. */
  ledgeEvent: number;
  ledgeThing: Thing;
  /** The ledge it is on or falls to. */
  ledge: PetLedge | null;
  /** The one it really stands on, for others to know; the one it jumped to; the edge it jumps at (edges.ts). */
  standsOn: PetLedge | null;
  jumpedTo: PetLedge | null;
  edge: number;
  /** Which way it climbs. */
  climbs: number;
  /** What it pulls at together with the hand. */
  pullsAt: Thing;
  /** What goes on in the room, and it looks at from its ledge; the pet that some games are about. */
  attendsTo: Thing;
  /** It has been painted this frame. */
  painted: number;

  // ---- its body and the case
  /** It minds the case. */
  mindsCase: number;
  /** It is at the lower edge of the case now, and since it came there: 0 no, 1 from below, 2 from above. */
  atCaseEdge: number;
  cameToCase: number;
  /** Where the foot it stands on was, and how it pushes the case. */
  lastFoot: Point;
  casePush: Point;

  // ---- a script that a toy or scene gave it
  /** How many it has; whether it may be broken off, whether that was asked; the goal it belongs to. */
  scripts: number;
  scriptMayEnd: number;
  scriptEnds: number;
  scriptGoal: number;

  // ---- how it walks (walking.ts)
  /** What the walk is to; null: `walksToPlace`, the place `target`, and otherwise the empty sprite, which is one too, the upper left corner. */
  walksTo: Thing;
  walksToPlace: boolean;
  target: Point;
  readonly walk: Walk;
  /** What it looks at on the way, if not that. null: nothing else, or (`looksAtEmpty`) the empty sprite. */
  looksAtOnWay: Thing;
  looksAtEmpty: boolean;
  /** What ended the walk, for the plan: it can glide into its place at target now; the movement that takes it to there, -1 for none. */
  mayGlide: number;
  endsWith: number;
  /** The gait it has now, or what it does instead (Move), 0 for neither; what is laid over it for as long as it lasts. */
  gait: number;
  poseNow: number;
  /** Counts the frames of a walk, and its steps. */
  walkFrames: number;
  /** The way it is to face at the end of a jump; of a docking. */
  turnsTo: number;
  /** Of a docking: the ball of its own that is to go to one of the other's; where the other was. */
  dockBall: number;
  dockAtBall: number;
  dockWas: Point;
  dockFacing: number;
  /** The movement that comes after it; it takes the thing on the way (1); how far beside the place it is to end. */
  dockMove: number;
  dockTakes: number;
  dockAside: number;
  dockBelow: number;
  /** How near is near enough, in pixels. */
  dockNear: number;
  /** While it wrestles: they have not ended it yet; it is the one that is turned over; how far it swings the other. */
  wrestling: number;
  onTop?: number;
  shakes?: number;
  /** Two cats fight: they have not ended it yet; how far it swings the other, each frame. */
  fighting?: number;
  fightTurn?: number;
  /** The toy it is about to snatch from another pet (by its end gripEnd). */
  snatches?: Thing;
  /** It has heard that it is held out. */
  shakenInHand: number;
  /** For a walk to a mere place, or beside or short of what it is to; for the way round the case. */
  readonly walkSpot: Spot;
  readonly caseSpot: Spot;

  // ---- what it hunts and hits (hunting.ts, swatting.ts)
  /** How a cat creeps now (CatAct), -1 it has yet to choose. */
  creeps: number;
  swats: Swats;

  // ---- where it is off to
  /** The place it is to dock at, and the place just off the scene's edge that a host leaves by. */
  readonly dockSpot: Spot;
  /** Where the neck was that it is to take hold of. */
  neckX: number;
  neckY: number;
  /** The ball it picks something up with. */
  takesWith: number;
  /** 1 it takes it by one of its ends. */
  takesByEnd: number;
  /** The bottle it sucks at. */
  bottle: Thing;

  // ---- what it is like, and what it thinks of others. `...Of(sprite)` ask another pet.
  personality: Personality;
  /** How it feels now. */
  readonly emotions: EmotionManager;
  /** One of its traits as it shows, 0..100. */
  getTraitValue2(pet: Sprite, trait: number): number;
  /** The same trait turned into a number from one end of a range to the other. */
  mapTraitToRange(trait: number, from: number, to: number): number;
  genomeBehaviorAttitude(trait: number): DataValue;
  /** What it has seen of another pet: a Bond and how far their courtship has come. The first says whether it knows it at all. */
  getAffinity(pet: Thing): [known: boolean, [bond: number, courtship: number]];
  /** How much it likes things with an attribute; how much it likes a certain sprite, 0..100. */
  getSpriteAttitude(attr: number): DataValue;
  spriteAttitudeValue(thing: Thing): number;
  /** The sprite of a type that it likes best. */
  getFavoriteSprite(type: number): Sprite | null;
  /** What there is between it and somebody; between two others. An unknown thing may take it aback; not so when `calmly`. */
  getSpriteRelationship(thing: Thing): Relationship;
  getSpriteRelationshipOf(pet: Thing, other: Thing): Relationship;
  relationship(thing: Thing, calmly: boolean): Relationship;
  /** How strongly it feels something for somebody, 0..100. */
  emotionOf(emotion: number, thing: Thing): number;
  /** The same, for whomever. */
  getOverallEmotionValue(emotion: number): number;
  sensorRelationship(thing: Thing): Relationship;
  /** One of its peculiarities (Taste). */
  pickSpriteAttitudeState(taste: number): number;
  amIYourChild(parent: Thing): boolean;
  getLoveOf(thing: Thing): boolean;
  /** It would eat it, particular as it is. */
  meetFoodFinickinessRequirement(food: Thing): boolean;

  getIsCatz(): boolean;
  getIsDogz(): boolean;
  getIsNewborn(): boolean;
  getIsNewbornOf(pet: Sprite | null): boolean;
  getIsInfant(): boolean;
  getIsAdult(): boolean;
  /** It is a baby that is being looked after. */
  getIsDependent(): boolean;
  getPetBiorhythm2Of(pet: Thing, need: Need): number;
  /** `pet` is grown up and `other` a child. */
  amIAnAdultToYouOf(pet: Sprite, other: Sprite): boolean;
  /** The same of the pet itself, and the other way round. */
  amIAnAdultToYou(other: Thing): boolean;
  amIAChildToYou(other: Thing): boolean;
  /** What another pet is doing, -1 nothing. */
  activeGoalIdOf(pet: Thing): number;
  /** It has never met them. */
  forgetAboutSprite(thing: MaybeNobody): void;
  getActiveGoalOf(pet: Thing): GoalToken | null;
  /** The other is busy with a third pet, or with this one already. */
  alreadyInvolvedWith(pet: Sprite, event: number, flag: boolean): boolean;

  // ---- what is around it
  /** The parts of the scene of a kind (words.ts, Region). */
  getAdjRegion(region: number): Rect[];
  getSpriteSpeed1(thing: Thing): number;
  /** All toys in the area, or in `where`; everywhere: also those inside others; loose: only what can be carried off. They go into `out` too. */
  getAllToys(where: Thing, everywhere: boolean, loose: boolean, out?: Thing[]): Sprite[];
  myGet1AlpoByAdj(everywhere: boolean, where: Thing, ...terms: number[]): Sprite | null;
  hostAlpoOf(thing: Thing): Sprite | null;
  getGrabbingOf(thing: Thing): Thing;
  isSpriteBeingHeldByCursor1(thing: Thing): boolean;
  isSpriteAboveHorizon1(thing: Thing): boolean;
  getDrawPointOf(thing: Thing): Point;
  /** Its name in its scene, for the few props that go by it. */
  getNameOf(thing: Thing): string;
  /** Another pet that it can do something with. */
  getOtherSuitablePet(): (Sprite & { pet: PetBody }) | null;
  getHoleToDigUp(): Sprite | null;
  getCloseToy(than: null): Sprite | null;
  getOtherPetInBasket(basket: Sprite): Sprite | null;
  miceInArea(): Sprite[];
  spriteState(thing: Thing): number;
  findTugToy(): Sprite | null;

  /** Out in the open in the scene, all that match. */
  areaCollectHosts(match: Match, flags: number): Sprite[];
  getAdjValue(attr: number): number;
  /** The case, and whether it stands here. */
  gCasePtr(): Sprite | null;
  caseSprite(): Sprite | null;
  isShelfHere(): boolean;
  isSpriteInShelf1(thing: Thing): boolean;
  isSpriteInStrongContainer1(thing: Thing): boolean;
  isShelfMinimized(): boolean;
  /** It is before the case, or right in it. */
  isSpriteJuxtaposedWithShelf1(thing: Thing, strictly: boolean): boolean;
  /** It is on the far side of the case. */
  getIsBehindCase(): boolean;
  /** What the pet itself sits or lies in. */
  hostAlpo(): Sprite | null;
  hostIsArea(): boolean;
  getDistanceToSprite1(thing: Thing): number;
  getSpriteLocation1(thing: Thing): Point;
  spriteRect(thing: Thing): Rect;
  /** How far down the ground reaches up there. */
  areaHorizonAt(x: number, y: number): number;
  /** Who holds the pet. */
  getGrabbing(): Thing;
  /** The way it is turned: 0 towards us, up to 128 away. */
  getSpriteRotation1(thing?: Thing): number;
  getBallPoint(thing: Thing, ball: number): Point;
  getIfPawIsInAir(paw: number): boolean;
  getAngleBetweenSprites2(to: Thing, from: Thing): number;
  getSpriteDrawPointLog(thing: Thing, ago: number): Point;
  getSpriteScreenArea(thing: Thing): number;
  projectPointGivenRotation(from: Point, rotation: number, aside: number, along: number, facing: unknown): Point;
  /** Where its nose would be if it looked straight ahead. */
  getNosePointIfFacingForward(): Point;
  /** Two pets get face to face, `apart` pixels, and then each plays its half of a movement. */
  standardFaceToFaceGoalLogic(goal: GoalToken, mine: number, theirs: number, apart: number): void;
  isPointAboveHorizon1(x: number, y: number): boolean;
  amIOverlappingWithSprite1(thing: Thing): boolean;
  drawPoint(thing: Thing): Point;
  screen(): Rect;
  /** The number that the animation scripts know a sprite by. */
  spriteToken(thing: Thing): number;
  getDrawPoint(): Point;
  setDrawPoint(x: number, y: number): void;
  /** The same, but it stays inside the scene. */
  alpoSetDrawPoint(x: number, y: number): void;
  setDrawRect(rect: Rect): void;
  /** One of the doors that pets come through here, the case's or the Adoption Center's. */
  pickDoor(): { readonly rect: Rect } | null;
  /** The corner of the screen that is farthest from it. */
  targetACornerToAvoidSprite(thing: Thing): Point;
  areaGetHasClimbableWalls(): boolean;
  isSpriteInContainer1(thing: Thing): boolean;
  isThisATrainableTreat(thing: Thing): boolean;
  getSpriteHoldingSprite1(thing: Thing): Thing;
  getControlSprite(): Sprite | null;
  getWhatThisSpriteIsHolding1(thing: Thing): Sprite | null;
  amIAttachedToSprite1(thing: Thing): boolean;
  setGrabbing(by: Thing, how: number): void;
  /** Takes it with a ball of its own, by a ball of the other's (-1 any). `tight`: exactly there; `moves`: it is drawn with the pet. */
  attachSprite(thing: Thing, ball: number, tight: number, theirBall: number, from: Thing, moves: number, on: number): void;
  /** That ball of its own is, or comes, near enough to the other, in pixels. */
  isSafeToAttachSprite(thing: Thing, ball: number, near: number): boolean;
  setPetIAmCarrying(pet: Sprite | null): void;
  canIPounce(): boolean;
  /** It can hang on to what the player holds. */
  canISnagHang(): boolean;
  setZ(z: number): void;
  /** What hangs from its mouth or paw: `hangsFrom`. */
  getHangingSprite(): Sprite | null;

  // ---- what others tell it
  pushEvent(event: number, sp1: MaybeNobody, sp2: MaybeNobody): void;
  handleSpriteDestroyed(gone: Thing): void;
  eventHandler(name: string, token: EventToken): void;
  eventCursor(token: EventToken, weight: number): void;
  gotPlayedWith(): void;
  /** The number of the phrase the player has just said. */
  voicePhrase0x35(): number;

  // ---- what it can do at once
  newState(state: number): void;
  /** Plays on. `played`: the state has changed meanwhile, and the frame is done; `result`: its lowest bit says that a movement has ended. */
  popScript(): [played: boolean, result: number];
  /** The scripts have just said so (a footfall, a bite). */
  cued(cue: number): boolean;
  /** Does what the species has for a Move; the other two go by the species' own numbers. */
  pushUAction(move: number): void;
  pushDogAction(action: number): void;
  pushCatAction(action: number): void;
  /** The script that its species or breed has for a Move, -1 for none. */
  mapFromUAction(move: number): number;
  playUAction4(move: number, busy: unknown, first: Thing, second: Thing, forget: boolean): void;
  playCatAction4(action: number, busy: unknown, first: Thing, second: Thing): void;
  playDogAction4(action: number, busy: unknown): void;
  canISoundAdult(): boolean;
  /** The next movement begins as it is, without one that leads to it. */
  supressNextAutoTransition(): void;
  /** It comes back if it is out of sight: whether it is about to. */
  comeBackOnScreen(): boolean;
  /** Where its nose is when it looks straight ahead. */
  getNosePointIfFacingForward(): Point;
  /** Whether it is out of the picture, and then a place to go to in it. */
  getOnscreenIfNeeded(): [isAway: boolean, to: Point | null];
  gimmeSpace0(): void;
  /** The same on top of what the body does. */
  pushLayeredUAction(move: number, times: number, layer: number): void;
  setPlanStepStatus(status: number): void;
  /** A copy of the body as it is, to think a movement through; and back to it. */
  saveEnvironment(): unknown;
  restoreEnvironment(saved: unknown): void;
  eyes(how: Eyelids | 'resetEyelids'): void;
  /** Follows it with the eyes only; `nobody`: null means nobody, not the empty sprite. */
  eyeTrackSprite1(thing: Thing, nobody?: boolean): void;
  lookAtUser(): void;
  lookForward(): void;
  lookAt(thing: Thing): void;
  lookAtRandomPoint(): void;
  stopAnySocialDiversion(): void;
  handleCatnipped(calmly: boolean): void;
  handleRewarded(by: Thing): void;
  learnByReinforcement(goal: GoalToken, good: boolean, trifle: boolean, byHand: boolean): void;
  matrixReinforce(thing: MaybeNobody, goal: number, amount: number): void;
  amINeverAfraid(): boolean;
  getIsAtBreedableAge(): boolean;
  setPetBiorhythm3(need: Need, value: number): void;
  pickAreaRegionRect(region: number): Rect | null;
  isSpriteDirectlyInArea(thing: Thing): boolean;
  isPetInAnAlignmentGoal(pet: Thing): boolean;
  mapBiorhythmToRange(need: Need, from: number, to: number): number;
  pushEventToAllPetz(event: number, sp1: MaybeNobody, sp2: MaybeNobody, except: Thing): void;
  /** The same in full: who rewards it and with what, whether it was good, whether it is a trifle, and whether `by` is nobody found. */
  handleRewarded4(by: Thing, what: Thing, good: boolean, trifle: boolean, isNull: boolean): void;
  pushEventTo(pet: Thing, event: number, sp1: MaybeNobody, sp2: MaybeNobody): void;
  /** It has something to say, by how it feels about somebody; with `isNull` about nobody. */
  makeVocalSound(about: MaybeNobody, isNull?: boolean): void;
  // to toys and the case
  setUsed(toy: Thing): void;
  setSpriteVelocity(toy: Thing, x: number, y: number): void;
  moveSpriteToHere(toy: Sprite): void;
  setSpriteDrawPoint(toy: Thing, x: number, y: number): void;
  caseSetVelocity(x: number, y: number): void;
  casePlaySound(sound: number): void;
  // walks and what brings it into place
  /** Stays where it is and looks at something; with a movement for the time. */
  waitAndWatchSprite3(thing: Thing, move: number, busy: number): void;
  pounceOnSprite1(thing: Thing): void;
  bumpAnyToys(): void;
  learnAboutSprite(thing: MaybeNobody): void;
  /** Its hair lies flat again. */
  defuzzPet(): void;
  resetLocomoteVariables0(): void;
  locomoteToPoint2(x: number, y: number): void;
  locomoteToSprite1(thing: MaybeNobody): void;
  isLocomotionTargetReached(thing: Thing): boolean;
  mapFromUNeutral(pose: number): number;
  resetDockingVariables0(): void;
  bounceToRotation1(rotation: number): void;
  bounceDockToSprite2(to: Thing, ball: number): void;
  swatSprite1(thing: Thing): void;
  resetPickUpVariables0(): void;
  /** `place`: whatever is not null (0 will do) and the thing is put to the ball first, wherever it is. `eats`: it is gone then. */
  pickUpSprite4(thing: Thing, move: number, place: Thing | 0, eats: unknown): void;
  dropSprite2(move: number, onto: Thing): void;
  throwSprite1(move: number): void;
  blendDockToSprite1(thing: Thing): void;
  skidorJumpDockToSprite2(thing: Thing, move: number): void;
  leanOnLedge2(ledge: unknown, thing: Thing): void;
  playDogAction4Full(action: number, busy: unknown, first: Thing, second: Thing): void;
  isThisADogLieDownNeutral(pose: number): boolean;
  preStalkSprite1(prey: Thing): void;
  catStalkSprite1(prey: Thing): void;
  snagPounceOnSprite1(prey: Thing): void;
  setPetIAmCarrying(baby: Thing): void;
  ingestSprite(food: Thing): void;
  petGetsTiredAndHungry(energy: number, fullness: number): void;
  /** Is it here, near enough to one of its balls, and may it take it? The second only: is it near enough? */
  isSafeToAttachSprite(thing: Thing, ball: number, near: number): boolean;
  isPositionSafeToAttachSprite(thing: Thing, ball: number, near: number): boolean;
  isSpriteBeingHeldByAPetOrMouse1(thing: Thing): boolean;
  isSpriteBeingHeldBySprite2(thing: Thing, by: Thing): boolean;
  /** Where one of its balls would be after two movements (imagining.ts). */
  getBallPointAfterSimulation(ball: number, move: number, then: number, turned: number, at: Point, own: number): Point;
  /** From a ball of its body to a thing: both places, how the pet faces, and the way from the one to the other. */
  getOrientationInfo(ball: number, thing: Thing): [Point, Point, number, Point];
  getTargetHeight(thing: Thing, ball: number): number;
  getSwatMissDistance(): number;
  /** An edge to get up at (edges.ts). */
  tryToTargetAnEdge6(edge: number, reachable: unknown, ledge: { readonly rect: Rect } | null): EdgePlace;
  /** The ledge that a thing is on, and the one it is itself. */
  ledgeOf(thing: Thing): PetLedge | null;
  ownLedgeOf(thing: Thing): PetLedge | null;
  putUtilityAtJumpOnEdge(ledge: PetLedge | null, edge: number): void;
  beOnLedge1(ledge: PetLedge): void;
  sitOnSpriteLedge1(thing: Thing): void;
  jumpToLedge2(ledge: PetLedge, edge: number): void;
  jumpToSpriteLedge2(thing: Thing, edge: number): void;
  getActiveOf(thing: Thing): boolean;
  areWeAsleep(): boolean;
  /** How much the hand moves about. */
  getCursorWiggles(): number;
  setCursorPosition(x: number, y: number): void;
  /** Its half and that of the other, of what two pets do together. */
  playMaltoUAction4(mine: number, theirs: number, busy: unknown, them: Thing): void;
  petJustAteSomething(food: Thing): void;
  // what another pet is made to do
  addGoalTo(them: Thing, goal: GoalToken): void;
  resetStackOf(them: Thing, how: number, keep: number): void;
  /** Leaps at another pet, with dockBall to its dockAtBall. */
  bounceContactDockToSprite2(them: Thing, move: number): void;
  /** A host leaves: what is remembered of it, and that it is to be put away. */
  areaSetHostCharacterInfo(): void;
  setShouldIBeDeleted(): void;
  resetStack(kind: number, keep: number): void;
  learnTrick(well: number): void;
  getRandomNewTrickForThisGesture(gesture: number): number[];
  getFavoriteToy(): Sprite | null;
  matchAttitude(asked: DataValue, trait: number): unknown;
  spriteRect(thing: Thing): Rect;
  setShouldIBeDeleted(): void;
  spritePlayFoleySound(thing: Thing, sound: number, volume: number): void;
  playSoundIndex(sound: number, loop: number, volume: number, pan: number, pitch: number): void;
  setFudgerNow(place: number, value: number): void;
  setFatness(looks: number, atOnce: boolean): void;
  modifyCourtshipStage(pet: Sprite, step: number): void;
  infectOthers(how: number): void;
  carryBaby(): boolean;
  handleVoiceRecognition(): void;
  handleMiscEnvironment(): void;
  handleMiscLayering(): void;
  handleUserTugging(): void;
  handlePetting(): void;
  lookAtSprite1(thing: Thing): void;
  setHeadTracking(on: number, thing: Thing, mode: number, rate: number, flag: number): void;
  mapAndPlayPetSound(sound: number): void;
  pushCatLayeredAction(action: number, times: number, flag: number): void;

  // ---- and more that it answers
  /** The time of the game, in seconds. */
  timeNow(): number;
  /** Counts frames, for all pets alike. */
  frame(): number;
  /** Notes something, for looking into how a pet behaves. */
  ev?(what: string, ...details: unknown[]): void;
  amIHostChar(): boolean;
  /** How it feels about doing something, by what it has learned: 0..100, 50 is neither way. */
  attitudeTowardsGoal(goal: GoalToken): number;
  /** One of its needs, 0..100. */
  getPetBiorhythm2(need: Need): number;
  /** It has seen the sprite here; what it has not is not there for it. */
  doIKnowOfSprite(sprite: Thing): boolean;
  learnNewPetSprites(): void;
  detachSprites(ball: number, how: number): void;
  findPetByDependentId(id: number): Sprite | null;
  findPetById(id: number): Brain | null;
  getPetIAmCarrying(): Sprite | null;
  /** A baby makes its mother come, for a goal of that kind. */
  iLoveYouMom(goal: number): void;
  // ---- once, when it is made, and every frame (pet-brain.ts)
  initPersonality(breed: string | null): void;
  caseInitFields(): void;
  initLocomote(): void;
  initSensors(): void;
  initGoalExec(): void;
  runSensorsPre(): boolean;
  runEmotions(): void;
  handleCaseZSort(): void;
  updateShiftSprite(): void;
  runSensorsTail(): void;
  getAnyOffEdgePoint(of: Sprite): Point;
  getSpriteDrawRect1(of: Thing): Rect;
  mapFromUBall(ball: number): number;
  /** The same of another pet; -1 for what is none. */
  mapFromUBallOf(pet: Thing, ball: number): number;
  /** A newborn crawls to another pet. */
  crawlToSprite1(pet: Thing): void;
  /** Where it is to dock when that is a place: `dockSpot`. */
  setDockSpot(x: number, y: number): void;
}

/** What a pet does by chance: a stream of its own for every use, so that one does not shift another. */
export const petDraws = (b: { readonly pet: { readonly run: Run; readonly s: Sprite } }, use: string): Draws =>
  draws(b.pet.run, `${b.pet.s.id}/${use}`);

/** One of them, or null when there are none (without drawing). */
export const pick = <T>(from: Draws, list: readonly T[]): T | null => (list.length ? list[from.int(list.length)]! : null);


// ---------------------------------------------------------------- the hand and the pet

/**
 * An edge in the scene that a pet can be put down on. forPets: they like to be on it, and petsOn: how many are.
 * reachDown: a pet does so for what is on it.
 */
export interface PetLedge { readonly rect: Rect; reachDown?: unknown; forPets: unknown; petsOn?: number; interested: Sprite[] }
/** The door of the carrying case, or of a scene. */
export interface PetDoor { rect: Rect; locked?: unknown; moveAlpoInside(b: Brain): void; setOpen(how: number, hold: number): void }

/** The stroking of a pet, as petting.ts goes on with it. */
export interface Petting {
  /** How far it has been brought, the newest first: 1 upset, 2 pleased, up to 6, overjoyed. Empty: it was never stroked. */
  moods: number[];
  /** Where the hand was a while ago; null: at the start. */
  from: Point | null;
  /** The mood it was in when the hand stopped. */
  before: number;
}

/** The pulling at a toy that a pet has in its mouth: who pulls is in about. */
export interface Tug {
  toy: Thing;
  /** Where the toy is, and where it was when the pet last turned; which way the pet is turned. */
  at: Point;
  from: Point;
  turned: number;
}

/** What the hand has to do with a pet (pick-up.ts, petting.ts, tugging.ts). */
export interface HandledPet extends Brain {
  readonly pet: PetBody & { readonly xb: BallzBody };
  readonly vm: ScriptMachine & ScriptPlayer;
  readonly sm: Brain['sm'] & { readonly next: number };
  readonly shl: Shell & {
    /** The buttons, now and in the frame before: left, right. */
    leftDown: number; leftBefore: number; rightDown: number; rightBefore: number; left2Before: number; left3Before: number;
    /** Where the hand is, and where it was in the frame before. */
    handX: number; handY: number; handXBefore: number; handYBefore: number;
    /** The pet that the player had to do with last. */
    lastPet: unknown;
  };
  petzinfo: PetInfo & { playedStep?: number };
  petting: Petting;
  tug: Tug;
  /** The pillow it was dropped on. */
  droppedOn: Sprite | null;
  /** The pet it stands too close to, after it was put down. */
  tooClose: Sprite | null;
  /** Who holds it, and its depth in the scene before. */
  heldBy: Thing;
  depthBefore: number;
  depth: number;
  /** Its height. */
  height: number;
  /** How sleepy it gets while it hangs from the hand: 100 is asleep. */
  drowsiness: number;
  /** It purrs: 0 no, 1 or 2 how. */
  purring: number;
  /** Something for a state to count or to remember, whichever it is. */
  move: number; count: number; happened: number; variant: number; noted: number; number: number;
  about: Thing;
  isOut: number;
  shakenInHand: number;
  ledge: PetLedge | null;
  hangsFrom: Thing;
  /** Where on a toy of balls it holds that, -1 for nowhere. */
  gripBall: number;
  clipRect: Rect | null;

  isThisADogLieDownNeutral(pose: number): boolean;
  otherPets(): Sprite[];
  findPetById(id: number): HandledPet | null;
  pickDoor(): PetDoor | null;
  getOtherPetSprites(species: number): Sprite[];
  setClip(rect: Rect, top: number, bottom: number): void;
  pettingRect(): Rect;
  enterBackyard(): void;
  getInitialBasketPeekType(basket: Sprite): number;
  snagHangDraw(): void;
  reinforceAssociation(about: GoalToken, good: unknown, trifle: unknown): void;

  // (src/sim/pet/pethand.ts)
  cleanUpAfterTugging(goOn: number): void;
}
