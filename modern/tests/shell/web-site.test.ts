// The addresses the game leads to, and where they stand.
import { describe, expect, it } from 'vitest';
import { BABYZ, LEARNING, MINDSCAPE, PETZ, SITES, sitesIn } from '@/shell/web-site';
import { dataFile, dataFiles } from '../helpers/files';
import { haveData } from '../helpers/port';

const textOf = (path: string): string => new TextDecoder('latin1').decode(dataFile(path));
const named = (text: string): string[] => sitesIn(text).flatMap((p) => (typeof p === 'string' ? [] : [p.site.name]));

describe('web sites', () => {
  it('are pages of the Internet Archive from when the game was new, each of the site it is named after', () => {
    for (const { name, page } of SITES) expect(page).toMatch(new RegExp(`^https://web\\.archive\\.org/web/20000[23]\\d{8}/http://${name.replaceAll('.', '\\.')}/`));
  });
  it('are found in a text, whatever their capitals; nothing else is, and no word is lost', () => {
    expect(sitesIn('Check out www.Petz.com!')).toEqual(['Check out ', { text: 'www.Petz.com', site: PETZ }, '!']);
    expect(sitesIn('(www.babyz.net)\nand www.petz.com')).toEqual(['(', { text: 'www.babyz.net', site: BABYZ }, ')\nand ', { text: 'www.petz.com', site: PETZ }]);
    for (const text of ['Welcome To Petz 4', 'www.example.com', 'mywww.petz.com', '<a href="x">']) expect(sitesIn(text).join('')).toBe(text);
    expect(sitesIn('')).toEqual([]);
  });
});

describe.skipIf(!haveData)('in the game\'s data', () => {
  it('the tips at the start and the names of the makers have their links', () => {
    expect(named(textOf('shell/petzsplash.txt'))).toEqual([PETZ.name, PETZ.name]);
    expect(named(textOf('Petz_4/STRING/95.txt'))).toEqual([BABYZ.name]);
  });
  it('every link of the Web Fun Pack to a site leads to the archive', () => {
    const pages = dataFiles(/^Web Fun Pack\/.*\.html?$/), all = pages.map(textOf).join('\n');
    expect(pages).toHaveLength(62);
    const links = [...all.matchAll(/<a [^>]*(?<!-)href="(https?:[^"]*)"[^>]*>/g)];
    expect(links.map((m) => SITES.find((s) => s.page === m[1])?.name).sort()).toEqual([...Array(16).fill(LEARNING.name), ...Array(16).fill(MINDSCAPE.name), ...Array(12).fill(PETZ.name)]);
    expect(all).not.toMatch(/[^\x00-\x7f]/);
    expect(all.match(/data-href="[^"]*">/g)).toBeNull();
  });
});
