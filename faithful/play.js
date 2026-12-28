// What makes a game of the page: index.html has the controls for its development (Start, Play, seed, sound, ...), and this
// works them for the player. With ?dev in the address they are there to see instead, and nothing starts by itself but
// the session; among them is a stand-in for IBM ViaVoice, the original's speech recognition.
(() => {
  const $ = (id) => document.getElementById(id);
  if (new URLSearchParams(location.search).has('dev')) { document.body.classList.add('dev'); return; }

  // The original seeds its random numbers from the clock (timeGetTime() / 17); the page's default is always 1.
  const newSeed = () => { $('seed').value = 1 + Math.floor(Math.random() * 5_000_000); };
  newSeed();

  // Nobody can install IBM ViaVoice now: the game's own "Don't show this message again" is ticked beforehand
  // (its registry is localStorage, shell.js REG_PREFIX).
  localStorage.setItem('petz4:Warn About No Voice Rec', '0');

  // The saved photos are for the player: that button goes to the end of the menu bar.
  document.body.append($('photos'));

  const curtain = document.createElement('div');
  curtain.id = 'curtain';
  curtain.hidden = true;
  document.body.append(curtain);
  function ask(text, label, action) {
    const box = document.createElement('div'), p = document.createElement('p'), b = document.createElement('button');
    p.textContent = text;
    b.textContent = label;
    b.onclick = () => { curtain.hidden = true; action(); };
    box.append(p, b);
    curtain.replaceChildren(box);
    curtain.hidden = false;
    b.focus();
  }

  // May the page make sound yet? Browsers want a click first, unless one led here.
  async function soundAllowed() {
    const ctx = new AudioContext();
    for (let i = 0; i < 8 && ctx.state !== 'running'; i++) await new Promise((r) => { setTimeout(r, 50); });
    const ok = ctx.state === 'running';
    ctx.close();
    return ok;
  }

  const play = () => { if ($('play').textContent === 'Play') $('play').click(); };
  let shape = 0, seen = null, running = false;                // the session last started; it is under way
  async function begin() {
    if (await soundAllowed()) play();
    else await new Promise((done) => { ask('Petz 4 is ready.', 'Play', () => { play(); done(); }); });
    running = true;
  }
  setInterval(() => {
    // the stage's shape, which the page sets on the canvas alone: the menu bar is as wide as the stage
    const ratio = $('c').width / $('c').height;
    if (ratio !== shape) document.documentElement.style.setProperty('--ratio', shape = ratio);
    const ob = globalThis.session?.() ?? null;     // the page's live game, null while it loads and after a quit
    if (ob && ob !== seen) { seen = ob; running = false; begin(); return; }
    if (!running) return;
    if (!ob) {
      running = false;
      const failed = $('status').textContent.includes('error');
      ask(failed ? 'The game ended with an error. Your Petz are saved.' : 'Your Petz are saved. See you soon!',
        'Play again', () => { if (failed) location.reload(); else { newSeed(); $('restart').click(); } });
    } else if ($('play').textContent === 'Play') {  // the page stops the clock only when a frame failed
      running = false;
      ask('Something went wrong and the game stopped.', 'Start again', () => location.reload());
    }
  }, 100);

  // Back to this page from the browser's history: leaving it had quit the game
  addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
})();
