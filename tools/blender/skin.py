exec(open(__import__('os').path.expanduser('~/Documents/james-chin-portfolio/tools/blender/common.py')).read())
for n in ('Skin',):
    if n in bpy.data.objects: bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)
parts=[]
def P(*a, **k): parts.append(ell(*a, seg=32, ring=16, **k))
# cranial vault + face mass (bone + ~9 mm soft tissue)
P('v',(0,0.020,0.058),(0.078,0.093,0.074)); P('occ',(0,0.072,0.022),(0.058,0.050,0.056))
P('face',(0,-0.064,-0.016),(0.062,0.052,0.074))
for s in (-1,1):
    P('cheek',(s*0.048,-0.060,-0.028),(0.021,0.030,0.026))
    P('ear',(s*0.078,0.026,0.000),(0.008,0.024,0.032))
    P('jawang',(s*0.056,0.016,-0.070),(0.020,0.040,0.034))
    P('wing',(s*0.013,-0.113,-0.020),(0.009,0.011,0.009))
P('brow',(0,-0.082,0.046),(0.054,0.016,0.013))
# nose
P('bridge',(0,-0.108,0.014),(0.0115,0.025,0.036)); P('tip',(0,-0.128,-0.011),(0.0145,0.016,0.0135))
# lips and mouth region
P('ulip',(0,-0.100,-0.049),(0.024,0.010,0.0075)); P('llip',(0,-0.099,-0.066),(0.022,0.010,0.0085))
# chin pad over the mentum (soft tissue, wraps pogonion at about y -0.102)
P('chinpad',(0,-0.094,-0.094),(0.030,0.019,0.024))
# neck
bpy.ops.mesh.primitive_cone_add(vertices=40,radius1=0.052,radius2=0.044,depth=0.11,location=(0,0.034,-0.125)); neck=bpy.context.active_object; neck.name='neck'; parts.append(neck)
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active=parts[0]; bpy.ops.object.join()
sk=bpy.context.active_object; sk.name='Skin'
r=sk.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=0.0034
bpy.ops.object.modifier_apply(modifier=r.name)
for i in range(2):
    s=sk.modifiers.new('s','SMOOTH'); s.iterations=14; s.factor=0.7
    bpy.ops.object.modifier_apply(modifier=s.name)
# flatten neck bottom
bm=bmesh.new(); bm.from_mesh(sk.data)
for v in bm.verts:
    if v.co.z< -0.178: v.co.z=-0.178
bm.to_mesh(sk.data); bm.free()
d=sk.modifiers.new('d','DECIMATE'); d.ratio=0.45
bpy.ops.object.modifier_apply(modifier=d.name)
smooth(sk)
sk.data.materials.append(mat('Skin',(0.78,0.58,0.50,0.35),0.35,alpha=0.35))
print('skin verts',len(sk.data.vertices), tuple(round(x,3) for x in sk.dimensions))
