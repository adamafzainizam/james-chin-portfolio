# Per-vertex shading data for the bone, as a vertex colour (exports as COLOR_0, multiplied into
# the material colour in three). Run after keys.py and before export.py.
#   - ambient occlusion: cosine-weighted hemisphere rays against skull, mandible and teeth, so
#     orbits, nasal aperture, foramina, sutures and the jaw joint get contact shadow;
#   - cavity: a curvature term from the one-ring, so crests read lighter and grooves darker;
#   - tint: a slow warm/cool drift like real dry bone (yellower at the face and base, paler vault).
import bpy, math, random
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

OCCLUDERS = ('Skull', 'Mandible', 'Teeth_Upper', 'Teeth_Lower')
TARGETS = ('Skull', 'Mandible', 'Teeth_Upper', 'Teeth_Lower')
RAYS, MAXD = 48, 0.030

dg = bpy.context.evaluated_depsgraph_get()
verts, tris = [], []
for n in OCCLUDERS:
    ev = bpy.data.objects[n].evaluated_get(dg)
    me = ev.to_mesh(); me.calc_loop_triangles()
    off = len(verts)
    verts += [ev.matrix_world @ v.co for v in me.vertices]
    tris += [tuple(off + i for i in t.vertices) for t in me.loop_triangles]
    ev.to_mesh_clear()
tree = BVHTree.FromPolygons(verts, tris)

rng = random.Random(7)
# one fixed set of cosine-weighted directions in tangent space, rotated per vertex
DIRS = []
for i in range(RAYS):
    u1, u2 = (i + rng.random()) / RAYS, rng.random()
    r, phi = math.sqrt(u1), 2 * math.pi * u2
    DIRS.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1 - u1))))

def value_noise(p, f):
    # cheap smooth 3D noise from a few sines, enough for a slow tint drift
    x, y, z = p.x * f, p.y * f, p.z * f
    return (math.sin(x * 1.7 + 1.3 * math.sin(y * 2.3)) + math.sin(y * 1.9 + 1.1 * math.sin(z * 2.9)) +
            math.sin(z * 2.1 + 1.2 * math.sin(x * 1.6))) / 3

for n in TARGETS:
    o = bpy.data.objects[n]; me = o.data
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    attr = me.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
    nv = len(me.vertices)
    co = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    nr = np.empty(nv * 3, np.float32); me.vertices.foreach_get('normal', nr); nr = nr.reshape(-1, 3)
    # cavity: mean offset of the one-ring along the normal, normalised by edge length
    acc = np.zeros(nv); cnt = np.zeros(nv); el = np.zeros(nv)
    ev_ = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get('vertices', ev_); ev_ = ev_.reshape(-1, 2)
    a, b = ev_[:, 0], ev_[:, 1]; d = co[b] - co[a]; L = np.linalg.norm(d, axis=1) + 1e-9
    np.add.at(acc, a, np.einsum('ij,ij->i', d, nr[a]) / L); np.add.at(acc, b, np.einsum('ij,ij->i', -d, nr[b]) / L)
    np.add.at(cnt, a, 1); np.add.at(cnt, b, 1)
    cav = -acc / np.maximum(cnt, 1)          # >0 on crests, <0 in grooves
    cav = np.clip(cav / (np.percentile(np.abs(cav), 95) + 1e-9), -1, 1)
    out = np.zeros((nv, 4), np.float32)
    for i in range(nv):
        nrm = Vector(nr[i]).normalized()
        t = nrm.cross(Vector((0, 0, 1)) if abs(nrm.z) < 0.9 else Vector((1, 0, 0))).normalized()
        bt = nrm.cross(t)
        p = Vector(co[i]) + nrm * 0.0005
        occ = 0.0
        for x, y, z in DIRS:
            hit = tree.ray_cast(p, t * x + bt * y + nrm * z, MAXD)
            if hit[0] is not None: occ += 1.0 - hit[3] / MAXD
        ao = 1.0 - occ / RAYS
        k = max(0.0, min(1.0, (ao - 0.25) / 0.75)) ** 1.2
        shade = (0.26 + 0.74 * k) * (1.0 + 0.16 * cav[i])
        pv = Vector(co[i]); tn = value_noise(pv, 38.0)
        warm = 0.5 + 0.5 * tn
        r = shade * (1.0 + 0.02 * warm); g = shade * (0.985 - 0.01 * warm); bl = shade * (0.95 - 0.05 * warm)
        if n.startswith('Teeth'): r, g, bl = shade * 1.0, shade * 0.99, shade * 0.95
        out[i] = (min(1, r), min(1, g), min(1, bl), 1.0)
    attr.data.foreach_set('color', out.ravel())
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = list(me.color_attributes).index(attr)
    print(n, 'shade min/mean', round(float(out[:, 0].min()), 2), round(float(out[:, 0].mean()), 2))
