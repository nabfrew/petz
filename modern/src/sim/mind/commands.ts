// What a pet makes of a word the player says to it: its name, praise and blame, tricks, toys, "come here".
//
// Only one pet at a time is spoken to: the one whose name was said last. What was said comes from hearing/hearing.ts.
import { isOn } from '@/core/fixes';
import { fixesOf } from '@/sim/context';
import { petDraws, type Brain } from './brain';
import { petBrains } from './events';
import { findToy, toyToFetch } from './find-toys';
import { Channel } from '../body/fudgers';
import { normAngle, tdiv } from '../math/petmath';
import { Fetching, GoalToken } from './goal-tokens';
import { attributeOf, isRooted, type Condition, type Sprite, type Thing, T_EQ, T_GE } from './sprites';
import { TRICKS, type Trick } from './tricks';
import { Attr, Goal, Kind, Move, Plan, Species, Trait } from './words';

/** Who knows what was said: `session.voice` (hearing/hearing.ts). */
export interface Recogniser {
  /** The pet that is spoken to, and when it was last. */
  focus: Brain | null;
  focusFrame: number;
  /** What was said last: a number of its own. */
  readonly phrase: number;
  /** The names of the pets there are. */
  adopted(): readonly string[];
  readonly dict: { conceptForPhrase(phrase: number, name: string, adopted: readonly string[]): number; getConcept(what: number): boolean };
}
const NOBODY: Recogniser = { focus: null, focusFrame: 0, phrase: -1, adopted: () => [], dict: { conceptForPhrase: () => -1, getConcept: () => false } };
const voiceOf = (run: unknown): Recogniser => (run as { session?: { voice?: Recogniser } }).session?.voice ?? NOBODY;

/** What a word means. The game knows more meanings, of which nobody makes anything. */
export const Said = {
  /** It heard something; nothing that it understands is `murmur`. */
  murmur: -2, sound: 0, myName: 1, otherName: 2, praise: 3, blame: 4, comeHere: 7,
  sit: 9, rollOver: 10, playDead: 11, hold: 12, speak: 13, up: 14, down: 15, hide: 16, beg: 17, lastKnown: 18,
  ball: 19, stick: 20, milk: 21, disk: 22, bowl: 23, brush: 24, doll: 25, clothes: 26, shell: 27,
  /** Added to a thing's meaning: fetch it. With that of the word "fetch" alone: anything. */
  fetch: 100, anything: 8,
} as const;

/** The priority of an answer: nothing but the most urgent comes before it. */
const AT_ONCE = 100;
const TRICK_MOVES: Partial<Record<number, number>> = { [Said.sit]: Move.idleCat, [Said.playDead]: Move.playDead, [Said.hold]: Move.idle, [Said.speak]: Move.speak, [Said.beg]: Move.beg };
const ROLLS = [Move.rollOverLeft, Move.rollOverRight];
/** A gesture's trick that is no movement: what is done instead. */
const SLIDES = Plan.TrickSlideOnWall, SLIDES_INSTEAD = Move.slideOnWall;
/** The tricks for a hand held up. */
const HAND_UP = 1;

/** The things that a word names. */
const TOYS: Partial<Record<number, Condition>> = {
  [Said.ball]: [Attr.kind, T_EQ, Kind.ball], [Said.stick]: [Attr.kind, T_EQ, Kind.stick], [Said.milk]: [Attr.kind, T_EQ, Kind.bottle], [Said.disk]: [Attr.kind, T_EQ, Kind.frisbee],
  [Said.bowl]: [Attr.kind, T_EQ, Kind.bowl], [Said.brush]: [Attr.kind, T_EQ, Kind.brush], [Said.clothes]: [Attr.clothing, T_GE, 1], [Said.shell]: [Attr.kind, T_EQ, Kind.shell],
};

/** A doll is only known for being fetched: the original makes nothing of the word. */
const DOLL: Condition = [Attr.kind, T_EQ, Kind.nap];

/** How long a word is remembered, in fourteenths of a second or so, if there are more than a few. */
const REMEMBERED = 20, FEW = 3;

/** The words since the last time, the earliest first (the pet keeps the latest in front); and whatever sound there was if there were none. */
function hearWords(b: Brain): void {
  let answered = false;
  for (let i = b.voice.length - 1; i >= 0; i--) {
    const word = b.voice[i]!;
    if (tdiv(b.frame() - word.frame, 14) >= REMEMBERED && i >= FEW) b.voice.splice(i, 1);
    else if (!word.handled) {
      const recogniser = voiceOf(b.pet.run);
      answerTo(b, recogniser.dict.conceptForPhrase(word.phrase, nameOf(b), recogniser.adopted()));
      word.handled = 1;
      answered = true;
    }
  }
  if (!answered && b.spokenTo) answerTo(b, Said.murmur);
}
export function nameOf(b: Brain): string {
  const { session } = b.pet.run as { session?: { adopted?: { id: unknown; name?: string }[] } }, id = (b.pet.s as { sid?: unknown }).sid;
  return ((b as { entry?: { name?: string } | null }).entry ?? session?.adopted?.find((x) => x.id === id))?.name ?? '';
}

/** It would do as it is told now. */
export const isFree = (b: Brain): boolean => !!b.gm.activeGoalToken().listens;
/** It is still busy with what it was told last. */
export const isAnswering = (b: Brain): boolean => { const { goal } = b.gm.activeGoalToken(); return goal === Goal.ReactToSound || goal === Goal.ReactToYesNo; };

/** Only while it does nothing that keeps its attention does it answer (`listens` of the goal). */
export function answerTo(b: Brain, what: number): void {
  const { gm } = b, isFree = gm.activeGoalToken().listens, recogniser = voiceOf(b.pet.run), chance = petDraws(b, 'commands');
  if (what > Said.lastKnown && !recogniser.dict.getConcept(what % Said.fetch)) return;
  if (recogniser.focus !== null && !petBrains(b.pet.run).includes(recogniser.focus)) recogniser.focus = null;
  const { focus } = recogniser, listen = (): void => { recogniser.focus = b; recogniser.focusFrame = b.frame(); };
  if (focus === b && what !== Said.murmur && what !== Said.sound && what !== Said.otherName) listen();
  if (what !== Said.myName && focus !== null && focus !== b) return;

  const react = (move: number, to: Thing = null, distance = 0, how = 0): void => gm.addGoal(new GoalToken(Goal.ReactToSound, AT_ONCE, to, to === b.cursorSprite ? to : null, move, distance, how));
  if (what === Said.myName) { listen(); if (isFree) react(Move.pricksEars); }
  else if (what === Said.murmur || what === Said.otherName) { if (isFree && b.mayLook) react(Move.pricksEars); }
  else if (what === Said.sound) { if (isFree) react(Move.pricksEars); }
  else if (what === Said.praise || what === Said.blame) {
    if (what === Said.blame) gm.deleteAllGoalsBeyondIndex(-1, false);
    if (isFree) gm.addGoal(new GoalToken(Goal.ReactToYesNo, AT_ONCE, null, null, Move.pricksEars, what === Said.praise ? 1 : 0, 0));
  } else if (what >= Said.sit && what <= Said.beg) {
    const move = trickFor(b, what);
    if (isFree) react(move);
  } else if (what >= Said.fetch) { if (isFree) goFetch(b, what === Said.fetch + Said.doll ? DOLL : TOYS[what - Said.fetch] ?? null); }
  else if (TOYS[what]) { if (isFree) lookFor(b, TOYS[what]!, react); }
  else if (what === Said.comeHere && isFree) {
    const how = chance.percent(b.adjSpecies === Species.cat ? 50 : 80) ? 1 : 27, plan = chance.percent(40) ? Plan.FollowSprite : Plan.AffectionToCursor;
    react(plan, b.cursorSprite, tdiv(b.reach, 2), how);
  }
}

function trickFor(b: Brain, what: number): number {
  if (what === Said.rollOver) return petDraws(b, 'commands').percent(50) ? ROLLS[0]! : ROLLS[1]!;
  if (what !== Said.up && what !== Said.down && what !== Said.hide) return TRICK_MOVES[what]!;
  const shown = (): number | null => {
    const { plan, movement = -1 } = randomTrick(b, HAND_UP);
    return plan === SLIDES ? SLIDES_INSTEAD : movement === -1 ? null : movement;
  };
  return (what === Said.up ? shown() : null) ?? shown() ?? Move.beg;
}

/** It brings the toy, the cleverer the more often; or shows that it knows which. In the original every such word means a shell (OB-57). */
function lookFor(b: Brain, named: Condition, react: (move: number, to?: Thing) => void): void {
  const toy = findToy(b, [isOn(fixesOf(b.pet.run), 'OB-57') ? named : TOYS[Said.shell]!]);
  if (toy === null) { react(Move.pricksEars); return; }
  const canBring = petDraws(b, 'commands').percent(b.mapTraitToRange(Trait.intelligence, 30, 85)) && attributeOf(toy, Attr.size) < 100 && !isRooted(toy) && b.getSpriteHoldingSprite1(toy) === null;
  if (canBring) b.gm.addGoal(new GoalToken(Goal.BringSpriteToSprite, AT_ONCE, toy as Sprite, b.cursorSprite, 0));
  else react(Move.knowsToy, toy);
}

/** It was told to fetch that, or something (CH-18); when there is no such thing it looks for it all the same. */
function goFetch(b: Brain, named: Condition | null): void {
  const toy = toyToFetch(b, named);
  b.gm.addGoal(new GoalToken(Goal.VoiceBringSprite, AT_ONCE, toy, b.cursorSprite, toy === null ? Fetching.nothing : Fetching.thing));
}

/** A trick that goes with a gesture. A grown pet that is acrobatic has more to choose from. */
export function randomTrick(b: Brain, gesture: number): Trick {
  const chance = petDraws(b, 'tricks'), { dog, dogPlus, cat } = TRICKS[gesture]!;
  const hasMore = !!b.shl.place && !b.amIHostChar() && b.getIsAdult() && chance.percent(b.mapTraitToRange(Trait.acrobatics, 25, 75));
  const tricks = b.adjSpecies !== Species.dog ? cat : hasMore ? dogPlus : dog;
  return tricks[chance.range(0, tricks.length - 1)]!;
}

/** It looks at the player with its head cocked. */
export function cockHead(b: Brain): void {
  const { vm } = b, { fudgers } = vm.fudge, chance = petDraws(b, 'commands'), side = (): number => (chance.percent(50) ? 1 : -1);
  vm.headTrackAcuteness = 4;
  b.setHeadTracking(0, null, 0, 2500, 0);
  const turn = side() * chance.range(10, 20), tilt = chance.range(0, 15), cock = side() * chance.range(5, 22);
  fudgers[Channel.HeadRotation]!.setAimTarget(normAngle(turn - (b.rotation ?? 0)));
  fudgers[Channel.HeadTilt]!.setAimTarget(tilt);
  fudgers[Channel.HeadCock]!.setAimTarget(cock);
  vm.lookMode = 2;
}

const METHODS = {
  voicePhrase0x35() { return voiceOf(this.pet.run).phrase; },
  handleVoiceRecognition() { hearWords(this); },
} satisfies Record<string, unknown> & ThisType<Brain>;

export function installCommands(brain: { prototype: object }): void {
  for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(brain.prototype, name, { value, writable: true, configurable: true });
}
