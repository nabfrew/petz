// The playscene that is being made, as it is kept until the player goes on with it: its scene file, and before it the
// name it is to have, the step he was at, and whether it is also kept elsewhere.
import { readScene } from '@/sim/files/scene-file';
import { writeScene } from '@/sim/files/scene-writer';
import { STEP_NAMES, type Draft, type StepName } from './scene-steps';

const HEAD = 4;

export function draftFile({ plan, name, kept, step }: Draft): Uint8Array {
  const about = new TextEncoder().encode(JSON.stringify({ name, step, kept: kept === plan })), scene = writeScene(plan), file = new Uint8Array(HEAD + about.length + scene.length);
  new DataView(file.buffer).setUint32(0, about.length, true);
  file.set(about, HEAD);
  file.set(scene, HEAD + about.length);
  return file;
}

/** null: it cannot be read. */
export function readDraft(file: Uint8Array): Draft | null {
  try {
    const length = new DataView(file.buffer, file.byteOffset).getUint32(0, true), about = JSON.parse(new TextDecoder().decode(file.subarray(HEAD, HEAD + length))) as { name?: unknown; step?: unknown; kept?: unknown };
    const plan = readScene(file.slice(HEAD + length)), step = STEP_NAMES.includes(about.step as StepName) ? about.step as StepName : 'picture';
    return { plan, name: typeof about.name === 'string' ? about.name : '', step, kept: about.kept === true ? plan : null };
  } catch { return null; }
}
