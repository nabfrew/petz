// The bar with the tips at the bottom of the screen. It shows what somebody has just said (tips.ts), else the next of
// the general tips, in any order. It belongs to the room on the screen, or to none when the player wants no tips.
import { isOn } from '@/core/fixes';
import { draws } from '@/sim/context';
import { centred, textSize, type Font } from '../draw/text';
import type { Rect } from '../draw/region';
import type { CasePart } from '../stage/parts';
import { endFrame } from '../toys/moving';
import type { Scene } from '../scene/scene';
import type { SceneSprite, SpriteCode } from '../scene/types';
import { loadBreedTips, globalTips, type Tip } from './tips';
import type { Game } from './game';

const ID = 'banner', NUMBERS_FROM = 1000, IN_FRONT_OF_ALL = 30000;
const HEIGHT = 35, EDGE = 3, MARGIN = 4;
/** Where there is a case, and in the Toy Closet, the text leaves a bit more room. */
const MORE_MARGIN = 36;
const SMALLEST = 12, LARGEST = 24;
const Colour = { edge: 0x07, bar: 0xF3, text: 0xF6 } as const;
/** A tip stays for so long at least before another one that waits takes its place. */
const AT_LEAST = 28;
/** A new one is not there in the first and fourth of its frames. */
const BLINKS = 4, isHiddenIn = (frame: number): boolean => frame === 1 || frame === 4;
/** Where a tip is good for: `shl.place`, by its own number for it. */
const PLACES: Readonly<Record<number, number>> = { 1: 2, 2: 0, 3: 1 };
const KIND_OF_SPRITE = 4;
/** Whom a tip is for, `Tip.species`; 0: for all. */
const FOR_DOGS = 1, FOR_CATS = 2;

export class TipsBar implements SpriteCode {
  readonly s: SceneSprite;
  /** What somebody has said and has not been shown yet. */
  waiting: Tip | null = null;
  /** Whether what a tip is about is in this version. */
  isHere: (tip: Tip) => boolean = () => true;
  /** CH-12: whether what is said about a thing goes by the pets that are out. */
  bySpecies = false;
  private run: Scene | null = null;
  private tip: Tip | null = null;
  /** For how many frames it still stays, and how many of its blinks are over. */
  private left = 0;
  private blinks = 0;
  private size = LARGEST;
  private next = 0;

  constructor(private readonly game: Game, sid: number, private readonly general: Tip[], readonly global: readonly Tip[], readonly breeds: ReadonlyMap<string, readonly Tip[]>) {
    // (its properties are for whoever looks for things of a kind: it is none of them)
    const adj = [KIND_OF_SPRITE, ...Array<number>(20).fill(-1), 50, 0, ...Array<number>(14).fill(-1)];
    this.s = { id: ID, strip: null, away: null, frame: -1, rect: [0, 0, 0, 0], z: 0, flag: false, draw: null, zfix: null, zmode: null, stacked: false, armed: true,
      vars: { adj, name: 'Banner', sid }, player: null, caseDraw: () => this.drawOps() } as unknown as SceneSprite;
    game.crib.push(this.s);
  }

  /** It comes to the room on the screen, or goes when it is not wanted any more. */
  areaRunUpdate(run: Scene): void {
    const wanted = Boolean(this.game.shl.wantsTips);
    if (wanted === (this.run === run)) return;
    if (!wanted) {
      this.leave(true);
      this.game.crib.push(this.s);
    } else {
      this.leave(false);
      run.area.push(this.s);
      run.beh[ID] = this;
      run.props[ID] = this.s;
      this.run = run;
      this.redraw();
    }
    run.numberSprites();
  }
  private leave(onScreen: boolean): void {
    const { run, s } = this, { crib } = this.game;
    this.run = null;
    if (!run) { if (crib.includes(s)) crib.splice(crib.indexOf(s), 1); return; }
    if (onScreen) run.xstage?.fixStage(s as never);
    run.areaRemove(s);
    delete run.beh[ID];
    delete run.props[ID];
  }
  private redraw(): void { Object.assign(this.s, { xsDirty: true, xsWhole: true }); }

  // ---------------------------------------------------------------- which one

  /** Not every tip is for this edition of the game, for cats and for dogs, and for where the player is. */
  private isFor(tip: Tip): boolean {
    const { fullGame: full, product: species, place: place } = this.game.shl;
    if ([tip.kind, tip.edition, tip.species, tip.place].includes(-1)) return false;
    if ((tip.edition === 1 && !full) || (tip.edition === 2 && full)) return false;
    if ((tip.species === 1 && !species) || (tip.species === 2 && species === 1)) return false;
    return !(tip.place in PLACES) || PLACES[tip.place] === place;
  }
  /**
   * CH-12: some garments have a line for dogs or for cats, and after it one for all. The first is for when the player's
   * pets that are out are all of that kind; the game never came to the second.
   */
  suited(tips: readonly Tip[]): readonly Tip[] {
    const [first] = tips, forAll = tips.find((tip) => tip.species === 0);
    if (!this.bySpecies || !forAll || (first!.species !== FOR_DOGS && first!.species !== FOR_CATS)) return tips;
    const pets = this.game.allPets().filter((b) => !b.freed && !b.amIHostChar());
    const suits = pets.length > 0 && pets.every(({ pet }) => (first!.species === FOR_DOGS ? pet.isDogz : pet.isCatz));
    return suits ? tips : [forAll];
  }
  private show(tip: Tip): void {
    this.tip = tip;
    this.left = tip.frames;
    this.blinks = 0;
    this.fit();
    this.redraw();
  }

  runAlways(run: Scene, s: SceneSprite): void {
    endFrame(s);
    if (this.waiting && this.left < Math.max(1, (this.tip?.frames ?? 0) - AT_LEAST) && this.isFor(this.waiting)) {
      this.show(this.waiting);
      this.waiting = null;
    }
    if (this.left === 0) { this.pickGeneral(run); return; }
    this.left = Math.max(0, this.left - 1);
    if (this.blinks < BLINKS) { this.blinks++; this.redraw(); }
  }
  /** The next that is good for here. Each time they are through they are shuffled. */
  private pickGeneral(run: Scene): void {
    const { general } = this, { length } = general, chance = draws(run, 'tips');
    for (let i = 0; i < 4 * length + 2; i++) {
      if (this.next === 0) {
        for (let k = 0; k < length; k++) {
          const a = chance.int(length), b = chance.int(length);
          [general[a], general[b]] = [general[b]!, general[a]!];
        }
      }
      this.next = (this.next + 1) % length;
      const tip = general[this.next]!;
      if (this.isFor(tip) && chance.int(tip.oneIn) === 0) { this.show(tip); return; }
    }
    this.show(general[0]!);
  }

  // ---------------------------------------------------------------- how it looks

  update(_run: Scene, s: SceneSprite): void {
    s.z = IN_FRONT_OF_ALL;
    s.flag = true;
    const [left, , right, bottom] = this.game.shl.gameRect, rect: Rect = [left, bottom - HEIGHT, right, bottom];
    if (rect.every((v, i) => v === s.rect[i])) return;
    Object.assign(s.vars, { moved: true, grabRect: [0, 0, 0, 0] });
    s.rect = rect;
    this.fit();
    this.redraw();
  }

  private get font(): Font { return { size: -this.size, bold: false }; }
  /** As large as there is room for, starting from the last one's size. */
  private fit(): void {
    if (!this.tip) return;
    const [left, top, right, bottom] = this.s.rect, isRoomy = this.game.shl.place !== 0 && this.game.shl.place !== 1;
    const width = right - left - 2 * MARGIN - (isRoomy ? 0 : MORE_MARGIN), height = bottom - top - 2 * MARGIN - EDGE;
    const over = (): boolean => { const [w, h] = textSize(this.tip!.text, this.font); return w > width || h > height; };
    const within = (): boolean => { const [w, h] = textSize(this.tip!.text, this.font); return w < width && h < height; };
    if (over()) { while (this.size > SMALLEST) { this.size--; if (within()) return; } }
    else if (within()) while (this.size < LARGEST) { this.size++; if (over()) { this.size--; return; } }
  }

  drawOps(): CasePart[] {
    const [left, top, right, bottom] = this.s.rect;
    if (right <= left || bottom <= top) return [];
    const parts: CasePart[] = [['fill', [left, top, right, bottom], Colour.edge]];
    if (!this.tip) return parts;
    const bar: Rect = [left, top + EDGE, right, bottom], { text } = this.tip;
    parts.push(['fill', bar, Colour.bar]);
    if (this.blinks >= BLINKS || !isHiddenIn(this.blinks + 1)) parts.push(['text', { text, rect: centred(textSize(text, this.font), bar), color: Colour.text, bg: Colour.bar, font: this.font }]);
    return parts;
  }
}

/** What this version does not have: the tips about it are left out (CH-03). */
const NOT_HERE = /\bpassword protection\b|\bOnline Help\b|Songz folder/;

export async function makeTipsBar(game: Game, io: Parameters<typeof globalTips>[0]): Promise<TipsBar> {
  const { fixes, manifest } = game;
  const general = await globalTips(io, 'BCYCLE_GLOBAL', fixes), global = await globalTips(io, 'BEVENT_GLOBAL', fixes);
  const isHere = ({ text }: Tip): boolean => !isOn(fixes, 'CH-03') || !NOT_HERE.test(text);
  const bar = new TipsBar(game, game.newSessionId(NUMBERS_FROM), general.filter(isHere), global, await loadBreedTips(io, manifest as never, fixes));
  bar.isHere = isHere;
  bar.bySpecies = isOn(fixes, 'CH-12');
  return bar;
}
