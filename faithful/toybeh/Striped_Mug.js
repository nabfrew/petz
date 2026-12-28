// Striped Mug.toy.  the Stars Mug's code, adj[6] = 3.
import { T as S } from './Stars_Mug.js';

export class T extends S { static ADJ = [[2, 5], [6, 3], ...S.ADJ.slice(2)]; }
