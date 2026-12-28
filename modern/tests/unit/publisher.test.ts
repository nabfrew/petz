// The Petz Publisher's pages, where they are better than the original's (../docs/bug-fixes.md), and the names of things.
import { describe, expect, it } from 'vitest';
import { Draft, isName, newName, readDraft } from '@/core/publisher/draft';
import { finishPage, fullAddress, pageBytes, withPetzLinks, type Shelf } from '@/core/publisher/page';
import { readPly, writePly } from '@/core/publisher/ply';
import { readTemplate, type Question } from '@/core/publisher/template';

const PATH = 'Templates/Test/Test.html', NONE = 'Templates/Test/_default_/none.gif';
const TEMPLATE = readTemplate(PATH, `<!-- #PublisherTemplate V1.0 ->
<PAGE>
<PETZ_PICKER name="PET" publish="TRUE" imageLink="WALL"><EMBED src="{filename}.ply" width=300 height=200></PETZ_PICKER>
<ENABLE_GROUP text="Wallpaper" enabled="TRUE">
<IMAGE name="WALL" source="_default_/none.gif" petzPickerLink="PET"></IMAGE>
</ENABLE_GROUP>
</PAGE>
<PAGE>
<IMAGE name="ONE" source="_default_/none.gif"><img src="{source}"></IMAGE>
<IMAGE name="TWO" source="_default_/none.gif"><img src="{source}"></IMAGE>
<LINK name="LINK" address="http://www.petz.com" text="Petz"><a href="{address}">{text}</a></LINK>
</PAGE>
<DEFINE_FILE name="MAIN">
<html>{PET}{ONE}{TWO}{LINK}</html>
</DEFINE_FILE>
`);
const shelfWith = (...there: string[]): Shelf => ({ files: () => ['Test.html', '_default_/none.gif', '_preview_/x.ply', 'images/back.gif'], exists: (p) => there.includes(p), nameOf: (p) => p.split('/').pop()!, pets: ['Rex', 'Tom'] });
const asked = (d: Draft, name: string): Question => d.named(name)!;
function draft(answers: Record<string, any>): Draft {
  const d = new Draft(TEMPLATE, 'Test1');
  for (const [name, a] of Object.entries(answers)) d.give(asked(d, name), a);
  return d;
}

describe('a finished page', () => {
  it('has the pet that was chosen last, and it alone (OB-626)', () => {
    const d = draft({ PET: 'Rex', WALL: 'a/w.bmp', ONE: 'a/1.gif', TWO: 'a/2.gif' }), shelf = shelfWith('a/w.bmp', 'a/1.gif', 'a/2.gif');
    finishPage(d, shelf);
    d.give(asked(d, 'PET'), 'Tom');
    const pets = [...finishPage(d, shelf).files].filter(([, s]) => s.from === 'pet');
    expect(pets).toEqual([['Tom.ply', { from: 'pet', pet: 'Tom', wallpaper: 'a/w.bmp' }]]);
  });
  it('keeps the kind of an address (OB-627)', () => {
    expect(['https://a.org/x', 'mailto:a@b.org', 'http://a.org', 'www.a.org', ' a.org ', ''].map(fullAddress)).toEqual(['https://a.org/x', 'mailto:a@b.org', 'http://a.org', 'http://www.a.org', 'http://a.org', '']);
    expect(finishPage(draft({ LINK: { text: 'x', address: 'https://a.org' } }), shelfWith()).html).toContain('<a href="https://a.org">x</a>');
  });
  it('names a picture as its file is spelled, for web servers that mind (CH-27)', () => {
    const template = readTemplate(PATH, '<!-- #PublisherTemplate V1.0 ->\n<PAGE>\n<TEXT name="T" text="a"></TEXT>\n</PAGE>\n<DEFINE_FILE name="MAIN">\n<body background="Images/BACK.gif"><img src="images/back.GIF"><img src="images/gone.GIF"></body>\n</DEFINE_FILE>\n');
    expect(finishPage(new Draft(template, 'Test1'), shelfWith()).html).toContain('<body background="images/back.gif"><img src="images/back.gif"><img src="images/gone.GIF"></body>');
  });
  it('has all the files that are there when one is gone, and says which is not (OB-628)', () => {
    const { files, missing } = finishPage(draft({ PET: 'Rex', WALL: 'a/w.bmp', ONE: 'a/gone.gif', TWO: 'a/2.gif' }), shelfWith('a/w.bmp', 'a/2.gif'));
    expect(missing).toEqual(['gone.gif']);
    expect([...files.keys()]).toEqual(['images/back.gif', '2.gif', 'Rex.ply']);
  });
  it('has two pictures of the same name', () => {
    const { files, html } = finishPage(draft({ ONE: 'a/x.gif', TWO: 'b/X.gif' }), shelfWith('a/x.gif', 'b/X.gif'));
    expect([...files.keys()]).toEqual(['images/back.gif', 'x.gif', 'X_2.gif']);
    expect(html).toContain('<img src="x.gif"><img src="X_2.gif">');
  });
  it('is the same in every charset', () => { expect(new TextDecoder().decode(pageBytes('Zoë \u{1F431}\n'))).toBe('Zo&#235; &#128049;\r\n'); });
  it('leads to a site that is there', () => {
    expect(withPetzLinks('<a href="http://www.petz.com/petzshop/demos.asp"> <a HREF="http://www.petz.com"> <a href="http://www.petz.community.org">', 'X')).toBe('<a href="X"> <a HREF="X"> <a href="http://www.petz.community.org">');
  });
});

describe('a page that is being made', () => {
  it('says what is still missing, and not of a part that is off', () => {
    const d = draft({});
    expect(d.missing(0)?.text).toBe('You must pick a pet to continue.');
    d.give(asked(d, 'PET'), 'Rex');
    expect(d.missing(0)?.text).toBe('You must select an image to continue.');
    d.give(d.questions.find((q) => q.kind === 'group')!, false);
    expect(d.missing(0)).toBeNull();
  });
  it('is as it was when it is opened again', () => {
    const d = draft({ PET: 'Rex', ONE: NONE, LINK: { text: 'é', address: 'b' } });
    d.file = 'other.htm';
    const again = new Draft(TEMPLATE, 'x', readDraft(JSON.stringify(d.keep())));
    expect(again.keep()).toEqual(d.keep());
    expect(again.page).toBe('other.htm');
    for (const bad of ['', '{}', 'null', '{"template":1}']) expect(readDraft(bad)).toBeNull();
  });
  it('has a name that a file can have', () => {
    expect(['Snow1', 'a b', '', ' ', 'a/b', 'a?', '..'].map(isName)).toEqual([true, true, false, false, false, false, false]);
    expect(newName(PATH, ['test1', 'Test3'])).toBe('Test2');
  });
});

it('a .ply is read as it was written, and nothing else is one', () => {
  const files: [string, Uint8Array][] = [['Rex.pet', Uint8Array.of(1, 2)], ['wallpaper', Uint8Array.of(3)]];
  expect(readPly(writePly(files))).toEqual(files);
  for (const cut of [0, 8, 20, 40]) expect(readPly(writePly(files).subarray(0, cut))).toBeNull();
});
