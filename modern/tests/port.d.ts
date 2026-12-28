// The faithful version's modules are untyped JavaScript (tests/support/port.mjs).
declare module '@port/*';
declare module '@engine/*';
/** Which version a session is played with. */
declare const __PETZ_ENGINE__: 'ours' | 'port';
