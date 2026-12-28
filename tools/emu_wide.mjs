// The JS side of tools/emu_wide.py: what its world adds to tools/emu_states.mjs's when one method runs.
const USER_GRAB = ['none', 'me', 'ta'], HOSTED = [0, 0, 1];

export function wideWorld(X, w, me) {
  const { pick, value, field, sp, nm, log, run, special, TOYS } = w;
  const toys = TOYS.slice(0, 2);
  special.getisbehindcase = (n) => !!value('getisbehind', n, ['case']);
  const v = pick('usergrab', USER_GRAB);
  run.vars.sUserGrab = v === 'none' ? null : sp[v];
  Object.assign(run, { crib: [], xstage: null, props: {}, case: null });
  run.areaRemove = (s) => run.area.splice(run.area.indexOf(s), 1);
  run.numberSprites = () => { log.push(['movealpotohere', nm(run.area.at(-1)), w.draws()]); };
  for (const n of toys) {
    sp[n].toy = 'x';
    sp[n].vars.f3667 = !!value('getgrabable', n, []);
    if (!pick('hosted|' + n, HOSTED)) run.area.push(sp[n]);
  }
  const round = (x) => Math.round(x * 1e12) / 1e12;
  return (out) => {
    const u = nm(run.vars.sUserGrab ?? null);
    if (u !== v) out.usergrab = u;
    for (const n of toys) {
      for (const [k, f, was] of [['speed', 's3BD8', value('getspeed', n, [])], ['angle', 's3BE0', 0]]) {
        const x = sp[n].vars[f] ?? was;
        if (x !== was) out[`${n}.${k}`] = round(x);
      }
    }
    const s = [(me.pet.s.vars.ballzStacked ?? []).map(nm), nm(me.pet.s.vars.ballzStacked1 ?? null)];
    if (s[0].length || s[1] !== 'none') out.stack = s;
    if (me.pet.s.flag && !field('me', '3B7C')) out['me.3B7C'] = 1;
  };
}
