// What the faithful version's brain tells a pet's fudgers: brainEvent takes its lists of a word and arguments, in which a
// fudger is named by its place in the original's memory. (Most of what the brain says there is for its log.) Goes when the brain's calls are ours.
import type { Eyelids } from '../body/pet-fudge';
import { NO_SPRITE, type Target } from '../body/env';
import { PetFudge as Fudge, channelAt } from '../body/pet-fudge';

type BrainEvent =
  | ['setHeadTracking', on: boolean | number, sprite: Target | null, mode: number, rate: number, eyesOnly: boolean | number]
  | ['setHeadTarget', x: number, y: number, side: number]
  | ['eyes', Eyelids | 'resetEyelids']
  | [`fudger.${string}`, place: number, ...values: [number, number, number, number]];

/** The breed that some looks belong to: 'Catz/Calico/LNZ/CA.lnz' -> 'Catz/Calico'. */
export const breedKey = (lnzPath: string | null): string | null => /([^/\\]+)[/\\]([^/\\]+)[/\\]LNZ[/\\]/.exec(lnzPath ?? '')?.slice(1).join('/') ?? null;

export class PetFudge extends Fudge {
  brainEvent(e: BrainEvent): void {
    if (e[0] === 'setHeadTracking') {
      const on = !!e[1], sprite = e[2] as Target | null;
      this.setHeadTracking(on, on ? sprite ?? NO_SPRITE : sprite, e[3] as number, e[4] as number, !!e[5]);
    }
    else if (e[0] === 'setHeadTarget') this.setHeadTarget([e[1] as number, e[2] as number], e[3] as number);
    else if (e[0] === 'eyes') { if (e[1] === 'resetEyelids') this.resetEyelids(); else this.eyelids(e[1] as Eyelids); } else if (e[0].startsWith('fudger.')) {
      const [verb, place, a, b, c, d] = e as [string, number, number, number, number, number], f = this.fudgers[channelAt(place)]!;
      switch (verb) {
        case 'fudger.setAimTarget': f.setAimTarget(a); return;
        case 'fudger.setDriftTarget': f.setDriftTarget(a); return;
        case 'fudger.setAimRate': f.setAimRate(a); return;
        case 'fudger.setDefaultAimRate': f.setDefaultAimRate(a, b, c, d); return;
        case 'fudger.reset': f.reset(); return;
        case 'fudger.setNow': f.setFudgerNow(a); return;
        case 'fudger.alignOverSteps': f.setupAlign(a); f.alignOverStepsGo(b); return;
        case 'fudger.setState': f.state = 'idle'; return;
        case 'fudger.setAimOff': f.aimOff = a; return;
        // (the faithful version has a word for the limit that the looks give)
        case 'fudger.setLowerLim': f.setLowerLim(typeof a === 'number' ? a : this.pet.xb.L.headTiltLimits[0]); return;
      }
    }
  }
}
