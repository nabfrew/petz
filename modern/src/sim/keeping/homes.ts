// Which scene runs a toy. Every scene has its own list of toys and of their code; what is made before there is a
// scene, the toys on the shelf of the case above all, belongs to a scene without a place, the crib.
import { isPet, type Sprite } from '@/sim/mind/sprites';
import { clipToPlaypen } from '@/sim/toys/place';
import { GrabToy, Toy } from '@/sim/toys/toy';
import type { Oberon, ToyCode, ToyRun, ToySprite } from '@/sim/toys/types';

/** A scene with its books. */
export type Home = Omit<ToyRun, 'toys'> & { toys: ToySprite[]; readonly props: Record<string, Sprite>; loadToy(io: unknown, name: string): Promise<unknown> };
/** The session as this part of the game uses it. */
export interface KeepingSession extends Omit<Oberon, 'cribRun' | 'shl' | 'case' | 'runs' | 'current'> {
  readonly cribRun: Home;
  readonly crib: Sprite[];
  readonly playpen?: unknown;
  readonly current: { readonly name: string };
  readonly run: Home;
  readonly areas: readonly { readonly name: string; readonly run: Home | null; readonly trn?: unknown }[];
  /** Numbers that no sprite can have. */
  readonly moreSids: Set<number>;
  readonly shl: Oberon['shl'] & { readonly product: number };
  runs(): Home[];
}

/** What a toy in play may have besides: code of a class with parts of its own to draw, a body of balls. */
type Running = Omit<ToySprite, 'ballz'> & { ballz?: { run?: Home }; clip?(): void; toyDraw?(): unknown };
type RunningCode = ToyCode & { run?: Home; drawItems?(run: Home, t: ToySprite): unknown };

/** The same scene and the same session, as this part of the game sees them: toys and rooms know less of them. */
export const asHome = (run: object): Home => run as Home;
export const asKeeping = (session: object): KeepingSession => session as KeepingSession;

export const ownerRun = (session: KeepingSession, t: Sprite): Home | null =>
  [session.cribRun, ...session.runs()].find((r) => r.toys.includes(t as ToySprite)) ?? null;
const sessionOf = (run: ToyRun | Home): KeepingSession | null => (run.session ?? null) as unknown as KeepingSession | null;

/** The scene that runs it, or `run` for what is in nobody's books. */
export function homeOf(run: Home, t: Sprite): Home {
  const session = sessionOf(run);
  return (session && ownerRun(session, t)) ?? run;
}

/** The code of something in a toy or on the shelf, which another scene than `run` may have in its books: names are only unique within one. */
export function behOf(run: Home, s: Sprite): ToyCode | null {
  const session = sessionOf(run);
  if (session && s.toy !== undefined && run.props[s.id] !== s) {
    const home = ownerRun(session, s);
    if (home) return home.beh[s.id] ?? null;
  }
  return run.beh[s.id] ?? null;
}

/** Moves a toy, with all that is in it, into the books of another scene. */
export function rehome(session: KeepingSession, t: ToySprite, to: Home): void {
  const from = ownerRun(session, t), toy = t as unknown as Running;
  if (from === to) return;
  let code: RunningCode | null = null;
  if (from !== null) {
    from.toys = from.toys.filter((q) => q !== t);
    code = from.beh[t.id] ?? null;
    delete from.beh[t.id];
    delete from.props[t.id];
  }
  const name = t.id;
  for (let k = 1; t.id in to.beh || t.id in to.props; k++) t.id = `${name}~${k}`;
  to.toys.push(t);
  to.props[t.id] = t;
  if (code !== null) {
    const { drawItems } = code;
    to.beh[t.id] = code;
    code.run = to;
    if (toy.ballz) toy.ballz.run = to;
    toy.clip = () => clipToPlaypen(to as unknown as ToyRun, t);
    if (drawItems) toy.toyDraw = () => drawItems.call(code, to, t);
  }
  for (const inside of t.vars.hosted ?? []) if (inside?.toy) rehome(session, inside as ToySprite, to);
}

/** To where the hand can take it: things on a shelf need the code for that even when their own class lacks it. */
export function grabbable(run: Home, t: ToySprite): void {
  const code = run.beh[t.id]!;
  if (code.constructor === Toy) run.beh[t.id] = Object.assign(new GrabToy(run as unknown as ToyRun, t), code);
  else if (!(code instanceof GrabToy)) {
    const any = code as unknown as Record<string, unknown>, hand = GrabToy.prototype as unknown as Record<string, unknown>;
    for (const what of ['click', 'runUpdateGrabbed', 'runClicksClicked', 'runClicksGrabbed', 'runClicksDropped']) if (typeof any[what] !== 'function') any[what] = hand[what];
  }
}

/** Out of the game at the end of the frame, wherever it is. */
export function deleteToy(session: KeepingSession, run: Home, t: ToySprite): void {
  rehome(session, t, run);
  run.beh[t.id]?.setShouldIBeDeleted(run as unknown as ToyRun, t);
}

/** A pet lies in it: the basket. */
export const containsPet = (t: Sprite): boolean => (t.vars?.hosted ?? []).some((s) => s !== null && isPet(s));
