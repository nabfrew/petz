// What a pet says of its own accord: a sound that goes with how it feels, about itself and about somebody.
import { petDraws, pick, type Brain } from './brain';
import { Bond, traitOf } from './feelings';
import { areWeAsleep } from './goal-manager';
import { NULL, type MaybeNobody } from './goal-tokens';
import { isPet, type Thing } from './sprites';
import { Ball, Emotion, Need, Species, Trait, Voice } from './words';

/** What it shows with its eyes, and the sounds of a dog and of a cat for it, each as likely as the others. */
interface Mood { readonly eyes?: 'sad' | 'tired' | 'mean' | 'normal'; readonly dog: readonly number[]; readonly cat: readonly number[] }
const HISSES = [Voice.growl, Voice.mean, Voice.hiss], CHATS = [Voice.chatter, Voice.chat, Voice.purr], WHIMPERS = { dog: [Voice.whimper, Voice.whine], cat: [Voice.whimper, Voice.cry] };
const MOODS = {
  dreaming: WHIMPERS,
  afraid: { eyes: 'sad', ...WHIMPERS },
  tired: { eyes: 'tired', dog: [Voice.sing, Voice.pant, Voice.moan], cat: CHATS },
  sad: { eyes: 'sad', dog: [Voice.howl, Voice.whine], cat: [Voice.whimper, Voice.cry] },
  jealous: { eyes: 'mean', dog: [Voice.growl, Voice.mean], cat: HISSES },
  angry: { eyes: 'mean', dog: [Voice.growl, Voice.snarl], cat: HISSES },
  happy: { eyes: 'normal', dog: [Voice.chat, Voice.bark], cat: CHATS },
  plain: { dog: [Voice.chat, Voice.chatter], cat: [Voice.chat, Voice.chatter] },
} satisfies Record<string, Mood>;

/** So far a courtship has come to grief: such an enemy it is afraid of. */
const JILTED = 5;

/** What the two are to each other; of a grown-up and a child, and of what is no pet, nothing is said. */
function bondWith(b: Brain, other: Thing): 'lover' | 'enemy' | 'rival' | null {
  if (!isPet(other) || b.amIAnAdultToYou(other) || b.amIAChildToYou(other)) return null;
  const [, [bond, courtship]] = b.getAffinity(other);
  if (bond === Bond.enemies) return courtship === JILTED ? 'rival' : 'enemy';
  return bond === Bond.lovers ? 'lover' : null;
}

/** `about` null: the empty sprite, which it may be taken aback by like by any unknown thing. */
function moodOf(b: Brain, about: MaybeNobody): keyof typeof MOODS {
  const somebody = about === NULL ? null : about as Thing, feels = (e: number): boolean => b.emotionOf(e, somebody) > 50;
  const bond = bondWith(b, somebody);
  const liking = about === NULL || isPet(somebody) ? 50 : b.getSpriteRelationship(somebody).liking;
  if (traitOf(b, Trait.intelligence) === 0 && traitOf(b, Trait.metabolism) < 40 && areWeAsleep(b)) return 'dreaming';
  if (feels(Emotion.afraid) || bond === 'rival') return 'afraid';
  const energy = b.getPetBiorhythm2(Need.energy), low = b.mapTraitToRange(Trait.energy, 40, 20);
  if (energy < low || (energy < low + 10 && petDraws(b, 'voice').percent(50))) return 'tired';
  if (feels(Emotion.sad)) return 'sad';
  if (feels(Emotion.jealous)) return 'jealous';
  if (feels(Emotion.angry) || bond === 'enemy' || liking < 25) return 'angry';
  return feels(Emotion.happy) || bond === 'lover' || liking === 100 ? 'happy' : 'plain';
}

/** Nothing with its mouth full. */
export function makeVocalSound(b: Brain, about: MaybeNobody): void {
  if (b.holdsBy === b.mapFromUBall(Ball.mouth) || b.carries) return;
  const chance = petDraws(b, 'voice'), name = moodOf(b, about), mood: Mood = MOODS[name];
  if (mood.eyes) b.eyes(mood.eyes);
  if (name === 'tired' && chance.percent(10)) b.mapAndPlayPetSound(Voice.yawn);
  else b.mapAndPlayPetSound(pick(chance, b.adjSpecies === Species.dog ? mood.dog : mood.cat)!);
}
