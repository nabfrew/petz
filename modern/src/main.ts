import { App } from './shell/app';

const app = new App(document.getElementById('app')!);
// For the browser's console: petz.game is the running session, petz.timing its frame times.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(globalThis, { petz: app });
void app.start();
