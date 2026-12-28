// What becomes of a name when the dialogs about the young are closed or answered, played in a session without a browser.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES } from '@/core/fixes';
import { petName } from '@/sim/draw/text';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

const RULES = { "the faithful version's rules": PORT_RULES, "the game's rules": APP_FIXES } as const;

/** One pet at home; what a dialog about it does is played out by the engine's own task. */
async function atHome(fixes: typeof PORT_RULES) {
  const t = await startSession({ fixes }), { s, ob } = t;
  ob.goToAreaByName('Adoption Center');
  t.until(() => s.area === 'Adoption Center' && !!ob.run.adpt);
  ob.run.adpt.pick = 0;
  const b = ob.run.adpt.loadPetz(3000 + ob.downloads.petz.findIndex((d: any) => d.display === 'Calico'), true, true);
  t.until(() => !b.behindDoor);
  ob.pushRequest(4);
  s.frame();
  s.answer(['Mimi', 'Player']);
  s.answer(true);
  t.until(() => s.area !== 'Adoption Center');
  const dialogs = await import('@/sim/family/family-dialogs'), entry = ob.adopted[0];
  ob.dlgPetName = 'Zed';                                      // typed for another pet, some time ago
  return { ...t, entry, b: entry.brain, dialogs, shown: () => petName(entry.brain) };
}

describe.skipIf(!haveData)('the dialogs about the young', () => {
  test.each(Object.entries(RULES))('a birth dialog that is closed, and one that is answered (%s)', async (_, fixes) => {
    const ours = fixes === APP_FIXES, { ob, s, entry, dialogs, shown } = await atHome(fixes);
    ob.startTask(dialogs.askForName(ob, 0));
    expect(ob.ui).toMatchObject({ id: 188 });
    s.answer(null);
    expect(entry.name).toBe(ours ? 'Mimi' : 'Zed');           // OB-25
    ob.startTask(dialogs.askForName(ob, 0));
    s.answer(['Kit', 'Player']);
    expect(entry.name).toBe('Kit');
    expect(shown()).toBe(ours ? 'Kit' : 'Mimi');              // OB-510
  });

  test.each(Object.entries(RULES))('a grown-up baby whose name is taken (%s)', async (_, fixes) => {
    const ours = fixes === APP_FIXES, { ob, s, entry, dialogs, shown } = await atHome(fixes);
    ob.adopted.push({ ...entry, id: entry.id + 1, brain: null });
    ob.startTask(dialogs.tellItIsGrown(ob, 0));
    expect(ob.ui).toMatchObject({ id: 187 });
    s.answer(null);
    expect(entry.name).toBe(ours ? 'Mimi2' : 'Zed');
    expect(shown()).toBe(ours ? 'Mimi2' : 'Mimi');
    ob.adopted.pop();
  });

  test.each(Object.entries(RULES))('a pet that is renamed while it is out, and the door of the case it comes out of (%s)', async (_, fixes) => {
    const ours = fixes === APP_FIXES, { ob, s, b, entry, until } = await atHome(fixes), { door } = ob.case;
    ob.case.pickSlots[0] = b;
    const label = (): unknown => ob.case.drawOps().filter(([what]: any) => what === 'text').map(([, { text }]: any) => text)[0];
    expect(label()).toBe('Mimi');
    const before = ob.case.hostedIds();
    s.command(22000);
    expect(ob.ui).toMatchObject({ id: 160 });
    s.answer(['Lulu', 'Player']);
    expect(entry.name).toBe('Lulu');
    expect(label()).toBe(ours ? 'Lulu' : 'Mimi');             // OB-520
    expect(ob.case.hostedIds() !== before).toBe(ours);        // (so that it is drawn again)

    const group = (name: string): number => door.strip.commentIndex(name);
    until(() => door.state === 0 && door.s.player.empty());
    door.setOpen(1, 1);
    s.frame();
    until(() => door.s.player.empty());
    const inGroup = (name: string): boolean => door.s.frame >= group(name) && door.s.frame < group(name) + door.strip.commentCount(group(name));
    expect([inGroup('ForwA'), inGroup('OpenForwA')]).toEqual(ours ? [true, false] : [false, true]);      // OB-36
    door.setOpen(0, 1);
    until(() => door.s.frame === group('DoorA'));
  });
});
