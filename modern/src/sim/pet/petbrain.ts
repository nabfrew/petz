// The place where the pet's mind is put together: each module adds
// what it has. The order counts, of the imports too: these modules import each other in circles that only work from here.
import { installSenses } from '../mind/senses';
import { installLocomote } from './locomote';
import { installFilters, GOAL_FILTERS } from '../mind/goal-filters';
import { installCase } from './petcase';
import { installGoalExec } from './goalexec-members';
import { installGoalSolo } from './goalsolo';
import { installGoalLedge } from './goalledge';
import { installHand } from './pethand';
import { installGoalEvent } from './goalevent';
import { installGoalMisc } from './goalmisc';
import { installGoalSocial } from './goalsocial';
import { installGoalFace } from './goalface';
import { installGoalRival } from './goalrival';
import { installGoalLove } from './goallove';
import { installGoalVoice } from './goalvoice';
import { installGoalPaint } from './goalpaint';
import { installBorn } from './born';
import { installGoalTricks } from './goaltricks';
import { installGoalMore } from './goalmore';
import { installGoalSolo2 } from './goalsolo2';
import { installGoalCarry } from './goalcarry';
import { installGoalInfant } from './goalinfant';
import { installGoalPet2 } from './goalpet2';
import { installGoalSsv } from './goalssv-members';
import { installPetBasket } from './petbasket';
import { installHost } from './hostchar';
import { installPersonality } from '../mind/character';
import { installGestures, type MoveTables } from '../mind/gestures';
import { comeBackOnScreen } from '../mind/back-on-screen';
import type { Brain } from '../mind/brain';
import { fidget, mindTheCase } from '../mind/fidgets';
import * as idle from '../mind/goals/idle';
import * as lookAround from '../mind/goals/look-around-at-toys';
import * as metascript from '../mind/goals/metascript';
import { forgetSprite, hearItIsGone } from '../mind/gone';
import { PetBrain } from '../mind/pet-brain';
import { FILTERS, GOALS, PLANS, STATES, putInRepertoire } from '../mind/repertoire';
import type { Thing } from '../mind/sprites';
import { METHODS as SURROUNDINGS } from '../mind/surroundings';

export { PetBrain as Brain };

/** The movements of the breed that some looks ('Catz/Calico/LNZ/CA.lnz') belong to. */
export async function brainTables(io: { breedUactions?: Record<string, number[]>; exeTables: MoveTables; fetchJson(name: string): Promise<Record<string, number[]>> }, lnz: string): Promise<MoveTables & { key: string }> {
  const parts = lnz.replaceAll('\\', '/').split('/'), at = parts.indexOf('LNZ'), key = `${parts[at - 2]}/${parts[at - 1]}`;
  io.breedUactions ??= await io.fetchJson('breed_uactions.json');
  const { uaCat, uaDog, petSound } = io.exeTables;
  return { uaCat, uaDog, petSound, breed: io.breedUactions[key]!, key };
}

const METHODS = {
  comeBackOnScreen() { return comeBackOnScreen(this); },
  ifOffscreenThenAnimateOnscreen() { return comeBackOnScreen(this); },
  handleMiscEnvironment() { mindTheCase(this); },
  handleMiscLayering() { fidget(this); },
  handleSpriteDestroyed(gone: Thing) { hearItIsGone(this, gone); },
  spriteFreed(gone: Thing) { forgetSprite(this, gone); },
  /** What the faithful version's modules have to tell its fudgers and eyes, and the tests. */
  ev(...what: unknown[]) {
    (this.vm.events as unknown[]).push(['brain', ...what]);
    (this.vm.fudge as unknown as { brainEvent(what: unknown[]): void } | undefined)?.brainEvent(what);
  },
} satisfies Record<string, unknown> & ThisType<Brain>;

/** The sprite it is drawn right before or behind; the scene, when it sorts, looks for it with the pet's own sprite. */
interface Sorted { zfixObj?: Thing; zfixMode?: number }
function tellSprite({ sprite, zfixObj = null, zfixMode }: Brain & Sorted): void {
  Object.assign(sprite, { zfix: zfixObj !== null && typeof zfixObj === 'object' ? zfixObj.id : null, zmode: zfixObj !== null ? zfixMode : null });
}
const NEXT_TO: PropertyDescriptorMap & ThisType<Brain & Sorted> = {
  drawnWith: { configurable: true, get() { return this.zfixObj; }, set(thing: Thing) { this.zfixObj = thing; tellSprite(this); } },
  drawnHow: { configurable: true, get() { return this.zfixMode; }, set(mode: number) { this.zfixMode = mode; tellSprite(this); } },
};

const to = { STATES, PLANS, GOAL_EXECUTES: GOALS, GOAL_FILTERS: FILTERS };
for (const [name, value] of Object.entries(METHODS)) Object.defineProperty(PetBrain.prototype, name, { value, writable: true, configurable: true });
Object.defineProperties(PetBrain.prototype, NEXT_TO);
installGestures(PetBrain);
putInRepertoire(to, metascript, idle, lookAround);
installLocomote(PetBrain, to);
installSenses(PetBrain);
for (const [name, value] of Object.entries(SURROUNDINGS)) Object.defineProperty(PetBrain.prototype, name, { value, writable: true, configurable: true });
installCase(PetBrain, STATES);
installFilters(PetBrain);
Object.assign(FILTERS, GOAL_FILTERS, idle.FILTERS);
installGoalExec(PetBrain, to);
installGoalSolo(PetBrain, to);
installGoalLedge(PetBrain, to);
installHand(PetBrain, STATES);
installGoalEvent(PetBrain, to);
installGoalMisc(PetBrain, to);
installPersonality(PetBrain);
installGoalSocial(PetBrain, to);
installGoalFace(PetBrain, to);
installGoalRival(PetBrain, to);
installGoalLove(PetBrain, to);
installGoalVoice(PetBrain, to);
installGoalPaint(PetBrain, to);
installBorn(PetBrain, to);
installGoalTricks(PetBrain, to);
installGoalMore(PetBrain, to);
installGoalSolo2(PetBrain, to);
installGoalCarry(PetBrain, to);
installGoalInfant(PetBrain, to);
installGoalPet2(PetBrain, to);
installGoalSsv(PetBrain, to);
installPetBasket(PetBrain, to);
installHost(PetBrain, to);
