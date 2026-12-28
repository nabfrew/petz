// Writes a scene as the original's Playscene Editor does (scene-file.ts reads it and says what is what), so that it can
// be given to somebody who has Petz 4. What was read comes out as it was, byte for byte, but for the zeros that Petz 4.2
// puts after its end.
import { DONE, FILE_MARK, MADE_BY, MORE, SOUND_FOLDER, type GroundKind, type Outline, type ScenePlan, type WallKind } from './scene-file';

/** What a file can say: letters of one byte each, up to the first 0. */
export const inLetters = (text: string): string => text.replace(/\0[^]*/, '').replace(/[^\u0001-\u00ff]/gu, '?');

class Writer {
  private readonly pieces: Uint8Array[] = [];
  private length = 0;

  bytes(b: Uint8Array): void { this.pieces.push(b); this.length += b.length; }
  byte(...all: number[]): void { this.bytes(Uint8Array.from(all)); }
  number(...all: number[]): void { this.bytes(new Uint8Array(Int32Array.from(all).buffer)); }
  text(t: string): void { const it = inLetters(t); this.number(it.length); this.bytes(Uint8Array.from(it, (c) => c.charCodeAt(0))); }
  list<T>(all: readonly T[], one: (item: T) => void): void { this.number(all.length); all.forEach(one); }
  texts(all: readonly string[]): void { this.list(all, (t) => this.text(t)); }
  file(f: Uint8Array): void { this.number(FILE_MARK, f.length); this.bytes(f); }
  maybeFile(f: Uint8Array | null): void { this.byte(f ? 1 : 0); if (f) this.file(f); }
  files(all: readonly Uint8Array[]): void { this.list(all, (f) => this.file(f)); }

  outline({ points, after }: Outline): void { this.list(points, (p) => this.number(...p)); this.byte(after); }
  ground({ foot, hole, rolls, grows, bounce, sounds }: GroundKind): void { this.number(foot, hole); this.byte(rolls, grows); this.number(bounce); this.texts(sounds); }
  wall({ watched, hangs }: WallKind): void { this.byte(watched, hangs); }

  whole(): Uint8Array {
    const all = new Uint8Array(this.length);
    let at = 0;
    for (const piece of this.pieces) { all.set(piece, at); at += piece.length; }
    return all;
  }
}

export function writeScene(s: ScenePlan): Uint8Array {
  const w = new Writer(), outline = (q: Outline): void => w.outline(q);
  w.number(s.version); w.text(MADE_BY); w.byte(s.flag); w.text(s.password); w.text(s.maker); w.maybeFile(s.icon); w.text(s.about); w.text(s.title); w.number(s.number);
  w.byte(s.saved); w.text(s.iconFile); w.text(s.background); w.ground(s.ground); w.wall(s.wall); w.number(s.layout);
  outline(s.horizon); w.list(s.ledges, outline); w.list(s.mouseHoles, outline);
  w.list(s.grounds, (q) => { w.ground(q); outline(q); });
  w.list(s.above, (q) => { w.wall(q); outline(q); });
  w.list(s.switches, (q) => {
    outline(q); w.number(q.clear); w.texts(q.sounds); w.number(q.kind); w.byte(q.picture ? 1 : 0);
    if (q.picture) { w.number(...q.picture.rect, q.picture.speed); w.texts(q.picture.names); w.files(q.picture.frames); }
  });
  w.list(s.passers, (q) => { outline(q); w.number(q.speed, q.pause, q.way); w.texts(q.names); w.number(q.pace); w.byte(q.backAndForth ? 1 : 0); w.number(q.clear); w.files(q.frames); });
  s.timed.forEach((names) => w.texts(names));
  w.number(...s.rates);
  w.maybeFile(s.picture);
  for (const [name, sound] of s.sounds) { w.text(MORE); w.text(SOUND_FOLDER + name); w.file(sound); }
  w.text(DONE);
  return w.whole();
}
