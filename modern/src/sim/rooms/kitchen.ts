// The Kitchen: cupboards and a fridge with toys in them, two windows, a sink with two taps.
import type { Draws } from '@/sim/context';
import { clickMeant, takeClick } from '@/sim/toys/hand';
import { Event } from '@/sim/mind/words';
import type { Io } from '@/sim/toys/types';
import { toysToLoad } from '@/sim/keeping/records';
import { setDirty, setDirtyRect } from '../stage/dirty';
import { isBeat } from './ambience';
import { Room, roomDice, type Fixture, type RoomRun, type RoomSession, type Scenery, type SceneryCode } from './room';
import { clickedOn, freshClick, isUnderHand, keep, partRect, recall } from './scenery';
import { Shelf } from './shelf';
import { roomWindow } from './window';

const SHUT = 0, OPEN = 2;
const CATZ = 0, DOGZ = 1, BOTH = 2;

/** What the game puts into a cupboard: which toy, where, for which game; `once`: not again for a game that comes later. */
interface Supply { readonly toy: string; readonly slot: number; readonly for: readonly number[]; readonly once?: true }
interface CupboardSpec { readonly size: readonly [cols: number, rows: number]; readonly supplies: readonly Supply[] }
const CUPBOARDS: Record<string, CupboardSpec> = {
  // (the fridge)
  A: { size: [3, 3], supplies: [
    { toy: 'Plate of Leftovers', slot: 4, for: [CATZ, DOGZ, BOTH], once: true },
    { toy: 'Milk Bottle', slot: 0, for: [CATZ, BOTH] },
    { toy: 'Cheese', slot: 2, for: [CATZ, BOTH] }] },
  B: { size: [2, 1], supplies: [{ toy: 'Flea Spray Bottle', slot: 0, for: [CATZ, DOGZ, BOTH], once: true }] },
  C: { size: [2, 1], supplies: [] },
  D: { size: [2, 2], supplies: [{ toy: 'Bone', slot: 1, for: [DOGZ, BOTH] }] },
  E: { size: [2, 2], supplies: [{ toy: 'Fish Treat Box', slot: 2, for: [CATZ, BOTH] }, { toy: 'Chicken Treat Box', slot: 1, for: [DOGZ, BOTH] }] },
};
const FRIDGE = 'A';
/** The first number a cupboard is saved under; the others follow. */
const FIRST_ID = 5000;
const nameOf = (letter: string, id: number): string => `Kitchen_Cabinet ${letter} ${id}`;

class Cupboard extends Shelf {
  private readonly letter: string;
  private readonly dice: Draws;

  constructor(run: RoomRun, p: Fixture) {
    const letter = p.id.at(-1)!, openness = recall(run, p, 'Openness', run.st.flags[`${p.id}Open`] ? OPEN : SHUT);
    super(run, p, ...CUPBOARDS[letter]!.size, partRect(p, 'ToyzA'), openness);
    this.letter = letter;
    this.dice = roomDice(run, p.id);
    this.showOpenness();
    this.load(nameOf(letter, p.sid as number));
    this.dropSound = letter === FRIDGE;                    // (not for what it is filled with)
  }

  get isOpen(): boolean { return this.openness === OPEN; }
  private showOpenness(): void { this.run.st.flags[`${this.s.id}Open`] = this.isOpen; }

  protected override fill(product: number, again: boolean): void {
    for (const s of CUPBOARDS[this.letter]!.supplies) if (s.for.includes(product) && !(s.once && again)) this.put(s.toy, s.slot);
    this.fixRects(this.run, this.s, true);
  }

  /** Shut, it is part of the background. */
  override drawOps(): unknown[] {
    const p = this.s;
    return this.isOpen ? [['frame', p.strip, p.frame, p.rect.slice(0, 2)], ...super.drawOps()] : [];
  }
  saveProp(ob: RoomSession, p: Fixture): void { keep(ob, p, 'Openness', this.openness); }

  /** The toys in it first; then its door. */
  override click(run: RoomRun, p: Fixture): void {
    super.click(run, p);
    if (!clickedOn(run, partRect(p, this.isOpen ? 'ShutA' : 'OpenA'))) return;
    this.openness = this.isOpen ? SHUT : OPEN;
    run.sound(p, this.isOpen ? this.dice.int(4) : 4 + this.dice.int(3), 0, 100, 0, 0);
    run.event(p, 'petEvent', this.isOpen ? Event.propOn : Event.propOff);
    setDirty(p);
    clickMeant(run as never);
    this.showOpenness();
  }
}

// ---------------------------------------------------------------- the sink

const Water = { on: 0, runs: 1, off: 2, drips: 4 } as const;
const TAPS = [{ knob: 'KnobA', flag: 'sinkWarmPour', saved: 'WarmPour' }, { knob: 'KnobB', flag: 'sinkColdPour', saved: 'ColdPour' }] as const;
const NEVER = -1;

class Sink implements SceneryCode {
  /** Warm and cold. */
  private readonly taps: [boolean, boolean];
  private runs = false;
  /** Its last pictures have been shown since the water stopped; from then on it drips now and then. */
  private isShut = true;
  /** When its steady sound begins, whether that is heard, when the next drop falls into the sink, and in how many frames there is one. */
  private steady = 0;
  private sounds = false;
  private drop = 0;
  private nextDrop: number;
  private readonly dice: Draws;

  constructor(run: RoomRun, p: Fixture) {
    const { flags } = run.st;
    this.dice = roomDice(run, 'sink');
    this.taps = TAPS.map(({ flag, saved }) => flags[flag] = recall(run, p, saved, !!flags[flag])) as [boolean, boolean];
    this.nextDrop = this.untilDrop();
    p.player.pushGroup('SinkA');
    flags.sinkPastSinkA = false;
  }
  private untilDrop(): number { return 140 + this.dice.int(70); }

  saveProp(ob: RoomSession, p: Fixture): void { TAPS.forEach(({ saved }, i) => keep(ob, p, saved, this.taps[i])); }
  getActive(): boolean { return this.runs; }

  update(run: RoomRun, p: Fixture): void {
    const { player } = p, now = run.tick, isOn = this.taps.includes(true);
    if (this.runs && !isOn) {
      this.runs = this.isShut = false;
      if (this.sounds) { run.event(p, 'sound_stop', Water.runs); this.sounds = false; }
      run.event(p, 'petEvent', Event.propOff);
    } else if (this.runs) {
      if (this.steady < now && this.steady !== NEVER) {
        this.steady = NEVER;
        run.sound(p, Water.runs, 1, 100, 0, 0);
        this.sounds = true;
      }
    } else if (isOn) {
      this.runs = true;
      player.pushGroup('PourA');
      this.steady = now + 2;
      run.event(p, 'petEvent', Event.propOn);
    }
    if (this.drop === now) run.sound(p, Water.drips + this.dice.int(2), 0, 100, 0, 0);
    if (player.empty()) {
      if (this.runs) player.pushGroup('PourB');
      else if (!this.isShut) {
        this.isShut = true;
        player.pushGroup('PourC');
        player.pushGroup('DripA');
        this.drop = now + 12;
      } else if (this.nextDrop > 0) this.nextDrop--;
      else {
        this.nextDrop = this.untilDrop();
        player.pushGroup('DripA');
        this.drop = now + 10;
      }
    }
    run.updateFilmstripAndRect(p);
    run.st.flags.sinkPastSinkA = p.frame > p.strip.commentIndex('SinkA');
  }

  click(run: RoomRun, p: Fixture): void {
    if (!freshClick(run)) return;
    TAPS.forEach(({ knob, flag }, i) => {
      if (!isUnderHand(run, partRect(p, knob))) return;
      takeClick(run as never, p);
      this.taps[i] = !this.taps[i];
      run.sound(p, this.taps[i] ? Water.on : Water.off + this.dice.int(2), 0, 100, 0, 0);
      setDirtyRect(p, partRect(p, knob));
      clickMeant(run as never);
      run.st.flags[flag] = this.taps[i];
    });
  }
}

// ---------------------------------------------------------------- the fridge

const Hum = { starts: 240, goesOn: 241, stops: 242 } as const;
const FROM_LEFT = -40;

/** It hums now and then; more often when it stands open. */
class FridgeHum {
  private hums: boolean;
  private since = -9000;
  private steady = 0;
  private sounds = false;
  constructor(private readonly run: RoomRun, private readonly dice: Draws) { this.hums = dice.percent(5); }

  beat(isOpen: boolean): void {
    const { run, dice } = this, now = run.tick;
    if (!this.hums) {
      this.hums = dice.percent(isOpen ? 25 : 2) && now > this.since + (isOpen ? 350 : 2520);
      if (!this.hums) return;
      this.steady = now + 35;
      this.since = now;
      run.sound(null, Hum.starts, 0, 100, FROM_LEFT, 0);
      return;
    }
    this.hums = dice.percent(95) || now < this.since + 140;
    if (this.steady < now && this.steady !== NEVER) {
      this.steady = NEVER;
      run.sound(null, Hum.goesOn, 1, 100, FROM_LEFT, 0);
      this.sounds = true;
    }
    if (this.hums) return;
    run.sound(null, Hum.stops, 0, 100, FROM_LEFT, 0);
    if (this.sounds) { run.event(null, 'sound_stop', Hum.goesOn); this.sounds = false; }
  }
}

export class Kitchen extends Room {
  static override readonly scenery: Record<string, Scenery> = {
    ...Object.fromEntries(Object.keys(CUPBOARDS).map((letter) => [`cabinet${letter}`, Cupboard])),
    // the first keeps the name that the game gives them all
    windowA: roomWindow(0), windowB: roomWindow(0, 'Kitchen B'), sink: Sink,
  };
  static override readonly toys = Object.values(CUPBOARDS).flatMap(({ supplies }) => supplies.map((s) => s.toy));
  static override async preload(io: Io, run: RoomRun): Promise<void> {
    for (const [i, letter] of Object.keys(CUPBOARDS).entries()) {
      for (const toy of toysToLoad(run.session.reg, nameOf(letter, FIRST_ID + i))) await run.loadToy(io, toy);
    }
  }
  private hum!: FridgeHum;
  override ready(): void { this.hum = new FridgeHum(this.run, this.dice('fridge')); }
  override frame(): void { if (isBeat(this.run)) this.hum.beat((this.run.beh.cabinetA as unknown as Cupboard | undefined)?.isOpen ?? false); }
}
