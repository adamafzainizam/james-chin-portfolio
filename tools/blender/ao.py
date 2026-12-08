# Per-vertex ambient occlusion for the bone, as a vertex colour (exports as COLOR_0).
# Run after keys.py and before export.py. Ray casts the hemisphere above each vertex against
# skull + mandible + teeth, so orbits, nasal aperture, arch and jaw joint get contact shadow.
import bpy, math, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree

OCCLUDERS = ('Skull', 'Mandible', 'Teeth_Upper', 'Teeth_Lower')
TARGETS = ('Skull', 'Mandible')
RAYS, MAXD = 40, 0.035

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
def hemi(normal):
    # cosine-weighted direction around the normal
    u1, u2 = rng.random(), rng.random()
    r, phi = math.sqrt(u1), 2 * math.pi * u2
    x, y, z = r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1 - u1))
    t = normal.cross(Vector((0, 0, 1)) if abs(normal.z) < 0.9 else Vector((1, 0, 0))).normalized()
    b = normal.cross(t)
    return (t * x + b * y + normal * z).normalized()

for n in TARGETS:
    o = bpy.data.objects[n]; me = o.data
    me.calc_normals_split() if hasattr(me, 'calc_normals_split') else None
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    attr = me.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
    for i, v in enumerate(me.vertices):
        nrm = (o.matrix_world.to_3x3() @ v.normal).normalized()
        p = o.matrix_world @ v.co + nrm * 0.0006
        occ = 0.0
        for _ in range(RAYS):
            hit = tree.ray_cast(p, hemi(nrm), MAXD)
            if hit[0] is not None: occ += 1.0 - hit[3] / MAXD
        ao = 1.0 - occ / RAYS
        k = max(0.0, min(1.0, (ao - 0.30) / 0.70))
        val = 0.32 + 0.68 * k
        attr.data[i].color = (val, val, val, 1.0)
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = list(me.color_attributes).index(attr)
    vals = [attr.data[i].color[0] for i in range(len(me.vertices))]
    print(n, 'AO min/mean', round(min(vals), 2), round(sum(vals) / len(vals), 2))
