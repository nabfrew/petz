import { describe, expect, it } from 'vitest';
import { Need, State } from '@/sim/mind/words';
import { same, stateFor } from '../helpers/two-minds';

describe('a pet in the basket, against the faithful version', () => {
  it.each(['jumpIntoBasket', 'droppedInBasket', 'peekFromBasket', 'endPeekFromBasket', 'jumpOutOfBasket'] as const)('does the same: %s', async (state) => {
    const { fails, seen } = await same(1200, (w, roll) => {
      const basket = w.toys[0] as any, inside = roll(3) ? w.other.sprite : null, moves = roll(4) === 0;
      let asked = 0;
      const at = (dy: number) => (): number[] => [500 + (moves && ++asked > 2 ? 3 : 0), 600 + dy];
      w.run.beh[basket.id] = { getInBasketPoint: at(50), getCenterLipPoint: at(35), moveAlpoInside: (_run: unknown, _basket: unknown, who: any, by: any) => w.log.push(['goes in', who.id, by?.id ?? by]) };
      stateFor(w, roll, State[state], 14, (b) => {
        b.about = basket;
        b.shl.fullGame = roll(5) ? 1 : 0;
        if (roll(2)) b.shl.place = 0;
        b.shl.dialogsOpen = roll(2);
        b.getOtherPetInBasket = () => inside;
        for (const pet of [b, w.other]) if (roll(2)) pet.needs[Need.age] = 20;
        Object.assign(b, { basketHow: 1 + roll(3), basketSide: 1 + roll(3), strokedInBasket: roll(4) ? 0 : 1, count: roll(4), happened: roll(2) });
        w.other.basketSide = 1 + roll(3);
        if (roll(2)) b.vm.startPose = b.mapFromUNeutral(0x18 + roll(2));
        if (roll(3)) b.cued = (n: number) => n === [0, 7][roll(2)];
      });
    }, ['drawnWith', 'drawnHow']);
    expect([...fails]).toEqual([]);
    expect(seen).toContain(state === 'droppedInBasket' ? 'addGoal' : state === 'jumpOutOfBasket' ? 'setPlanStepStatus' : 'newState');
  });
});
