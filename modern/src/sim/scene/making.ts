// How the things of a scene are made: its scenery, from its file, and toys, from theirs.
import type { Rect } from '../mind/sprites';
import { Attr } from '../mind/words';
import { holds, thingsOf } from '../stage/scene-file';
import { applyFlags } from '../toys/abilities';
import { fixSessionId } from '../toys/number';
import { clipToPlaypen } from '../toys/place';
import { noAttributes } from '../toys/state';
import { Toy, newToyVars } from '../toys/toy';
import type { ToySprite } from '../toys/types';
import type { Scenery } from '../rooms/room';
import { Film } from './film';
import type { Scene } from './scene';
import type { SceneFile, SceneSprite, SpriteCode, ToyCodeMade, ToyKit } from './types';

// ---------------------------------------------------------------- scenery

/** Numbers under which scenery is known to the pets, from which on a free one is taken. */
const NUMBERS: Readonly<Record<string, number>> = { 'Circus_Shelves A': 3000, DistantDog: 4000 };
const numbersFor = (scene: string, name: string): number =>
  name.startsWith('Kitchen_Cabinet') ? 5000 : scene === 'Snow_Scene' && name !== 'Lair' ? 4000 : NUMBERS[name] ?? 1000;

/** What it is to the pets: its kind, its other properties, its name. */
export function describe(s: { vars: object }, { etype, adj: more = [], name }: NonNullable<NonNullable<SceneFile['sprites']>[number]['alpo']>): void {
  const adj = noAttributes();
  adj[Attr.type] = etype;
  for (const [attr, value] of more) adj[attr] = value;
  Object.assign(s.vars, { adj, name });
}

/** What every sprite of a scene has; what the scene's file says about it, if it is in there. */
export function makeSprite<S extends object>(run: Scene, made: S): S & SceneSprite {
  const s = made as S & SceneSprite, { alpo } = (run.sc.sprites ?? []).find((q) => q.id === s.id) ?? {};
  s.player = s.strip ? new Film(s.strip) : null;
  if (s.player) s.player.cur = s.frame!;
  s.armed = true;
  s.vars = {};
  if (alpo) {
    describe(s, alpo);
    if (alpo.name) s.sid = run.session.newSessionId(numbersFor(run.name, alpo.name));
  }
  run.props[s.id] = s;
  run.stamp(s);
  return s;
}

/** The part of a scene's file about these things, or about all others. */
export const only = (sc: SceneFile, ids: readonly string[], these = true): SceneFile =>
  ({ ...sc, sprites: (sc.sprites ?? []).filter((s) => ids.includes(s.id) === these) });

/** Things of the file that are nowhere yet: their code brings them in. */
export function makeWaiting(run: Scene, sc: SceneFile): void {
  for (const { id, when, filmstrip, z, sortFlag, draw, stacked } of sc.sprites ?? []) {
    if (!filmstrip || z == null || id in run.props || !holds(when, run.st)) continue;
    const rect: Rect = [0, 0, 0, 0];
    run.crib.push(makeSprite(run, { id, strip: run.sceneStrips.get(filmstrip), frame: -1, rect, z, flag: !!sortFlag, draw: draw ?? null, zfix: null, zmode: null, stacked: !!stacked }));
  }
}

/** Things of the file, made while the scene runs. */
export function makeThings(run: Scene, ids: readonly string[]): void {
  const these = only(run.sc, ids);
  for (const s of thingsOf(these, run.st, run.sceneStrips)) run.area.push(makeSprite(run, s));
  makeWaiting(run, these);
}

/** Gives those of them their code that have some. */
export function makeCode(run: Scene, scenery: Readonly<Record<string, Scenery>>, ids: readonly string[]): void {
  for (const [id, Code] of Object.entries(scenery)) {
    const s = run.props[id];
    if (s && ids.includes(id)) run.beh[id] = new Code(run as never, s as never) as unknown as SpriteCode;
  }
}

// ---------------------------------------------------------------- toys

/** `index`: 0 the toy itself, or what comes with it. It is nowhere yet. Its kit has to be there (`loadToy`). */
export function newToy(run: Scene, name: string, index: number): ToySprite {
  // (a box that was brought here makes its treats from the kit of the scene it comes from)
  const kit = (run.toyKit.get(name) ?? run.session.kitOf(name)) as ToyKit, Code = index ? kit.classes[index]! : kit.Cls;
  const label = index ? Code.nameOf!(index) : name;
  let n = run.toys.filter((t) => t.toy === name && (t.cls ?? 0) === index).length;
  while (`toy:${label}:${n}` in run.beh) n++;
  const rect: Rect = [0, 0, 0, 0];
  const t = makeSprite(run, { id: `toy:${label}:${n}`, toy: name, strip: index ? null : kit.strip, away: index ? null : kit.away, frame: 0, rect, z: 0,
    flag: true, draw: null, zfix: null, zmode: null, stacked: false }) as unknown as ToySprite & { generic?: boolean; clip?(): void; toyDraw?(): unknown };
  if (index) t.cls = index;
  t.vars = newToyVars();
  if (index) t.vars.name = label === 'Seed' ? name.replace(' Seeds', '') : label === 'Mist' ? `${name.split(' ')[0]} Mist` : label;
  const code = new Code(run as never, t);
  run.beh[t.id] = code;
  applyFlags(t, index, !!code.initToyAfter);
  t.generic = (Code as unknown) === Toy;
  t.clip = () => clipToPlaypen(run.forToys, t);
  if (code.drawItems) t.toyDraw = () => code.drawItems!(run, t);
  return t;
}

/** Gets it ready to be used, in the crib. */
export function initToy(run: Scene, t: ToySprite, first: boolean): ToySprite {
  const code = run.beh[t.id] as ToyCodeMade, s = t as unknown as SceneSprite;
  fixSessionId(run, t);
  code.initResources(run, t);
  code.initExtra(run, t, first);
  run.crib.push(s);
  run.stamp(t);
  code.addInHostExtra!(run, s, 3);
  run.renumber();
  code.initHostStuff(run, t);
  code.fixRects!(run, s, false);
  run.toys.push(t);
  code.initToyAfter?.(run, t, first);
  return t;
}
