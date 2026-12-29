// Our Petz Publisher against the faithful version's: every template, answered at random, gives the same questions, the same page and
// the same files. (Not compared: what we mend, OB-626 to OB-628 and pictures of the same name; tests/unit/publisher.test.ts.)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Draft, readDraft } from '@/core/publisher/draft';
import { finishPage, pageBytes, type Shelf } from '@/core/publisher/page';
import { readPly, writePly } from '@/core/publisher/ply';
import { readTemplate, type Question } from '@/core/publisher/template';
import { Rng } from '@/core/random';
import { FOR_RELEASE, haveData } from '../helpers/port';

const DATA = 'public/data', APP = 'C:\\Petz 4';
const under = (dir: string): string[] => readdirSync(join(DATA, dir), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => `${e.parentPath.replaceAll('\\', '/')}/${e.name}`.slice(DATA.length + 1));
const PETS = ['Rex', 'Old Tom', 'Zoë'], PICTURES = ['PetzPix/one.bmp', 'PetzPix/Two.jpg', 'My Pictures/a dog.gif'], WALL = 'Wallpaper/Green.bmp';
const TEXTS = ['', 'a', 'one\ntwo\n', '<b>x</b> & "y"', 'Zoë {SIZE} é'], ADDRESSES = ['', 'www.a.com', 'http://b.org/x', 'c'];
const theirs = (path: string): string => `${APP}\\${path.replace(/^Templates\//, 'templates/').replace(/^Wallpaper\//, 'Resource/Wallpaper/').replaceAll('/', '\\')}`;
const letters = (bytes: Uint8Array): string => new TextDecoder('windows-1252').decode(bytes);

describe.skipIf(!haveData)('the Petz Publisher and the faithful version\'s', async () => {
  await import('@port/petbrain.js');      // (an import cycle: tests/helpers/port.ts)
  const P: any = await import('@port/publisher.js');
  const all = haveData ? under('Templates') : [], paths = all.filter((f) => /^Templates\/[^/]+\/[^/]+\.html$/.test(f));
  const bytes = new Map(paths.map((f) => [f, new Uint8Array(readFileSync(join(DATA, f)))]));
  const byTheirs = new Map(all.map((f) => [theirs(f).toLowerCase(), f]));
  const exists = (p: string): boolean => PICTURES.includes(p) || p === WALL || all.includes(p);
  const shelf: Shelf = { files: (dir) => all.filter((f) => f.startsWith(`${dir}/`)).map((f) => f.slice(dir.length + 1)), exists, nameOf: (p) => p.split('/').pop()!, pets: PETS };
  const known = new Set([...PICTURES, WALL].map((p) => theirs(p).toLowerCase()));
  const full = (p: string): string => (p.startsWith(APP) ? p : `${APP}\\${p}`);
  const host = { pets: () => PETS, text: (p: string) => bytes.get(byTheirs.get(full(p).toLowerCase())!),
    exists: (p: string) => { const q = full(p).toLowerCase(); return known.has(q) || byTheirs.has(q) || PETS.some((n) => q === `${APP}\\Adopted Petz\\${n}.pet`.toLowerCase()); },
    files: (p: string) => { const top = `${full(p)}\\`.toLowerCase(); return all.map(theirs).filter((q) => q.toLowerCase().startsWith(top)).map((q) => q.slice(top.length)); } };

  it('there are 21 templates', () => { expect(paths).toHaveLength(21); });
  it.skipIf(!FOR_RELEASE).each(paths)('%s', (path) => {
    const template = readTemplate(path, letters(bytes.get(path)!)), rng = new Rng(paths.indexOf(path) + 1), any = <T>(of: readonly T[]): T => of[rng.int(of.length)]!;
    for (let run = 0; run < 25; run++) {
      const mine = new Draft(template, 'x'), w = new P.Wizard(host, `${APP}\\Publisher Sessions\\x.wiz`, theirs(path).slice(APP.length + 1)), controls: any[] = w.controls();
      expect(template.pages.map((p) => p.length)).toEqual(w.pages.map((p: any[]) => p.length));
      for (let i = 0; i < w.pages.length; i++) { w.index = i; w.show(); }
      const isWhole = run % 2 === 0;
      let picture = 0;
      template.pages.flat().forEach((q, i) => { expect(sameQuestion(q, controls[i])).toBe(true); });
      for (const q of mine.questions) {
        const c = controls[q.id];
        if (rng.int(5) === 0 && !isWhole) continue;
        if (q.kind === 'text') { const text = isWhole ? any(TEXTS.slice(1)) : any(TEXTS); mine.give(q, text); c.edit = text.replaceAll('\n', '\r\n'); }
        else if (q.kind === 'link') { const text = any(TEXTS).replaceAll('\n', ' '), address = any(ADDRESSES); mine.give(q, { text, address }); c.text = text; c.address = address; }
        else if (q.kind === 'choice') { const n = rng.int(q.options.length); mine.give(q, n); c.index = n; }
        else if (q.kind === 'pet') { const pet = any(PETS); mine.give(q, pet); c.select(pet); }
        else if (q.kind === 'group') { const on = rng.int(3) > 0; mine.give(q, on); c.setEnabled(on); }
        else if (q.kind === 'picture') { const p = q.picker ? WALL : PICTURES[picture++]; if (p) { mine.give(q, p); c.shown = theirs(p); } }
      }
      for (let i = 0; i < w.pages.length; i++) { w.index = i; expect(mine.missing(i)?.text ?? null).toBe(w.pageRequirement()); }
      expect(mine.missingForPreview()).toBe(w.previewRequirement());
      const again = new Draft(template, 'x', readDraft(JSON.stringify(mine.keep())));
      expect(again.keep()).toEqual(mine.keep());
      w.session();                                         // (their fields are up to date after it)
      const page = finishPage(again, shelf), plan: Map<string, any[]> = w.preview();
      const text = letters(plan.get('x.html')![1]).replaceAll('\r<br>', '<br>');
      const plain = new TextDecoder().decode(pageBytes(page.html)).replace(/&#(\d+);/g, (_a, n) => String.fromCodePoint(+n));
      // (pictures are named as their files are spelled: CH-27)
      const inSmall = (html: string): string => html.replace(/\b(src|background)="[^"]*"/gi, (all) => all.toLowerCase());
      expect(inSmall(plain.replaceAll('Zoe', 'Zoë'))).toBe(inSmall(text));
      plan.delete('x.html');
      const kinds = { copy: 'copy', jpeg: 'jpeg', ply: 'ply' } as const;
      const theirFiles = [...plan].map(([name, [kind, what]]) => `${name.replaceAll('\\', '/')} ${kinds[kind as 'copy']} ${kind === 'ply' ? what.map(([, p]: string[]) => p) : what}`.toLowerCase());
      const ourFiles = [...page.files].map(([name, s]) => `${name} ${s.from === 'pet' ? `ply ${[`${APP}\\Adopted Petz\\${s.pet}.pet`, ...(s.wallpaper ? [theirs(s.wallpaper)] : [])]}`
        : `${s.from === 'picture' && s.asJpeg ? 'jpeg' : 'copy'} ${theirs(s.path)}`}`.replace('Zoe.', 'Zoë.').toLowerCase());
      expect(ourFiles.sort()).toEqual(theirFiles.sort());
    }
  });
  function sameQuestion(q: Question, c: any): boolean {
    const common = c.name === q.name && c.separators === q.gap && (c.value === q.gives);
    switch (q.kind) {
      case 'instruction': return common && c.kind === 'instruction' && c.text === q.text && c.bold === q.isBold && c.indent === q.isIndented;
      case 'text': return common && c.kind === 'text' && c.text === q.text && Math.max(1, c.lines) === q.lines;
      case 'link': return common && c.kind === 'link' && c.text === q.text && c.address === q.address;
      case 'choice': return common && c.kind === 'choice' && c.label === q.label && c.index === q.chosen && JSON.stringify([c.labels, c.values]) === JSON.stringify([q.options.map((o) => o.label), q.options.map((o) => o.value)]);
      case 'picture': return common && c.kind === 'image' && c.path.endsWith(q.source.replaceAll('/', '\\')) && c.link === q.picker;
      case 'pet': return common && c.kind === 'picker' && c.publish === q.isLive && c.imageLink === q.wallpaper;
      case 'group': return common && c.kind === 'group' && c.on === q.isOn && c.text === q.text;
    }
  }

  it('reads the .ply files of the previews and writes them again byte for byte, as the faithful version does', () => {
    const plys = under('Templates').filter((f) => f.endsWith('.ply'));
    expect(plys).toHaveLength(13);
    for (const f of plys) {
      const file = new Uint8Array(readFileSync(join(DATA, f))), read = readPly(file)!;
      expect(read.map(([n, b]) => [n, b.length])).toEqual(P.readPly(file).map(([n, b]: [string, Uint8Array]) => [n, b.length]));
      expect(Buffer.compare(writePly(read), file)).toBe(0);
    }
  });
});
