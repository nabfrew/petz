// Arabia and the South Sea island: visitors, sounds, and on the island what the sea has left and pirates have buried.
import { isOn } from '@/core/fixes';
import { fixesOf, type Draws } from '@/sim/context';
import { partOf } from '@/sim/draw/region';
import { AdjMatch, M_ALL, T_EQ, attributeOf, type Rect } from '@/sim/mind/sprites';
import { Attr, Kind } from '@/sim/mind/words';
import { contains, overlap } from '@/sim/toys/geometry';
import { moveTo } from '@/sim/toys/moving';
import type { ToySprite } from '@/sim/toys/types';
import { makeHoleHere } from '../toys/dug';
import { hearOneOf, isBeat, type Rarity } from './ambience';
import { RoomToy, somewhereIn, strewn } from './left-behind';
import { Room, roomDice, type Fixture, type RoomRun, type SceneryCode } from './room';
import { showFrom } from './scenery';
import { Visitors, type Visitor } from './visitors';

/** In a quarter of the half seconds one of these may be heard. */
function maybeHear(run: RoomRun, dice: Draws, rarities: readonly Rarity[]): void { if (dice.percent(25)) hearOneOf(run, dice, rarities); }

const ARABIAN: readonly [Visitor, Visitor] = [
  ['Dogz/Mutt', 'mt-arabhost.lnz', 'BEvent_Dog_Mt_arabhost.txt', 'Arabia DogHostInfo Key', 0],
  ['Catz/Siamese', 'si-arabhost.lnz', 'BEvent_Cat_Si_arabhost.txt', 'Arabia CatHostInfo Key', 1],
];
const GEMS = ['Ruby', 'Diamond', 'Emerald', 'Sapphire'];
const ARABIAN_GIFTS = [...GEMS, 'ScarabA', 'ScarabB'];
const ARABIAN_SOUNDS: readonly Rarity[] = [
  { chances: [8], sounds: [247, 3] },
  { chances: [6, 10], sounds: [261, 4], from: 'anywhere' },
  { chances: [6, 1], sounds: [250, 3], from: 'anywhere' },
  { chances: [6, 10], sounds: [253, 5], from: 'anywhere' },
  { chances: [6, 10], sounds: [258, 2], from: 'anywhere' },
  { chances: [6, 1], sounds: [260, 2], from: 'anywhere' },
];

export class Arabia extends Room {
  static override readonly toys = ARABIAN_GIFTS;
  static override readonly visitors = ARABIAN;
  private guests!: Visitors;
  override ready(): void {
    this.guests = new Visitors(this.run, this.dice('visitors'), { dog: ARABIAN[0], cat: ARABIAN[1], passesThrough: 1, gift: { percent: 1, toys: ARABIAN_GIFTS } });
  }
  override leave(): void { this.guests.leave(); }
  override frame(): void {
    if (!isBeat(this.run)) return;
    this.guests.beat();
    maybeHear(this.run, this.dice('sounds'), ARABIAN_SOUNDS);
  }
}

const ISLANDERS: readonly [Visitor, Visitor] = [
  ['Dogz/Bulldog', 'bd-southhost.lnz', 'BEvent_Dog_bd_southhost.txt', 'SouthSeas DogHostInfo Key', 0],
  ['Catz/Tabby', 'ta-southhost.lnz', 'BEvent_Cat_Ta_southhost.txt', 'SouthSeas CatHostInfo Key', 0],
];
const DOUBLOONS = ['DoubloonA', 'DoubloonB', 'DoubloonC'];
const ISLAND_GIFTS = [...GEMS, ...DOUBLOONS];
/** One of these lies there in every visit. */
const ON_THE_BEACH = ['Purple Feather', 'Red Feather', 'Blue Feather', ...DOUBLOONS, 'Coconut', 'Pirate Skull', 'Treasure Chest', 'Mosquito', 'Beetle',
  'Blue Butterfly', 'Red Butterfly', 'Green Message Bottle', 'Clear Message Bottle', 'Brown Message Bottle'];
/** One of these is in a hole now and then. The last one's file is given a wrong name: that hole is empty (OB-251). */
const BURIED = [...DOUBLOONS, 'Coconut', 'Pirate Skull'];
const NEVER_BURIED = 'Pirate Skull';
const MESSAGE_BOTTLE = 0x42;
const ISLAND_SOUNDS: readonly Rarity[] = [
  { chances: [20], sounds: [242, 8] },
  { chances: [6, 10], sounds: [240, 2] },
  { chances: [6, 7], sounds: [252, 2], from: 'anywhere' },
  { chances: [6, 5], sounds: [250, 2], from: 'anywhere' },
];

const SEA: Rect = [0, 0, 1024, 768];
/** Behind all that is in the scene, also what flies or hangs before the sky. */
const AT_THE_HORIZON = -60000;
/** Left in the pictures along the water line, a stripe of purple that was to be taken out; the other is the colour for "nothing here". */
const LEFT_OVER = 5, NOTHING = 0xfd;

/** CH-17: a pirate ship comes in from the left, lies there for a while, turns round and sails away. Only the screen saver of the original has it. */
class PirateShip implements SceneryCode {
  private readonly dice: Draws;
  private leg: 'comes' | 'waits' | 'goes' = 'comes';
  constructor(run: RoomRun, private readonly p: Fixture) { this.dice = roomDice(run, p.id); }

  /** Not when it is there already. Its pictures have their places in them. */
  start(run: RoomRun): void {
    const { p } = this, { flm } = p.strip;
    if (run.inArea(p)) return;
    for (let i = flm.indexOf(LEFT_OVER); i >= 0; i = flm.indexOf(LEFT_OVER, i)) flm[i] = NOTHING;
    this.leg = 'comes';
    p.z = AT_THE_HORIZON;
    p.flag = true;
    p.player.reset(false);
    p.rect = showFrom(p, 'OnscreenA');
    p.frame = p.player.cur;
    run.moveToArea(p);
  }
  update(run: RoomRun, p: Fixture): void {
    if (p.player.empty()) {
      if (this.leg === 'goes') { if (!overlap(p.rect, SEA)) { run.moveToCrib(p); return; } }
      else {
        this.leg = this.leg === 'waits' && this.dice.percent(15) ? 'goes' : 'waits';
        p.player.pushGroup(this.leg === 'goes' ? 'OffscreenA' : 'WaitA');
      }
    }
    if (run.tick % 2 === 0) run.updateFilmstripAndRect(p);
  }
}

export class SouthSeas extends Room {
  static override readonly scenery = { pirateShip: PirateShip };
  static override readonly toys = [...ON_THE_BEACH, ...GEMS];
  static override readonly visitors = ISLANDERS;
  private readonly find = new RoomToy(this.run);
  private guests!: Visitors;
  /** In how many frames there may be a ship: as with the plane at the Beach. */
  private ship = 0;
  override enter(): void { if (isOn(fixesOf(this.run), 'CH-17')) this.ship = 420 + this.dice('ship').int(420); }
  override ready(): void {
    this.guests = new Visitors(this.run, this.dice('visitors'), { dog: ISLANDERS[0], cat: ISLANDERS[1], passesThrough: 50, gift: { percent: 10, toys: ISLAND_GIFTS } });
  }

  override furnish(): void {
    const { run } = this, dice = this.dice('toys');
    dice.int(1);                                           // (whether there is something: always)
    const toy = run.makeToy(ON_THE_BEACH[dice.int(ON_THE_BEACH.length)]!), where = strewn(run);
    // Bottles come ashore on the left, at the water. The original takes the height of the beach for a place (OB-48).
    if (attributeOf(toy, Attr.kind) === MESSAGE_BOTTLE) run.placeToy(toy, where[0] + dice.int(100), where[3] - (isOn(fixesOf(run), 'OB-48') ? 0 : where[1]) - 50);
    else run.placeToy(toy, ...somewhereIn(dice, where));
    this.find.set(toy);
    this.bury(dice);
  }

  private bury(dice: Draws): void {
    const { run } = this, holes = new AdjMatch(M_ALL, [[Attr.kind, T_EQ, Kind.hole]]).countMatch(run.area as never);
    const isBuried = dice.percent(25), x = dice.int(1023), y = dice.int(403) + 300;
    if (!isBuried || holes >= 2) return;
    const ground = partOf(run.sc as never, 0);
    if (!contains(ground.bound as never, [x, y]) || !ground.rectList().some((r) => contains(r as never, [x, y]))) return;
    const hole = makeHoleHere(run, x, y);
    if (hole === null) return;
    const name = BURIED[dice.int(BURIED.length)]!;
    if (name === NEVER_BURIED && !isOn(fixesOf(run), 'OB-251')) return;
    const toy = run.makeToy(name);
    hole.moveInside!(run as never, toy, null);
    moveTo(toy, [x, y]);
  }

  override goingToys(): ToySprite[] { return this.find.here ? [this.find.here] : []; }
  override clear(): void { this.find.takeAway(); }
  override leave(): void { this.guests.leave(); }
  private lookOutForShips(): void {
    if (this.ship > 0) { this.ship--; return; }
    const { run } = this, dice = this.dice('ship');
    this.ship = 1386 + dice.int(1386);
    if (dice.percent(25)) (run.beh.pirateShip as unknown as PirateShip | undefined)?.start(run);
  }
  override frame(): void {
    if (isOn(fixesOf(this.run), 'CH-17')) this.lookOutForShips();
    if (!isBeat(this.run)) return;
    this.guests.beat();
    maybeHear(this.run, this.dice('sounds'), ISLAND_SOUNDS);
  }
}
