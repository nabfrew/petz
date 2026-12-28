// Draws a body: its balls from the farthest to the nearest, each with what belongs to it. `drawParts`
// says what comes when, for the game's picture and the sharp one alike; `drawBody` draws the game's.
import { isOn, type Fixes } from '@/core/fixes';
import { fixesOf } from '../context';
import { atanAngle, tdiv } from '../math/petmath';
import { hasShades, shaded } from './colours';
import { drawDisc, drawLid, type Disc, type Scroll } from './discs';
import { eyeOf, grown, isEye, isIris, type Lid } from './eyes';
import { bandOf, drawBand, drawWhisker, twitched, twitches, type Band } from './limbs';
import type { Picture } from './picture';
import { roughness, type PortRng } from './rough';
import type { BodyBall, BodyScene, DrawingMemory, Limb, StackMode } from './scene';
import type { Spot, SpotMemory } from './spots';
import { turnWithBall, type Vector } from './turning';

/** Who draws the parts. Places and sizes are in units, `scale` to a game pixel, as those of the scene's balls. */
export interface Artist {
  readonly scale: number;
  /** Something round; `within`: only where that is. `seed` stands for the thing. False: it was too far off, and so is what lies on it. */
  disc(disc: Disc, within: Disc | null, seed: number): boolean;
  lid(eye: Disc, lid: Lid): void;
  limb(band: Band, limb: Limb, n: number): void;
  whisker(from: BodyBall, to: BodyBall, colour: number, n: number): void;
  stacked(sprite: unknown, mode: StackMode): void;
  clip(): void;
  /** How far the texture of a ball is moved by the ball's turning. */
  scrollOf(n: number, ball: BodyBall): Scroll | null;
  /** The same for a textured spot on it. */
  moveSpot(n: number, spot: Spot): void;
  /** Where a spot was last (Spot.place). */
  lastOf(spot: Spot): SpotMemory | null;
}

/** The parts of the body that make the head. */
const HEAD = new Set([8, 11, 12, 14, 15, 16, 17, 18, 20]);
/** Balls that only mark a place: where a whisker ends. */
const MARK = 14;
/** Smaller balls show no spots. */
const SPOTTED = 4;
/** Each ball has so many numbers for what is on it: itself, its iris, its spots. */
const SEEDS = 1024;

export function drawParts(scene: BodyScene, artist: Artist): void {
  const { balls, lines, order, zshade, stacked, clip, state } = scene, { scale } = artist;
  balls.forEach((b, i) => { b.shade = zshade[i]!; });
  const limbDone = new Array<boolean>(lines.length).fill(false), ballDone = new Array<boolean>(balls.length).fill(false);
  const drawLimbs = (of: BodyBall): void => {
    for (let i = of.line_list.length - 1; i >= 0; i--) {
      const n = of.line_list[i]!, limb = lines[n]!;
      if (limbDone[n] || (limb.after && !(ballDone[limb.start] && ballDone[limb.end]))) continue;
      const band = bandOf(limb, balls[limb.start]!, balls[limb.end]!, scale);
      if (band) artist.limb(band, limb, n);
      limbDone[n] = true;
    }
  };
  const drawStacked = (sprite: unknown, mode: StackMode): void => { if (sprite !== null && sprite !== undefined) artist.stacked(sprite, mode); };

  let headBalls = 0, clipped = false;
  for (const n of order) {
    const ball = balls[n]!;
    if (stacked && HEAD.has(ball.area)) {
      headBalls++;
      if (headBalls === 1) drawStacked(stacked.one, 1);
      if (headBalls === stacked.headTotal) drawStacked(stacked.one, 2);
    }
    if (!ball.active || isIris(scene, n)) continue;
    if (ball.omit) { drawStacked(stacked?.arr[n], 0); continue; }
    if (ball.r <= 0 || ball.area === MARK) continue;
    if (clip && !clipped && ball.z < clip.threshold) { clipped = true; artist.clip(); }

    drawLimbs(ball);
    const eye = isEye(scene, n), colour = eye ? ball.color : shaded(ball.color, ball.shade), textured = ball.tex !== null && hasShades(colour);
    const disc: Disc = { ...grown(ball, eye ? state.eye_grow : 0, scale), edge: ball.type, colour, outline: ball.outline, rough: ball.fuzz + ball.extra_fuzz,
      texture: textured ? ball.tex : null, scroll: textured ? artist.scrollOf(n, ball) : null };
    if (artist.disc(disc, null, n * SEEDS)) {
      if (disc.size >= SPOTTED * scale) drawSpots(scene, artist, n, disc);
      if (eye) {
        const { iris, lid } = eyeOf(scene, n, disc, scale);
        artist.disc(iris, disc, n * SEEDS + 1);
        if (lid) artist.lid(disc, lid);
      }
      for (let i = ball.whisker_list.length - 1; i >= 0; i--) { const w = ball.whisker_list[i]!; artist.whisker(ball, balls[w.end]!, w.color, i); }
    }
    ballDone[n] = true;
    drawStacked(stacked?.arr[n], 0);
    drawLimbs(ball);                                          // those that come over their balls
  }
  if (clip && !clipped) artist.clip();
}

/** The spots of ball `n`, which is drawn as `on`. */
function drawSpots(scene: BodyScene, artist: Artist, n: number, on: Disc): void {
  const ball = scene.balls[n]!, { paints } = ball;
  for (let i = paints.length - 1; i >= 0; i--) {
    const spot = paints[i]!, { group, looks } = spot, v = turnWithBall<Vector>(spot.fromMiddle(on.size), ball, scene.state, artist.scale);
    const painted = group >= 0 ? scene.group_color[group] ?? -1 : -1, colour = shaded(painted >= 0 ? painted : looks.color, ball.shade);
    const texture = hasShades(colour) ? scene._textures[looks.texture] ?? null : null, last = artist.lastOf(spot);
    if (texture) artist.moveSpot(n, spot);
    const place = spot.place(on, v, artist.scale, last);
    if (!place) continue;
    const disc = spot.disc(place, colour);
    disc.texture = texture;
    artist.disc(disc, on, n * SEEDS + 2 + i);
    if (last && !looks.front) Object.assign(last, { x: disc.x, y: disc.y, size: disc.size });       // (it may have been made smaller)
  }
}

/** Draws it into the game's own picture. */
class GameArtist implements Artist {
  readonly scale = 1;
  private readonly fixes: Fixes;
  /** A ball drawn so far has a texture that turns with it. */
  private turning = false;

  constructor(private readonly picture: Picture, private readonly scene: BodyScene, private readonly rng: PortRng, private readonly memory: DrawingMemory) {
    this.fixes = fixesOf(rng);
  }

  disc(disc: Disc, within: Disc | null): boolean { return drawDisc(this.picture, disc, within); }
  lid(eye: Disc, { closed, angle, colour }: Lid): void { drawLid(this.picture, eye, closed, angle, colour); }
  limb(band: Band, limb: Limb): void { drawBand(this.picture, band, limb, this.memory.lines, roughness(this.rng, 'limbs'), this.fixes); }
  whisker(from: BodyBall, to: BodyBall, colour: number): void {
    const { x, y } = from;
    if (x === to.x && y === to.y) return;
    const tip = twitches(this.scene.tick) ? twitched(x, y, to.x, to.y, roughness(this.rng, 'whiskers').int(6)) : [to.x, to.y] as const;
    drawWhisker(this.picture, x, y, tip[0], tip[1], colour);
  }
  stacked(sprite: unknown, mode: StackMode): void {
    const { picture, memory: { record } } = this, draw = (): void => this.scene.stacked!.draw(picture.canvas(), sprite, mode);
    if (!record) { draw(); return; }
    // (a body is drawn sharp itself)
    if (!(sprite as { petDraw?: unknown }).petDraw) { record.push({ sprite, mode, patch: picture.changesOf(draw) }); return; }
    record.push({ sprite, mode, patch: null });
    draw();
  }
  clip(): void { this.scene.clip!.fn(); }

  scrollOf(n: number, ball: BodyBall): Scroll | null {
    this.turning = !!ball.tex_rotate;
    if (!ball.tex_rotate) return null;
    const { texrot } = this.memory;
    let known = texrot.get(n);
    if (!known) texrot.set(n, known = { dx: 0, dy: 0, acc: [0, 0], axes: [[256, 0, 0], [0, 256, 0], [0, 0, 256]] });
    const axes = ([[256, 0, 0], [0, 256, 0], [0, 0, 256]] as [Vector, Vector, Vector]).map((v) => turnWithBall(v, ball, this.scene.state));
    // where the point that was in front is now
    const [x, y, z] = [0, 1, 2].map((j) => tdiv(known.axes.reduce((sum, was, i) => sum + was[2] * axes[i]![j]!, 0), 256)) as Vector;
    known.dx = atanAngle(x, z); known.dy = atanAngle(y, z);
    known.acc[0] += known.dx; known.acc[1] += known.dy;
    known.axes = axes;
    return known.acc;
  }

  moveSpot(n: number, spot: Spot): void {
    const turned = this.memory.texrot.get(n), { scroll } = spot.looks;
    // (the original asks whether any ball so far turns its texture; a ball that has lost its texture still moves its spots')
    if (turned && this.turning) { scroll[0] += turned.dx; scroll[1] += turned.dy; }
  }

  lastOf(spot: Spot): SpotMemory | null { return isOn(this.fixes, 'OB-530') ? null : spot.looks.mem; }
}

/** `rng`: the faithful version's, which knows the session. */
export const drawBody = (scene: BodyScene, picture: Picture, rng: PortRng, memory: DrawingMemory): void =>
  drawParts(scene, new GameArtist(picture, scene, rng, memory));

/** The parts of `rect` outside of `opening`, for the clip of a body that is held in front of something. */
export function aroundOpening(rect: readonly number[], opening: readonly number[]): number[][] {
  const [l, t, r, b] = rect as [number, number, number, number], [ol, ot, or, ob] = opening as [number, number, number, number];
  return [[l, t, r, ot], [l, ob, r, b], [l, ot, ol, ob], [or, ot, r, ob]]
    .map(([a, c, d, e]) => [Math.max(a!, l), Math.max(c!, t), Math.min(d!, r), Math.min(e!, b)])
    .filter(([a, c, d, e]) => a! < d! && c! < e!);
}
