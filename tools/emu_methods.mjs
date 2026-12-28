// The JS side of tools/emu_methods.py: one of the pet's own methods on emu_plans.mjs's fake world.
import { Brain } from '../faithful/petbrain.js';

const canon = (k) => k.replaceAll('_', '').toLowerCase();
const names = {};
for (let p = Brain.prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
  for (const k of Object.getOwnPropertyNames(p)) names[canon(k)] ??= [p, k];
}

/** An answer as [numbers and names]: emu_methods.py flat(). */
export function flat(v, nm) {
  if (v === undefined || v === null) return [];
  if (Array.isArray(v)) return v.flatMap((x) => (x === null ? ['none'] : flat(x, nm)));
  if (typeof v === 'boolean') return [Number(v)];
  if (typeof v === 'number') return [v];
  return [nm(v)];
}

function norm(v, [ret, kinds], nm) {
  const outs = kinds.some((k) => ['opt', 'osp', 'oi', 'ort'].includes(k));
  if (ret === 'v' && !outs) return [];
  if (ret === 's' && (v === null || v === undefined)) return ['none'];
  if (ret === 'b' && outs) {
    if (v === null || v === undefined || v === false || (Array.isArray(v) && v[0] === false)) return [0];
    if (Array.isArray(v) && typeof v[0] === 'number') return [1, ...v];
  }
  return flat(v, nm);
}

export function callMethod(b, c, { sp, nm }) {
  const at = names[c.method];
  if (!at) throw new Error('no JS method ' + c.method);
  const d = Object.getOwnPropertyDescriptor(...at);
  if (c.method === 'hold') c = { ...c, args: [0, 3, 1, 2, 4].map((i) => c.args[i]) };      // the port's own order
  const args = c.args.map((a) => (typeof a === 'string' ? sp[a] : Array.isArray(a) ? [...a] : a));
  return norm(d.get ? d.get.call(b) : d.value.apply(b, args), c.sig, nm);
}
