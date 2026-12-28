// Burlap Scratching Post.toy (Catz CD only).  the Wool Scratching Post's code, adj[6] = 9, adj[7] = 12.
import { T as W } from './Wool_Scratching_Post.js';

export class T extends W { static ADJ = W.ADJ.map((e) => (e[0] === 6 ? [6, 9] : e[0] === 7 ? [7, 12] : e)); }
