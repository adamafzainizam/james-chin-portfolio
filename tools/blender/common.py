# Shared helpers. Units: metres. FRONT = -Y, UP = +Z (Blender). glTF export converts to Y-up, front +Z.
import bpy, bmesh, math
from mathutils import Vector

def clear_scene():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)

def ell(name, loc, rad, seg=40, ring=20, rot=(0,0,0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=1, location=loc, rotation=rot)
    o=bpy.context.active_object; o.name=name; o.scale=rad
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    return o

def bool_op(a,b,op):
    m=a.modifiers.new('b','BOOLEAN'); m.operation=op; m.object=b; m.solver='EXACT'
    bpy.context.view_layer.objects.active=a
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(b, do_unlink=True)

def mat(name, color, rough=0.5, alpha=1.0, metal=0.0):
    m=bpy.data.materials.new(name); m.use_nodes=True
    b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=color; b.inputs['Roughness'].default_value=rough
    b.inputs['Alpha'].default_value=alpha; b.inputs['Metallic'].default_value=metal
    if alpha<1: m.blend_method='BLEND'
    return m

def smooth(o, levels=0):
    # per mesh, not the selection: the operator only touches selected objects
    o.data.shade_smooth()
