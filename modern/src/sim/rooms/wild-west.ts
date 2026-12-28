// The Wild West: a pump that fills the trough, the doors of the saloon, a wanted poster to put a picture in, a
// visitor, and in some visits a find, a tortoise or a tumbleweed.
import { isOn } from '@/core/fixes';
import { fixesOf, type Draws } from '@/sim/context';
import { Event } from '@/sim/mind/words';
import type { Io, ToySprite } from '@/sim/toys/types';
import { keepPicture, loadOurPicture, openingOf, recallHanging, recallPicture } from '@/sim/toys/pictures';
import { Chorus, hearOneOf, isBeat, type Rarity } from './ambience';
import { RoomToy, somewhereIn, strewToy, strewn } from './left-behind';
import { Room, roomDice, type Fixture, type RoomRun, type RoomSession, type SceneryCode } from './room';
import { clickedOn, keep, recall } from './scenery';
import { Visitors, type Visitor } from './visitors';

/** Only plays its pictures. */
class Animated implements SceneryCode {
  protected readonly dice: Draws;
  constructor(run: RoomRun, p: Fixture) { this.dice = roomDice(run, p.id); p.player.shown = true; }
  update(run: RoomRun, p: Fixture): void { run.updateFilmstripAndRect(p); }
}

// ---------------------------------------------------------------- the pump

const FULL = 3, STROKES = 3;
const REFILL = ['Refill0to1', 'Refill1to2', 'Refill2to3', 'Refill3to3'];

class Pump extends Animated {
  private strokes = 0;

  private drip(run: RoomRun, p: Fixture): void {
    run.sound(p, this.dice.int(5), 0, 100, 0, 0);
    const water = run.props.waterFlow!.player;
    if (water.empty()) water.pushGroup('Drops');
  }
  /** It drips now and then. */
  override update(run: RoomRun, p: Fixture): void {
    if (isBeat(run) && run.props.waterFlow!.player.empty() && this.dice.int(50) === 0) this.drip(run, p);
  }

  /** Every third stroke water comes. */
  pumped(run: RoomRun, p: Fixture): void {
    const trough = run.beh.trough as unknown as Trough, water = run.props.waterFlow!.player;
    run.event(p, 'petEvent', Event.propOn);
    this.strokes++;
    if (this.strokes === 1 && this.dice.int(2) === 0) this.drip(run, p);
    if (this.strokes < STROKES) return;
    this.strokes = 0;
    if (!water.empty()) water.reset(false);
    water.pushGroup('Pumped');
    trough.refill(run);
    run.sound(p, 5 + this.dice.int(3), 0, 100, 0, 0);
  }
}

class PumpHandle extends Animated {
  click(run: RoomRun, p: Fixture): void {
    if (!clickedOn(run, p.rect) || !p.player.empty()) return;
    (run.beh.pump as unknown as Pump).pumped(run, run.props.pump!);
    run.sound(p, this.dice.int(9), 0, 100, 0, 0);
    p.player.pushGroup('Handle');
  }
}

const MINUTE = 60, DAY = 86400;
class Trough extends Animated {
  private level: number;

  /** The water dries up: a little after twenty minutes, all of it in a day. */
  constructor(run: RoomRun, private readonly p: Fixture) {
    super(run, p);
    const now = run.session.timeNow(), [level, then] = recall(run, p, 'Level', [Number(run.st.flags.troughLevel ?? 1), now]), passed = now - then!;
    this.level = Math.trunc(passed / DAY) !== 0 ? 0 : Math.trunc(passed / MINUTE) > 20 ? Math.max(level! - 1, 0) : level!;
    run.st.flags.troughLevel = this.level;
  }
  saveProp(ob: RoomSession, p: Fixture): void { keep(ob, p, 'Level', [this.level, ob.timeNow()]); }
  refill(run: RoomRun): void {
    this.p.player.pushGroup(REFILL[this.level]!);
    run.st.flags.troughLevel = this.level = Math.min(this.level + 1, FULL);
  }
}

// ---------------------------------------------------------------- the doors

/** They swing open, stay so while the button is held, and shut again. */
class SaloonDoors extends Animated {
  private held = false;
  private inwards = false;
  private open = false;

  override update(run: RoomRun, p: Fixture): void {
    if (p.player.empty() && this.open && !this.held) {
      p.player.pushGroup(this.inwards ? 'ClosingIn' : 'ClosingOut');
      run.sound(p, this.dice.int(4), 0, 100, 0, 0);
      this.open = false;
      run.event(p, 'petEvent', Event.propOn);
    }
    run.updateFilmstripAndRect(p);
  }
  click(run: RoomRun, p: Fixture): void {
    const clicked = clickedOn(run, p.rect);
    if (clicked) this.held = true;
    if (!run.button) this.held = false;
    if (!clicked || !p.player.empty()) return;
    this.inwards = this.dice.int(2) === 0;
    p.player.pushGroup(this.inwards ? 'In' : 'Out');
    run.sound(p, 4 + this.dice.int(4), 0, 100, 0, 0);
    run.event(p, 'petEvent', Event.propOn);
    this.open = true;
  }
}

// ---------------------------------------------------------------- the poster

/** What is kept in its `vars` (toys/pictures.ts). */
interface PosterVars { name: string; physical: boolean; moved: boolean; face?: unknown }
const CHOOSE_PICTURE = 12;

class WantedPoster implements SceneryCode {
  constructor(run: RoomRun, p: Fixture) {
    const { player } = p, vars = p.vars as unknown as PosterVars;
    player.reset(false);
    player.cur = -1;
    player.pushFrame(p.strip.commentIndex('Hanging'));
    player.reset(false);
    player.pushGroup('HangingA');
    Object.assign(vars, { name: 'WantedA', physical: false });
    p.sid ??= -1;
    recallHanging(run.session, p);
    if (!vars.physical) player.pushGroup('HangingA');
    recallPicture(run.session, p);
    p.frame = player.cur;
    this.propFixRects(run, p, true);
  }
  /** (The dialog calls it.) */
  pictureLoaded(run: RoomRun, p: Fixture): void { this.propFixRects(run, p, true); }
  /** An empty one, too: it is then there without a picture the next time (OB-212 stays). */
  saveProp(ob: RoomSession, p: Fixture): void { keepPicture(ob, p); }
  update(run: RoomRun, p: Fixture): void { run.updateFilmstripAndRect(p); }
  propFixRects(_run: RoomRun, p: Fixture, all: boolean): void {
    const vars = p.vars as unknown as PosterVars;
    if (!vars.moved && !all) return;
    vars.moved = false;
    vars.face = openingOf(p.strip, p.player.cur, p.rect, p.player.cur + 1);
  }
  click(run: RoomRun, p: Fixture): void { if (clickedOn(run, p.rect)) run.session.pushRequest(CHOOSE_PICTURE, p); }
}

// ---------------------------------------------------------------- the room

const FINDS = ['Longhorn Skull', 'Arrowhead', 'Fossil', 'Rattlesnake Tail'];
const TORTOISE = 'Desert Tortoise', TUMBLEWEED = 'Tumbleweedz';
const GIFTS = ['Arrowhead', 'Rattlesnake Tail'];
const COWBOYS: readonly [Visitor, Visitor] = [
  ['Dogz/Chihuahua', 'ch-westhost.lnz', 'BEvent_Dog_Ch_westhost.txt', 'West DogHostInfo Key', 0],
  ['Catz/Alley_Cat', 'ac-westhost.lnz', 'BEvent_Cat_Ac_westhost.txt', 'West CatHostInfo Key', 1],
];
const RARE: readonly Rarity[] = [
  { chances: [2], sounds: [257, 3] },
  { chances: [1, 10], sounds: [256], from: 'anywhere' },
  { chances: [1, 15], sounds: [242, 3], from: 'anywhere' },
  { chances: [1, 7], sounds: [260, 2], from: 'anywhere' },
  { chances: [1, 7], sounds: [262, 3], from: 'anywhere' },
];

export class WildWest extends Room {
  static override readonly scenery = { pump: Pump, pumpHandle: PumpHandle, trough: Trough, waterFlow: Animated, door: SaloonDoors, wantedPoster: WantedPoster };
  static override readonly alsoMadeAnew = ['pumpHandle', 'trough', 'waterFlow'];
  static override readonly later = ['wantedPoster'];
  static override readonly goesLast = ['wantedPoster'];
  static override readonly toys = [...FINDS, TORTOISE, TUMBLEWEED];
  static override readonly visitors = COWBOYS;
  static override preload(io: Io): Promise<void> { return loadOurPicture(io); }

  private readonly find = new RoomToy(this.run);
  private readonly tortoise = new RoomToy(this.run);
  private guests!: Visitors;
  private choruses!: readonly Chorus[];

  override ready(): void {
    const { run } = this, dice = this.dice('birds');
    this.guests = new Visitors(run, this.dice('visitors'), { dog: COWBOYS[0], cat: COWBOYS[1], passesThrough: 50, gift: { percent: 20, toys: GIFTS } });
    this.choruses = [
      new Chorus(run, dice, { starts: 2, goesOn: 50, sounds: [[30, [245, 8]], [30, [253, 3]]] }),
      new Chorus(run, dice, { starts: 1, goesOn: 10, sounds: [[30, [240, 2]]] }),
    ];
  }

  override furnish(): void {
    const { run } = this, dice = this.dice('toys');
    if (dice.percent(5)) this.find.set(strewToy(run, dice, FINDS[dice.int(4)]!));
    run.makeTemp(WildWest.later);
    run.makeProps(WildWest.later);
    if (dice.percent(10)) this.tortoise.set(run.makeToy(TORTOISE, [600, 500]));
    if (dice.percent(10)) run.makeToy(TUMBLEWEED, somewhereIn(dice, strewn(run)));
  }

  /** The original deletes the tortoise even from the case (OB-250). */
  private get tortoiseGoes(): ToySprite | null { return isOn(fixesOf(this.run), 'OB-250') ? this.tortoise.here : this.tortoise.toy; }
  override goingToys(): ToySprite[] { return [this.find.here, this.tortoiseGoes].filter((t) => t !== null); }
  override clear(): void {
    this.find.takeAway();
    if (this.tortoiseGoes) this.run.deleteAlpo(this.tortoiseGoes);
    this.tortoise.toy = null;
  }
  override leave(): void { this.guests.leave(); }

  override frame(): void {
    const { run } = this;
    if (!isBeat(run)) return;
    this.guests.beat();
    for (const chorus of this.choruses) chorus.beat();
    const dice = this.dice('sounds');
    if (dice.percent(20)) hearOneOf(run, dice, RARE);
  }
}
