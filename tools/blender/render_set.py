# Selected Work plates. Run after render_rig.py, in the same Blender session (never save head.blend
# afterwards: the rig adds render-only shape keys). Each call: exec this file, then render_all()
# or render(slug, 'before'|'after', res).
#
# Framing: the whole head and neck with margin, so the profile and the chin change read at a
# glance. Marks (thin coral, no text): profile and three-quarter plates get a vertical reference
# line through the 'before' soft-tissue pogonion on both plates, plus a dot on the current one, so
# the advance reads as the gap between dot and line; front plates get the facial midline. Marks are
# moved along their view rays onto a plane near the camera, so they sit exactly over the anatomy in
# the image and are never hidden by it. Renders have a transparent film; convert.sh flattens them
# onto the page's ground colour.
import bpy, os, time, math
from mathutils import Vector
O = bpy.data.objects; scene = bpy.context.scene
OUT = os.path.expanduser('~/Documents/james-chin-portfolio/tools/renders')
os.makedirs(OUT, exist_ok=True)
scene.eevee.taa_render_samples = 128
for n in ('Mandible', 'Teeth_Lower', 'Skin'):
    kb = O[n].data.shape_keys.key_blocks
    kb['JawWidth'].slider_min = -1.0
    if 'Asym' in kb: kb['Asym'].slider_min = -1.0
    kb['Cleft'].slider_max = 2.0   # the plate exaggerates the chin cleft a little so it reads at page size

TARGET = Vector((0, -0.025, -0.032))
CAMS = {  # name: (camera location, lens mm); about 0.36 m of height in frame at 1600 x 2000
    'profile': (Vector((-0.95, -0.025, -0.020)), 95),
    'front':   (Vector((-0.03, -0.95, -0.050)), 95),   # nearly on-axis and a little low; the key light rakes the chin cleft
    'threeq':  (Vector((-0.67, -0.67, -0.020)), 95),
}
# slug: (camera, before keys, after keys, coral fracture line on the before plate, marks)
PROJECTS = {
    'six-millimetres': ('profile', {'Retract': 0.67}, {'Advance': 0.2}, False, 'pog'),
    'midline':         ('front',   {}, {'Cleft': 1.6}, False, 'mid-open'),
    'revolving-door':  ('front',   {'Asym': -1.0, 'Fracture': 1.0}, {}, True, 'mid'),
    'durian':          ('threeq',  {'Retract': 0.5, 'Fracture': 0.7}, {'Advance': 0.3}, True, 'pog'),
}

def setstate(vals):
    for n in ('Mandible', 'Teeth_Lower', 'Skin'):
        kb = O[n].data.shape_keys.key_blocks
        for k in kb:
            if k.name != 'Basis': k.value = 0.0
        for k, v in vals.items():
            if k in kb: kb[k].value = v
    bpy.context.view_layer.update()

def coral_mat():
    m = bpy.data.materials.get('Coral') or bpy.data.materials.new('Coral'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (0.94, 0.30, 0.17, 1); em.inputs['Strength'].default_value = 2.2
    out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], out.inputs['Surface'])
    return m

def drop(name):
    o = O.get(name)
    if o: bpy.data.objects.remove(o, do_unlink=True)

def tube(name, pts, radius):
    drop(name)
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = radius; cu.bevel_resolution = 2
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts): p.co = (q.x, q.y, q.z, 1)
    ob = bpy.data.objects.new(name, cu); scene.collection.objects.link(ob)
    cu.materials.append(coral_mat()); return ob

def dot(name, at, radius):
    drop(name)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=at, segments=24, ring_count=12)
    o = bpy.context.active_object; o.name = name; o.data.materials.append(coral_mat()); return o

def soft_pogonion():
    # most anterior soft-tissue point on the chin, in the posed state
    dg = bpy.context.evaluated_depsgraph_get(); ev = O['Skin'].evaluated_get(dg); me = ev.to_mesh()
    best = None
    for v in me.vertices:
        c = v.co
        if -0.105 < c.z < -0.078 and abs(c.x) < 0.012 and (best is None or c.y < best.y): best = c.copy()
    ev.to_mesh_clear(); return best

def onto_near_plane(p, cam, k=0.82):
    # same view ray, moved to k of the way from the camera to the target's depth
    d = (TARGET - cam).normalized(); t = k * (TARGET - cam).dot(d) / max(1e-6, (p - cam).dot(d))
    return cam + (p - cam) * t

def marks(kind, cam, ref):
    for n in ('RefLine', 'PogDot'): drop(n)
    if kind == 'pog':
        cur = soft_pogonion()
        a = Vector((0, ref.y, ref.z + 0.040)); b = Vector((0, ref.y, ref.z - 0.030))
        tube('RefLine', [onto_near_plane(a, cam), onto_near_plane(b, cam)], 0.00042)
        dot('PogDot', onto_near_plane(cur, cam), 0.0017)
    elif kind == 'mid':
        a = Vector((0, -0.12, 0.060)); b = Vector((0, -0.12, -0.135))
        tube('RefLine', [onto_near_plane(a, cam), onto_near_plane(b, cam)], 0.00036)
    elif kind == 'mid-open':
        # the midline above the mouth and below the chin, open over the chin so the chin cleft shows
        a = Vector((0, -0.12, 0.060)); b = Vector((0, -0.12, -0.030))
        tube('RefLine', [onto_near_plane(a, cam), onto_near_plane(b, cam)], 0.00036)
        a = Vector((0, -0.12, -0.112)); b = Vector((0, -0.12, -0.135))
        tube('PogDot', [onto_near_plane(a, cam), onto_near_plane(b, cam)], 0.00036)

def fracture_line(on):
    drop('FractureLine')
    if not on: return
    # Trace the front of the posed mandible along the step of the Fracture key (x about 10 mm right
    # of the midline), with a slight zigzag, and lay a thin coral tube on it.
    dg = bpy.context.evaluated_depsgraph_get(); mn = O['Mandible'].evaluated_get(dg)
    pts = []
    for i in range(26):
        z = -0.066 - i * 0.0013
        x = 0.0100 + (0.0007 if i % 2 else -0.0007) + 0.002 * (i / 25)
        ok, loc, nrm, _ = mn.ray_cast(Vector((x, -0.2, z)), Vector((0, 1, 0)))
        if ok: pts.append(loc + nrm * 0.0004)
    tube('FractureLine', pts, 0.00045)

def place_lights(cam):
    # key above and to one side of the camera, fill low on the other side, rim behind the head
    fwd = (TARGET - cam).normalized(); up = Vector((0, 0, 1)); side = fwd.cross(up).normalized()
    rake = 0.62 if abs(fwd.y) > 0.9 else 0.40   # front views: a more raking key, so the chin cleft and the chin shift model
    O['Key'].location = TARGET - fwd * 0.50 - side * rake + up * 0.38
    O['Fill'].location = TARGET - fwd * 0.60 + side * 0.45 - up * 0.10
    O['Rim'].location = TARGET + fwd * 0.50 + side * 0.25 + up * 0.25

def render(slug, which, res=(1600, 2000), tag=''):
    camname, before, after, crack, kind = PROJECTS[slug]
    loc, lens = CAMS[camname]
    O['Cam'].location = loc; O['Target'].location = TARGET; O['Cam'].data.lens = lens
    place_lights(loc)
    setstate(before); ref = soft_pogonion()
    setstate(before if which == 'before' else after)
    marks(kind, loc, ref)
    fracture_line(crack and which == 'before')
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = f'{OUT}/{slug}-{which}{tag}.png'
    t = time.time(); bpy.ops.render.render(write_still=True)
    print(slug, which, res, round(time.time() - t, 1), 's')

def render_all(res=(1600, 2000), tag=''):
    for slug in PROJECTS:
        for which in ('before', 'after'): render(slug, which, res, tag)
