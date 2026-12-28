// The game's dialog resources as plain data, and results as the answers the engine waits for.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CANCEL, OK, describe as blocksOf, dialogFor, format, ordinal, type Block, type DialogSources, type Template } from '@/engine/dialogs';
import { parseDialog } from '@/engine/template';
import { haveData } from '../helpers/port';

const V = 0x50000000;
const item = (id: number, cls: string, x: number, y: number, cx: number, cy: number, text = '', style = 0) => ({ id, cls, style: V | style, x, y, cx, cy, text });
const flat = (b: Block[]): Block[] => b.flatMap((x) => (x.type === 'group' ? [x, ...flat(x.blocks)] : [x]));

describe('words', () => {
  it('puts arguments in their places', () => expect(format('%s is %d, %s', 'Rex', 3, 'ok')).toBe('Rex is 3, ok'));
  it('counts days', () => expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 30].map(ordinal)).toEqual(['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'st', 'nd', 'th']));
});

describe('any dialog', () => {
  const t: Template = { title: 'T', cx: 200, cy: 100, items: [
    item(OK, 'button', 20, 80, 40, 14, '&OK', 1), item(CANCEL, 'button', 80, 80, 40, 14, 'Cancel'), item(9, 'button', 140, 80, 40, 14, 'Help'),
    item(-1, 'static', 5, 30, 40, 8, '&Name:'), item(10, 'edit', 50, 28, 80, 12),
    item(-1, 'static', 5, 5, 190, 8, 'Hello'),
    item(-1, 'button', 5, 45, 100, 30, 'Sounds', 7), item(11, 'button', 10, 55, 80, 10, 'On', 3),
    { ...item(12, 'static', 5, 70, 10, 8, 'secret'), style: 0 },
  ] };
  const d = blocksOf(t, { values: { 10: 'Rex', 11: true } });

  it('reads from the top, with labels joined to their fields and groups kept', () => {
    expect(d.blocks).toEqual([
      { type: 'text', id: -1, text: 'Hello' },
      { type: 'field', id: 10, label: 'Name:', value: 'Rex' },
      { type: 'group', label: 'Sounds', blocks: [{ type: 'check', id: 11, label: 'On', value: true }] },
    ]);
  });
  it('has the buttons but Help', () => expect(d.buttons).toEqual([{ id: OK, label: 'OK', primary: true }, { id: CANCEL, label: 'Cancel' }]));
});

describe.skipIf(!haveData)('the game\'s own dialogs', () => {
  const src: DialogSources = {
    template: async (id, module = 'Petz_4') => {
      const b = readFileSync(`public/data/${module}/DIALOG/${id}.bin`);
      return parseDialog(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    },
    text: (id) => `<${id}>`, picture: () => null, image: (p) => p, has: () => false, generalChecks: [1016, 1025],
  };
  const model = async (ui: any) => dialogFor(ui, src);

  it('a pet from another game: is it wanted, and is it a he or a she?', async () => {
    const found = await model({ id: 192, name: 'Rex', what: 'Dogz' }), sex = await model({ id: 171, name: 'Rex', what: 'Dogz' });
    for (const { spec: { blocks, buttons } } of [found, sex]) {
      expect(JSON.stringify(blocks)).toContain('Dogz named \\"Rex\\"');
      expect(JSON.stringify(blocks)).not.toContain('%s');
      // (the name is in them more than once: nowhere is there a gap instead)
      expect(JSON.stringify(blocks)).not.toMatch(/ [?,.]|new  |neglected, +will/);
      expect(buttons.map((b) => b.id).sort()).toEqual([OK, CANCEL]);
    }
    expect([OK, CANCEL].map((button) => found.answer({ button, values: {} }))).toEqual([true, false]);
    expect(sex.spec.blocks.filter((b) => b.type === 'radio').map((b) => (b as any).id)).toEqual([1206, 1207, 1208]);
    expect(sex.answer({ button: OK, values: { 1206: false, 1207: true, 1208: false } })).toBe(1207);
    expect(sex.answer({ button: OK, values: { 1206: false, 1207: false, 1208: false } })).toBe(0);
    expect(sex.answer({ button: CANCEL, values: { 1206: true } })).toBeNull();
  });

  it('naming: both names come back, or null', async () => {
    const m = await model({ id: 163, breed: 'Calico', name: 'Jester', user: 'Ann', female: true });
    const fields = flat(m.spec.blocks).filter((b) => b.type === 'field');
    expect(fields.map((f) => (f as any).value)).toEqual(['Jester', 'Ann']);
    expect(JSON.stringify(m.spec.blocks)).toContain('Calico');
    expect(m.answer({ button: OK, values: { 1102: 'Rex', 1103: 'Bo' } })).toEqual(['Rex', 'Bo']);
    expect(m.answer({ button: m.spec.cancel!, values: {} })).toBeNull();
  });

  it('the pledge: names, date, and yes or no', async () => {
    const m = await model({ id: 164, name: 'Rex', breed: 'Mutt', user: 'Ann', date: [22, 3, 2026], portrait: null });
    const text = flat(m.spec.blocks).map((b) => (b.type === 'text' ? b.text : '')).join('\n');
    expect(text).toContain('Ann');
    expect(text).toContain('22nd day of March, 2026');
    expect(text).not.toMatch(/%[sd]/);
    expect(m.spec.buttons.map((b) => b.id).sort()).toEqual([OK, CANCEL]);
    expect(m.answer({ button: OK, values: {} })).toBe(true);
    expect(m.answer({ button: CANCEL, values: {} })).toBe(false);
  });

  it('options: ticks come back in the engine\'s order; a box that is not shown keeps its value', async () => {
    const m = await model({ id: 128, checks: [true, false], wallpapers: ['LOGO.BMP', 'none'], index: 0 });
    expect(m.answer({ button: OK, values: { 1016: false, 1020: 1 } })).toEqual({ id: OK, index: 1, reset: false, checks: [false, false] });
  });
});
