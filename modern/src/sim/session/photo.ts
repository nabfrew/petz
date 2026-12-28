// The camera: a picture of the pet the player had to do with last, or of all that are here, with what they have and
// what is in front of them. It is saved at once, or shown in a dialog beside the game, which goes on meanwhile.
import { isOn } from '@/core/fixes';
import { fixesOf } from '../context';
import { F_ALL, F_AREAS, M_ALL, Match, PetzMatch, areaHost, collect, isPet, type Rect, type Sprite } from '../mind/sprites';
import { tracksOf, type OnStage } from '../stage/dirty';
import { OPEN } from '../stage/sharp-view';
import { H, W } from '../stage/size';
import { around, overlap } from '../toys/geometry';
import type { Task } from './asking';
import type { Game } from './game';
import { filled, textOf } from './words';

/** Of which pet: the same as before, the next one, all of them. */
const Of = { same: 0, next: 1, all: 2 } as const;
/** The buttons of the dialog. */
const Button = { save: 1, close: 2, again: 1052, other: 1053, all: 1054 } as const;
const TAKES: Readonly<Record<number, number>> = { [Button.again]: Of.same, [Button.other]: Of.next, [Button.all]: Of.all };
/** "Do you want to save this photo?" */
const SAVE_IT = 7006;
const TITLE = 0x158c, SORRY = 0x1589;
const Trouble = { nobody: 0x20, noRoom: 0x21, notHere: 0x26, inSomething: 0x47 } as const;
const CLICK = 0xf, PHOTOGRAPHED = 0x30;
/** What is behind the pets, unless it is the scene. */
const BACKDROP = 0xf5;
/** Saved by itself only while there are fewer than `dlg.mostAutoPhotos`; the player may save so many more. */
const MORE = 50;

/** The dialog while it is up. `enabled`: its buttons for another photo, in the order of `Of`. */
export interface PhotoDialog { text: string; enabled: boolean[]; readonly auto: boolean; readonly bg: boolean }
export interface Photo { readonly size: number; readonly bmp: Uint8Array }
interface Picture { readonly w: number; readonly h: number; readonly pixels: Uint8Array }

const onStage = (s: Sprite): OnStage => s as unknown as OnStage;
const petsHere = (game: Game, how: number): Sprite[] => { const run = game.run.forMinds; return collect(areaHost(run), new PetzMatch(), how, run); };
/** Something of it is to be seen: it is not all the way outside the window, or under the bar at the bottom. */
function isInView(game: Game, s: Sprite): boolean {
  if (!isOn(fixesOf({ session: game }), 'CH-07')) return true;
  const { xstage, run } = game, [left, top, right, bottom] = xstage.playpen, bar = game.banner?.s;
  const [l, t, r, b] = [Math.max(left, 0), Math.max(top, 0), Math.min(right, W), Math.min(bottom, H, bar && run.area.includes(bar) ? bar.rect[1] : bottom)], [x0, y0, x1, y1] = s.rect;
  if (!overlap(s.rect, [l, t, r, b])) return false;
  if (x0 >= l && y0 >= t && x1 <= r && y1 <= b) return true;
  // (at the edge: there is room around a pet in its rectangle, which may be all of it that is inside)
  const NOTHING = 0xfd, alone = new Uint8Array(W * H).fill(NOTHING);
  xstage.drawClipped(alone, onStage(s), [...s.rect], run.st);
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (alone[y * W + x] !== NOTHING) return true;
  return false;
}
/** (It is remembered as itself, or with its brain.) */
const placeOf = (who: { sprite?: unknown } | null, pets: readonly Sprite[]): number => pets.findIndex((s) => who === s || who?.sprite === s);

/** Pets, toys and what else can be in one: no clothes, and nothing that belongs to the scene. */
function canBeIn(s: Sprite): boolean {
  if (isPet(s)) return true;
  const vars = s.vars as { clot?: unknown; inPhotos?: unknown } | undefined;
  return s.toy !== undefined && !(vars && 'clot' in vars) && !!(vars?.inPhotos ?? true);
}

/** What the picture shows, and who is in it. */
function frameAround(game: Game, subject: Sprite, all: readonly Sprite[]): [Rect, Sprite[]] {
  const run = game.run.forMinds, start = all.reduce((r, s) => around(r, s.rect), [...subject.rect] as Rect), held = game.allPets().find((b) => b.pet.s === subject)?.controlSprite as Sprite | null | undefined;
  let r: Rect = held?.rect ? around(start, held.rect) : [...start];
  const into = collect(areaHost(run), new Match(M_ALL), 0, run).filter((s) => {
    if (!canBeIn(s)) return false;
    const drawn = onStage(s).xs ? tracksOf(onStage(s)).newreg.bound : null, [x0, y0, x1, y1] = s.rect;
    const its = !drawn?.some(Boolean) ? s.rect : x0 < x1 && y0 < y1 ? around(s.rect, drawn) : drawn;
    if (!overlap(start, its)) return false;
    r = around(r, its);
    return true;
  });
  // (rows of a bitmap are filled up to four)
  if (r[2] % 4) r[2] = Math.trunc(r[2] / 4) * 4 + 4;
  return [r, into];
}

function take({ shl, xstage, pal, run, screen }: Game, area: Rect, who: readonly Sprite[]): Picture {
  const withScene = !!shl.photoBackground, within = (v: number, most: number): number => Math.max(0, Math.min(most, v));
  const [l, t, r, b] = withScene ? [within(area[0], W), within(area[1], H), within(area[2], W), within(area[3], H)] : area;
  const [red, green, blue] = pal[BACKDROP], back: number = pal.findIndex((c: number[]) => c[0] === red && c[1] === green && c[2] === blue);
  let from = screen;
  if (!withScene) {
    from = new Uint8Array(W * H).fill(back);
    for (const s of who) xstage.drawClipped(from, onStage(s), [...s.rect], run.st);
  }
  const w = Math.max(0, r - l), h = Math.max(0, b - t), pixels = new Uint8Array(w * h).fill(back), left = Math.max(l, 0), right = Math.min(r, W);
  if (left < right) for (let y = Math.max(t, 0); y < Math.min(b, H); y++) pixels.set(from.subarray(y * W + left, y * W + right), (y - t) * w + left - l);
  // (what the page has there, the game cannot see)
  if (xstage.isOpen) for (let i = 0; i < pixels.length; i++) if (pixels[i] === OPEN) pixels[i] = BACKDROP;
  return { w, h, pixels };
}

/** As a .bmp file of 256 colours. (The original leaves so much room behind the picture, and counts it.) */
export function bitmap({ w, h, pixels }: Picture, palette: readonly number[][]): Photo {
  const FILE = 14, INFO = 40, SPARE = 4000, start = FILE + INFO + 4 * 256, stride = (w + 3) & ~3, bmp = new Uint8Array(start + stride * h + SPARE), v = new DataView(bmp.buffer);
  bmp.set([0x42, 0x4d]);
  v.setUint32(2, bmp.length, true); v.setUint32(10, start, true);
  v.setUint32(14, INFO, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 8, true); v.setUint32(34, stride * h, true);
  for (let c = 0; c < 256; c++) { const [r = 0, g = 0, b = 0] = palette[c] ?? []; bmp.set([b, g, r], FILE + INFO + 4 * c); }
  for (let y = 0; y < h; y++) bmp.set(pixels.subarray(y * w, (y + 1) * w), start + (h - 1 - y) * stride);
  return { size: bmp.length - FILE, bmp };
}

/** The number of the next file. */
function nextNumber({ storePix, dlg }: Game): number {
  let n = 0;
  while (storePix.has(`petz${n}.bmp`) && n < dlg.mostAutoPhotos + MORE) n++;
  return n;
}
function save(game: Game, { size, bmp }: Photo, number: number): void {
  const name = `petz${number}.bmp`;
  game.storePix.set(name, bmp);
  game.event(null, 'photoSaved', name, size);
}

function close(game: Game): void {
  game.dlg.photoOpen = game.dlg.photoThere = 0;
  game.photo = game.photoDib = null;
  game.event(null, 'photoDialog');
}

/** The pet after this one, in the order of the player's list; visitors come last. */
function nextPet(game: Game, pets: readonly Sprite[], now: number): number {
  const numbers = pets.map((s) => game.allPets().find((b) => b.pet.s === s)?.petId ?? null), own = game.adopted.map((e) => numbers.indexOf(e.id)).filter((i) => i >= 0);
  const order = [...own, ...pets.keys()].filter((i, at, all) => all.indexOf(i) === at);
  return order[(order.indexOf(now) + 1) % order.length]!;
}

export function* takePhoto(game: Game, of: number): Task {
  const { shl, dlg } = game, here = petsHere(game, F_AREAS), pets = here.filter((s) => isInView(game, s));
  dlg.skipFrames++;
  const trouble = !pets.length ? (!here.length && petsHere(game, F_ALL).length ? Trouble.inSomething : Trouble.nobody) : game.current.name === 'Adoption Center' ? Trouble.notHere : null;
  let which = placeOf(shl.lastPet, pets);
  if (which < 0 && pets.length) shl.lastPet = pets[which = 0];
  if (trouble !== null) {
    if (!shl.dialogsOpen) yield* game.warnErrMessageBox(trouble, TITLE, SORRY);
    return;
  }
  if (of === Of.next && pets.length > 1) shl.lastPet = pets[which = nextPet(game, pets, which)];
  game.cursorFoley(CLICK);
  const photo = game.photoDib = bitmap(take(game, ...frameAround(game, pets[which]!, of === Of.all ? pets : [])), game.pal);
  dlg.skipFrames = 0;
  game.pushEventToAllPetz(PHOTOGRAPHED);
  if (shl.autoSavesPhotos && shl.fullGame) {
    const number = nextNumber(game);
    if (number < dlg.mostAutoPhotos) {
      save(game, photo, number);
      // (the dialog has nothing to ask any more, should it be up)
      if (game.photo) close(game); else game.photoDib = null;
      return;
    }
    const isUp = dlg.photoOpen;
    dlg.photoOpen = 1;                                           // (no other photo while the message is up)
    yield* game.warnErrMessageBox(Trouble.noRoom, TITLE, SORRY, [String(dlg.mostAutoPhotos + 1)]);
    dlg.photoOpen = isUp;
  }
  const text = filled(textOf(game, SAVE_IT), Math.trunc(photo.size / 1000));
  if (dlg.photoOpen && game.photo) game.photo.text = text;
  else {
    dlg.photoOpen = dlg.photoThere = 1;
    dlg.photoButton = Button.again;
    dlg.photoWithScene = !!shl.photoBackground;
    game.photo = { text, auto: !!shl.autoSavesPhotos, bg: !!shl.photoBackground, enabled: [pets.length > 0, pets.length > 1, pets.length > 1] };
  }
  game.event(null, 'photoDialog');
}

/** Somebody has come or gone while the dialog is up. */
export function lookWhoIsHere(game: Game): void {
  if (!game.photo) return;
  const pets = petsHere(game, F_AREAS), isMore = pets.length > 1;
  if (placeOf(game.shl.lastPet, pets) < 0) game.shl.lastPet = pets[0] ?? null;
  game.photo.enabled = [true, isMore, isMore];
  game.event(null, 'photoDialog');
}

/** A button of the dialog, and how its boxes are: to save photos at once from now on, and to have the scene in them. */
export function photoButton(game: Game, button: number, auto: boolean | null, background: boolean | null): boolean {
  const { shl, dlg, reg } = game, of = TAKES[button];
  if (!game.photo || game.tasks.length) return false;
  if (background !== null && button !== Button.close) shl.setBackground(reg, background);
  if (button === Button.save) {
    if (auto !== null) reg.set('Auto Save Photos', shl.autoSavesPhotos = Number(auto));
    save(game, game.photoDib!, nextNumber(game));
  }
  if (of !== undefined) {
    dlg.photoOf = of === Of.all ? Of.all : Of.same;            // (so will the camera's next)
    dlg.photoButton = button;
    if (background !== null) dlg.photoWithScene = background;
    game.startTask(takePhoto(game, of));
  } else close(game);
  return true;
}
