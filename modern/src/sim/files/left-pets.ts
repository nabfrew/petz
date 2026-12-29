// Pets that left: they ran away, or were given back to the Adoption Center. The original moves the file of such a pet to
// "RunAway Petz" or "Returned Petz", from where the player can copy it back. Here it goes into one folder ('left'), as it
// was, behind a head that says which of the two it was, and when:
//
//    0  'PETZLEFT'      8  the version of this form      12  how (How)      16  when: seconds since 1970, a double
//   24  the pet's file
export type How = 'ranAway' | 'givenBack';
export interface LeftFile { readonly how: How; readonly when: number; readonly pet: Uint8Array }

const MARK = 'PETZLEFT', VERSION = 1, HEAD = 24;
/** By their numbers in the file. */
const HOW: readonly (How | null)[] = [null, 'ranAway', 'givenBack'];

export function writeLeft({ how, when, pet }: LeftFile): Uint8Array {
  const file = new Uint8Array(HEAD + pet.length), v = new DataView(file.buffer);
  file.set(new TextEncoder().encode(MARK));
  v.setUint32(8, VERSION, true); v.setUint32(12, HOW.indexOf(how), true); v.setFloat64(16, when, true);
  file.set(pet, HEAD);
  return file;
}

/** Throws when it is none. */
export function readLeft(file: Uint8Array): LeftFile {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < HEAD || new TextDecoder().decode(file.subarray(0, MARK.length)) !== MARK || v.getUint32(8, true) !== VERSION) throw new Error('not the file of a pet that left');
  const how = HOW[v.getUint32(12, true)];
  if (!how) throw new Error('it does not say how the pet left');
  return { how, when: v.getFloat64(16, true), pet: file.subarray(HEAD) };
}
