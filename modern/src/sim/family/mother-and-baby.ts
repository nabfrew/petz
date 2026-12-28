// A mother and her young: every time she is made ready to come out it is seen whether her litter is due, and the baby
// she looks after comes along, until it is grown up.
import { femalesIn } from '../looks/breeds';
import { updatePetsStuff } from '../files/household-files';
import { isOffspringDue } from '../pet/breeding';
import { NewPet } from '../pet/petinit';
import { Reset } from '../body/script-player';
import { tdiv } from '../math/petmath';
import type { Brain } from '../mind/brain';
import { brainOf, petBrains } from '../mind/events';
import { isInfant, isNewborn } from '../mind/needs';
import { attributeOf, type Thing } from '../mind/sprites';
import { Age, Attr, Ball, Need, Species, State, Trait } from '../mind/words';
import { deliver, makePet, portrait } from './birth';
import { Ask, ask } from './family-dialogs';
import { indexOf, type Adopted, type Household, type Place, type Resident } from './household';
import { looksOfPet } from './mixed-kits';

const NOBODY = -1;
/** What a birth takes out of her. */
const BIRTH = { energy: 20, fatness: 50 } as const;
/** What she puts on, and rests, each time while she is expecting. */
const EXPECTING = { fatness: 400, energy: 250 } as const;

/** In the case the baby takes the place of its mother. */
function takeHerPlace(ob: Household, mother: Resident, baby: Resident): void {
  mother.iconFixedTo = baby;                        // (she is put into her place in the case only later: keeping/calling-pets.ts)
  const slots = ob.case?.pickSlots, at = slots?.indexOf(mother) ?? -1;
  if (at >= 0) slots![at] = baby;
}

/** The one of the household's list that is her baby. */
function babyOf(ob: Household, mother: Resident): Adopted | null {
  const baby = mother.petzinfo.baby, guid: Uint8Array | undefined = baby.ancestry?.guid;
  if (baby.petzinfo !== undefined) return baby;
  return ob.adopted.find((e) => !!e.petzinfo?.dependent && e.loadinfo.guid.length === guid?.length && e.loadinfo.guid.every((byte, i) => byte === guid[i])) ?? null;
}

/** It comes along with her: true; or it is grown up by now, and comes in her place. */
function bringBaby(ob: Household, run: Place, mother: Resident, entry: Adopted): Resident | null {
  const { module } = entry, looks = looksOfPet(ob.manifest, module, entry.petzinfo?.looks, ob.geneticsLib);
  entry.lnz = looks[0];
  const baby = makePet(ob, run, module, entry.loadinfo, new NewPet(module, femalesIn(module), { loaded: entry.petzinfo }), looks);
  mother.petzinfo.baby = entry;
  entry.brain = baby;
  baby.entry = entry;
  baby.isShown = 0;
  ob.startPet(baby, true);
  portrait(ob, baby);
  if (baby.bio[Need.age]!.getVal() < Age.juvenile) {
    baby.knowsNothing = baby.isShown = 1;
    return baby;
  }
  baby.knowsNothing = 0;
  mother.petzinfo.baby = null;
  mother.babyId = NOBODY;
  baby.petzinfo.dependent = 0;
  entry.petzinfo!.dependent = 0;
  updatePetsStuff(ob, mother);
  portrait(ob, mother);
  ask(ob, Ask.growingUp, indexOf(ob, baby.petId));
  takeHerPlace(ob, mother, baby);
  mother.setShouldIBeDeleted();
  return null;
}

function seeToYoung(ob: Household, run: Place, b: Resident): void {
  const pi = b.petzinfo;
  if (!pi.female) return;
  let baby: Resident | null;
  const isExpecting = !!pi.litterGenes;
  if (isExpecting) {
    if (pi.newDay) {
      b.bio[Need.fatness]!.increment(tdiv(EXPECTING.fatness, b.mapTraitToRange(Trait.metabolism, 50, 25)));
      b.bio[Need.energy]!.increment(tdiv(EXPECTING.energy, b.mapTraitToRange(Trait.energy, 50, 25)));
    }
    if (!isOffspringDue(pi, ob.timeNow())) return;
    baby = deliver(ob, b);
    if (baby === null) return;
    baby.isShown = 0;
    b.bio[Need.energy]!.decrement(BIRTH.energy);
    b.bio[Need.fatness]!.decrement(BIRTH.fatness);
  } else {
    if ((pi.baby ?? null) === null) return;
    const entry = babyOf(ob, b);
    if (entry === null) { b.ev?.('bug', 'LearnAboutSelf: the baby has no adopted entry (index = the count)'); return; }
    baby = bringBaby(ob, run, b, entry);
    if (baby === null) return;
  }
  b.babyId = baby.petId;
  baby.motherId = b.petId;
  if (isExpecting) portrait(ob, b);
  if (ob.shl.fullGame && ob.shl.place) b.carryBaby();
}

/** When a pet of the household has been made. */
export function seeToFamily(ob: Household, run: Place, b: Resident): void {
  try { seeToYoung(ob, run, b); } finally {
    // she counts as having come after her baby
    const { id } = b.sprite;
    if (run.beh[id] === b.pet) { delete run.beh[id]; run.beh[id] = b.pet; }
  }
}

// ---------------------------------------------------------------- what a pet knows of its family

/** She takes hold of it so far from its neck. */
const LOOSELY = 30;
/** How far a kitten and a puppy are drawn back from her mouth. */
const HANGS = { cat: 36, dog: 54 } as const;

function takeBaby(b: Brain): boolean {
  const baby = b.babyId === NOBODY ? null : b.findPetByDependentId(b.babyId);
  if (baby === null) return false;
  const mouth = b.mapFromUBall(Ball.mouth), ball = b.takesWith ?? mouth;
  b.setSpriteDrawPoint(baby, ...b.getBallPoint(b.sprite, mouth));
  if (!b.isSafeToAttachSprite(baby, ball, LOOSELY)) return false;
  b.attachSprite(baby, ball, 0, attributeOf(baby, Attr.species) === Species.cat ? HANGS.cat : HANGS.dog, null, 1, 0);
  b.setPetIAmCarrying(baby);
  return true;
}

export const METHODS = {
  getIsDependent() { return !!this.petzinfo?.dependent; },
  findPetByDependentId(id: number) { return this.findPetById(id)?.sprite ?? null; },
  findPetById(id: number) { return petBrains(this.pet.run).find((b) => (b as { petId?: number }).petId === id) ?? null; },
  carryBaby() { return takeBaby(this); },
  crawlToSprite1(pet: Thing) {
    this.walksTo = this.other = pet;
    this.resetStack(Reset.AfterAction, 5);
    this.newState(State.newbornCrawl);
  },
  eyesClosed() { this.eyes('closed'); },
  mapFromUBallOf(pet: Thing, ball: number) { return (pet === this.sprite ? this : brainOf(pet))?.mapFromUBall(ball) ?? -1; },
} satisfies Record<string, unknown> & ThisType<Brain & { readonly petId?: number }>;
export const AGES: PropertyDescriptorMap & ThisType<Brain> = {
  newborn: { configurable: true, get() { return isNewborn(this); } },
  infant: { configurable: true, get() { return isInfant(this); } },
};
