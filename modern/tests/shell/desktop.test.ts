// The make-believe computer: what can be said of it without a page.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { DRAWN, PHOTOS, nextPhoto, subjectOf } from '@/shell/desktop/wallpapers';
import { stepsTo, where } from '@/shell/desktop/programs';
import { CHAT, HOMEWORK, PET_TYPED, README, RUBBISH, fill } from '@/shell/desktop/words';

const FOLDER = 'src/shell/desktop/wallpapers';
describe('the wallpapers', () => {
  test('each photo is there, small, 800 x 600, and has its credit', () => {
    const credits = readFileSync(`${FOLDER}/CREDITS.txt`, 'utf8');
    expect(readdirSync(FOLDER).filter((f) => f.endsWith('.jpg')).sort()).toEqual(PHOTOS.map((p) => `${p.id}.jpg`).sort());
    for (const p of PHOTOS) {
      const file = `${FOLDER}/${p.id}.jpg`;
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeLessThan(100_000);
      const b = readFileSync(file), at = b.indexOf(Buffer.from([0xff, 0xc0]));
      expect([b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)]).toEqual([800, 600]);
      expect(credits).toContain(`${p.id}.jpg`);
      expect(credits).toContain(p.page);
    }
    expect(DRAWN.map((d) => d.id)).toContain('none');
  });

  test('another kind each time, and in the end all of them', () => {
    const seen = new Map<string, number>();
    let last: string | null = null, n = 7;
    // (any numbers will do)
    const random = (): number => { n = n * 48271 % 2147483647; return n / 2147483647; };
    for (let i = 0; i < 2000; i++) {
      const id = nextPhoto(last, random);
      if (last) expect(subjectOf(id)).not.toBe(subjectOf(last));
      seen.set(id, (seen.get(id) ?? 0) + 1);
      last = id;
    }
    expect(seen.size).toBe(PHOTOS.length);
    expect(Math.min(...seen.values())).toBeGreaterThan(80);
    expect(PHOTOS.some((p) => p.id === nextPhoto('gone', () => 0.999999))).toBe(true);
    expect(new Set(PHOTOS.map((p) => subjectOf(p.id)))).toEqual(new Set(['puppy', 'horses', 'dolphins', 'space']));
  });
});

describe('its words', () => {
  test('every answer in the chat leads on, and every talk comes to an end', () => {
    const reached = new Set<string>(), ends = (at: string, way: string[]): void => {
      expect(way, way.join(' > ')).not.toContain(at);
      reached.add(at);
      expect(CHAT[at], at).toBeDefined();
      for (const [, to] of CHAT[at]!.answers) ends(to, [...way, at]);
    };
    ends('start', []);
    expect([...reached].sort()).toEqual(Object.keys(CHAT).sort());
    expect(PET_TYPED.sent).toHaveLength(PET_TYPED.says.length);
  });

  test('the pets are in them by name, also when there is one or none', () => {
    const all = [README, ...HOMEWORK, ...RUBBISH].map((f) => f.name + f.text).join('\n');
    for (const pets of [[], ['Mimi'], ['Mimi', 'Tom', 'Rex']]) expect(fill(all, pets)).not.toMatch(/\{|\}|undefined/);
    expect(fill('{pet}, {other}, {PET}', ['Mimi', 'Tom'])).toBe('Mimi, Tom, MIMI');
    expect(fill('{pet}, {other}', ['Mimi'])).toBe('Mimi, Mimi');
  });

  test('where a pet is, and how far a bone', () => {
    const at = (x: number, y: number): string => where({ name: 'Mimi', isCat: true, x, y });
    expect([at(0.5, 0.5), at(0.1, 0.1), at(0.9, 0.5), at(0.5, 0.9), at(1.1, 0.5)]).toEqual(['On the Desktop, in the middle', 'On the Desktop, at the top left', 'On the Desktop, at the right', 'On the Desktop, at the bottom', 'Just behind the edge of the screen']);
    expect([stepsTo(0, 0, [3, 1]), stepsTo(3, 1, [3, 1])]).toEqual([3, 0]);
  });
});
