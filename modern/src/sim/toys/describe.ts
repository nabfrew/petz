// How a toy that is data is written down, and made into the class that the scene asks for.
import type { Nature } from './nature';
import type { OwnSounds } from './sounds';
import type { Toy } from './toy';
import type { ToyRun, ToySprite } from './types';

export type ToyClass = { new (run: ToyRun, t: ToySprite): Toy };
/** What the scene asks a toy's file for: the class of the toy, and those of the things that come with it. */
export interface ToyModule { readonly T: ToyClass; readonly CLASSES?: Readonly<Record<number, ToyClass>> }

export interface Description {
  readonly nature: Nature;
  readonly sounds?: OwnSounds;
  /** Fields of its class that are different for it: the cursor's hand, the opening of a box, the body. */
  readonly fields?: object;
  /** Of a food bowl: how many levels it has. */
  readonly servings?: number;
}

export function classOf<K extends ToyClass>(Base: K, { nature, sounds, fields, servings }: Description): K {
  const Told = class extends (Base as ToyClass) {} as K;
  Object.assign(Told, fields);
  Object.assign(Told.prototype as object, { nature, ...(sounds && { sounds }), ...(servings !== undefined && { servings }) });
  return Told;
}
export const toy = (Base: ToyClass, description: Description): ToyModule => ({ T: classOf(Base, description) });
