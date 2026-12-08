exec(open(__import__('os').path.expanduser('~/Documents/james-chin-portfolio/tools/blender/common.py')).read())
# Soft-tissue shell built as a distance field around the bone, the way forensic facial
# reconstruction works: every point of skin sits a known tissue depth away from the bone. The
# depths come from published adult male tables (glabella about 5.5 mm, pogonion 11.5, mid-masseter
# 19, and so on) and blend smoothly between landmarks. Eyes, nose, lips, ears and neck are added as
# soft shapes, the interior is flood filled, and the surface is extracted with OpenVDB.
import numpy as np, openvdb
if 'Skin' in bpy.data.objects: bpy.data.objects.remove(bpy.data.objects['Skin'], do_unlink=True)

VOX = 0.0018
LO = np.array([-0.100, -0.165, -0.190]); HI = np.array([0.100, 0.115, 0.140])

# --- bone distance (unsigned), from the evaluated meshes so shape keys sit at basis
dg = bpy.context.evaluated_depsgraph_get()
pts, tris = [], []
for n in ('Skull', 'Mandible', 'Teeth_Upper', 'Teeth_Lower'):
    ev = bpy.data.objects[n].evaluated_get(dg); me = ev.to_mesh(); me.calc_loop_triangles()
    a = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', a)
    t = np.empty(len(me.loop_triangles) * 3, np.int64); me.loop_triangles.foreach_get('vertices', t)
    tris.append(t.reshape(-1, 3) + sum(len(p) for p in pts)); pts.append(a.reshape(-1, 3)); ev.to_mesh_clear()
P = np.concatenate(pts).astype(np.float32); T = np.concatenate(tris).astype(np.uint32)
xform = openvdb.createLinearTransform(voxelSize=VOX)
ls = openvdb.FloatGrid.createLevelSetFromPolygons(P, triangles=T, transform=xform, halfWidth=16.0)
i0 = np.floor(LO / VOX).astype(int); dims = (np.ceil((HI - LO) / VOX)).astype(int)
D = np.full(tuple(dims), 16 * VOX, np.float32); ls.copyToArray(D, ijk=tuple(int(v) for v in i0))
D = np.abs(D)
gx, gy, gz = [(i0[k] + np.arange(dims[k])) * VOX for k in range(3)]
X, Y, Z = np.meshgrid(gx, gy, gz, indexing='ij', sparse=True)

# --- tissue depth field (metres): landmark depths blended with Gaussian weights. Positions are
# taken from the bone as it sits after scan.py (closed bite): glabella z 0.045, nasion z 0.034,
# nasal bones end z 0.020, subspinale z -0.015, upper incisal edge z -0.052, B point z -0.072,
# pogonion (0,-0.102,-0.090), menton z -0.098, gonion (±0.047,-0.032,-0.074), condyle z -0.013.
MID = [  # (y, z, depth mm) on the midline
    (-0.002, 0.116, 5.5), (-0.075, 0.090, 5.0), (-0.098, 0.065, 5.0), (-0.102, 0.045, 5.5),
    (-0.100, 0.034, 6.5), (-0.111, 0.020, 3.0), (-0.097, -0.015, 14.0), (-0.103, -0.030, 12.5),
    (-0.107, -0.045, 11.5), (-0.104, -0.058, 12.0), (-0.099, -0.072, 11.0), (-0.102, -0.090, 11.5),
    (-0.095, -0.097, 7.5), (0.080, 0.030, 6.0), (0.040, 0.100, 5.5), (0.075, -0.040, 9.0),
]
BIL = [  # (x, y, z, depth mm), mirrored
    (0.033, -0.093, 0.046, 6.0),   # supraorbital
    (0.033, -0.087, 0.000, 5.0),   # infraorbital
    (0.050, -0.075, -0.005, 6.5),  # zygomatic body: a soft cheekbone, not a round apple cheek
    (0.062, -0.030, -0.002, 7.0),  # zygomatic arch
    (0.060, -0.055, 0.035, 5.0),   # temple, a slight hollow behind the orbital rim
    (0.062, -0.020, 0.045, 7.5),   # temporalis
    (0.045, -0.072, -0.030, 13.5), # buccal
    (0.038, -0.088, -0.040, 11.5), # canine, nasolabial
    (0.052, -0.040, -0.040, 15.0), # masseter
    (0.047, -0.032, -0.074, 7.5),  # gonion: the jaw angle reads through
    (0.036, -0.066, -0.088, 8.0),  # mandibular border: a clear jaw line from gonion to chin
    (0.020, -0.095, -0.090, 10.0), # chin, lateral
    (0.055, 0.030, 0.080, 5.5), (0.045, 0.060, 0.020, 6.0),
]
L = [(0.0, y, z, d) for y, z, d in MID] + [(s * x, y, z, d) for x, y, z, d in BIL for s in (-1, 1)]
num = np.zeros(D.shape, np.float32); den = np.full(D.shape, 1e-4, np.float32)
SIG = 0.015
for x, y, z, d in L:
    w = np.exp(-((X - x) ** 2 + (Y - y) ** 2 + (Z - z) ** 2) / (2 * SIG * SIG)).astype(np.float32)
    num += w * d * 0.001; den += w
DEPTH = (num + 0.0055 * 1e-4) / den
# skin bridges the small relief of the bone: blur the distance before taking the depth off
def blur(A, r, passes=3):
    for _ in range(passes):
        for ax in range(3):
            c = np.cumsum(np.pad(A, [(r + 1, r) if a == ax else (0, 0) for a in range(3)], mode='edge'), axis=ax, dtype=np.float32)
            hi = [slice(None)] * 3; lo = [slice(None)] * 3
            hi[ax] = slice(2 * r + 1, None); lo[ax] = slice(0, -2 * r - 1)
            A = (c[tuple(hi)] - c[tuple(lo)]) / (2 * r + 1)
    return A.astype(np.float32)
F = blur(D, 3) - DEPTH
# closing: union with a heavily blurred copy. Hollows (temple, below the cheekbone, the sigmoid
# notch, under the jaw) fill the way muscle and fat fill them, while convex forms keep their shape.
# The chin and the labiomental fold are held out, so the chin stays exactly on the bone.
CHIN = np.exp(-((X / 0.022) ** 2 + ((Y + 0.105) / 0.020) ** 2 + ((Z + 0.078) / 0.022) ** 2)).astype(np.float32)
F = np.minimum(F, blur(F, 4, 3) + 0.0006 + 0.006 * CHIN)
# never thinner than 4.5 mm: the blur undercuts thin bone (the zygomatic arch), which would poke
# through the shell and punch holes in it at low Bone opacity
F = np.minimum(F, D - 0.0045)

# --- soft shapes (signed distances), merged with a smooth minimum
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def ellip(c, r):
    px, py, pz = (X - c[0]) / r[0], (Y - c[1]) / r[1], (Z - c[2]) / r[2]
    k0 = np.sqrt(px * px + py * py + pz * pz)
    k1 = np.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2)
    return (k0 * (k0 - 1) / np.maximum(k1, 1e-6)).astype(np.float32)
def capsule(a, b, ra, rb, sx=1.0):
    a, b = np.array(a), np.array(b); ba = b - a
    pa = [(X - a[0]) / sx, Y - a[1], Z - a[2]]; ba = np.array([ba[0] / sx, ba[1], ba[2]])
    h = np.clip((pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba @ ba), 0, 1)
    d = np.sqrt((pa[0] - ba[0] * h) ** 2 + (pa[1] - ba[1] * h) ** 2 + (pa[2] - ba[2] * h) ** 2)
    return (d - (ra + (rb - ra) * h)).astype(np.float32)
def plane(n, p):   # signed distance to a half space (inside where negative)
    n = np.array(n, float); n /= np.linalg.norm(n)
    return ((X - p[0]) * n[0] + (Y - p[1]) * n[1] + (Z - p[2]) * n[2]).astype(np.float32)

EYE_Z, EYE_Y, EYE_X, EYE_R = 0.020, -0.0795, 0.0325, 0.0120
S = []
for s in (-1, 1):
    ex = s * EYE_X
    S.append((ellip((ex, EYE_Y, EYE_Z), (EYE_R, EYE_R, EYE_R)), 0.0015))                           # globe
    S.append((ellip((ex, -0.083, EYE_Z + 0.002), (0.019, 0.0085, 0.0135)), 0.006))               # orbital fat and lids, fills the socket
    # upper lid: a shell a little larger than the globe, kept above the lid line
    S.append((smax(ellip((ex, EYE_Y, EYE_Z + 0.0005), (0.0133, 0.0133, 0.0133)), -plane((0, 0.25, 1), (ex, EYE_Y, EYE_Z + 0.001)), 0.0015), 0.002))
    # lower lid, thinner, below the lid line
    S.append((smax(ellip((ex, EYE_Y, EYE_Z), (0.0128, 0.0128, 0.0128)), plane((0, 0.3, 1), (ex, EYE_Y, EYE_Z - 0.0045)), 0.0015), 0.002))
    S.append((capsule((s * 0.016, -0.1035, 0.046), (s * 0.044, -0.0925, 0.044), 0.0030, 0.0022), 0.010))   # brow ridge, soft
    S.append((ellip((s * 0.0128, -0.1165, -0.0115), (0.0072, 0.0085, 0.0062)), 0.006))           # nostril wing
    S.append((ellip((s * 0.050, -0.036, -0.030), (0.011, 0.036, 0.036)), 0.016))                  # side of the face: masseter and parotid, low and to the back
    S.append((ellip((s * 0.042, -0.064, -0.040), (0.009, 0.015, 0.016)), 0.012))                  # buccal fat, small and low: a lean face
    S.append((capsule((s * 0.026, 0.010, -0.075), (s * 0.016, -0.022, -0.165), 0.0110, 0.0085), 0.022))  # sternocleidomastoid: a faint line inside the neck column, not a lump
    # ear: a tilted disc with a rolled rim and a hollow, between brow and nose base
    ec = np.array([s * 0.077, 0.004, 0.011])
    S.append((ellip(ec, (0.0045, 0.0145, 0.0285)), 0.004))
    rim = [(0.0, -0.010, 0.020), (0.0, 0.0, 0.027), (0.0, 0.010, 0.022), (0.0, 0.0145, 0.006), (0.0, 0.011, -0.012), (0.0, 0.002, -0.024)]
    for (dx, dy, dz), (dx2, dy2, dz2) in zip(rim[:-1], rim[1:]):
        S.append((capsule(ec + (s * 0.002, dy, dz), ec + (s * 0.002, dy2, dz2), 0.0024, 0.0024), 0.002))
S.append((capsule((0, -0.1055, 0.031), (0, -0.1305, -0.0015), 0.0042, 0.0062), 0.004))  # nasal dorsum, straight
S.append((ellip((0, -0.110, 0.004), (0.0125, 0.012, 0.022)), 0.006))                     # nasal side walls: a wedge, not a tube
S.append((ellip((0, -0.1300, -0.0050), (0.0088, 0.0085, 0.0078)), 0.005))               # tip
S.append((capsule((0, -0.1285, -0.0105), (0, -0.1165, -0.0190), 0.0040, 0.0048), 0.004))  # columella to subnasale
S.append((ellip((0, -0.1155, -0.0400), (0.0225, 0.0064, 0.0058)), 0.007))              # upper lip
S.append((ellip((0, -0.1135, -0.0555), (0.0200, 0.0066, 0.0060)), 0.007))              # lower lip
S.append((ellip((0, -0.1080, -0.0940), (0.020, 0.0100, 0.0110)), 0.010))              # chin pad
S.append((ellip((0, -0.042, -0.086), (0.040, 0.046, 0.021)), 0.014))                 # floor of the mouth and submandibular tissue: joins jaw and neck
# neck: an elliptical column that tapers towards the head and slopes back as it goes down
S.append((capsule((0, 0.000, -0.062), (0, 0.028, -0.210), 0.045, 0.050, sx=0.92), 0.016))
for d, k in S: F = smin(F, d, k) if k > 0 else np.minimum(F, d)
# closed mouth line: a shallow groove between the lips, not a slit
F = smax(F, -ellip((0, -0.1240, -0.0478), (0.0235, 0.0050, 0.0008)), 0.0012)
# eyelid line: a shallow groove where the lids meet
for s in (-1, 1):
    F = smax(F, -ellip((s * EYE_X, EYE_Y - EYE_R - 0.0015, EYE_Z - 0.0018), (0.0115, 0.0025, 0.0007)), 0.0008)
# ear hollow (concha)
for s in (-1, 1):
    F = smax(F, -ellip((s * 0.0815, 0.006, 0.006), (0.0030, 0.0075, 0.0110)), 0.0015)
# neck base
F = np.maximum(F, (-0.180 - Z).astype(np.float32))

# --- inside or outside: flood fill from the border through free space that is at least 2.2 mm
#     from the surface, then grow back by that much. Thin openings (between the lips, nostrils,
#     the lid line) cannot let the fill into the mouth, nose or orbits, so no inner surface wraps
#     the teeth or lines a socket; everything the fill does not reach becomes solid.
free = F > 0
core = F > 0.0022
out = np.zeros(F.shape, bool)
out[0, :, :] = out[-1, :, :] = out[:, 0, :] = out[:, -1, :] = out[:, :, 0] = out[:, :, -1] = True
out &= core
for _ in range(600):
    n = out.copy()
    n[1:] |= out[:-1]; n[:-1] |= out[1:]; n[:, 1:] |= out[:, :-1]; n[:, :-1] |= out[:, 1:]
    n[:, :, 1:] |= out[:, :, :-1]; n[:, :, :-1] |= out[:, :, 1:]
    n &= core
    if n.sum() == out.sum(): break
    out = n
for _ in range(int(np.ceil(0.0022 / VOX)) + 1):
    n = out.copy()
    n[1:] |= out[:-1]; n[:-1] |= out[1:]; n[:, 1:] |= out[:, :-1]; n[:, :-1] |= out[:, 1:]
    n[:, :, 1:] |= out[:, :, :-1]; n[:, :, :-1] |= out[:, :, 1:]
    out = n & free
F[(~out) & free] = -VOX   # sealed pockets become solid

g = openvdb.FloatGrid(background=float(16 * VOX)); g.transform = xform
g.copyFromArray(np.ascontiguousarray(F), ijk=tuple(int(v) for v in i0))
V, Tr, Q = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
me = bpy.data.meshes.new('Skin')
faces = [tuple(t) for t in Tr.tolist()] + [tuple(q) for q in Q.tolist()]
me.from_pydata(V.tolist(), [], faces); me.update()
sk = bpy.data.objects.new('Skin', me); bpy.context.collection.objects.link(sk)
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()

def mod(o, kind, **kw):
    m = o.modifiers.new('m', kind)
    for k, v in kw.items(): setattr(m, k, v)
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier=m.name)
mod(sk, 'SMOOTH', iterations=10, factor=0.5)
mod(sk, 'DECIMATE', ratio=min(1.0, 22000 / max(1, len(sk.data.polygons))))
smooth(sk); sk.data.name = 'Skin'
sk.data.materials.append(mat('Skin', (0.78, 0.58, 0.50, 0.35), 0.35, alpha=0.35))
print('skin verts', len(sk.data.vertices), 'faces', len(sk.data.polygons), tuple(round(x, 3) for x in sk.dimensions))
