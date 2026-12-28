// The player's own tunes for the music box: a dialog in which they are added, listened to, renamed and removed.
import { GAME_TUNES, cleanTuneName, isLoveTune, tuneFile, tuneName } from '@/core/tunes';
import type { GameAudio } from '@/platform/audio';
import { LARGEST_TUNE, LONGEST_TUNE, troubleWith, type TuneTrouble } from '@/platform/own-tunes';
import { NoRoomError, type TuneFolder } from '@/platform/storage';
import { openDialog } from './dialog-view';
import { h } from './dom';

export const TUNES_COMMAND = -21;
const MOST_TUNES = 100;
const OK = 1, CANCEL = 2;

const NO_ROOM = 'there is no room left for it in this browser. Remove another tune, or make room on this device.';
const TROUBLE: Record<TuneTrouble, string> = {
  large: `the file is too large. It can have ${LARGEST_TUNE / 1024 / 1024} megabytes.`,
  long: `it is too long. A tune can last ${LONGEST_TUNE / 60} minutes, and the Music Box plays only the beginning.`,
  unreadable: 'this browser cannot play it. Try a .wav or .mp3 file.',
};
const notSaved = (e: unknown): string => { if (e instanceof NoRoomError) return NO_ROOM; console.error(e); return 'it could not be saved.'; };

export async function showTunes(root: HTMLElement, tunes: TuneFolder, audio: GameAudio): Promise<void> {
  const list = h('ul.pz-tunes'), said = h('p.pz-text', { role: 'status' }), file = h('input', { type: 'file', accept: 'audio/*,.wav,.mp3,.ogg,.m4a', multiple: true });
  let playing: string | null = null, busy = false;
  const say = (...lines: string[]): void => { said.textContent = lines.join('\n'); };
  const quiet = (): void => { playing = null; audio.stopListening(); };

  /** `focus`: the tune whose first button gets the focus, since the one it was on is gone. */
  const draw = (focus?: string): void => {
    list.replaceChildren(...tunes.names.map((tune) => {
      const name = tuneName(tune), isOn = playing === tune;
      const button = (words: string, act: () => void): HTMLElement => h('button.pz-button.small', { type: 'button', 'aria-label': `${words} ${name}`, onclick: () => { if (!busy) act(); } }, words);
      const row = h('li', {}, h('span.pz-tune', {}, name, isLoveTune(name) ? h('small', {}, 'love tune') : null),
        h('span.pz-tune-buttons', {}, button(isOn ? 'Stop' : 'Listen', () => { if (isOn) { quiet(); draw(tune); } else void listen(tune); }), button('Rename', () => void rename(tune)), button('Remove', () => void remove(tune))));
      if (tune === focus) queueMicrotask(() => row.querySelector('button')?.focus());
      return row;
    }));
    if (!tunes.names.length) list.append(h('li', {}, 'You have not added any tunes yet.'));
  };

  const listen = async (tune: string): Promise<void> => {
    quiet();
    say();
    if (!audio.enabled) { say('The sound is off. Turn it on with the loudspeaker at the top, then listen.'); return; }
    playing = tune;
    draw(tune);
    const plays = await audio.listen(tune, () => { playing = null; draw(); }).catch(() => false);
    if (plays || playing !== tune) return;
    playing = null;
    say(`"${tuneName(tune)}" cannot be played.`);
    draw(tune);
  };

  const add = async (files: readonly File[]): Promise<void> => {
    busy = file.disabled = true;
    quiet();
    const added: string[] = [], troubles: string[] = [];
    for (const f of files) {
      const trouble = (why: string): void => { troubles.push(`"${f.name}" was not added: ${why}`); };
      say(`Adding "${f.name}"...`);
      if (tunes.names.length >= MOST_TUNES) { trouble(`there can be ${MOST_TUNES} tunes.`); continue; }
      if (f.size > LARGEST_TUNE) { trouble(TROUBLE.large); continue; }
      const bytes = await f.arrayBuffer().then((b) => new Uint8Array(b), () => new Uint8Array()), why = await troubleWith(bytes);
      if (why) { trouble(TROUBLE[why]); continue; }
      const name = tuneFile(tuneName(f.name), f.name, [...GAME_TUNES, ...tunes.names.map(tuneName)]);
      try { await tunes.add(name, bytes); audio.forgetTune(name); added.push(tuneName(name)); } catch (e) { trouble(notSaved(e)); }
    }
    file.value = '';
    busy = file.disabled = false;
    draw();
    say(...(added.length ? [`Added: ${added.join(', ')}`] : []), ...troubles);
  };

  const rename = async (tune: string): Promise<void> => {
    quiet();
    say();
    const field = h('input', { type: 'text', maxlength: 60, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    field.value = tuneName(tune);
    const shown = openDialog(root, { title: 'Rename Tune', cancel: CANCEL, buttons: [{ id: OK, label: 'OK', primary: true }, { id: CANCEL, label: 'Cancel' }] }, [h('label.pz-field', {}, h('span', {}, 'Name'), field)]);
    const isMeant = await shown.result === OK && !!cleanTuneName(field.value), others = tunes.names.filter((t) => t !== tune);
    const name = isMeant ? tuneFile(field.value, tune, [...GAME_TUNES, ...others.map(tuneName)]) : tune;
    try { await tunes.rename(tune, name); audio.forgetTune(tune); audio.forgetTune(name); draw(name); } catch (e) { draw(tune); say(`"${tuneName(tune)}" was not renamed: ${notSaved(e)}`); }
  };

  const remove = async (tune: string): Promise<void> => {
    quiet();
    say();
    draw();
    const shown = openDialog(root, { title: 'Remove Tune', cancel: CANCEL, buttons: [{ id: OK, label: 'Remove', primary: true }, { id: CANCEL, label: 'Cancel' }] },
      [h('p.pz-text', {}, `Remove "${tuneName(tune)}" from the Music Box? The file you added it from stays where it is.`)]);
    if (await shown.result !== OK) { draw(tune); return; }
    try { await tunes.remove(tune); audio.forgetTune(tune); say(`"${tuneName(tune)}" is gone.`); } catch (e) { say(`"${tuneName(tune)}" was not removed: ${notSaved(e)}`); }
    draw();
    file.focus();
  };

  file.addEventListener('change', () => { if (file.files?.length) void add([...file.files]); });
  draw();
  const hidden = (): void => { if (document.hidden && playing !== null) { quiet(); draw(); } };
  document.addEventListener('visibilitychange', hidden);
  const shown = openDialog(root, { title: 'Music Box Tunes', cancel: OK, look: 'wide', buttons: [{ id: OK, label: 'Done', primary: true }] }, [
    h('p.pz-text', {}, `Your own tunes play in the Music Box together with the ${GAME_TUNES.length} it has, in the order of their names: the button inside the box is for the next one. It plays the first half minute or so of each.`),
    h('label.pz-field', {}, h('span', {}, 'Add tunes (.wav, .mp3, .ogg, .m4a)'), file), said, list,
    h('p.pz-text', {}, 'Petz that hear a tune whose name begins with "Love" fall in love more easily. That works for yours too.'),
  ]);
  await shown.result;
  document.removeEventListener('visibilitychange', hidden);
  quiet();
}
