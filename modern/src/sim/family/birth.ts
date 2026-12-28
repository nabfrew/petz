// A baby comes into the world: from what its mother has carried since she mated, a pet of the household is made, with a
// name for the time being. The player is asked for a better one in the next frame.
import { femalesIn } from '../looks/breeds';
import { makeLoadinfo, strcpy } from './identity';
import { letters, type Letters } from './letters';
import { petzinfoOf, updatePetsStuff } from '../files/household-files';
import { draws } from '../context';
import { takePortrait } from '../draw/portrait';
import type { Genome } from '../pet/personality';
import { Personality } from '../pet/personality';
import { kitName } from './kit-names';
import { identHash } from '../pet/pet-ids';
import { defaultSaved } from '../pet/pet-record';
import { NewPet, PORT_EPOCH_MINUTES, initNewPetSprite } from '../pet/petinit';
import type { DataValue } from '../mind/genes';
import { Need } from '../mind/words';
import { ask, Ask } from './family-dialogs';
import { freeName, indexOf, readText, type Adopted, type Household, type Label, type Place, type Resident, type Tree } from './household';
import { looksOfPet } from './mixed-kits';
import type { PetLooks } from './pet-looks';

/** Pets go by numbers from here on. */
const FIRST_ID = 3000;
/** Of a hundred pets so many are given to hairballs. */
const HAIRBALLS = 5;
/** What a newborn needs; the rest is as for every new pet. */
const NEEDS = { [Need.energy]: 50, [Need.fullness]: 50, [Need.fatness]: 50, [Need.sickness]: 0, [Need.catnip]: 0, [Need.fleas]: 0, [Need.love]: 10, [Need.neglect]: 0, [Need.age]: 0 };

/** What a newborn is made from: the genes, and the number its variants come from (of its coat, its spots). */
class Newborn extends NewPet {
  private likes: DataValue[] = [];
  private traits: DataValue[] = [];
  /** `enter`: puts it into the household's list; its body is being made then. */
  constructor(module: string, private readonly genes: Genome, private readonly variant: number, private readonly enter: (pet: Newborn) => void) {
    super(module, femalesIn(module), { lnzSeed: variant });
    this.loaded = { newborn: true, pod: { colors: null } };
  }

  override coatSeed(): number { return this.coat = this.variant; }
  override beforeScriptSprite({ run }: any): void {
    const chance = draws(run, 'new pets');
    this.likes = this.genes.createSpriteAttitudes(run.rng);
    this.traits = this.genes.createBehaviorAttitudes(run.rng);
    this.enter(this);
    this.hairballs = chance.percent(HAIRBALLS) ? 1 : 0;
  }
  override afterScriptSprite({ run }: any): void {
    const chance = draws(run, 'new pets'), [left, top, right, bottom] = run.playpen;
    this.haul = [chance.int(right - left - 100) + left + 50, chance.int(bottom - top - 100) + top + 50];
    this.seed = this.variant;
  }
  override afterLoadScripts(): void { /* (what is known about it, it has) */ }
  override initPersonality(b: any): void {
    b.personality = new Personality(this.genes, this.likes, this.traits);
    b.PORT_SAVED_BIO = { ...NEEDS };
    b.PORT_MINUTES_SINCE_SAVE = PORT_EPOCH_MINUTES;
  }
}

/** A pet in a scene, not started yet. `looks`: its files (mixed-kits.ts). */
export function makePet(ob: Household, run: Place, module: string, label: Label, newpet: NewPet, looks: readonly [string, string | null]): Resident {
  const breed = ob.downloads.petz.find((d) => d.module === module)!, name = kitName(looks), id = `pet:${ob.petSerial++}`;
  newpet.li = label;
  newpet.cls = breed.id;
  ob.made.push(name);
  const kit = ob.kitFor(name), pet = new ob.PetSprite(run, kit.pd, kit.getBdt, kit.scp, [], [0, 0], id, kit.tables, { newpet, start: false }), b: Resident = pet.brain;
  pet.s.sid = label.session_id;
  run.beh[pet.s.id] = pet;
  run.props[pet.s.id] = pet.s;
  newpet.finish(b);
  pet.vm.sprite = pet;
  Object.assign(b, { shl: ob.shl, loadinfo: label, module, lnz: looks[0], display: breed.display, noSave: false, freed: false });
  (pet.s.dlinks ??= []).push(() => ob.petFreed(b));
  return b;
}

export function portrait(ob: Household, b: Resident): void {
  ob.events.push([ob.tick, b.sprite.id, 'createHeadShot', [0xf3]]);
  takePortrait(b.pet as never);
}

/** The baby; null when its breed is not in the game. */
export function deliver(ob: Household, mother: Resident): Resident | null {
  const hers = mother.petzinfo, tree: Tree = { ...hers.litterTree }, breed = ob.downloads.petz.find((d) => d.breed === readText(tree.breed));
  if (!breed) {
    mother.ev?.('error', 6, 'DeliverOffspring: FindLoadInfo', readText(tree.breed));
    return null;
  }
  const { module } = breed, label: Label & { name: Letters } = makeLoadinfo(breed, 0), run = mother.pet.run as unknown as Place;
  const looks: PetLooks = hers.litterLooks ?? { number: 0 }, variant = looks.number || 1, female: number = hers.litterFemale;
  let entry!: Adopted;
  const enter = ({ pi }: Newborn): void => {
    Object.assign(hers, { litterGenes: 0, litterTree: null, litterLooks: null, conceivedAt: 0 });
    if (!tree.guid?.some((byte) => byte !== 0)) tree.guid = identHash(`born:${ob.timeNow()}:${ob.tick}:${ob.adopted.length}`);
    const id = ob.newSessionId(FIRST_ID), name = freeName(ob, readText(label.name)), now = ob.timeNow();
    label.guid = tree.guid;
    label.session_id = id;
    label.name = strcpy(label.name, name);
    Object.assign(tree, { name: letters(name), adopter: letters(ob.shl.playerName), born: now });
    entry = { id, species: breed.dog, module, lnz: null, name, display: breed.display, labelFlags: label.flags, loadinfo: label, petzinfo: null, brain: null };
    ob.adopted.push(entry);
    pi.dependent = 1;
    initNewPetSprite((mother.pet.run as any).rng, pi, module, false, 50, [0, 0]);
    pi.lastPlayed = pi.unplayedAt = pi.unfedAt = now;
    pi.lastFed = pi.lastStrike = pi.aloneSince = pi.savedAt = 0;
    pi.coat = variant;
    const saved = defaultSaved();
    pi.saved = { ...saved, ancestry: tree, comment: { ...saved.comment, time: now }, looks: { ...looks, number: variant } };
  };

  const files = looksOfPet(ob.manifest, module, looks, ob.geneticsLib), baby = makePet(ob, run, module, label, new Newborn(module, hers.litterGenes, variant, enter), files);
  entry.lnz = files[0];
  entry.brain = baby;
  Object.assign(baby, { entry, ancestryName: entry.name, ancestryAdopter: ob.shl.playerName, ancestryTime: 0, knowsNothing: 1 });
  baby.petzinfo.female = female;
  hers.litterFemale = 0;
  hers.coat = mother.newpet?.seed ?? hers.coat;
  entry.petzinfo = petzinfoOf(ob, baby);
  hers.baby = entry;
  ob.startPet(baby, true);
  baby.knowsNothing = 1;
  updatePetsStuff(ob, mother);
  portrait(ob, baby);
  ask(ob, Ask.birth, indexOf(ob, baby.petId));
  return baby;
}
