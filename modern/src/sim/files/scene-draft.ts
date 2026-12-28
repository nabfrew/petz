// A playscene that is being made (scene-file.ts says what is in one): a new one, and what it has in it.
import { boxAt, FIRST_HORIZON } from './scene-drawing';
import { bareName, SCENE_VERSIONS, type GroundKind, type Outline, type PasserPlan, type ScenePlan, type SwitchPlan, type WallKind } from './scene-file';
import { inLetters } from './scene-writer';

export const PLAIN_GROUND: GroundKind = { foot: 0, hole: 0, rolls: 0, grows: 0, bounce: 50, sounds: [] };
export const PLAIN_WALL: WallKind = { watched: 0, hangs: 0 };
/** The transparent colour of a picture, but for a colour itself: there is none; the one of its upper left corner. */
export const NO_CLEAR = -1, CLEAR_CORNER = -2;
export const PLAIN_SWITCH: Omit<SwitchPlan, keyof Outline> = { clear: NO_CLEAR, sounds: [], kind: 0, picture: null };
export const PLAIN_PASSER: Omit<PasserPlan, keyof Outline> = { speed: 50, pause: 14, pace: 50, way: 0, backAndForth: false, clear: NO_CLEAR, names: [], frames: [] };
/** How fast the pictures of an interaction follow each other in a new one. */
export const FIRST_SPEED = 50;

/** A colour as the scene's file says it. White would be the number for none, and what is next to it that for the corner. */
export const clearColour = (red: number, green: number, blue: number): number => (0xff000000 | blue << 16 | green << 8 | (green === 255 && blue === 255 ? Math.min(red, 0xfd) : red)) | 0;
export const colourOfClear = (clear: number): readonly [number, number, number] => [clear & 0xff, clear >> 8 & 0xff, clear >> 16 & 0xff];

/** How often the four groups of sounds are heard in a new one. */
const FIRST_RATES = [15, 42, 62, 85];

/** As the original's begins, for the release that most have who play it today. `number`: any but 0. */
export const emptyScene = (number: number, maker = ''): ScenePlan => ({
  version: SCENE_VERSIONS['4.2'], number, title: '', password: '', icon: null, iconFile: '', flag: 0, saved: 0, maker, about: '', background: '', layout: 0, picture: null, ground: PLAIN_GROUND, wall: PLAIN_WALL,
  horizon: { points: FIRST_HORIZON, after: 0 }, ledges: [], mouseHoles: [], grounds: [], above: [], switches: [], passers: [], timed: [[], [], [], []], rates: FIRST_RATES, sounds: new Map(),
});
export const outlineOf = (points: Outline['points'] = boxAt([100, 100, 200, 200])): Outline => ({ points, after: 0 });

/** The original writes whole paths of its maker's computer where a file's name would do, often with his own name in them. */
export function withoutPaths(plan: ScenePlan): ScenePlan {
  const bare = (names: readonly string[]): string[] => names.map(bareName);
  return { ...plan, background: bareName(plan.background), iconFile: bareName(plan.iconFile), passers: plan.passers.map((q) => ({ ...q, names: bare(q.names) })),
    switches: plan.switches.map((q) => ({ ...q, picture: q.picture && { ...q.picture, names: bare(q.picture.names) } })) };
}

/** With that change in every list of sounds. */
function withLists(plan: ScenePlan, change: (names: readonly string[]) => readonly string[]): ScenePlan {
  const its = <T extends { readonly sounds: readonly string[] }>(q: T): T => ({ ...q, sounds: change(q.sounds) });
  return { ...plan, ground: its(plan.ground), grounds: plan.grounds.map(its), switches: plan.switches.map(its), timed: plan.timed.map(change) };
}
export const withoutSound = (plan: ScenePlan, name: string): ScenePlan =>
  ({ ...withLists(plan, (names) => names.filter((n) => n !== name)), sounds: new Map([...plan.sounds].filter(([n]) => n !== name)) });

/** Its file's name, or one with a number when the scene has another sound that is called so. The same one is not put in twice. */
export function withSound(plan: ScenePlan, file: string, bytes: Uint8Array): { plan: ScenePlan; name: string } {
  const stem = inLetters(file.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '')).replace(/[?*:"<>|]/g, '').trim() || 'Sound';
  const called = (name: string): [string, Uint8Array] | undefined => [...plan.sounds].find(([n]) => n.toLowerCase() === name.toLowerCase());
  let name = `${stem}.wav`;
  for (let n = 2, other = called(name); other; other = called(name = `${stem} (${n++}).wav`)) if (other[1].length === bytes.length && other[1].every((b, i) => b === bytes[i])) return { plan, name: other[0] };
  return { plan: { ...plan, sounds: new Map([...plan.sounds, [name, bytes]]) }, name };
}
/** Sounds that the scene names: those of its file, and those that are not in it. */
export function soundNames(plan: ScenePlan): string[] {
  const all = new Set(plan.sounds.keys());
  withLists(plan, (names) => { names.forEach((n) => all.add(n)); return names; });
  return [...all].filter(Boolean);
}
