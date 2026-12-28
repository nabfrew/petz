// The game's breeds, as far as their looks and bodies go. (Their characters: src/sim/mind/breeds.ts.)

/** A pet hides and sulks when it is neglected this much, and leaves for good at that much (0..100: over 100 it never does). */
export interface Patience {
  sulksAt: Range;
  leavesAt?: Range;
  /** For nine in ten of the breed; the others, and breeds without this, are like any pet. */
  mostly: boolean;
}
type Range = [low: number, high: number];

export interface Breed {
  /** Genes name an ancestor's breed by it, and pets remember each other by it: it is in what players have saved. */
  readonly id: number;
  /** What its files are called: the grown pet is in LNZ/<code>.lnz. */
  readonly code: string;
  /** How many in a hundred new ones are female. */
  readonly females: number;
  /** How far it closes its eyelids when nothing is the matter, and how slanted they are; somewhere at random; or as any pet does. */
  readonly eyelids: Range | 'random' | 'plain';
  /** It is normally thin: its fatness is set to nothing when its eyelids go back to normal. */
  readonly thin?: true;
  /** The way it carries itself while it walks: the first of three movements laid over the walk. */
  readonly gait?: number;
  readonly patience?: Patience;
  /** Movements of its own. */
  readonly frames?: string;
  /** Neither cat nor dog for other pets, though made like one. */
  readonly odd?: true;
  /** Its pictures on the carrying case's buttons and the adoption centre's: female, male. */
  readonly icons?: { case: string[]; adpt: string[] };
  /** One of them lives in one of the scenes. `lacksScript`: its own movements are looked for under a wrong name there. */
  readonly host?: { lacksScript?: true };
}

const PROUD = 103, DAINTY = 106;
const likely = (sulksAt: Range, leavesAt?: Range): Patience => ({ sulksAt, mostly: true, ...(leavesAt && { leavesAt }) });

/** By module, in the order the game counts them. */
export const BREEDS: Readonly<Record<string, Breed>> = {
  'Catz/Alley_Cat': { id: 1008, code: 'AC', females: 50, eyelids: [55, 30], thin: true, host: {}, patience: { sulksAt: [60, 70], leavesAt: [101, 101], mostly: false } },
  'Catz/B+W_Shorthair': { id: 1000, code: 'BW', females: 50, eyelids: [32, -8], gait: PROUD, patience: likely([50, 70], [100, 100]) },
  'Catz/Bunny': { id: 1021, code: 'BN', females: 50, eyelids: [32, -8], gait: PROUD, frames: '\\PtzFiles\\cat\\bn\\BN.bhd', odd: true,
    icons: { case: ['CASEICON_NEWBREEDF', 'CASEICON_NEWBREEDM'], adpt: ['ADPTICON_NEWBREEDF', 'ADPTICON_NEWBREEDM'] } },
  'Catz/Calico': { id: 1001, code: 'CA', females: 75, eyelids: 'random' },
  'Catz/Chinchilla_Persian': { id: 1007, code: 'RD', females: 50, eyelids: [18, 13], host: {} },
  'Catz/Maine_Coon': { id: 1005, code: 'MC', females: 50, eyelids: [15, 5] },
  'Catz/Orange_Shorthair': { id: 1002, code: 'OR', females: 50, eyelids: [16, 33], patience: likely([30, 50], [70, 100]) },
  'Catz/Persian': { id: 1003, code: 'PR', females: 50, eyelids: [33, 18], patience: likely([10, 30], [100, 100]) },
  'Catz/Russian_Blue': { id: 1009, code: 'RB', females: 50, eyelids: [36, 3], host: {} },
  'Catz/Siamese': { id: 1004, code: 'SI', females: 50, eyelids: 'plain', gait: DAINTY, host: { lacksScript: true }, patience: likely([50, 60], [80, 100]) },
  'Catz/Tabby': { id: 1006, code: 'TA', females: 50, eyelids: [18, 13], host: {} },
  'Dogz/Bulldog': { id: 1010, code: 'BD', females: 50, eyelids: [32, -8], gait: PROUD, host: {}, patience: likely([50, 70], [100, 100]) },
  'Dogz/Chihuahua': { id: 1011, code: 'CH', females: 50, eyelids: 'plain', host: {}, patience: likely([30, 40]) },
  'Dogz/Dachshund': { id: 1018, code: 'DH', females: 50, eyelids: [19, 0], host: {} },
  'Dogz/Dalmatian': { id: 1015, code: 'DM', females: 50, eyelids: [45, 40] },
  'Dogz/Great_Dane': { id: 1012, code: 'GD', females: 50, eyelids: [33, 18] },
  'Dogz/Labrador': { id: 1019, code: 'LR', females: 50, eyelids: [32, 10] },
  'Dogz/Mutt': { id: 1013, code: 'MT', females: 50, eyelids: 'random', host: {} },
  'Dogz/Pig': { id: 1020, code: 'PG', females: 50, eyelids: [42, 0], odd: true, patience: likely([50, 70], [100, 100]),
    icons: { case: ['CASEICON_PGF', 'CASEICON_PGM'], adpt: ['ADPTICON_PGF', 'ADPTICON_PGM'] } },
  'Dogz/Poodle': { id: 1016, code: 'PD', females: 50, eyelids: [42, 0], gait: DAINTY, patience: likely([50, 60], [80, 100]) },
  'Dogz/Scottie': { id: 1014, code: 'SC', females: 50, eyelids: 'plain' },
  'Dogz/Sheepdog': { id: 1017, code: 'SD', females: 50, eyelids: [45, 40], host: {} },
};
/** How many in a hundred new ones of a breed are female. */
export const femalesIn = (module: string): number => BREEDS[module]!.females;
/** The breed with that number. */
export const breedOfId = (id: number): string | null => Object.keys(BREEDS).find((module) => BREEDS[module]!.id === id) ?? null;

/** The file with the looks of the grown ones of a breed. */
export const looksFile = (module: string): string | null => { const b = BREEDS[module]; return b ? `${module}/LNZ/${b.code}.lnz` : null; };
