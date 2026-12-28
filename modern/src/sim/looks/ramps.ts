// The colours fur can have: from 10 on the palette has fourteen ramps, each ten shades of one colour from light to
// dark. The colours outside of them (black among them) have no shades.

const FIRST = 10, SHADES = 10, RAMPS = 14;
export const BLACK = 244, WHITE = 248;

export const isShade = (colour: number): boolean => colour >= FIRST && colour < FIRST + RAMPS * SHADES;
/** Which ramp a colour is in; the first for those in none. */
export const rampOf = (colour: number): number => (isShade(colour) ? Math.trunc((colour - FIRST) / SHADES) : 0);
/** How dark a colour is, 0..9; 0 for those without shades. */
export const shadeOf = (colour: number): number => (isShade(colour) ? (colour - FIRST) % SHADES : 0);
export const shade = (ramp: number, dark: number): number => FIRST + ramp * SHADES + dark;
/** The lightest shade of a colour. */
export const lightest = (colour: number): number => (isShade(colour) ? shade(rampOf(colour), 0) : colour);
export const sameRamp = (a: number, b: number): boolean => isShade(a) && isShade(b) && rampOf(a) === rampOf(b);
/** The same colour, shades aside. */
export const alike = (a: number, b: number): boolean => a === b || sameRamp(a, b);
