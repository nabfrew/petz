// The windows of the Kitchen and the Family Room: open, they let the birds be heard.
import { isOn } from '@/core/fixes';
import { fixesOf, type Draws } from '@/sim/context';
import { clickMeant } from '@/sim/toys/hand';
import { Event } from '@/sim/mind/words';
import { setDirty } from '../stage/dirty';
import { isBeat } from './ambience';
import { roomDice, type Fixture, type RoomRun, type RoomSession, type Scenery, type SceneryCode } from './room';
import { clickedOn, keep, recall } from './scenery';

const BIRDS = 13, OPENS = 13, SHUTS = 14;

/**
 * `from`: the side its sounds come from. `name`: what it is saved as. Without one the game makes one up, and gives the
 * Family Room's window and the Kitchen's second one the same (OB-252).
 */
export const roomWindow = (from: number, name: string | null = null): Scenery => class Window implements SceneryCode {
  open: boolean;
  private birds: boolean;
  private readonly dice: Draws;

  constructor(private readonly run: RoomRun, private readonly p: Fixture) {
    this.dice = roomDice(run, p.id);
    this.open = recall(run, p, 'Open', !!run.st.flags[this.flag]);
    if (this.ownName) this.open = run.session.reg.get(this.ownName, this.open);      // (games saved before have only the other)
    run.st.flags[this.flag] = this.open;
    this.birds = this.dice.percent(25);
  }

  private get ownName(): string | null { return name !== null && isOn(fixesOf(this.run), 'OB-252') ? `Window ${name}'s Open` : null; }
  /** By this the scene knows which picture to show. */
  private get flag(): string { return `${this.p.id}Open`; }

  saveProp(ob: RoomSession, p: Fixture): void {
    if (this.ownName) ob.reg.set(this.ownName, this.open);
    else keep(ob, p, 'Open', this.open);
  }
  getActive(): boolean { return this.open; }

  update(run: RoomRun, p: Fixture): void {
    if (this.open && isBeat(run)) {
      if (this.birds) {
        if (this.dice.percent(30)) run.sound(p, this.dice.int(BIRDS), 0, 100, from, 0);
        this.birds = this.dice.percent(90);
      } else this.birds = this.dice.percent(3);
    }
    run.updateFilmstripAndRect(p);
  }

  click(run: RoomRun, p: Fixture): void {
    if (!clickedOn(run, p.rect)) return;
    this.open = !this.open;
    if (this.open) this.birds = this.dice.percent(25);
    run.sound(p, this.open ? OPENS : SHUTS, 0, 100, from, 0);
    run.event(p, 'petEvent', this.open ? Event.propOn : Event.propOff);
    run.st.flags[this.flag] = this.open;
    setDirty(p);
    clickMeant(run as never);
  }
};
