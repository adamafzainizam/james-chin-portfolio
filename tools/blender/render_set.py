# Selected Work plates. Run after render_rig.py, in the same Blender session (never save head.blend
# afterwards: the rig adds render-only shape keys). Each call: exec this file, then render_all()
# or render(slug, 'before'|'after', res).
import bpy, os, time, math
from mathutils import Vector
O = bpy.data.objects; scene = bpy.context.scene
OUT = os.path.expanduser('~/Documents/james-chin-portfolio/tools/renders')
os.makedirs(OUT, exist_ok=True)
scene.eevee.taa_render_samples = 128   # clean teeth edges and orbit floors
for n in ('Mandible', 'Teeth_Lower', 'Skin'):
    kb = O[n].data.shape_keys.key_blocks
    kb['JawWidth'].slider_min = -1.0
    if 'Asym' in kb: kb['Asym'].slider_min = -1.0

CAMS = {  # name: (camera location, target, lens mm); framed on the lower face
    'profile':  ((-0.80, -0.060, -0.060), (0, -0.060, -0.060), 95),
    'front':    ((-0.12, -0.78, -0.100), (0, -0.092, -0.068), 105),   # slightly low and off-axis, so the chin cleft catches light
    'threeq':   ((-0.56, -0.56, -0.060), (0, -0.075, -0.060), 95),
    'threeq_r': ((0.56, -0.56, -0.060), (0, -0.075, -0.060), 95),
}
# slug: (camera, before keys, after keys, coral fracture line on the before plate)
PROJECTS = {
    'six-millimetres': ('profile',  {'Retract': 0.67}, {'Advance': 0.2}, False),
    'midline':         ('front',    {}, {'Cleft': 1.0}, False),
    'revolving-door':  ('threeq_r', {'Asym': -0.8, 'Fracture': 1.0}, {}, True),
    'durian':          ('threeq',   {'Retract': 0.5, 'Fracture': 0.7}, {'Advance': 0.3}, True),
}

def setstate(vals):
    for n in ('Mandible', 'Teeth_Lower', 'Skin'):
        kb = O[n].data.shape_keys.key_blocks
        for k in kb:
            if k.name != 'Basis': k.value = 0.0
        for k, v in vals.items():
            if k in kb: kb[k].value = v

def coral_mat():
    m = bpy.data.materials.get('Coral') or bpy.data.materials.new('Coral'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (0.87, 0.17, 0.08, 1); em.inputs['Strength'].default_value = 3.0
    out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], out.inputs['Surface'])
    return m

def fracture_line(on):
    old = O.get('FractureLine')
    if old: bpy.data.objects.remove(old, do_unlink=True)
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
    cu = bpy.data.curves.new('FractureLine', 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = 0.00045; cu.bevel_resolution = 2
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts): p.co = (q.x, q.y, q.z, 1)
    ob = bpy.data.objects.new('FractureLine', cu); scene.collection.objects.link(ob)
    cu.materials.append(coral_mat())

def render(slug, which, res=(1600, 2000), tag=''):
    cam, before, after, crack = PROJECTS[slug]
    loc, tg, lens = CAMS[cam]
    O['Cam'].location = loc; O['Target'].location = tg; O['Cam'].data.lens = lens
    setstate(before if which == 'before' else after)

    fracture_line(crack and which == 'before')
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = f'{OUT}/{slug}-{which}{tag}.png'
    t = time.time(); bpy.ops.render.render(write_still=True)
    print(slug, which, res, round(time.time() - t, 1), 's')

def render_all(res=(1600, 2000), tag=''):
    for slug in PROJECTS:
        for which in ('before', 'after'): render(slug, which, res, tag)
