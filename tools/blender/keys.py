exec(open(__import__('os').path.expanduser('~/Documents/james-chin-portfolio/tools/blender/common.py')).read())
# Shape keys for the planning studio. Run after skin.py, then ao.py and export.py.
#
# Every key is a displacement field defined on the bone. The mandible and the lower teeth take the
# same field, so the teeth stay seated under every key. The skin takes the field of the bone under
# it (see transfer below), so it follows the bone in every axis instead of having its own guess.
#
# Keys (Blender frame: front -Y, up +Z, +X is the subject's left), at influence 1:
#   Advance     chin block 10 mm forward (and 0.8 mm down)        Retract   chin block 6 mm back
#   Cleft       chin cleft groove (bone 2.4 mm, skin 5.5 mm)
#   ChinHeight  chin block 10 mm down (lengthens the lower face; negative shortens it)
#   ChinShift   chin block 10 mm to the subject's left (negative: right)
#   GonionL_X / GonionR_X   that jaw angle 10 mm outward (negative: inward)
#   GonionL_Y / GonionR_Y   that jaw angle 10 mm up (negative: down)
#   GonionL_Z / GonionR_Z   that jaw angle 10 mm forward (negative: back)
# The studio uses influences beyond 1 and below 0 (see src/hero3d/anatomy.ts for the ranges).
import math
import numpy as np
from mathutils.kdtree import KDTree
O = bpy.data.objects
# re-runnable: drop keys from an earlier pass first
for n in ('Mandible', 'Teeth_Lower', 'Skin'):
    if O[n].data.shape_keys: O[n].shape_key_clear()
# bake transforms so local == world
bpy.ops.object.select_all(action='DESELECT')
for n in ('Skull', 'Mandible', 'Skin', 'Teeth_Upper', 'Teeth_Lower'):
    o = O[n]; o.select_set(True); bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e: print('mod', n, m.name, e)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def ss(a, b, x):  # smoothstep, numpy
    t = np.clip((x - a) / (b - a), 0.0, 1.0); return t * t * (3 - 2 * t)

def cleft_region(co): return co.y < -0.098 and -0.112 < co.z < -0.074 and abs(co.x) < 0.016
# the skin is 1.8 mm voxels, then decimated: one local subdivision at the chin, or the chin cleft
# would be one or two vertices wide. Done once per skin mesh (the flag keeps keys.py re-runnable).
if not O['Skin'].get('chin_subdiv'):
    bm = bmesh.new(); bm.from_mesh(O['Skin'].data)
    ed = [e for e in bm.edges if all(cleft_region(v.co) for v in e.verts)]
    bmesh.ops.subdivide_edges(bm, edges=ed, cuts=1, use_grid_fill=True)
    bm.to_mesh(O['Skin'].data); bm.free(); O['Skin'].data.update()
    O['Skin']['chin_subdiv'] = True

# --- bone displacement fields: P is (n,3) Blender coordinates, each returns (n,3) metres
GON_Y, GON_Z = -0.031, -0.073   # gonion, both sides (scan.py puts them at about x ±0.046)

def chin_block(P):   # genioplasty segment: front-lower chin block
    x, y, z = P.T; return ss(-0.068, -0.080, z) * ss(-0.030, -0.062, y) * (1 - ss(0.020, 0.036, np.abs(x)))
def chin_tall(P):    # a longer transition, so a 10 mm vertical move compresses or stretches instead of folding
    x, y, z = P.T; return ss(-0.058, -0.090, z) * ss(-0.030, -0.062, y) * (1 - ss(0.024, 0.044, np.abs(x)))
def chin_side(P):    # the whole symphysis, for a lateral shift
    x, y, z = P.T; return ss(-0.060, -0.086, z) * ss(-0.026, -0.060, y) * (1 - ss(0.030, 0.056, np.abs(x)))
def gonion(P, s):    # one jaw angle: full within 10 mm, gone by 40 mm (sooner towards the teeth)
    x, y, z = P.T
    dy = (y - GON_Y) * np.where(y < GON_Y, 1.45, 1.0)
    r = np.sqrt(dy * dy + (z - GON_Z) ** 2)
    return ss(0.006, 0.022, s * x) * (1 - ss(0.010, 0.040, r))
def cleft_w(P, sx):
    x, y, z = P.T; return np.where(y > -0.088, 0.0, np.exp(-(x / sx) ** 2) * np.clip(1 - ((z + 0.094) / 0.016) ** 2, 0, None))

def vec(w, d): return w[:, None] * np.array(d)[None, :]
FIELDS = {
    'Advance':    lambda P: vec(chin_block(P), (0, -0.010, -0.0008)),
    'Retract':    lambda P: vec(chin_block(P), (0, 0.006, 0)),
    'ChinHeight': lambda P: vec(chin_tall(P), (0, 0, -0.010)),
    'ChinShift':  lambda P: vec(chin_side(P), (0.010, 0, 0)),
    'GonionL_X':  lambda P: vec(gonion(P, 1), (0.010, 0, 0)),
    'GonionL_Y':  lambda P: vec(gonion(P, 1), (0, 0, 0.010)),
    'GonionL_Z':  lambda P: vec(gonion(P, 1), (0, -0.010, 0)),
    'GonionR_X':  lambda P: vec(gonion(P, -1), (-0.010, 0, 0)),
    'GonionR_Y':  lambda P: vec(gonion(P, -1), (0, 0, 0.010)),
    'GonionR_Z':  lambda P: vec(gonion(P, -1), (0, -0.010, 0)),
}
ORDER = ['Advance', 'Retract', 'Cleft', 'ChinHeight', 'ChinShift',
         'GonionL_X', 'GonionL_Y', 'GonionL_Z', 'GonionR_X', 'GonionR_Y', 'GonionR_Z']

def coords(o):
    a = np.empty(len(o.data.vertices) * 3, np.float64); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)

def write_keys(o, deltas):
    o.shape_key_add(name='Basis', from_mix=False)
    base = coords(o)
    for name in ORDER:
        k = o.shape_key_add(name=name, from_mix=False); k.slider_min = -2.0; k.slider_max = 2.0
        # deltas under 0.05 mm are noise from the falloffs; zero runs compress to almost nothing in the GLB
        d = np.where(np.linalg.norm(deltas[name], axis=1)[:, None] < 5e-5, 0.0, deltas[name])
        k.data.foreach_set('co', (base + d).astype(np.float32).ravel())

# --- bone and lower teeth: the fields themselves
for n in ('Mandible', 'Teeth_Lower'):
    P = coords(O[n])
    d = {k: f(P) for k, f in FIELDS.items()}
    d['Cleft'] = vec(cleft_w(P, 0.0036), (0, 0.0024, 0))
    write_keys(O[n], d)

# --- skin: transfer from the bone under it. Each skin vertex takes a distance-weighted mean of the
# displacement of its nearest bone points (skull and upper teeth count as fixed), fading out where
# the tissue is thicker than about 14 mm, then the field is relaxed over the skin's edges so it has
# no lumps. Bone and skin therefore move together and the bone cannot push through the shell.
bone_P, bone_D = [], {k: [] for k in FIELDS}
for n in ('Mandible', 'Teeth_Lower', 'Skull', 'Teeth_Upper'):
    P = coords(O[n]); bone_P.append(P)
    for k, f in FIELDS.items(): bone_D[k].append(f(P) if n in ('Mandible', 'Teeth_Lower') else np.zeros_like(P))
bone_P = np.concatenate(bone_P); bone_D = {k: np.concatenate(v) for k, v in bone_D.items()}
kd = KDTree(len(bone_P))
for i, p in enumerate(bone_P): kd.insert(p, i)
kd.balance()
SP = coords(O['Skin']); K = 32
idx = np.zeros((len(SP), K), np.int64); dist = np.zeros((len(SP), K))
for i, p in enumerate(SP):
    hits = kd.find_n(p, K)
    for j, (_, bi, d) in enumerate(hits): idx[i, j] = bi; dist[i, j] = d
d0 = dist[:, :1]
g = np.exp(-((dist - d0) ** 2) / (2 * 0.006 ** 2))
g /= g.sum(1, keepdims=True)
att = np.exp(-np.maximum(0, d0[:, 0] - 0.014) ** 2 / (2 * 0.010 ** 2))
ed = np.empty(len(O['Skin'].data.edges) * 2, np.int64); O['Skin'].data.edges.foreach_get('vertices', ed); ed = ed.reshape(-1, 2)
deg = np.bincount(ed.ravel(), minlength=len(SP)).astype(np.float64)[:, None]
def relax(D, it=40, f=0.5):
    for _ in range(it):
        acc = np.zeros_like(D); np.add.at(acc, ed[:, 0], D[ed[:, 1]]); np.add.at(acc, ed[:, 1], D[ed[:, 0]])
        D = D + f * (acc / np.maximum(deg, 1) - D)
    return D
sd = {}
for k in FIELDS:
    D = (bone_D[k][idx] * g[:, :, None]).sum(1) * att[:, None]
    sd[k] = relax(D)
sd['Cleft'] = vec(cleft_w(SP, 0.0048), (0, 0.0055, 0))   # deeper and narrower on the skin so it reads through the shell
# A setback is the one move where the skin must not copy the bone: the chin block reaches up to the
# labiomental fold, and a fold that went back with it would deepen, when a setback flattens it. The
# soft-tissue chin pad follows in full; the fold above it only partly. (The bone moves away from the
# shell here, so it cannot push through it.)
def retract_skin(P):
    x, y, z = P.T; return ss(-0.074, -0.094, z) * ss(-0.035, -0.070, y) * (1 - ss(0.026, 0.046, np.abs(x)))
sd['Retract'] = relax(vec(retract_skin(SP), (0, 0.006, 0)))
write_keys(O['Skin'], sd)

for n in ('Mandible', 'Teeth_Lower', 'Skin'):
    print(n, [k.name for k in O[n].data.shape_keys.key_blocks])
mv = min((v for v in O['Mandible'].data.vertices if abs(v.co.x) < 0.004 and v.co.z < -0.075), key=lambda v: v.co.y)
print('pogonion', tuple(round(x, 4) for x in mv.co))
