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

# --- tissue depth field (metres): landmark depths blended with Gaussian weights
MID = [  # (y, z, depth mm) on the midline
    (-0.002, 0.116, 5.0), (-0.095, 0.075, 4.5), (-0.103, 0.052, 5.5), (-0.100, 0.040, 6.5),
    (-0.115, 0.022, 3.0), (-0.106, -0.022, 12.5), (-0.109, -0.040, 13.0), (-0.108, -0.056, 14.0),
    (-0.100, -0.074, 11.0), (-0.102, -0.090, 11.5), (-0.090, -0.099, 7.5), (0.085, 0.030, 6.0),
    (0.040, 0.100, 5.5),
]
BIL = [  # (x, y, z, depth mm), mirrored
    (0.033, -0.095, 0.050, 7.0), (0.033, -0.088, 0.008, 8.5), (0.052, -0.072, 0.000, 10.0),
    (0.062, -0.020, -0.008, 9.0), (0.062, 0.000, 0.012, 10.0), (0.050, -0.080, 0.030, 6.0),
    (0.062, -0.035, 0.045, 10.0), (0.060, -0.020, 0.028, 12.0), (0.045, -0.060, -0.018, 22.0), (0.047, -0.034, -0.071, 12.0), (0.037, -0.070, -0.030, 22.0),
    (0.050, -0.047, -0.048, 19.0), (0.036, -0.066, -0.080, 17.0), (0.052, -0.028, -0.038, 17.0),
    (0.020, -0.097, -0.085, 10.0), (0.055, 0.030, 0.080, 5.5), (0.045, 0.060, 0.020, 6.0),
    (0.020, -0.105, -0.030, 13.0),
]
L = [(0.0, y, z, d) for y, z, d in MID] + [(s * x, y, z, d) for x, y, z, d in BIL for s in (-1, 1)]
num = np.zeros(D.shape, np.float32); den = np.full(D.shape, 1e-4, np.float32)
SIG = 0.016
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

# --- soft shapes (signed distances), merged with a smooth minimum
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def ellip(c, r):
    px, py, pz = (X - c[0]) / r[0], (Y - c[1]) / r[1], (Z - c[2]) / r[2]
    k0 = np.sqrt(px * px + py * py + pz * pz)
    k1 = np.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2)
    return (k0 * (k0 - 1) / np.maximum(k1, 1e-6)).astype(np.float32)
def capsule(a, b, ra, rb):
    a, b = np.array(a), np.array(b); ba = b - a
    pa = [X - a[0], Y - a[1], Z - a[2]]
    h = np.clip((pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba @ ba), 0, 1)
    d = np.sqrt((pa[0] - ba[0] * h) ** 2 + (pa[1] - ba[1] * h) ** 2 + (pa[2] - ba[2] * h) ** 2)
    return (d - (ra + (rb - ra) * h)).astype(np.float32)
S = []
for s in (-1, 1):
    S.append((ellip((s * 0.033, -0.077, 0.028), (0.0125, 0.0125, 0.0120)), 0.004))   # eyeball
    S.append((ellip((s * 0.031, -0.084, 0.036), (0.016, 0.008, 0.009)), 0.006))      # upper lid fold
    S.append((ellip((s * 0.0125, -0.122, -0.010), (0.0100, 0.0110, 0.0080)), 0.008))  # nostril wing
    S.append((ellip((s * 0.077, 0.010, 0.004), (0.0055, 0.018, 0.029)), 0.002))     # ear
    S.append((ellip((s * 0.036, 0.022, -0.110), (0.017, 0.030, 0.048)), 0.010))     # sternocleidomastoid
S.append((capsule((0, -0.107, 0.036), (0, -0.131, 0.002), 0.0060, 0.0085), 0.005))   # nasal dorsum
S.append((ellip((0, -0.133, -0.004), (0.0120, 0.0110, 0.0105)), 0.005))             # nasal tip
S.append((capsule((0, -0.130, -0.010), (0, -0.114, -0.019), 0.0060, 0.0075), 0.005))  # columella
S.append((ellip((0, -0.117, -0.039), (0.023, 0.0075, 0.0068)), 0.005))              # upper lip
S.append((ellip((0, -0.115, -0.055), (0.021, 0.0080, 0.0075)), 0.005))              # lower lip
S.append((capsule((0, 0.020, -0.050), (0, 0.032, -0.205), 0.048, 0.050), 0.012))    # neck
S.append((ellip((0, -0.030, -0.094), (0.036, 0.042, 0.016)), 0.012))                # submental, throat
S.append((ellip((0, 0.005, 0.040), (0.058, 0.075, 0.060)), 0.0))                    # brain case core
for d, k in S: F = smin(F, d, k) if k > 0 else np.minimum(F, d)
# mouth line between the lips
F = smax(F, -ellip((0, -0.128, -0.0465), (0.024, 0.010, 0.0012)), 0.0015)
# neck base
F = np.maximum(F, (-0.178 - Z).astype(np.float32))

# --- flood fill from the border: anything not reachable from outside is inside
out = np.zeros(F.shape, bool); free = F > 0
out[0, :, :] = out[-1, :, :] = out[:, 0, :] = out[:, -1, :] = out[:, :, 0] = out[:, :, -1] = True
out &= free
for _ in range(400):
    n = out.copy()
    n[1:] |= out[:-1]; n[:-1] |= out[1:]; n[:, 1:] |= out[:, :-1]; n[:, :-1] |= out[:, 1:]
    n[:, :, 1:] |= out[:, :, :-1]; n[:, :, :-1] |= out[:, :, 1:]
    n &= free
    if n.sum() == out.sum(): break
    out = n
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
mod(sk, 'DECIMATE', ratio=min(1.0, 15000 / max(1, len(sk.data.polygons))))
smooth(sk); sk.data.name = 'Skin'
sk.data.materials.append(mat('Skin', (0.78, 0.58, 0.50, 0.35), 0.35, alpha=0.35))
print('skin verts', len(sk.data.vertices), 'faces', len(sk.data.polygons), tuple(round(x, 3) for x in sk.dimensions))
