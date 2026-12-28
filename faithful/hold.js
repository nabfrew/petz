// A pet holding a sprite: the host moves, the control sprite links, the stacked draw.  A pet's Host (+0x3430, InitHost(3, slotted, 1)) is the pet dict's vars.heldSlot (one entry, null =
// the NULL slot); a held sprite's +0x3B68 (its host) is vars.hostPet.  No rand() here.
import { isToy, hostOf } from './spritesearch.js';
import { setDirty, setDirtyRect as xsSetDirtyRect, spriteXs } from './xstage.js';
import * as X87 from './x87.js';
import { drawCurve, spriteItems, W, H } from './scene.js';

// The pet's Host array (+0x110), one slot
export function heldSlot(petS) {
  const v = (petS.vars ??= {});
  if (!('heldSlot' in v)) v.heldSlot = [null];
  return v.heldSlot;
}

// The pet whose Host holds sp (sp's +0x3B68 when it is a pet's +0x3430)
export const holderOf = (run, sp) => (sp !== null && typeof sp === 'object' ? sp.vars?.hostPet ?? null : null);

const behOf = (run, sp) => (sp !== null && typeof sp === 'object' ? run.beh[sp.id] ?? null : null);

// sp's RemInHostExtraCode(host, NULL, NULL) (vslot 0x204): only the toys' does anything here
export function remInHostExtra(run, sp) {
  const b = behOf(run, sp);
  if (isToy(sp) && b !== null) b.remInHostExtra(run, sp, null, null);
}

// sp's AddInHostExtraCode(host) (vslot 0x200); every host here is EOpen 3
export function addInHostExtra(run, sp, eopen = 3) {
  const b = behOf(run, sp);
  if (isToy(sp) && b !== null) b.addInHostExtra(run, sp, eopen);
}

// AlpoSprite::SetDirty(true) 0x00521E90 (vslot 0x4C) on a pet in the area
export function petSetDirty(run, petS) { setDirty(petS, true); }

// Host::RemAlpo 0x0053E760 on sp's current host -> 'area' | 'crib' | 'pet' | 'toy' | null
export function remAlpo(run, sp) {
  if (run.area.includes(sp)) {
    if (run.xstage) run.xstage.fixStage(sp);         // Area::RemAlpoExtraCode 0x005286B0
    run.areaRemove(sp);
    remInHostExtra(run, sp);
    return 'area';
  }
  if (run.crib.includes(sp)) {
    run.crib.splice(0, run.crib.length, ...run.crib.filter((q) => q !== sp));   // in place (a session's Crib)
    remInHostExtra(run, sp);
    return 'crib';
  }
  const pet = holderOf(run, sp);
  if (pet !== null) {
    const slot = heldSlot(pet);
    for (let i = 0; i < slot.length; i++) if (slot[i] === sp) slot[i] = null;
    petSetDirty(run, pet);                           // AlpoSprite::RemAlpoExtraCode 0x00522000
    sp.vars.hostPet = null;
    remInHostExtra(run, sp);
    return 'pet';
  }
  let owner = sp.vars?.host_toy ?? null;             // spritesearch host_sprite_of
  if (owner === null) for (const q of [...run.area, ...(run.crib || [])]) {
    const h = hostOf(q, run);
    if (h !== null && h.children.some((c) => c === sp)) { owner = q; break; }
  }
  if (owner !== null && typeof owner === 'object' && 'hosted' in (owner.vars ?? {})) {
    remAlpoSprite(run, owner, sp);
    return 'toy';
  }
  return null;
}

// Host::RemAlpo 0x0053E760 out of a sprite's Host that is not a pet's
export function remAlpoSprite(run, owner, sp) {
  const b = behOf(run, owner);
  if (b?.hostRemove) { b.hostRemove(run, owner, sp); return; }
  const v = owner.vars, h = v.hosted;
  for (let i = h.length - 1; i >= 0; i--) if (h[i] === sp) { if (v.slotted) h[i] = null; else h.splice(i, 1); }
  petSetDirty(run, owner);                           // AlpoSprite::RemAlpoExtraCode 0x00522000
  if (run.case && owner === run.case.s) {
    delete sp.vars.in_case;
    sp.vars.rem_host = 'case';                       // the host RemInHostExtraCode is passed
    remInHostExtra(run, sp);
    delete sp.vars.rem_host;
  } else {
    sp.vars.rem_eopen = v.eopen;                     // that host's EOpen (the Yellow Cat Dancer reads it)
    remInHostExtra(run, sp);
    delete sp.vars.rem_eopen;
  }
}

// Host::AddAlpo(sp, arg) 0x0053E570 into the current area
export function addAlpoArea(run, sp) {
  if (run.area.includes(sp)) return;
  (sp.vars ??= {}).s3B78 = run.area.length;
  run.area.push(sp);
  addInHostExtra(run, sp);
}

// Host::AddAlpo(sp, arg) 0x0053E570 into a pet's Host (slotted)
export function addAlpoPet(run, sp, petS, arg) {
  const v = (sp.vars ??= {});
  if ((v.hostPet ?? null) === petS) return;
  const slot = heldSlot(petS);
  v.s3B78 = arg;
  slot[arg] = sp;
  petSetDirty(run, petS);
  v.hostPet = petS;
  addInHostExtra(run, sp);
}

// Oberon::MoveAlpoToHost(sp, pet+0x3430, arg) 0x0054A610
// a toy whose bookkeeping is in another run of the session moves to this one;
// caseshelf.js sets its rehome here (it imports this module)
let shelfRehome = null;
export function setShelfRehome(fn) { shelfRehome = fn; }
function rehomeHere(run, sp) {
  if (run.session && sp && typeof sp === 'object' && 'toy' in sp) shelfRehome?.(run.session, sp, run);
}

export function moveAlpoToHost(run, sp, petS, arg = 0) {
  rehomeHere(run, sp);
  remAlpo(run, sp);
  addAlpoPet(run, sp, petS, arg);
  run.numberSprites();
}

// Oberon::MoveAlpoToHere(sp, arg) 0x0054A5D0: into the current area
export function moveAlpoToHere(run, sp, arg = -1) {
  rehomeHere(run, sp);
  remAlpo(run, sp);
  addAlpoArea(run, sp);
  run.numberSprites();
}

// -- the toy's side
// ScriptSprite::EndControlSprite 0x00459F50 (vslot 0x104) on a sprite that holds nothing
export function endControlSpriteOf(sp) {
  const v = (sp.vars ??= {});
  v.s330C = null;
  v.s3310 = -1;
  v.s3320 = null;
}

// sp's XTSmartPtr +0x3B80 (its object: +0x3B8C) = target (a scene sprite or null), +0x3B90 = mode: a pet's are
// its brain's, another sprite's are vars; both as the z sort reads them (zfix an id, zmode)
export function setZfix(sp, target, mode) {
  const br = sp.pet?.brain ?? null;
  if (br !== null) { br.f3B8C = target; br.f3B90 = mode; }
  else { const v = (sp.vars ??= {}); v.s3B8C = target; v.s3B90 = mode; }
  const on = target !== null && typeof target === 'object';
  sp.zfix = on ? target.id : null;
  sp.zmode = on ? mode : null;
}

// AlpoSprite::SetSpeed 0x00520CD0 (vslot 0x284) / SetAngle 0x00520CF0 (vslot 0x28C): the doubles
export function setSpeed(sp, s) { sp.vars.s3BD8 = s; }
export function setAngle(sp, a) { sp.vars.s3BE0 = a; }

// AlpoSprite::SetVelocity(XTPoint<int>) 0x00522B70 (vslot 0x29C; no class overrides it) on any sprite
export function setVelocity(sp, x, y) {
  const v = sp.vars;
  v.s3BD8 = Math.sqrt(x * x + y * y);
  v.s3BE0 = x === 0 && y === 0 ? 0.0 : X87.atan2(y, x);
  v.s3BE8 = v.s3BF0 = 0.0;
}

// dynamic_cast<AlpoSprite *>(+0x3B68): the sprite that hosts p (a pet that holds it, a toy it is in, the carrying
// case), null in an area or the Crib
export function hostSprite(run, p) {
  const v = p.vars ?? {};
  if ((v.hostPet ?? null) !== null) return holderOf(run, p);
  if ((v.host_toy ?? null) !== null) return v.host_toy;
  if (v.in_case) return v.in_case;                   // Sprite_Case's sprite (caseshelf.js)
  // a pet behind a door: the door is hosted itself, what it gets goes on to the case / the adoption board (0x005208EB)
  return p.pet?.brain?.host?.case?.s ?? null;
}

// g_Stage, the dirty-rect one (xstage.js) or null; the Crib's run has its session's
export function stageOf(run) { return run.xstage ?? run.session?.xstage ?? null; }

// AlpoSprite::SetDirty(rect, b) 0x00520890 (vslot 0x48): hosted by a sprite, the same on that (0x005208EB).
// PORT: only with the dirty-rect stage
export function setDirtyRect(run, p, rect, b) {
  const h = hostSprite(run, p);
  if (h !== null) { setDirtyRect(run, h, rect, b); return; }
  if (!stageOf(run)) {
    if (b) p.xsDirty = true;
    return;
  }
  xsSetDirtyRect(p, rect, b);
}

// AlpoSprite::SetDirty(XRegion &, b) 0x00520920 (vslot 0x44): src's new region into p's
export function setDirtyRegion(run, p, src, b) {
  const h = hostSprite(run, p);
  if (h !== null) { setDirtyRegion(run, h, src, b); return; }        // 0x0052097B
  if (b) p.xsDirty = true;
  if (!stageOf(run)) return;
  for (const rc of spriteXs(src).newreg.rectList()) xsSetDirtyRect(p, rc, b);
}

// AlpoSprite::SetDirty(bool) 0x00521E90 (vslot 0x4C) on a sprite a pet, a toy or the case hosts: its rect when its
// own +0x13C is set, then its region, forwarded to the host; its own flags stay: a toy put on the case's shelf without
// ever having been dirty never dirties the case by its rect; one with a sprite in it always does, and its region keeps
// that sprite's first rects for good (both seen in the running game)
export function hostedSetDirty(run, t, b = true) {
  const pet = hostSprite(run, t);
  if (pet === null) { setDirty(t, b); return; }
  if (t.xsWhole) setDirtyRect(run, pet, t.rect, b);
  setDirtyRegion(run, pet, t, b);
}

// sp->SetUsed(who) (vslot 0x278) on a scene toy -> false for an untranscribed exe override (SET_USED_TBD)
export function setUsed(run, sp, who) {
  const b = behOf(run, sp);
  if (b === null || b.constructor.SET_USED_TBD) return false;
  b.setUsed(run, sp, who);
  return true;
}

// -- the pet's Host passes (Host::RunClicks 0x0053D0E0 / RunAlways 0x0053D150 / RunUpdate 0x0053D1B0)
export function hostRunClicks(run, petS) {
  const slot = heldSlot(petS);
  for (let i = slot.length - 1; i >= 0; i--) {
    const sp = slot[i];
    if (sp === null) continue;
    const b = behOf(run, sp);
    if (b !== null && b.click) b.click(run, sp);
  }
}

export function hostRunAlways(run, petS) {
  const slot = heldSlot(petS);
  for (let i = slot.length - 1; i >= 0; i--) if (slot[i] !== null) run.runAlwaysOne(slot[i]);
}

export function hostRunUpdate(run, petS) {
  const slot = heldSlot(petS);
  for (let i = slot.length - 1; i >= 0; i--) {
    const sp = slot[i];
    if (sp === null) continue;
    const b = behOf(run, sp);
    if (b !== null) b.update(run, sp);
  }
}

// -- the stacked draw
// The pet's BallState +0xE4 stacked sprites for XBallz::DisplayBallzFrame 0x0042E810 (render.js
// render), null when nothing is stacked
export function stackedHook(run, petS, headTotal) {
  const v = petS.vars ?? {};
  const arr = v.ballzStacked ?? [];
  const one = v.ballzStacked1 ?? null;
  if (one === null && !arr.some((q) => q !== null && q !== undefined)) return null;
  return { arr, one, headTotal, draw: (port, sp, mode) => drawStacked(run, sp, port, mode) };
}

// XSprite::DrawStacked(port, mode) 0x00468690 -> the sprite's Draw (vslot 0x74)
export function stackedItems(run, t, mode) {
  const b = behOf(run, t);
  if (b !== null && b.drawFrontItems) {
    if (mode === 2) {
      const r = t.rect;
      if (r[2] <= r[0] || r[3] <= r[1]) return [];
      return b.drawFrontItems(run, t).map((it) => [...it, false]);
    }
    if (mode < 0 || mode > 2) return [];
  }
  return spriteItems(t, run.st);
}

// DrawStacked into the ballz renderer's Port (render.js Port, bottom-up, the stage's bytes while
// the pet draws): the items drawn into a top-down copy, clipped to the sprite's rect, copied back
// A held pet, mouse or ToySprite3D (petDraw): its own Draw (neither the clip nor the mode: 0x0045C730)
export function drawStacked(run, t, port, mode) {
  const items = t.petDraw ? null : stackedItems(run, t, mode);
  if (items !== null && !items.length) return;
  const buf = new Uint8Array(W * H);
  port.store(buf);
  const top = { W, H, img: buf };
  if (items === null) t.petDraw(top);
  else {
    const r = t.rect;                                // xstage copyRect: clipped to the ports
    const l = Math.max(r[0], 0), tp = Math.max(r[1], 0), rr = Math.min(r[2], W), bt = Math.min(r[3], H);
    for (const [strip, fi, x, y, own] of items) {
      if (strip === 'curve') drawCurve(top, fi, x, y);          // the Yellow Cat Dancer's string: no clip
      else if (own) strip.draw(top, fi, x, y);                  // its own rect the clip
      else {
        const tmp = { W, H, img: buf.slice() };
        strip.draw(tmp, fi, x, y);
        if (l < rr) for (let i = tp; i < bt; i++) buf.set(tmp.img.subarray(i * W + l, i * W + rr), i * W + l);
      }
    }
  }
  port.load(buf);
}
