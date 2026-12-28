// What the Playscene Editor (scene-editor.ts) leads through, and what it is working on.
import type { Kind } from '@/sim/files/scene-drawing';
import type { ScenePlan } from '@/sim/files/scene-file';

/** What the player is making. It stays when the page is closed, until he saves it or begins another. */
export interface Draft { plan: ScenePlan; name: string; /** As it was last kept, in the game or as a file. */ kept: ScenePlan | null; step: StepName }

/** The lines that a step is about: 'horizon', or a list of the plan's. */
export type Lines = 'horizon' | 'ledges' | 'mouseHoles' | 'grounds' | 'above' | 'passers' | 'switches';
/** In the order and with the names of the original's pages. */
const ALL = [
  { name: 'picture', title: 'Import Bitmap' }, { name: 'horizon', title: 'Define Horizon', lines: 'horizon', kind: 'line' }, { name: 'ledges', title: 'Define Ledges', lines: 'ledges', kind: 'box' },
  { name: 'ground', title: 'Describe Your Playscene' }, { name: 'below', title: 'Describe Areas Below Horizon', lines: 'grounds', kind: 'free' }, { name: 'above', title: 'Describe Areas Above Horizon', lines: 'above', kind: 'free' },
  { name: 'sprites', title: 'Animated Sprite', lines: 'passers', kind: 'path' }, { name: 'interactions', title: 'Define Interactions', lines: 'switches', kind: 'free' },
  { name: 'sounds', title: 'Background Sounds' }, { name: 'holes', title: 'Mousehole', lines: 'mouseHoles', kind: 'box' }, { name: 'icon', title: 'Import Icon' }, { name: 'about', title: 'Write About Your Playscene' }, { name: 'save', title: 'Save Your Playscene' },
] as const;
export type StepName = (typeof ALL)[number]['name'];
export const STEPS: readonly { readonly name: StepName; readonly title: string; readonly lines?: Lines; readonly kind?: Kind }[] = ALL;
export const STEP_NAMES: readonly StepName[] = ALL.map((s) => s.name);
