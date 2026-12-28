import { inOurNames } from '@play/port-names';

const family = (t: any): any => t && { ...inOurNames('ancestor', t), parent0: family(t.parent0), parent1: family(t.parent1) };
/** What the faithful version reads in a pet's file, with our names for what has other ones there. */
export const recordInOurNames = (p: any): any => p && { ...p, pod: { ...p.pod, colors: inOurNames('paint', p.pod.colors) }, vet: { ...p.vet, records: p.vet.records.map((r: object) => inOurNames('medicalRecord', r)) }, ancestry: family(p.ancestry),
  comment: inOurNames('comment', p.comment), comments: p.comments.map((c: object) => inOurNames('comment', c)), pregnancy: p.pregnancy && { ...p.pregnancy, ancestry: family(p.pregnancy.ancestry) }, dependent_pet: recordInOurNames(p.dependent_pet) };
