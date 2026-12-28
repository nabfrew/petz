// The Toy Closet and the Clothes Closet: all that is special about them is the closet itself.
import { Closet, preloadCloset, type ClosetName } from '../toys/closet';
import type { Io } from '@/sim/toys/types';
import { Room, type RoomKind, type RoomRun } from './room';

const closetRoom = (name: ClosetName): RoomKind => class ClosetRoom extends Room {
  /** Everything that is in it: taking something out makes it at once. */
  static override preload(io: Io, run: RoomRun): Promise<void> { return preloadCloset(io, run as never, name); }
  override ready(): void {
    const { run } = this, closet = run.area.find((s) => s?.id === 'closet');
    if (closet) run.beh.closet = new Closet(run as never, closet as never, name) as never;
  }
};
export const ToyCloset = closetRoom('Toy_Closet');
export const ClothesCloset = closetRoom('Clothes_Closet');
