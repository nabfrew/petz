// The counter of the Adoption Center, which the faithful version calls Adpt: a door that pets come out of, a place and a button
// for each of two, a button to adopt them, and one to leave.
import { getIcon } from '../session/pet-pictures';
import { Door } from '../keeping/door';
import { loadBreedIcons, petIconStrip, type Icons } from '../keeping/carrying-case';
import { pickArea } from '../session/go-to-menu';
import { draws } from '@/sim/context';
import { loadFilmstrip, type Filmstrip } from '../body/filmstrip';
import { buttonText } from '../draw/text';
import { cstr, makeLoadinfo, newGuid, type Breed } from '../family/identity';
import { initFillOnce } from '../keeping/records';
import { F_ALL, PetzMatch, areaHost, getHostList, type Rect, type Sprite } from '../mind/sprites';
import { Attr, Stuff } from '../mind/words';
import { describe } from '../scene/making';
import type { Scene } from '../scene/scene';
import type { SceneSprite } from '../scene/types';
import { Request } from '../session/asking';
import type { Game } from '../session/game';
import type { Pet } from '../session/pets';
import { contains, shifted } from '../toys/geometry';
import { setDirtyRect } from '../toys/holding';
import { endFrame } from '../toys/moving';

const RESOURCES = 'Petz_4_Rez';
/** The pictures of the buttons and of the two places, in the board's filmstrip. */
const BUTTONS = ['ButtA', 'ButtB', 'ButtC', 'ButtD'], PLACES = ['IconA', 'IconB'];
/** Beside the button that is for a place: this one, that one. */
const ADOPT = 2, GO_AWAY = 3;
const ICONS = ['ADPTICON_CATF', 'ADPTICON_CATM', 'ADPTICON_DOGF', 'ADPTICON_DOGM'];
const PROP = 4, COLOR = 9, HALF_OPEN = 2;
const BEHIND_ALL = -40000;
/** The first number of the menu of breeds, and of pets. */
export const MENU_BASE = 3000;
const SPRITES = 1000;
/** Messages: that place is taken; there is nobody to adopt. */
const TAKEN = 0x13, NOBODY = 0x14;
const CLICKED = 10;

export interface BoardStrips { readonly door: Filmstrip; readonly icons: Filmstrip[]; readonly breedIcons: Icons['breedIcons'] }
export async function loadAdptStrips(io: { readonly manifest?: unknown }, manifest: unknown = io.manifest): Promise<BoardStrips> {
  const [door, ...icons] = await Promise.all(['ADPTDOOR', ...ICONS].map((name) => loadFilmstrip(io as never, RESOURCES, name)));
  return { door: door!, icons, breedIcons: await loadBreedIcons(io as never, 'adpt', manifest as never) };
}

/** `held`: the mouse went down on it and is still down; `down`: it looks pressed, for the hand is on it too. */
class Button { rect: Rect = [0, 0, 0, 0]; held = false; down = false; }

export class AdoptionBoard {
  private readonly buttons = BUTTONS.map(() => new Button());
  private icons: Rect[] = PLACES.map(() => [0, 0, 0, 0]);
  /** Who is in the two places; which of them the next pet gets, -1: none. */
  slots: (Pet | null)[] = [null, null];
  pick = -1;
  readonly door: any;
  private readonly strip: Filmstrip;
  private readonly game: Game;

  constructor(private readonly run: Scene, readonly s: SceneSprite, private readonly strips: BoardStrips) {
    this.strip = s.strip!;
    const game = this.game = run.session as unknown as Game;
    s.z = BEHIND_ALL;
    s.flag = true;
    describe(s, { etype: PROP, adj: [[Attr.color, COLOR], [Attr.stuff, Stuff.wood], [Attr.size, 100], [Attr.weight, 100], [Attr.roughness, 100]], name: 'Adpt' });
    Object.assign(s, { sounds: `${RESOURCES}/SOUNDS_ADPT`, caseDraw: () => this.drawOps(), ownDirty: () => '' });
    this.door = new Door(run as never, this as never, strips.door);
    this.door.initDoor('adpt:door');
    s.sid = game.newSessionId(SPRITES);
    game.moreSids.add(this.door.s.sid = game.newSessionId(SPRITES));
    initFillOnce(game.reg, game.shl, `Adpt ${s.sid}`, () => {});
    Object.assign(s.vars, { hosted: [this.door.s], eopen: HALF_OPEN, slotted: true, moved: true });
    this.fixRects(false);
  }

  /** Where everything is now, if that has changed. */
  fixRects(all: boolean): void {
    const { s, strip, door } = this;
    if (!s.vars.moved && !all) return;
    s.vars.moved = false;
    const [left, top] = strip.bounds(s.frame!), dx = s.rect[0] - left, dy = s.rect[1] - top;
    const placeOf = (picture: string, down = false): Rect => shifted(strip.bounds(strip.commentIndex(picture) + Number(down)), dx, dy);
    BUTTONS.forEach((picture, i) => { this.buttons[i]!.rect = placeOf(picture, this.buttons[i]!.down); });
    this.icons = PLACES.map((picture) => placeOf(picture));
    door.setDrawRect(shifted(door.strip.bounds(door.s.player.cur), dx, dy));
    door.fixRects(false);
  }

  areaGoToCode(): void {
    this.door.setDone();
    this.fixRects(true);
  }

  // ---------------------------------------------------------------- every frame

  runAlways(_run: Scene, s: SceneSprite): void {
    this.door.runAlways();
    endFrame(s);
  }
  update(run: Scene): void {
    this.door.runUpdate(run);
    this.fixRects(false);
  }

  click(run: Scene): void {
    const { buttons, game } = this;
    this.door.runClicks(run);
    const { sUserStop, sUserStopSprite = null, sUserGrab = null } = run.vars;
    // the click is for something in front of it, or the hand is full
    if (sUserGrab !== null || (sUserStop === run.tick && sUserStopSprite !== null && sUserStopSprite !== this.s as Sprite)) {
      for (const b of buttons) this.let(b, false);
      return;
    }
    const isOn = (b: Button): boolean => run.cursor !== null && contains(b.rect, run.cursor), clicked = new Set<number>();
    if (run.button !== run.buttonPrev) {
      buttons.forEach((b, i) => {
        if (!run.button) { if (b.held && isOn(b)) clicked.add(i); }
        else if (isOn(b)) { (run.shl as { clickedOn?: number }).clickedOn = CLICKED; this.let(b, true); return; }
        this.let(b, false);
      });
    }
    for (const b of buttons) if (b.held) this.show(b, isOn(b));
    if (game.dlg.adoptPicked) { game.dlg.adoptPicked = 0; clicked.add(ADOPT); }      // (Adopt was picked in the menu)
    buttons.forEach((_, i) => { if (clicked.has(i)) this.act(run, i); });
  }
  private let(b: Button, held: boolean): void { b.held = held; this.show(b, held); }
  private show(b: Button, down: boolean): void {
    if (b.down === down) return;
    b.down = down;
    setDirtyRect(this.run.forToys, this.s, b.rect, true);
  }

  private act(run: Scene, button: number): void {
    const { game, slots } = this;
    const click = (): void => run.sound(this.s, 0, 0, 100, 0, 0);
    if (button === ADOPT) {
      if (slots.some((b) => b?.behindDoor === 0)) { game.pushRequest(Request.adopt); return; }
      click();
      game.warnErrMessage(NOBODY, 0x1587, 0x1589);
      return;
    }
    if (button === GO_AWAY) {
      const [, top, right] = this.buttons[button]!.rect;
      pickArea(game, [right, top]);
    } else if (slots[button]) game.warningWithShutoff(TAKEN, 0x1586, 0x1589, 'warnsUsedNametag');
    else this.askForBreed(button);
    click();
  }

  private askForBreed(place: number): void {
    const { game } = this, [left, top] = this.buttons[place]!.rect;
    this.pick = place;
    const items = (game.downloads.petz as Breed[]).map((breed, i) => ({ id: MENU_BASE + i, text: breed.display, module: breed.module, icon: 0,
      bmp: getIcon(game, breed), picture: `${breed.module}/BMP/${breed.name.toUpperCase()}.bmp` }));
    game.pushRequest(Request.menu, { items, at: [left, top] });
  }

  // ---------------------------------------------------------------- the pets

  /** Is there room for one more? Then it gets the first place that is free. */
  pickLoadPetz(): boolean {
    const free = this.slots.indexOf(null);
    if (free >= 0) this.pick = free;
    return free >= 0;
  }

  /** A pet of the breed with this number in the menu comes out. `asked`: the player wants it. */
  loadPetz(id: number, asked: boolean): Pet {
    const { run, game } = this, { shl } = game;
    this.s.xsDirty = this.s.xsWhole = true;
    // the next one that comes by itself waits again
    shl.nextPetIn = (draws(run, 'adoption').int(30) + 15) * 14;
    shl.lastCameAt = shl.frame;
    const breed: Breed = game.downloads.petz[id - MENU_BASE], who = makeLoadinfo(breed, game.newSessionId(MENU_BASE));
    who.guid = newGuid('adopt', game.timeNow(), game.tick, who.session_id);
    const b = game.newPet(run, breed.module, who, null);
    if (this.pick >= 0) this.slots[this.pick] = b;
    this.pick = -1;
    game.startPet(b, asked);
    b.noSave = true;
    if (asked) b.pushLayeredUAction(0x265, 1, 2);
    return b;
  }

  /** The player leaves without them. */
  killPetz(): void {
    for (const b of this.slots) b?.setShouldIBeDeleted();
    this.slots = [null, null];
  }

  /** The pets here, for the places in the case. */
  getIconList(run: Scene): (Pet | null)[] {
    const found: Sprite[] = [];
    getHostList(areaHost(run.forMinds), found, new PetzMatch(), F_ALL, run.forMinds);
    const pets = found.map((s) => { const b: Pet = s.pet!.brain; return b && !b.deleted ? b : null; });
    while (pets.length < this.slots.length) pets.push(null);
    return pets;
  }

  // ---------------------------------------------------------------- pictures

  private drawOps(): unknown[] {
    const { strip, s, slots, icons } = this;
    const picture = (of: Filmstrip, frame: number, [x, y]: Rect): unknown => ['frame', of, frame, [x, y]], pictures = [picture(strip, s.frame!, s.rect)];
    this.buttons.forEach(({ rect, down }, i) => {
      pictures.push(picture(strip, strip.commentIndex(BUTTONS[i]!) + Number(down), rect));
      const b = slots[i], icon = icons[i];
      if (!icon) return;
      if (b) pictures.push(picture(petIconStrip(this.strips, b), Number(down), icon));
      pictures.push(['text', buttonText(b ? cstr(b.loadinfo.breed) : null, rect, icon, Number(down))]);
    });
    return [...pictures, ...this.door.drawOps()];
  }
}
