// What a pet's body is doing at the moment, one thing at a time (words.ts, State). A state is a function that is told
// when it begins, when it ends, and every frame between. Also the mice's.
import type { Brain } from './brain';

export type BodyState = (b: Brain, begins: boolean, ends: boolean) => void;

export class StateMachine {
  /** The state; while one ends, the one that comes after it. */
  cur = 0;
  next = 0;
  private begins = false;
  private ends = false;

  /** clock: the time in sixtieths of a second. */
  constructor(private readonly dispatch: (begins: boolean, ends: boolean) => void, public clock: () => number = () => 0) {}

  /** Ends the state and begins the other. A state may do that itself, even while it begins: then it ends right there. */
  baseNewState(state: number): void {
    this.begins = false;
    this.ends = true;
    this.next = state;
    this.dispatch(false, true);
    this.ends = false;
    this.cur = state;
    this.begins = true;
    this.dispatch(true, false);
    this.begins = false;
  }

  updateState(): void { this.dispatch(this.begins, this.ends); }
}
