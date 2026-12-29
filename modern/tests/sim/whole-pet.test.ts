// A whole pet in a session, and everything that can happen to it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Brain } from '@/sim/mind/brain';
import { Event } from '@/sim/mind/words';
import { startSession } from '../helpers/session';
import { haveData } from '../helpers/port';

describe.skipIf(!haveData)('the whole pet', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('takes whatever can happen to it', async () => {
    const t = await startSession({ isDrawn: true });
    t.ob.goToAreaByName('Adoption Center');
    t.until(() => t.s.area === 'Adoption Center' && !!t.ob.run.adpt);
    const b = t.ob.run.adpt.loadPetz(3000, true, true) as Brain;
    t.until(() => !b.behindDoor);
    const [thing] = b.pet.run.area.filter((s) => s !== b.sprite);
    expect(thing).toBeDefined();
    let heard = 0;
    for (const about of [thing!, b.cursorSprite]) for (const event of Object.values(Event)) for (let i = 0; i < 4; i++) {
      if (event === Event.eaten) continue;                     // (nothing here can be)
      b.pushEvent(event, about, null);
      heard += b.eventsQ.length;
      t.frames(3);
    }
    expect(heard).toBeGreaterThan(100);
  }, 60000);
});
