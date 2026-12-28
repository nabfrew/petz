// Files of the games before the fourth, made up: nobody here has real ones. And files of the fourth, changed by hand.
import * as PortFile from '@port/petfile.js';

const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const pad = (s: string, n: number): Uint8Array => { const b = new Uint8Array(n); b.set(latin1(s).subarray(0, n)); return b; };

export const FIELDS = ['flag_04', 'f08', 'f0c', 'f10', 'f14', 'f18', 'neglect_limit', 'f20', 'f24', 'runaway_limit', 'flag_2c', 'time_30', 'time_34', 'time_38', 'time_3c', 'time_40', 'time_44', 'time_saved', 'f4c'];
const NEEDS = [0x7c98, 0x7c9c, 0x7ca0, 0x7ca4, 0x7ca8, 0x7cac, 0x7cd0, 0x7cd4, 0x7cd8], TRICKS = 0x450c, OF_A_KIND = 300;

/** One of Petz II. */
export function secondGame(breed: string, isDog: boolean, { name = 'Old', fields = {}, needs = [90, 50, 40, 0, 0, 0, 10, 3, 5], tricks = {}, behind = new Uint8Array(0) }:
  { name?: string; fields?: Record<string, number>; needs?: number[]; tricks?: Record<number, number[]>; behind?: Uint8Array } = {}): Uint8Array {
  const block = new Uint8Array(PortFile.V2_BLOCK), v = new DataView(block.buffer);
  const all: Record<string, number> = { f08: 2, f0c: 10, f10: 10, f14: 1, f18: 10, neglect_limit: 40, f20: 0x65, f24: 0x65, runaway_limit: 90, f4c: 1234, ...fields };
  FIELDS.forEach((f, i) => { v.setInt32(4 * i, all[f] ?? 0, true); });
  for (let i = 0; i < 200; i++) v.setInt16(0x4c + 0x1c * i, -1, true);
  for (const [kind, numbers] of Object.entries(tricks)) numbers.forEach((n, i) => { v.setInt32(TRICKS + OF_A_KIND * Number(kind) + 4 * i, n, true); });
  NEEDS.forEach((at, i) => { v.setInt32(at, needs[i]!, true); });
  const loadinfo: any = { session_id: 7, name: pad(name, 256), breed: pad(breed, 256), path: pad(`\\Resource\\${isDog ? `Dogz\\${breed}.dog` : `Catz\\${breed}.cat`}`, 260), pad306: new Uint8Array(2), dll_index: 0, id_30c: -1,
    load_type: isDog ? 1 : 0, flags: 1, version: PortFile.VERSION2, loadinfo_checksum: 0, petzinfo_checksum: PortFile.checksum(block) };
  loadinfo.loadinfo_checksum = PortFile.loadinfoChecksum(loadinfo);
  return PortFile.writePet({ loadinfo, petzinfo: null, v2_block: block, thumbs: [], trailing: behind });
}

export const dogzIni = (name: string, breed = 'Terrier.lnz', more = ''): Uint8Array => latin1(`[Other]\r\nPet Name=No\r\n[Dogz]\r\nYour Pet=C:\\DOGZ\\DATA\\${breed}\r\nPet Name=${name}\r\nage=4\r\n${more}`);
export const catzIni = (name: string, breed = 'Acalico.lnz', more = ''): Uint8Array => latin1(`[Catz]\r\nCat1=PTZFILES\\CAT\\RESOURCE\\${breed}\r\npetName="${name}"\r\nAge1=2\r\n${more}`);
export const colours = (lids: number, balls: number[]): Uint8Array => latin1(`; colors\r\n[256 Eyelid Color]\r\n${lids}\r\n[256 Ball Color]\r\n${balls.map((c) => `${c}\t; ball`).join('\r\n')}\r\n[Next]\r\n`);

/** The file of a pet of the fourth game with something changed, and right sums all the same. */
export function changed(file: Uint8Array, change: (pet: any) => void): Uint8Array {
  const pet = PortFile.readPet(file);
  change(pet);
  return PortFile.writePet(PortFile.seal(pet));
}
