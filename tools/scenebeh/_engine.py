"""Exe functions the Area DLLs call, shared by the scene modules (mirror: faithful/scenebeh/_engine.js).

The underscore keeps tools/gen_sceneanim_fixtures.py from taking it for a scene.
"""
import x87

# PORT: g_ShlGlobals+0x2AC, the playpen (CShlGlobals::SetShlRect 0x00453CE0: the window's client
# rect moved to 0, 0).  The port composes 1024 x 768 scenes; the original's window size depends
# on the user's display.
PLAYPEN = (0, 0, 1024, 768)


def cdiv(a, b):
    """C '/' (truncates toward zero; the cdq; idiv / cdq; sub; sar patterns)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def cmod(a, b):
    """C '%' (sign of the dividend)."""
    return a - b * cdiv(a, b)


def r4(run):
    """rand() >> 2, the start of every inlined random pick."""
    return run.rand() >> 2


def pct(run):
    """The inlined (rand() >> 2) % 100 (compared against a percentage by the caller)."""
    return (run.rand() >> 2) % 100


def intersects(r, q):
    """The inlined XTRect overlap test: l < q.r, t < q.b, r > q.l, b > q.t."""
    return r[0] < q[2] and r[1] < q[3] and r[2] > q[0] and r[3] > q[1]


def hit(run, r):
    """The RunClicks test: a click this tick (g_ShlGlobals+0x2DA and not +0x2DB) with the cursor
    (+0x2F8, +0x2FC) in [l, r) x [t, b)."""
    if run.mouse is None:
        return False
    x, y = run.mouse
    return r[0] <= x < r[2] and r[1] <= y < r[3]


def armed(run):
    """The scene props' RunClicks test without the rect (every Area DLL's, and Sprite_Cabn's): GetGrabbing
    (vslot 0x220) false (a prop is never held), AlpoSprite::s_UserGrab and s_UserStop empty, the button
    pressed this frame.  s_UserStop (0x00643208) is set by an earlier RunClicks of this pass and emptied by
    Oberon::Run 0x0054A2A4 once a frame, after DrawSprites; nothing else empties it but the Genie Lamp's
    RunClicks and the death of its sprite."""
    return (run.mouse is not None and run.vars.get('sUserGrab') is None
            and run.vars.get('sUserStop') != run.tick)


def clicked(run, r):
    """armed and the cursor in r."""
    return armed(run) and hit(run, r)


def area_sound(run, idx, loop, vol, pan, x):
    """DownloadArea::PlaySoundIndexMaybe 0x00529A30 (area vslot +0x12C): PlaySoundIndex when the
    ambient sounds are on (g_ShlGlobals+0x381).  No rand(); logged as the area's sound."""
    run.sound(None, idx, loop, vol, pan, x)


# ----------------------------------------------------------------------------- what a visit keeps
def choice(run, key, drawn):
    """A scene choice whose rand() draw was just made: in a session (tools/oberon.py) the draw decides
    and is written into the scene state; a run on its own (PORT, the fixtures) takes
    the outcome from the state."""
    if run.session is None:
        return run.st['choices'].get(key)
    run.st['choices'][key] = drawn
    return drawn


def inst_key(run, p, fmt):
    """sprintf("%s %d's Open", name +0x369A, id +0x3698); the props' ids are GetNewSessionID(1000)
    (0x00526690: the first id from there up no sprite has), given in the order they are made (sceneanim.give_sid)."""
    if 'sid' not in p:
        p['sid'] = run.session.new_session_id(1000)
    return fmt % (p['vars']['name'], p['sid'])


def inst_load(run, p, fmt, value):
    """CDataFile::GetInstData in a prop's Init: `value` (the ctor's, the scene state's) stays when
    there is none.  No session: no data file."""
    return value if run.session is None else run.session.reg.get(inst_key(run, p, fmt), value)


def inst_save(ob, p, fmt, value):
    """CDataFile::SetInstData in a prop's dtor: at KillTempAlpo and at shutdown."""
    if ob is not None:
        ob.reg.set(fmt % (p['vars']['name'], p['sid']), value)


# ----------------------------------------------------------------------------- sprite position
def get_draw_point(p):
    """XSprite::GetDrawPoint 0x0045D180: the draw rect's centre, C division by 2."""
    r = p['rect']
    return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)


def set_draw_point(p, x, y):
    """AlpoSprite::SetDrawPoint 0x00522220: move the rect so its centre is (x, y).  Then
    ClipToPlaypen (vslot 0x20C, 0x00522540), a no-op for the scene props: GetClipable (+0x3665)
    is cleared by their ctors."""
    cx, cy = get_draw_point(p)
    dx, dy = x - cx, y - cy
    r = p['rect']
    p['rect'] = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]
    p['xs_dirty'] = p['xs_whole'] = True    # SetDirty(true) (vslot 0x4C, 0x005222AE; tools/xstage.py)
    if 'toy' in p:
        p['vars']['moved'] = True           # +0x3BD0 = 1 (only the toys' FixRects read it)
        p['vars']['s3BB4'] = [0, 0, 0, 0]
        if 'clip' in p:
            p['clip']()                     # ClipToPlaypen (the props' is off: +0x3665 = 0)


def smooth_polar_offset(p, dist, angle):
    """AlpoSprite::SmoothPolarOffset(double, double) 0x005263C0 (vslot +0x2CC): the draw point
    moves by (cos, sin)(angle) * dist; the fractions carry over in the doubles +0x3BE8 / +0x3BF0
    (vars s3BE8 / s3BF0; 0 from the AlpoSprite ctor 0x005204D5).  _ftol truncates.  The grab
    rect +0x3BB4, empty after SetDrawPoint unless ClipToPlaypen set it, is then moved by the whole
    step once more (0x005264C3).  PORT: assumes the x87 default 53-bit precision."""
    v = p['vars']
    x, y = get_draw_point(p)
    fx = x + x87.cos_mul(angle, dist)
    fy = x87.sin_mul(angle, dist) + y
    ix, iy = int(fx), int(fy)
    ax = (fx - ix) + v.get('s3BE8', 0.0)
    ay = (fy - iy) + v.get('s3BF0', 0.0)
    ix += int(ax)
    iy += int(ay)
    v['s3BE8'] = ax - int(ax)
    v['s3BF0'] = ay - int(ay)
    set_draw_point(p, ix, iy)
    g = v.get('s3BB4')
    if g and any(g):
        nx, ny = get_draw_point(p)
        v['s3BB4'] = [g[0] + nx - x, g[1] + ny - y, g[2] + nx - x, g[3] + ny - y]


# ----------------------------------------------------------------------------- Sprite_Prop
def prop_init(p, groups, timed, hold_min, hold_range):
    """Sprite_Prop ctor 0x00563AA0 (h848 = h84C = 0, done h850 = 1) and InitProp 0x00563E10
    (h838 groups, h83C timed, h840 holdMin, h844 holdRange; z -50000, sortFlag 1).
    Host-relative fields: hNNN = sprite + 0x3430 + NNN (h838 = +0x3C68 ... h850 = +0x3C80)."""
    p['vars'].update(h838=groups, h83C=timed, h840=hold_min, h844=hold_range,
                     h848=0, h84C=0, h850=True)
    p['xs_erase'] = False       # InitProp 0x00563E56: XSprite +0x13D = 0 (no erase; tools/xstage.py)


def jump_push_bounds(p, name):
    """The Start idiom: JumpCut(GetCommentIndex(name)) if the group exists, PushGroup(name),
    SetDrawRect(GetBounds(GetCommentIndex(name))) (GetBounds reads frame 0 for -1)."""
    st, fp = p['strip'], p['player']
    i = st.comment_index(name)
    if i >= 0:
        fp.jump_cut(i)
    fp.push_group(name)
    p['rect'] = st.bounds(i)


def prop_start(run, p, n):
    """Sprite_Prop::Start(int n) 0x00564030.  Returns at once (no rand) when the prop is in the
    current area (dynamic_cast of its host +0x3B68 == g_Oberon+0x10).  The dependency lists
    (+0x3C84/+0x3C90/+0x3C9C) are empty: no DLL calls AddDependency (vslot 0x2E8)."""
    if run.in_area(p):
        return
    v, fp = p['vars'], p['player']
    p['flag'] = True                                                  # +0x3B7C = 1
    if v['h83C']:                                                     # timed: PropA/C/..
        v['h848'] = cmod(run.rand() >> 2, cdiv(v['h838'], 2)) * 2
        v['h84C'] = v['h840'] + cmod(run.rand() >> 2, v['h844'])
        jump_push_bounds(p, 'Prop' + chr(65 + v['h848']))
    else:
        jump_push_bounds(p, 'Prop' + chr(65 + cmod(run.rand() >> 2, v['h838'])))
        for _ in range(n - 1):                                        # 0x0056457E loop
            fp.push_group('Prop' + chr(65 + cmod(run.rand() >> 2, v['h838'])))
    v['h850'] = False                                                 # +0x3C80 = 0
    p['frame'] = fp.cur                                               # Draw shows +0x1A
    run.move_to_area(p)                                               # MoveAlpoToHere(-1)


def prop_run_update(run, p):
    """Sprite_Prop::RunUpdate 0x00563F30: when the stack runs out, a timed prop holds h84C
    ticks and then plays 'Prop' + ('B' + h848) once; then (or at once when untimed) it is done
    and Reset 0x005645D0 moves it to the Crib.  UpdateFilmstripAndRect last."""
    v, fp = p['vars'], p['player']
    if fp.empty() and not v['h850']:
        if v['h83C']:
            if v['h84C'] != 0:
                v['h84C'] = max(v['h84C'] - 1, 0)
            else:
                v['h850'] = True
                fp.push_group('Prop' + chr(66 + v['h848']))
        else:
            v['h850'] = True
    if fp.empty() and v['h850']:
        run.move_to_crib(p)
    run.update_filmstrip_and_rect(p)


def alpo_run_always(p):
    """AlpoSprite::RunAlways 0x00521680 after its Host::RunAlways: +0x3666 (the ToySprite groups on
    adding / removing / grabbing) = 1, +0x3694 (UpdateFilmstripAndRect may run) = 1, +0x3BA0 (bounced
    this frame) = 0; the draw rect log +0x3BA4 (count +0x3BA8, vars 's3BA4'): the draw rect in front,
    the last one dropped when there are 8 already.  It runs after RunClicks and before RunUpdate, so in
    RunUpdate log[0] is where the sprite was before this frame's own motion."""
    v = p.setdefault('vars', {})
    v['f3666'] = True
    p['armed'] = True
    v['s3BA0'] = False
    log_rect(v, p['rect'])


def log_rect(v, r):
    v['s3BA4'] = [list(r)] + v.get('s3BA4', [])[:7]
