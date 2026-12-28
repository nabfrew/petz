// What the rest asks an area that is not one of the game's playscenes: Area's own answers
export class AreaHooks {
  get shlMode() { return 2; }                        // GetShlMode 0x00527090
  get movesCase() { return true; }                   // GetMoveCase, GetMovePetz
  get hidesPetz() { return true; }                   // vslot 0x108 HidePetz 0x00528440
  get grow() { return [0, 0, 0]; }                   // GetWorldBoundary 0x00527C50 and nothing more
  get indoor() { return true; }                      // Area::GetIsIndoor
  get climbable() { return false; }                  // GetHasClimbableWalls 0x00526FE0
  get physics2d() { return false; }                  // DoPhysics (vslot 0xAC): Do2DPhysics
  get footsteps() { return true; }                   // PlayFootstep (vslot 0x80) does something
  get stopsSound() { return false; }                 // DownloadArea::RealExitArea's XSoundStopAll
  get banner() { return true; }                      // Area::RunUpdate 0x005272C0
  get menu() { return true; }                        // GetPetzMenuEnabled
  usesBackground(ob) { return false; }
  loadBackground(run) { run.session.loadTilePort(run); }     // Area::LoadBackground 0x005273F0 (vslot 0x44)
  afterGoToArea(run) {}                              // what an override of RealGoToArea does after Area's
  // HandleWindozMessage: 'key', 'button', 'move', 'activate' (x = 1 / 0) -> it took the message
  message(run, kind, x = 0, y = 0) { return false; }
}
