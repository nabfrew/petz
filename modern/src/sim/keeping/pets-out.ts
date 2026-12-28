// Which pets are out when the game ends: the last of them comes out again when it starts the next time.
import { isOn } from '@/core/fixes';
import { fixesOf, type HasSession } from '../context';
import type { Registry } from '../toys/types';

const PETS_OUT = 'Pets in Playpen';

interface Session extends NonNullable<HasSession['session']> {
  readonly reg: Registry;
  readonly shl: { petsOut: number[]; readonly saves?: unknown; readonly fullGame?: unknown };
  readonly adopted: readonly { readonly id: number }[];
  allPets(): { readonly petId?: number | null; readonly freed?: boolean; readonly deleted?: boolean; /** Still on its way through the door. */ readonly behindDoor?: unknown; readonly petzinfo?: { readonly dependent?: unknown } | null }[];
}

/**
 * OB-540: the original writes down the first two pets that are out, whoever they are; with the resident of a far place
 * among them nobody it knows is found at the next start, and some pet comes instead. To be called after the options are saved.
 */
export function rememberPetsOut(session: Session): void {
  if (!isOn(fixesOf({ session }), 'OB-540') || !session.shl.fullGame || !session.shl.saves) return;
  const ids = session.allPets().filter((b) => !b.freed && !b.deleted && !b.behindDoor && !b.petzinfo?.dependent && session.adopted.some((e) => e.id === b.petId)).map((b) => b.petId!);
  session.shl.petsOut = [ids[0] ?? 0, ids[1] ?? 0];
  session.reg.set(PETS_OUT, [...session.shl.petsOut]);
}
