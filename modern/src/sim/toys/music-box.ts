// The music box: a click on the lid opens and shuts it, and while it is open it plays a tune, and pets come and dance.
// The button inside has it play the next.
import { GAME_TUNES, OWN_TUNES, byTuneName, isLoveTune, tuneName } from '@/core/tunes';
import { Event } from '@/sim/mind/words';
import type { Openness, Rect } from '@/sim/mind/sprites';
import type { Filmstrip } from '@/sim/body/filmstrip';
import { setGrabRect } from './box';
import { toy, type ToyModule } from './describe';
import { middle, shifted } from './geometry';
import { clickMeant, clickTaken, cursorIn, getGrabbing, inHand, pressFrame, runClicks, takeClick, toyRunClicksDropped, toyRunClicksGrabbed } from './hand';
import { MUSIC_BOX, registerDancing } from './music-box-goals';
import { moveTo } from './moving';
import { Color } from './nature';
import { LentScripts, loadLent, type Lent } from './pet-goals';
import { diceOf, playSoundIndex } from './sounds';
import { Toy } from './toy';
import { setDirtyRect } from '../stage/dirty';
import type { Io, Oberon, ToyRun, ToySprite } from './types';

/** One it can play: what it is called, and what is written down for it. */
interface Tune { readonly name: string; readonly file: string }
const TUNES: readonly Tune[] = GAME_TUNES.map((name) => ({ name, file: `Songz/${name}.wav` }));
/** The game's and the player's own, as if they were in one folder. */
function tunesOf(run: ToyRun): readonly Tune[] {
  const own = run.session?.ownTunes?.() ?? [];
  return own.length ? [...TUNES, ...own.map((file) => ({ name: tuneName(file), file: OWN_TUNES + file }))].sort((a, b) => byTuneName(a.name, b.name)) : TUNES;
}
/** (It may be gone itself: the player can remove his own at any time.) */
const nextAfter = (tune: Tune, tunes: readonly Tune[]): Tune => tunes.find((t) => byTuneName(t.name, tune.name) > 0) ?? tunes[0]!;
const METAL = 13;
const LENT: Lent = { folder: 'Toyz/Music_Box', name: 'MBOX_H1', framesForDogs: true };
/** Frames that a tune plays, and between two reminders to the pets that it does. */
const PLAYS = [675, 899] as const, REMINDS = 42;
/** The lid: so high, shut and open. */
const LID = { shut: 30, open: 40 };
const SOUND_LID = [0, 1] as const;
type Picture = [strip: Filmstrip, frame: number, left: number, top: number, clipped?: boolean];
const nowhere: Rect = [0, 0, 0, 0];
const hears = (run: ToyRun): boolean => !run.shl || !!(run.shl.playsSounds ?? true);

class MusicBox extends Toy {
  static override GRAB_CURS = 5;
  static async preload(io: Io): Promise<void> { await loadLent(io, LENT); }

  plan = -1;
  state = -1;
  readonly scripts = new LentScripts(LENT);

  private open = false;
  /** The lid is to be opened, or shut, as soon as it stands still. */
  private turnsLid = false;
  /** It plays; and that is heard: not when the player wants no sounds. */
  private plays = false;
  private isHeard = false;
  private tune = TUNES[0]!;
  /** Frames until the tune is over. */
  private left = 0;
  private lid: Rect = nowhere;
  /** The button, the frames of the strip with its pictures, and which is shown while it goes down and up; null: it does not move. */
  private button: Rect = nowhere;
  private readonly buttonFrames = { first: 0, count: 0 };
  private pressed = false;
  private pressing = 0;
  private shownButton: Picture | null = null;

  override initExtra(run: ToyRun, t: ToySprite, first: boolean): void {
    super.initExtra(run, t, first);
    const strip = t.strip!;
    this.buttonFrames.first = strip.commentIndex('PushA');
    this.buttonFrames.count = strip.commentCount(this.buttonFrames.first);
    this.pickTune(run, t);
    Object.assign(this, registerDancing(run));
  }
  freeOwn(run: ToyRun, t: ToySprite): void { if (this.plays) this.silence(run, t); }
  freed(_ob: Oberon, run: ToyRun, t: ToySprite): void { this.freeOwn(run, t); }
  destroy(_ob: Oberon, run: ToyRun, t: ToySprite): void { this.freeOwn(run, t); }

  // ---------------------------------------------------------------- the music

  private pickTune(run: ToyRun, t: ToySprite): void { const tunes = tunesOf(run); this.tune = tunes[diceOf(run, t, 'tunes').int(tunes.length)]!; }
  private silence(run: ToyRun, t: ToySprite): void { run.event(t, 'sound_stop_mine'); }
  private playTune(run: ToyRun, t: ToySprite): void {
    run.event(t, 'sound_file', this.tune.file, 1, 100, 0, 0);
    run.event(t, 'petEvent', Event.propOn);
  }
  private start(run: ToyRun, t: ToySprite): void {
    const tunes = tunesOf(run);
    if (!tunes.some((tune) => tune.file === this.tune.file)) this.tune = nextAfter(this.tune, tunes);
    this.plays = true;
    this.isHeard = hears(run);
    if (this.isHeard) this.playTune(run, t);
    this.left = diceOf(run, t, 'tunes').range(...PLAYS);
  }
  private stop(run: ToyRun, t: ToySprite): void { this.plays = this.isHeard = false; this.silence(run, t); }
  private lidSound(run: ToyRun, t: ToySprite): void { playSoundIndex(run, t, diceOf(run, t, 'sounds').range(...SOUND_LID)); }

  /** Pets dance as long as it plays; to some tunes they fall in love more easily. */
  getPlaying(_run: ToyRun, _t: ToySprite): boolean { return this.plays; }
  getLove(_run: ToyRun, _t: ToySprite): boolean { return this.plays && isLoveTune(this.tune.name); }
  /** The player has turned the sounds on or off. */
  fixSound(run: ToyRun, t: ToySprite): void { if (this.isHeard) { this.isHeard = false; this.silence(run, t); } }

  // ---------------------------------------------------------------- the hand

  override setUsed(run: ToyRun, t: ToySprite): void { this.turnsLid = true; this.pickTune(run, t); }

  override click(run: ToyRun, t: ToySprite): void {
    if (getGrabbing(t) === null && inHand(run) === null && !clickTaken(run) && this.isInScene(run, t) && pressFrame(run)) {
      if (cursorIn(run, this.lid)) { this.turnsLid = true; clickMeant(run); }
      if (cursorIn(run, this.button) && this.open) {
        takeClick(run, t);
        this.pressed = true;
        this.pressing = 0;
        this.silence(run, t);
        if (hears(run)) this.tune = nextAfter(this.tune, tunesOf(run));
        this.start(run, t);
        this.lidSound(run, t);
        clickMeant(run);
        run.event(t, 'petEvent', Event.sight);
      }
    }
    runClicks(run, this, t);
  }
  override runClicksGrabbed(run: ToyRun, t: ToySprite): void { toyRunClicksGrabbed(run, this, t, this.open ? 'GrabbedB' : 'GrabbedA'); }
  override runClicksDropped(run: ToyRun, t: ToySprite): void {
    toyRunClicksDropped(run, this, t, this.open ? 'DroppedB' : 'DroppedA', this.open ? 'RestingB' : 'RestingA');
    const [x, y] = middle(t.rect);
    moveTo(t, [x, y + 5]);
  }

  // ---------------------------------------------------------------- every frame

  override update(run: ToyRun, t: ToySprite): void {
    this.alpoRunUpdate(run, t);
    const film = t.player!;
    if (this.isHeard) {
      if (!hears(run)) this.fixSound(run, t);
    } else if (this.plays && hears(run)) {
      this.isHeard = true;
      this.playTune(run, t);
    }
    const spins = film.comment === 'SpinA';
    if (this.turnsLid && (film.empty() || spins)) {
      this.turnsLid = false;
      this.open = !this.open;
      if (this.open) this.start(run, t); else this.stop(run, t);
      if (spins) film.reset(true);
      film.pushGroup(this.open ? 'OpenA' : 'ShutA');
      this.lidSound(run, t);
    }
    if (this.plays) {
      if (this.left !== 0) {
        this.left--;
        if (this.left % REMINDS === 0) run.event(t, 'petEvent', Event.sight);
        if (film.empty()) film.pushGroup('SpinA');
      } else {
        film.reset(true);
        this.stop(run, t);
      }
    }
    run.updateFilmstripAndRect(t);
    this.moveButton(t);
  }
  private moveButton(t: ToySprite): void {
    this.shownButton = null;
    if (!this.pressed && !this.pressing) return;
    const { first, count } = this.buttonFrames;
    setDirtyRect(t, this.button);
    this.shownButton = [t.strip!, first + this.pressing, this.button[0], this.button[1], true];
    this.pressed = false;
    this.pressing = count ? (this.pressing + 1) % count : 0;
  }

  /** (On a shelf it is not to be opened.) */
  private isInScene(run: ToyRun, t: ToySprite): boolean { return run.inArea(t) || run.crib.includes(t); }
  override fixRects(run: ToyRun, t: ToySprite, all: boolean): void {
    const [left, top, right, bottom] = t.rect;
    if ((t.vars.moved ?? true) || all) {
      t.vars.moved = false;
      const strip = t.strip!, whole = strip.bounds(t.player!.cur);
      this.button = shifted(strip.bounds(this.buttonFrames.first + this.pressing), left - whole[0], top - whole[1]);
    }
    const inScene = this.isInScene(run, t), edge = top + (this.open ? LID.open : LID.shut);
    setGrabRect(t, inScene ? [left, edge, right, bottom] : nowhere);
    this.lid = inScene ? [left, top, right, edge] : nowhere;
  }

  override addInHostExtra(run: ToyRun, t: ToySprite, openness: Openness): void {
    super.addInHostExtra(run, t, openness);
    const { add_host: into, hostPet, host_toy } = t.vars;
    if (into !== 'case' && into !== 'closet' && !hostPet && !host_toy) return;
    if (this.isHeard) this.silence(run, t);
    if (openness === 3) { t.player!.reset(true); t.player!.pushGroup('ShutA'); }
    this.turnsLid = this.open = this.plays = this.isHeard = false;
  }

  drawItems(_run: ToyRun, t: ToySprite): Picture[] { return [[t.strip!, t.frame, t.rect[0], t.rect[1]], ...(this.shownButton ? [this.shownButton] : [])]; }
}

export const MUSIC_BOXES: Record<string, ToyModule> = {
  'Music Box': toy(MusicBox, { nature: { kind: MUSIC_BOX, color: Color.white, stuff: METAL, size: [50, 60], weight: [50, 60], roughness: [32, 36], chewy: [20, 30], bouncy: [20, 30], rolls: [75, 85] } }),
};
