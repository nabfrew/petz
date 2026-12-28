// The line under the picture while the game starts: the game's own, one after the other, and by chance when all have been shown.
import { isOn, type Fixes } from '@/core/fixes';
import type { Registry } from '@/sim/keeping/registry';

const NEXT = 'Splash Screen Text Count';
/** What this version does not have (CH-03): the ways to send pets to somebody. */
const NOT_HERE = /on the web|in an email/i;
/** That pets listen: only where there is somebody who can recognise what is said. */
const TALKING = /listen to you|talk to your petz|trick words|simple words/i;

/** `canListen`: the player can talk to the pets here. `file`: how many there are, then one in a line. */
export function nextTip(reg: Registry, file: string, chance: number, fixes: Fixes, canListen = false): string {
  const [count = '', ...lines] = file.split(/\r?\n/), all = lines.slice(0, parseInt(count, 10) || 0), tips = isOn(fixes, 'CH-03') ? all.filter((tip) => !NOT_HERE.test(tip) && (canListen || !TALKING.test(tip))) : all;
  const n = isOn(fixes, 'CH-03') ? tips.length : parseInt(count, 10) || 0, next = reg.get(NEXT, 0);
  if (n <= 0) return '';
  if (next >= 0) reg.set(NEXT, next < n ? next + 1 : -1);
  return tips[next >= 0 && next < n ? next : (chance >>> 0) % n] ?? '';
}
