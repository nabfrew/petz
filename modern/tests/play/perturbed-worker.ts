// A worker whose engine is the faithful version with one deliberate change, made in memory and chosen by the
// environment variable PETZ_PERTURB. Nothing crashes and nothing looks wrong at a glance, which is
// what a slip in a rewritten module would be like. The comparison has to notice.
//   no-play     a goal is lost: the pet never plays with a toy of its own accord
//   hungrier    the pet loses a point of fullness every 400 frames (12 s) on top of the usual
//   play-less   playing with a toy weighs a tenth in the choice of goals (which about halves
//               how often it is chosen: a small change, for measuring what it takes to see it)
import '@engine/petbrain.js';
import { GoalEntry } from '@engine/goalmanager.js';
import type { EngineAdapter } from '@play/adapter';
import { portAdapter } from '@play/port-adapter';
import { serve } from '@play/worker';

const kind = process.env.PETZ_PERTURB;

function weigh(goal: string, factor: number): void {
  const entry = GoalEntry.prototype as any;
  const filter = entry.filter;
  entry.filter = function (...args: unknown[]): unknown {
    const r = filter.apply(this, args);
    return this.name === goal && r?.[0] ? [r[0] * factor, ...r.slice(1)] : r;
  };
}

function hungrier(port: EngineAdapter): EngineAdapter {
  return { ...port, async createSession(spec) {
    const s = await port.createSession(spec), step = s.step.bind(s);
    let n = 0;
    s.step = () => {
      const r = step();
      if (++n % 400 === 0) for (const p of s.pets()) if (p.index >= 0) s.setNeed(p.index, 'fullness', Math.max(0, p.need('fullness') - 1));
      return r;
    };
    return s;
  } };
}

if (kind === 'no-play') weigh('PlayWithSprite', 0);
else if (kind === 'play-less') weigh('PlayWithSprite', 0.1);
else if (kind !== 'hungrier') throw new Error(`PETZ_PERTURB: '${kind}'?`);
serve(kind === 'hungrier' ? hungrier(portAdapter()) : portAdapter());
