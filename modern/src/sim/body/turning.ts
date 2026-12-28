// Turning places in space, in whole numbers. x is to the right, y down, z away from the viewer; angles are 256 to a
// full turn. A turn by nothing changes nothing, not even by rounding.
import { cosT, sinT } from '../math/petmath';
import { whole256ths } from './rounding';

/** x, y, z. Changed in place. */
export type Place = [x: number, y: number, z: number];

/** Round the upright axis: to face another way. */
export function turnAboutY(p: Place, angle: number): void {
  if (!angle) return;
  const c = cosT(angle), s = sinT(angle), x = p[0], z = p[2];
  p[0] = whole256ths(x * c + z * s);
  p[2] = whole256ths(z * c - x * s);
}
/** Round the axis from the viewer: to lean to a side. */
export function turnAboutZ(p: Place, angle: number): void {
  if (!angle) return;
  const c = cosT(angle), s = sinT(angle), x = p[0], y = p[1];
  p[0] = whole256ths(x * c + y * s);
  p[1] = whole256ths(y * c - x * s);
}
/** Round the axis across the screen: to tip forward. */
export function turnAboutX(p: Place, angle: number): void {
  if (!angle) return;
  const c = cosT(angle), s = sinT(angle), y = p[1], z = p[2];
  p[1] = whole256ths(y * c + z * s);
  p[2] = whole256ths(z * c - y * s);
}

/** What the head does by itself, about the neck: `[turn, tilt, cock]`. */
export function turnHead(p: Place, head: readonly number[], neck: Readonly<Place>): void {
  p[0] -= neck[0]; p[1] -= neck[1]; p[2] -= neck[2];
  turnAboutZ(p, head[2]!);
  turnAboutX(p, head[1]!);
  turnAboutY(p, head[0]!);
  p[0] += neck[0]; p[1] += neck[1]; p[2] += neck[2];
}

/** The same turns with nothing rounded, for drawing (rounding.ts). */
export const finely = {
  aboutY(p: Place, angle: number): void {
    const a = angle * (Math.PI / 128), c = Math.cos(a), s = Math.sin(a), x = p[0], z = p[2];
    p[0] = x * c + z * s; p[2] = z * c - x * s;
  },
  aboutZ(p: Place, angle: number): void {
    const a = angle * (Math.PI / 128), c = Math.cos(a), s = Math.sin(a), x = p[0], y = p[1];
    p[0] = x * c + y * s; p[1] = y * c - x * s;
  },
  aboutX(p: Place, angle: number): void {
    const a = angle * (Math.PI / 128), c = Math.cos(a), s = Math.sin(a), y = p[1], z = p[2];
    p[1] = y * c + z * s; p[2] = z * c - y * s;
  },
};
