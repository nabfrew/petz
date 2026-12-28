// Green Picture Frame.toy.  the Yellow Picture Frame's code,
// adj[6] = 3.
import { T as Y } from './Yellow_Picture_Frame.js';

export class T extends Y { static ADJ = Y.ADJ.map((e) => (e[0] === 6 ? [6, 3] : e)); }
