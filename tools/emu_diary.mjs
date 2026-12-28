// tools/emu_diary.py's run_port on faithful/diary.js.
import { readFileSync } from 'node:fs';
import * as D from '../faithful/diary.js';

const hex = (b) => Buffer.from(b).toString('hex');

export function runDiary(c) {
  const ob = { shl: { f4D8: 0 }, dlg: { f34: 0 }, diaryFile: new Uint8Array(Buffer.from(c.file, 'hex')), diaryDlg: null, diarySeq: 0,
    diaryMenu: new Uint8Array(readFileSync(new URL(`../data/Petz_4/MENU/${D.MENU_POPUP}.bin`, import.meta.url))),
    event() {}, petzString: (n) => String(n) };
  const out = [];
  for (const steps of c.openings) {
    const g = D.doTravelDiary(ob);
    let ui = g.next().value, edits = null;
    for (const [left, typed, cid, pic, yes] of steps) {
      if (ui.init) { edits = [...ui.texts]; ui.init = false; }
      if ((cid === D.PREV && !ui.prev) || (cid === D.NEXT && !ui.next)) continue;   // a disabled button
      const [a, b, n] = ui.page;
      out.push([`${a}|${n} ${b}|${n}`, [...edits], ui.pictures, ui.prev, ui.next, ob.diaryDlg.d.dirty]);
      edits = edits.map((e, i) => typed[i] ?? e);
      ui = g.next({ id: cid, texts: [...edits], changed: typed.map((t) => t !== null), left }).value;
      if (ui?.kind === 'openfile') ui = g.next(pic).value;
      else if (ui?.kind === 'message') { out.push('ask'); ui = g.next({ id: yes ? 6 : 7 }).value; }
    }
    out.push(hex(ob.diaryFile));
  }
  return out;
}
