import { pause } from './pause';
import type { TestSession } from './session';

/** Two pets from the Adoption Center, named through the game's own dialogs -> their minds; they are out, in the place where one gets to from there. */
export async function adoptTwo({ s, ob, until, frames }: TestSession, breeds: [string, string], names: [string, string]): Promise<any[]> {
  ob.goToAreaByName('Adoption Center');
  until(() => s.area === 'Adoption Center' && !!ob.run.adpt);
  for (const [i, breed] of breeds.entries()) {
    ob.run.adpt.pick = i;
    ob.run.adpt.loadPetz(3000 + ob.downloads.petz.findIndex((d: any) => d.display === breed), true, true);
    frames(150);                                            // (until it has come)
    await pause();
  }
  ob.pushRequest(4);
  s.frame();
  for (const n of names) { s.answer([n, 'Player']); s.answer(true); }
  until(() => s.area !== 'Adoption Center');
  frames(150);
  return names.map((n) => ob.adopted.find((e: any) => e.name === n).brain);
}
