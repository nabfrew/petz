// Striped Circus Ball.toy.  the Red And Yellow
// Circus Ball's code, adj[6] = 2.
import { T as R } from './Red_And_Yellow_Circus_Ball.js';

export class T extends R { static ADJ = [[2, 1], [6, 2], ...R.ADJ.slice(2)]; }
