// The Snow Scene: smoke from the chimney, geese, snow to make balls of, wind and owls; a visitor who lives there.
import type { Draws } from '@/sim/context';
import { attributeOf } from '@/sim/mind/sprites';
import { Attr, Event } from '@/sim/mind/words';
import { overlap, shifted } from '@/sim/toys/geometry';
import { buttonDown, clickTaken, cursorIn, distance, inHand, pressFrame, setGrabbing, takeClick } from '@/sim/toys/hand';
import { glide, moveTo } from '@/sim/toys/moving';
import type { Rect } from '@/sim/mind/sprites';
import { lookOfCursor } from '@/sim/scene/cursor';
import { Caller, Chorus, hear, hearOneOf, isBeat, type Rarity } from './ambience';
import { registerCold, registerSnowman } from './goals';
import { Room, roomDice, type Fixture, type RoomRun, type SceneryCode } from './room';
import { registerSlide } from './slide';
import { Visitors, type Visitor } from './visitors';

const SCENE: Rect = [0, 0, 1024, 768];

class Smoke implements SceneryCode {
  update(run: RoomRun, p: Fixture): void {
    if (run.tick % 3 !== 0) return;
    if (p.player.empty()) p.player.pushGroup('Smoke');
    run.updateFilmstripAndRect(p);
  }
}

/** A flight of geese, out of sight most of the time. */
abstract class Geese implements SceneryCode {
  flying = false;
  protected readonly dice: Draws;
  constructor(run: RoomRun, protected readonly p: Fixture) { this.dice = roomDice(run, p.id); }
  abstract start(run: RoomRun): void;
  abstract update(run: RoomRun, p: Fixture): void;
  /** Its pictures begin; says where the first is drawn. */
  protected show(group: string): Rect {
    const { p } = this;
    p.player.reset(false);
    p.player.pushGroup(group);
    return p.strip.bounds(p.strip.commentIndex(group));
  }
  protected setOff(run: RoomRun, atOnce = false): void {
    const { p } = this;
    this.flying = true;
    run.moveToArea(p);
    if (atOnce) p.armed = true;
    p.flag = true;
    run.updateFilmstripAndRect(p);
  }
  protected goAway(run: RoomRun): void { run.moveToCrib(this.p); this.flying = false; }
}

/** Away from us, over the mountains: one go of the pictures. */
class GeeseAway extends Geese {
  start(run: RoomRun): void {
    const first = this.dice.int(2) === 0, place = this.show(first ? 'FlyA' : 'FlyB');
    let x = this.dice.int(place[0] - place[2] + 700);
    if (x >= (first ? 480 : 420)) x += 200;                // (not behind the house)
    this.p.rect = shifted(place, x - place[0], -place[1]);
    this.setOff(run);
  }
  update(run: RoomRun, p: Fixture): void {
    if (this.flying && p.player.empty()) this.goAway(run);
    else run.updateFilmstripAndRect(p);
  }
}

/** From one side to the other. */
class GeeseAcross extends Geese {
  private group = 'FlyA';
  private speed = 0;
  private heading = 0;
  start(run: RoomRun): void {
    const left = this.dice.int(2) !== 0;
    this.speed = this.dice.int(200) * 0.02 + 4;
    this.heading = left ? Math.PI : 0;
    this.group = left ? 'FlyA' : 'FlyB';
    const place = this.show(this.group);
    this.p.rect = shifted(place, left ? SCENE[2] - place[0] : -place[2], -place[1]);
    this.setOff(run, true);
  }
  update(run: RoomRun, p: Fixture): void {
    if (this.flying) {
      glide(p, this.speed, this.heading);
      if (p.player.empty()) {
        if (overlap(p.rect, SCENE)) p.player.pushGroup(this.group);
        else this.goAway(run);
      }
    }
    run.updateFilmstripAndRect(p);
  }
}

const SNOWBALL = 0x33, MOST_SNOWBALLS = 30, HOLDS_A_BALL = 5;
/** Press on the snow and pull: there is a snowball in the hand. */
class SnowField implements SceneryCode {
  private pressed = false;
  update(): void {}
  click(port: RoomRun, p: Fixture): void {
    const run = port as never;
    if (port.area.filter((s) => s && attributeOf(s, Attr.kind) === SNOWBALL).length >= MOST_SNOWBALLS) return;
    if (!buttonDown(run)) this.pressed = false;
    const pulled = this.pressed && distance(run) > 20;
    if (inHand(run) === null && !clickTaken(run) && pressFrame(run) && cursorIn(run, p.rect)) {
      if (port.inArea(p)) takeClick(run, p);
      this.pressed = true;
    }
    if (!pulled) return;
    this.pressed = false;
    lookOfCursor(port).pushTransitionToNeutral(HOLDS_A_BALL);
    const ball = port.dllNew('Snowballz');
    port.initToy(ball, true);
    moveTo(ball, port.chist[0]!);
    port.moveToArea(ball);
    setGrabbing(run, ball, 'cursor');
  }
}

const NATIVES: readonly [Visitor, Visitor] = [
  ['Dogz/Sheepdog', 'sd-snowhost.lnz', 'BEvent_Dog_Sd_snowhost.txt', 'Snow DogHostInfo Key', 0],
  ['Catz/Chinchilla_Persian', 'rd-snowhost.lnz', 'BEvent_Cat_Rd_snowhost.txt', 'Snow CatHostInfo Key', 1],
];
/** The first is a cold wind. */
const RARE: readonly Rarity[] = [
  { chances: [6], sounds: [253, 4] },
  { chances: [1, 7], sounds: [240, 2], from: 'anywhere' },
  { chances: [1, 7], sounds: [252], from: 'anywhere' },
];
const COLD_WIND = 0;

export class SnowScene extends Room {
  static override readonly scenery = { smoke: Smoke, geeseNS: GeeseAway, geeseEW: GeeseAcross, snowField: SnowField };
  static override readonly later = ['smoke'];
  static override readonly toys = ['Snowballz'];
  static override readonly visitors = NATIVES;
  private guests!: Visitors;
  private birds!: Chorus;
  private callers!: readonly Caller[];
  /** The geese have been heard, and may be seen until then. */
  private geeseUntil: number | null = null;

  override ready(): void {
    const { run } = this, dice = this.dice('birds');
    this.birds = new Chorus(run, dice, { starts: 2, goesOn: 50, sounds: [[30, [242, 6]], [30, [248, 3]]] }, dice.percent(25));
    this.callers = [
      new Caller(run, this.dice('caller/a'), { atFirst: 5, starts: [1, 20], every: 112, goesOn: 10, sounds: [251] }),
      new Caller(run, this.dice('caller/b'), { atFirst: 5, starts: [1, 10], every: 140, goesOn: 10, sounds: [257, 3] }),
    ];
    this.guests = new Visitors(run, this.dice('visitors'), { dog: NATIVES[0], cat: NATIVES[1], passesThrough: 40 });
    registerCold(run);
    registerSlide(run);
    registerSnowman(run);
  }

  /** Every other time there is a fire in the house. */
  override furnish(): void {
    const { run } = this;
    run.st.choices.smoke = this.dice('smoke').int(2) === 0;
    if (!run.st.choices.smoke) return;
    run.makeTemp(['smoke']);
    run.makeProps(['smoke']);
    const { smoke } = run.props;
    if (!smoke) return;
    smoke.player.reset(false);
    smoke.player.pushGroup('Smoke');
    run.updateFilmstripAndRect(smoke);
  }
  override leave(): void { this.guests.leave(true); }

  private tellPets(of: string): void { this.run.event(null, 'petEvent', Event.sight, of); }

  override frame(): void {
    const { run } = this;
    if (!isBeat(run)) return;
    const pets = this.dice('pets'), wind = this.dice('wind'), geese = this.dice('geese');
    this.birds.beat();
    if (pets.percent(3)) this.tellPets('runAndSlide');
    if (pets.percent(1) && pets.percent(20)) this.tellPets('actCold');
    this.guests.beat();
    for (const caller of this.callers) caller.beat();
    const away = run.beh.geeseNS as unknown as Geese, across = run.beh.geeseEW as unknown as Geese, noneFlies = (): boolean => !away.flying && !across.flying;
    if (this.geeseUntil !== null && this.geeseUntil >= run.tick && noneFlies()) {
      (geese.int(2) === 0 ? across : away).start(run);
      this.geeseUntil = null;
    }
    if (!wind.percent(20)) return;
    if (hearOneOf(run, wind, RARE) === COLD_WIND && pets.percent(20)) this.tellPets('actCold');
    if (noneFlies() && this.geeseUntil === null && geese.percent(3)) {
      hear(run, geese, [240, 2]);
      this.geeseUntil = run.tick + 28;
    }
  }
}
