// XSound: sound banks, name -> WAV resolution, the DirectSound effects, and a WebAudio player
// for the sound events the scene code logs.  Banks: a TXT resource "Sounds root path=<dir>" + one WAV path per line (XSound::LoadSoundList
// 0x00467220); index = line after the header (GetSoundName 0x00467DA0).  Names resolve by file
// name to a WAV resource (XMemory::XFindNamedResource 0x00417010): the bank's own library, then
// the Snd DLLs (Petz, Dogz, Catz), then the Rez DLLs.  XSoundPlay 0x00467510 turns
// {volume, pan, pitch, loop} into DirectSound volume (v-100)*100 mB, pan p^3/100 mB,
// frequency pitch*10 Hz (0 = the file's own) and DSBPLAY_LOOPING.

import { decodeAdpcm } from './wav.js';

export const HEADER = 'Sounds root path=';
export const SND_DLLS = ['Petz_4_Snd', 'Dogz_4_Snd', 'Catz_4_Snd'];
export const REZ_DLLS = ['Petz_4_Rez', 'Dogz_4_Rez', 'Catz_4_Rez'];
export const MAX_BUFFERS = 0x50;          // CDxSound::FindBufferToUse 0x0040E160

// The banks of a toy DLL's other classes (LoadInfo 1, 2, ..: t.cls).  Their InitToyResources name a list of their own or call
// no XSoundInit at all (the treats, seeds, mists, the pom-pom, fish and butterfly): those never sound.
export const CLASS_SOUNDS = {
  Surprise: { 1: 'PLID_W1', 2: 'BUBL_B1', 3: 'BUBL_B2' },    // 0x100022A4, 0x10001E84, 0x100013D8
  'Xmas Light Box': { 1: 'XMAS_L1' }, 'Xmas Ornament Box': { 1: 'XMAS_B1' },
  'Paint Can': { 1: 'PCAN_X1' },                             // the brush: the can's (0x1000154C)
};

const cdiv = (a, b) => (a / b) | 0;         // C division (no -0)

// LoadSoundList: {root, names} or null when the header is missing.
export function parseSoundList(text) {
  text = text.replace(/\r/g, '');
  const lines = text.split('\n');
  if (!lines[0].startsWith(HEADER)) return null;
  const root = lines[0].slice(lines[0].indexOf('=') + 1);
  let rest = lines.slice(1);
  if (text.endsWith('\n')) rest = rest.slice(0, -1);
  const names = [];
  for (const ln of rest) {
    if (ln === '') break;
    names.push(ln);
  }
  return { root, names };
}

// XFindNamedResource: [NAME, EXT] of the last path element, upper case.
export function resourceKey(path) {
  const base = path.replace(/\//g, '\\').split('\\').pop();
  const i = base.lastIndexOf('.');
  return i < 0 ? [base.toUpperCase(), ''] : [base.slice(0, i).toUpperCase(), base.slice(i + 1).toUpperCase()];
}

export function searchOrder(module) {
  return [...(module ? [module] : []), ...[...SND_DLLS, ...REZ_DLLS].filter((m) => m !== module)];
}

// names(module) -> Map(STEM -> file) of <module>/WAV, built from the asset manifest.
export function wavIndex(manifest) {
  const cache = new Map();
  return (module) => {
    if (!cache.has(module)) {
      const m = new Map();
      for (const f of manifest[`${module}/WAV`] || []) m.set(f.replace(/\.[^.]*$/, '').toUpperCase(), f);
      cache.set(module, m);
    }
    return cache.get(module);
  };
}

// A bank name -> '<module>/WAV/<file>' or null (the original's load fails: nothing plays).
export function resolve(name, module, names) {
  const [stem, ext] = resourceKey(name);
  if (ext !== 'WAV') return null;
  for (const m of searchOrder(module)) {
    const f = names(m).get(stem);
    if (f) return `${m}/WAV/${f}`;
  }
  return null;
}

// XSoundFX -> CDxSoundFX: [volume mB, pan mB, frequency Hz, loop].
export function fx(vol, pan, pitch, loop) {
  return [(vol - 100) * 100, cdiv(pan * pan * pan, 100), pitch * 10, !!loop];
}

// DirectSound attenuation -> linear [left, right].
export function gains(volumeMb, panMb) {
  const g = 10 ** (volumeMb / 2000);
  return [g * (panMb > 0 ? 10 ** (-panMb / 2000) : 1), g * (panMb < 0 ? 10 ** (panMb / 2000) : 1)];
}

// The events XSoundPlay 0x00467510 / 0x00467AF0 lets through: "Play Sound Effects" (g_ShlGlobals+0x380), and
// with "Only Sound in Front" (+0x382) the game active (+0x28) and not in mode 5 (+0x274); an area's own sounds
// by "Play Area Sounds" (+0x381, DownloadArea::PlaySoundIndexMaybe 0x00529A30).
const CURSOR_PLAYS = ['cursor.playSoundIndex', 'cursor.sound'];
const PLAYS = ['sound', 'sound_global', 'sound_file', 'user_sound', ...CURSOR_PLAYS];
// In the screen saver (+0x2B) "SSV Play Sound" (ssvPlay, g_SSvGlobals+8) is asked instead of +0x380.
export function audible(shl, evs, ssvPlay = 1) {
  if (!(shl.f2B ? ssvPlay : shl.f380) || (shl.f382 && (!shl.f28 || shl.f274 === 5))) return evs.filter((e) => !PLAYS.includes(e[2]));
  if (!shl.f381) return evs.filter((e) => !(e[2] === 'sound' && e[1] === null));
  return evs;
}

// CDxSound::MuteAll 0x0040CF20: every buffer's volume, in hundredths of a dB: DSBVOLUME_MIN, and when they are
// let sound again 0, the full volume, whatever it was before [ORIG-BUG OB-350]
export function muteVolume(on) { return on ? -10000 : 0; }

// The 'fmt ' chunk's sample rate (the frequency DSBFREQUENCY_ORIGINAL keeps).
export function wavRate(buf) {
  const v = new DataView(buf);
  let p = 12;
  while (p + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
    const n = v.getUint32(p + 4, true);
    if (id === 'fmt ') return v.getUint32(p + 12, true);
    p += 8 + n + (n & 1);
  }
  return 22050;
}

// Which bank a logged sound comes from.  ev = [tick, spriteId, what, args] (sceneanim events).
//   'sound' with no sprite: the area's own XSound (Sounds_Area_<base>.txt in the area DLL);
//   'sound' from a prop: its scene JSON `sounds` ("<module>/<BANK>"), else the area's;
//   'sound' from a toy: Sounds_<base>.txt in its DLL (InitToyResources);
//   'sound' from a pet: its LNZ [Sounds] list (petsprite.js soundBank);
//   'cursor.playSoundIndex' / 'cursor.sound': g_CursorSprite's own (InitCursorSprite 0x00533546);
//   'sound_global': AlpoSprite::s_Sound, Sounds_Global.txt in Petz 4 Rez.
// a sprite in another's host list (the brush in the paint can, a toy in a chest)
function hosted(run, id) {
  const look = (l, deep) => {
    for (const t of l) {
      if (!t) continue;
      if (t.id === id) return t;
      const q = deep < 4 && t.vars?.hosted ? look(t.vars.hosted, deep + 1) : null;
      if (q) return q;
    }
    return null;
  };
  return look([...Object.values(run.props), ...(run.toys || []), ...(run.case?.s?.vars?.hosted ?? []), ...(run.case?.s ? [run.case.s] : [])], 0);
}

export function bankFor(run, id, what) {
  if (what === 'sound_global') return 'Petz_4_Rez/SOUNDS_GLOBAL';
  if (CURSOR_PLAYS.includes(what)) return 'Petz_4_Rez/SOUNDS_CURSOR';
  const area = `Area/${run.name}/SOUNDS_AREA_${(run.sc.base ?? '').toUpperCase()}`;
  if (id == null) return area;
  const s = run.props[id] || (run.toys || []).find((t) => t.id === id) || hosted(run, id);
  if (s && s.toy) return { toy: s.toy, cls: s.cls ?? 0 };
  if (s && s.pet) return s.sounds;               // the LNZ [Sounds] list in the breed DLL
  if (id === 'case') return 'Petz_4_Rez/SOUNDS_CASE';         // the carrying case (petcase.js)
  if (id === 'case:door' || id === 'adpt:door') return 'Petz_4_Rez/SOUNDS_DOOR';    // Sprite_Door: its pet door, the Adoption Center's
  const sp = (run.sc.sprites || []).find((q) => q.id === id);
  return (sp && sp.sounds) || area;
}

export class SoundPlayer {
  // io: {fetchBuf, manifest}; ctx: an AudioContext (or null: banks resolve, nothing plays).
  constructor(io, ctx) {
    this.io = io;
    this.ctx = ctx;
    this.names = wavIndex(io.manifest);
    this.banks = new Map();        // "<module>/<BANK>" -> Promise({module, names} | null)
    this.buffers = new Map();      // path -> Promise({buffer, rate} | null)
    this.voices = [];              // playing, oldest first: {src, owner, idx, path}
    this.coming = new Set();       // asked for, the WAV not there yet: {owner, idx}; a stop reaches these too
    this.muted = false;            // XSoundMuteAll
    this.enabled = true;           // g_ShlGlobals+0x380 (sound on)
  }

  bank(key) {
    if (!this.banks.has(key)) {
      const i = key.lastIndexOf('/'), module = key.slice(0, i), bank = key.slice(i + 1);
      const files = this.io.manifest[`${module}/TXT`] || [];
      const f = files.find((n) => n.replace(/\.txt$/i, '').toUpperCase() === bank.toUpperCase());
      this.banks.set(key, f
        ? this.io.fetchBuf(`${module}/TXT/${f}`).then((b) => {
          const l = parseSoundList(new TextDecoder('latin1').decode(b));
          return l && { module, names: l.names };
        }).catch(() => null)
        : Promise.resolve(null));
    }
    return this.banks.get(key);
  }

  // A toy's own bank (ToySprite::InitToyResources 0x00567C10): Toyz/<name>/TXT/SOUNDS_<base>.txt (Clothes/<name> for a clothing
  // item); no such list (Green Carpet, Clown Hat: theirs has another's name): XSoundInit fails, no sound.
  async toyBank(name, cls = 0) {
    const u = name.replace(/ /g, '_');
    const module = !this.io.manifest[`Toyz/${u}/TXT`] && this.io.manifest[`Clothes/${u}/TXT`] ? `Clothes/${u}` : `Toyz/${u}`;   // a clothing item: Clothes/
    const lists = (this.io.manifest[`${module}/TXT`] || []).filter((f) => /^SOUNDS_/i.test(f));
    if (!lists.length) return null;
    const base = cls ? CLASS_SOUNDS[name]?.[cls] ?? null : await this.io.toyBase?.(name).catch(() => null) ?? null;
    const f = base !== null && lists.find((n) => n.toUpperCase() === `SOUNDS_${base.toUpperCase()}.TXT`);
    return f ? `${module}/${f.replace(/\.txt$/i, '')}` : null;
  }

  buffer(path) {
    if (!this.buffers.has(path)) {
      this.buffers.set(path, this.io.fetchBuf(path).then((b) => this.decode(b)).catch(() => null));
    }
    return this.buffers.get(path);
  }

  async decode(b) {
    try {
      const rate = wavRate(b), pcm = decodeAdpcm(b);       // CWave::ConvertToPCM: browsers know no ADPCM
      if (pcm) {
        const buffer = this.ctx.createBuffer(1, Math.max(1, pcm.length), rate), d = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768;
        return { buffer, rate };
      }
      return { buffer: await this.ctx.decodeAudioData(b.slice(0)), rate };
    } catch { return null; }
  }

  // The events a tick logged (sceneanim's run.events slice).
  handle(run, events) {
    for (const [, by, what, args] of events) {
      const id = CURSOR_PLAYS.includes(what) ? 'cursor' : by;
      if (what === 'sound' || what === 'sound_global' || CURSOR_PLAYS.includes(what)) {
        const key = bankFor(run, id, what);
        if (!key) continue;
        const [idx, loop = 0, vol = 100, pan = 0, pitch = 0] = what === 'sound_global' ? [args[0]] : args;
        this.play(key, idx, fx(vol, pan, pitch, loop), id);
      } else if (what === 'sound_stop') {
        this.stop((v) => v.owner === id && v.idx === args[0]);
      } else if (what === 'sound_stop_all' || what === 'XSoundStopAll') {
        this.stop(() => true);                   // CDxSound::StopAll 0x0040D3D0: everyone's, also as an area is left (0x005299B9)
      } else if (what === 'freed') {
        this.stop((v) => v.owner === id);        // ~XSound 0x00466EE0 -> CDxSound::Free 0x0040AA20
      } else if (what === 'XSoundMuteAll') {
        this.muteAll(args[0]);
      } else if (what === 'sound_file') {
        // XSound::XSoundPlay(char const *, XSoundFX const &, ..) 0x00467AF0: a loose WAV (the Music
        // Box's Resource\Songz songs, exported to data/Songz/)
        const [path, loop = 0, vol = 100, pan = 0, pitch = 0] = args;
        if (this.enabled && this.ctx) this.playPath(path, fx(vol, pan, pitch, loop), id, path);
      } else if (what === 'sound_stop_mine') {
        this.stop((v) => v.owner === id);        // XSound::XSoundStopMine 0x00467D60
      } else if (what === 'user_sound') {        // a custom scene's own WAV (userscene.js play)
        const b = run.user?.sound?.(args[0]), key = `${run.name}.env/${args[0]}`;
        if (!b || !this.enabled || !this.ctx) continue;     // PORT: a sound not in the file is missing
        if (!this.buffers.has(key)) this.buffers.set(key, this.decode(b.slice().buffer));
        this.playPath(key, fx(100, 0, 0, 0), id, key);
      }
    }
  }

  async play(key, idx, fxs, owner) {
    if (!this.enabled || !this.ctx) return;
    const c = { owner, idx };
    this.coming.add(c);
    try { await this.playBank(key, idx, fxs, owner, c); } finally { this.coming.delete(c); }
  }

  async playBank(key, idx, fxs, owner, c) {
    if (key.toy) key = await this.toyBank(key.toy, key.cls);
    if (!key) return;
    const b = await this.bank(key);
    if (!b || idx < 0 || idx >= b.names.length) return;      // "Bad sound number?!"
    const path = resolve(b.names[idx], b.module, this.names);
    if (!path) return;
    await this.playPath(path, fxs, owner, idx, c);
  }

  async playPath(path, [volMb, panMb, freq, loop], owner, idx, c = { owner, idx }) {
    this.coming.add(c);
    const w = await this.buffer(path);
    this.coming.delete(c);
    if (!w || c.stopped) return;
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = w.buffer;
    src.loop = loop;
    if (freq > 0) src.playbackRate.value = freq / w.rate;
    const [gl, gr] = gains(volMb, panMb);
    const merge = ctx.createChannelMerger(2), l = ctx.createGain(), r = ctx.createGain();
    l.gain.value = gl; r.gain.value = gr;
    if (w.buffer.numberOfChannels === 1) {
      src.connect(l); src.connect(r);
    } else {
      const split = ctx.createChannelSplitter(2);
      src.connect(split); split.connect(l, 0); split.connect(r, 1);
    }
    l.connect(merge, 0, 0); r.connect(merge, 0, 1);
    merge.connect(ctx.destination);
    // 80 buffers: a new sound takes the oldest one when they are all in use.
    if (this.voices.length >= MAX_BUFFERS) this.stop((v) => v === this.voices[0]);
    const v = { src, owner, idx, path, l, r, pan: panMb };
    if (this.muted) this.setVolume(v, muteVolume(true));       // (its WAV came in after the mute)
    this.voices.push(v);
    src.onended = () => { this.voices = this.voices.filter((q) => q !== v); };
    src.start();
  }

  setVolume(v, volMb) { [v.l.gain.value, v.r.gain.value] = gains(volMb, v.pan); }

  // XSound::XSoundMuteAll 0x00467C70: the pans and the loops go on
  muteAll(on) {
    this.muted = !!on;
    for (const v of this.voices) this.setVolume(v, muteVolume(on));
  }

  stop(pred) {
    for (const c of this.coming) if (pred(c)) c.stopped = true;
    for (const v of this.voices.filter(pred)) {
      try { v.src.stop(); } catch { /* already stopped */ }
    }
    this.voices = this.voices.filter((v) => !pred(v));
  }
}
