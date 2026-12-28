// School Clock.toy.  the Art Deco Clock's code, adj[6] = 8.
import { T as A } from './Art_Deco_Clock.js';

export class T extends A { static ADJ = [[2, 8], [6, 8], ...A.ADJ.slice(2)]; }
