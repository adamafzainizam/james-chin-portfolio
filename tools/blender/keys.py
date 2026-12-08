exec(open(__import__('os').path.expanduser('~/Documents/james-chin-portfolio/tools/blender/common.py')).read())
import math
O=bpy.data.objects
# bake transforms so local == world
bpy.ops.object.select_all(action='DESELECT')
for n in ('Skull','Mandible','Skin','Teeth_Upper','Teeth_Lower'):
    o=O[n]; o.select_set(True); bpy.context.view_layer.objects.active=o
    for m in list(o.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e: print('mod',n,m.name,e)
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)

def ss(a,b,x):
    t=max(0.0,min(1.0,(x-a)/(b-a))); return t*t*(3-2*t)

def chin_region(co): return co.y<-0.045 and co.z<-0.066 and abs(co.x)<0.046
def local_subdiv(obj,cuts=2):
    bm=bmesh.new(); bm.from_mesh(obj.data)
    ed=[e for e in bm.edges if all(chin_region(v.co) for v in e.verts)]
    bmesh.ops.subdivide_edges(bm,edges=ed,cuts=cuts,use_grid_fill=True)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
# the scan meshes are dense enough at the chin; no local subdivision needed (local_subdiv kept for reference)

def bone_w(co):    # genioplasty segment: front-lower chin block
    return ss(-0.068,-0.080,co.z)*ss(-0.030,-0.062,co.y)*(1-ss(0.020,0.036,abs(co.x)))
def skin_w(co):    # soft-tissue pad follows the bone
    return ss(-0.070,-0.088,co.z)*ss(-0.035,-0.070,co.y)*(1-ss(0.026,0.046,abs(co.x)))
def cleft_w(co,sx):
    if co.y>-0.088: return 0.0
    wx=math.exp(-(co.x/sx)**2); wz=max(0.0,1-((co.z+0.094)/0.016)**2); return wx*wz
def gonion_w(co):
    g=Vector((math.copysign(0.0465,co.x),-0.034,-0.0705)); return math.exp(-((co-g).length**2)/(2*0.028**2))

def add_keys(obj, wfun, follow, cleft_depth, cleft_sx):
    me=obj.data; obj.shape_key_add(name='Basis',from_mix=False)
    def key(name,fn):
        k=obj.shape_key_add(name=name,from_mix=False); k.slider_min=0.0; k.slider_max=1.0
        for i,v in enumerate(me.vertices): k.data[i].co=v.co+fn(v.co)
    key('Advance', lambda c: Vector((0,-0.010*follow*wfun(c),-0.0008*follow*wfun(c))))
    key('Retract', lambda c: Vector((0,+0.006*follow*wfun(c), 0.0)))
    key('Cleft',   lambda c: Vector((0,+cleft_depth*cleft_w(c,cleft_sx),0)))
    key('JawWidth',lambda c: Vector((math.copysign(0.007*gonion_w(c),c.x),0,0)))
add_keys(O['Mandible'],bone_w,1.0,0.0022,0.0030)
add_keys(O['Skin'],skin_w,0.85,0.0046,0.0040)
for n in ('Mandible','Skin'):
    print(n,[k.name for k in O[n].data.shape_keys.key_blocks])
# pogonion (bone front-most chin point) for the hero
mv=min((v for v in O['Mandible'].data.vertices if abs(v.co.x)<0.004 and v.co.z<-0.075),key=lambda v:v.co.y)
print('pogonion',tuple(round(x,4) for x in mv.co))
