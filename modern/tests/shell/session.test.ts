// What the page relies on from the game's own Session, played without a browser.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { inOurNames, inPortNames } from '@play/port-names';
import { recordInOurNames } from '../helpers/port-records';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

/** Lets what was asked for in the background arrive. */
const settle = async (): Promise<void> => { for (let i = 0; i < 200; i++) await new Promise((r) => setTimeout(r, 5)); };

/** Two pets from the Adoption Center, named through the game's own dialogs. */
async function adoptTwo({ s, ob, until }: TestSession, breeds: [string, string], names: [string, string]): Promise<any[]> {
  ob.goToAreaByName('Adoption Center');
  until(() => s.area === 'Adoption Center' && !!ob.run.adpt);
  for (const [i, breed] of breeds.entries()) {
    ob.run.adpt.pick = i;
    const b = ob.run.adpt.loadPetz(3000 + ob.downloads.petz.findIndex((d: any) => d.display === breed), true, true);
    until(() => !b.behindDoor);
  }
  ob.pushRequest(4);
  s.frame();
  for (const n of names) { s.answer([n, 'Player']); s.answer(true); }
  until(() => s.area !== 'Adoption Center');
  return names.map((n) => ob.adopted.find((e: any) => e.name === n).brain);
}

describe.skipIf(!haveData)('a session', () => {
  test('asks for every file by its real name, in every place', async () => {
    const t = await startSession({ isDrawn: true });
    const places: string[] = t.ob.areas.map((a: any) => a.name).filter((n: string) => !['Editor', 'Screen Saver', 'Fullscreen'].includes(n) && !n.endsWith('Trn'));
    expect(places).toContain('Snow Scene');
    for (const p of places) { t.ob.goToAreaByName(p); t.frames(60); }
    await settle();
    expect(t.misspelt).toEqual([]);
  });

  test('CH-04: the space bar takes a photo of a pet that is there', async () => {
    const t = await startSession({ isDrawn: true }), { s, ob } = t;
    await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Tom']);
    t.until(() => !s.travelling && !s.modal);
    expect(s.photo).toBeNull();
    s.camera();
    t.until(() => s.photo !== null);
    expect(s.photo!.text).toContain('save this photo');
    // once more, as the last one: of both, without the background
    s.photoCommand(1054, false, true);
    s.photoWithScene(false);
    t.frames(2);
    const before = s.photo!.picture;
    s.camera();
    t.frames(2);
    expect([ob.dlg.photoOf, ob.shl.photoBackground]).toEqual([2, 0]);
    expect(s.photo!.picture).not.toBe(before);
    // on the way somewhere it waits, and there is no other
    expect(s.photo!.isHidden).toBe(false);
    ob.goToAreaByName('ArabiaTrn');
    t.until(() => s.travelling);
    expect(s.photo!.isHidden).toBe(true);
    s.camera();
    expect([ob.dlg.photoPressed, ob.dlg.photoAsked]).toEqual([null, 0]);
    t.until(() => !s.travelling);
    expect(s.photo!.isHidden).toBe(false);
  });

  test('a baby conceived in it can be born in it, its looks being its own', async () => {
    const t = await startSession(), { s, ob } = t;
    const pair = await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Tom']);
    const [{ mate }, { deliver }] = await Promise.all([import('@/sim/pet/breeding'), import('@/sim/family/birth')]);
    for (const [i, b] of pair.entries()) { b.petzinfo.female = i === 0 ? 1 : 0; b.bio[8].setVal(100); }
    expect(mate(pair[0], pair[1])).toBe(true);
    await settle();
    // what is kept of them, and what comes back, is what the faithful version would have, but for their looks and clothes (tests/sim/pet-files.test.ts)
    const [ours, port, portHooks] = await Promise.all([import('@/sim/pet/pet-record'), import('@port/petinit.js'), import('@port/clotheshooks.js')]);
    portHooks.clothesHooks.specsOf = () => new Uint8Array(0xd04);
    const but = ({ looks: _l, clothes: _c, lnz: _t, pregnancy: q, ...rest }: any): any => { if (!q) return { ...rest, pregnancy: q }; const { looks, lnz, ...expected } = q; return { ...rest, pregnancy: expected }; };
    for (const b of pair) {
      const record = ours.toPetzinfo(b) as any, again = new ours.PetzInfo(), theirs = new port.PetzInfo();
      delete b.pet.drawer.ownLnz;
      expect(but(record)).toEqual(but(recordInOurNames(port.toPetzinfo(Object.create(b, { petzinfo: { value: inPortNames('petInfo', b.petzinfo) } })))));
      expect(record.pregnancy !== null).toBe(b === pair[0]);
      ours.petzinfoFromSaved(again, record);
      port.petzinfoFromSaved(theirs, { ...record, pregnancy: record.pregnancy && { ...record.pregnancy, lnz: record.pregnancy.looks } });
      expect(again).toEqual(inOurNames('petInfo', { ...theirs, saved: record }));
      const whole = ({ genome, spriteDesc, goalDesc, matrix: { spriteKeys, goalKeys, values, stamps, affinities } }: any): unknown => ({ genome: { ...genome }, spriteDesc, goalDesc, spriteKeys, goalKeys, values, stamps, affinities });
      expect(whole(ours.personalityFromSaved(record))).toEqual(whole(port.personalityFromSaved(record)));
    }
    const before = ob.made.length;
    deliver(ob as never, pair[0] as never);
    expect(ob.made.length).toBe(before + 1);
    expect(s.ui).toBeNull();                                  // (asked before the next frame)
    s.frame();
    const ask = await s.ui!;
    expect(ask).toMatchObject({ kind: 'dialog' });
    expect(s.petNames).toHaveLength(3);
    s.answer(null);

    // all of them, the baby too, come out of their files as they are
    const { descriptionsOf } = await import('@/sim/family/pet-looks'), looks = (e: any): unknown => descriptionsOf((e.brain?.petzinfo.saved ?? e.petzinfo).looks, ob.geneticsLib);
    const kit = looks(ob.adopted[2]), { made } = ob.adopted[2].brain.petzinfo.saved.looks;
    expect(kit).not.toBeNull();
    expect(made.marks.length).toBeGreaterThan(0);
    s.checkpoint();
    const next = await startSession({ files: t.files });
    expect(next.s.petNames).toHaveLength(3);
    const again = next.ob.adopted.find((e: any) => e.petzinfo.dependent);
    expect(again.petzinfo.looks.made).toEqual(made);
    expect(looks({ petzinfo: again.petzinfo })).toEqual(kit);
    // grown up it has a file of its own: far smaller than what it looks like, which is not in it
    next.ob.adopted.forEach((e: any) => { e.petzinfo.dependent = 0; e.petzinfo.dependent_pet = null; });
    next.s.checkpoint();
    const file = t.files.pets.get(`${again.name}.pet`)!;
    const { looks: its, ancestors } = JSON.parse(new TextDecoder().decode(file));
    expect(JSON.stringify([its, ancestors]).length).toBeLessThan(2_000);
    expect(file.length).toBeLessThan(15_000);
  }, 120_000);

  test('pets saved by the faithful version are there, and a damaged one is put aside', async () => {
    const h = await (await import('../helpers/port-household')).PortHousehold.start(), [mimi, tom] = await h.adopt(['Catz/Calico', 'Catz/Alley_Cat'], ['Mimi', 'Tom']);
    await h.dress(tom, ['Bowler_Hat']);
    await h.conceive(mimi, tom);
    h.deliver(mimi, 'Kit');
    const [mother, father] = [h.file(mimi), h.file(tom)], broken = father.slice();
    broken[9000]! ^= 1;
    const { FileMap } = await import('@/platform/storage'), folder = (): any => new FileMap();
    const files = { pets: folder(), photos: folder(), pictures: folder(), unreadable: folder(), older: folder() };
    files.pets.set('Mimi.pet', mother).set('Tom.pet', father).set('Broken.pet', broken);
    const t = await startSession({ files });
    expect([...t.s.petNames].sort()).toEqual(['Kit', 'Mimi', 'Tom']);
    expect([[...files.pets.keys()], [...files.older], [...files.unreadable]]).toEqual([['Mimi.pet', 'Tom.pet'], [['Mimi.pet', mother], ['Tom.pet', father]], [['Broken.pet', broken]]]);
    expect(await t.s.ui).toMatchObject({ kind: 'message' });
    t.s.answer(true);
    for (const name of ['Mimi', 'Tom']) t.ob.setPetFromMenu?.(t.ob.adopted.find((e: any) => e.name === name).id);
    t.frames(50);
    t.s.checkpoint();
    expect([...files.pets.keys()].sort()).toEqual(['Mimi.pet', 'Tom.pet']);
  }, 180_000);

  test('every item of its menus leads somewhere', async () => {
    const { APP_FIXES } = await import('@/core/fixes'), { FUN_PACK, PUBLISHER, PUBLISHER_TOO, SAVER_NOW, SCENE_EDITOR, THE_PAGES, TRAVEL_DIARY, WEB_SITE, WEB_SITE_TOO } = await import('@/engine/menus'), { sitesIn } = await import('@/shell/web-site');
    const t = await startSession({ fixes: APP_FIXES }), { s, ob } = t, EXIT = 11021, log: string[] = [], sites: string[] = [];
    await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Tom']);
    t.until(() => !s.travelling && !s.modal);
    const leaves = (items: any[], path: string): [string, number][] => items.flatMap((i) => (i.separator || i.disabled ? [] : i.sub ? leaves(i.sub, `${path} > ${i.text}`) : [[`${path} > ${i.text}`, i.id]]));
    const all = (): [string, number][] => [...s.menuBar().flatMap((m) => leaves(s.menu(m.index), m.title)), ...leaves(s.goToMenu(), 'Go To')];
    const items = all();
    for (const [name, id] of items) {
      if (id === WEB_SITE || id === SCENE_EDITOR || THE_PAGES.has(id) || id === EXIT) { log.push(`${name}: the page's`); continue; }
      const from = ob.events.length;
      expect(s.command(id), name).toBe(true);
      const asked: string[] = [];
      for (let n = 0; s.ui && n < 5; n++) {
        const ui = await s.ui;
        if (ui.kind === 'dialog') sites.push(...sitesIn(JSON.stringify(ui.model.spec.blocks)).flatMap((p) => (typeof p === 'string' ? [] : [`${name}: ${p.site.name}`])));
        asked.push(ui.kind === 'dialog' ? `"${ui.model.spec.title}" [${ui.model.spec.buttons.map((b) => b.label).join(', ')}]` : ui.kind);
        s.answer(null);
      }
      expect(ob.events.slice(from).filter((e: any) => /unported|shellRequest/.test(e[2])), name).toEqual([]);
      log.push(`${name}: ${asked.join(', then ') || (ob.pending !== ob.current ? `goes to ${ob.pending.name}` : 'done at once')}`);
      t.until(() => !s.travelling && !s.modal, 6000);
      // (from there any key leads home)
      if (id === SAVER_NOW) { t.until(() => s.whole === 'saver'); s.keyDown(27); t.until(() => s.whole === null); }
    }
    if (process.env.PETZ_LIST) (await import('node:fs')).writeFileSync(process.env.PETZ_LIST, log.join('\n'));
    expect(items.map(([name]) => name).filter((name) => /help\.|order/i.test(name))).toEqual([]);
    expect(items.map(([name]) => name).filter((name) => /screen saver|desktop/i.test(name))).toEqual(['Options > Activate Screen Saver Now', 'Options > Screen Saver Options...', 'Go To > Desktop']);
    expect(items.filter(([name]) => /^Go To > (www|Petz Pub)/.test(name))).toEqual([['Go To > www.petz.com', WEB_SITE], ['Go To > Petz Publisher', PUBLISHER_TOO]]);
    expect(items.filter(([name]) => name.startsWith('Web >'))).toEqual([['Web > Go To Petz Publisher', PUBLISHER], ['Web > Go To Web Fun Pack', FUN_PACK], ['Web > Go To www.petz.com', WEB_SITE_TOO]]);
    // the box about the game names two, which are links there
    expect(sites).toEqual(['Help > About...: www.babyz.net', 'Help > About...: www.petz.com']);
    expect(items.filter(([, id]) => id === TRAVEL_DIARY).map(([name]) => name)).toEqual(['Petz > Travel Diary']);
    for (const gone of [TRAVEL_DIARY, WEB_SITE_TOO, FUN_PACK, 20021, PUBLISHER, PUBLISHER_TOO, 20020]) expect(s.command(gone)).toBe(false);
  }, 240_000);

  test('the items that are for one place only, and those for pets that are at home, do what they say', async () => {
    const t = await startSession(), { s, ob } = t;
    const item = (name: string): any => { for (const m of s.menuBar()) { const found = s.menu(m.index).find((i) => i.text.startsWith(name)); if (found) return found; } return null; };
    const goTo = (name: string): void => { ob.goToAreaByName(name); t.until(() => s.area === name && !s.travelling); t.frames(5); };
    const HERE = { 'Toy Closet': ['Clear Supply Case', 'Cleanup Toy Closet'], 'Clothes Closet': ['Cleanup Clothes Closet'], 'Adoption Center': ['Adopt Petz Now'] };
    for (const place of Object.keys(HERE)) {
      goTo(place);
      for (const [where, names] of Object.entries(HERE)) for (const name of names) expect([place, name, !item(name).disabled]).toEqual([place, name, where === place]);
    }

    goTo('Toy Closet');
    const inCase = (): number => ob.case.s.vars.hosted.filter((x: any) => x?.toy && !x.vars.delete).length;
    expect(inCase()).toBe(9);
    s.command(item('Clear Supply Case').id);
    t.frames(5);
    expect(inCase()).toBe(0);
    for (const [place, name, toy] of [['Toy Closet', 'Cleanup Toy Closet', 'Tennis Ball'], ['Clothes Closet', 'Cleanup Clothes Closet', 'Bowler Hat']] as const) {
      goTo(place);
      await ob.run.loadToy(ob.io, toy);
      ob.run.makeToy(toy, [500, 600]);
      t.frames(5);
      const lies = (): boolean => ob.run.area.some((x: any) => x.toy === toy && !x.vars.delete);
      expect(lies()).toBe(true);
      s.command(item(name).id);
      t.frames(5);
      expect([name, lies()]).toEqual([name, false]);
    }

    goTo('Adoption Center');
    ob.run.adpt.pick = 0;
    ob.run.adpt.loadPetz(3000, true, true);
    t.frames(150);
    s.command(item('Adopt Petz Now').id);
    t.until(() => !!s.ui, 100);
    expect(await s.ui).toMatchObject({ kind: 'dialog' });
    s.answer(['Mimi', 'Player']); s.answer(true);
    t.until(() => s.area !== 'Adoption Center' && !s.travelling);
    t.frames(150);

    // while it is out only its profile is there to choose
    const WITH_PETS = ['Rename Petz', 'Return Petz', 'Copy Petz', 'Spay/Neuter Petz'];
    const off = (session: TestSession): boolean[] => ['Profile', ...WITH_PETS].map((name) => !!session.s.menu(2).find((i) => i.text.startsWith(name))!.sub![0]!.disabled);
    expect(off(t)).toEqual([false, true, true, true, true]);
    s.checkpoint();
    const next = await startSession({ files: t.files });
    expect(off(next)).toEqual([false, false, false, false, false]);
    for (const name of WITH_PETS) {
      next.s.command(next.s.menu(2).find((i) => i.text.startsWith(name))!.sub![0]!.id);
      next.s.frame();
      const ui: any = await next.s.ui;
      expect([name, ui?.kind]).toEqual([name, name === 'Copy Petz' ? 'save' : 'dialog']);
      for (let i = 0; next.s.ui && i < 5; i++) next.s.answer(null);
    }
    expect(next.s.petNames).toEqual(['Mimi']);
  }, 120_000);

  test('whether to ask before a web page is opened is remembered, until General Options brings all questions back', async () => {
    const { s, ob } = await startSession(), { pickArea } = await import('@/sim/session/go-to-menu');
    // (the item is in the menu of the case's Go To button too)
    pickArea(ob, [10, 10]);
    s.frame();
    expect(((await s.ui) as any).items.map((i: any) => i.text)).toContain('www.petz.com');
    s.answer(null);
    expect(s.asksBeforeWeb).toBe(true);
    s.asksBeforeWeb = false;
    expect([s.asksBeforeWeb, ob.reg.get('Confirm Web Launch', 1)]).toEqual([false, 0]);
    s.command(20010);
    const ui: any = await s.ui;
    s.answer(ui.model.answer({ button: 1, values: { 1139: true } }));
    s.checkpoint();
    expect([s.asksBeforeWeb, ob.reg.get('Confirm Web Launch', 0)]).toEqual([true, 1]);
  });

  test('two messages of one frame come one after the other', async () => {
    const { s, ob, frames } = await startSession();
    frames(5);
    const { run } = ob, play = run.runFrame;
    run.runFrame = function (...a: unknown[]): unknown {
      run.runFrame = play;
      ob.warningWithShutoff(0x20, 0x158C, 0x1589, 'a test');
      ob.pushRequest(9, { items: [{ id: 1, text: 'One' }], at: [10, 10] });
      return play.apply(run, a);
    };
    s.frame();
    expect(await s.ui).toMatchObject({ kind: 'message', shutoff: true });
    s.answer(s.messageAnswer(true, false));
    expect(await s.ui).toMatchObject({ kind: 'menu' });
    s.answer(null);
    expect(s.ui).toBeNull();
  });

  test('leaving an area tells the sounds to stop, before the next area\'s begin', async () => {
    const { s, ob, sounds, until, frames } = await startSession();
    ob.goToAreaByName('Family Room');                         // (a first game begins in the Adoption Center, which stops none)
    until(() => s.area === 'Family Room');
    frames(30);
    sounds.length = 0;
    ob.goToAreaByName('Beach');
    until(() => s.area === 'Beach');
    expect(sounds.map((e) => e[2])).toContain('XSoundStopAll');
    const stop = sounds.findIndex((e) => e[2] === 'XSoundStopAll');
    expect(sounds.slice(stop).some((e) => e[2] === 'sound' && e[1] === null)).toBe(false);
  });
});
