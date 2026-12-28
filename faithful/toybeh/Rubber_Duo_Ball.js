// Rubber Duo Ball.toy (Dogz CD only).  the Rubber Star
// Ball's code, adj[6] = 6, adj[8] / adj[9] 35 + r%11.
import { T as R } from './Rubber_Star_Ball.js';

export class T extends R { static ADJ6 = 6; static ADJ = [[8, 35], [9, 35], ...R.ADJ.slice(2)]; }
