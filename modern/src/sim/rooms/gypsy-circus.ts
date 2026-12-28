// The Gypsy Circus: the shelves of a wagon, a visitor, and in half of the sessions a machine that blows up
// balloons, in the others instruments to play on.
import { isOn } from '@/core/fixes';
import { fixesOf, type Draws } from '@/sim/context';
import { clickMeant, takeClick } from '@/sim/toys/hand';
import type { Io, Registry, ToySprite } from '@/sim/toys/types';
import { toysToLoad } from '@/sim/keeping/records';
import { hear, isBeat } from './ambience';
import { Room, roomDice, type Fixture, type RoomRun, type Scenery, type SceneryCode } from './room';
import { clickedOn } from './scenery';
import { Shelf } from './shelf';
import { Visitors, type Visitor } from './visitors';

// ---------------------------------------------------------------- the band

/** A picture to click on: it plays, with a sound. */
class Player implements SceneryCode {
  private readonly dice: Draws;
  private readonly group: string;
  /** After how many frames it is heard (-1: it cannot be clicked on), and how many sounds it has. */
  private readonly delay: number;
  private readonly sounds: number;
  private wait = 0;

  constructor(run: RoomRun, p: Fixture) {
    const { args = [-1, 0], frame } = run.sc.sprites.find((s) => s.id === p.id)!;
    this.dice = roomDice(run, p.id);
    this.group = frame.group;
    [this.delay, this.sounds] = args as [number, number];
    p.player.shown = true;
  }
  update(run: RoomRun, p: Fixture): void {
    run.updateFilmstripAndRect(p);
    if (this.wait > 0 && --this.wait === 0) run.sound(p, this.dice.int(this.sounds), 0, 100, 0, 0);
  }
  click(run: RoomRun, p: Fixture): void {
    if (this.delay < 0 || !clickedOn(run, p.rect)) return;
    takeClick(run as never, p);
    clickMeant(run as never);
    if (!p.player.empty()) return;
    p.player.pushGroup(this.group);
    this.wait = this.delay;
  }
}

// ---------------------------------------------------------------- the balloon machine

class Dial implements SceneryCode {
  constructor(_run: RoomRun, p: Fixture) { p.player.shown = true; }
  update(run: RoomRun, p: Fixture): void { run.updateFilmstripAndRect(p); }
}

const BALLOONS = ['Red Balloon', 'Green Balloon', 'Blue Balloon'];
interface Balloon { attachToMachineAt(run: RoomRun, t: ToySprite, x: number, y: number, machine: string): void; doInflate(run: RoomRun, t: ToySprite): void }
const NEXT_BALLOON = 14;
/** How far a stroke of the pump turns each dial. */
const DIALS = { dial1: 1, dial2: 3 };

class Pump implements SceneryCode {
  private readonly dice: Draws;
  private balloon: ToySprite | null = null;
  private wait = NEXT_BALLOON;
  constructor(run: RoomRun, p: Fixture) { this.dice = roomDice(run, 'balloons'); p.player.shown = true; }

  private codeOf(run: RoomRun, balloon: ToySprite): Balloon { return run.beh[balloon.id] as unknown as Balloon; }

  update(run: RoomRun, p: Fixture): void {
    if (this.balloon === null && --this.wait <= 0) {
      const balloon = this.balloon = run.dllNew(BALLOONS[this.dice.int(3)]!);
      run.initToy(balloon, true);
      run.moveToArea(balloon);
      this.codeOf(run, balloon).attachToMachineAt(run, balloon, 413, 152, p.id);
    }
    run.updateFilmstripAndRect(p);
  }
  /** (The balloon calls it when it flies off or bursts.) */
  balloonReleased(): void { this.balloon = null; this.wait = NEXT_BALLOON; }

  click(run: RoomRun, p: Fixture): void {
    if (!clickedOn(run, p.rect)) return;
    takeClick(run as never, p);
    clickMeant(run as never);
    p.player.pushGroup('Pump');
    for (const [dial, turns] of Object.entries(DIALS)) for (let i = 0; i < turns; i++) run.props[dial]?.player.pushGroup('Turn');
    if (this.balloon) this.codeOf(run, this.balloon).doInflate(run, this.balloon);
  }
}

// ---------------------------------------------------------------- the wagon

const ON_THE_SHELVES: readonly (readonly [toy: string, slot: number])[] = [
  ['Gold Hoop', 2], ['Short Stool', 5], ['Red And Yellow Circus Ball', 6], ['Confetti Ball', 3], ['Confetti Ball', 4],
];
const SHELVES = 'Circus_Shelves A';
/** The original adds a number that is free just then: another one after an adoption, and so new shelves (OB-178). */
const FIRST_ID = 3000, IDS = 64;
const numbered = Array.from({ length: IDS }, (_, i) => `${SHELVES} ${FIRST_ID + i}`);

/** What the shelves are saved as. Games saved before have only numbered ones: the one that would be next counts, else any. */
function shelvesName(run: RoomRun, id: number): string {
  if (!isOn(fixesOf(run), 'OB-178')) return `${SHELVES} ${id}`;
  const { reg } = run.session, isThere = (name: string): boolean => reg.get(`Host ${name}'s OnceOnly`, -1) !== -1;
  if (isThere(SHELVES)) return SHELVES;
  const old = [`${SHELVES} ${id}`, ...numbered].find(isThere);
  if (old) for (const what of ['OnceOnly', 'ListSize', 'AlpoInfo']) move(reg, `Host ${old}'s ${what}`, `Host ${SHELVES}'s ${what}`);
  return SHELVES;
}
function move(reg: Registry, from: string, to: string): void {
  const value = reg.get<unknown>(from, null);
  if (value === null) return;
  reg.set(to, value);
  reg.delete(from);
}

class WagonShelves extends Shelf {
  constructor(run: RoomRun, p: Fixture) {
    super(run, p, 4, 2, p.rect, 2);
    this.load(shelvesName(run, p.sid as number));
  }
  protected override fill(_product: number, again: boolean): void { if (!again) for (const [toy, slot] of ON_THE_SHELVES) this.put(toy, slot); }
}

// ---------------------------------------------------------------- the room

const GIFTS = ['Striped Circus Ball', 'Red And Yellow Circus Ball'];
const ARTISTS: readonly [Visitor, Visitor] = [
  ['Dogz/Dachshund', 'dh-circhost.lnz', 'BEvent_Dog_Dh_circhost.txt', 'Circus DogHostInfo Key', 1],
  ['Catz/Russian_Blue', 'rb-circhost.lnz', 'BEvent_Cat_Rb_circhost.txt', 'Circus CatHostInfo Key', 1],
];
const MACHINE: Record<string, Scenery> = { balloonMachine: Player, dial1: Dial, dial2: Dial, pumpHandle: Pump };
const BAND: Record<string, Scenery> = { band: Player, bell: Player, cymbal: Player, drum: Player, horns: Player, snareDrum: Player, tuba: Player, xylophone: Player };

export class GypsyCircus extends Room {
  static override readonly scenery = { ...MACHINE, ...BAND };
  static override readonly later = Object.keys(this.scenery);
  static override readonly toys = [...BALLOONS, ...GIFTS, ...ON_THE_SHELVES.map(([toy]) => toy)];
  static override readonly visitors = ARTISTS;
  static override async preload(io: Io, run: RoomRun): Promise<void> {
    for (const name of [SHELVES, ...numbered]) for (const toy of toysToLoad(run.session.reg, name)) await run.loadToy(io, toy);
  }
  private guests!: Visitors;
  override ready(): void {
    this.guests = new Visitors(this.run, this.dice('visitors'), { dog: ARTISTS[0], cat: ARTISTS[1], passesThrough: 30, gift: { percent: 20, toys: GIFTS } });
  }

  /** The shelves every time; what there is to do once, by the first visit. */
  override furnish(): void {
    const { run } = this, { choices } = run.st, dice = this.dice('attraction'), wagon = run.props.wagonShelves!;
    run.beh[wagon.id] = new WagonShelves(run, wagon) as never;
    if (run.visits > 1) return;
    choices.circusAttraction = dice.percent(50) ? 'band' : 'balloonMachine';
    if (choices.circusAttraction === 'band') { const x = dice.int(200) + 220; choices.bandOrigin = [x, dice.int(50) + 550]; }
    run.makeTemp(GypsyCircus.later);
    run.makeProps(GypsyCircus.later);
  }
  override leave(): void { this.guests.leave(); }
  override frame(): void {
    if (!isBeat(this.run)) return;
    this.guests.beat();
    const dice = this.dice('sounds');
    if (dice.percent(1)) hear(this.run, dice, [240, 16]);
  }
}
