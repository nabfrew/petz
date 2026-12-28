// White Shell (Toyz/White Shell.toy): the shell DLL with its own PlayFoleySound 0x100011E0.
import { Shell } from './_shell.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { grabbing } from './_toy_sprite3d.js';

export class T extends Shell {
  foley(run, t, kind, flavor) {
    if (kind === 0 && run.percentChance(25) && grabbing(t) === 'cursor') {
      playSoundIndex(run, t, (run.rand() >> 2) % 3, false, 100, 0, 0);
    }
    playFoleySound(run, t, kind, flavor);
  }
}
