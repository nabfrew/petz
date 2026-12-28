// Clear Message Bottle.toy.  the Brown Message
// Bottle's code, adj[6] = 11.
import { T as B } from './Brown_Message_Bottle.js';

export class T extends B { static ADJ = [[2, 0x42], [6, 11], ...B.ADJ.slice(2)]; }
