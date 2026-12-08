# Blender (headless) script, stage 3: retargets the CMU mocap clips onto the character's cmu_mb
# rig and exports the GLB plus the clips' markers (JSON).
#   blender -b <char_final.blend> --python tools/golfer/retarget_export.py -- <cmu bvh dir> <out.glb> <out.json>
#
# Retarget: the BVH's first frame is a T-pose (Hahne's conversion). The rig is posed into the
# same T-pose by turning each bone onto the source bone's direction (hips and hands: two
# directions, so their twist matches too). Each frame, every bone gets the source bone's
# world-space rotation away from its T-pose, applied to the rig's T-pose: target = S_f S_T^-1 T_ref.
# The hips follow the source's, scaled by the ratio of leg lengths.
# Frames: the clips' own (Blender: game frame) — golfer faces +X, the target is +Y, the ball
# (at-ball clips) at the origin; walks are in place along +X.
import sys, os, json, math, bpy
from mathutils import Matrix, Vector, Quaternion

args = sys.argv[sys.argv.index('--') + 1:]
BVH_DIR, OUT_GLB, OUT_JSON = args[0], args[1], args[2]
SCALE = 0.056444  # CMU BVH units to metres

# name, file, frames (BVH, 120 fps), sample rate, mode, events (BVH frames), options
CLIPS = [
    dict(name='swing', file='64_04.bvh', start=112, end=400, fps=60, mode='ball', grip='club',
         events=dict(takeaway=124, top=213, impact=266, finish=323)),
    dict(name='address', file='64_04.bvh', start=20, end=116, fps=30, mode='ball', grip='club', loop=True, same_as='swing'),
    dict(name='putt', file='64_13.bvh', start=104, end=420, fps=30, mode='ball', grip='putter',
         events=dict(takeaway=120, top=184, impact=250, finish=392)),
    dict(name='putt_address', file='64_13.bvh', start=20, end=110, fps=30, mode='ball', grip='putter', loop=True, same_as='putt'),
    dict(name='idle', file='77_02.bvh', start=100, end=700, fps=30, mode='stand', loop=True),
    dict(name='walk', file='07_01.bvh', fps=30, mode='walk', loop=True, search=(60, 250)),
    dict(name='walk_slow', file='07_04.bvh', fps=30, mode='walk', loop=True, search=(80, 330)),
    dict(name='place_tee', file='64_16.bvh', start=60, end=600, fps=30, mode='stand', events=dict(low=384)),
    dict(name='place_ball', file='64_22.bvh', start=45, end=515, fps=30, mode='stand', events=dict(low=275)),
    dict(name='pick_up', file='64_30.bvh', start=150, end=605, fps=30, mode='stand', events=dict(low=326)),
]
GRIP_CLIPS = {'club', 'putter'}
CLUB_DIRS = {}

arm = bpy.data.objects['golfer']
REST = {b.name: b.matrix_local.copy() for b in arm.data.bones}
PARENT = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
LENGTH = {b.name: b.length for b in arm.data.bones}
ORDER = []
def _walk(b):
    ORDER.append(b.name)
    for c in b.children: _walk(c)
for b in arm.data.bones:
    if not b.parent: _walk(b)
FINGERS = {'LeftFingerBase', 'LeftHandFinger1', 'LThumb', 'RightFingerBase', 'RightHandFinger1', 'RThumb'}
SRC_NAME = {n: n for n in ORDER}
SRC_NAME['LeftHandFinger1'] = 'LeftHandIndex1'
SRC_NAME['RightHandFinger1'] = 'RightHandIndex1'

# each bone's direction: from its head to another point (target point, source point); hips and
# hands add a second direction for their twist
H, T = 'head', 'tail'
def spec(n):
    side = 'Left' if n.startswith('L') else 'Right'
    s = {
        'Hips': ((H, 'Spine'), (H, 'Spine'), ((H, 'LeftUpLeg'), (H, 'RightUpLeg'))),
        'LowerBack': ((H, 'Spine'), (H, 'Spine'), None),
        'Spine': ((H, 'Spine1'), (H, 'Spine1'), None),
        'Spine1': ((H, 'Neck1'), (H, 'Neck1'), None),
        'Neck': ((H, 'Neck1'), (H, 'Neck1'), None),
        'Neck1': ((H, 'Head'), (H, 'Head'), None),
        'Head': ((T, 'Head'), (T, 'Head'), None),
    }.get(n)
    if s: return s
    for L, S in (('Left', 'L'), ('Right', 'R')):
        m = {
            f'{S}HipJoint': ((H, f'{L}UpLeg'), (H, f'{L}UpLeg'), None),
            f'{L}UpLeg': ((H, f'{L}Leg'), (H, f'{L}Leg'), None),
            f'{L}Leg': ((H, f'{L}Foot'), (H, f'{L}Foot'), None),
            f'{L}Foot': ((H, f'{L}ToeBase'), (H, f'{L}ToeBase'), None),
            f'{L}ToeBase': ((T, f'{L}ToeBase'), (T, f'{L}ToeBase'), None),
            # the clavicles keep the rig's own set (aligning them shrugs the shoulders: the
            # source's chest joint is lower and its clavicles rise more steeply)
            f'{L}Arm': ((H, f'{L}ForeArm'), (H, f'{L}ForeArm'), None),
            f'{L}ForeArm': ((H, f'{L}Hand'), (H, f'{L}Hand'), None),
            f'{L}Hand': ((H, f'{L}HandFinger1'), (H, f'{L}HandIndex1'), ((T, f'{S}Thumb'), (T, f'{S}Thumb'))),
        }.get(n)
        if m: return m
    return None

def frame_from(a, b):
    """An orthonormal basis: x along a, y the part of b square to a."""
    x = a.normalized()
    y = (b - x * b.dot(x))
    if y.length < 1e-6: return None
    y.normalize()
    z = x.cross(y)
    return Matrix((x, y, z)).transposed()

def rot_between(a, b):
    return a.normalized().rotation_difference(b.normalized()).to_matrix()

# ---- source ---------------------------------------------------------------------------------
def load_bvh(path):
    for o in list(bpy.data.objects):
        if o.name.startswith('src'): bpy.data.objects.remove(o)
    bpy.ops.import_anim.bvh(filepath=path, global_scale=SCALE, rotate_mode='NATIVE', axis_forward='-Z', axis_up='Y', update_scene_fps=False, update_scene_duration=False)
    src = bpy.context.object
    src.name = 'src'
    return src

def sample_source(src, frames):
    """{frame: {bone: (world 4x4, head, tail)}}"""
    out = {}
    sc = bpy.context.scene
    for f in frames:
        sc.frame_set(int(f), subframe=f - int(f))
        m = src.matrix_world
        out[f] = {pb.name: (m @ pb.matrix, m @ pb.head, m @ pb.tail) for pb in src.pose.bones}
    return out

def apply_align(S, A):
    R = A.to_3x3().to_4x4()
    return {f: {n: (A @ M, A @ h, A @ t) for n, (M, h, t) in fr.items()} for f, fr in S.items()}

# ---- the rig's T-pose (matching the source's) -------------------------------------------------
# The bones turned onto the source's direction in its T-pose: the limbs only (the rig stands in an
# A pose, CMU in a T pose). The trunk, neck, head, hip joints, clavicles, feet and hands keep the
# rig's own rest shape: CMU's offsets for them are estimates of joint centres (its root is 10 cm
# above the hip joints, its hip-joint bones point down, its spine and head lean), and turning the
# rig's bones onto them bent the rest shape itself: 55 degrees at each hip joint (the seat of the
# trousers pulled up the back in every pose), 31 at the chest, 37 at the head (a sway back).
ALIGNED = {'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg', 'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm'}

def build_tref(ST):
    """The rig in the source's T-pose: the whole rig turned about Z to face as the source does
    (the hip line's heading), then each limb bone swung onto the source bone's direction."""
    lat_s = horiz(ST['LeftUpLeg'][1] - ST['RightUpLeg'][1])
    lat_t = horiz(REST['LeftUpLeg'].translation - REST['RightUpLeg'].translation)
    yaw = math.atan2(lat_s.y, lat_s.x) - math.atan2(lat_t.y, lat_t.x)
    pivot = REST['Hips'].translation.copy()
    Y = Matrix.Translation(pivot) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Translation(-pivot)
    P = {}
    def cur(m):
        if m in P: return P[m]
        p = PARENT[m]
        return Y @ REST[m] if p is None else cur(p) @ REST[p].inverted() @ REST[m]
    for n in ORDER:
        M = cur(n)
        if n in ALIGNED:
            head = M.translation.copy()
            (_, tb), _, _ = spec(n)
            dt = cur(tb).translation - head
            ds = ST[tb][1] - ST[SRC_NAME[n]][1]
            M = Matrix.Translation(head) @ rot_between(dt, ds).to_4x4() @ Matrix.Translation(-head) @ M
        P[n] = M
    return P

def build_tref_old(ST):
    P = {}
    def cur(m):
        if m in P: return P[m]
        p = PARENT[m]
        return REST[m] if p is None else cur(p) @ REST[p].inverted() @ REST[m]
    def tpoint(which, m):
        M = cur(m)
        return M.translation.copy() if which == H else M @ Vector((0, LENGTH[m], 0))
    def spoint(which, m):
        _, h, t = ST[m]
        return h if which == H else t
    for n in ORDER:
        M = cur(n)
        sp = spec(n)
        if sp and n not in FINGERS:
            head = M.translation.copy()
            (tw, tb), (sw, sb), sec = sp
            dt = tpoint(tw, tb) - head
            ds = spoint(sw, SRC_NAME.get(sb, sb) if sb.endswith('Finger1') else sb) - ST[SRC_NAME[n]][1]
            if sb.endswith('HandFinger1'):
                ds = ST[sb.replace('HandFinger1', 'HandIndex1')][1] - ST[SRC_NAME[n]][1]
            R = None
            if sec:
                (aw, ab), (bw, bb) = sec
                if n == 'Hips':
                    st, ss = tpoint(aw, ab) - tpoint(bw, bb), spoint(aw, ab) - spoint(bw, bb)
                else:  # a hand: towards the thumb's tip
                    st, ss = tpoint(aw, ab) - head, spoint(bw, bb) - ST[SRC_NAME[n]][1]
                Ft, Fs = frame_from(dt, st), frame_from(ds, ss)
                if Ft and Fs: R = Fs @ Ft.transposed()
            if R is None and dt.length > 1e-4 and ds.length > 1e-4:
                R = rot_between(dt, ds)
            if R is not None:
                M = Matrix.Translation(head) @ R.to_4x4() @ Matrix.Translation(-head) @ M
        P[n] = M
    return P

def leg_length_rest():
    return REST['Hips'].translation.z - REST['LeftFoot'].translation.z

# ---- retarget one clip ----------------------------------------------------------------------
UPLEG = ('LeftUpLeg', 'RightUpLeg')
def _desc(n):
    out = [n]
    for b in arm.data.bones[n].children: out += _desc(b.name)
    return out
TRUNK = [n for n in _desc('LowerBack') if n not in FINGERS]
def fist_local(side):
    """The middle of the fist (between the wrist and the knuckles, 3/4 of the way), in the hand
    bone's rest frame."""
    h, f = REST[f'{side}Hand'], REST[f'{side}HandFinger1']
    return h.inverted() @ h.translation.lerp(f.translation, 0.75)
FIST = {s: fist_local(s) for s in ('Left', 'Right')}
def fist(P, side):
    return P[f'{side}Hand'] @ FIST[side]
def src_fist(Sf, side):
    return Sf[f'{side}Hand'][1].lerp(Sf[f'{side}HandIndex1'][1], 0.75)

def two_bone(P, a, b, c, target, pole=None):
    """Moves bone c's head to `target` by turning a and b (the knee or elbow toward its old
    place); c keeps its world rotation. Returns how far short it stays."""
    A, B, C = P[a].translation.copy(), P[b].translation.copy(), P[c].translation.copy()
    l1, l2 = (B - A).length, (C - B).length
    d = target - A
    raw = max(d.length, 1e-6)
    dist = min(max(raw, abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4)
    dn = d / raw
    pole = B if pole is None else pole
    pv = pole - A
    pv = pv - dn * pv.dot(dn)
    if pv.length < 1e-6: pv = (B - A) - dn * (B - A).dot(dn)
    pv.normalize()
    cos_a = max(-1, min(1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)))
    elbow = A + dn * l1 * cos_a + pv * l1 * math.sqrt(1 - cos_a * cos_a)
    end = A + dn * dist
    keep_c = P[c].to_3x3()
    R1 = rot_between(B - A, elbow - A).to_4x4()
    about = lambda M, piv, R: Matrix.Translation(piv) @ R @ Matrix.Translation(-piv) @ M
    P[a] = about(P[a], A, R1)
    P[b] = about(P[b], A, R1)
    C1 = about(Matrix.Translation(C), A, R1).translation
    R2 = rot_between(C1 - elbow, end - elbow).to_4x4()
    P[b] = about(P[b], elbow, R2)
    P[c] = Matrix.Translation(end) @ keep_c.to_4x4()
    return raw - dist

def retarget(S, ST, Tref, frames, map_pos, opts):
    """{frame: (pose matrices, basis)}: the rotations from the source, then the hips placed on
    the source's (scaled), the feet and the hands put where the source has them (two-bone IK)."""
    out = {}
    short = {'feet': 0.0, 'hands': 0.0}
    shift = {'trunk': 0.0}
    for f in frames:
        Sf = S[f]
        P = {}
        for n in ORDER:
            if n in FINGERS or n in CLUB_BONES: continue
            p = PARENT[n]
            nat = REST[n] if p is None else P[p] @ REST[p].inverted() @ REST[n]
            sn = SRC_NAME[n]
            D = Sf[sn][0].to_3x3() @ ST[sn][0].to_3x3().inverted()
            want = D @ Tref[n].to_3x3()
            head = map_pos(Sf['Hips'][1]) if p is None else nat.translation
            P[n] = Matrix.Translation(head) @ want.to_4x4()
        # the hips: the middle of the hip joints on the source's
        mid_t = sum((P[b].translation for b in UPLEG), Vector()) / 2
        mid_s = map_pos(sum((Sf[b][1] for b in UPLEG), Vector()) / 2)
        sh = Matrix.Translation(mid_s - mid_t)
        for n in P: P[n] = sh @ P[n]
        if opts.get('trunk', True):
            # the trunk turns (at the lower back) so the shoulders lie the way the source's do
            # from the hips (the rig's trunk is longer than the source's, relative to the legs)
            O = P['LowerBack'].translation.copy()
            Ct = (P['LeftArm'].translation + P['RightArm'].translation) / 2
            Cs = map_pos((Sf['LeftArm'][1] + Sf['RightArm'][1]) / 2)
            R = (Matrix.Translation(O) @ rot_between(Ct - O, Cs - O).to_4x4() @ Matrix.Translation(-O))
            for n in TRUNK: P[n] = R @ P[n]
            shift['trunk'] = max(shift['trunk'], (Cs - O).length - (Ct - O).length)
        post = opts.get('posture')
        if post:
            # CMU's golfer stands tall at the ball: the trunk bends further forward at the hips
            # (about the pelvis's left-right axis), the hips go back and down (the knees bend:
            # the feet's IK below), faded out from impact to the finish (he stands up)
            theta, back, down, f0, f1 = post
            u = 0.0 if f <= f0 else (1.0 if f >= f1 else (f - f0) / (f1 - f0))
            w = 1 - u * u * (3 - 2 * u)
            lat = (P['LeftUpLeg'].translation - P['RightUpLeg'].translation)
            lat.z = 0
            lat.normalize()
            fwd = lat.cross(Vector((0, 0, 1)))
            O = P['LowerBack'].translation.copy()
            R = Matrix.Translation(O) @ Matrix.Rotation(math.radians(theta) * w, 4, lat) @ Matrix.Translation(-O)
            for n in TRUNK: P[n] = R @ P[n]
            sh = Matrix.Translation((-fwd * back + Vector((0, 0, -down))) * w)
            for n in P: P[n] = sh @ P[n]
        # where the source's fists are, from its shoulders, for the rig's shoulders and arms
        Cs = (Sf['LeftArm'][1] + Sf['RightArm'][1]) / 2
        Ct = (P['LeftArm'].translation + P['RightArm'].translation) / 2
        hand_at = lambda side: Ct + (src_fist(Sf, side) - Cs) * K_ARM
        if opts.get('feet', True):
            for L in ('Left', 'Right'):
                short['feet'] = max(short['feet'], two_bone(P, f'{L}UpLeg', f'{L}Leg', f'{L}Foot', map_pos(Sf[f'{L}Foot'][1])))
        club = opts.get('club')
        if club:
            # the lead fist where the source's is (from the shoulders); the club from it along
            # this frame's line; the trail fist a hand's width down the grip
            wl = hand_at('Left') - P['LeftHand'].to_3x3() @ FIST['Left']
            short['hands'] = max(short['hands'], two_bone(P, 'LeftArm', 'LeftForeArm', 'LeftHand', wl))
            d = club['dir'](f, P)
            want_r = fist(P, 'Left') + d * club['spacing']
            wr = want_r - P['RightHand'].to_3x3() @ FIST['Right']
            short['hands'] = max(short['hands'], two_bone(P, 'RightArm', 'RightForeArm', 'RightHand', wr))
            G = fist(P, 'Left') - d * GRIP_END
            x = club['normalOf'](P).cross(d).normalized()
            z = x.cross(d).normalized()
            P['ClubR'] = Matrix.Translation(G) @ Matrix((x, d, z)).transposed().to_4x4()
        elif opts.get('leftOnly'):
            wl = hand_at('Left') - P['LeftHand'].to_3x3() @ FIST['Left']
            short['hands'] = max(short['hands'], two_bone(P, 'LeftArm', 'LeftForeArm', 'LeftHand', wl))
        elif opts.get('rightOnly'):
            w = hand_at('Right') - P['RightHand'].to_3x3() @ FIST['Right']
            short['hands'] = max(short['hands'], two_bone(P, 'RightArm', 'RightForeArm', 'RightHand', w))
        elif opts.get('hands'):
            for L in ('Left', 'Right'):
                w = hand_at(L) - P[f'{L}Hand'].to_3x3() @ FIST[L]
                short['hands'] = max(short['hands'], two_bone(P, f'{L}Arm', f'{L}ForeArm', f'{L}Hand', w))
        for side, cb in (('Left', 'ClubL'), ('Right', 'ClubR')):
            if cb not in P:
                R = P[f'{side}Hand'].to_3x3()
                d = (R @ CARRY[side]).normalized()
                ref = (R @ Vector((1, 0, 0)))
                x = (ref - d * ref.dot(d)).normalized()
                z = x.cross(d)
                P[cb] = Matrix.Translation(fist(P, side) - d * GRIP_END) @ Matrix((x, d, z)).transposed().to_4x4()
        # local rotations, parent first
        Pf, basis = {}, {}
        for n in ORDER:
            p = PARENT[n]
            nat = REST[n] if p is None else Pf[p] @ REST[p].inverted() @ REST[n]
            if n in FINGERS:
                q = (opts.get('curl') or RELAX_CURL)[n]
                Pf[n] = nat @ q.to_matrix().to_4x4()
                basis[n] = (q, None)
                continue
            if p is None or n in CLUB_BONES:
                Pf[n] = P[n]
                B = nat.inverted() @ P[n]
                basis[n] = (B.to_quaternion(), B.translation.copy())
            else:
                q = (nat.to_3x3().inverted() @ P[n].to_3x3()).to_quaternion()
                Pf[n] = Matrix.Translation(nat.translation) @ P[n].to_3x3().to_4x4()
                basis[n] = (q, None)
        out[f] = (Pf, basis)
    short.update(shift)
    return out, short

# ---- alignment --------------------------------------------------------------------------------
def horiz(v):
    return Vector((v.x, v.y, 0))

def align_standing(S0, k, origin_mode):
    """Rotation about Z (and a shift) taking the subject's left to +Y (so he faces +X) and the
    middle of his feet (scaled) to the origin."""
    lat = horiz(S0['LeftUpLeg'][1] - S0['RightUpLeg'][1])
    ang = math.atan2(lat.y, lat.x)
    R = Matrix.Rotation(math.pi / 2 - ang, 4, 'Z')
    mid = R @ ((S0['LeftFoot'][1] + S0['RightFoot'][1]) / 2)
    return Matrix.Translation(-horiz(mid)) @ R

def align_feet_line(S0):
    """At the ball: the line from the trail foot to the lead foot to +Y."""
    lat = horiz(S0['LeftFoot'][1] - S0['RightFoot'][1])
    ang = math.atan2(lat.y, lat.x)
    R = Matrix.Rotation(math.pi / 2 - ang, 4, 'Z')
    mid = R @ ((S0['LeftFoot'][1] + S0['RightFoot'][1]) / 2)
    return Matrix.Translation(-horiz(mid)) @ R

# ---- keyframes --------------------------------------------------------------------------------
SCENE_FPS = 60
bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'

def make_action(name, keyed, fps, grip):
    act = bpy.data.actions.new(name)
    arm.animation_data_create()
    arm.animation_data.action = act
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    curl = GRIP_CURL if grip in GRIP_CLIPS else RELAX_CURL
    frames = sorted(keyed)
    prev = {}
    # keyed on the 60 fps scene's frames from 0 (a 30 fps clip every other frame, linear
    # between), so the glTF's times are the clip's own seconds from 0
    every = SCENE_FPS // fps
    for i, f in enumerate(frames):
        P, basis = keyed[f]
        for n in ORDER:
            pb = arm.pose.bones[n]
            q, loc = basis[n]
            if n in prev and prev[n].dot(q) < 0: q = -q
            prev[n] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=i * every)
            if loc is not None:
                pb.location = loc
                pb.keyframe_insert('location', frame=i * every)
    act.use_fake_user = True
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, act)
    arm.animation_data.action = None
    return act

def curls():
    """Finger rotations for a grip (fist) and relaxed: about each finger bone's X axis, the sign
    that moves its tip toward the palm (the body's middle in the rig's A pose)."""
    grip, relax = {}, {}
    for n in FINGERS:
        side = -1 if n.startswith(('Left', 'LThumb')) else 1  # tips move toward x = 0
        thumb = 'Thumb' in n
        best = None
        for s in (1, -1):
            q = Quaternion((1, 0, 0), s * 0.6)
            tip = (REST[n] @ q.to_matrix().to_4x4() @ Vector((0, LENGTH[n], 0)))
            score = tip.x * side
            if best is None or score > best[0]: best = (score, s)
        s = best[1]
        a_grip = 0.35 if thumb else (1.15 if 'FingerBase' not in n else 0.35)
        a_relax = 0.1 if thumb else (0.35 if 'FingerBase' not in n else 0.12)
        grip[n] = Quaternion((1, 0, 0), s * a_grip)
        relax[n] = Quaternion((1, 0, 0), s * a_relax)
    return grip, relax

GRIP_CURL, RELAX_CURL = curls()

# ---- the club ---------------------------------------------------------------------------------
# CMU's hands barely turn at the wrists (and not together), so the club cannot come from them. It
# is built from the lead arm: the shaft is the lead arm's line (shoulder to fist) turned about the
# swing plane's normal by a wrist hinge, which is fitted (address and impact: the head soled on the
# same spot, the ball) and keyed by the swing's phases (cocked at the top, released at impact,
# re-hinged at the finish). The trail fist is put on the shaft below the lead fist.
CLUB_BONES = ('ClubL', 'ClubR')
CARRY = {}

def arm_frame(P):
    """The lead arm's frame: x shoulder to fist, y the shoulder line square to it, z = x × y."""
    a = (fist(P, 'Left') - P['LeftArm'].translation).normalized()
    sl = P['LeftArm'].translation - P['RightArm'].translation
    y = (sl - a * sl.dot(a)).normalized()
    return Matrix((a, y, a.cross(y))).transposed()

def fit_club(S, STa, Tref, frames, map_pos, clip, curl, posture):
    pre, _ = retarget(S, STa, Tref, frames, map_pos, {'feet': True, 'leftOnly': True, 'curl': curl, 'posture': posture})
    ev = clip['events']
    near = lambda bf: min(frames, key=lambda f: abs(f - bf))
    fa, ft, fi, ff = frames[0], near(ev['top']), near(ev['impact']), near(ev['finish'])
    Pa, Pi = pre[fa][0], pre[fi][0]
    Fa, Fi = fist(Pa, 'Left'), fist(Pi, 'Left')
    putter = clip['grip'] == 'putter'
    lie = math.radians(72 if putter else 58)
    reach = (Fa.z - HEAD_R) / math.tan(lie)
    ball = Vector((Fa.x + reach, Fa.y - (0.0 if putter else 0.04), HEAD_R))
    L = (ball - Fa).length
    keys = {fa: (ball - Fa).normalized(), fi: (ball - Fi).normalized()}
    if not putter:
        keys[ft] = Vector((0.08, 1, -0.12)).normalized()      # parallel at the top, at the target
        keys[ff] = Vector((-0.3, -0.55, -0.78)).normalized()  # behind the back at the finish
    local = {f: arm_frame(pre[f][0]).transposed() @ d for f, d in keys.items()}
    order = sorted(local)
    ss = lambda x: x * x * (3 - 2 * x)
    def ease(f, a, b):
        u = max(0.0, min(1.0, (f - a) / max(1e-6, b - a)))
        if a == ft and b == fi: return u ** 2.2     # a late release
        if b == ft: return ss(max(0.0, (u - 0.15) / 0.85))  # the wrists set in the second half
        return ss(u)
    def dir_local(f):
        if f <= ev['takeaway'] or f <= order[0]: return local[order[0]]
        for a, b in zip(order, order[1:]):
            if f <= b:
                a0 = ev['takeaway'] if a == fa else a
                q = local[a].rotation_difference(local[b])
                return Quaternion(q.axis, q.angle * ease(f, a0, b)) @ local[a] if q.angle > 1e-6 else local[a]
        return local[order[-1]]
    err = abs((ball - Fi).length - L)
    print('CLUBFIT', clip['name'], 'L', round(L, 3), 'ball', tuple(round(x, 3) for x in ball), 'impact reach error', round(err, 3))
    return {'dir': lambda f, P: (arm_frame(P) @ dir_local(f)).normalized(), 'normalOf': lambda P: arm_frame(P).col[2].copy(),
            'spacing': GRIP_SPACING, 'L': L, 'ball': ball, 'err': err, 'hinges': []}

# the club bones: on each hand, keyed in every clip (the game shows the club on ClubR in the swing
# and putt clips, on ClubL in the others)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for side, cb in (('Left', 'ClubL'), ('Right', 'ClubR')):
    eb = arm.data.edit_bones.new(cb)
    h = REST[f'{side}Hand'] @ FIST[side]
    eb.head = h
    eb.tail = h + Vector((0, 0, -0.3))
    eb.parent = arm.data.edit_bones[f'{side}Hand']
    eb.use_deform = False
bpy.ops.object.mode_set(mode='OBJECT')
for cb in CLUB_BONES:
    b = arm.data.bones[cb]
    REST[cb] = b.matrix_local.copy(); PARENT[cb] = b.parent.name; LENGTH[cb] = b.length
    ORDER.append(cb)
# carried: down the leg, a little forward, in the rest pose's hand frame
for side in ('Left', 'Right'):
    R = REST[f'{side}Hand'].to_3x3()
    CARRY[side] = R.inverted() @ Vector((0.0, -0.25, -1)).normalized()

# ---- the clips ------------------------------------------------------------------------------------
meta = {'clips': {}, 'rig': {}, 'club': {}}
cal_by_clip = {}
TGT_ANKLE = (REST['LeftFoot'].translation.z + REST['RightFoot'].translation.z) / 2
TGT_LEG = sum(REST[b].translation.z for b in UPLEG) / 2 - TGT_ANKLE
GRIP_SPACING = 0.09   # between the two fists' middles along the grip
GRIP_END = 0.06       # from the lead fist's middle to the grip's end
HEAD_R = 0.02         # the club head's sole to its middle

def frames_of(clip, step, src_last):
    out, f = [], clip['start']
    while f <= clip['end'] + 1e-6:
        out.append(f); f += step
    return out

ONLY = [c for c in os.environ.get('GOLFER_ONLY', '').split(',') if c]
for clip in CLIPS:
    name, fps = clip['name'], clip['fps']
    if ONLY and name not in ONLY and not any(c['name'] in ONLY and c.get('same_as') == name for c in CLIPS): continue
    path = os.path.join(BVH_DIR, clip['file'])
    src = load_bvh(path)
    last = int(src.animation_data.action.frame_range[1])
    ST = sample_source(src, [1])[1]
    src_ankle = (ST['LeftFoot'][1].z + ST['RightFoot'][1].z) / 2
    k = TGT_LEG / (sum(ST[b][1].z for b in UPLEG) / 2 - src_ankle)
    # the arms' ratio: shoulder to fist, the rig's over the source's
    arm_s = sum(((ST[f'{L}Arm'][1] - ST[f'{L}ForeArm'][1]).length + (ST[f'{L}ForeArm'][1] - ST[f'{L}Hand'][1]).length for L in ('Left', 'Right')), 0) / 2
    arm_t = sum(((REST[f'{L}Arm'].translation - REST[f'{L}ForeArm'].translation).length + (REST[f'{L}ForeArm'].translation - REST[f'{L}Hand'].translation).length for L in ('Left', 'Right')), 0) / 2
    K_ARM = arm_t / arm_s
    step = 120 / fps
    if clip['mode'] == 'walk':
        # the cycle: the start and period (a stride with each foot) whose ends match best
        lo, hi = clip['search']
        Sall = sample_source(src, list(range(lo, min(last, hi + 200))))
        def feat(f):
            fr = Sall[f]; h = fr['Hips'][1]; v = []
            for b in ('LeftFoot', 'RightFoot', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg'):
                d = fr[b][1] - h; v += [d.x, d.y, d.z]
            return v
        best = None
        for s0 in range(lo, hi, 2):
            for per in range(90, 170):
                if s0 + per >= lo + len(Sall) - 1: break
                e = sum((x - y) ** 2 for x, y in zip(feat(s0), feat(s0 + per)))
                if best is None or e < best[0]: best = (e, s0, per)
        _, s0, per = best
        n_keys = max(2, round(per / step))
        frames = [s0 + i * per / n_keys for i in range(n_keys + 1)]
        print('WALK', name, 'start', s0, 'period', per, 'err', round(best[0], 5))
    else:
        frames = frames_of(clip, step, last)
    S = sample_source(src, frames)
    parent = cal_by_clip.get(clip.get('same_as'))
    if parent:
        A = parent['A']
    elif clip['mode'] == 'ball':
        A = align_feet_line(S[frames[0]])
    elif clip['mode'] == 'walk':
        h0, h1 = S[frames[0]]['Hips'][1], S[frames[-1]]['Hips'][1]
        v = horiz(h1 - h0)
        R = Matrix.Rotation(-math.atan2(v.y, v.x), 4, 'Z')
        A = Matrix.Translation(-horiz(R @ h0)) @ R
    else:
        A = align_standing(S[frames[0]], k, 'feet')
    S = apply_align(S, A)
    STa = apply_align({1: ST}, A)[1]
    Tref = build_tref(STa)
    if os.environ.get('GOLFER_DIAG'):
        for n in ORDER:
            if n in Tref and n not in CLUB_BONES:
                p = PARENT[n]
                if p is None: continue
                lr = (REST[p].inverted() @ REST[n]).to_quaternion()
                lt = (Tref[p].inverted() @ Tref[n]).to_quaternion()
                d = lr.rotation_difference(lt)
                # swing (of the bone's y axis) and twist about it
                y = Vector((0, 1, 0)); y2 = d @ y
                sw = math.degrees(y.angle(y2))
                print('TREF', name, n, 'total', round(math.degrees(d.angle), 1), 'swing', round(sw, 1))
    speed = None
    if clip['mode'] == 'walk':
        # in place: the hips' progress along the walk taken out (a straight line through the cycle)
        a0, a1 = S[frames[0]]['Hips'][1], S[frames[-1]]['Hips'][1]
        n = len(frames) - 1
        for i, f in enumerate(frames):
            off = Vector((-(a0.x + (a1.x - a0.x) * i / n), -(a0.y + (a1.y - a0.y) * i / n), 0))
            Mo = Matrix.Translation(off)
            S[f] = {b: (Mo @ M, h + off, t + off) for b, (M, h, t) in S[f].items()}
        speed = (a1.x - a0.x) * k / ((frames[-1] - frames[0]) / 120)
    # the ground: the feet flat on it (the first frame, or a walk's lowest)
    if parent:
        dz = parent['dz']
    elif clip['mode'] == 'walk':
        dz = -min(min(S[f]['LeftFoot'][1].z, S[f]['RightFoot'][1].z) - src_ankle for f in frames) * k
    else:
        dz = -((S[frames[0]]['LeftFoot'][1].z + S[frames[0]]['RightFoot'][1].z) / 2 - src_ankle) * k
    map_pos = lambda v, k=k, dz=dz: Vector((v.x * k, v.y * k, TGT_ANKLE + (v.z - src_ankle) * k + dz))
    grip = clip.get('grip')
    opts = {'feet': True, 'curl': GRIP_CURL if grip in GRIP_CLIPS else RELAX_CURL, 'hands': clip['mode'] == 'stand' and clip.get('events')}
    pc = (parent['clip'] if parent else clip)
    if grip in GRIP_CLIPS:
        ev = pc['events']
        th, back, down = (26, 0.07, 0.035) if grip == 'club' else (30, 0.06, 0.04)
        if grip == 'club':
            opts['posture'] = (th, back, down, ev['impact'], ev['finish'] + 20)
        else:
            opts['posture'] = (th, back, down, 10 ** 6, 10 ** 6 + 1)
    if grip in GRIP_CLIPS:
        if parent:
            club = parent['club']
        else:
            club = fit_club(S, STa, Tref, frames, map_pos, clip, opts['curl'], opts.get('posture'))
        opts['club'] = club
    keyed, short = retarget(S, STa, Tref, frames, map_pos, opts)
    entry = {'fps': fps, 'frames': len(frames), 'duration': round((len(frames) - 1) / fps, 4), 'loop': bool(clip.get('loop')),
             'source': clip['file'], 'bvhFrames': [frames[0], frames[-1]]}
    if speed is not None:
        entry['speed'] = round(speed, 4)
        keyed[frames[-1]] = keyed[frames[0]]  # the cycle's last key repeats its first
    t_of = lambda bf: (bf - frames[0]) / 120
    for ev, bf in clip.get('events', {}).items():
        entry.setdefault('markers', {})[ev] = round(t_of(bf), 4)
    shift = parent['shift'] if parent else None
    if grip in GRIP_CLIPS and not parent:
        ball = club['ball']
        shift = Vector((-ball.x, -ball.y, 0))
        meta['club'][grip] = {'length': round(club['L'] + GRIP_END, 4), 'gripEnd': GRIP_END, 'spacing': GRIP_SPACING,
                              'fitError': round(club['err'], 4)}
        print('GRIP', name, json.dumps(meta['club'][grip]))
    if shift is not None:
        seen = set()
        for f, (P, basis) in keyed.items():
            if id(basis) in seen: continue
            seen.add(id(basis))
            q, loc = basis['Hips']
            basis['Hips'] = (q, loc + REST['Hips'].to_3x3().inverted() @ shift)
            for n in P: P[n] = Matrix.Translation(shift) @ P[n]
    if not parent:
        cal_by_clip[name] = {'A': A, 'dz': dz, 'club': opts.get('club'), 'shift': shift, 'clip': clip}
    P0 = keyed[frames[0]][0]
    feet = (P0['LeftFoot'].translation + P0['RightFoot'].translation) / 2
    entry['feet'] = [round(feet.x, 4), round(feet.y, 4)]
    if 'low' in clip.get('events', {}):
        Pl = keyed[min(frames, key=lambda f: abs(f - clip['events']['low']))][0]
        hand = min((fist(Pl, sd) for sd in ('Left', 'Right')), key=lambda v: v.z)
        entry['handLow'] = [round(hand.x, 4), round(hand.y, 4), round(hand.z, 4)]
    drift = max((P['LeftFoot'].translation - P0['LeftFoot'].translation).length for P, _ in keyed.values())
    low = min(min(P['LeftFoot'].translation.z, P['RightFoot'].translation.z) for P, _ in keyed.values())
    entry['check'] = {'leadFootDrift': round(drift, 3), 'ikShortFeet': round(short['feet'], 3), 'ikShortHands': round(short['hands'], 3), 'trunkMove': round(short['trunk'], 3),
                      'lowestAnkleAboveRest': round(low - TGT_ANKLE, 3)}
    make_action(name, keyed, fps, grip)
    meta['clips'][name] = entry
    print('CLIP', name, json.dumps(entry))
    bpy.data.objects.remove(src)

meta['rig'] = {'legLength': TGT_LEG, 'height': max(v.co.z for v in bpy.data.objects['LOD0'].data.vertices)}

bpy.context.scene.render.fps = SCENE_FPS
pass
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB, export_format='GLB', use_selection=False,
    export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
    export_frame_step=1, export_anim_single_armature=True, export_reset_pose_bones=True,
    export_def_bones=False, export_rest_position_armature=True, export_skins=True,
    export_morph=False, export_image_format='WEBP', export_image_quality=80, export_cameras=False, export_lights=False,
    export_extras=False, export_yup=True, export_apply=False, export_optimize_animation_size=False,
)
json.dump(meta, open(OUT_JSON, 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=OUT_GLB.replace('.glb', '.blend'))
print('DONE')
