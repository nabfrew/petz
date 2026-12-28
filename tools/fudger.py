"""Fudger (Petz 4.exe 0x00443E70..0x00444B24) and ScriptSprite::UpdateFudgers 0x00460A60.

A Fudger is a 0xB8-byte per-channel smoother: every frame end ScriptSprite::UpdateFudgers feeds
it one BallState field (rotation, head angles, eyelids, eye target, scales, ...) and writes back
what InternalUpdate returns.  A ScriptSprite holds 59 of them at +0x1E0 (stride 0xB8); the
scripts' fudger verbs (setFudgerTarget, setFudgerRate, ...) and the look/eye/head code steer them.

Transcribed from the disassembly (x87 control word 0x027F: 53-bit precision, so + - * / match
Python floats; fsin / fcos / fpatan are the x87's (tools/x87.py)
and fsqrt math.sqrt here: PORT, see docs/reverse-engineering/notes/fudger.md).
Everything is a faithful transcription, bugs included (see the BUG lines).

Ball state: update_fudgers() takes either a dict keyed by BallState byte offset (int) or a
tools/ballz_pose.ball_state() dict (keys in BS_FIELDS; 'lid_tilt' and 'eye_target' are added
when missing).

Self-test: python tools/fudger.py [--emu] [--quiet]
  --emu runs the same sequences through the real code under Unicorn (tools/emu.py) and compares
  every Fudger field after every call, plus UpdateFudgers on a fake ScriptSprite.
"""
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.append(HERE)
import x87  # noqa: E402

# ------------------------------------------------------------------------------------------------
# integer / x87 helpers


def s32(x):
    x &= 0xFFFFFFFF
    return x - 0x100000000 if x & 0x80000000 else x


def tdiv(a, b):
    """C int division (idiv): truncates toward zero."""
    q = abs(a) // abs(b)
    return s32(q if (a < 0) == (b < 0) else -q)


def ftol(x):
    """MSVCRT _ftol 0x00585200 (thunk): fistp qword with truncation, low dword.
    NaN / out of int64 range -> integer indefinite 0x8000000000000000 -> 0."""
    if x != x or x >= 9.223372036854775808e18 or x < -9.223372036854775808e18:
        return 0
    return s32(int(x))


def gt(a, b):
    """fcom a,b; test ah,0x41; je  -> ordered a > b."""
    return a > b


def lt_un(a, b):
    """fcom a,b; test ah,1; jne  -> a < b or unordered."""
    return not (a >= b)


def eq_un(a, b):
    """fcom a,b; test ah,0x40; jne  -> a == b or unordered."""
    return not (a < b or a > b)


def fdiv(a, b):
    """x87 fdiv with masked exceptions: x/0 -> +-inf, 0/0 -> NaN."""
    if b == 0.0:
        if a != a or a == 0.0:
            return float('nan')
        neg = (math.copysign(1.0, a) < 0) != (math.copysign(1.0, b) < 0)
        return -math.inf if neg else math.inf
    return a / b


def rnd(x):
    """The inlined round-half-away-from-zero pattern (DoFudgeModeAim 0x0044449E, Decay, Swing,
    SetTargetLocation): x > 0: i = ftol(x), x - i < 0.5 ? i : i + 1; x == 0: 0;
    x < 0 or NaN: i = ftol(x), i - x < 0.5 (or NaN) ? i : i - 1."""
    if gt(x, 0.0):
        i = ftol(x)
        return i if lt_un(x - i, 0.5) else s32(i + 1)
    if not lt_un(x, 0.0):
        return 0
    i = ftol(x)
    return i if lt_un(i - x, 0.5) else s32(i - 1)


def norm_angle(a):
    """NormalizeAngleFunc 0x0046BC80: wrap a 256-unit angle into [-128, 128]."""
    a = s32(a)
    if a < -128:
        a = s32(a + ((((127 - a) & 0xFFFFFFFF) >> 8) << 8))
    if a > 128:
        a = s32(a - ((((a + 127) & 0xFFFFFFFF) >> 8) << 8))
    return a


def min_diff_angle(a, b):
    """MinDiffAngle 0x0046BC50(a, b): b - a wrapped to (-?, 128]."""
    a, b = s32(a), s32(b)
    e = b
    if b < a:
        e = s32(((((a - b + 255) & 0xFFFFFFFF) >> 8) << 8) + b)
    r = s32(e - a)
    if r > 128:
        r = s32(r - 256)
    return r


def rand2(rng, lo, hi):
    """rand2 0x0046C0E0: hi - lo <= 0 returns lo without drawing; else lo + (rand() >> 2) % (hi - lo + 1)."""
    if hi - lo <= 0:
        return lo
    return lo + ((rng.rand() >> 2) % (hi - lo + 1))


TWO_PI = 6.283185307179586                  # 0x00599178 (also 0x00599578 -> g_TwoPi 0x00640AB0)
K_RAD_TO_ANGLE = 256.0 / TWO_PI             # 0x0063D5B8, static init 0x00444BE0 (fdiv)
K_ANGLE_TO_RAD = TWO_PI * (1.0 / 256.0)     # 0x0063D5C8, static init 0x00444C00
NO_TARGET = 0x7FFFFFFF                      # +0x30 "no default target"

# Fudger::state (+0x08)
IDLE, SUSPENDED, AIM, DRIFT, ALIGN, DECAY, SWING, SWING_B = range(8)
STATE_NAMES = ('idle', 'suspended', 'aim', 'drift', 'align', 'decay', 'swing', 'swingB')

# ------------------------------------------------------------------------------------------------
# Fudger

_LAYOUT = (  # (offset, attr, struct code)
    (0x00, 'fudge_mode', 'i'), (0x04, 'now', 'B'), (0x08, 'state', 'i'), (0x0C, 'saved_state', 'i'),
    (0x10, 'target', 'i'), (0x14, 'lo', 'i'), (0x18, 'hi', 'i'), (0x1C, 'prev', 'i'),
    (0x20, 'value', 'i'), (0x24, 'f24', 'i'), (0x28, 'vel', 'd'), (0x30, 'def_target', 'i'),
    (0x34, 'aim_off', 'B'), (0x38, 'accel', 'd'), (0x40, 'def_accel', 'd'), (0x48, 'maxvel', 'd'),
    (0x50, 'def_maxvel', 'd'), (0x58, 'friction', 'd'), (0x60, 'def_friction', 'd'),
    (0x68, 'steps', 'i'), (0x6C, 'stop_steps', 'i'), (0x70, 'has_defaults', 'B'), (0x74, 'drift', 'i'),
    (0x78, 'align_target', 'i'), (0x7C, 'align_armed', 'B'), (0x80, 'align_n', 'i'),
    (0x84, 'align_i', 'i'), (0x88, 'align_acc', 'd'), (0x90, 'align_step', 'd'), (0x98, 'decay', 'i'),
    (0x9C, 'swing_prev', 'i'), (0xA0, 'swing_vel', 'd'), (0xA8, 'swing_len', 'i'), (0xB0, 'swing_damp', 'd'),
)
FUDGER_SIZE = 0xB8


class Fudger:
    """One Fudger (0xB8 bytes).  Attribute names follow the field table in docs/reverse-engineering/notes/fudger.md;
    +0x24 is never written by the exe (kept as f24 for byte round trips)."""

    def __init__(self):
        """Fudger::Fudger 0x00443E70."""
        self.fudge_mode = 0          # +0x00 0 linear, 1 angle (MinDiffAngle), 2 angle (plain diff)
        self.now = 0                 # +0x04 byte: next InternalUpdate returns target
        self.state = IDLE            # +0x08
        self.saved_state = 0         # +0x0C Suspend/Resume
        self.target = 0              # +0x10
        self.lo = -0x80000000        # +0x14
        self.hi = 0x7FFFFFFE         # +0x18
        self.prev = 0                # +0x1C value before the last InternalUpdate
        self.value = 0               # +0x20
        self.f24 = 0                 # +0x24 uninitialised in the exe
        self.vel = 0.0               # +0x28 double
        self.def_target = NO_TARGET  # +0x30
        self.aim_off = 0             # +0x34 byte: Aim passes the input through
        self.accel = 0.0             # +0x38
        self.def_accel = 0.0         # +0x40
        self.maxvel = 0.0            # +0x48
        self.def_maxvel = 0.0        # +0x50
        self.friction = 0.0          # +0x58 (velocity multiplier per tick)
        self.def_friction = 0.0      # +0x60
        self.steps = 0               # +0x68
        self.stop_steps = -1         # +0x6C
        self.has_defaults = 0        # +0x70 byte (written, never read here)
        self.drift = 0               # +0x74
        self.align_target = 0        # +0x78
        self.align_armed = 0         # +0x7C byte
        self.align_n = 0             # +0x80
        self.align_i = 0             # +0x84
        self.align_acc = 0.0         # +0x88
        self.align_step = 0.0        # +0x90
        self.decay = 0               # +0x98
        self.swing_prev = 0          # +0x9C
        self.swing_vel = 0.0         # +0xA0
        self.swing_len = 0x93        # +0xA8
        self.swing_damp = 0.2        # +0xB0 (0x00599180)
        self.name = ''               # not stored by the exe (InitFudger ignores it)

    # -------------------------------------------------------------- serialisation (emu checks)
    def to_bytes(self):
        b = bytearray(FUDGER_SIZE)
        for off, k, c in _LAYOUT:
            v = getattr(self, k)
            if c == 'i':
                struct.pack_into('<I', b, off, v & 0xFFFFFFFF)
            elif c == 'B':
                b[off] = v & 0xFF
            else:
                struct.pack_into('<d', b, off, v)
        return bytes(b)

    @classmethod
    def from_bytes(cls, b, name=''):
        f = cls.__new__(cls)
        for off, k, c in _LAYOUT:
            if c == 'i':
                v = struct.unpack_from('<i', b, off)[0]
            elif c == 'B':
                v = b[off]
            else:
                v = struct.unpack_from('<d', b, off)[0]
            setattr(f, k, v)
        f.name = name
        return f

    def fields(self):
        """Comparable field tuple (doubles as bit patterns, so NaN / -0.0 compare exactly)."""
        out = []
        for _off, k, c in _LAYOUT:
            v = getattr(self, k)
            out.append(struct.pack('<d', v) if c == 'd' else (v & 0xFFFFFFFF if c == 'i' else v & 0xFF))
        return tuple(out)

    def __repr__(self):
        return '<Fudger %s fm%d %s v=%d T=%d vel=%.4g>' % (self.name, self.fudge_mode,
                                                         STATE_NAMES[self.state] if 0 <= self.state < 8
                                                         else self.state, self.value, self.target, self.vel)

    # -------------------------------------------------------------- setup
    def _norm_if_angle(self, v):
        return norm_angle(v) if self.fudge_mode in (1, 2) else v

    def init_fudger(self, name, fudge_mode):
        """Fudger::InitFudger 0x00443F40(char const *, FudgeMode): stores only the mode."""
        self.name = name
        self.fudge_mode = s32(fudge_mode)

    def set_fudger_now(self, v):
        """Fudger::SetFudgerNow 0x00443F50: state idle, now flag, target = value = v."""
        self.state = IDLE
        self.now = 1
        self.target = s32(v)
        self.value = s32(v)

    def set_lower_lim(self, v):
        """Fudger::SetLowerLim 0x00443F70."""
        self.lo = s32(v)

    def set_upper_lim(self, v):
        """Fudger::SetUpperLim 0x00443F80."""
        self.hi = s32(v)

    def suspend(self):
        """Fudger::Suspend 0x00443F90."""
        if self.state != SUSPENDED:
            self.saved_state = self.state
            self.state = SUSPENDED

    def resume(self):
        """Fudger::Resume 0x00443FB0."""
        if self.state == SUSPENDED:
            self.state = self.saved_state

    def reset(self):
        """Fudger::Reset 0x00443FC0: restore the default rates; aim at the default target (or idle
        when there is none).  now / vel / value are untouched."""
        self.maxvel = self.def_maxvel
        self.accel = self.def_accel
        self.friction = self.def_friction
        if self.def_target == NO_TARGET:
            self.state = IDLE
            return
        self.target = self.def_target
        self.state = AIM
        self.target = self._norm_if_angle(self.target)

    def set_aim_target(self, t):
        """Fudger::SetAimTarget 0x00444020."""
        self.target = s32(t)
        self.state = AIM
        self.target = self._norm_if_angle(self.target)

    def set_default_aim_rate(self, rate, steps, friction_pct, stop_steps):
        """Fudger::SetDefaultAimRate 0x00444050(rate, steps, friction%, stopSteps): negative
        steps / friction / stopSteps keep the current value.  maxvel = rate * 0.01;
        accel = maxvel / steps (fdiv), 1.0 when < 1 or NaN; also the defaults Reset restores."""
        self.has_defaults = 1
        if steps >= 0:
            self.steps = s32(steps)
        if friction_pct >= 0:
            self.friction = float(friction_pct) * 0.01
        if stop_steps >= 0:
            self.stop_steps = s32(stop_steps)
        m = float(rate) * 0.01
        self.maxvel = m
        a = fdiv(m, float(self.steps))
        self.accel = 1.0 if lt_un(a, 1.0) else a
        self.def_maxvel = m
        self.def_accel = self.accel
        self.def_friction = self.friction

    def set_aim_rate(self, rate):
        """Fudger::SetAimRate 0x004440D0: maxvel = rate * 0.01, accel = maxvel / steps (>= 1.0)."""
        m = float(rate) * 0.01
        self.maxvel = m
        a = fdiv(m, float(self.steps))
        self.accel = 1.0 if lt_un(a, 1.0) else a

    def set_drift_target(self, d):
        """Fudger::SetDriftTarget 0x00444110: state drift, value = input + d each tick."""
        self.state = DRIFT
        self.drift = s32(d)

    def setup_align(self, t):
        """Fudger::SetupAlign 0x00444130: arm AlignOverStepsGo towards t."""
        self.align_armed = 1
        self.align_target = s32(t)

    def align_over_steps_go(self, n):
        """Fudger::AlignOverStepsGo 0x00444140(n): only when armed.  d = value - align_target
        (fm 0 / 2) but MinDiffAngle(value, align_target) = align_target - value (fm 1)  BUG: the [ORIG-BUG OB-01]
        two signs differ; any other mode 0.  step = d / n (fidiv: n == 0 -> inf / NaN)."""
        if not self.align_armed:
            return
        self.align_acc = 0.0
        self.align_n = s32(n)
        self.align_armed = 0
        self.align_i = 0
        if self.fudge_mode in (0, 2):
            d = s32(self.value - self.align_target)
        elif self.fudge_mode == 1:
            d = min_diff_angle(self.value, self.align_target)
        else:
            d = 0
        self.state = ALIGN
        self.align_step = fdiv(float(d), float(self.align_n))

    def decay_to_target(self, unused, v, decel):
        """Fudger::DecayToTarget 0x004441C0(long unused, long v, long decel): state decay,
        vel = v, decay = decel (the first argument is ignored)."""
        self.state = DECAY
        self.decay = s32(decel)
        self.vel = float(s32(v))

    def set_swing_target(self, target, flag, length, damp):
        """Fudger::SetSwingTarget 0x004441E0(long, bool, int, double): state 6 + (flag != 0);
        swing_len = max(5, length) (0x00599188); swing_damp = max(0.001, damp) (0x00599190, NaN
        kept); a state change zeroes swing_vel and sets swing_prev = target."""
        old = self.state
        self.swing_prev = self.target
        new = SWING + (1 if flag else 0)
        self.target = s32(target)
        self.state = new
        self.swing_len = 5 if 5 > s32(length) else s32(length)
        self.swing_damp = 0.001 if gt(0.001, damp) else damp
        if old != new:
            self.swing_vel = 0.0
            self.swing_prev = self.target

    # -------------------------------------------------------------- per-tick modes
    def do_fudge_mode_aim(self, inp):
        """Fudger::DoFudgeModeAim 0x00444280: accelerate towards target, decelerate in time to
        stop on it (stop distance from a simulated decel run / (stop_steps + 1)), clamp speed to
        maxvel, value = round(inp + vel), vel *= friction, then lo/hi (vel 0 on a limit)."""
        inp = s32(inp)
        if self.aim_off:
            self.value = inp
            return
        fm = self.fudge_mode
        T = self.target
        if fm == 1:
            diff = min_diff_angle(inp, T)
        elif fm in (0, 2):
            diff = s32(T - inp)
        else:
            diff = 0
        vel = self.vel
        a = self.accel
        pos = gt(vel, 0.0)
        s = 0.0
        if not eq_un(vel, 0.0):
            w = vel
            n = 0
            while True:                                      # 0x00444315, at most 10000 passes
                s = s + w
                w = w + (-a if pos else a)
                if gt(w, 0.0) != pos:
                    break
                n += 1
                if n >= 10000:
                    break
        stop = fdiv(s, float(s32(self.stop_steps + 1)))      # BUG: stop_steps -1 (never set) -> /0 [ORIG-BUG OB-02]
        fin, fT = float(inp), float(T)
        snap = False
        if not gt(vel, a) and not gt(-a, vel):               # |vel| <= accel: maybe snap onto target
            x1 = (fin + vel) - a
            x2 = (fin + a) + vel
            if not gt(x1, fT) and not gt(fT, x2):
                snap = True
            elif lt_un(x2, fT) or lt_un(fT, x1):
                snap = False
            else:
                snap = True
        if snap:
            self.value = T
            self.vel = 0.0
        else:
            if inp > T:
                accel = gt(fin + stop, fT)                   # 0x0044443A
            elif not lt_un(fin + stop, fT):
                accel = False
            elif inp < T:
                accel = True
            else:
                accel = gt(fin + stop, fT)
            if accel:                                        # 0x004444EA
                acc = a if diff > 0 else -a
                v = acc + self.vel
            else:                                            # 0x00444454
                acc = a if gt(self.vel, 0.0) else -a
                v = self.vel - acc
            self.vel = v
            if gt(v, self.maxvel):
                self.vel = self.maxvel
            if gt(-self.maxvel, self.vel):
                self.vel = -self.maxvel
            self.value = rnd(fin + self.vel)
        self.vel = self.friction * self.vel                  # 0x004445A4
        self.value = self._norm_if_angle(self.value)
        if self.value <= self.lo:
            self.vel = 0.0
            self.value = self.lo
        if self.value >= self.hi:
            self.vel = 0.0
            self.value = self.hi

    def do_fudge_mode_drift(self, inp):
        """Fudger::DoFudgeModeDrift 0x00444600: value = drift + inp."""
        self.value = self._norm_if_angle(s32(self.drift + inp))

    def do_fudge_mode_align(self, inp):
        """Fudger::DoFudgeModeAlign 0x00444630 (inlined in InternalUpdate): value = inp + this
        tick's integer step of the accumulator; idle after align_n ticks."""
        a0 = ftol(self.align_acc)
        self.align_acc = self.align_step + self.align_acc
        v = s32(inp + s32(ftol(self.align_acc) - a0))
        v = self._norm_if_angle(v)
        self.align_i = s32(self.align_i + 1)
        if self.align_i >= self.align_n:
            self.state = IDLE
        self.value = v

    def do_fudge_mode_decay(self, inp):
        """Fudger::DoFudgeModeDecay 0x004446A0 (inlined): r = round(inp + vel); vel moves towards 0
        by decay; idle when vel changes sign; value = drift + r."""
        r = self._norm_if_angle(rnd(float(s32(inp)) + self.vel))
        old_pos = gt(self.vel, 0.0)
        step = s32(-self.decay) if old_pos else self.decay
        self.vel = float(step) + self.vel
        if gt(self.vel, 0.0) != old_pos:
            self.state = IDLE
        self.value = s32(self.drift + r)

    def do_fudge_mode_swing(self, inp, flag=0):
        """Fudger::DoFudgeModeSwing 0x004447B0(long, bool): a damped pendulum of length
        swing_len (the bool is unused).  th = inp in radians; if the target moved
        (d = target - swing_prev != 0): th = atan2(sin th * L + d, cos th * L); then
        dv = -sin th * 10 / L - damp * svel; value = round((dv/2 + svel + th) in angle units);
        svel += dv."""
        L = float(self.swing_len)
        d = s32(self.target - self.swing_prev)
        k = fdiv(10.0, L)
        th = float(s32(inp)) * K_ANGLE_TO_RAD
        if d != 0:
            th = x87.fpatan(x87.sin_mul(th, L) + d, x87.cos_mul(th, L))      # stays on the FPU stack
        dv = -x87.sin_mul(th, k) - self.swing_damp * self.swing_vel
        new_th = x87.add(th, dv * 0.5 + self.swing_vel)
        self.swing_vel = dv + self.swing_vel
        self.value = rnd(new_th * K_RAD_TO_ANGLE)

    def internal_update(self, inp):
        """Fudger::InternalUpdate 0x004448E0: prev = value; now flag -> value = target (once);
        else per state (jump table 0x00444B04); then clamp to [lo, hi]; returns value."""
        inp = s32(inp)
        self.prev = self.value
        if self.now:
            self.now = 0
            self.value = self.target
        else:
            st = self.state
            if st in (IDLE, SUSPENDED):
                self.value = inp
            elif st == AIM:
                self.do_fudge_mode_aim(inp)
            elif st == DRIFT:
                self.do_fudge_mode_drift(inp)
            elif st == ALIGN:
                self.do_fudge_mode_align(inp)
            elif st == DECAY:
                self.do_fudge_mode_decay(inp)
            elif st == SWING:
                self.do_fudge_mode_swing(inp, 0)
            elif st == SWING_B:
                self.do_fudge_mode_swing(inp, 1)
            # any other state (unsigned > 7): value untouched
        if self.value < self.lo:
            self.value = self.lo
        if self.value > self.hi:
            self.value = self.hi
        return self.value

    def active(self):
        """UpdateFudgers' gate: InternalUpdate runs only when state != 0 or the now flag is set."""
        return self.state != IDLE or self.now != 0

    def feed(self, inp):
        """One UpdateFudgers step for this fudger: value = inp, then InternalUpdate if active."""
        self.value = s32(inp)
        return self.internal_update(inp) if self.active() else s32(inp)


# ------------------------------------------------------------------------------------------------
# the 59 fudgers of a ScriptSprite (+0x1E0, stride 0xB8)

NUM_FUDGERS = 59
FUDGER_BASE = 0x1E0


def foff(i):
    """ScriptSprite offset of fudger i."""
    return FUDGER_BASE + FUDGER_SIZE * i


def fidx(off):
    return (off - FUDGER_BASE) // FUDGER_SIZE


R1000 = (1000, 3, 90, 0)
# (index, name, fudge mode, SetDefaultAimRate args or None, default target or None,
#  (lo, hi) or None, BallState offset fed by UpdateFudgers / role)
# From ScriptSprite::InitScriptSprite 0x00457710 (0x004578A5..0x00457E52).  None rate = never
# initialised (ctor defaults: steps 0, stop -1, friction 0, no default target).
FUDGERS = [
    (0, 'rotation', 1, R1000, None, None, 0x40),   # aim_off = 1 ([0x214]); limits meant for it go to roll
    (1, 'roll', 1, R1000, 0, (-70, 70), 0x48),     # BUG: lo/hi via ebp = 0x298 (roll), not rotation [ORIG-BUG OB-03]
    (2, 'tilt', 1, R1000, 0, (-70, 70), 0x44),
    (3, 'head rotation', 2, R1000, 0, (-80, 80), 0x54),
    (4, 'head tilt', 1, R1000, 0, (-75, 75), 0x58),
    (5, 'head cock', 1, R1000, 0, (-70, 70), 0x5C),
    (6, 'rEyelid height', 0, (5000, 3, 90, 0), 30, None, 0x70),
    (7, 'lEyelid height', 0, (5000, 3, 90, 0), 30, None, 0x74),
    (8, 'rEyelid tilt', 0, R1000, 0, None, 0x64),
    (9, 'lEyelid tilt', 0, R1000, 0, None, 0x60),  # also gets XTrans' (4000) and YTrans' init (BUG) [ORIG-BUG OB-04]
    (10, 'eyeTargetX', 0, (1000, 1, 90, 0), 0, None, 0x80),
    (11, 'eyeTargetY', 0, (1000, 1, 90, 0), 0, None, 0x84),
    (12, 'XTrans', 0, None, None, None, 'rect.x'),  # BUG: InitFudger/SetDefaultAimRate hit 0x858 [ORIG-BUG OB-04]
    (13, 'YTrans', 0, None, None, None, 'rect.y'),
    (14, 'sizeDiff14', 0, R1000, 0, None, 0x08),
    (15, 'sizeDiff15', 0, R1000, 0, None, 0x0C),
    (16, 'sizeDiff16', 0, R1000, 0, None, 0x10),
    (17, 'sizeDiff17', 0, R1000, 0, None, '0x3C-Linez[0x11900]'),
    (18, 'sizeDiff18', 0, R1000, 0, None, '0x14-Linez[0x118FC]'),
    (19, 'sizeDiff19', 0, R1000, 0, None, 0x6C),
    (20, 'sizeDiff20', 0, R1000, 0, None, 0x68),
] + [(i, '', 0, None, None, None, None) for i in range(21, 30)] + [
    (30, 'Body Extend', 0, R1000, 0, None, None),
    (31, 'Front Leg Extend', 0, R1000, 0, None, 0x1C),
    (32, 'hind Leg Extend', 0, R1000, 0, None, None),      # +0x20 is never fed
    (33, 'Face Extend', 0, R1000, 0, None, None),
    (34, 'Head Enlarge', 0, R1000, 0, None, None),
    (35, 'Head Enlarge Balance', 0, R1000, 0, None, None),
    (36, 'Ear Extend', 0, R1000, 0, None, None),
    (37, 'Foot Enlarge', 0, R1000, 0, None, None),
    (38, 'Foot Enlarge Balance', 0, R1000, 0, None, None),
    (39, 'PreRotation', 1, R1000, 0, None, 0xA4),
    (40, 'PreRoll', 1, R1000, 0, None, 0xAC),
    (41, 'PreTilt', 1, R1000, 0, None, 0xA8),
] + [(i, 'addBallz%d' % i, 0, R1000, 0, None, 'morph%d' % (i - 42) if i > 42 else None)
     for i in range(42, 58)] + [
    (58, 'Morph', 0, None, None, None, 'self'),    # InitFudger only; input = own value, output dropped
]
assert len(FUDGERS) == NUM_FUDGERS and all(e[0] == i for i, e in enumerate(FUDGERS))

F_ROTATION, F_ROLL, F_TILT, F_HEAD_ROT, F_HEAD_TILT, F_HEAD_COCK = 0, 1, 2, 3, 4, 5
F_REYELID_H, F_LEYELID_H, F_REYELID_T, F_LEYELID_T, F_EYE_X, F_EYE_Y = 6, 7, 8, 9, 10, 11
F_XTRANS, F_YTRANS, F_BALL_SCALE, F_PET_SCALE, F_FRONT_LEG, F_MORPH = 12, 13, 17, 18, 31, 58


def init_script_sprite_fudgers(fudgers):
    """The fudger part of ScriptSprite::InitScriptSprite 0x00457710 (0x004578A5..0x00457E52),
    in the exe's call order (no rand()).  Ends with Reset on all 59 (0x00457E44)."""
    F = fudgers

    def ini(i, name, fm, rate):
        F[i].init_fudger(name, fm)
        if rate is not None:
            F[i].set_default_aim_rate(*rate)
    for i in (0, 1, 2, 39, 40, 41, 3, 4, 5, 6, 7, 8, 9, 10, 11):
        e = FUDGERS[i]
        ini(i, e[1], e[2], e[3])
        if i == 0:
            F[0].aim_off = 1                                  # [0x214] = 1
        elif e[4] is not None:
            F[i].def_target = e[4]
    ini(9, 'XTrans', 0, (4000, 3, 90, 0))                     # BUG: edi still = 0x858 (lEyelid tilt) [ORIG-BUG OB-04]
    ini(9, 'YTrans', 0, (1000, 3, 90, 0))
    F[9].def_target = 0
    F[9].name = 'lEyelid tilt'
    for i in (31, 30, 32, 33, 34, 35, 36, 37, 38):
        e = FUDGERS[i]
        ini(i, e[1], e[2], e[3])
        F[i].def_target = 0
    F[58].init_fudger('Morph', 0)
    for i, lo, hi in ((1, -70, 70), (2, -70, 70), (3, -80, 80), (4, -75, 75), (5, -70, 70)):
        F[i].set_lower_lim(lo)
        F[i].set_upper_lim(hi)
    for k in range(14, 21):
        ini(k, 'sizeDiff%d' % k, 0, R1000)
        F[k].def_target = 0
    for k in range(42, 58):
        ini(k, 'addBallz%d' % k, 0, R1000)
        F[k].def_target = 0
        F[k].value = 0
        if F[k].state != IDLE or F[k].now:                    # never true here
            F[k].internal_update(0)
    for f in F:
        f.reset()
    for i, e in enumerate(FUDGERS):
        if not F[i].name:
            F[i].name = e[1] or 'fudger%d' % i


def reset_params(fudgers):
    """The fudger part of ScriptSprite::ResetParams 0x00459900 (vslot 0x88): SetEyesTarget(null)
    (= eyeTargetX / Y SetAimTarget(0)) then Reset on all 59."""
    fudgers[F_EYE_X].set_aim_target(0)
    fudgers[F_EYE_Y].set_aim_target(0)
    for f in fudgers:
        f.reset()


def make_fudgers(kind='script', pet=None):
    """The 59 fudgers as a sprite has them after its ctor + init.
    kind 'script': ScriptSprite ctor 0x004566F0 + InitScriptSprite 0x00457710 + ResetParams.
    kind 'pet': then PetSprite::InitPetSprite 0x0054CF90's fudger calls, in order:
      SetFudgerNow(sizeDiff18, pet['pet_scale'])  0x0054D2A7  (bs+0x14 at that time)
      SetFudgerNow(sizeDiff17, pet['ball_scale']) 0x0054D2B9  (bs+0x3C)
      roll / tilt SetDefaultAimRate(2000, 2, 90, 4); head rotation / head tilt (2000, 2, 90, 0)
      addBallz43 SetFudgerNow(100)                0x0054D426
      UpdateLinezFileStuff 0x0051AA30 (vslot 0x8EC): sizeDiff18 / sizeDiff17 SetFudgerNow(-growth)
        (growth = ftol(2 * (juvenile age - age)) while young, else 0)
      head rotation lo/hi = LNZ [Head Rotation Limits], head tilt lo/hi = [Head Tilt Limits]
      LoadScripts (0x0054D662): ResetParams again, so addBallz43's 100 is gone before the first
      frame: add group 1 stays out (seen in the running game)
    pet keys (all optional): pet_scale, ball_scale, growth, head_rot_limits, head_tilt_limits."""
    F = [Fudger() for _ in range(NUM_FUDGERS)]
    init_script_sprite_fudgers(F)
    reset_params(F)
    if kind == 'pet':
        p = dict(pet or {})
        F[F_PET_SCALE].set_fudger_now(p.get('pet_scale', 0))
        F[F_BALL_SCALE].set_fudger_now(p.get('ball_scale', 0))
        F[F_ROLL].set_default_aim_rate(2000, 2, 90, 4)
        F[F_TILT].set_default_aim_rate(2000, 2, 90, 4)
        F[F_HEAD_ROT].set_default_aim_rate(2000, 2, 90, 0)
        F[F_HEAD_TILT].set_default_aim_rate(2000, 2, 90, 0)
        F[43].set_fudger_now(100)
        F[43].reset()                       # LoadScripts' ResetParams (0x0054D667) comes after it
        g = p.get('growth', 0)
        F[F_PET_SCALE].set_fudger_now(-g)
        F[F_BALL_SCALE].set_fudger_now(-g)
        if 'head_rot_limits' in p:
            F[F_HEAD_ROT].set_lower_lim(p['head_rot_limits'][0])
            F[F_HEAD_ROT].set_upper_lim(p['head_rot_limits'][1])
        if 'head_tilt_limits' in p:
            F[F_HEAD_TILT].set_lower_lim(p['head_tilt_limits'][0])
            F[F_HEAD_TILT].set_upper_lim(p['head_tilt_limits'][1])
        reset_params(F)
    elif kind != 'script':
        raise ValueError(kind)
    return F


def update_requested_fudger_list(t):
    """ScriptSprite::UpdateRequestedFudgerList 0x0045BF40(FudgerType): the fudger indices a
    fudger verb acts on ([0x2C48], 59 pointers, cleared first).  t < 59: [t] (PORT: a negative
    t writes before the array in the exe; here: nothing); 59 eyelid heights; 60 eyelid tilts;
    61 eye sizes (sizeDiff19/20); 72 all; 62..71 and > 72: none (byte table 0x0045C020)."""
    t = s32(t)
    if t < 59:
        return [t] if t >= 0 else []
    return {59: [6, 7], 60: [8, 9], 61: [19, 20], 72: list(range(59))}.get(t, [])


# ------------------------------------------------------------------------------------------------
# BallState access and UpdateFudgers

BS_FIELDS = {  # BallState offset -> (ballz_pose.ball_state key, index or None)
    0x08: ('scale_xyz', 0), 0x0C: ('scale_xyz', 1), 0x10: ('scale_xyz', 2), 0x14: ('pet_scale', None),
    0x1C: ('leg', 0), 0x3C: ('ball_scale', None), 0x40: ('rot', None), 0x44: ('tilt', None),
    0x48: ('roll', None), 0x54: ('head', 0), 0x58: ('head', 1), 0x5C: ('head', 2),
    0x60: ('lid_tilt', 0), 0x64: ('lid_tilt', 1),          # +0x60 lEyelid tilt, +0x64 rEyelid tilt
    0x68: ('eye_size', 1), 0x6C: ('eye_size', 0), 0x70: ('lids', 0), 0x74: ('lids', 1),
    0x80: ('eye_target', 0), 0x84: ('eye_target', 1),
    0xA4: ('pre', 0), 0xA8: ('pre', 1), 0xAC: ('pre', 2),
}


class _BS:
    def __init__(self, bs):
        self.bs = bs
        self.by_off = any(isinstance(k, int) for k in bs.keys()) or not bs
        if not self.by_off:
            bs.setdefault('lid_tilt', [0, 0])
            bs.setdefault('eye_target', [0, 0])

    def get(self, off):
        if self.by_off:
            return s32(self.bs.get(off, 0))
        k, i = BS_FIELDS[off]
        return s32(self.bs[k] if i is None else self.bs[k][i])

    def set(self, off, v):
        if self.by_off:
            self.bs[off] = v
            return
        k, i = BS_FIELDS[off]
        if i is None:
            self.bs[k] = v
        else:
            self.bs[k][i] = v


def update_fudgers(sprite_fields, fudgers, ballstate):
    """ScriptSprite::UpdateFudgers 0x00460A60 (vslot 0x124, no PetSprite override; called at frame
    end 0x00460262 after trackSprite / UpdateSwing / layers, before heading [0x32DC] is computed).
    Every step: f.value = input; out = InternalUpdate(input) if state != 0 or now else input.
    sprite_fields (dict): 'mode' = [0x2D5C] (InitScriptSprite mode: 0 pet, 2 ToySprite3D),
      'linez_118fc' / 'linez_11900' = Linez default scales ([[[+0x3080]+0xC]+0x184]+0x118FC/+0x11900),
      'morph' = 15 ints XBallz[+0x98C + 4k] (morph group 1 + k, -1 = none).
    Mutates ballstate; returns the XBallz::MorphAddedBallz 0x00429D20 calls [(group, v, 0)]."""
    F = fudgers
    bs = _BS(ballstate)
    mode = sprite_fields.get('mode', 0)

    def through(i, off):
        bs.set(off, F[i].feed(bs.get(off)))
    through(F_ROTATION, 0x40)
    through(F_ROLL, 0x48)
    through(F_TILT, 0x44)
    L1 = s32(sprite_fields.get('linez_11900', 0))
    bs.set(0x3C, s32(F[F_BALL_SCALE].feed(s32(bs.get(0x3C) - L1)) + L1))
    L0 = s32(sprite_fields.get('linez_118fc', 0))
    bs.set(0x14, s32(F[F_PET_SCALE].feed(s32(bs.get(0x14) - L0)) + L0))
    if mode == 2:
        through(39, 0xA4)
        through(40, 0xAC)
        through(41, 0xA8)
    if mode in (0, 2):
        through(14, 0x08)
        through(15, 0x0C)
        through(16, 0x10)
    calls = []
    if mode == 0:
        for i, off in ((3, 0x54), (4, 0x58), (5, 0x5C), (9, 0x60), (8, 0x64), (7, 0x74), (6, 0x70),
                       (10, 0x80), (11, 0x84), (31, 0x1C)):
            through(i, off)
        F[F_MORPH].feed(F[F_MORPH].value)                      # output discarded
        through(19, 0x6C)
        through(20, 0x68)
        morph = sprite_fields.get('morph') or [-1] * 15
        for k in range(15):
            f = F[43 + k]
            m = s32(morph[k])
            if m == f.target or m == -1:
                continue
            calls.append((1 + k, f.feed(m), 0))
    return calls


def move_rect_offsets(fudgers):
    """Frame end 0x00460346 (after ProcessAlignRequest): YTrans then XTrans are fed 0;
    rect top/bottom += dy, left/right += dx.  Returns (dx, dy)."""
    dy = fudgers[F_YTRANS].feed(0)
    dx = fudgers[F_XTRANS].feed(0)
    return dx, dy


# ------------------------------------------------------------------------------------------------
# the sprite-side callers (ScriptSprite / CharacterSprite), on a small context object


class FudgerSprite:
    """The ScriptSprite fields the fudger callers use.  Geometry the port computes elsewhere is
    supplied by callables: neck_offset() / belly_offset() -> (x, y) = XBallz::GetBallOffset of
    Linez[0x87C] / Linez[0x898] on the next ball state; sprite_point(s) -> (x, y) = s's
    GetDrawPoint (vslot 0x34); sprite_side(s) -> 1 GetIsBehind / -1 GetIsBefore / 0."""

    def __init__(self, fudgers=None, kind='pet', ballstate=None, rng=None, **kw):
        self.fudgers = fudgers if fudgers is not None else make_fudgers(kind)
        self.bs = ballstate if ballstate is not None else {}
        self.rng = rng
        self.mode_2d5c = 0
        self.acuteness = 0x18            # [0x303C] head-track acuteness
        self.acuteness_default = 0x18    # [0x3040]
        self.eyes_only = 0               # [0x3034]
        self.head_track_mode = 0         # [0x3044]
        self.reverse = 0                 # [0x3048]
        self.look_state = 0              # [0x3240] 1 head/eyes target, 2 user
        self.f3230 = 0                   # [0x3230]
        self.tracked = None              # [0x3384]
        self.heading = 0                 # [0x32DC]
        self.swing_flag_roll = 0         # [0x2D38]
        self.swing_flag_tilt = 0         # [0x2D39]
        self.swing_auto_len = 0          # [0x2D3A] (PetSprite ctor 0x0054C0DC sets 1)
        self.swing_len = 0x93            # [0x2D3C]
        self.swing_damp = 0.2            # [0x2D40] (0x00599580)
        self.align_kind = 0              # [0x2DC8]
        self.align_setup = 0             # [0x2DC5]
        self.draw_rect = (0, 0, 0, 0)    # vslot 0x28 GetDrawRect (left, top, right, bottom)
        self.xballz_9a1c = 6             # XBallz+0x9A1C: round(1 / sin(7 * 2pi / 256)) (ctor 0x0042910B); UpdateSwing's tilt divisor
        self.neck_offset = lambda: (0, 0)
        self.belly_offset = lambda: (0, 0)
        self.sprite_point = lambda s: (0, 0)
        self.sprite_side = lambda s: 0
        self.log = []
        for k, v in kw.items():
            setattr(self, k, v)

    def F(self, i):
        return self.fudgers[i]

    # ---------------------------------------------------------- ScriptSprite
    def reset_head_eyes(self):
        """ScriptSprite::ResetHeadEyes 0x004592C0."""
        self.acuteness = self.acuteness_default
        self.look_state = 1
        self.f3230 = 0
        self.eyes_only = 0
        self.set_eyes_target(None)

    def reset_eyes(self):
        """ScriptSprite::ResetEyes 0x004592F0."""
        self.look_state = 1
        self.f3230 = 0

    def set_eyes_target(self, pt):
        """ScriptSprite::SetEyesTarget 0x0045B740 (vslot 0xC8): null -> eye X / Y aim 0; else
        d = neck ball offset - pt (negated when [0x3048]), eye X / Y aim d / -10 (truncated);
        [0x3240] = 1."""
        F = self.fudgers
        if pt is None:
            F[F_EYE_X].set_aim_target(0)
            F[F_EYE_Y].set_aim_target(0)
        else:
            ox, oy = self.neck_offset()
            fx, fy = s32(ox - pt[0]), s32(oy - pt[1])
            if self.reverse:
                fx, fy = s32(-fx), s32(-fy)
            F[F_EYE_X].set_aim_target(tdiv(fx, -10))
            F[F_EYE_Y].set_aim_target(tdiv(fy, -10))
        self.look_state = 1

    def set_head_target(self, pt, side=0):
        """ScriptSprite::SetHeadTarget 0x0045B850 (vslot 0xC4).  null: head rotation / tilt and
        eye X / Y aim 0.  Else fx, fy = float32(neck offset - pt) (x -1 when [0x3048]); eyes as
        SetEyesTarget; fx == fy == 0 -> rot = tilt = 0 (no heading term); else th = atan2(fy, fx),
        e = 6 * (ftol(hypot) / acuteness) clamped +-64, rot = ftol(cos th e), tilt = ftol(sin th e);
        mode 1: side < 0 -> N(0x80 - heading - rot), side > 0 -> N(rot - heading), side 0 picks
        by |heading| > 0x40; other modes rot -= heading.  Mode 0 only: beyond +-130 pull back to
        hi / lo when the limit is behind.  head rotation aim N(rot), head tilt aim tilt."""
        F = self.fudgers
        lo, hi = F[F_HEAD_ROT].lo, F[F_HEAD_ROT].hi
        if pt is None:
            for i in (F_HEAD_ROT, F_HEAD_TILT, F_EYE_X, F_EYE_Y):
                F[i].set_aim_target(0)
            self.look_state = 1
            return
        ox, oy = self.neck_offset()
        fx = struct.unpack('<f', struct.pack('<f', float(s32(ox - pt[0]))))[0]
        fy = struct.unpack('<f', struct.pack('<f', float(s32(oy - pt[1]))))[0]
        if self.reverse:
            fx, fy = -fx, -fy
        F[F_EYE_X].set_aim_target(tdiv(ftol(fx), -10))
        F[F_EYE_Y].set_aim_target(tdiv(ftol(fy), -10))
        self.look_state = 1
        h = self.heading
        if eq_un(fx, 0.0) and eq_un(fy, 0.0):
            rot = tilt = 0
        else:
            th = x87.fpatan(fy, fx)
            dist = ftol(math.sqrt(fy * fy + fx * fx))
            e = s32(tdiv(dist, self.acuteness) * 6)      # BUG: acuteness 0 -> #DE in the exe [ORIG-BUG OB-05]
            e = 64 if e > 64 else (-64 if e < -64 else e)
            rot = ftol(x87.cos_mul(th, float(e)))
            tilt = ftol(x87.sin_mul(th, float(e)))
            if self.head_track_mode == 1:
                if side < 0 or (side == 0 and abs(h) > 0x40):
                    rot = norm_angle(0x80 - h - rot)
                else:
                    rot = norm_angle(rot - h)
            else:
                rot = s32(rot - h)
        if self.head_track_mode == 0:
            if rot > hi:
                if rot > 0x82 and norm_angle(hi - h) < -0x40:
                    rot = hi
            elif rot < hi and rot < -0x82 and norm_angle(lo - h) > 0x40:
                rot = lo
        F[F_HEAD_ROT].set_aim_target(norm_angle(rot))
        F[F_HEAD_TILT].set_aim_target(tilt)

    def set_target_location(self, pt):
        """ScriptSprite::SetTargetLocation 0x0045B610 (vslot 0x?): d = belly ball offset - pt;
        both 0 -> nothing; rotation aim N(round(atan2(dy, dx) * 256 / 2pi) + 0x40)
        (rotation has aim_off = 1 from init, so this only shows once enableFudgeAim ran)."""
        ox, oy = self.belly_offset()
        dx, dy = s32(ox - pt[0]), s32(oy - pt[1])
        if dx == 0 and dy == 0:
            return
        a = fdiv(x87.mul(x87.fpatan(float(dy), float(dx)), 256.0), TWO_PI)
        self.fudgers[F_ROTATION].set_aim_target(norm_angle(s32(rnd(a) + 0x40)))

    def set_head_tracking(self, on, sprite, mode, rate, eyes_only):
        """ScriptSprite::SetHeadTracking 0x0045C5C0 (vslot 0xDC)."""
        F = self.fudgers
        self.acuteness = self.acuteness_default
        self.look_state = 1
        self.f3230 = 0
        self.eyes_only = 0
        self.set_eyes_target(None)
        self.eyes_only = eyes_only
        self.acuteness = self.acuteness_default
        self.reverse = 0
        if sprite is not None and on:
            F[F_HEAD_ROT].set_aim_rate(rate)
            F[F_HEAD_TILT].set_aim_rate(rate)
            self.head_track_mode = mode
            self.tracked = sprite
            F[F_HEAD_COCK].set_aim_target(0)
        else:
            self.set_head_target(None, 0)
            F[F_HEAD_ROT].reset()
            F[F_HEAD_TILT].reset()
            self.tracked = None
            F[F_HEAD_COCK].set_aim_target(0)

    def set_xyz_rotation(self, x, y, z, now):
        """ScriptSprite::SetXYZRotation 0x0045A0E0: tilt = x, rotation = y, roll = z, each only
        when in [-128, 128]; now -> SetFudgerNow, else aim_off = 0 + SetAimTarget."""
        for i, v in ((F_TILT, x), (F_ROTATION, y), (F_ROLL, z)):
            if -128 <= v <= 128:
                if now:
                    self.fudgers[i].set_fudger_now(v)
                else:
                    self.fudgers[i].aim_off = 0
                    self.fudgers[i].set_aim_target(v)

    def track_sprite(self, sprite):
        """Frame end, tracked sprite [0x3384]: GetDrawPoint; eyes only -> SetEyesTarget;
        else side = GetIsBehind -> 1, GetIsBefore -> -1, SetHeadTarget(pt, side)."""
        pt = self.sprite_point(sprite)
        if self.eyes_only:
            self.set_eyes_target(pt)
        else:
            self.set_head_target(pt, self.sprite_side(sprite))

    def update_swing(self, sprite):
        """ScriptSprite::UpdateSwing 0x0045D660 (vslot 0x128): (x, y) = swing sprite's draw point;
        [0x2D3A] -> swing_len = max(swing_len, draw height / 2); roll swing target -x,
        tilt swing target -(y / XBallz[0x9A1C])."""
        x, y = self.sprite_point(sprite)
        if self.swing_auto_len:
            l, t, r, b = self.draw_rect
            h2 = tdiv(s32(b - t), 2)
            if not self.swing_len > h2:
                self.swing_len = h2
        self.fudgers[F_ROLL].set_swing_target(s32(-x), self.swing_flag_roll, self.swing_len, self.swing_damp)
        self.fudgers[F_TILT].set_swing_target(s32(-tdiv(y, self.xballz_9a1c)), self.swing_flag_tilt,
                                              self.swing_len, self.swing_damp)

    def enable_swing(self, sprite):
        """enableSwing verb 0x0045EFC1: link the swing sprite; [0x2D3A] -> swing_len = draw height / 2."""
        if self.swing_auto_len:
            l, t, r, b = self.draw_rect
            self.swing_len = tdiv(s32(b - t), 2)

    def initialize_align_request(self, n):
        """ScriptSprite::InitializeAlignRequest 0x0045C320, fudger part: n = frames to the next
        actionStart / actionDone / alignStop (counted by the VM); n > 0 -> AlignOverStepsGo(n) on
        all 59 (only armed ones act)."""
        if n > 0:
            for f in self.fudgers:
                f.align_over_steps_go(n)

    def initialize_throw_request(self, n, vx, vy, decel):
        """ScriptSprite::InitializeThrowRequest 0x0045C030, fudger part.  n < 1: Reset tilt and
        roll and return (0x0045C104..0x0045C122); else SetupAlign(0) + AlignOverStepsGo(n) on both,
        XTrans drift 0, YTrans drift 20, then DecayToTarget(0, vx / vy, [0x3038]).  vx / vy:
        tools/alignreq.py throw_velocity."""
        F = self.fudgers
        if n < 1:
            F[F_TILT].reset()
            F[F_ROLL].reset()
            return
        for i in (F_TILT, F_ROLL):
            F[i].setup_align(0)
            F[i].align_over_steps_go(n)
        F[F_XTRANS].set_drift_target(0)
        F[F_YTRANS].set_drift_target(20)
        F[F_XTRANS].decay_to_target(0, vx, decel)
        F[F_YTRANS].decay_to_target(0, vy, decel)

    # ---------------------------------------------------------- CharacterSprite (pets)
    def reset_eyelids(self):
        """CharacterSprite::ResetEyelids 0x005304D0: Reset the 4 lid fudgers; heights aim 20, tilts 0."""
        F = self.fudgers
        for i in (F_REYELID_H, F_LEYELID_H, F_REYELID_T, F_LEYELID_T):
            F[i].reset()
        F[F_LEYELID_H].set_aim_target(20)
        F[F_REYELID_H].set_aim_target(20)
        F[F_LEYELID_T].set_aim_target(0)
        F[F_REYELID_T].set_aim_target(0)

    def look_at_random_point(self, rect):
        """CharacterSprite::LookAtRandomPoint 0x00530540: SetHeadTracking(0, null, 0, 2500, 0);
        rect = vslot 0x32C (left, top, right, bottom); 2 rand(): x = left + (rand() >> 2) %
        (right - left or 1), y likewise; SetHeadTarget(pt, 0)."""
        self.set_head_tracking(0, None, 0, 2500, 0)
        l, t, r, b = rect
        w = s32(r - l) or 1
        x = s32(l + _cmod(self.rng.rand() >> 2, w))
        h = s32(b - t) or 1
        y = s32(t + _cmod(self.rng.rand() >> 2, h))
        self.set_head_target((x, y), 0)

    def look_at_user(self):
        """CharacterSprite::LookAtUser 0x00530630: SetHeadTracking(0, null, 0, 2500, 0); head
        rotation aim -bs.rot; head tilt / cock aim 0; [0x3240] = 2, [0x3230] = 0."""
        self.set_head_tracking(0, None, 0, 2500, 0)
        F = self.fudgers
        F[F_HEAD_ROT].set_aim_target(s32(-_BS(self.bs).get(0x40)))
        F[F_HEAD_TILT].set_aim_target(0)
        F[F_HEAD_COCK].set_aim_target(0)
        self.look_state = 2
        self.f3230 = 0

    def look_forward(self):
        """CharacterSprite::LookForward 0x00530690: SetHeadTracking(0, null, 0, 2500, 0); head
        rotation / tilt / cock aim 0."""
        self.set_head_tracking(0, None, 0, 2500, 0)
        for i in (F_HEAD_ROT, F_HEAD_TILT, F_HEAD_COCK):
            self.fudgers[i].set_aim_target(0)

    def eyes(self, preset):
        """CharacterSprite::Eyes* 0x005306E0..0x00530820 (the base EyesNormal; breeds override
        it, see eyes_normal_breed): lid heights (left, right) then tilts (left, right)."""
        h, t = EYE_PRESETS[preset]
        F = self.fudgers
        F[F_LEYELID_H].set_aim_target(h)
        F[F_REYELID_H].set_aim_target(h)
        if t is not None:
            F[F_LEYELID_T].set_aim_target(t)
            F[F_REYELID_T].set_aim_target(t)

    def eyes_normal_breed(self):
        """Breed override of EyesNormal (vslot 0x3BC; e.g. Calico.cat 0x100013C0; every breed
        but Siamese / Chihuahua / Scottie): 4 rand2 draws, lEyelid height, rEyelid height,
        lEyelid tilt, rEyelid tilt = rand2(20, 50), rand2(20, 50), rand2(5, 25), rand2(5, 25)."""
        F = self.fudgers
        F[F_LEYELID_H].set_aim_target(rand2(self.rng, 20, 50))
        F[F_REYELID_H].set_aim_target(rand2(self.rng, 20, 50))
        F[F_LEYELID_T].set_aim_target(rand2(self.rng, 5, 25))
        F[F_REYELID_T].set_aim_target(rand2(self.rng, 5, 25))


EYE_PRESETS = {  # CharacterSprite 0x005306E0.. : (lid height, lid tilt or None)
    'normal': (20, 10), 'closed': (100, None), 'wide_open': (0, None), 'sad': (30, 40),
    'mean': (30, -40), 'pleased': (65, 20), 'tired': (70, 10),
}


def _cmod(a, b):
    """C % (idiv remainder: sign of the dividend)."""
    r = abs(a) % abs(b)
    return -r if a < 0 else r


# ------------------------------------------------------------------------------------------------
# SCP verb events (tools/scriptvm.py) -> Fudger calls

_LIST_VERBS = {  # verb -> (handler VA, method) applied to every fudger in UpdateRequestedFudgerList(f)
    'setFudgerTarget': (0x0045EA83, lambda f, a: f.set_aim_target(a[0])),
    'setFudgerNow': (0x0045EB0B, lambda f, a: f.set_fudger_now(a[0])),
    'setFudgerDrift': (0x0045EB93, lambda f, a: f.set_drift_target(a[0])),
    'setFudgerRate': (0x0045EC1B, lambda f, a: f.set_aim_rate(a[0])),
    'stopFudging': (0x0045ECA3, lambda f, a: setattr(f, 'state', IDLE)),     # now flag untouched
    'resetFudger': (0x0045ECF6, lambda f, a: f.reset()),
    'suspendFudging': (0x0045ED49, lambda f, a: f.suspend()),
    'resumeFudging': (0x0045ED9C, lambda f, a: f.resume()),
    'disableFudgeAim': (0x0045EDEF, lambda f, a: setattr(f, 'aim_off', 1)),
    'enableFudgeAim': (0x0045EE41, lambda f, a: setattr(f, 'aim_off', 0)),
    'setFudgeAimDefaults': (0x0045EE93, lambda f, a: f.set_default_aim_rate(*a[:4])),
    'alignFudgeBallToPtSetup': (0x0045F801, lambda f, a: f.setup_align(a[0])),
}


def apply_verb(fudgers, verb, args, ctx=None):
    """Apply one tools/scriptvm.py event (verb, *args) to the fudgers.  Fudger verbs take the
    FudgerType first (UpdateRequestedFudgerList).  The look / track / swing / align events need a
    FudgerSprite ctx (its .fudgers should be `fudgers`).  Returns True when handled."""
    args = list(args)
    if verb in _LIST_VERBS:
        _va, fn = _LIST_VERBS[verb]
        if verb == 'alignFudgeBallToPtSetup' and ctx is not None:
            ctx.align_kind = -12                               # [0x2DC8]
            ctx.align_setup = 1                                # [0x2DC5]
        for i in update_requested_fudger_list(args[0]):
            fn(fudgers[i], args[1:])
        return True
    if verb == 'fudgers.resetAll':                             # ResetParams' Reset loop
        for f in fudgers:
            f.reset()
        return True
    if verb == 'fudger.reset':                                 # PetSprite::ResetStack 0x0051C900
        fudgers[fidx(args[0])].reset()
        return True
    if verb == 'fudger.setAimTarget':                          # lookAtUser upkeep (head rotation)
        fudgers[fidx(args[0])].set_aim_target(args[1])
        return True
    if ctx is None:
        return False
    if verb == 'setEyesTarget':
        ctx.set_eyes_target(args[0])
    elif verb == 'resetHeadEyes':
        ctx.reset_head_eyes()
    elif verb == 'resetEyes':
        ctx.reset_eyes()
    elif verb in ('lookAtLocation', 'lookAtRandomPt'):         # 0x0045F14D.. : SetHeadTarget(pt, 0)
        ctx.set_head_target((args[0], args[1]), 0)
        ctx.tracked = None
    elif verb in ('lookAtLocationEyes', 'lookAtRandomPtEyes'):
        ctx.set_eyes_target((args[0], args[1]))
        ctx.tracked = None
    elif verb in ('lookAtSprite', 'lookAtSpriteEyes'):
        ctx.tracked = args[0]
        ctx.eyes_only = int(verb == 'lookAtSpriteEyes')
    elif verb == 'lookAtUser':                                 # 0x0045F2C6
        F = ctx.fudgers
        F[F_HEAD_ROT].set_aim_target(s32(-_BS(ctx.bs).get(0x40)))
        F[F_HEAD_TILT].set_aim_target(0)
        ctx.tracked = None
        ctx.look_state = 2
    elif verb == 'lookFoward':
        ctx.set_head_target(None, 0)
        ctx.tracked = None
    elif verb == 'lookFowardEyes':
        ctx.set_eyes_target(None)
        ctx.tracked = None
    elif verb == 'trackSprite':
        ctx.eyes_only = int(args[1] == 'eyes')
        ctx.track_sprite(args[0])
    elif verb == 'updateSwing':
        ctx.update_swing(args[0])
    elif verb == 'enableSwing':
        ctx.enable_swing(args[0])
    elif verb == 'disableSwing':
        pass                                                   # unlinks only; the swing state stays
    elif verb == 'initializeAlignRequest':
        # args: the VM's align_args; the frame count n must be supplied by the caller as
        # ctx.align_frames (PORT: the VM does not count it yet).
        ctx.initialize_align_request(getattr(ctx, 'align_frames', 0))
    else:
        return False
    return True


# ------------------------------------------------------------------------------------------------
# self-test


class _Rand:
    def __init__(self, seed=1):
        from goalmanager import MsvcRand
        self.r = MsvcRand(seed)

    def rand(self):
        return self.r.rand()

    @property
    def draws(self):
        return self.r.draws


def _scenarios():
    """(name, setup ops, per-tick input rule, ticks).  Ops are (method, args) on one Fudger; the
    same lists drive the Unicorn cross-check."""
    return [
        ('aim head rotation fm2 (pet 2000,2,90,0) 0 -> 60', 3,
         [('set_default_aim_rate', (2000, 2, 90, 0)), ('set_lower_lim', (-80,)), ('set_upper_lim', (80,)),
          ('set_aim_target', (60,))], 'feedback', 14),
        ('aim PreRotation fm1 (1000,3,90,0) wrap 120 -> -120', 39,
         [('set_default_aim_rate', (1000, 3, 90, 0)), ('set_fudger_now', (120,)), ('set_aim_target', (-120,))],
         'feedback', 14),
        ('aim eyelid fm0 (5000,3,90,0) 30 -> 100 then rate 1500', 6,
         [('set_default_aim_rate', (5000, 3, 90, 0)), ('set_fudger_now', (30,)), ('set_aim_target', (100,)),
          ('set_aim_rate', (1500,))], 'feedback', 10),
        ('aim uninitialised (stop_steps -1: /0)', 12,
         [('set_aim_target', (25,))], 'feedback', 4),
        ('drift fm0 +5', 14, [('set_drift_target', (5,))], 'feedback', 5),
        ('decay XTrans 30, decel 4 (input 0)', 12,
         [('set_drift_target', (0,)), ('decay_to_target', (0, 30, 4))], 'zero', 10),
        ('swing roll len 40 damp 0.2, target moves -8/tick x4', 1,
         [('set_swing_target', (0, 0, 40, 0.2))],
         ('feedback', {t: [('set_swing_target', (-8 * min(t + 1, 4), 0, 40, 0.2))] for t in range(14)}), 14),
        ('swingB tilt len 5 damp 0.001, target jumps 20 once', 2,
         [('set_swing_target', (0, 1, 3, 0.0))],
         ('feedback', {t: [('set_swing_target', (20 if t else 0, 1, 3, 0.0))] for t in range(10)}), 10),
        ('head tilt aim 30, suspend t2, resume t4, reset t6, lo -5', 4,
         [('set_aim_target', (30,))],
         ('feedback', {2: [('suspend', ())], 4: [('resume', ())], 6: [('reset', ()), ('set_lower_lim', (-5,))]}), 10),
        ('align tilt fm1 40 -> 0 over 5', 2,
         [('set_fudger_now', (40,)), ('setup_align', (0,)), ('align_over_steps_go', (5,))], 'feedback', 7),
        ('align fm0 sizeDiff 10 -> 0 over 3', 14,
         [('set_fudger_now', (10,)), ('setup_align', (0,)), ('align_over_steps_go', (3,))], 'feedback', 5),
    ]


def _run_scenario(ops, rule, ticks, f=None):
    f = f or Fudger()
    trace = []
    for name, a in ops:
        if name == 'set_fudger_now':
            f.set_fudger_now(*a)
            f.internal_update(f.value)            # consume the now flag (as UpdateFudgers would)
        else:
            getattr(f, name)(*a)
        trace.append((f.fields(), repr(f)))
    out = []
    v = f.value
    rule, per_tick = rule if isinstance(rule, tuple) else (rule, {})
    for t in range(ticks):
        for name, a in per_tick.get(t, ()):
            getattr(f, name)(*a)
            trace.append((f.fields(), repr(f)))
        inp = v if rule == 'feedback' else 0
        v = f.internal_update(inp)
        out.append((v, f.vel, STATE_NAMES[f.state] if 0 <= f.state < 8 else f.state))
        trace.append((f.fields(), repr(f)))
    return out, trace


def selftest(quiet=False):
    say = (lambda *a: None) if quiet else print
    ok = True
    for name, fi, ops, rule, ticks in _scenarios():
        F = make_fudgers('pet')
        f = F[fi]
        out, _ = _run_scenario(ops, rule, ticks, f)
        say('%-55s %s' % (name, ' '.join('%d' % v for v, _vel, _s in out)))
        say('%-55s %s' % ('  state', ' '.join(str(STATE_NAMES.index(s)) for _v, _vel, s in out)))

    # helpers
    assert norm_angle(129) == -127 and norm_angle(-129) == 127 and norm_angle(128) == 128
    assert min_diff_angle(120, -120) == 16 and min_diff_angle(-120, 120) == -16
    assert rnd(2.5) == 3 and rnd(-2.5) == -3 and rnd(2.49) == 2 and rnd(float('nan')) == 0
    assert update_requested_fudger_list(59) == [6, 7] and update_requested_fudger_list(65) == []

    # init state
    F = make_fudgers('pet', dict(pet_scale=100, ball_scale=100, growth=0,
                                 head_rot_limits=(-60, 60), head_tilt_limits=(-40, 40)))
    act = [i for i, f in enumerate(F) if f.active()]
    say('pet init: active fudgers', act)
    say('  states', ''.join(str(f.state) for f in F))

    # a pet: breed EyesNormal (4 draws), then 8 UpdateFudgers ticks with lookAtUser
    rng = _Rand(1)
    bs = {}
    sp = FudgerSprite(F, ballstate=bs, rng=rng, neck_offset=lambda: (300, 200))
    sp.eyes_normal_breed()
    say('breed EyesNormal: lid targets L/R h %d %d t %d %d, rand draws %d' % (
        F[7].target, F[6].target, F[9].target, F[8].target, rng.draws))
    for ev in (('resetHeadEyes',), ('lookAtLocation', 100, 120), ('setFudgerRate', 3, 3000)):
        apply_verb(F, ev[0], ev[1:], sp)
    fields = dict(mode=0, linez_118fc=100, linez_11900=100, morph=[-1] * 15)
    bs.update({0x14: 100, 0x3C: 100})
    for t in range(8):
        calls = update_fudgers(fields, F, bs)
        say('tick %d: headrot %d tilt %d eyeX %d eyeY %d lidsR/L %d %d lidTiltL/R %d %d scale %d/%d calls %s' % (
            t, bs.get(0x54, 0), bs.get(0x58, 0), bs.get(0x80, 0), bs.get(0x84, 0), bs.get(0x70, 0),
            bs.get(0x74, 0), bs.get(0x60, 0), bs.get(0x64, 0), bs.get(0x14, 0), bs.get(0x3C, 0), calls))
    say('rand() draws total: %d' % rng.draws)
    sp.look_at_random_point((0, 0, 640, 480))
    say('LookAtRandomPoint -> head rot target %d tilt %d eye %d %d, rand draws %d' % (
        F[3].target, F[4].target, F[10].target, F[11].target, rng.draws))
    return ok


# ------------------------------------------------------------------------------------------------
# Unicorn cross-check

_METHOD_VA = {
    'set_fudger_now': 0x00443F50, 'set_lower_lim': 0x00443F70, 'set_upper_lim': 0x00443F80,
    'suspend': 0x00443F90, 'resume': 0x00443FB0, 'reset': 0x00443FC0, 'set_aim_target': 0x00444020,
    'set_default_aim_rate': 0x00444050, 'set_aim_rate': 0x004440D0, 'set_drift_target': 0x00444110,
    'setup_align': 0x00444130, 'align_over_steps_go': 0x00444140, 'decay_to_target': 0x004441C0,
    'set_swing_target': 0x004441E0, 'internal_update': 0x004448E0, 'init_fudger': 0x00443F40,
}


def _emu_args(name, a):
    if name == 'set_swing_target':
        return (a[0], a[1], a[2], ('d', a[3]))
    return a


def _emu_same(a, b):
    """fields() equality, doubles to 1e-12 relative: Unicorn runs fsin / fcos / fpatan through the
    host CRT libm, this module through tools/x87.py, which differ in the last bit."""
    if a == b:
        return True
    for x, y in zip(a, b):
        if x == y:
            continue
        if not (isinstance(x, bytes) and isinstance(y, bytes)):
            return False
        u, v = struct.unpack('<d', x)[0], struct.unpack('<d', y)[0]
        if not abs(u - v) <= 1e-12 * max(1.0, abs(u)):
            return False
    return True


def emu_check(quiet=False):
    from emu import Emu
    say = (lambda *a: None) if quiet else print
    e = Emu(static_init=True)
    k1, k2 = e.f64(0x0063D5B8), e.f64(0x0063D5C8)
    assert k1 == K_RAD_TO_ANGLE and k2 == K_ANGLE_TO_RAD, (k1, k2)
    bad = 0
    # 1. ctor + per-scenario method sequences
    p = e.alloc(FUDGER_SIZE)
    e.call(0x00443E70, this=p)
    ref = Fudger()
    ref.f24 = e.s32(p + 0x24)
    if Fudger.from_bytes(e.read(p, FUDGER_SIZE)).fields() != ref.fields():
        say('ctor MISMATCH')
        bad += 1
    calls = 0
    for name, fi, ops, rule, ticks in _scenarios():
        F = make_fudgers('pet')
        f = F[fi]
        e.write(p, f.to_bytes())
        _out, trace = _run_scenario(ops, rule, ticks, f)
        j = 0
        for op, a in ops:
            e.call(_METHOD_VA[op], *_emu_args(op, a), this=p)
            calls += 1
            if op == 'set_fudger_now':
                e.call(0x004448E0, e.s32(p + 0x20), this=p)
                calls += 1
            if not _emu_same(Fudger.from_bytes(e.read(p, FUDGER_SIZE)).fields(), trace[j][0]):
                say('  %s: op %s MISMATCH emu %r py %s' % (
                    name, op, Fudger.from_bytes(e.read(p, FUDGER_SIZE)), trace[j][1]))
                bad += 1
            j += 1
        v = e.s32(p + 0x20)
        rl, per_tick = rule if isinstance(rule, tuple) else (rule, {})
        for t in range(ticks):
            for op, a in per_tick.get(t, ()):
                e.call(_METHOD_VA[op], *_emu_args(op, a), this=p)
                calls += 1
                got = Fudger.from_bytes(e.read(p, FUDGER_SIZE))
                if not _emu_same(got.fields(), trace[j][0]):
                    say('  %s: tick %d op %s MISMATCH emu %r py %s' % (name, t, op, got, trace[j][1]))
                    bad += 1
                j += 1
            r = e.call(0x004448E0, v if rl == 'feedback' else 0, this=p)
            calls += 1
            v = s32(r)
            got = Fudger.from_bytes(e.read(p, FUDGER_SIZE))
            if not _emu_same(got.fields(), trace[j][0]):
                say('  %s: tick %d MISMATCH emu %r py %s' % (name, t, got, trace[j][1]))
                bad += 1
            j += 1
    say('emu: %d Fudger calls compared field by field, %d mismatches' % (calls, bad))
    # 2. UpdateFudgers on a fake ScriptSprite
    bad += _emu_update_fudgers(e, say)
    return bad == 0


def _emu_update_fudgers(e, say):
    import random
    rr = random.Random(5)
    morph_calls = []
    sp = e.alloc(0x3400)
    xb = e.alloc(0xA000)
    obj = e.alloc(0x200)
    lz = e.alloc(0x11A00)
    e.w32(sp + 0x3080, xb)
    e.w32(xb + 0xC, obj)
    e.w32(obj + 0x184, lz)
    e.w32(lz + 0x118FC, 100)
    e.w32(lz + 0x11900, 90)
    e.uc.mem_write(0x00429D20, b'\xc2\x0c\x00')              # XBallz::MorphAddedBallz -> ret 0xC

    def hook(uc, a, size, _):
        esp = e.reg('esp')
        morph_calls.append((e.s32(esp + 4), e.s32(esp + 8), e.s32(esp + 12)))
    from unicorn import UC_HOOK_CODE
    e.uc.hook_add(UC_HOOK_CODE, hook, begin=0x00429D20, end=0x00429D20)
    bad = 0
    for mode in (0, 2):
        F = make_fudgers('pet', dict(pet_scale=100, ball_scale=90, growth=6))
        F[F_ROTATION].aim_off = 0
        F[F_ROTATION].set_aim_target(40)
        F[F_HEAD_ROT].set_aim_target(-50)
        F[F_EYE_X].set_aim_target(12)
        F[F_LEYELID_T].set_drift_target(3)
        F[39].set_aim_target(20)
        F[F_ROLL].set_swing_target(-25, 0, 40, 0.2)
        F[45].set_aim_target(70)
        bs = {o: rr.randint(-40, 40) for o in BS_FIELDS}
        bs[0x14], bs[0x3C] = 100, 90
        morph = [-1] * 15
        morph[0], morph[2], morph[5] = 100, 30, 55
        fields = dict(mode=mode, linez_118fc=100, linez_11900=90, morph=morph)
        e.w32(sp + 0x2D5C, mode)
        for k in range(15):
            e.w32(xb + 0x98C + 4 * k, morph[k])
        for i, f in enumerate(F):
            e.write(sp + foff(i), f.to_bytes())
        for o, v in bs.items():
            e.w32(sp + 0x31B8 + o, v)
        for t in range(12):
            if t == 6:
                morph[2] = 80
                e.w32(xb + 0x98C + 8, 80)
            morph_calls.clear()
            calls = update_fudgers(fields, F, bs)
            e.call(0x00460A60, this=sp)
            for i, f in enumerate(F):
                if Fudger.from_bytes(e.read(sp + foff(i), FUDGER_SIZE)).fields() != f.fields():
                    say('  UpdateFudgers mode %d tick %d: fudger %d MISMATCH' % (mode, t, i))
                    bad += 1
            for o in BS_FIELDS:
                if e.s32(sp + 0x31B8 + o) != s32(bs[o]):
                    say('  UpdateFudgers mode %d tick %d: bs+0x%X emu %d py %d' % (
                        mode, t, o, e.s32(sp + 0x31B8 + o), bs[o]))
                    bad += 1
            if morph_calls != calls:
                say('  UpdateFudgers mode %d tick %d: MorphAddedBallz %r vs %r' % (mode, t, morph_calls, calls))
                bad += 1
    say('emu: UpdateFudgers 2 modes x 12 ticks, 59 fudgers + %d BallState fields + MorphAddedBallz: '
        '%d mismatches' % (len(BS_FIELDS), bad))
    return bad


if __name__ == '__main__':
    q = '--quiet' in sys.argv
    good = selftest(q)
    if '--emu' in sys.argv:
        good = emu_check(q) and good
    print('OK' if good else 'FAIL')
    sys.exit(0 if good else 1)
