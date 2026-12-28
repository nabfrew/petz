// Tulip Seeds (Toyz/Tulip Seeds.toy): a seed DLL.
import { SpriteSBox, SpriteSeed } from './_sprite_seed.js';

export class T extends SpriteSBox {}

export class Seed extends SpriteSeed {}
Seed.BASE = 'SEED_T1';

export const CLASSES = { 1: Seed };
