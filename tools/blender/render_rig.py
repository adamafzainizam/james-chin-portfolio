import bpy, math
from mathutils import Vector
O=bpy.data.objects
scene=bpy.context.scene
# ---- render-only extra keys (not in the shipped GLB) ----
def ss(a,b,x):
    t=max(0.0,min(1.0,(x-a)/(b-a))); return t*t*(3-2*t)
def add_extra(obj, name, fn):
    if name in obj.data.shape_keys.key_blocks: return
    k=obj.shape_key_add(name=name,from_mix=False); k.slider_min=0; k.slider_max=1
    basis=obj.data.shape_keys.key_blocks['Basis']
    for i,v in enumerate(obj.data.vertices): k.data[i].co=basis.data[i].co+fn(basis.data[i].co)
def chinblock(c): return ss(-0.066,-0.080,c.z)*ss(-0.030,-0.062,c.y)
# Fracture: a step and a groove through the symphysis, right of midline
add_extra(O['Mandible'],'Fracture',lambda c: Vector((0.0035*ss(0.008,0.012,c.x)*chinblock(c), 0.0016*math.exp(-((c.x-0.010)/0.0016)**2)*chinblock(c)*(1 if c.y<-0.08 else 0), -0.002*ss(0.008,0.012,c.x)*chinblock(c))))
# Asymmetry: lateral chin shift (soft tissue)
add_extra(O['Skin'],'Asym',lambda c: Vector((0.007*chinblock(c)*0.9,0,0)))
add_extra(O['Mandible'],'Asym',lambda c: Vector((0.007*chinblock(c),0,0)))

# ---- look ----
for m in bpy.data.materials:
    if m.name.startswith('Bone'):
        b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(0.86,0.81,0.70,1); b.inputs['Roughness'].default_value=0.6
        try: b.inputs['Coat Weight'].default_value=0.05
        except Exception: pass
        # multiply the baked vertex AO (ao.py) into the base colour
        nt=m.node_tree
        if not any(n.type=='VERTEX_COLOR' for n in nt.nodes):
            vc=nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name='Color'
            mx=nt.nodes.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.blend_type='MULTIPLY'; mx.inputs[0].default_value=1.0
            mx.inputs[6].default_value=(0.86,0.81,0.70,1)
            nt.links.new(vc.outputs['Color'],mx.inputs[7]); nt.links.new(mx.outputs[2],b.inputs['Base Color'])
    if m.name.startswith('Enamel'):
        # close to the bone so the crown cut does not read as a seam; a touch glossier
        b=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value=(0.89,0.85,0.76,1); b.inputs['Roughness'].default_value=0.42
    if m.name.startswith('Skin'):
        # Translucent shell, built explicitly as transparent + principled mixed by a fresnel-like
        # weight (clear face-on, denser at grazing angles), faded out down the neck.
        nt=m.node_tree; nt.nodes.clear(); N=nt.nodes.new; L=nt.links.new
        b=N('ShaderNodeBsdfPrincipled'); b.inputs['Base Color'].default_value=(0.82,0.68,0.60,1); b.inputs['Roughness'].default_value=0.4
        b.inputs['Emission Color'].default_value=(0.72,0.80,0.72,1)   # a faint glow so the shell lifts off the dark ground
        tr=N('ShaderNodeBsdfTransparent'); mix=N('ShaderNodeMixShader'); out=N('ShaderNodeOutputMaterial')
        lw=N('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value=0.5
        pw=N('ShaderNodeMath'); pw.operation='POWER'; pw.inputs[1].default_value=2.2
        mr=N('ShaderNodeMapRange'); mr.inputs['To Min'].default_value=0.02; mr.inputs['To Max'].default_value=0.5
        tc=N('ShaderNodeTexCoord'); sz=N('ShaderNodeSeparateXYZ')
        fz=N('ShaderNodeMapRange'); fz.interpolation_type='SMOOTHSTEP'
        fz.inputs['From Min'].default_value=-0.185; fz.inputs['From Max'].default_value=-0.120
        mul=N('ShaderNodeMath'); mul.operation='MULTIPLY'
        em=N('ShaderNodeMath'); em.operation='MULTIPLY_ADD'; em.inputs[1].default_value=0.6; em.inputs[2].default_value=0.25
        L(lw.outputs['Facing'],pw.inputs[0]); L(pw.outputs[0],mr.inputs['Value'])
        L(tc.outputs['Object'],sz.inputs[0]); L(sz.outputs['Z'],fz.inputs['Value'])
        L(mr.outputs['Result'],mul.inputs[0]); L(fz.outputs['Result'],mul.inputs[1])
        L(pw.outputs[0],em.inputs[0]); L(em.outputs[0],b.inputs['Emission Strength'])
        L(mul.outputs[0],mix.inputs['Fac']); L(tr.outputs[0],mix.inputs[1]); L(b.outputs[0],mix.inputs[2])
        L(mix.outputs[0],out.inputs['Surface'])
        try: m.surface_render_method='BLENDED'; m.use_backface_culling=True
        except Exception: pass
scene.render.engine='BLENDER_EEVEE'
scene.render.resolution_x=1600; scene.render.resolution_y=2000
scene.view_settings.view_transform='AgX'; scene.view_settings.look='AgX - Medium High Contrast'
w=scene.world or bpy.data.worlds.new('W'); scene.world=w; w.use_nodes=True
bg=w.node_tree.nodes['Background']; bg.inputs['Color'].default_value=(0.035,0.055,0.048,1); bg.inputs['Strength'].default_value=0.35
for o in [o for o in O if o.type in ('LIGHT','CAMERA','EMPTY')]: bpy.data.objects.remove(o,do_unlink=True)
def light(name,kind,loc,energy,color,size=0.5):
    d=bpy.data.lights.new(name,kind); d.energy=energy; d.color=color
    if kind=='AREA': d.size=size
    o=bpy.data.objects.new(name,d); scene.collection.objects.link(o); o.location=loc
    t=o.constraints.new('TRACK_TO'); t.target=tgt; t.track_axis='TRACK_NEGATIVE_Z'; t.up_axis='UP_Y'; return o
tgt=bpy.data.objects.new('Target',None); scene.collection.objects.link(tgt); tgt.location=(0,-0.045,-0.055)
# Blender 5 EEVEE: these energies are tuned for exposure 0 (the old 90/160/18 W needed -2.6)
light('Key','AREA',(-0.55,-0.55,0.35),6,(1.0,0.95,0.88),0.6)
light('Rim','AREA',(0.5,0.30,0.20),22,(0.55,0.88,0.76),0.5)
light('Fill','AREA',(0.35,-0.6,-0.15),3.5,(0.80,0.90,1.0),0.9)
scene.view_settings.exposure=0.0
cd=bpy.data.cameras.new('Cam'); cd.lens=95; cam=bpy.data.objects.new('Cam',cd); scene.collection.objects.link(cam); scene.camera=cam
cam.location=(-0.62,-0.44,-0.02)
t=cam.constraints.new('TRACK_TO'); t.target=tgt; t.track_axis='TRACK_NEGATIVE_Z'; t.up_axis='UP_Y'
print('rig ready')
