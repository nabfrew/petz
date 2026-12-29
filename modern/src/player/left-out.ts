// What the engine asks for at its start, or has in its lists, and a pet alone on a page can never show or play: about 2 MB of
// a page. There is no carrying case, no Adoption Center, no second pet, and no toy but the pet's two (live-pet.ts).

/** The music of an adoption, a birth and of love, and the sounds of perfume. Whoever asked for one would hear nothing (platform/audio.ts). */
const MUSIC = /\/(adoptmusic|birthmusic|conception[12]|lovepiano1_16|newluv04b|perfumevibe0[234])\.wav$/i;
export const isNeverHeard = (path: string): boolean => MUSIC.test(path);

/** The doors, the case, the heart, and toys that stay in the case. */
const PICTURES = /^(Petz_4_Rez\/FLM\/(ADPTDOOR|CASE|CASEDOOR|HART)|Toyz\/(Music_Box|Catnip_Plant|Daisy_Seeds|Tulip_Seeds)\/FLM\/\w+)\.flm$/i;
/** The colour of filmstrips that means "nothing here" (sim/body/filmstrip.ts). */
const CLEAR = 0xfd;
/** The engine loads these, so they are there, as large as they were, with nothing to be seen on them. */
export const withoutUnseen = (path: string, bytes: Uint8Array): Uint8Array => (PICTURES.test(path) ? new Uint8Array(bytes.length).fill(CLEAR) : bytes);
