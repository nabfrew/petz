// What is behind the icons of the Desktop: photos (wallpapers/CREDITS.txt: whose they are), and a few drawn here.

export interface Photo { id: string; name: string; page: string; by: string; terms: string }
const FROM = 'https://commons.wikimedia.org/wiki/File:', CC0 = 'CC0', PD = 'public domain';

export const PHOTOS: readonly Photo[] = [
  { id: 'puppy-1', name: 'Puppy, sleepy', page: `${FROM}10_Week_Old_German_Shorthaired_Pointer_Puppy.jpg`, by: 'TruckMatt', terms: CC0 },
  { id: 'puppy-2', name: 'Puppies, three', page: `${FROM}Chinese_TianYuan_Dog_With_Puppies.jpg`, by: '3dman_eu, dibatian', terms: CC0 },
  { id: 'horses-1', name: 'Horses, white', page: `${FROM}Lipizzaner_horses_grazing_on_stud%27s_pastures_02.jpg`, by: 'Ajznponar', terms: CC0 },
  { id: 'horses-2', name: 'Horses, wild', page: `${FROM}Wild_Horses_(31269354937).jpg`, by: 'BLM Idaho', terms: PD },
  { id: 'horses-3', name: 'Horses, windy', page: `${FROM}Wild_horses_in_a_meadow_(Unsplash).jpg`, by: 'Bethany Legg', terms: CC0 },
  { id: 'dolphins-1', name: 'Dolphin, jumping', page: `${FROM}Common_bottlenose_dolphin_jumping.jpg`, by: 'NOAA Fisheries', terms: PD },
  { id: 'dolphins-2', name: 'Dolphins, diving', page: `${FROM}HIHWNMS_-_spinner_dolphins_(27026784841).jpg`, by: 'Claire Fackler, NOAA', terms: PD },
  { id: 'dolphins-3', name: 'Dolphins, racing', page: `${FROM}Common_dolphin_noaa.jpg`, by: 'NOAA NMFS', terms: PD },
  { id: 'space-1', name: 'Space, Earth from the Moon', page: `${FROM}NASA-Apollo8-Dec24-Earthrise.jpg`, by: 'Bill Anders, NASA', terms: PD },
  { id: 'space-2', name: 'Space, star clouds', page: `${FROM}Eagle_nebula_pillars.jpg`, by: 'NASA, Jeff Hester and Paul Scowen (Arizona State University)', terms: PD },
  { id: 'space-3', name: 'Space, galaxy', page: `${FROM}NGC_4414_(NASA-med).jpg`, by: 'The Hubble Heritage Team (AURA/STScI/NASA)', terms: PD },
];

const svg = (w: number, h: number, inner: string): string => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inner}</svg>`)}")`;
const paw = (x: number, y: number, turn: number, c: string): string => `<g transform="translate(${x} ${y}) rotate(${turn})" fill="${c}"><ellipse rx="9" ry="7.500" cy="6"/><circle cx="-10" cy="-3" r="3.800"/><circle cx="-3.700" cy="-8.500" r="4"/><circle cx="3.700" cy="-8.500" r="4"/><circle cx="10" cy="-3" r="3.800"/></g>`;
/** Small ones that are repeated over the screen, on their colour. */
export const DRAWN: readonly { id: string; name: string; colour: string; image: string | null; size: number }[] = [
  { id: 'none', name: '(None)', colour: '#0d7f7c', image: null, size: 0 },
  { id: 'paws', name: 'Paw Prints', colour: '#6a4fa3', image: svg(96, 96, paw(26, 28, -18, '#8d73c4') + paw(72, 74, 20, '#8d73c4')), size: 96 },
  { id: 'night', name: 'Night Light', colour: '#101a4a', image: svg(120, 120, '<g fill="#ffe98a"><path d="M30 14l4 10 10 1-8 7 3 10-9-6-9 6 3-10-8-7 10-1z"/><circle cx="88" cy="28" r="2"/><circle cx="70" cy="66" r="3"/><circle cx="18" cy="84" r="2"/><path d="M96 78a16 16 0 1012 22 13 13 0 01-12-22z"/></g>'), size: 120 },
  { id: 'bones', name: 'Bones', colour: '#b3543a', image: svg(80, 80, '<g fill="#f5e6c8" transform="rotate(-30 40 40)"><rect x="24" y="36" width="32" height="8"/><circle cx="24" cy="35" r="6"/><circle cx="24" cy="45" r="6"/><circle cx="56" cy="35" r="6"/><circle cx="56" cy="45" r="6"/></g>'), size: 80 },
];

/** 'horses-2' is of horses. */
export const subjectOf = (id: string): string => id.split('-')[0]!;
export const SURPRISE = 'surprise';
/** Another photo each time: first of what, then which. Not the one of the last time, nor the same kind again. */
export function nextPhoto(last: string | null, random: () => number = Math.random): string {
  const from = PHOTOS.filter((p) => !last || subjectOf(p.id) !== subjectOf(last)), subjects = [...new Set(from.map((p) => subjectOf(p.id)))];
  const one = <T>(all: readonly T[]): T => all[Math.min(all.length - 1, Math.floor(random() * all.length))]!;
  const subject = one(subjects);
  return one(from.filter((p) => subjectOf(p.id) === subject)).id;
}

const FILES = import.meta.glob<string>('./wallpapers/*.jpg', { eager: true, query: '?url', import: 'default' });
export type Place = 'centre' | 'tile' | 'stretch';
/** The photos are 800 x 600, as screens were. */
export const PHOTO_W = 800, PHOTO_H = 600;

/** Puts it on `el`, which is w x h; `k`: how much larger everything of the Desktop is than it was then. */
export function hang(el: HTMLElement, id: string, place: Place, w: number, h: number, k: number): void {
  const drawn = DRAWN.find((d) => d.id === id), s = el.style;
  s.backgroundColor = drawn?.colour ?? '#0d7f7c';
  if (drawn) {
    s.backgroundImage = drawn.image ?? 'none';
    s.backgroundRepeat = 'repeat'; s.backgroundPosition = '0 0'; s.backgroundSize = `${drawn.size * k}px`;
    return;
  }
  const fits = Math.min(w / PHOTO_W, h / PHOTO_H), scale = place === 'tile' ? Math.min(k, fits) : fits;
  s.backgroundImage = `url("${FILES[`./wallpapers/${id}.jpg`] ?? ''}")`;
  s.backgroundRepeat = place === 'tile' ? 'repeat' : 'no-repeat';
  s.backgroundPosition = place === 'centre' ? 'center' : '0 0';
  s.backgroundSize = place === 'stretch' ? '100% 100%' : `${PHOTO_W * scale}px ${PHOTO_H * scale}px`;
}
