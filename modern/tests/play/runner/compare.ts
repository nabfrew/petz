// Are two sets of sessions (usually the faithful version's and a changed engine's) alike?
//
// The unit is the session. Everything within one session hangs together: the same pet, with the
// same character, in the same room, whose goals follow from each other. So each session is boiled
// down to one number per measure (e.g. "times Eat was chosen per hour of play"), and only the
// spread of those numbers from session to session says how much chance alone does. Ten thousand
// frames of one session are one observation, not ten thousand.
//
// The test is a permutation test. If both engines behave alike, it does not matter which of them a
// session came from; so the labels are shuffled many times, and the real difference is compared
// with the differences the shuffled labels give. This needs no assumption about distributions
// (many measures are mostly zeros). There are hundreds of measures, so some would differ "at the
// 5 % level" every time. Shuffling whole sessions takes care of that: from each shuffle the largest
// difference over all the measures is kept, and the real one has to beat those. The level then
// holds for the whole comparison: two sets from one engine are called different about once in 20
// comparisons at level 0.05, however many measures there are and however they depend on each other
// (the "max T" method of Westfall and Young; the families are combined by their smallest p, with
// the same shuffles).
//
// "Alike" means that no difference was found, which with few sessions says little. Hence each
// measure's `detectable`: the difference in means that would have been just big enough. Read it
// before trusting a pass. Not looked at: a change in the spread, or in the order of things, that
// leaves every measure's mean the same.
import { Rng } from '@/core/random';
import { PORT_PACE } from '@/core/pace';
import { framesPerHour, MOODS, NEEDS } from './adapter';
import type { RunReport } from './run';

export const FAMILIES = ['goals chosen', 'goal time', 'states', 'needs', 'moods', 'actions', 'sounds'] as const;
export type Family = (typeof FAMILIES)[number];
/** One session as numbers: family -> measure -> value. A measure that is missing is 0. */
export type Measures = Record<Family, Map<string, number>>;

/** The parts the needs and moods curves are cut into; each part's mean is one measure. */
const CURVE_PARTS = 4;

/**
 * goals chosen: how often each goal was started, per hour in play; goal time: the share of the
 * frames in play spent in it; states: the share spent in each state; needs, moods: the mean over
 * each quarter of the session; actions, sounds: how often each was played, per hour in play (per
 * hour of the session for sounds that are not a pet's).
 * The adopted pets of one breed are averaged; visitors, hosts and babies are not counted.
 */
export function measure(r: RunReport): Measures {
  const m = Object.fromEntries(FAMILIES.map((f) => [f, new Map<string, number>()])) as Measures;
  const perHour = framesPerHour(r.spec.pace);
  const adopted = r.pets.filter((p) => p.index >= 0);
  for (const p of adopted) {
    const same = adopted.filter((q) => q.breed === p.breed).length;
    const add = (f: Family, k: string, v: number): void => { const key = `${p.breed}: ${k}`; m[f].set(key, (m[f].get(key) ?? 0) + v / same); };
    const frames = Math.max(p.frames, 1), hours = frames / perHour;
    add('goal time', '(in play)', p.frames / Math.max(r.advanced, 1));
    for (const [k, v] of Object.entries(p.goals)) {
      if (v.chosen) add('goals chosen', k, v.chosen / hours);
      if (v.frames) add('goal time', k, v.frames / frames);
    }
    for (const [k, v] of Object.entries(p.states)) add('states', k, v.frames / frames);
    for (const [k, v] of Object.entries(p.actions)) add('actions', k, v.played / hours);
    for (const [k, v] of Object.entries(p.sounds)) add('sounds', k, v / hours);
    const curve = (f: Family, name: string, l: readonly (number | null)[]): void => {
      let last = 0;
      for (let q = 0; q < CURVE_PARTS; q++) {
        const part = l.slice(Math.floor(q * l.length / CURVE_PARTS), Math.floor((q + 1) * l.length / CURVE_PARTS)).filter((v) => v !== null);
        if (part.length) last = part.reduce((a, b) => a + b, 0) / part.length;   // put away all the while: as it was
        add(f, `${name}, part ${q + 1}`, last);
      }
    };
    for (const n of NEEDS) curve('needs', n, p.needs[n]);
    for (const n of MOODS) curve('moods', n, p.moods[n]);
  }
  const hours = Math.max(r.advanced, 1) / perHour;
  for (const [k, v] of Object.entries(r.sounds)) m.sounds.set(k, v / hours);
  return m;
}

export interface Options {
  /** How often two sets from the same engine may be called different. Default 0.05. */
  readonly level?: number;
  /** How many shuffles. Default 1999: p values down to 0.0005. */
  readonly shuffles?: number;
  /** A measure counts only when it is not zero in at least this many sessions. Default 3. */
  readonly minSessions?: number;
  /** For the shuffles only; the same runs always give the same answer. */
  readonly seed?: number;
}

export interface Difference {
  readonly family: Family;
  readonly measure: string;
  readonly a: number;
  readonly b: number;
  /** p value with all the measures of all the families taken into account. */
  readonly p: number;
  /** The smallest difference of means that this comparison could have called one. */
  readonly detectable: number;
}

export interface Comparison {
  readonly different: boolean;
  readonly p: number;
  readonly level: number;
  readonly sessions: readonly [number, number];
  readonly families: Record<Family, { readonly p: number; readonly measures: number }>;
  /** Every measure, the most different first. */
  readonly differences: readonly Difference[];
}

/** A session's numbers with what it may be exchanged with: only sessions of the same stratum are. */
export interface Observation { readonly stratum: string; readonly measures: Measures }

/** Compares two sets of finished sessions. Throws where an answer would mean nothing. */
export function compareRuns(a: readonly RunReport[], b: readonly RunReport[], o: Options = {}): Comparison {
  for (const r of [...a, ...b]) {
    // a crash is a difference in itself, and leaving it out would hide it
    if (r.error) throw new Error(`compare: seed ${r.spec.seed} stopped at frame ${r.error.frame}: ${r.error.message.split('\n')[0]}`);
    if (r.script.status === 'timeout') throw new Error(`compare: seed ${r.spec.seed}: the script never got past step ${r.script.steps.length + 1}`);
  }
  // a frame of 4.2 is a longer time than one of 4.0: rates and curves of the two say nothing about an engine
  const paces = new Set([...a, ...b].map((r) => r.spec.pace ?? PORT_PACE));
  if (paces.size > 1) throw new Error(`compare: the sessions are of different paces (${[...paces].sort().join(' and ')}); compare each only with itself`);
  // sessions of another length, script or pets are another kind of session; drawn or not is the same,
  // and other rules are what may be compared (before and after a fix)
  const what = (r: RunReport): string => { const { seed: _, draw: __, pace: ___, rules: ____, ...rest } = r.spec; return JSON.stringify(rest, sortKeys); };
  // two sessions of one seed have the same pets and the same start: not independent
  const seeds = new Set<string>();
  for (const r of [...a, ...b]) {
    const k = `${what(r)} ${r.spec.seed}`;
    if (seeds.has(k)) throw new Error(`compare: seed ${r.spec.seed} is there twice; every session needs a seed of its own`);
    seeds.add(k);
  }
  const obs = (l: readonly RunReport[]): Observation[] => l.map((r) => ({ stratum: what(r), measures: measure(r) }));
  return compare(obs(a), obs(b), o);
}

const sortKeys = (_: string, v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v);

export function compare(a: readonly Observation[], b: readonly Observation[], o: Options = {}): Comparison {
  const level = o.level ?? 0.05, shuffles = o.shuffles ?? 1999, minSessions = o.minSessions ?? 3;
  const all = [...a, ...b], n = all.length;
  const strata = [...new Set(all.map((x) => x.stratum))].map((s) => {
    const of = all.flatMap((x, i) => (x.stratum === s ? [i] : []));
    return { of, inA: of.filter((i) => i < a.length).length };
  });
  let ways = 1;
  for (const { of, inA } of strata) {
    if (inA === 0 || inA === of.length) throw new Error('compare: a scenario is only in one of the two sets');
    for (let k = 1; k <= inA; k++) ways *= (of.length - inA + k) / k;
  }
  if (ways < 5 / level) throw new Error(`compare: ${a.length} and ${b.length} sessions are too few for level ${level}`);

  // The statistic: the difference of means within each stratum, weighted by how much each stratum
  // can tell, over the measure's spread within the strata (both sets together, so that it is the
  // same for every shuffle). With `centred` values the difference is a plain sum over set A.
  const weight = strata.reduce((s, { of, inA }) => s + inA * (of.length - inA) / of.length, 0);
  interface Row { family: number; name: string; centred: Float64Array; a: number; b: number; unit: number }
  const rows: Row[] = [];
  FAMILIES.forEach((f, family) => {
    for (const name of new Set(all.flatMap((x) => [...x.measures[f].keys()]))) {
      const raw = Float64Array.from(all, (x) => x.measures[f].get(name) ?? 0);
      if (raw.filter((v) => v !== 0).length < minSessions) continue;
      const centred = new Float64Array(n);
      let ss = 0;
      for (const { of } of strata) {
        const mean = of.reduce((s, i) => s + raw[i]!, 0) / of.length;
        for (const i of of) { centred[i] = raw[i]! - mean; ss += centred[i]! ** 2; }
      }
      if (ss <= 1e-18 * n * Math.max(...raw.map(Math.abs)) ** 2) continue;     // the same everywhere
      const mean = (from: number, to: number): number => raw.slice(from, to).reduce((s, v) => s + v, 0) / (to - from);
      rows.push({ family, name, centred, a: mean(0, a.length), b: mean(a.length, n), unit: Math.sqrt(ss / (n - strata.length) * weight) });
    }
  });

  const rng = new Rng(o.seed ?? 1).fork('compare');
  const inA = new Uint8Array(n);
  for (let i = 0; i < a.length; i++) inA[i] = 1;
  const stat = (r: Row): number => {
    let s = 0;
    for (let i = 0; i < n; i++) if (inA[i]) s += r.centred[i]!;
    return Math.abs(s) / r.unit;
  };
  const real = rows.map(stat);
  // largest[f][k]: the largest statistic in family f under shuffle k; k = 0 is the real labelling
  const largest = FAMILIES.map(() => new Float64Array(shuffles + 1));
  rows.forEach((r, j) => { const l = largest[r.family]!; l[0] = Math.max(l[0]!, real[j]!); });
  for (let k = 1; k <= shuffles; k++) {
    for (const { of } of strata) {
      for (let i = of.length - 1; i > 0; i--) {
        const x = of[i]!, y = of[rng.int(i + 1)]!, t = inA[x]!;
        inA[x] = inA[y]!;
        inA[y] = t;
      }
    }
    for (const r of rows) { const l = largest[r.family]!, t = stat(r); if (t > l[k]!) l[k] = t; }
  }
  // Equal labellings must count as equal, whatever the rounding of their sums.
  const EPS = 1e-9;
  const sorted = largest.map((l) => Float64Array.from(l).sort());
  /** The share of labellings whose largest statistic in the family is at least t. */
  const share = (family: number, t: number): number => {
    const l = sorted[family]!;
    let lo = 0, hi = l.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid]! < t - EPS) lo = mid + 1; else hi = mid; }
    return (l.length - lo) / l.length;
  };
  // The families together: the smallest of their p values, against what the shuffles make of it.
  const used = FAMILIES.map((_, f) => f).filter((f) => rows.some((r) => r.family === f));
  const smallest = new Float64Array(shuffles + 1).fill(1);
  for (const f of used) for (let k = 0; k <= shuffles; k++) smallest[k] = Math.min(smallest[k]!, share(f, largest[f]![k]!));
  const smallestSorted = Float64Array.from(smallest).sort();
  const overall = (p: number): number => {
    let c = 0;
    while (c < smallestSorted.length && smallestSorted[c]! <= p + EPS) c++;
    return c / smallestSorted.length;
  };
  // The statistic each family's measures must reach for the overall p to be at the level.
  let limit = 0;
  for (const p of smallestSorted) if (overall(p) <= level) limit = p; else break;
  const needed = FAMILIES.map((_, f) => sorted[f]!.find((t) => share(f, t) <= limit) ?? Infinity);

  const differences = rows.map((r, j): Difference => ({ family: FAMILIES[r.family]!, measure: r.name, a: r.a, b: r.b, p: overall(share(r.family, real[j]!)),
    detectable: needed[r.family]! * r.unit / weight })).sort((x, y) => x.p - y.p);
  const p = overall(smallest[0]!);
  return { different: p <= level, p, level, sessions: [a.length, b.length],
    families: Object.fromEntries(FAMILIES.map((f, i) => [f, { p: used.includes(i) ? share(i, largest[i]![0]!) : 1, measures: rows.filter((r) => r.family === i).length }])) as Comparison['families'],
    differences };
}
