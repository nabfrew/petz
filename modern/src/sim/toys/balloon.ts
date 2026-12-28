// The circus's balloons: the machine there blows them up (sim/rooms calls the methods
// with the faithful version's names). One that is taken off it floats down; blown up too far it bursts.
import type { Thing } from '@/sim/mind/sprites';
import { Event, Stuff } from '@/sim/mind/words';
import { classOf, type ToyModule } from './describe';
import { half } from './geometry';
import { setHoldPoint } from './handled';
import { Color } from './nature';
import { Sound, diceOf, playSoundIndex, type OwnSounds } from './sounds';
import { stateOf } from './state';
import { GrabToy } from './toy';
import type { ToyRun, ToySprite } from './types';

/** What the machine hears of its balloon. */
const News = { burst: 2, taken: 3, gone: 4 };
interface Machine { balloonReleased(run: ToyRun, machine: unknown, balloon: ToySprite, news: number): void }

/** Squeaks when it is touched. */
const SQUEAKS = [3, 5] as const;

class Balloon extends GrabToy {
  static override GRAB_CURS = 5;
  static override HOLD_MAGIC = [128, 172];
  private state: 'limp' | 'fills' | 'full' | 'floats' | 'burst' | 'landed' = 'limp';
  /** The machine it is on. */
  private machine: string | null = null;

  constructor(run: ToyRun, t: ToySprite) {
    super(run, t);
    stateOf(t).grabbable = false;
  }
  private tell(run: ToyRun, t: ToySprite, news: number): void {
    const machine = this.machine === null ? null : run.beh[this.machine] as unknown as Machine | null;
    machine?.balloonReleased(run, run.props[this.machine!], t, news);
  }

  /** Falling it is quiet. */
  override foley(run: ToyRun, t: ToySprite, kind: number, stuff: number): void { if (kind !== Sound.hits) super.foley(run, t, kind, stuff); }
  override setUsed(run: ToyRun, t: ToySprite, who: Thing = null): void {
    super.setUsed(run, t, who);
    playSoundIndex(run, t, diceOf(run, t, 'sounds').range(...SQUEAKS));
  }

  private isUp(run: ToyRun, { rect: [left, , right, bottom] }: ToySprite): boolean { return bottom < run.surface!.lowestHorizon(left, right); }
  override update(run: ToyRun, t: ToySprite): void {
    super.update(run, t);
    const film = t.player;
    if (!film?.empty()) return;
    if (this.state === 'fills') { this.state = 'full'; stateOf(t).grabbable = true; } else if (this.state === 'floats') {
      if (this.isUp(run, t)) film.pushGroup('FloatA');
      else { film.pushGroup('DroppedA'); film.pushGroup('RestingA'); this.state = 'landed'; }
    } else if (this.state === 'burst') this.setShouldIBeDeleted(run, t);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite, group: string | null): void {
    if (this.state === 'full' && this.machine !== null) {
      stateOf(t).physical = true;
      this.tell(run, t, News.taken);
      this.machine = null;
      group = 'GrabbedB';
    }
    super.runClicksGrabbed(run, t, group);
  }
  override runClicksDropped(run: ToyRun, t: ToySprite, dropped: string | null, resting: string | null): void {
    if (!this.isUp(run, t)) { super.runClicksDropped(run, t, dropped, resting); return; }
    t.player!.reset(false);
    t.player!.pushGroup('FloatA');
    this.state = 'floats';
  }

  // ---------------------------------------------------------------- what the machine calls

  attachToMachineAt(run: ToyRun, t: ToySprite, x: number, y: number, machine: string): void {
    this.machine = machine;
    // it burst there: the machine waits for the next one
    (t.dlinks ??= []).push(() => this.tell(run, t, News.gone));
    this.state = 'limp';
    stateOf(t).physical = false;
    t.player!.reset(false);
    t.player!.pushGroup('RestingB');
    setHoldPoint(run, t, x, y);
  }
  doInflate(run: ToyRun, t: ToySprite): void {
    if (this.state === 'limp') {
      t.player!.pushGroup('InflateA');
      this.state = 'fills';
      this.foley(run, t, Sound.inflates, -1);
    } else if (this.state === 'full') {
      this.state = 'burst';
      this.tell(run, t, News.burst);
      t.player!.pushGroup('BurstA');
      this.foley(run, t, Sound.bursts, -1);
      run.event(t, 'petEvent', Event.loudNoise);
    }
  }
  machineDetached(_run: ToyRun, t: ToySprite): void { this.machine = null; stateOf(t).physical = true; }
}

/** The blue one's string is on the right of it: only the left half can be taken. */
class BlueBalloon extends Balloon {
  static override HOLD_MAGIC = [64, 164];
  override fixRects(_run: ToyRun, t: ToySprite): void {
    const [left, top, right, bottom] = t.rect;
    stateOf(t).grabRect = [left, top, half(left, right), bottom];
  }
}

const BALLOON = 60;
const sounds: OwnSounds = { pickedUp: { own: SQUEAKS }, inflates: { own: [0, 2] }, bursts: { own: 6 } };
const balloon = (color: number, Base = Balloon): ToyModule => ({ T: classOf(Base, { sounds, nature: { kind: BALLOON, color, stuff: Stuff.plastic, fall: [3, 5], size: 100, weight: [40, 50],
  roughness: [28, 32] } }) });
export const BALLOONS: Record<string, ToyModule> = { 'Blue Balloon': balloon(Color.blue, BlueBalloon), 'Green Balloon': balloon(Color.green), 'Red Balloon': balloon(Color.red) };
