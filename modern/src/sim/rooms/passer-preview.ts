// A picture goes along its line once, for whoever is drawing the scene ("Start Sprite Now"): as in the game, by the same
// code, in a scene with nothing else in it.
import { Rng } from '@/core/random';
import { Streams } from '../context';
import type { PasserPlan } from '../files/scene-file';
import type { Rect } from '../mind/sprites';
import type { Scene } from '../scene/scene';
import type { SceneSprite } from '../scene/types';
import { Passer } from './own-scene-parts';
import { PictureStrip } from './own-pictures';

/** Longer than any pause. */
const LONG = 10_000_000;

export class PasserPreview {
  private readonly area: SceneSprite[] = [];
  private readonly run;
  private readonly passer: Passer;
  constructor(plan: PasserPlan, seed: number, frameMs: number, [wide, high]: readonly [number, number]) {
    const { area } = this, strip = new PictureStrip(plan.frames, plan.clear);
    this.run = {
      tick: 0, area, crib: [], playpen: [0, 0, wide, high] as Rect, props: {}, beh: {}, vars: {}, forMinds: { beh: {} },
      session: { frameMs, uptime: 0, streams: new Streams(new Rng(seed)), shl: { ending: true } },
      prep: (s: object) => ({ ...s, vars: {} }), moveToArea: (s: SceneSprite) => { area.push(s); }, areaRemove: (s: SceneSprite) => { area.splice(area.indexOf(s), 1); },
    };
    this.passer = new Passer(this.scene, 0, plan, strip.length ? strip : null);
    this.run.session.uptime = LONG;
  }
  private get scene(): Scene { return this.run as unknown as Scene; }

  /** The next frame of the game; null: it has come to its end. (One that goes round and round has none.) */
  next(): { readonly picture: number; readonly rect: Rect } | null {
    this.run.tick++;
    this.passer.frame(this.scene);
    const [s] = this.area;
    return s ? { picture: s.frame!, rect: s.rect } : null;
  }
}
