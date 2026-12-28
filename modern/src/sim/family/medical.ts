// What the vet knows of a pet: the last times that something happened to it, and how it was on its last days.

export interface Record { /** four letters, the last one first */ tag: Uint8Array; /** how many are kept */ kept: number; times: number[]; values: number[] }
export interface Checkup { values: number[]; time: number }
export interface MedicalHistory { records: Record[]; biorhythms: Checkup[] }

const KEPT = 30, CHECKUPS_KEPT = 10;

export const newHistory = (): MedicalHistory => ({ records: [], biorhythms: [] });
export const copyHistory = ({ records, biorhythms }: MedicalHistory): MedicalHistory => ({
  records: records.map((r) => ({ ...r, times: [...r.times], values: [...r.values] })), biorhythms: biorhythms.map((c) => ({ ...c, values: [...c.values] })),
});

/** Notes down that something (four letters) happened, unless the last time is no more than `pause` seconds ago. */
export function note({ records }: MedicalHistory, what: string, value: number, now: number, pause: number): void {
  const tag = Uint8Array.from([...what].reverse(), (c) => c.charCodeAt(0));
  let r = records.find((q) => q.tag.every((c, i) => c === tag[i]));
  if (!r) records.push(r = { tag, kept: KEPT, times: [], values: [] });
  else if (r.times.length && now - r.times.at(-1)! <= pause) return;
  if (r.values.length === r.kept) { r.values.shift(); r.times.shift(); }
  r.values.push(value);
  r.times.push(now);
}

/** How it is today, once a day. */
export function checkUp({ biorhythms }: MedicalHistory, needs: number[], now: number, dayOf: (time: number) => number): void {
  const last = biorhythms.at(-1);
  if (last && dayOf(last.time) === dayOf(now)) return;
  if (biorhythms.length === CHECKUPS_KEPT) biorhythms.shift();
  biorhythms.push({ values: needs, time: now });
}
