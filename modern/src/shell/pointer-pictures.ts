// The game's mouse pointers as those of the page.

/** From cursors.json: where it points, then two bits for each of 32 x 32 pixels, the first row first: nothing is there; it is white. */
export type PointerFile = Readonly<Record<string, readonly [x: number, y: number, clear: string, white: string]>>;
export const POINTER_SIZE = 32;

const OF_THE_COMPUTER: Readonly<Record<number, string>> = { [-100]: 'default', [-99]: 'wait', [-98]: 'ew-resize', [-97]: 'ns-resize', [-96]: 'nwse-resize', [-95]: 'nesw-resize' };

/** Red, green, blue and opacity of its pixels. */
export function pointerPixels([, , clear, white]: PointerFile[string]): Uint8ClampedArray<ArrayBuffer> {
  const bit = (digits: string, i: number): number => (parseInt(digits[i >> 2]!, 16) >> (3 - (i & 3))) & 1, out = new Uint8ClampedArray(4 * POINTER_SIZE ** 2);
  for (let i = 0; i < POINTER_SIZE ** 2; i++) if (!bit(clear, i)) out.set(bit(white, i) ? [255, 255, 255, 255] : [0, 0, 0, 255], 4 * i);
  return out;
}

/** The pointers at one size; each is made when it is first needed. */
export class PointerPictures {
  private readonly made = new Map<number, string>();
  constructor(private readonly file: PointerFile, private readonly scale: number, private readonly toUrl: (pixels: Uint8ClampedArray<ArrayBuffer>) => string) {}

  /** What the page's style says for it. */
  css(shape: number): string {
    const known = OF_THE_COMPUTER[shape] ?? this.made.get(shape);
    if (known) return known;
    const pointer = this.file[shape], css = pointer ? `url("${this.toUrl(pointerPixels(pointer))}") ${Math.floor(pointer[0] * this.scale)} ${Math.floor(pointer[1] * this.scale)}, default` : 'default';
    this.made.set(shape, css);
    return css;
  }
}
