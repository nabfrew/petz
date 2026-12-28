import { describe, expect, it } from 'vitest';
import { GAME_TUNES, byTuneName, cleanTuneName, isLoveTune, tuneFile, tuneName } from '@/core/tunes';

describe('names of tunes', () => {
  it('the game\'s own are in the order in which the box plays them', () => { expect([...GAME_TUNES].sort(byTuneName)).toEqual(GAME_TUNES); });
  it('are those of their files without the ending', () => {
    expect(['Song.mp3', 'a.b.wav', 'none', 'Mr. Blue'].map(tuneName)).toEqual(['Song', 'a.b', 'none', 'Mr. Blue']);
  });
  it('with Love at the start have their effect, however they are written', () => {
    expect(['LovePiano', 'lovely', 'LOVE', 'My Love', 'Lov'].map(isLoveTune)).toEqual([true, true, true, false, false]);
  });
  it('are never the same twice, nor one of the game\'s', () => {
    expect(tuneFile('Rap', 'x.MP3', GAME_TUNES)).toBe('Rap (2).mp3');
    expect(tuneFile('song', 'x.wav', ['Song', 'SONG (2)'])).toBe('song (3).wav');
  });
  it('have nothing in them that a file\'s name could not have, or that turns the writing round', () => {
    expect(cleanTuneName(' a/b\\c:\u202Ed\u0000<e> ')).toBe('abcde');
    expect(tuneFile('\u200B/', '.wav', [])).toBe('Tune.wav');
    expect(cleanTuneName('x'.repeat(500))).toHaveLength(60);
  });
});
