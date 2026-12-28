// A pet from outside: its file may have been changed by hand, by some other program, or by accident. Reading it says
// whether everything has its place in the file; here is what the game relies on besides. What the game could not live
// with at all is refused, what is only out of bounds is put right.
import { Age, Need } from '../mind/words';
import { Genome, Part } from '../mind/genes';
import { TRICKS } from '../mind/tricks';
import type { Ancestry, OriginalGenome, OriginalMemory, OriginalPaint } from './original-file';
import { text } from './bytes';
import { moduleOfBreed, type PetRecord } from './pet-file';

const within = (n: number, least: number, most: number): number => Math.max(least, Math.min(most, n));
const LIMIT = 100;

/** So many genes of each kind has a pet. */
const COUNTS = new Genome().a.map((part) => part.length);
function checkGenes({ a, b }: OriginalGenome): void {
  for (const set of [a, b]) if (set.length !== COUNTS.length || set.some((part, i) => part.length !== COUNTS[i])) throw new Error('the genes of a pet are not whole');
}

/** The sheer size of a family is no harm, but every generation is read inside the one before. */
const GENERATIONS = 200, NAME = 255, WORDS = 0x7fff;
function checkFamily(tree: Ancestry, generation = 0): void {
  if (generation > GENERATIONS) throw new Error('a family tree without an end');
  tree.name = tree.name.slice(0, NAME);
  tree.breed = tree.breed.slice(0, NAME);
  tree.adopter = tree.adopter.slice(0, NAME);
  for (const parent of [tree.parent0, tree.parent1]) if (parent) checkFamily(parent, generation + 1);
}

/** (The original itself could mix up the places of memories: OB-223.) */
function mendMemory(m: OriginalMemory): void {
  const n = Math.min(m.values.length, m.timestamps.length);
  m.values = m.values.slice(0, n).map((v) => within(v, -LIMIT, LIMIT));
  m.timestamps = m.timestamps.slice(0, n);
  for (const key of [...m.sprite_keys, ...m.goal_keys]) key.indices = [...new Set(key.indices.filter((i) => i >= 0 && i < n))];
}

/** What is painted in a colour that there is not is not painted. */
const COLOURS = 256, NONE = 0xffffffff;
function mendPaint(p: OriginalPaint): void {
  const isColour = (c: number | undefined): boolean => c !== undefined && c < COLOURS;
  p.painted = Uint8Array.from(p.painted, (is, ball) => (is && isColour(p.balls[ball]) ? 1 : 0));
  p.furs = Array.from({ length: 15 }, (_, fur) => (isColour(p.furs[fur]) ? p.furs[fur]! : NONE));
  if (!isColour(p.lids)) p.lids = NONE;
}

const all = TRICKS.flatMap(({ dog, dogPlus, cat }) => [...dog, ...dogPlus, ...cat]);
const PLANS = new Map([...new Set(all.map(({ plan }) => plan))].map((plan) => [plan, all.filter((t) => t.plan === plan).flatMap(({ movement = -1, mastered = -1 }) => [movement, mastered])]));
/** Of some plans any movement between those that we know will do. */
const isMovement = (plan: number, n: number): boolean => { const known = PLANS.get(plan)!.filter((m) => m >= 0); return known.length ? n >= Math.min(...known) && n <= Math.max(...known) : n === -1; };
const OF_EACH = 3, TRICK_BYTES = 20, WEIGHT = 4, SIDE = 64, NEW = 10;
function mendTricks(block: Uint8Array, isDog: boolean): Uint8Array {
  const out = block.slice(), v = new DataView(out.buffer);
  for (let k = 0; (k + 1) * TRICK_BYTES <= out.length; k++) {
    const at = (i: number): number => k * TRICK_BYTES + 4 * i, get = (i: number): number => v.getInt32(at(i), true), set = (i: number, n: number): void => { v.setInt32(at(i), n, true); };
    const plan = get(0), usual = TRICKS[Math.floor(k / OF_EACH) % TRICKS.length]![isDog ? 'dog' : 'cat'][0]!;
    if (!PLANS.has(plan) || !isMovement(plan, get(1))) [usual.plan, usual.movement ?? -1, usual.mastered ?? -1, usual.turn ?? -1, NEW].forEach((n, i) => { set(i, n); });
    if (get(2) !== -1 && !isMovement(get(0), get(2))) set(2, -1);
    set(3, within(get(3), -SIDE, SIDE));
    set(WEIGHT, within(get(WEIGHT), 0, LIMIT));
  }
  return out;
}

/** What has happened has happened by now. */
const TIMES = ['time_30', 'time_34', 'time_38', 'time_3c', 'time_40', 'time_44', 'time_saved'] as const;

/** From how much neglect on it sulks, and leaves: with less than 1 it would be gone when it is first called. */
const PATIENCE = { neglect_limit: 40, runaway_limit: 90 } as const;

/** Throws when the pet cannot be helped. `now`: in seconds. `isBaby`: it is the one that its mother looks after. */
export function makeSound(p: PetRecord, isDog: boolean, now: number, isBaby = false): PetRecord {
  const { pod } = p;
  checkGenes(p.genome);
  if (p.sprite_attitudes.length !== COUNTS[Part.likes] || p.goal_attitudes.length !== COUNTS[Part.traits]) throw new Error('the character of a pet is not whole');
  checkFamily(p.ancestry);
  mendMemory(p.associations);
  mendPaint(pod.colors);
  pod.block_50 = mendTricks(pod.block_50, isDog);
  for (const time of TIMES) pod[time] = within(pod[time]!, 0, now);
  for (const [limit, usual] of Object.entries(PATIENCE)) if (pod[limit]! < 1) pod[limit] = usual;
  pod.biorhythms = pod.biorhythms.map((n) => within(n, 0, LIMIT));
  p.text = p.text.slice(0, NAME);
  p.comment.text = p.comment.text.slice(0, WORDS);
  p.female = p.female ? 1 : 0;
  p.neutered = p.neutered ? 1 : 0;
  if (p.pregnancy) {
    checkGenes(p.pregnancy.genome);
    checkFamily(p.pregnancy.ancestry);
    if (moduleOfBreed(text(p.pregnancy.ancestry.breed)) === null) p.pregnancy.ancestry.breed = p.ancestry.breed;
    p.pregnancy.conceived = within(p.pregnancy.conceived, 0, now);
  }
  if (!isBaby && p.dependent) {
    // (one whose mother is not there: it has to look after itself)
    p.dependent = 0;
    pod.biorhythms[Need.age] = Math.max(pod.biorhythms[Need.age]!, Age.juvenile);
  }
  if (isBaby) { p.dependent = 1; p.pregnancy = null; p.dependent_pet = null; }
  if (p.dependent_pet) p.dependent_pet = makeSound(p.dependent_pet, isDog, now, true);
  return p;
}
