// The Go To menu, the WM_COMMAND handler and the accelerators.
// No rand().
import * as SM from './shellmenu.js';
import { nuke } from './closet.js';
import { menuPick } from './toybeh/_sprite_pcan.js';

// MENU 122's popup: [id, text]; null = a separator
export const MENU_122 = [[11000, 'Adoption Center'], [11001, 'Clothes Closet'], [11002, 'Toy Closet'], null, null,
  null, [11003, 'Editor'], [11008, 'Custom Scenes'], null, [11018, 'Playpen'], [11019, 'Desktop'], null,
  [11020, 'www.petz.com'], [11022, 'Petz Publisher'], null, [11021, 'Exit']];

// ACCELERATOR 125 (flags 0x02 FNOINVERT, ASCII): the control code (letter - 'A' + 1) -> the command
export const ACCELERATORS = new Map([[1, 11000], [16, 11018], [20, 11002], [5, 11003], [3, 11001], [2, 11009],
  [25, 11010], [11, 11011], [6, 11012], [14, 20035], [23, 11013], [18, 11014], [15, 11015], [19, 11016], [7, 11017]]);

// PetzApp_DoWMCommand's direct Oberon_GoToAreaByName ids (11009..11017: the accelerators skip the
// travel transition, QUIRK) [ORIG-BUG OB-47]
export const GOTO_IDS = new Map([[11000, 'Adoption Center'], [11001, 'Clothes Closet'], [11002, 'Toy Closet'],
  [11003, 'Editor'], [11009, 'Beach'], [11010, 'Back Yard'], [11011, 'Kitchen'], [11012, 'Family Room'],
  [11013, 'Wild West'], [11014, 'Arabia'], [11015, 'South Seas Island'], [11016, 'Snow Scene'],
  [11017, 'Gypsy Circus'], [11018, 'Playpen'], [11019, 'Fullscreen']]);

export const SEP_ID = 0x2AFC;
export const MORE_HOME = 0x2CEA, MORE_TRAVEL = 0x2EDE, MORE_CUSTOM = 0x36AE;
export const NO_CUSTOM = 0x4E94;
const STR_MORE = 0x1C08, STR_NO_CUSTOM = 0x1C0C;

// PORT: the work area's height (1024x768 less a 30-pixel task bar); index.html
// passes screen.availHeight
export const WORK_AREA_H = 738;

const cdiv = (a, b) => Math.trunc(a / b);

export class WinMenu {
  constructor() { this.items = []; this.custom = []; this.texts = []; }
  text(it) { return this.texts[it.data]; }
  find(id) {
    for (const it of (id >= 12000 && id <= 13999 ? this.custom : this.items)) if (it.id === id && !it.sep) return it;
    return null;
  }
  // the popup as dialogs.js menu() shows it
  uiItems() {
    const one = (it) => ({ id: it.id, text: it.sep ? '' : this.text(it), disabled: !!(it.state & 3), sep: it.sep,
      sub: it.sub ? this.custom.map(one) : null });
    return this.items.map(one);
  }
}

// Oberon::GetArea(name) -> vslot 0x38 GetIsNeeded: DownloadArea::GetIsNeeded 0x00528960 = kind bit 2
const isNeeded = (e) => !!(e.flags & 4);

// WinMenu::BuildGotoMenu 0x00478DB0
export function buildGotoMenu(ob, workH = null) {
  if (workH === null) workH = ob.shl.f2A8 - ob.shl.f2A0;
  const m = new WinMenu();
  const mx = cdiv(workH - 350, 30), half = cdiv(mx, 2), rest = mx - half;
  const more = ob.petzString(STR_MORE);
  let homeAt = 0, travelAt = 0;
  MENU_122.forEach((e, pos) => {
    if (e === null) {
      m.items.push({ id: SEP_ID, data: 0, state: 3, sep: true, sub: false });
      if (homeAt === 0) { travelAt = pos + 2; homeAt = pos + 1; }
    } else {
      m.texts.push(e[1]);
      m.items.push({ id: e[0], data: m.texts.length - 1, state: 0, sep: false, sub: e[0] === 11008 });
    }
  });
  const counted = ob.downloads.areas.filter((e) => (!isNeeded(e) || e.breed === 'Family Room') && !(e.flags & 0x20));
  let home = counted.filter((e) => !(e.flags & 0x40)).length;
  let travel = counted.length - home;
  let capHome = false, capTravel = false;
  if (home > half) {
    if (travel <= rest) {
      if (mx - travel < home) { capHome = true; home = mx - travel; }
    } else { home = half; travel = rest; capHome = capTravel = true; }
  } else if (travel > mx - home) { travel = mx - home; capTravel = true; }
  for (const e of counted) {
    m.texts.push(e.breed);
    const it = { data: m.texts.length - 1, state: 0, sep: false, sub: false };
    if (!(e.flags & 0x40)) {
      if (home > 0) { it.id = 11100 + homeAt; m.items.splice(homeAt, 0, it); home--; homeAt++; travelAt++; }
    } else if (travel > 0) { it.id = 11500 + travelAt; m.items.splice(travelAt, 0, it); travel--; travelAt++; }
  }
  if (capHome) { const it = m.items[homeAt - 1]; m.texts[it.data] = `${more}Home Scenes...`; it.id = MORE_HOME; }
  if (capTravel) { const it = m.items[travelAt - 1]; m.texts[it.data] = `${more}Travel Scenes...`; it.id = MORE_TRAVEL; }
  const user = ob.downloads.userAreas;               // the Custom Scenes submenu
  if (!user.length) {
    m.texts.push(ob.petzString(STR_NO_CUSTOM));
    m.custom.push({ id: NO_CUSTOM, data: m.texts.length - 1, state: 3, sep: false, sub: false });
  }
  user.slice(0, Math.max(mx, 0)).forEach((name, i) => {
    m.texts.push(name);
    m.custom.push({ id: 12000 + i, data: m.texts.length - 1, state: 0, sep: false, sub: false });
  });
  if (mx > 0 && mx < user.length) {
    const it = m.custom[mx - 1];
    m.texts[it.data] = `${more}Custom Scenes...`;
    it.id = MORE_CUSTOM;
  }
  ob.winmenu = m;
  return m;
}

// WinMenu::SetGotoMenuEnableState 0x00479920
export function setGotoMenuEnableState(ob) {
  const m = ob.winmenu;
  let name = ob.current.name;
  if (name === 'Fullscreen' || name === 'Active Background') name = 'Desktop';
  for (const menu of [m.items, m.custom]) {
    for (const it of menu) {
      if (m.text(it) === name) it.state = 3;
      else if ((it.state & 3) && it.id !== NO_CUSTOM) it.state = 0;
    }
  }
}

// Oberon::PickArea 0x0054B050: shell request 9 with WinMenu+0x5C
export function pickArea(ob, pt) {
  setGotoMenuEnableState(ob);
  [ob.shl.f48C, ob.shl.f490] = pt;
  ob.shl.f494 = 0;
  ob.pushRequest(9, { items: ob.winmenu.uiItems(), at: [...pt], menu: 'goto' });
}

// PetzApp_DoWMCommand 0x004740A0, a generator -> true when handled
export function* doWmCommand(ob, id) {
  if (id > 11099 && id < 14000) { yield* setAreaByMenuText(ob, id); return true; }
  if (id >= 100 && id < 114) { menuPick(ob, id - 100); return true; }   // the Paint Can's colours (0x004741B3)
  if (GOTO_IDS.has(id)) { ob.goToAreaByName(GOTO_IDS.get(id)); return true; }
  if (id === 11021 || id === 20003) { ob.event(null, 'close'); return true; }
  if (id === 20035) { if (ob.shl.f274 === 0) ob.dlg.f60 = 1; return true; }
  if (id === 20045 || id === 20046) {                 // Cleanup Toy / Clothes Closet: NukeToyz / NukeClot (0x004744CE / 0x004744E3)
    nuke(ob, id === 20045 ? 'Toy_Closet' : 'Clothes_Closet');
    return true;
  }
  if (id === 11008) return false;
  if (yield* SM.doCommand(ob, id)) return true;      // the menu bar's (shellmenu.js)
  ob.event(null, 'unported', 'WM_COMMAND', id);
  return true;
}

// WinMenu::SetAreaByMenuText 0x00479800
export function* setAreaByMenuText(ob, id) {
  if (id === MORE_HOME || id === MORE_TRAVEL || id === MORE_CUSTOM) { yield* doGotoMoreScenesDialog(ob, id); return; }
  const m = ob.winmenu;
  const it = m.find(id);
  goTrnOrNot(ob, m.texts[it !== null ? it.data : 0]);
}

// text + "Trn" when Oberon::GetArea finds that area, else text; GoToAreaByName
export function goTrnOrNot(ob, text) {
  let name = text + 'Trn';
  if (ob.find(name) === null) name = text;
  ob.goToAreaByName(name);
}

// the DIALOG 215 proc's WM_INITDIALOG (0x00480265): [title, the listbox strings]
export function moreScenes(ob, id) {
  const more = ob.petzString(STR_MORE);
  if (id === MORE_HOME) {
    return [more + 'Home Scenes', ob.downloads.areas.filter((e) => (!isNeeded(e) || e.breed === 'Family Room')
      && !(e.flags & 0x60)).map((e) => e.breed)];
  }
  if (id === MORE_TRAVEL) {
    return [more + 'Travel Scenes', ob.downloads.areas.filter((e) => (!isNeeded(e) || e.breed === 'Family Room')
      && !(e.flags & 0x20) && (e.flags & 0x40)).map((e) => e.breed)];
  }
  return [more + 'Custom Scenes', [...ob.downloads.userAreas]];
}

// DoGotoMoreScenesDialog 0x004804F0: the answer is the list index or null
export function* doGotoMoreScenesDialog(ob, id) {
  if (ob.shl.f4D8 !== 0) return;
  ob.shl.f4D8 = 1;
  ob.dlg.f34 += 1;
  const [title, names] = moreScenes(ob, id);
  const pick = yield { kind: 'dialog', id: 215, title, list: names };
  if (pick !== null && pick !== undefined && pick >= 0 && pick < names.length) goTrnOrNot(ob, names[pick]);
  ob.shl.f4D8 -= 1;
}
