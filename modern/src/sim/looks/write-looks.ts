// Writes looks down as a description, as read-looks.ts reads them: a mixed pet's are in no file of the game, so its
// own file has them. Heads and numbers are in the original's order and form.
import { AREAS_OF_KIND, AREA_HEADINGS, CLOTHING_SLOTS, KEY_BALLS, Kind } from './body-parts';
import type { Fur, HeadShot, Looks, TextureUse } from './looks';

/** Six digits, as the original writes numbers with a fraction. */
export function sixDigits(n: number): string {
  if (n === 0) return Object.is(n, -0) ? '-0' : '0';
  const [digits, power] = n.toExponential(5).split('e') as [string, string], size = Number(power);
  if (size >= -4 && size < 6) return String(Number(n.toPrecision(6)));
  return `${Number(digits)}e${size < 0 ? '-' : '+'}${String(Math.abs(size)).padStart(3, '0')}`;
}

const textureFlag = ({ solid, level }: TextureUse): number => (!solid ? 0 : level < 0 ? 1 : (level + 1) * 10);
const places = (list: readonly boolean[]): number[] => list.flatMap((is, i) => (is ? [i] : []));

/** The picture's pose; what a breed leaves open is 0. */
const headShotLines = (h: HeadShot): string[] => [
  ...[h.frame, h.rotation, h.roll, h.tilt, h.headRotation, h.headTilt, h.headCock].map((n) => String(n ?? 0)),
  ...[h.eyelidHeight, h.eyelidTilt, h.eyeTarget ?? [0, 0]].map((two) => two.map((n) => n ?? 0).join(' ')),
];

function furLines(fur: Fur): string[] {
  return fur.traits.flatMap(({ baseBall, rampBase }, colour) => (baseBall === null || baseBall < 0 ? [] : [[
    colour + 1, baseBall, ...(rampBase === null ? [] : ['rampbase:', rampBase + 1]),
    ...places(fur.colorAreaTrait.map((c) => c === colour)), ...fur.excluded.filter(([c]) => c === colour).map(([, ball]) => `-${ball}`),
  ].join(' ')]));
}

/**
 * As a pet has them that was saved: in the original its looks come out of its file, a text like that below. Ours come from
 * its breed again, so what the text does not hold is left out here: a spot's place has six digits, a texture's strength is
 * in tens, and the balls of the skeleton belong to the usual parts. (A breed can say otherwise. The Bunny calls the tips of
 * its whiskers a part of the head, so a new one has dots there, and one that was saved has none.)
 */
export function asWritten(looks: Looks): Looks {
  for (const spot of looks.paintBallz.flat()) {
    const [x, y, z] = spot.dir.map((v) => Number(sixDigits(v))) as [number, number, number], k = 1 / Math.sqrt((x * x + y * y) + z * z);
    spot.dir = [k * x, k * y, k * z];
  }
  AREAS_OF_KIND[looks.species]?.forEach((area, ball) => { looks.bodyArea[ball] = area; });
  for (const texture of looks.textureList) texture.flag = textureFlag(texture);
  return looks;
}

export function writeLooks(looks: Looks): string {
  const out: string[] = [], { numBallz, eyes, keyBalls, addBalls, species } = looks, balls = numBallz + addBalls.length;
  const section = (heading: string, lines: readonly (string | number)[]): void => { out.push(heading, ...lines.map(String)); };
  /** Left out when there is nothing to say. */
  const maybe = (heading: string, lines: readonly (string | number)[]): void => { if (lines.length) section(heading, lines); };
  const upTo = <T>(list: readonly T[]): T[] => list.slice(0, balls);

  maybe('[Texture List]', looks.textureList.map((t) => `${t.file} ${textureFlag(t)} ${t.p1} ${t.p2}`));
  for (const [heading, n] of [['Num Ballz', numBallz], ['Lnz Version', 2], ['Species', species], ['Draw Linez Before Ballz', looks.drawLinezBeforeBallz],
    ['Circle Render Mode', looks.circleRenderMode], ['Line Render Mode', looks.lineRenderMode], ['Default Glue Ball', looks.defaultGlueBall], ['Z Shade Slope', looks.zShadeSlope],
    ['Force To Female', looks.forceToFemale], ['Force To Male', looks.forceToMale], ['Draw Small Balls', looks.drawSmallBalls], ['Body Extension', looks.bodyExtension],
    ['Face Extension', looks.faceExtension], ['Ear Extension', looks.earExtension]] as const) section(`[${heading}]`, [n]);
  for (const [heading, text] of [['Sounds', looks.sounds], ['Breed Name', looks.breedName], ['Little one', looks.littleOne], ['Additional Frames', looks.additionalFrames]] as const) {
    maybe(`[${heading}]`, text ? [text] : []);
  }
  section('[Leg Extension]', looks.legExtension);
  section('[Head Enlargement]', looks.headEnlargement);
  section('[Feet Enlargement]', looks.feetEnlargement);
  section('[Default Scales]', looks.defaultScales);
  section('[Head Rotation Limits]', [looks.headRotationLimits.join(' ')]);
  section('[Head Tilt Limits]', [looks.headTiltLimits.join(' ')]);
  maybe('[No Texture Rotate]', places(upTo(looks.textureRotate).map((turns) => !turns)));
  if (looks.headShot && looks.headShot.scale > 0) section('[Head Shot]', headShotLines(looks.headShot));
  section('[256 Eyelid Color]', [`${looks.eyelidColor[0]} ${looks.eyelidColor[2]}`]);
  maybe('[Add Ball]', addBalls.map((a) => [a.base, a.x, a.y, a.z, a.color, a.outlineColor, 0, a.fuzz, a.group, a.outline, a.ballSize, a.bodyArea, a.addGroup, a.texture, a.sizeBaseBall].join(' ')));
  maybe('[Thin/Fat]', looks.thin.flatMap((thin, i) => (thin || looks.fat[i] ? [`${i} ${thin} ${looks.fat[i]}`] : [])));
  maybe('[Move]', looks.moves.map((m) => [m.ball, m.x, m.y, m.z, m.key2].join(' ')));
  maybe('[Project Ball]', looks.projectBalls.map((p) => [p.stationary, p.projected, p.amount].join(' ')));
  if (species === Kind.Other) {
    for (const [area, heading] of AREA_HEADINGS) {
      const its = places(upTo(looks.bodyArea).map((a) => a === area));
      if (its.length) section(heading, its.filter((ball) => ball < numBallz));
    }
  }
  section('[Eyes]', [`${eyes.rightEye} ${eyes.leftEye}`, `${eyes.rightIris} ${eyes.leftIris}`]);
  const keys = KEY_BALLS.map((k) => keyBalls[k]);
  maybe('[Key Balls]', keys.slice(0, keys.map((ball) => ball !== -1).lastIndexOf(true) + 1));
  section('[Omissions]', places(upTo(looks.omit)));
  maybe('[Linez]', looks.lineSpecs.map((l) => [l.start, l.end, l.fuzz, l.color, l.leftColor, l.rightColor, l.startThick, l.endThick, l.field20, Number(l.field24)].join(' ')));
  section('[Ballz Info]', Array.from({ length: Math.max(numBallz, 0) }, (_, i) => [looks.color[i], looks.outlineColor[i], 0, looks.fuzz[i], looks.outlineType[i], looks.sizeDiff[i], looks.group[i],
    looks.ballTexture[i]! < looks.textureList.length ? looks.ballTexture[i] : -1].join(' ')));
  const whiskers = looks.whiskers.findIndex(([root, tip]) => root === tip);
  maybe('[Whiskers]', looks.whiskers.slice(0, whiskers < 0 ? undefined : whiskers).map(([root, tip]) => `${root} ${tip} `));
  maybe('[Paint Ballz]', upTo(looks.paintBallz).flatMap((spots, ball) => spots.map((s) =>
    [ball, s.diameter, ...s.dir.map(sixDigits), s.color, s.outlineColor, s.fuzz, s.outline, s.group, s.texture, Number(s.flag44)].join(' '))));
  maybe('[Adjust Clothing]', CLOTHING_SLOTS.flatMap((slot) => { const fit = looks.clothingAdjust[slot]; return fit ? [[slot, ...fit.offset, sixDigits(fit.scale)].join(' ')] : []; }));
  if (looks.fur) {
    section('[Fur Color Areas]', furLines(looks.fur));
    const pattern = [...new Set(looks.fur.patternAddBalls)].sort((a, b) => a - b);
    maybe('[Fur Pattern Balls]', pattern.length ? [`addballs: ${pattern.map((i) => i + numBallz).join(' ')}`] : []);
  }
  return `${out.join('\n')}\n`;
}
