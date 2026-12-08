exec(open(__import__('os').path.expanduser('~/Documents/james-chin-portfolio/tools/blender/common.py')).read())
clear_scene()
BONE=(0.80,0.76,0.66,1)

# ================= SKULL (cranium + maxilla). FRONT = -Y =================
cr = ell('Skull',(0,0.020,0.058),(0.066,0.082,0.062))
def U(o): bool_op(cr,o,'UNION')
def D(o): bool_op(cr,o,'DIFFERENCE')
U(ell('occ',(0,0.068,0.020),(0.048,0.038,0.044)))
U(ell('front',(0,-0.050,0.046),(0.050,0.034,0.036)))       # frontal bone, flows into the brow
U(ell('face',(0,-0.066,-0.012),(0.052,0.042,0.062)))      # midface / maxilla
U(ell('brow',(0,-0.072,0.042),(0.046,0.014,0.010)))
for s in (-1,1):
    U(ell('zyg',(s*0.050,-0.068,-0.010),(0.012,0.022,0.015)))       # zygomatic body (cheekbone)
    # Zygomatic arch: a thin bowed bar from the cheekbone back to the temporal root, one fused chain.
    for i in range(11):
        t=i/10
        y=-0.062+t*0.080
        x=s*(0.052+0.016*math.sin(math.pi*min(1,t*1.05)))
        z=-0.010+t*0.014
        U(ell('arch',(x,y,z),(0.0045,0.0105,0.0065),seg=24,ring=12))
    U(ell('troot',(s*0.058,0.016,0.004),(0.009,0.014,0.008)))          # temporal root, seat for the condyle
    U(ell('mast',(s*0.050,0.046,-0.014),(0.011,0.013,0.018)))      # mastoid process
    D(ell('orb',(s*0.029,-0.084,0.030),(0.018,0.022,0.016)))        # orbit
    D(ell('temp',(s*0.074,-0.016,0.026),(0.012,0.030,0.020)))       # shallow temporal fossa
D(ell('nasal',(0,-0.100,-0.014),(0.0115,0.024,0.026)))             # nasal aperture
bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0.02,-0.032)); c=bpy.context.active_object; c.scale=(0.4,0.14,0.05)
bpy.ops.object.transform_apply(scale=True); D(c)                   # cranial base
bpy.ops.mesh.primitive_cube_add(size=1,location=(0,-0.07,-0.072)); a=bpy.context.active_object; a.scale=(0.3,0.12,0.044)
bpy.ops.object.transform_apply(scale=True); D(a)                   # flat alveolar ridge at z=-0.050
bpy.context.view_layer.objects.active=cr
r=cr.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=0.0030; bpy.ops.object.modifier_apply(modifier=r.name)
s=cr.modifiers.new('s','SMOOTH'); s.iterations=16; s.factor=0.65; bpy.ops.object.modifier_apply(modifier=s.name)
smooth(cr); cr.data.materials.append(mat('Bone',BONE,0.55))
print('skull',len(cr.data.vertices))

# ================= MANDIBLE (blended primitives, mirrored) =================
beads=[]
base=[(0.053,0.022,-0.078),(0.050,0.006,-0.082),(0.046,-0.012,-0.084),(0.040,-0.030,-0.085),
      (0.032,-0.050,-0.086),(0.022,-0.068,-0.086),(0.011,-0.082,-0.085),(0.000,-0.088,-0.085)]
path=[]
for i in range(len(base)-1):
    for f in (0,0.25,0.5,0.75):
        path.append(tuple(base[i][k]*(1-f)+base[i+1][k]*f for k in range(3)))
path.append(base[-1])
for i,(x,y,z) in enumerate(path):
    j=min(i+1,len(path)-1); k=max(i-1,0)
    ang=math.atan2(path[j][1]-path[k][1],path[j][0]-path[k][0])
    t=i/(len(path)-1)
    a_=0.0095; b_=0.0075+0.0035*t; c_=0.0140+0.0015*t
    for sgn in ((1,-1) if x>0.0005 else (1,)):
        rot=(0,0,ang if sgn==1 else math.pi-ang)
        beads.append(ell('bd',(sgn*x,y,z),(a_,b_,c_),rot=rot,seg=24,ring=12))
for sgn in (1,-1):
    beads.append(ell('ramus',(sgn*0.054,0.014,-0.052),(0.0060,0.030,0.030),rot=(-0.12,0,0)))   # lower ramus plate and gonial angle
    beads.append(ell('ramus_post',(sgn*0.055,0.030,-0.030),(0.0055,0.010,0.030),rot=(-0.05,0,0)))  # posterior border up to the condyle
    beads.append(ell('cneck',(sgn*0.054,0.018,-0.016),(0.0045,0.007,0.014)))
    beads.append(ell('condyle',(sgn*0.056,0.016,-0.004),(0.0080,0.0075,0.0055)))
    beads.append(ell('coron',(sgn*0.052,-0.003,-0.016),(0.0034,0.008,0.018),rot=(0.25,0,0)))
    beads.append(ell('tub',(sgn*0.013,-0.091,-0.094),(0.008,0.008,0.0065)))
beads.append(ell('mentum',(0,-0.092,-0.090),(0.017,0.010,0.012)))
bpy.ops.object.select_all(action='DESELECT')
for o in beads: o.select_set(True)
bpy.context.view_layer.objects.active=beads[0]; bpy.ops.object.join()
mn=bpy.context.active_object; mn.name='Mandible'
r=mn.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=0.0020; bpy.ops.object.modifier_apply(modifier=r.name)
s=mn.modifiers.new('s','SMOOTH'); s.iterations=5; s.factor=0.6; bpy.ops.object.modifier_apply(modifier=s.name)
d=mn.modifiers.new('d','DECIMATE'); d.ratio=0.5; bpy.ops.object.modifier_apply(modifier=d.name)
smooth(mn); mn.data.materials.append(mat('Bone',BONE,0.55))
print('mandible',len(mn.data.vertices),tuple(round(x,3) for x in mn.dimensions))

# ================= TEETH (static) =================
def teeth(name,y0,k,z,n=16,span=0.033):
    objs=[]
    for i in range(n):
        x=-span+2*span*(i+0.5)/n; y=y0+k*x*x; w=0.0062 if abs(x)<0.014 else 0.0068
        bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z)); t=bpy.context.active_object
        t.scale=(w*0.92,0.0070,0.0100); t.rotation_euler[2]=-math.atan(2*k*x)
        bpy.ops.object.transform_apply(scale=True,rotation=True)
        bv=t.modifiers.new('b','BEVEL'); bv.width=0.0012; bv.segments=2; bpy.ops.object.modifier_apply(modifier=bv.name)
        objs.append(t)
    bpy.ops.object.select_all(action='DESELECT')
    for t in objs: t.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]; bpy.ops.object.join()
    o=bpy.context.active_object; o.name=name; smooth(o); o.data.materials.append(mat('Enamel',(0.93,0.91,0.84,1),0.35)); return o
teeth('Teeth_Upper',-0.094,30,-0.0545); teeth('Teeth_Lower',-0.091,32,-0.0640)
