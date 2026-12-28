// A pet thinks a movement through before it makes it: its body plays on as if it did, nobody sees or hears it, and then
// all is as it was.
import { Reset } from '../body/script-player';
import type { Brain } from './brain';
import type { Point, Sprite } from './sprites';

/** What of a body goes on by itself or belongs to others: not to be put back. */
const SHARED = ['fd', 'env', 'rng', 'events', 'sprite', 'actions', 'matrix', 'tracked', 'target', 'swing', 'fudge'];

/** A copy that has nothing in common with it any more. Things that are the same in it are the same in the copy. */
function copied<T>(value: T, known = new Map<unknown, unknown>()): T {
  if (value === null || typeof value !== 'object') return value;
  if (known.has(value)) return known.get(value) as T;
  const out: object = Array.isArray(value) ? [] : ArrayBuffer.isView(value) ? (value as unknown as Uint8Array).slice() : Object.create(Object.getPrototypeOf(value));
  known.set(value, out);
  if (!ArrayBuffer.isView(value)) for (const k of Object.keys(value)) (out as Record<string, unknown>)[k] = copied((value as Record<string, unknown>)[k], known);
  return out as T;
}

/** Remembers how the body is. What is returned puts it back; until then nobody takes notice of it. */
function remember({ vm, pet }: Brain): () => void {
  const body = vm as unknown as Record<string, unknown>, own = Object.keys(vm).filter((k) => !SHARED.includes(k));
  const kept = copied(Object.fromEntries(own.map((k) => [k, body[k]]))), others = Object.fromEntries(SHARED.filter((k) => k in vm).map((k) => [k, body[k]]));
  const putFudgersBack = vm.fudge.remember(), rect = [...pet.s.rect] as Sprite['rect'], heard = vm.events.length;
  vm.env.envSaved = 1;
  return () => {
    Object.assign(vm, kept, others);
    putFudgersBack();
    pet.s.rect = rect;
    vm.events.length = Math.min(vm.events.length, heard);
    vm.env.envSaved = 0;
  };
}

/** A movement never takes longer, in frames. */
const LONGEST = 100;

/**
 * Where a ball of the body is once these movements (-1: none) are over, turned that way and with its head straight. With
 * `own`, a ball that is at `at` then: where the other is as soon as they have begun.
 */
function ballAfter(b: Brain, ball: number, moves: readonly number[], turned: number, at: Point, own: number): Point {
  const back = b.saveEnvironment(), { vm } = b, begins = own !== -1;
  b.lookForward();
  vm.nbs.rot = turned;
  vm.nbs.head = [0, 0, 0];
  b.resetStack(begins ? Reset.AtOnce : Reset.AfterAction, 5);
  if (begins) vm.suppress = 1;
  for (const move of moves) if (move !== -1) vm.pushStoredAction(move, -1);
  if (begins) { vm.popScript(); vm.popScript(); } else for (let i = 0; i < LONGEST && !(vm.popScript() & 1); i++);
  let [x, y] = b.getBallPoint(b.sprite, ball);
  if (begins) {
    const [ownX, ownY] = b.getBallPoint(b.sprite, own);
    x += at[0] - ownX;
    y += at[1] - ownY;
  }
  b.restoreEnvironment(back);
  return [x, y];
}


export const METHODS = {
  saveEnvironment() { return remember(this); },
  restoreEnvironment(back: unknown) { (back as () => void)(); },
  getBallPointAfterSimulation(ball: number, move: number, then: number, turned: number, at: Point, own: number) { return ballAfter(this, ball, [move, then], turned, at, own); },
} satisfies Record<string, unknown> & ThisType<Brain>;
