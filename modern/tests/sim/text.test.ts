import { describe, expect, test } from 'vitest';
import type { Fixes } from '@/core/fixes';
import { Rng } from '@/core/random';
import { buttonText, canvasPainter, centred, fillRect, lineText, petName, textSize, written } from '@/sim/draw/text';

const someText = (r: Rng, most: number): string => String.fromCharCode(...Array.from({ length: r.int(most) }, () => r.range(32, 255)));
const someRect = (r: Rng, wide: number, high: number): number[] => { const x = r.range(-20, 300), y = r.range(-20, 300); return [x, y, x + r.int(wide), y + r.int(high)]; };

/** A page whose letters are filled boxes. */
const page = () => ({ createElement: () => {
  const canvas = { width: 0, height: 0 }, box = { data: [] as number[] };
  return { getContext: () => ({ canvas, font: '', textBaseline: '', fillText() {}, getImageData: (_x: number, _y: number, w: number, h: number) => {
    box.data = Array.from({ length: 4 * w * h }, (_, i) => (i % 4 === 3 && Math.floor(i / 4) % w >= 4 && Math.floor(i / 4) % w < w - 4 ? 255 : 0));
    return box;
  } }) };
} }) as unknown as Document;

describe('texts in the picture', () => {
  test('a name that is too long for its button gets small letters, then loses its end', () => {
    const button = [0, 0, 120, 30], icon = [0, 0, 40, 30];
    expect([buttonText('Tom', button, icon, 0), buttonText('Bartholomew', button, icon, 0), buttonText('Bartholomew the Great', button, icon, 0)].map((c) => [c.text, c.font.size]))
      .toEqual([['Tom', 1], ['Bartholomew', 1], [expect.stringMatching(/^Bart.*\.\.$/), 0]]);
    expect(buttonText(null, button, icon, 2).text).toBe('Pick A Pet');
  });

  test('a rectangle is filled as far as there is a picture', () => {
    const canvas = { W: 4, H: 3, img: new Uint8Array(12) };
    fillRect(canvas, [2, -5, 9, 2], 7);
    expect([...canvas.img]).toEqual([0, 0, 7, 7, 0, 0, 7, 7, 0, 0, 0, 0]);
  });

  test('a pet without a name yet has an empty one', () => {
    expect([petName({}), petName({ loadinfo: { name: [84, 111, 109, 0, 120] } }), petName({ loadinfo: { name: [84] } })]).toEqual(['', 'Tom', 'T']);
  });

  test('OB-200: "&" is part of a name', () => {
    expect([written('Tom & Co', {}), written('A&&B&', {}), written('A&B', {})]).toEqual([{ text: 'Tom  Co', underlined: 4 }, { text: 'A&B', underlined: -1 }, { text: 'AB', underlined: 1 }]);
    expect(written('Tom & Co', { 'OB-200': true })).toEqual({ text: 'Tom & Co', underlined: -1 });
    const width = (fixes: Fixes): number => {
      const canvas = { W: 200, H: 20, img: new Uint8Array(4000) };
      canvasPainter(fixes, page())(canvas, { text: 'A&B', rect: [0, 0, 200, 20], color: 9, bg: -1, font: { size: 1, bold: true } });
      return canvas.img.subarray(5 * 200, 6 * 200).filter((c) => c === 9).length;
    };
    const wide = (text: string): number => textSize(text, { size: 1, bold: true })[0];
    expect([width({}), width({ 'OB-200': true })]).toEqual([wide('AB'), wide('A&B')]);
  });

  test('are where the faithful version has them, and as wide', async () => {
    const port: any = await import('@port/textdraw.js');
    const r = new Rng(3), place = ({ text, rect, color, bg, font }: any) => [text, rect.map((v: number) => v + 0), color, bg, font.size];
    for (let i = 0; i < 3000; i++) {
      const text = someText(r, 40), size = r.pick([0, 1, 2, 3, ...Array.from({ length: 13 }, (_, k) => -12 - k)]), flags = size < 0 ? 0 : 1, rect = someRect(r, 200, 60), icon = someRect(r, 60, 60), up = r.int(60);
      expect(textSize(text, { size, bold: flags === 1 })).toEqual([...port.textExtent(text, port.getHFont(flags, size))]);
      expect(centred([up, size + 24], icon)).toEqual(port.centreOn([0, 0, up, size + 24], icon).map((v: number) => v + 0));
      if (rect[2] !== (i % 9 ? icon[2] : rect[0])) expect(place(buttonText(i % 9 ? text : null, rect, icon, i % 3)), text).toEqual(place(port.buttonText(i % 9 ? text : null, rect, icon, i % 3)));
      expect(place(lineText(text, rect, up)), text).toEqual(place(port.lineText(text, rect, up)));
      const [shown, line] = port.prefix(text);
      expect([written(text, {}).text, written(text, {}).underlined]).toEqual([shown, line]);
    }
  });

  test('are written into the same pixels', async () => {
    const port: any = await import('@port/textdraw.js'), r = new Rng(4), painters = [port.canvasPainter(page()), canvasPainter({}, page())];
    for (let i = 0; i < 300; i++) {
      const size = r.pick([0, 1, 3, -12, -17, -24]), rect = someRect(r, 200, 40), text = someText(r, 20);
      const [a, b] = painters.map((paint, k) => {
        const canvas = { W: 250, H: 200, img: new Uint8Array(50_000) };
        const color = 5, bg = i % 2 ? 3 : -1, bold = size >= 0;
        paint(canvas, k ? { text, rect, color, bg, font: { size, bold } } : port.xDrawText(text, rect, color, bg, bold ? 1 : 0, size));
        return canvas.img;
      });
      expect(Buffer.compare(a!, b!)).toBe(0);
    }
  });
});
