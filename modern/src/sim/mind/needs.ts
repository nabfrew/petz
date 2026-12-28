// How a pet is doing: what its body needs, how old it is, and what comes of both.
import { fixesOf } from '@/sim/context';
import { isOn } from '@/core/fixes';
import { loadPaint, savePaint } from '../draw/paint';
import { petDraws, type Brain } from './brain';
import { generateNewGoal, getActiveGoal } from './goal-manager';
import { getOtherPetSprites } from './sprites';
import { Age, Event, Need, Occasion, Trait } from './words';

const within = (n: number): number => Math.max(0, Math.min(100, n));
export const N_NEEDS = Object.keys(Need).length;

/** One need, 0..100. Left alone it stays, or drifts towards a level of its own. */
export class XBrain {
  /** Neither is of any use, but for a pet that is put away and taken out again. */
  prev = 50;
  phase = 0;
  /** When it moves next. */
  next = 0;
  private drifts = false;
  private level = 0;
  /** How long it takes to move by one, in seconds. */
  private pace = 0;
  val = 50;
  /** clock: the time in sixtieths of a second. */
  constructor(private readonly clock: () => number) {}

  initBrain(kind: number, _index?: number): void { this.drifts = kind === 2; }
  setCenterVal(level: number): void { this.level = within(level); }
  setCenteringRate(seconds: number): void { this.pace = seconds; }
  getVal(): number { return this.val; }
  setVal(n: number): void { this.val = within(n); }
  increment(by: number): void { this.setVal(this.val + by); }
  decrement(by: number): void { this.setVal(this.val - by); }

  update(): void {
    if (!this.drifts || this.next >= this.clock()) return;
    this.next = this.clock() + this.pace * 60;
    if (this.val === this.level) return;
    this.prev = this.val;
    this.val += this.val < this.level ? 1 : -1;
  }
}

/** Where a need drifts to, and how many seconds a step takes. The others stay as they are. */
const DRIFT: [need: Need, level: number, pace: number][] =
  [[Need.energy, 0, 30], [Need.fullness, 0, 30], [Need.sickness, 0, 5], [Need.catnip, 0, 5], [Need.love, 10, 10]];

/** Half an hour away and it has rested. */
const REST = 30;

/** The state in which a pet comes out: as it was, but fresh when it has been away for a while. */
export function loadNeeds(b: Brain): void {
  const { bio, shl } = b, chance = petDraws(b, 'needs'), host = b.amIHostChar(), adopted = shl.place !== 0 && !host;
  for (const n of bio) n.initBrain(1);
  for (const [need, level, pace] of DRIFT) {
    bio[need]!.initBrain(2);
    bio[need]!.setCenterVal(level);
    bio[need]!.setCenteringRate(pace);
  }
  if (!adopted) {
    bio[Need.fatness]!.setVal(50);
    bio[Need.neglect]!.setVal(0);
    bio[Need.age]!.setVal(host ? Age.adult : Age.juvenile);
  } else {
    for (const [need, n] of Object.entries(b.PORT_SAVED_BIO)) bio[Number(need)]!.val = n;
    b.PORT_SAVED_BRAINS?.forEach((was, i) => { [bio[i]!.prev, bio[i]!.next, bio[i]!.phase] = was; });
  }
  b.bodyAge = -1;
  if (adopted && !shl.screenSaver && !b.petzinfo?.newDay && Math.trunc(b.PORT_MINUTES_SINCE_SAVE) <= REST) return;
  bio[Need.energy]!.setVal(100);
  bio[Need.fullness]!.setVal(50);
  // a thin pet falls ill more easily
  bio[Need.sickness]!.setVal(chance.percent(bio[Need.fatness]!.val >= 25 ? 5 : 25) ? chance.range(50, 100) : 0);
  bio[Need.catnip]!.setVal(0);
  bio[Need.fleas]!.setVal(chance.percent(5) && bio[Need.age]!.val > 0 ? chance.range(50, 100) : 0);
  bio[Need.love]!.setVal(0);
}

// ---------------------------------------------------------------- growing up

export const isNewborn = (b: Brain): boolean => b.bio[Need.age]!.val < Age.infant;
export const isInfant = (b: Brain): boolean => !isNewborn(b) && b.bio[Need.age]!.val < Age.juvenile;

/**
 * Whether it behaves as an adult this time: a child never, an adult always, and in between the more often
 * the older it is. In the original (without OB-59) the less often.
 */
export function actsAdult(b: Brain): boolean {
  const age = b.bio[Need.age]!.val;
  if (age < Age.juvenile || age >= Age.adult) return age >= Age.adult;
  const grown = petDraws(b, 'adult').percent(Math.trunc(((age - Age.juvenile) * 100) / (Age.adult - Age.juvenile)));
  return isOn(fixesOf(b.pet.run), 'OB-59') ? grown : !grown;
}

/** Makes its body that of its age: the adult's of its breed with some of the child's. */
export function growTo(b: Brain, age: number): void {
  const small = Math.max(0, Math.trunc((Age.juvenile - age) * 2)), old = Math.max(0, Math.trunc(((age - Age.juvenile) * 100) / (100 - Age.juvenile)));
  const drawer = b.pet.drawer;
  if (!drawer) return;                                     // (a test's)
  drawer.L.growBy?.(fixesOf(b.pet.run));
  drawer.average(100 - old);
  for (const size of [0xed0, 0xe18]) b.setFudgerNow(size, 0 - small);
  drawer.reloadLinezFile();
  loadPaint(drawer, drawer.savedColors);
  const next = b.pet.vm.nbs;
  [next.pet_scale, next.ball_scale] = drawer.L.defaultScales;
}

/**
 * Its body is made anew from what it was when the pet came out. What it has put on since, its paint and
 * how fat it is are to stay (OB-184, OB-185); in the original they went.
 */
function haveBirthday(b: Brain): void {
  b.bodyAge = b.bio[Need.age]!.val;
  const { drawer, run } = b.pet, fixes = fixesOf(run);
  if (drawer && isOn(fixes, 'OB-185')) savePaint(drawer);
  if (drawer && isOn(fixes, 'OB-184')) {
    drawer.adult!.clothing = drawer.L.clothing?.copy() ?? null;
    b.shownFatness = -1;
  }
  growTo(b, b.bodyAge);
}

/** How fat it looks, 50 is neither way, for how fat it is: what is normal depends on its metabolism. */
function looksFor(b: Brain, fatness: number): number {
  const most = b.mapTraitToRange(Trait.metabolism, 70, 80), least = b.mapTraitToRange(Trait.metabolism, 10, 30);
  if (fatness > most) return 50 + Math.trunc(((fatness - most) / (100 - most)) * 50);
  return fatness < least ? 50 - Math.trunc(((least - fatness) / least) * 50) : 50;
}

// ---------------------------------------------------------------- from frame to frame

/** Frames from one birthday to the next, when it gets older by YEAR; between two looks at how it feels. */
const BIRTHDAY = 1209600, YEAR = 6, LOOK_AGAIN = 140;
/** After how many it is seen whether a courtship still holds, and whether it goes further. */
const HOLDS = 2520, GOES_ON = 1680;

/** Lets time pass, and now and then has it think of what it might need. */
export function handleNeeds(b: Brain): void {
  const { bio, shl } = b, chance = petDraws(b, 'moods');
  for (const n of bio) n.update();
  if (Math.trunc(b.timeNow() - b.relaxedAt) > b.personality.relaxInterval()) {
    b.personality.matrix.relax();
    b.relaxedAt = b.timeNow();
  }
  if (++b.sinceBirthday >= BIRTHDAY) { b.sinceBirthday = 0; bio[Need.age]!.increment(YEAR); }
  if (bio[Need.age]!.val !== b.bodyAge) haveBirthday(b);
  courtOthers(b);
  if (bio[Need.fatness]!.val !== b.shownFatness) {
    b.shownFatness = bio[Need.fatness]!.val;
    b.setFatness(looksFor(b, b.shownFatness), false);
  }
  if (b.feelsIn > 0) { b.feelsIn--; return; }
  if (getActiveGoal(b)?.engrossing) return;
  b.feelsIn = LOOK_AGAIN;
  b.gm.searchAndAddGoal(Occasion.need, -1, null, null, false);
  if (chance.percent(shl.screenSaver ? 25 : 15)) generateNewGoal(b);
  b.fellAsleep = 0;
  if (chance.percent(1) && chance.percent(30)) b.content = 1;
  if (shl.place === 0 && chance.percent(5)) b.pushEvent(Event.adoptionIdle, null, b.cursorSprite);
  // a slob is always ill and full of fleas, and the others catch it
  if (b.getTraitValue2(b.sprite, Trait.messiness) === 100) {
    bio[Need.fleas]!.setVal(100);
    bio[Need.sickness]!.setVal(100);
    b.infectOthers(1);
  }
}

/** Pets that are out together may fall in love, and out of it. The original looks at one other pet only (OB-370). */
function courtOthers(b: Brain): void {
  const step = b.sinceBirthday % HOLDS === 0 ? 0 : b.sinceBirthday % GOES_ON === 0 ? 1 : null;
  if (step === null) return;
  const [, others] = getOtherPetSprites(b);
  for (const pet of isOn(fixesOf(b.pet.run), 'OB-370') ? others : others.slice(0, 1)) b.modifyCourtshipStage(pet, step);
}
