// The mouse of a page as the messages PetzApp::DoWndProc 0x00472D90 gets: pointer events in,
// SceneRun.press / dblclick / release / move / activate out.  Nothing is queued: PetzApp::PrepareDrawFrame
// 0x00472BC0 samples the button once per frame, so a click pressed and released between two frames is lost
// as in the original [ORIG-BUG OB-260].  Windows' own part is here: the double click, the activation.
//
//   run()   the live SceneRun (or null): asked for every message, a press may change the area
//   busy()  a dialog or menu is up: its window has the mouse, the game's gets no button message
//   port(e) an event's [x, y] in the game's 1024x768 pixels
//   inside(e) the event is the game window's (over it, or captured by it)
const LEFT = 1, RIGHT = 2;                                 // MouseEvent.buttons
const OF = { 0: LEFT, 2: RIGHT };                          // MouseEvent.button
const NAMES = { [LEFT]: 'left', [RIGHT]: 'right' };
const DBL_MS = 500;                                        // GetDoubleClickTime's default
const DBL_PX = 2;                                          // SM_CXDOUBLECLK 4: a 4x4 box around the first press

export class MouseInput {
  constructor({ run, port, inside = () => true, busy = () => false }) {
    this.run = run;
    this.port = port;
    this.inside = inside;
    this.busy = busy;
    this.held = 0;                                         // the buttons pressed in the game's window
    this.last = null;                                      // the press a second one can make a double click of
    this.active = true;                                    // the window is the active application's
  }

  // The page's pointerdown / pointermove / pointerup / pointercancel, all of the browser window's.  A second
  // button pressed or let go while another is held comes as a pointermove whose `button` is not -1.
  // Returns true if a button message was sent.
  event(e) {
    const run = this.run();
    const now = e.type === 'pointercancel' ? 0 : e.buttons;
    const b = OF[e.button];
    const press = b !== undefined && (now & b) && !(this.held & b);
    if (press && !this.inside(e)) this.last = null;        // a click in another window
    const ups = this.held & ~now, down = press && this.inside(e);
    this.held = (this.held & now) | (down ? b : 0);
    if (!run) return false;
    run.move(...this.port(e));                             // GetCursorPos
    let sent = false;
    for (const u of [LEFT, RIGHT]) if (ups & u) sent = this.up(e, u) || sent;
    return (down && this.down(e, b)) || sent;
  }

  down(e, b) {
    if (this.busy()) { this.last = null; return false; }
    this.activate(true);                                   // WM_ACTIVATEAPP comes before the click that causes it
    const p = this.last;
    const dbl = p !== null && p.b === b && e.timeStamp - p.t <= DBL_MS
      && Math.abs(e.clientX - p.x) < DBL_PX && Math.abs(e.clientY - p.y) < DBL_PX;
    this.last = dbl ? null : { b, t: e.timeStamp, x: e.clientX, y: e.clientY };
    this.run()[dbl ? 'dblclick' : 'press'](...this.port(e), NAMES[b]);
    return true;
  }

  up(e, b) {
    if (this.busy()) return false;                         // [ORIG-BUG OB-261]: the button stays down
    this.run().release(...this.port(e), NAMES[b]);
    return true;
  }

  // The window's focus / blur: WM_ACTIVATEAPP 0x00473D30
  activate(on) {
    if (on === this.active) return;
    this.active = on;
    const run = this.run();
    if (!run) return;
    run.activate(on);
    if (!on) run.keysDown.clear();                         // GetAsyncKeyState is only asked with the focus
  }

  // a new session or scene: its g_ShlGlobals starts active
  reset() { this.held = 0; this.last = null; this.active = true; }
}
