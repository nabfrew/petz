// Paint: a paint can gives all balls and spots of one kind of fur another colour, and keeps their shades. Balls that
// only carry clothes, and the clothes, are never painted.
import { HEAD_AREAS, Area } from '../looks/body-parts';
import { FUR_COLOURS, MOST_BALLS, type Looks } from '../looks/looks';
import type { ScriptPlayer } from '../body/script-player';
import { hasShades, shadeOf } from './colours';
import type { BodyDrawer } from './drawer';
import type { BallzBody } from '../body/ballz-body';
import { turnWithBall } from './turning';

type Painted = Pick<BodyDrawer, 'L' | 'xb' | 'scene' | 'textures' | 'rebuildScene'>;
type PaintedBody = BallzBody & Required<Pick<BallzBody, 'recolored' | 'groupColor'>>;

/** The paint of a pet as it is saved. */
export interface SavedColours {
  /** 1: there is something in here. */
  isThere: number;
  /** 1: but it is not shown. */
  unseen: number;
  /** The eyelids' colour. Colours here are without a sign: -1, none, is the largest number. */
  lids: number;
  /** Is each ball painted? */
  painted: ArrayLike<number>;
  /** Of each kind of fur, and of each ball. */
  furs: number[];
  balls: number[];
}

/** What has no shade of its own gets this one. */
const PLAIN_SHADE = 2;
/** Each colour of a paint can is a family of ten shades: the third is that of spots and eyelids. */
const shadeOfPaint = (colour: number, shade: number): number => 10 * colour + 10 + shade;
/** A texture that is only a pattern, in the colour of what it is on. */
const PATTERN = 1;

function paintOf(xb: BallzBody): PaintedBody {
  xb.recolored ??= new Array<number>(MOST_BALLS).fill(0);
  xb.groupColor ??= new Array<number>(FUR_COLOURS).fill(-1);
  return xb as PaintedBody;
}

const isForClothes = (L: Looks, ball: number): boolean => {
  const area = L.bodyArea[ball];
  return area === Area.Extra || area === Area.ExtraHead || !!L.clothing?.flags?.[ball];
};

/** The texture a ball has now. Of a painted one it must be a pattern that takes the ball's colour: its own, or the body's first. */
export function ballTexture(L: Looks, xb: BallzBody, ball: number): number {
  const own = L.ballTexture[ball]!;
  if (!xb.recolored?.[ball] || isForClothes(L, ball)) return own;
  const kind = L.textureList[own]?.flag;
  if (kind === undefined) return -1;
  return kind === PATTERN ? own : (L.textureList[0]?.flag ?? 0) > 0 ? 0 : -1;
}

/** `colour`: -1 takes the paint off. In a screen saver nobody paints. */
export function paintBall({ L, xb }: Painted, ball: number, colour: number, screenSaver = false): void {
  const { recolored } = paintOf(xb);
  if (screenSaver || isForClothes(L, ball)) return;
  recolored[ball] = colour < 0 ? 0 : 1;
  L.color[ball] = colour < 0 ? L.baseColor[ball]! : colour;
}

/** `colour`: one of the paint can's, 0 to 14; -1: its own again. */
export function paintFur(drawer: Painted, kind: number, colour: number, screenSaver = false): void {
  if (kind === -1) return;
  const { L, xb } = drawer, paint = colour < 0 ? -1 : shadeOfPaint(colour, PLAIN_SHADE);
  paintOf(xb).groupColor[kind] = paint;
  for (let b = 0; b < L.numBallz + L.numAddBallz; b++) {
    if (L.group[b] !== kind) continue;
    const base = L.baseColor[b]!;
    paintBall(drawer, b, colour < 0 ? -1 : shadeOfPaint(colour, hasShades(base) ? shadeOf(base) : PLAIN_SHADE), screenSaver);
  }
  if (kind === L.eyelidColor[2]) L.eyelidColor[0] = paint >= 0 ? paint : L.eyelidColor[1]!;
}

/** The kind of fur that a ball has. */
export function paintFurOfBall(drawer: Painted, ball: number, colour: number, screenSaver = false): void {
  const kind = drawer.L.group[ball]!;
  if (kind >= 0) paintFur(drawer, kind, colour, screenSaver);
}

interface Hit { hitTest(rect: readonly number[], at: readonly number[]): number; readonly vm: Pick<ScriptPlayer, 'nbs'>; readonly pet: { readonly drawer: BodyDrawer } }

/** Which kind of fur is under a point of the screen, that of a spot before its ball's; -1: the pet is not there. */
export function furAt(brain: Hit, rect: readonly number[], [x, y]: readonly number[]): number {
  const n = brain.hitTest(rect, [x!, y!]);
  if (n < 0) return -1;
  const { xb, L, scene } = brain.pet.drawer, spots = scene.balls[n]?.paints ?? [], count = Math.min(L.paintBallz[n]!.length, spots.length);
  if (count > 0) {
    const s = brain.vm.nbs, { balls, bbox, radii } = xb.getCartesian(s), [bx, by, , tip, turn, lean] = balls[n]!, r = radii[n]!;
    const cx = bx! + rect[0]! - bbox[0]!, cy = by! + rect[1]! - bbox[1]!, around = [cx - r, cy - r, cx + r, cy + r];
    const ball = { rot: [tip!, turn!, lean!], head: (n < xb.nb || xb.addActive[n - xb.nb]! > 0) && HEAD_AREAS.has(xb.area(n)) };
    const body = { rot: [s.rot, s.tilt, s.roll, s.after_tilt], head: s.head };
    for (let i = count - 1; i >= 0; i--) {
      const spot = spots[i]!, [{ rect: q }, v] = spot.update(2 * r - 1);
      turnWithBall(v, ball, body);
      if (spot.calcBounds(v, around) && q[0]! <= x! && x! < q[2]! && q[1]! <= y! && y! < q[3]!) return spot.group;
    }
  }
  return L.group[n]!;
}

/** The scene that is drawn gets the colours of the looks. */
export function showPaint({ L, xb, scene }: Painted): void {
  const { recolored, groupColor } = paintOf(xb);
  scene.balls.forEach((ball, b) => {
    ball.color = L.color[b]!;
    ball.recoloured = !!recolored[b];
    ball.tex = scene._textures[ballTexture(L, xb, b)] ?? null;
  });
  scene.group_color = [...groupColor];
  scene.eyelid_color = L.eyelidColor[0]!;
}

/** Does something to the colours while nothing is worn: clothes have changed some of them. */
function undressed(drawer: Painted, change: () => void): void {
  const { clothing } = drawer.L, was = clothing?.takeOffAll();
  change();
  if (was) clothing!.putOnAll(drawer);
}

function clean({ L, xb }: Painted): void {
  const { recolored, groupColor } = paintOf(xb);
  recolored.fill(0);
  groupColor.fill(-1);
  L.baseColor.forEach((c, b) => { L.color[b] = c; });
  L.eyelidColor[0] = L.eyelidColor[1]!;
}

export function takeOffPaint(drawer: Painted): void {
  undressed(drawer, () => clean(drawer));
  showPaint(drawer);
}

type Kept = Painted & { savedColors: SavedColours | null };

export function savePaint(drawer: Kept): SavedColours {
  let saved!: SavedColours;
  undressed(drawer, () => {
    const { L } = drawer, { recolored, groupColor } = paintOf(drawer.xb);
    saved = { isThere: 1, unseen: 0, lids: L.eyelidColor[0]! >>> 0, painted: Uint8Array.from(recolored), furs: groupColor.map((c) => c >>> 0), balls: L.color.map((c) => c >>> 0) };
  });
  showPaint(drawer);
  return drawer.savedColors = saved;
}

/** `saved`: null, or with nothing in it: the paint goes. */
export function loadPaint(drawer: Kept, saved: SavedColours | null): void {
  drawer.savedColors = saved;
  undressed(drawer, () => {
    clean(drawer);
    if (!saved?.isThere || saved.unseen) return;
    const { L } = drawer, { recolored, groupColor } = paintOf(drawer.xb), lids = saved.lids | 0;
    if (lids >= 0) L.eyelidColor[0] = lids;
    saved.furs.slice(0, FUR_COLOURS).forEach((c, kind) => { groupColor[kind] = c | 0; });
    for (let b = 0; b < Math.min(MOST_BALLS, saved.painted.length); b++) {
      recolored[b] = saved.painted[b]!;
      if (recolored[b] && b < saved.balls.length) L.color[b] = saved.balls[b]! | 0;
    }
  });
  showPaint(drawer);
}
