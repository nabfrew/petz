// What came with the original's Playscene Editor: the pictures and sounds of the folder "Playscene Editor" on its CD, and
// the texts of its room. All of it is game data, asked for only when it is wanted; a copy of the data may be without it.

export type CdFolder = 'Backgrounds' | 'Clouds' | 'Icons' | 'Sounds';
export interface CdFile { readonly folder: CdFolder; readonly name: string }
/** `help`: about the editor, in paragraphs. `tips`: on how to begin, then on going further. '' and none: not in the data. */
export interface EditorTexts { readonly help: string; readonly tips: readonly string[] }
export interface EditorFiles {
  list(folder: CdFolder): readonly CdFile[];
  load(file: CdFile): Promise<Uint8Array>;
  texts(): Promise<EditorTexts>;
}

const FOLDER = 'Playscene_Editor', TEXTS = 'Area/Editor/TXT', HELP = 'ABOUT_EDITOR.txt', TIPS = 'BEVENT_EDITOR.txt';
/** The window of the original's editor, and a button in it: not here. */
const NOT_HERE = /gr[ae]y\s+dialog|advanced options/i;

/** `load`: a file of the game's data; it may be asked again for one that did not come. */
export function editorFiles(manifest: Readonly<Record<string, readonly string[] | undefined>>, load: (path: string) => Promise<ArrayBuffer>): EditorFiles {
  const loaded = new Map<string, Promise<Uint8Array>>();
  const get = (path: string): Promise<Uint8Array> => {
    let file = loaded.get(path);
    if (!file) {
      loaded.set(path, (file = load(path).then((b) => new Uint8Array(b))));
      file.catch(() => loaded.delete(path));
    }
    return file;
  };
  const text = async (name: string): Promise<string> => (manifest[TEXTS]?.includes(name) ? new TextDecoder('latin1').decode(await get(`${TEXTS}/${name}`).catch(() => new Uint8Array(0))) : '');
  return {
    list: (folder) => [...manifest[`${FOLDER}/${folder}`] ?? []].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((name) => ({ folder, name })),
    load: ({ folder, name }) => get(`${FOLDER}/${folder}/${name}`),
    async texts() {
      const [help, tips] = await Promise.all([text(HELP), text(TIPS)]);
      return { help: helpText(help), tips: tipTexts(tips) };
    },
  };
}

/** Without the sentences that are not true of the page here. */
export const helpText = (file: string): string => file.split(/\r?\n\s*\r?\n/)
  .map((part) => part.trim().split(/\s+/).join(' ').split(/(?<=[.!?]) /).filter((sentence) => !NOT_HERE.test(sentence)).join(' ')).filter(Boolean).join('\n\n');
/** One in a line, with numbers after it. */
export const tipTexts = (file: string): string[] => file.split(/\r?\n/).map((line) => line.split('\t')[0]!.trim()).filter((tip) => tip && !NOT_HERE.test(tip));
