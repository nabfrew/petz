import { describe, expect, it } from 'vitest';
import { LEFT_OUT, PUBLISHER_TOO, WEB_SITE, cleanMenu, menuText, withWebItems } from '@/engine/menus';
import { NEGLECT_COMMAND, PACE_COMMAND, SHARP_COMMAND, withOurs } from '@/shell/pace-view';
import { LOAD_COMMAND, SAVE_COMMAND } from '@/shell/save-view';
import { TUNES_COMMAND } from '@/shell/tunes-view';

const gone = [...LEFT_OUT][0]!;
const sep = { sep: true };

describe('menus', () => {
  it('shows an item\'s words without the marks of Windows', () => {
    expect(menuText('&Rename Petz...\tCtrl+R')).toBe('Rename Petz...');
    expect(menuText('Cats && Dogs')).toBe('Cats & Dogs');
  });
  it('drops what this version does not have, and the separators around it', () => {
    const m = cleanMenu([sep, { id: 1, text: 'A' }, sep, { id: gone, text: 'gone' }, sep, { id: 2, text: 'B' }, sep, { id: gone, text: 'gone' }]);
    expect(m.map((i) => (i.separator ? '-' : i.text))).toEqual(['A', '-', 'B']);
  });
  it('has our settings below the game\'s own options, the sharp Petz with a tick when they are on', () => {
    const options = [{ id: 5, text: 'A' }, { separator: true }, { id: 6, text: 'B' }] as Parameters<typeof withOurs>[0];
    expect(withOurs(options, true).map((i) => (i.separator ? '-' : i.id))).toEqual([5, PACE_COMMAND, NEGLECT_COMMAND, SHARP_COMMAND, TUNES_COMMAND, SAVE_COMMAND, LOAD_COMMAND, '-', 6]);
    for (const on of [true, false]) expect(withOurs(options, on)[3]!.checked).toBe(on);
  });
  it('has www.petz.com before Exit, where nothing separates it from the places', () => {
    const items = [{ id: 11018, text: 'Playpen' }, { id: 0, text: '', separator: true }, { id: 11021, text: 'Exit' }];
    expect(withWebItems(items).map((i) => (i.separator ? '-' : i.id))).toEqual([11018, '-', WEB_SITE, PUBLISHER_TOO, '-', 11021]);
  });
  it('keeps ticks and greyed items, and greys a submenu with nothing left', () => {
    const m = cleanMenu([{ id: 1, text: 'A', checked: true, disabled: true }, { text: 'S', sub: [{ id: gone, text: 'x' }] }, { text: 'T', sub: [{ id: 3, text: 'y' }] }]);
    expect(m[0]).toMatchObject({ checked: true, disabled: true });
    expect(m[1]!.disabled).toBe(true);
    expect(m[2]!.disabled).toBeUndefined();
    expect(m[2]!.sub!.map((i) => i.id)).toEqual([3]);
  });
});
