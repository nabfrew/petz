// Carnation Seeds (Toyz/Carnation Seeds.toy): a seed DLL.
import { SEED_ADJ, SpriteSBox, SpriteSeed } from './_sprite_seed.js';

export class T extends SpriteSBox {}

export class Seed extends SpriteSeed {}
Seed.BASE = 'SEED_C2';
Seed.ADJ = [...SEED_ADJ.slice(0, 8), [0x11, 5], ...SEED_ADJ.slice(8)];

export const CLASSES = { 1: Seed };
