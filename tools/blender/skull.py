exec(open('~/james-chin-portfolio/tools/blender/common.py').read())
clear_scene()

# ---- SKULL (cranium + maxilla), front = -Y ----
cr = ell('Skull',(0,0.020,0.058),(0.068,0.083,0.064))
occ = ell('occ',(0,0.070,0.022),(0.050,0.040,0.046)); bool_op(cr,occ,'UNION')
face = ell('f',(0,-0.066,-0.012),(0.052,0.042,0.062)); bool_op(cr,face,'UNION')
brow = ell('b',(0,-0.074,0.043),(0.052,0.016,0.012)); bool_op(cr,brow,'UNION')
bpy.ops.mesh.primitive_cube_add(size=1,location=(0,-0.07,-0.072)); alv=bpy.context.active_object; alv.scale=(0.3,0.12,0.044)
bpy.ops.object.transform_apply(scale=True); bool_op(cr,alv,'DIFFERENCE')   # flat alveolar ridge at z=-0.050
cut = None
bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0.02,-0.032)); cut=bpy.context.active_object; cut.scale=(0.4,0.14,0.05)
bpy.ops.object.transform_apply(scale=True); bool_op(cr,cut,'DIFFERENCE')   # cranial base, keeps maxilla in front
for s in (-1,1):
    z=ell('z',(s*0.052,-0.066,-0.004),(0.013,0.026,0.016)); bool_op(cr,z,'UNION')
    a=ell('a',(s*0.066,-0.030,0.002),(0.006,0.036,0.008)); bool_op(cr,a,'UNION')
    e=ell('o',(s*0.029,-0.084,0.030),(0.018,0.022,0.016)); bool_op(cr,e,'DIFFERENCE')
n=ell('n',(0,-0.100,-0.014),(0.0115,0.024,0.026)); bool_op(cr,n,'DIFFERENCE')
bpy.context.view_layer.objects.active=cr
r=cr.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=0.0030
bpy.ops.object.modifier_apply(modifier=r.name)
s=cr.modifiers.new('s','SMOOTH'); s.iterations=6; s.factor=0.6
bpy.ops.object.modifier_apply(modifier=s.name)
smooth(cr)
cr.data.materials.append(mat('Bone',(0.82,0.78,0.68,1),0.55))
print('skull verts',len(cr.data.vertices), tuple(round(x,3) for x in cr.dimensions))

# ---- MANDIBLE via skin modifier on a half-polyline, mirrored ----
pts = [  # (x,y,z, rx, ry)  right side, x>0 ; last on midline
 ( 0.050,-0.004,-0.006, .006,.006),  #0 coronoid tip
 ( 0.055, 0.020,-0.004, .010,.009),  #1 condyle
 ( 0.055, 0.015,-0.034, .009,.009),  #2 ramus top-merge
 ( 0.057, 0.028,-0.076, .012,.011),  #3 gonion
 ( 0.045,-0.018,-0.083, .013,.013),  #4 body
 ( 0.027,-0.064,-0.085, .0145,.0145),#5 mental foramen
 ( 0.000,-0.090,-0.084, .0150,.0160),#6 symphysis (midline)
 ( 0.000,-0.097,-0.091, .0135,.0135),#7 menton / chin point
]
edges=[(0,2),(1,2),(2,3),(3,4),(4,5),(5,6),(6,7)]
me=bpy.data.meshes.new('Mandible'); me.from_pydata([p[:3] for p in pts],edges,[]); me.update()
mn=bpy.data.objects.new('Mandible',me); bpy.context.collection.objects.link(mn)
bpy.context.view_layer.objects.active=mn
mir=mn.modifiers.new('m','MIRROR'); mir.use_axis[0]=True; mir.use_clip=True; mir.use_mirror_merge=True; mir.merge_threshold=0.002
sk=mn.modifiers.new('s','SKIN'); sk.use_smooth_shade=True; sk.branch_smoothing=0.7
sv=me.skin_vertices[0].data
for i,p in enumerate(pts): sv[i].radius=(p[3],p[4])
sv[6].use_root=True
sub=mn.modifiers.new('ss','SUBSURF'); sub.levels=2; sub.render_levels=2
# order: mirror,skin,subsurf is correct as added
for nm in ('m','s','ss'): bpy.ops.object.modifier_apply(modifier=nm)
smooth(mn)
mn.data.materials.append(mat('Bone',(0.82,0.78,0.68,1),0.55))
print('mandible verts',len(mn.data.vertices), tuple(round(x,3) for x in mn.dimensions))

# ---- TEETH (static, not moved by genioplasty) ----
def teeth(name, y0, k, z, n=16, span=0.033):
    objs=[]
    for i in range(n):
        x=-span+2*span*(i+0.5)/n
        y=y0+k*x*x
        w=0.0062 if abs(x)<0.014 else 0.0068
        bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
        t=bpy.context.active_object; t.scale=(w*0.92,0.0070,0.0100)
        t.rotation_euler[2]=-math.atan(2*k*x)
        bpy.ops.object.transform_apply(scale=True,rotation=True)
        bv=t.modifiers.new('b','BEVEL'); bv.width=0.0012; bv.segments=2
        bpy.ops.object.modifier_apply(modifier=bv.name)
        objs.append(t)
    bpy.ops.object.select_all(action='DESELECT')
    for t in objs: t.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]; bpy.ops.object.join()
    o=bpy.context.active_object; o.name=name; smooth(o)
    o.data.materials.append(mat('Enamel',(0.93,0.91,0.84,1),0.35))
    return o
teeth('Teeth_Upper',-0.094,30,-0.0545)
teeth('Teeth_Lower',-0.091,32,-0.0640)
