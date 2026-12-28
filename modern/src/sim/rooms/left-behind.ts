// What a room puts there when somebody comes, and takes away again when they go.
import type { Point, Rect } from '@/sim/mind/sprites';
import type { Draws } from '@/sim/context';
import type { ToySprite } from '@/sim/toys/types';
import type { RoomRun } from './room';

/** A toy that the room remembers, for as long as there is one. */
export class RoomToy {
  toy: ToySprite | null = null;
  constructor(private readonly run: RoomRun) {}
  set(toy: ToySprite): void {
    this.toy = toy;
    ((toy as { dlinks?: (() => void)[] }).dlinks ??= []).push(() => { if (this.toy === toy) this.toy = null; });
  }
  /** The toy, when it lies in the room: not in the case or in something else. */
  get here(): ToySprite | null { return this.toy !== null && this.run.inArea(this.toy) ? this.toy : null; }
  /** It goes with this frame, if it is still here. */
  takeAway(): void {
    const { here, run } = this;
    if (here === null) return;
    run.beh[here.id]!.setShouldIBeDeleted(run, here);
    this.toy = null;
  }
}

/** Where a room strews things: the front of the ground, with a margin. */
export function strewn(run: RoomRun): Rect {
  const [left, , right, bottom] = run.playpen as Rect, horizon = run.surface!.horizonAt(Math.trunc((left + right) / 2));
  return [left + 50, Math.max(bottom - 250, horizon) + 50, right - 50, bottom - 50];
}
export function somewhereIn(dice: Draws, [left, top, right, bottom]: Rect): Point {
  const x = left + dice.int(right - left);
  return [x, top + dice.int(bottom - top)];
}
export function strewToy(run: RoomRun, dice: Draws, name: string): ToySprite {
  const toy = run.makeToy(name);
  run.placeToy(toy, ...somewhereIn(dice, strewn(run)));
  return toy;
}
