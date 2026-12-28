// Eyes: an iris that looks around on a ball, and the eyelid over both.
import { atanAngle, normAngle, tdiv, xround } from '../math/petmath';
import { around, type Disc } from './discs';
import type { BodyBall, BodyScene } from './scene';
import { turnWithBall, type Vector } from './turning';

export interface Lid { closed: number; angle: number; colour: number }

const length = (x: number, y: number): number => Math.sqrt(x * x + y * y);

/** The iris and, unless the eye is wide open, the lid of eye ball `n`, which is drawn as `eye`. */
export function eyeOf(scene: BodyScene, n: number, eye: Disc, scale: number): { iris: Disc; lid: Lid | null } {
  const { balls, state } = scene, second = n === scene.eyes[1], ball = balls[n]!, own = balls[scene.irises[second ? 1 : 0]]!;
  let dx = state.look_mode === 2 ? 0 : own.x - ball.x, dy = state.look_mode === 2 ? 0 : own.y - ball.y;
  if (state.look_mode === 1) { dx += state.look[0]!; dy += state.look[1]!; }
  const far = length(dx, dy);
  if (far > ball.r) { const k = ball.r / far; dx = Math.trunc(dx * k); dy = Math.trunc(dy * k); }
  const iris: Disc = { ...around(ball.x + dx, ball.y + dy, own.r, scale), edge: own.type, colour: own.color, outline: own.outline, rough: own.fuzz, texture: null, scroll: null };

  const share = Math.max(0, Math.min(100, second ? state.lid1 : state.lid0));
  if (share === 0) return { iris, lid: null };
  const slant = tdiv((second ? state.lidoff1 : -state.lidoff0) * (100 - share), 100), lid = lidTurn(scene, share, slant);
  const height = tdiv((eye.size + scale) * lid.share, 100);
  // the iris is pushed down by the lid
  const turn = lid.angle * (2 * Math.PI * 0.00390625), sin = Math.sin(turn), up = -Math.cos(turn), under = -(height - ball.r + dy * up + dx * sin);
  if (under < 0) { iris.x += xround(under * sin); iris.y += xround(under * up); }
  return { iris, lid: { closed: height - scale, angle: normAngle(128 - lid.angle), colour: scene.eyelid_color } };
}

/** From where a lid comes down on a turned head (0: from above), and how far, in percent: seen from above an eye looks more closed. */
function lidTurn(scene: BodyScene, share: number, slant: number): { angle: number; share: number } {
  const { balls, state, eyes } = scene;
  const axis = (v: Vector): Vector => {
    const [a, b] = eyes.map((e) => turnWithBall<Vector>([...v], balls[e]!, state)) as [Vector, Vector];
    return [tdiv(a[0] + b[0], 2), tdiv(a[1] + b[1], 2), tdiv(a[2] + b[2], 2)];
  };
  const down = axis([0, 256, 0]), right = axis([256, 0, 0]);
  const tilt = atanAngle(down[2], xround(length(down[0], down[1]))) * 4, lying = Math.abs(tilt);
  // of an upright head by its height, of a lying one by its width, between the two something of both
  const byHeight = atanAngle(down[0], down[1]), byWidth = atanAngle(right[1], right[0]);
  let angle = lying <= 64 ? -byHeight : lying >= 192 ? byWidth : tdiv(byWidth * lying - (256 - lying) * byHeight, 256);
  if (Math.abs(slant) > 9) angle += slant;
  else {
    // a small slant grows with the head's turn to the side
    const turned = atanAngle(right[2], xround(length(right[0], right[1])));
    const more = tdiv(((slant > 0 ? turned : -turned) + 27) * slant, 27) - tdiv(turned, 3);
    angle += more;
    if (more > 0) share = xround((3 * more * (100 - share) * (100 - share) * Math.fround(1 / 640000) + 1) * share);
  }
  return { angle: normAngle(angle), share: Math.max(1, Math.min(100, share + tdiv((100 - share) * tilt, 256))) };
}

export const isEye = (scene: BodyScene, n: number): boolean => scene.eyes.includes(n);
export const isIris = (scene: BodyScene, n: number): boolean => scene.irises.includes(n);
/** For balls of an eye: how much the player's look makes it larger. */
export const grown = (ball: BodyBall, by: number, scale: number): Pick<Disc, 'x' | 'y' | 'size'> => around(ball.x, ball.y, ball.r + by, scale);
