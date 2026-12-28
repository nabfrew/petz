// The pet on a web page made with the Petz Publisher: finds its place in the page, and lets it live there. This becomes one
// ordinary script (scripts/page-player.ts), which also runs in a page that is opened from a disk.
//
// It starts by itself, stands still while nobody can see it, and is heard after the first click, as browsers want it.
import type { Pace } from '@/core/pace';
import { GameAudio } from '@/platform/audio';
import { audible } from '@/platform/sound-files';
import { canvasPainter, setPainter } from '@/sim/draw/text';
import { toyBase } from '@/sim/stage/scene-file';
import { FrameClock } from '@/shell/frame-clock';
import { PointerInput, type GameButton, type PointerPoint } from '@/shell/pointer';
import { POINTER_SIZE, PointerPictures, type PointerFile } from '@/shell/pointer-pictures';
import { ABOUT, PET, VARIABLE, WALLPAPER, filesOf, readArchive, type About } from './archive';
import { LivePet } from './live-pet';
import { PLACE } from './place';

const BUTTONS: Readonly<Record<number, GameButton | undefined>> = { 0: 'left', 2: 'right' };

async function live(canvas: HTMLCanvasElement, archive: ReadonlyMap<string, Uint8Array>): Promise<void> {
  const { width: w, height: h } = canvas, g = canvas.getContext('2d', { alpha: false });
  if (!g) throw new Error('no canvas to draw on');
  const fetchBuf = filesOf(archive), read = async (path: string): Promise<any> => JSON.parse(new TextDecoder().decode(await fetchBuf(path)));
  const { name, pace } = await read(ABOUT) as About, manifest = await read('manifest.json') as Record<string, string[]>;
  setPainter(canvasPainter() as never);
  let stop: (e: unknown) => void = () => {};
  const pet = await LivePet.start({ fetchBuf, manifest }, { size: [w, h], pet: archive.get(PET)!, wallpaper: archive.get(WALLPAPER) ?? null, seed: Math.floor(Math.random() * 0x7fff), pace: pace as Pace, onError: (e) => stop(e) });
  const audio = new GameAudio(manifest, (toy) => toyBase({ fetchBuf, manifest } as never, toy), true, undefined, undefined, fetchBuf), clock = new FrameClock(pet.frameMs), input = new PointerInput(pet);
  const image = g.createImageData(w, h), words = new Uint32Array(image.data.buffer), colours = Uint32Array.from(pet.palette, ([r, green, b]) => new Uint32Array(Uint8Array.of(r, green, b, 255).buffer)[0]!);
  const pointers = new PointerPictures(await read('cursors.json') as PointerFile, 1, (pixels) => {
    const small = Object.assign(document.createElement('canvas'), { width: POINTER_SIZE, height: POINTER_SIZE });
    small.getContext('2d')!.putImageData(new ImageData(pixels, POINTER_SIZE, POINTER_SIZE), 0, 0);
    return small.toDataURL();
  });
  const draw = (): void => {
    const { pixels } = pet;
    for (let i = 0; i < words.length; i++) words[i] = colours[pixels[i]!]!;
    g.putImageData(image, 0, 0);
    canvas.style.cursor = pointers.css(pet.cursor);
  };

  const point = (e: PointerEvent): PointerPoint => {
    const box = canvas.getBoundingClientRect(), x = e.clientX - box.left - canvas.clientLeft, y = e.clientY - box.top - canvas.clientTop;
    return { id: e.pointerId, x: Math.floor(x * w / canvas.clientWidth), y: Math.floor(y * h / canvas.clientHeight), px: e.clientX, py: e.clientY, time: e.timeStamp };
  };
  // (a second button of a mouse is told of as a movement)
  let held = 0;
  const buttons = (e: PointerEvent): void => {
    for (const [bit, button] of [[1, 'left'], [2, 'right']] as const) {
      if (e.buttons & bit && !(held & bit)) input.down(point(e), button, false);
      if (!(e.buttons & bit) && held & bit) input.up(point(e), button);
    }
    held = e.buttons & 3;
  };
  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    canvas.setPointerCapture(e.pointerId);
    if (e.pointerType === 'mouse') { if (BUTTONS[e.button]) buttons(e); } else input.down(point(e), 'left', true);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => { input.move(point(e)); if (e.pointerType === 'mouse' && held) buttons(e); });
  // (a mouse on the page beside it: the pet knows where it is)
  addEventListener('pointermove', (e) => { if (e.target !== canvas && e.pointerType === 'mouse' && !held) input.move(point(e)); });
  canvas.addEventListener('pointerup', (e) => { audio.unlock(); if (e.pointerType === 'mouse') buttons(e); else input.up(point(e)); });
  canvas.addEventListener('pointercancel', () => { held = 0; input.cancel(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // (two fingers may enlarge the page: on a phone the pet is small)
  canvas.style.touchAction = 'pinch-zoom';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', name);

  const hold = (why: string, holds: boolean): void => { if (holds) clock.hold(why); else clock.release(why); audio.hold(clock.isHeld()); };
  const look = (): void => hold('hidden', document.hidden);
  document.addEventListener('visibilitychange', look);
  look();
  if (globalThis.IntersectionObserver) new IntersectionObserver((seen) => hold('out of sight', !seen.at(-1)!.isIntersecting)).observe(canvas);
  let isOver = false;
  stop = (e) => { isOver = true; audio.stopAll(); console.error(e); };
  const refresh = (now: number): void => {
    if (isOver) return;
    try {
      const ran = clock.run(now, () => { input.beforeFrame(now); audio.handle(pet.room, audible(pet.wishes, pet.frame() as never)); });
      if (ran) draw();
    } catch (e) { stop(e); return; }
    requestAnimationFrame(refresh);
  };
  draw();
  requestAnimationFrame(refresh);
}

const canvas = document.querySelector<HTMLCanvasElement>(`canvas.${PLACE}`), data = (globalThis as Record<string, unknown>)[VARIABLE];
const failed = (e: unknown): void => {
  console.error(e);
  const note = Object.assign(document.createElement('p'), { textContent: typeof DecompressionStream === 'undefined' ? 'This browser is too old to show the live pet.' : 'The live pet could not be shown.' });
  canvas?.replaceWith(note);
};
if (!canvas || typeof data !== 'string') failed(new Error('the pet, or the place for it, is not in the page'));
else readArchive(data).then((archive) => live(canvas, archive)).catch(failed);
