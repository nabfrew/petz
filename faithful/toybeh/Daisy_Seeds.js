// Daisy Seeds (Toyz/Daisy Seeds.toy): a seed DLL.
import { SpriteSBox, SpriteSeed } from './_sprite_seed.js';

export class T extends SpriteSBox {}

export class Seed extends SpriteSeed {}
Seed.BASE = 'SEED_D1';

export const CLASSES = { 1: Seed };
