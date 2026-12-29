// Sessions that nobody looks at: those of scripts/play.mjs, and the tests'. Drawing is a good third of what a frame takes.
import { spriteItems } from '@engine/scene.js';

/** Leaves out the stage's pixels, and nothing else that drawing does. */
export function withoutPixels(stage: any): void {
  stage.fillSavePort = stage.copySavePort = (): void => {};
  stage.drawClipped = (_port: unknown, p: any, _clip: unknown, st: unknown): void => {
    const body = p.pet ?? p.ballz ?? p.mouseObj;
    if (body) {
      // a pet on its way through the door is not drawn (PetSprite.draw)
      const b = p.pet?.brain;
      if (b && !(b.isShown ?? 1) && (b.sm.cur === 0x0e || b.sm.cur === 0x48)) return;
      body.xb.display(body.vm.nbs, [p.rect[0], p.rect[1]]);
    } else if (!p.petDraw && !p.shelf && !p.caseDraw) spriteItems(p, st);     // some toys work out their parts here
  };
}
