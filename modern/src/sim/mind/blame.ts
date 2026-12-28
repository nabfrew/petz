// The pet is scolded: with the spray bottle, a bad toy, a word. It learns that what it was doing is not wanted, is afraid
// or angry, and when it happens too often it is hurt, and in the end wants to leave.
import { vetRecord } from '../pet/petinit';
import { neglectOf } from '../context';
import { petDraws, type Brain } from './brain';
import { EmotionToken } from './emotions';
import { GoalToken } from './goal-tokens';
import { traitOf } from './feelings';
import type { Thing } from './sprites';
import { Emotion, Event, Goal, Need, Species, Trait } from './words';

/** What it was doing until just now counts, if what it does now is only about the one who scolds. In seconds. */
const JUST_NOW = 5;
/** Frames. So often within so long, and it is hurt; so often, and that counts towards leaving. */
const HURT = { times: 5, within: 420 } as const, TOO_OFTEN = { times: 9, within: 2520 } as const;
const REMEMBERS = 10, STRIKES = 3;
const DAY = 86400;

/** By whom and with what. `trifle`: it mostly does not mind, and does not take it to heart. */
export function handleDisciplined(b: Brain, by: Thing, what: Thing, trifle: boolean): void {
  const chance = petDraws(b, 'blame'), { gm } = b;
  if (trifle && chance.percent(95)) return;
  let blamed = gm.activeGoalToken();
  if (blamed.p1 === by && Math.trunc(b.timeNow() - gm.savedTime) <= JUST_NOW) blamed = gm.saved;
  b.learnByReinforcement(blamed, false, trifle, true);
  b.learnByReinforcement(new GoalToken(-1, 0, by, what), false, trifle, true);
  if (trifle) return;
  vetRecord(b, 'DISC', traitOf(b, Trait.naughtiness), 60);
  b.bio[Need.catnip]!.decrement(20);
  b.bio[Need.love]!.decrement(50);
  if (!resent(b, blamed, by, what)) return;
  b.pushEventToAllPetz(Event.scolded, null, b.sprite, b.sprite);
  remember(b, what);
}

/** What it feels about it: ashamed of its mischief, or afraid, or angry. A cat caught at mischief does not care, and that is that. */
function resent(b: Brain, blamed: GoalToken, by: Thing, what: Thing): boolean {
  const chance = petDraws(b, 'blame'), { sp1, sp2, sp1Null, sp2Null } = blamed.pt, holds = b.controlSprite, isDog = b.adjSpecies === Species.dog;
  const feel = (emotion: number, about: Thing, because: Thing, value: number): void => b.emotions.addEmotion(new EmotionToken(emotion, about, because, 0, value));
  const isAfraid = (!chance.percent(b.mapTraitToRange(Trait.playfulness, 70, 10)) && !b.amINeverAfraid()) || traitOf(b, Trait.insanity) > 20;
  const because = what === b.sprite ? b.cursorSprite : what;
  if (blamed.goal === Goal.Naughty || (isDog && !isAfraid && chance.percent(25))) {
    if (!isDog) return false;
    if (!sp1Null && !sp2Null) feel(Emotion.ashamed, sp1, sp2, 100);
  } else if (isAfraid) {
    feel(Emotion.afraid, by, because, chance.percent(75) ? b.mapTraitToRange(Trait.confidence, 100, 95) : 97);
    if (holds) { if (!sp2Null) feel(Emotion.afraid, holds, sp2, 99); }
    else if (sp1 !== b.sprite && !sp1Null && !sp2Null) feel(Emotion.afraid, sp1, sp2, 99);
  } else feel(Emotion.angry, by, because, 100);
  return true;
}

function remember(b: Brain, what: Thing): void {
  const { petzinfo: info } = b;
  b.scoldedAt = [b.frame(), ...b.scoldedAt].slice(0, REMEMBERS);
  const [now] = b.scoldedAt as [number], tooOften = ({ times, within }: typeof HURT | typeof TOO_OFTEN): boolean => !!b.scoldedAt[times] && now - b.scoldedAt[times]! < within;
  if (tooOften(HURT)) b.fedUp = 1;
  // from the player it counts as neglect, but not on the day after the last strike, and not when the player has turned neglect off
  if (neglectOf(b.pet.run) !== 'off' && what === b.cursorSprite && !b.getIsDependent() && b.babyId === -1 && Math.trunc((b.timeNow() - (info.lastStrike ?? 0)) * (1 / DAY)) > 0) {
    b.bio[Need.neglect]!.increment(info.scoldedStep ?? 0);
    if (b.getPetBiorhythm2(Need.neglect) >= (info.sulksAt ?? 0)) info.aloneSince = 0;
  }
  if (!tooOften(TOO_OFTEN)) return;
  b.scoldedAt = [];
  if (++b.strikes >= STRIKES) info.lastStrike = b.timeNow();
}
