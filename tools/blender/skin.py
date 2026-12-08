exec(open(__import__('os').path.expanduser('~/Documents/james-chin-portfolio/tools/blender/common.py')).read())
# Skin shell derived from the bone: remesh skull + mandible, grow 9 mm along the normals, then add
# the soft-tissue pads that real anatomy has over the bone (eyelids, nose, lips, masseter, temporalis).
if 'Skin' in bpy.data.objects: bpy.data.objects.remove(bpy.data.objects['Skin'], do_unlink=True)

def remesh(o, voxel):
    m=o.modifiers.new('r','REMESH'); m.mode='VOXEL'; m.voxel_size=voxel
    bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier=m.name)

def sm(o, n, f):
    m=o.modifiers.new('s','SMOOTH'); m.iterations=n; m.factor=f
    bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier=m.name)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]; bpy.ops.object.join()
    o=bpy.context.active_object; o.name=name; return o

# 1. bone copy (evaluated, so any existing shape keys sit at their basis values)
dg=bpy.context.evaluated_depsgraph_get()
copies=[]
for n in ('Skull','Mandible'):
    src=bpy.data.objects[n]
    me=bpy.data.meshes.new_from_object(src.evaluated_get(dg))
    o=bpy.data.objects.new('bone_'+n, me); bpy.context.collection.objects.link(o); copies.append(o)
bone=join(copies,'BoneShell')
remesh(bone, 0.0035)
d=bone.modifiers.new('d','DISPLACE'); d.strength=0.009; d.mid_level=0.0; d.direction='NORMAL'
bpy.context.view_layer.objects.active=bone; bpy.ops.object.modifier_apply(modifier=d.name)

# 2. soft-tissue pads
parts=[bone]
def P(*a, **k): parts.append(ell(*a, seg=32, ring=16, **k))
for s in (-1,1):
    P('lid',(s*0.029,-0.082,0.030),(0.023,0.019,0.019))                # eyelid / globe cover over the orbit
    P('temporalis',(s*0.062,-0.016,0.020),(0.013,0.040,0.028))          # fills the fossa above the arch
    P('malar',(s*0.058,-0.030,-0.006),(0.014,0.040,0.020))              # soft tissue under the arch
    P('masseter',(s*0.057,-0.006,-0.044),(0.013,0.030,0.034))           # over the ramus
    P('cheek_fill',(s*0.060,-0.022,-0.030),(0.013,0.034,0.030))        # buccal and masseter mass under the arch
    P('ear',(s*0.079,0.028,0.000),(0.008,0.022,0.030))
    P('wing',(s*0.013,-0.112,-0.018),(0.009,0.011,0.009))               # nostril wings
P('nose_block',(0,-0.102,-0.002),(0.016,0.020,0.030))                  # closes the nasal aperture
P('bridge',(0,-0.108,0.014),(0.0115,0.022,0.034)); P('tip',(0,-0.127,-0.011),(0.0145,0.016,0.0135))
P('ulip',(0,-0.101,-0.049),(0.024,0.010,0.0075)); P('llip',(0,-0.100,-0.066),(0.022,0.010,0.0085))
P('chinpad',(0,-0.098,-0.093),(0.024,0.013,0.018))                     # soft tissue over the mentum
P('throat',(0,-0.014,-0.100),(0.040,0.052,0.030))                      # submental and throat tissue under the jaw
for s in (-1,1):
    P('scm',(s*0.038,0.026,-0.112),(0.016,0.034,0.046))                 # neck muscle from the jaw angle to the neck
bpy.ops.mesh.primitive_cone_add(vertices=40,radius1=0.052,radius2=0.044,depth=0.11,location=(0,0.034,-0.125))
neck=bpy.context.active_object; neck.name='neck'; parts.append(neck)

sk=join(parts,'Skin')
remesh(sk, 0.0042)
sm(sk, 16, 0.7); sm(sk, 16, 0.7); sm(sk, 10, 0.5)

# 3. flatten the neck bottom, decimate, material
bm=bmesh.new(); bm.from_mesh(sk.data)
for v in bm.verts:
    if v.co.z< -0.178: v.co.z=-0.178
bm.to_mesh(sk.data); bm.free()
dc=sk.modifiers.new('d','DECIMATE'); dc.ratio=0.45
bpy.context.view_layer.objects.active=sk; bpy.ops.object.modifier_apply(modifier=dc.name)
smooth(sk)
sk.data.materials.clear()
sk.data.materials.append(mat('Skin',(0.78,0.58,0.50,0.35),0.35,alpha=0.35))
print('skin verts',len(sk.data.vertices), tuple(round(x,3) for x in sk.dimensions))
