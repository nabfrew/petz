// How a pet is drawn, with all that this takes loaded. (Mice are drawn by one too, but fill it in themselves: mice/files.ts.)
import { BallzBody } from '../body/ballz-body';
import { OWN_DESCRIPTIONS } from '../family/kit-names';
import type { Looks } from '../looks/looks';
import { BodyDrawer, type ArtIo, type CreateOptions } from './drawer';

export class PetDrawer extends BodyDrawer {
  static create(io: ArtIo, lnzPath: string, options: CreateOptions = {}): Promise<PetDrawer> { return new PetDrawer().load(io, lnzPath, OWN_DESCRIPTIONS, options); }
  protected bodyOf(movements: ArrayBuffer, looks: Looks): BallzBody { return new BallzBody(movements, looks); }
  protected another(): this { return new PetDrawer() as this; }
}
