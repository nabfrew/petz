// The Adoption Center: the counter with the pets (adoption-board.ts), birds, and now and then a butterfly.
import type { Scene } from '../scene/scene';
import { AdoptionBoard } from './adoption-board';
import { Chorus, isBeat } from './ambience';
import { FLOWERS, butterflyCount, letButterflyIn } from './butterflies';
import { Room } from './room';

const BUTTERFLY_EVERY = 1680;

export class AdoptionCenter extends Room {
  static override readonly toys = [FLOWERS];
  private birds!: Chorus;
  private butterfly = 0;

  override ready(): void {
    const { run } = this, counter = run.area.find((s) => s?.id === 'adpt');
    if (counter) run.beh.adpt = (run.adpt = new AdoptionBoard(run as unknown as Scene, counter as never, run.session.adptStrips as never)) as never;
    const dice = this.dice('birds');
    this.birds = new Chorus(run, dice, { starts: 3, goesOn: 90, sounds: [[30, [240, 13]]] }, dice.percent(25));
    this.butterfly = run.tick + BUTTERFLY_EVERY;
  }

  override enter(): void {
    const { run } = this, shell = run.shl as { firstRun?: unknown; frame?: number; nextPetIn?: number } | undefined;
    // when the first one comes out of the door: at once in a first game, else in 15 to 19 half seconds
    if (shell) shell.nextPetIn = shell.firstRun && shell.frame === 0 ? 14 : (this.dice('door').int(5) + 15) * 14;
    run.adpt?.areaGoToCode();
  }
  override leave(): void { this.run.adpt?.killPetz(); }

  override frame(): void {
    const { run } = this;
    if (!isBeat(run)) return;
    this.birds.beat();
    if (this.butterfly >= run.tick) return;
    this.butterfly = run.tick + BUTTERFLY_EVERY;
    const dice = this.dice('butterfly');
    if (dice.percent(10) && butterflyCount(run) < 2) letButterflyIn(run, dice);
  }
}
