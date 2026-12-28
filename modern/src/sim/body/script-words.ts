// The words of the animation scripts. A script is a row of numbers: a small one is a frame to show, one
// from WORD on is one of these words, followed by its arguments. An argument may itself be random:
// the word Random and the two ends of its range.
//
// The original knew about a hundred words. These are the ones its scripts, or the pets themselves, use.

export const WORD = 0x40000000;

export const Word = {
  /** Every script starts with this. Nothing happens, but goals count what is left of a script by its numbers. */
  Start: WORD,
  ActionDone: WORD + 0x01,
  /** (action) */
  ActionStart: WORD + 0x02,
  /** The body stays where it is as it goes over to the next frame, which may face another way. */
  AlignScripts: WORD + 0x03,
  /** (ball, x, y) Where AlignGo is to bring a ball of the body; -11 for the ball: its middle. */
  AlignBallSetup: WORD + 0x04,
  AlignGo: WORD + 0x05,
  /** AlignGo is to be there by here. */
  AlignStop: WORD + 0x06,
  /** (fudger, value) */
  AlignFudgerSetup: WORD + 0x07,
  /** (number) Something others wait for happens now: a footstep, a bite, a ball let go. */
  Cue: WORD + 0x09,
  /** (fudger) The movement decides this, not the fudger. */
  DisableFudgeAim: WORD + 0x0b,
  /** The other pet need not wait any longer. */
  DoneTalking: WORD + 0x0d,
  /** (frames) After a PlayAction only: the same, so many frames before that action ends. */
  DoneTalkingBefore: WORD + 0x0e,
  EnableFudgeAim: WORD + 0x0f,
  /** (sprite) Hang from it. */
  EnableSwing: WORD + 0x10,
  EndBlock: WORD + 0x11,
  /** A ball of the body stays in its place on the screen in this step: the usual one, or (ball). */
  Glue: WORD + 0x13,
  GlueBall: WORD + 0x14,
  /** (x, y) */
  EyesAtPoint: WORD + 0x18,
  LookAtRandomPoint: WORD + 0x19,
  EyesAtRandomPoint: WORD + 0x1a,
  /** (sprite) */
  LookAtSprite: WORD + 0x1b,
  LookAtUser: WORD + 0x1d,
  LookForward: WORD + 0x1e,
  EyesForward: WORD + 0x1f,
  /** (action, times) */
  PlayAction: WORD + 0x27,
  /** The same with the variant that was stored last, or storing which it is, so that two pets do the same. */
  PlayActionRecall: WORD + 0x28,
  PlayActionStore: WORD + 0x29,
  /** (action, times, layer) */
  PlayLayered: WORD + 0x2a,
  /** (question, action if yes, action if no, times, layer) */
  PlayLayeredIf: WORD + 0x2c,
  /** (action) Only get into the pose it starts from. */
  PlayTransition: WORD + 0x2e,
  /** (from, to) A random number, as an argument of another word only. */
  Random: WORD + 0x2f,
  /** (fudger) */
  ResetFudger: WORD + 0x30,
  /** (layer) No script ever stops a layer from turning with the body, so this changes nothing. */
  ResumeLayerRotation: WORD + 0x32,
  /** (from, to) All frames of a stretch, backwards too. It is written out when a script is pushed. */
  Sequence: WORD + 0x33,
  /** (fudger, value) */
  SetFudgerDrift: WORD + 0x38,
  SetFudgerRate: WORD + 0x39,
  SetFudgerTarget: WORD + 0x3a,
  /** (frame, layer) The frame a layer's movement counts from; -1: its own first one, its own layer. */
  LayerBase: WORD + 0x3e,
  /** (0 or 1) Look the other way. */
  ReverseHeadTrack: WORD + 0x41,
  /** (ball) */
  RotationPivot: WORD + 0x42,
  /** (sound) to (sound, sound, sound, sound, sound): one of them. */
  PlaySound1: WORD + 0x46,
  PlaySound5: WORD + 0x4a,
  /** (percent) */
  SoundVolume: WORD + 0x52,
  /** (times) */
  BlockLoop: WORD + 0x55,
  /** (question, a number for it) */
  BlockIf: WORD + 0x56,
  /** (percent) */
  BlockChance: WORD + 0x57,
  /** Until the other pet is done talking; not at all if it is already. */
  BlockUntilTold: WORD + 0x58,
  BlockElse: WORD + 0x59,
  /** Until the other pet is done talking. */
  BlockListen: WORD + 0x5a,
  /** (sprite, 3 numbers nothing reads) Turn toward it all the time; 0: no more. */
  TargetSprite: WORD + 0x61,
  /** The hand lets go. */
  ThrowMe: WORD + 0x62,
  /** The end of what is pushed. */
  End: WORD + 0x63,
} as const;

const ARGUMENTS = new Map<number, number>([
  ...[Word.Start, Word.ActionDone, Word.AlignScripts, Word.AlignGo, Word.AlignStop, Word.DoneTalking, Word.EndBlock, Word.Glue, Word.LookAtRandomPoint,
    Word.EyesAtRandomPoint, Word.LookAtUser, Word.LookForward, Word.EyesForward, Word.BlockUntilTold, Word.BlockElse, Word.BlockListen, Word.ThrowMe,
    Word.End].map((w) => [w, 0] as const),
  ...[Word.ActionStart, Word.Cue, Word.DisableFudgeAim, Word.DoneTalkingBefore, Word.EnableFudgeAim, Word.EnableSwing, Word.GlueBall, Word.LookAtSprite,
    Word.PlayTransition, Word.ResetFudger, Word.ResumeLayerRotation, Word.ReverseHeadTrack, Word.RotationPivot, Word.SoundVolume, Word.BlockLoop,
    Word.BlockChance].map((w) => [w, 1] as const),
  ...[Word.AlignFudgerSetup, Word.EyesAtPoint, Word.PlayAction, Word.PlayActionRecall, Word.PlayActionStore, Word.Sequence, Word.SetFudgerDrift,
    Word.SetFudgerRate, Word.SetFudgerTarget, Word.LayerBase, Word.BlockIf].map((w) => [w, 2] as const),
  [Word.AlignBallSetup, 3], [Word.PlayLayered, 3], [Word.TargetSprite, 4], [Word.PlayLayeredIf, 5],
  ...[1, 2, 3, 4, 5].map((n) => [Word.PlaySound1 + n - 1, n] as const),
]);

/** How many arguments a word has. Throws for one that is not in the list. */
export function argumentsOf(word: number): number {
  const n = ARGUMENTS.get(word);
  if (n === undefined) throw new Error(`script: unknown word ${word - WORD}`);
  return n;
}
