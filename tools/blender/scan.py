# Bone from a CT scan instead of primitives. Replaces skull.py as the first step of the pipeline:
#   scan.py -> skin.py -> keys.py -> ao.py -> export.py
#
# Source (see tools/blender/ASSETS.md): "Visible Human Male Skull", NIH 3D entry 3DPX-012260,
# CC BY 4.0, segmented from the Visible Human Project CT data of the US National Library of
# Medicine. Download vhm_skull_0-nih3d.fbx from that entry into tools/blender/source/ (git-ignored).
#
# What this script does to it: reorients to the project frame (metres, front -Y, up +Z), corrects
# the vertical scale of the CT stack, centres the mandible on the midsagittal plane, puts the
# pogonion on (0,-0.102,-0.090), cuts the tooth crowns off as their own meshes and decimates
# everything to a web budget.
import bpy, bmesh, math, os
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree
exec(open(os.path.expanduser('~/Documents/james-chin-portfolio/tools/blender/common.py')).read())

SRC = os.path.expanduser('~/Documents/james-chin-portfolio/tools/blender/source/vhm_skull_0-nih3d.fbx')
LENGTH = 0.196      # glabella to opisthocranion after scaling, metres (the file has no real units)
Z_STRETCH = 1.15    # the CT stack is short vertically; this restores orbit and facial proportions
POG = np.array([0.0, -0.102, -0.090])
FACES = {'Skull': 60000, 'Mandible': 20000, 'Teeth_Upper': 4000, 'Teeth_Lower': 4000}
BONE = (0.80, 0.76, 0.66, 1)

clear_scene()
bpy.ops.import_scene.fbx(filepath=SRC)
scan = [o for o in bpy.data.objects if o.type == 'MESH'][0]
for o in [o for o in bpy.data.objects if o is not scan]: bpy.data.objects.remove(o, do_unlink=True)
scan.data.materials.clear()
for a in list(scan.data.color_attributes): scan.data.color_attributes.remove(a)
# imported split normals and sharp edges would make the exporter split every vertex
for nm in ('custom_normal', 'sharp_edge', 'sharp_face'):
    if nm in scan.data.attributes: scan.data.attributes.remove(scan.data.attributes[nm])
scan.location = (0, 0, 0); scan.rotation_euler = (0, 0, 0); scan.scale = (1, 1, 1)

def co(o):
    me = o.data; a = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def xf(o, M): o.data.transform(M); o.data.update()

# 1. orientation: the file has superior along -Y and anterior along +Z
xf(scan, Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Rotation(-math.pi / 2, 4, 'X'))

# 2. split cranium and mandible (separate shells in the scan), drop crumbs
bpy.context.view_layer.objects.active = scan; scan.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
parts = sorted([o for o in bpy.data.objects if o.type == 'MESH'], key=lambda o: len(o.data.vertices), reverse=True)
for o in parts[2:]: bpy.data.objects.remove(o, do_unlink=True)
sk, mn = parts[0], parts[1]; sk.name, mn.name = 'Skull', 'Mandible'

# 3. scale: the file's maximum cranial length is 3.48 units; then the vertical correction
s = LENGTH / 3.48
for o in (sk, mn): xf(o, Matrix.Diagonal((s, s, s * Z_STRETCH, 1)))
P = co(sk); cx = (P[:, 0].min() + P[:, 0].max()) / 2
for o in (sk, mn): xf(o, Matrix.Translation((-cx, 0, 0)))

# 4. the mandible sits about 4 mm off the midline and rolled a few degrees in the scan.
#    Find its own symmetry plane (mirror ICP) and put it on x = 0.
def sym_plane(P, iters=12):
    rng = np.random.default_rng(0); S = P[rng.choice(len(P), min(6000, len(P)), replace=False)]
    kd = KDTree(len(P))
    for i, p in enumerate(P): kd.insert(p, i)
    kd.balance()
    n = np.array([1.0, 0, 0]); d = 0.0
    for _ in range(iters):
        R = S - 2 * ((S @ n) - d)[:, None] * n[None, :]
        Q = np.array([kd.find(r)[0] for r in R]); M = (S + Q) / 2; D = S - Q
        D = D[np.linalg.norm(D, axis=1) > 0.01]
        nn = np.linalg.svd(D, full_matrices=False)[2][0]
        if nn[0] < 0: nn = -nn
        n = nn / np.linalg.norm(nn); d = float(np.median(M @ n))
    return n, d
P = co(mn); n, d = sym_plane(P); c = Vector(P.mean(0))
xf(mn, Matrix.Translation(c) @ Vector(n).rotation_difference(Vector((1, 0, 0))).to_matrix().to_4x4() @ Matrix.Translation(-c))
n, d = sym_plane(co(mn)); xf(mn, Matrix.Translation((-d, 0, 0)))

# 4a. the scan has the mouth a few millimetres open; close it 2.5 degrees about the condyles so
#     the plates and the studio show a resting bite
P = co(mn); cond = [P[P[:, 0] * sd > 0.03][np.argmax(P[P[:, 0] * sd > 0.03][:, 2])] for sd in (-1, 1)]
piv = Vector(((cond[0] + cond[1]) / 2).tolist())
xf(mn, Matrix.Translation(piv) @ Matrix.Rotation(math.radians(-2.5), 4, 'X') @ Matrix.Translation(-piv))

# 4b. a cleaner, stronger mental protuberance (the persona's whole trade): push the front of the
#     symphysis forward with a smooth falloff, about 2.5 mm at pogonion
P = co(mn); zlo = P[:, 2].min()
NR = np.empty(len(mn.data.vertices) * 3, np.float32); mn.data.vertices.foreach_get('normal', NR); NR = NR.reshape(-1, 3)
front = np.clip(-NR[:, 1] * 1.5, 0, 1)
gain = 0.0025 * np.exp(-(P[:, 0] / 0.016) ** 2) * np.exp(-((P[:, 2] - (zlo + 0.011)) / 0.010) ** 2) * front
P[:, 1] -= gain; mn.data.vertices.foreach_set('co', P.ravel()); mn.data.update()

# 5. pogonion: most anterior midline point 4 to 22 mm above menton
P = co(mn); zlo = P[:, 2].min()
c = P[(np.abs(P[:, 0]) < 0.003) & (P[:, 2] > zlo + 0.004) & (P[:, 2] < zlo + 0.022)]
p = c[c[:, 1].argmin()]; T = POG - p; T[0] = 0
for o in (sk, mn): xf(o, Matrix.Translation(Vector(T)))

# 6. tooth crowns as separate meshes: fit a smooth occlusal surface to the arch, then take
#    everything within a crown height of it. Upper: lowest points, lower: highest points.
def occlusal(P, upper):
    sel = (P[:, 1] < -0.035) & (np.abs(P[:, 0]) < 0.036) & ((P[:, 2] < -0.030) if upper else (P[:, 2] > -0.066))
    Q = P[sel]; g = 0.002
    keys = np.floor(Q[:, :2] / g).astype(int)
    pts = {}
    for k, q in zip(map(tuple, keys), Q):
        cur = pts.get(k)
        if cur is None or (q[2] < cur[2] if upper else q[2] > cur[2]): pts[k] = q
    pts = np.array(list(pts.values()))
    pts = pts[(pts[:, 2] < -0.040) if upper else (pts[:, 2] > -0.056)]
    A = lambda x, y: np.stack([np.ones_like(x), x * x, y, y * y, x * x * y], 1)
    coef = np.linalg.lstsq(A(pts[:, 0], pts[:, 1]), pts[:, 2], rcond=None)[0]
    cells = set(map(tuple, np.floor(pts[:, :2] / g).astype(int)))
    cells = {(i + a, j + b) for i, j in cells for a in (-1, 0, 1) for b in (-1, 0, 1)}
    return (lambda x, y: A(x, y) @ coef), cells, g
# Teeth are not cut out of the bone any more (the cut left an open rim that the smoothing pulled
# away from the crowns, so they floated). Each arch is a closed solid built from the distance field
# of the closed, remeshed jaw: everything within a crown height of the occlusal surface, grown
# 0.15 mm so it sits just proud of the bone, with roots that taper 1.85 mm inside the bone and run
# 2.5 mm deeper than the crown line. The bone keeps its own crowns underneath, so there is no seam
# and no gap at any angle. The field is blurred before meshing: smooth, simple crowns.
import openvdb
TV = 0.00025
def tri_arrays(o):
    me = o.data; me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get('vertices', t)
    return co(o).astype(np.float32), t.reshape(-1, 3).astype(np.uint32)
def box_blur(A, r, passes=2):
    for _ in range(passes):
        for ax in range(3):
            c = np.cumsum(np.pad(A, [(r + 1, r) if a == ax else (0, 0) for a in range(3)], mode='edge'), axis=ax, dtype=np.float32)
            hi = [slice(None)] * 3; lo = [slice(None)] * 3
            hi[ax] = slice(2 * r + 1, None); lo[ax] = slice(0, -2 * r - 1)
            A = (c[tuple(hi)] - c[tuple(lo)]) / (2 * r + 1)
    return A.astype(np.float32)
def ss_np(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
TEETH_FIELD = {}
def teeth_solid(o, name, upper, h):
    P = co(o); f, cells, g = occlusal(P, upper)
    lo = np.array([-0.044, -0.114, -0.064 if upper else -0.074]); hi = np.array([0.044, -0.036, -0.026 if upper else -0.036])
    V, T = tri_arrays(o)
    xform = openvdb.createLinearTransform(voxelSize=TV)
    ls = openvdb.FloatGrid.createLevelSetFromPolygons(V, triangles=T, transform=xform, halfWidth=10.0)
    i0 = np.floor(lo / TV).astype(int); dims = np.ceil((hi - lo) / TV).astype(int)
    A = np.full(tuple(dims), 10 * TV, np.float32); ls.copyToArray(A, ijk=tuple(int(v) for v in i0))
    gx, gy, gz = [(i0[k] + np.arange(dims[k])) * TV for k in range(3)]
    X2, Y2 = np.meshgrid(gx, gy, indexing='ij')
    surf = f(X2.ravel(), Y2.ravel()).reshape(X2.shape)
    foot = np.array([tuple(k) in cells for k in np.floor(np.stack([X2.ravel(), Y2.ravel()], 1) / g).astype(int)]).reshape(X2.shape)
    foot &= Y2 < (-0.050 if upper else -0.049)                       # stop short of the ramus
    if not upper: foot &= np.abs(X2) < 0.0335 - 0.25 * np.clip(Y2 + 0.060, 0, None)   # and the oblique line
    dz = (gz[None, None, :] - surf[:, :, None]) * (1 if upper else -1)  # height into the jaw
    off = 0.00015 - 0.0020 * ss_np(h - 0.0008, h + 0.0012, dz)   # roots 1.85 mm inside: the bone smoothing shrinks the ridge
    S = A - off
    S = np.maximum(S, dz - (h + 0.0025))
    S = np.maximum(S, -(dz + 0.004))
    S = np.where(foot[:, :, None], S, np.maximum(S, 0.0006))
    S = box_blur(S, 2, 2)                                                # about 0.5 mm: rounded crowns
    grid = openvdb.FloatGrid(background=float(10 * TV)); grid.transform = xform
    grid.copyFromArray(np.ascontiguousarray(S), ijk=tuple(int(v) for v in i0))
    Vt, Tr, Q = grid.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    me = bpy.data.meshes.new(name)
    me.from_pydata(Vt.tolist(), [], [tuple(t) for t in Tr.tolist()] + [tuple(q) for q in Q.tolist()]); me.update()
    t = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(t)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # keep the largest pieces only (crumbs from the blur at the footprint edge)
    bm.to_mesh(me); bm.free()
    TEETH_FIELD[name] = (S, i0)
    return t
# remesh while the shells are still closed: closes foramina, pits and the thin perforated walls
# of the CT. Voxel sizes in metres.
for o, vs in ((sk, 0.0010), (mn, 0.0008)):
    bpy.context.view_layer.objects.active = o
    r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = vs
    bpy.ops.object.modifier_apply(modifier=r.name)
teeth_solid(sk, 'Teeth_Upper', True, 0.0085)
teeth_solid(mn, 'Teeth_Lower', False, 0.0080)

# 7. clean sculpted look, not a specimen: smoothing takes out suture relief and CT texture while
#    keeping the landmarks (rims, aperture, arch, ramus, chin). Then decimate to the web budget.
SMOOTH_IT = {'Skull': 10, 'Mandible': 8, 'Teeth_Upper': 4, 'Teeth_Lower': 4}   # about 2 mm of diffusion on bone
POST_SMOOTH = {'Skull': (30, 0.8), 'Mandible': (20, 0.7), 'Teeth_Upper': (6, 0.5), 'Teeth_Lower': (6, 0.5)}
O = bpy.data.objects
for name, target in FACES.items():
    o = O[name]; bpy.context.view_layer.objects.active = o
    sm = o.modifiers.new('s', 'SMOOTH'); sm.iterations = SMOOTH_IT[name]; sm.factor = 0.6
    bpy.ops.object.modifier_apply(modifier=sm.name)
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1.0, target / max(1, sum(len(f.vertices) - 2 for f in o.data.polygons)))
    bpy.ops.object.modifier_apply(modifier=d.name)
    it, fac = POST_SMOOTH[name]   # on the lighter mesh the same pass reaches further: sutures go
    sm = o.modifiers.new('s', 'SMOOTH'); sm.iterations = it; sm.factor = fac
    bpy.ops.object.modifier_apply(modifier=sm.name)
    o.data.validate(); smooth(o); o.data.name = name; o.data.materials.clear()
    o.data.materials.append(mat('Enamel', (0.93, 0.91, 0.84, 1), 0.35) if name.startswith('Teeth') else mat('Bone', BONE, 0.55))

# 8. close the bite. The scan's lower incisors sit edge to edge, a little ahead of the uppers,
#    with the front teeth apart. Rotate the mandible (with its teeth) about the condyles and slide
#    it back (the CT mouth was open, so the condyles sat forward on the eminence) until the incisors show a normal bite: about 1.8 mm overbite and 2.5 mm
#    overjet. The back teeth then overlap slightly inside the crowns, which reads as contact (a
#    gap reads as a floating jaw; an overlap does not show). Then put pogonion back on its mark.
P = co(mn); cond = [P[P[:, 0] * sd > 0.03][np.argmax(P[P[:, 0] * sd > 0.03][:, 2])] for sd in (-1, 1)]
piv = (cond[0] + cond[1]) / 2
LT = co(O['Teeth_Lower']); UT = co(O['Teeth_Upper'])
um = UT[np.abs(UT[:, 0]) < 0.004]; ue = um[um[:, 2].argmin()]       # upper incisal edge
def pose(a_deg, dy, pts):
    a = math.radians(a_deg); c, s_ = math.cos(a), math.sin(a)
    q = pts - piv; y = q[:, 1] * c - q[:, 2] * s_; z = q[:, 1] * s_ + q[:, 2] * c
    return np.stack([q[:, 0], y + dy, z], 1) + piv
LI = LT[np.abs(LT[:, 0]) < 0.004]
best = None
for a in np.arange(-6.0, 1.01, 0.125):
    for dy in np.arange(0.0, 0.00901, 0.00025):
        lm = pose(a, dy, LI); ob = (lm[:, 2].max() - ue[2]) * 1000; oj = (lm[:, 1].min() - ue[1]) * 1000
        e = (ob - 1.8) ** 2 + (oj - 2.5) ** 2
        if best is None or e < best[0]: best = (e, a, dy, ob, oj)
print('bite fit: angle', best[1], 'deg, slide back', round(best[2] * 1000, 2), 'mm, overbite', round(best[3], 2), 'overjet', round(best[4], 2))
M = (Matrix.Translation(Vector((0, best[2], 0))) @ Matrix.Translation(Vector(piv.tolist())) @
     Matrix.Rotation(math.radians(best[1]), 4, 'X') @ Matrix.Translation(Vector((-piv).tolist())))
for o in (mn, O['Teeth_Lower']): xf(o, M)
P = co(mn); zlo = P[:, 2].min()
c = P[(np.abs(P[:, 0]) < 0.003) & (P[:, 2] > zlo + 0.004) & (P[:, 2] < zlo + 0.022)]
p = c[c[:, 1].argmin()]; Tm = POG - p; Tm[0] = 0
for o in (sk, mn, O['Teeth_Upper'], O['Teeth_Lower']): xf(o, Matrix.Translation(Vector(Tm)))
U = co(O['Teeth_Upper']); Lw = co(O['Teeth_Lower'])
um = U[np.abs(U[:, 0]) < 0.004]; lm = Lw[np.abs(Lw[:, 0]) < 0.004]
ue = um[um[:, 2].argmin()]; lt = lm[lm[:, 2].argmax()]
print('overbite mm', round((lt[2] - ue[2]) * 1000, 2), 'overjet mm (upper edge ahead of lower labial)', round((lm[:, 1].min() - ue[1]) * 1000, 2))
for name in FACES:
    P = co(O[name]); print(name, len(O[name].data.vertices), 'verts', len(O[name].data.polygons), 'faces', P.min(0).round(4), P.max(0).round(4))
