// The texts the game writes into its own picture: the names of pets on the carrying case and the adoption
// board, the heart's lines, the tips bar. Here: which font, where, and how much of a text fits. The letters
// themselves come from the painter the page installs; without one nothing is written.
import { PORT_RULES, isOn, type Fixes } from '@/core/fixes';
import { tdiv } from '../math/petmath';
import { byteOf } from '../family/letters';
import type { Rect } from './region';
import { SANS, SERIF, SMALL, TIPS } from './text-widths';

/** 0 to 3: the game's sizes, all bold. Negative (-12 to -24): so many pixels high, not bold, for the tips bar. */
export interface Font { size: number; bold: boolean }

/** A text to be written: it is cut off at the rectangle, and starts at its upper left. */
export interface TextCall { text: string; rect: Rect; color: number; /** Behind the text; -1: nothing. */ bg: number; font: Font }

/** Rows of colour numbers. */
export interface Canvas { W: number; H: number; img: Uint8Array }
export type Painter = (canvas: Canvas, call: TextCall) => void;

const Size = { Small: 0, Normal: 1, SmallerThanLarge: 2, Large: 3 } as const;
const WHITE = 0xf5, TRANSPARENT = -1;

interface Letters { widths: readonly number[]; height: number; /** From the top to the line the letters stand on. */ ascent: number; css: string }
const SANS_CSS = '"MS Sans Serif", "Microsoft Sans Serif", Arial, sans-serif', SERIF_CSS = '"Times New Roman", "Liberation Serif", serif';
const normal: Letters = { widths: SANS, height: 13, ascent: 11, css: `bold 11px ${SANS_CSS}` };
const BOLD: readonly Letters[] = [
  { widths: SMALL, height: 12, ascent: 10, css: 'bold 10px Arial, "Liberation Sans", sans-serif' }, normal, normal,
  { widths: SERIF, height: 26, ascent: 21, css: `bold 24px ${SERIF_CSS}` },
];
/** The tips bar's sizes from 12 to 24: which row of letters, how high, where the line is. */
const TIP_SIZES = [[0, 13, 11], [0, 13, 11], [0, 13, 11], [0, 13, 11], [1, 16, 13], [2, 17, 13], [2, 17, 13], [3, 19, 15], [4, 20, 16], [5, 21, 16], [6, 22, 17], [7, 23, 18], [7, 23, 18]] as const;

function lettersOf(font: Font): Letters {
  if (font.size >= 0 && font.bold && BOLD[font.size]) return BOLD[font.size]!;
  const tip = font.bold ? undefined : TIP_SIZES[-font.size - 12];
  if (!tip) throw new Error(`no letters of size ${font.size}`);
  const [row, height, ascent] = tip;
  return { widths: TIPS[row]!, height, ascent, css: -font.size <= 16 ? `${height === 13 ? 11 : 13}px ${SANS_CSS}` : `${Math.round(height * 0.9)}px ${SERIF_CSS}` };
}

const WIDE = 'M'.charCodeAt(0);
/** How far the next letter is. One that the original does not have is as wide as the one it is nearest to, or as a wide one; what goes onto the letter before it takes no room. */
function widthOf(letter: string, { widths }: Letters): number {
  const code = letter.codePointAt(0)!;
  return code <= 0xff ? widths[code]! : /[\p{M}\p{Cf}]/u.test(letter) ? 0 : widths[byteOf(letter) ?? WIDE]!;
}
/** How wide and high a text is. */
export function textSize(text: string, font: Font): [width: number, height: number] {
  const its = lettersOf(font);
  let width = 0;
  for (const letter of text) width += widthOf(letter, its);
  return [width, its.height];
}

const half = (n: number): number => tdiv(n, 2);
/** A text's rectangle with its middle on that of another. */
export function centred([width, height]: readonly [number, number], [l, t, r, b]: readonly number[]): Rect {
  const x = half(l! + r!) - half(width), y = half(t! + b!) - half(height);
  return [x, y, x + width, y + height];
}

/** Of a text that is too wide the end is left out, in small letters. They sit 2 pixels lower. */
function fitted(text: string, rect: Rect, font: Font, most: number): Pick<TextCall, 'text' | 'rect' | 'font'> {
  if (textSize(text, font)[0] <= most) return { text, rect, font };
  const small: Font = { ...font, size: Size.Small }, lower: Rect = [rect[0], rect[1] + 2, rect[2], rect[3] + 2];
  if (textSize(text, small)[0] > most) {
    const room = most - textSize('..', small)[0];
    const all = [...text];
    let n = all.length - 1;
    while (n > 0 && textSize(all.slice(0, n).join(''), small)[0] > room) n--;
    text = `${n > 0 ? all.slice(0, n).join('') : text}..`;                    // (when nothing fits it is cut off at the rectangle)
  }
  return { text, rect: lower, font: small };
}

/** A button for a pet: its name to the right of its icon, or an invitation over the whole button. `press`: how far the button is down. */
export function buttonText(name: string | null, button: readonly number[], icon: readonly number[], press: number): TextCall {
  const text = name ?? 'Pick A Pet', font: Font = { size: Size.Normal, bold: true };
  const area = name === null ? button.map((v) => v + press) : [icon[2]!, button[1]! + press, button[2]!, button[3]! + press];
  const rect = centred(textSize(text, font), area), outside = area[0]! - rect[0];
  if (outside > 0) { rect[0] += outside; rect[2] += outside; }
  return { ...fitted(text, rect, font, area[2]! - area[0]!), color: WHITE, bg: TRANSPARENT };
}

/** A line of the heart, `up` above its middle. What is too wide even in smaller letters is cut off at the heart's right side. */
export function lineText(text: string, heart: readonly number[], up: number): TextCall {
  let font: Font = { size: Size.Large, bold: true };
  if (textSize(text, font)[0] > heart[2]! - heart[0]!) font = { size: Size.SmallerThanLarge, bold: true };
  const [x, y, , bottom] = centred(textSize(text, font), heart);
  return { text, rect: [x, y - up, heart[2]!, bottom - up], color: WHITE, bg: TRANSPARENT, font };
}

/** A pet's name; nothing for one that has none yet. */
export function petName(pet: { loadinfo?: { name: ArrayLike<number> } | null }): string {
  const letters = Array.from(pet.loadinfo?.name ?? []), end = letters.indexOf(0);
  return String.fromCharCode(...(end < 0 ? letters : letters.slice(0, end)));
}

// ------------------------------------------------------------------ writing

let painter: Painter | null = null;
export function setPainter(p: Painter | null): void { painter = p; }
export function writeText(canvas: Canvas, call: TextCall): void { painter?.(canvas, call); }

export function fillRect({ W, H, img }: Canvas, [l, t, r, b]: readonly number[], colour: number): void {
  const from = Math.max(l!, 0), to = Math.min(r!, W);
  if (from < to) for (let y = Math.max(t!, 0), end = Math.min(b!, H); y < end; y++) img.fill(colour, y * W + from, y * W + to);
}

/**
 * What is written of a text. The original leaves out a "&" and underlines the letter after it, as in a menu
 * (OB-200), also in a pet's name. `underlined`: the letter's place, -1: none.
 */
export function written(text: string, fixes: Fixes): { text: string; underlined: number } {
  let out = '', underlined = -1;
  if (isOn(fixes, 'OB-200')) return { text, underlined };
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '&') {
      if (++i === text.length) break;
      if (text[i] !== '&') underlined = out.length;
    }
    out += text[i];
  }
  return { text: out, underlined };
}

/** Pixels this opaque belong to a letter: the picture has no colours in between. */
const OPAQUE = 112;
/** Letters may reach over their width. */
const PAD = 4;

/** Writes with the browser's fonts, each letter as far on as the original's. */
export function canvasPainter(fixes: Fixes = PORT_RULES, doc: Document = document): Painter {
  const cp1252 = new TextDecoder('windows-1252'), known = new Map<string, readonly [x: number, y: number][]>();
  let context: CanvasRenderingContext2D | null = null;
  const letter = (c: string, its: Letters): readonly [number, number][] => {
    const { height, ascent, css } = its, key = `${c} ${css}`, had = known.get(key);
    if (had) return had;
    context ??= doc.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const w = widthOf(c, its) + 2 * PAD, pixels: [number, number][] = [];
    context.canvas.width = w; context.canvas.height = height;                // (this also clears it)
    context.font = css;
    context.textBaseline = 'alphabetic';
    context.fillText(c <= '\xff' ? cp1252.decode(Uint8Array.of(c.charCodeAt(0))) : c, PAD, ascent);
    const { data } = context.getImageData(0, 0, w, height);
    for (let i = 0; i < w * height; i++) if (data[4 * i + 3]! >= OPAQUE) pixels.push([i % w - PAD, Math.floor(i / w)]);
    known.set(key, pixels);
    return pixels;
  };
  return (canvas, call) => {
    const { W, H, img } = canvas, { text, underlined } = written(call.text, fixes), letters = lettersOf(call.font), [left, top, right, bottom] = call.rect;
    if (call.bg >= 0) {
      const [width, height] = textSize(text, call.font);
      fillRect(canvas, [left, top, Math.min(right, left + width), Math.min(bottom, top + height)], call.bg);
    }
    const x0 = Math.max(left, 0), y0 = Math.max(top, 0), x1 = Math.min(right, W), y1 = Math.min(bottom, H);
    const dot = (x: number, y: number): void => { if (x >= x0 && x < x1 && y >= y0 && y < y1) img[y * W + x] = call.color; };
    let i = 0, x = left;
    for (const c of text) {
      const width = widthOf(c, letters);
      for (const [dx, dy] of letter(c, letters)) dot(x + dx, top + dy);
      if (i === underlined) for (let k = 0; k < width; k++) dot(x + k, top + letters.ascent + 1);
      x += width;
      i += c.length;
    }
  };
}
