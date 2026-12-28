// Every body of the game, each as ours and as the faithful version's, for the tests that compare them.
import { freshBodyState, type BodyState } from '@/sim/body/body-state';
import { BallzBody } from '@/sim/body/ballz-body';
import { FileIndex, fileText, readDescription } from '@/sim/looks/description';
import { Looks } from '@/sim/looks/looks';
import { Variants } from '@/sim/looks/variants';
import { dataFile, dataFiles } from './files';

/** A body that stands, but for this. */
export const ballState = (known: Partial<BodyState> = {}): BodyState => ({ ...freshBodyState(), ...known });

const cached = new Map<string, unknown>();
const once = <T>(key: string, make: () => T): T => { if (!cached.has(key)) cached.set(key, make()); return cached.get(key) as T; };
const file = (path: string): ArrayBuffer => once(path, () => dataFile(path));
const textOf = (path: string): string => once(`text ${path}`, () => fileText(file(path)));
export const manifestIndex = (): FileIndex => once('index', () => new FileIndex(JSON.parse(new TextDecoder().decode(dataFile('manifest.json')))));

const KINDS: Record<string, [string, string]> = { Catz: ['Catz_4_Rez', 'CAT'], Dogz: ['Dogz_4_Rez', 'DOG'] };
/** The looks of all cats and dogs, the young included. */
export const petFiles = (): string[] => dataFiles(/^(Catz|Dogz)\/.*\.lnz$/i);

/** The movements of the looks in a file: those of cats or dogs, or a toy's of the same name. */
function movementsOf(lnz: string): [dir: string, prefix: string] {
  const pet = KINDS[lnz.split('/')[0]!];
  if (pet) return pet;
  const dir = lnz.split('/').slice(0, -2).join('/'), name = lnz.split('/').pop()!.replace(/\.lnz$/i, '').toUpperCase();
  const all = dataFiles(new RegExp(`^${dir}/BHD/.*\\.bhd$`, 'i')).map((f) => f.split('/').pop()!.slice(0, -4));
  const own = all.find((p) => p === name) ?? (all.length === 1 ? all[0]! : 'MOUSE');
  return [dir, own];
}

export const bdt = (dir: string, prefix: string, group: number): ArrayBuffer => file(`${dir}/BDT/${prefix}${group}.bdt`);

export interface BodyOf { looks: Looks; body: BallzBody; frames: [first: number, count: number][] }
export function ourBody(lnz: string, number = 7): BodyOf {
  const [dir, prefix] = movementsOf(lnz), header = file(`${dir}/BHD/${prefix}.bhd`);
  const looks = new Looks(readDescription(lnz, new Variants(number), manifestIndex(), textOf), new DataView(header).getInt16(6, true)).load();
  const body = new BallzBody(header, looks);
  if (lnz.startsWith('Catz/Bunny/')) body.loadBreedFrames(file('Catz/Bunny/BHD/BN.bhd'), null, { dir: 'Catz/Bunny', prefix: 'BN' });
  Object.assign(body.libs[0]!, { dir, prefix });
  body.movements.fileOf = (g) => { const l = body.libs.find(({ g0, bhd }) => g >= g0 && g < g0 + bhd.numGroups)!; return bdt(l.dir!, l.prefix!, g - l.g0); };
  return { looks, body, frames: body.libs.map(({ bhd }) => [bhd.firstFrame, bhd.numFrames]) };
}

/** `modules`: the faithful version's lnz.js and pose.js. */
export function portBody(lnz: string, { Linez, Resolver, loadCacheSync, XBallz }: any, number = 7): any {
  const [dir, prefix] = movementsOf(lnz), header = file(`${dir}/BHD/${prefix}.bhd`);
  const files = once('port index', () => new Resolver(JSON.parse(new TextDecoder().decode(dataFile('manifest.json')))));
  const L = new Linez(loadCacheSync(lnz, number, null, files, textOf), new DataView(header).getInt16(6, true)).load();
  const xb = new XBallz(header, null, L);
  Object.assign(xb.libs[0], { dir, prefix });
  if (lnz.startsWith('Catz/Bunny/')) xb.loadBreedFrames(file('Catz/Bunny/BHD/BN.bhd'), null, { dir: 'Catz/Bunny', prefix: 'BN' });
  xb.loadGroupSync = (g: number) => {
    if (xb._groups.has(g)) return;
    const l = xb.libOfGroup(g), frames = xb._readGroup(g, bdt(l.dir, l.prefix, g - l.g0));
    xb._modifyRaw(frames);
    xb._groups.set(g, frames);
  };
  return xb;
}

/** Numbers that are the same in every run. */
export function dice(seed: number): { int(low: number, high: number): number; chance(p: number): boolean } {
  let s = seed >>> 0;
  const next = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  return { int: (low, high) => low + Math.floor(next() * (high - low + 1)), chance: (p) => next() < p };
}

/** A state of a body with a bit of everything that can be added to a frame. */
export function someState(looks: Looks, frames: BodyOf['frames'], d: ReturnType<typeof dice>): BodyState {
  const n = (r: number): number => d.int(-r, r), nearby = (): number => { const [first, count] = frames[d.int(0, frames.length - 1)]!; return first + d.int(0, count - 1); };
  const some = (p: number, make: () => number[], none: number[]): number[] => (d.chance(p) ? make() : none);
  const s = ballState({ frame: nearby(), pet_scale: looks.defaultScales[0] + n(20), ball_scale: looks.defaultScales[1] + n(20), rot: n(128), tilt: some(0.4, () => [n(60)], [0])[0]!, roll: some(0.3, () => [n(60)], [0])[0]! });
  s.scale_xyz = some(0.2, () => [n(30), n(30), n(30)], [0, 0, 0]);
  s.leg = some(0.3, () => [n(30), n(30)], [0, 0]);
  s.head = some(0.7, () => [n(80), n(70), n(40)], [0, 0, 0]);
  s.eye_size = some(0.3, () => [n(4), n(4)], [0, 0]);
  s.pre = some(0.1, () => [n(128), n(128), n(128), n(128)], [0, 0, 0, 0]);
  if (d.chance(0.4)) { s.blend_frame = nearby(); s.blend_pct = d.int(1, 99); s.blend_off = [n(60), n(60), n(60)]; }
  for (let l = 0; l < 5; l++) {
    if (d.chance(0.45)) { const at = nearby(); s.diff_a[l] = at; s.diff_b[l] = d.chance(0.05) ? 999_999 : at + d.int(0, 6); s.diff_norot[l] = d.chance(0.3); } else s.diff_a[l] = s.diff_b[l] = -1;
  }
  if (d.chance(0.1)) { s.after_tilt_fixed = true; s.after_tilt = n(12); }
  return s;
}

/** Gives a pet's body, ours or the faithful version's, the movements that a state needs, for a pet drawn without a game around it. */
export async function readyFor(xb: any, state: BodyState): Promise<void> {
  if (xb.prepare) { await xb.prepare(state); return; }             // the faithful version's
  xb.movements.fileOf = (g: number) => {
    const l = xb.libs.find(({ g0, bhd }: any) => g >= g0 && g < g0 + bhd.numGroups)!;
    return bdt(l.dir, l.prefix, g - l.g0);
  };
}
