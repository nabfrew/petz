// The Back Yard: crickets, birds, dogs far away, wind in the leaves, the blinds of the house, butterflies.
import { Event } from '@/sim/mind/words';
import { Caller, Chorus, hearOneOf, isBeat, type Rarity } from './ambience';
import { FLOWERS, butterflyCount, letButterflyIn } from './butterflies';
import { registerDistantDog } from './goals';
import { Passing } from './passing';
import { Room } from './room';

class Blinds extends Passing { protected override readonly staysOpen = [140, 420] as const; }

const LEAVES = ['leafA', 'leafB', 'leafC'];
const BUTTERFLY_AT_FIRST = 1680;
/** The first is a gust of wind. */
const RARE: readonly Rarity[] = [
  { chances: [1], sounds: [267, 2] },
  { chances: [1], sounds: [265, 2], from: 'anywhere' },
  { chances: [1], sounds: [264], from: 'anywhere' },
  { chances: [2, 2], sounds: [274], from: 'anywhere' },
];
const GUST = 0;

export class BackYard extends Room {
  static override readonly scenery = { blinds: Blinds, leafA: Passing, leafB: Passing, leafC: Passing };
  static override readonly toys = [FLOWERS];
  private birds!: Chorus;
  private callers!: readonly Caller[];
  private distantDog!: Caller;
  private butterfly = 0;

  override ready(): void {
    const { run } = this, dice = this.dice('birds'), rarely = { atFirst: 5, starts: [2, 2] };
    this.birds = new Chorus(run, dice, { starts: 3, goesOn: 90, sounds: [[30, [240, 13]], [10, [253, 5]]] }, dice.percent(25));
    const caller = (name: string, spec: { every?: number; percent?: number; goesOn: number; sounds: readonly [number, number?]; from?: number }): Caller =>
      new Caller(run, this.dice(name), { ...rarely, ...spec });
    const c = caller('caller/c', { every: 112, goesOn: 90, sounds: [269] });
    const b = caller('caller/b', { every: 154, goesOn: 90, sounds: [273] });
    const a = caller('caller/a', { every: 112, goesOn: 90, sounds: [275] });
    const neighbours = caller('neighbours', { percent: 20, goesOn: 95, sounds: [270, 3], from: -90 });
    this.callers = [a, b, c, neighbours];
    this.butterfly = run.tick + BUTTERFLY_AT_FIRST;
    this.distantDog = caller('distant dog', { percent: 20, goesOn: 95, sounds: [258, 6] });
    registerDistantDog(run);
  }

  private start(what: string, times: number): void { (this.run.beh[what] as unknown as Passing | null | undefined)?.start(this.run, times); }

  override frame(): void {
    const { run } = this;
    if (!isBeat(run)) return;
    this.birds.beat();
    for (const caller of this.callers) caller.beat();
    if (this.distantDog.beat() && this.dice('distant dog').percent(50)) run.event(null, 'petEvent', Event.sight, 'distantDog');
    const wind = this.dice('wind');
    if (wind.percent(25)) {
      if (hearOneOf(run, wind, RARE) === GUST) for (const leaf of LEAVES) this.start(leaf, 4 + wind.int(3));
      if (wind.percent(1)) this.start('blinds', 1);
      else {
        const leaf = LEAVES.find(() => wind.percent(1));
        if (leaf) this.start(leaf, 2 + wind.int(3));
      }
    }
    if (this.butterfly >= run.tick) return;
    const dice = this.dice('butterfly');
    this.butterfly = run.tick + dice.range(30, 200) * 14;
    if (dice.percent(5) && butterflyCount(run) < dice.range(2, 3)) letButterflyIn(run, dice);
  }
}
