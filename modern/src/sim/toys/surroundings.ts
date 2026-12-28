// The scene as something that flies through it finds it (flight.ts).
import { draws, type Draws } from '@/sim/context';
import type { Point, Rect, Sprite } from '@/sim/mind/sprites';
import type { Ledge, Mover, Surroundings } from './flight';
import { setDrawRect } from './place';
import { stateOf } from './state';
import type { ToyCode, ToyRun, ToySprite } from './types';

export class SceneSurroundings implements Surroundings {
  /** The carrying case: a toy can lie on it. (The case itself flies too, and names itself here, wherever it belongs.) */
  case: Mover | null;
  readonly playpen: Rect;
  readonly tipsBar: boolean;
  readonly others: ToyRun['area'];
  readonly userGrab: unknown;
  readonly ledges: readonly Ledge[];
  readonly handNow: Point;
  readonly handBefore: Point;

  constructor(private readonly run: ToyRun, private readonly code: Pick<ToyCode, 'foley'>) {
    this.case = (run.case ?? run.session?.case)?.s ?? null;
    this.playpen = run.playpen;
    this.tipsBar = !!run.session?.shl.wantsTips;
    this.others = run.area;
    this.userGrab = run.vars.sUserGrab ?? null;
    this.ledges = run.ledges;
    const [now, before, earlier, first] = run.chist;
    const way = (to?: Point, from?: Point): Point => (to && from ? [to[0] - from[0], to[1] - from[1]] : [0, 0]);
    this.handNow = way(now, before);
    this.handBefore = way(earlier, first);
  }

  random(thing: Mover): Draws { return draws(this.run as never, `toy/${(thing as Sprite).id}/flight`); }
  horizon(left: number, right: number): number { return this.run.surface!.lowestHorizon(left, right); }
  bouncey(x: number, y: number, amount: number): number { return this.run.surface!.bouncey(x, y, amount); }
  goneLedge(id: number | string): Rect { return [...(this.run.vars.deadLedges?.[id] ?? [0, 0, 0, 0])] as Rect; }

  /** Some say that they are faster than they are (a bubble, a flower, the toy car), so that nothing comes to rest on them. */
  speed(other: Sprite): number { return this.run.beh[other.id]?.getSpeed?.(this.run, other) ?? other.vars?.speed ?? 0; }

  dropped(thing: Mover): boolean {
    const s = stateOf(thing);
    return (s.holder === null && s.lastHolder !== null) || !!(thing as ToySprite).vars.dropped;
  }
  foley(thing: Mover, kind: number, stuff: number): void { this.code.foley(this.run, thing as ToySprite, kind, stuff); }
  setDrawRect(thing: Mover, rect: Rect): void { setDrawRect(this.run, thing as ToySprite, rect); }
}
