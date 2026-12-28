// A fudger moves one number of a body, such as the turn of its head, from where it is to where it is
// wanted, gathering speed and braking in time. Each step it gets the number as the movement has it
// and gives back the one to use.
import { normAngle } from '../math/petmath';
import { wholeSoFar, wholeStep } from './rounding';

/**
 * What its number is: a size; an angle, which goes the shorter way round; or an angle that must not (a
 * head cannot turn through the back).
 */
export type FudgerKind = 'size' | 'angle' | 'neck';

/** idle: the number passes through. aim: to the target. drift: a bit further each step. align: a fixed distance in a fixed number of steps. */
export type FudgerState = 'idle' | 'aim' | 'drift' | 'align' | 'decay' | 'swing';

const RADIANS = Math.PI / 128;
/** How fast a swing's weight falls, and how much of its speed it loses each step. */
const SWING_FALL = 10, SWING_LOSS = 0.2, SHORTEST_SWING = 5;

/** The way from one angle to another, the shorter way round. */
export function minDiffAngle(from: number, to: number): number {
  const d = (((to - from) % 256) + 256) % 256;
  return d > 128 ? d - 256 : d;
}

/** Everything in here is copied when a pet thinks a movement through (goalexec.js, align.ts): plain fields only. */
export class Fudger {
  state: FudgerState = 'idle';
  target = 0;
  value = 0;
  /** The next step goes to the target at once. */
  jump = false;
  /** 1: does not aim, the number passes through (but its limits still hold). The faithful version's modules set it. */
  aimOff = 0;
  low = -Infinity;
  high = Infinity;

  /** Speed, in steps of the number per step of the game; how fast it may get, how much it gains, what it keeps. */
  speed = 0;
  topSpeed = 0;
  gain = 1;
  friction = 0;
  /** Over how many steps it gathers its top speed, and how many it overshoots its braking by. */
  private steps = 0;
  private brakeSteps = 0;
  private usual = { topSpeed: 0, gain: 1, friction: 0 };

  private driftBy = 0;
  private alignTo: number | null = null;
  private align = { step: 0, moved: 0, left: 0 };
  private decayBy = 0;
  private swing = { length: 0, speed: 0, lastTarget: 0 };

  /** `rest`: what it goes back to when it is reset; null: it then does nothing. */
  constructor(private readonly kind: FudgerKind = 'size', readonly rest: number | null = null) {}

  copy(): Fudger { return Object.assign(new Fudger(), this, { align: { ...this.align }, swing: { ...this.swing } }); }

  private wrap(v: number): number { return this.kind === 'size' ? v : normAngle(v); }

  setLowerLim(v: number): void { this.low = v; }
  setUpperLim(v: number): void { this.high = v; }

  /** To `v` at the next step, and then no further. */
  setFudgerNow(v: number): void {
    this.state = 'idle';
    this.jump = true;
    this.target = this.value = v;
  }

  setAimTarget(v: number): void {
    this.state = 'aim';
    this.target = this.wrap(v);
  }

  /** Back to its usual speed and to rest. */
  reset(): void {
    Object.assign(this, this.usual);
    if (this.rest === null) this.state = 'idle'; else this.setAimTarget(this.rest);
  }

  /** The top speed, in hundredths. */
  setAimRate(rate: number): void {
    this.topSpeed = rate * 0.01;
    this.gain = Math.max(1, this.topSpeed / this.steps);
  }

  /** The speeds it has after a reset too. `friction`: what it keeps of its speed each step, in percent. */
  setDefaultAimRate(rate: number, steps: number, friction: number, brakeSteps: number): void {
    this.steps = steps;
    this.friction = friction * 0.01;
    this.brakeSteps = brakeSteps;
    this.setAimRate(rate);
    this.usual = { topSpeed: this.topSpeed, gain: this.gain, friction: this.friction };
  }

  setDriftTarget(by: number): void {
    this.state = 'drift';
    this.driftBy = by;
  }

  /** Where the next alignOverStepsGo is to take it. */
  setupAlign(to: number): void { this.alignTo = to; }

  /**
   * To where setupAlign said within n steps, evenly. Only an angle gets there: the other kinds go as far
   * the wrong way (OB-01), but the game only ever aligns angles.
   */
  alignOverStepsGo(n: number): void {
    if (this.alignTo === null) return;
    const way = this.kind === 'angle' ? minDiffAngle(this.value, this.alignTo) : this.value - this.alignTo;
    this.align = { step: way / n, moved: 0, left: n };
    this.alignTo = null;
    this.state = 'align';
  }

  /** Off at `speed`, `by` slower each step, on top of what it drifts. */
  decayToTarget(speed: number, by: number): void {
    this.state = 'decay';
    this.decayBy = by;
    this.speed = speed;
  }

  /** Hangs from something that is at `target`, on a string of that length. */
  setSwingTarget(target: number, length: number): void {
    const starts = this.state !== 'swing';
    this.swing.lastTarget = starts ? target : this.target;
    if (starts) this.swing.speed = 0;
    this.swing.length = Math.max(SHORTEST_SWING, length);
    this.target = target;
    this.state = 'swing';
  }

  /** One step: the number as the movement has it -> the number to use. */
  feed(input: number): number {
    this.value = input;
    if (this.jump) {
      this.jump = false;
      this.value = this.target;
    } else {
      switch (this.state) {
        case 'idle': return input;
        case 'aim': if (!this.aimOff) this.stepAim(input); break;
        case 'drift': this.value = this.wrap(input + this.driftBy); break;
        case 'align': this.stepAlign(input); break;
        case 'decay': this.stepDecay(input); break;
        case 'swing': this.stepSwing(input); break;
      }
    }
    return this.value = Math.min(Math.max(this.value, this.low), this.high);
  }

  private stepAim(input: number): void {
    const { target, speed, gain } = this;
    if (Math.abs(speed) <= gain && input + speed - gain <= target && target <= input + gain + speed) {
      this.value = target;
      this.speed = 0;
    } else {
      const stop = input + this.brakingWay();
      const faster = input > target ? stop > target : input < target && stop < target;
      const way = this.kind === 'angle' ? minDiffAngle(input, target) : target - input;
      const v = faster ? speed + (way > 0 ? gain : -gain) : speed - (speed > 0 ? gain : -gain);
      this.speed = Math.min(Math.max(v, -this.topSpeed), this.topSpeed);
      this.value = wholeStep(input + this.speed);
    }
    this.speed *= this.friction;
    this.value = this.wrap(this.value);
    if (this.value <= this.low || this.value >= this.high) this.speed = 0;
  }

  /** How far it would still go if it began to brake now. */
  private brakingWay(): number {
    const forward = this.speed > 0;
    let way = 0;
    for (let v = this.speed; v !== 0 && v > 0 === forward; v += forward ? -this.gain : this.gain) way += v;
    return way / (this.brakeSteps + 1);
  }

  private stepAlign(input: number): void {
    const { align } = this, before = wholeSoFar(align.moved);
    align.moved += align.step;
    this.value = this.wrap(input + wholeSoFar(align.moved) - before);
    if (--align.left <= 0) this.state = 'idle';
  }

  private stepDecay(input: number): void {
    const forward = this.speed > 0;
    this.value = this.driftBy + this.wrap(wholeStep(input + this.speed));
    this.speed += forward ? -this.decayBy : this.decayBy;
    if (this.speed > 0 !== forward) this.state = 'idle';
  }

  /** A pendulum. When what it hangs from has moved, the weight at first stays where it was. */
  private stepSwing(input: number): void {
    const { swing, target } = this, moved = target - swing.lastTarget;
    let angle = input * RADIANS;
    if (moved !== 0) angle = Math.atan2(Math.sin(angle) * swing.length + moved, Math.cos(angle) * swing.length);
    const change = -Math.sin(angle) * SWING_FALL / swing.length - SWING_LOSS * swing.speed;
    this.value = wholeStep((angle + change / 2 + swing.speed) / RADIANS);
    swing.speed += change;
  }
}
