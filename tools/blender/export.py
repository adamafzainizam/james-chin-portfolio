import bpy, os
out=__import__('os').path.expanduser('~/Documents/james-chin-portfolio/public/models/head.glb')
for m in bpy.data.materials:
    if m.name.startswith('Skin'):
        try: m.surface_render_method='BLENDED'
        except Exception: pass
        try: m.blend_method='BLEND'
        except Exception: pass
for n in ('Mandible','Teeth_Lower','Skin'):
    kb=bpy.data.objects[n].data.shape_keys.key_blocks
    for k in kb:
        if k.name!='Basis': k.value=0.0
bpy.ops.object.select_all(action='DESELECT')
for n in ('Skull','Mandible','Skin','Teeth_Upper','Teeth_Lower'):
    bpy.data.objects[n].select_set(True)
import inspect
props=bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
print([p for p in props if 'meshopt' in p or 'draco' in p])
extra={}
if 'export_meshopt_compression_enable' in props: extra['export_meshopt_compression_enable']=True
if 'export_vertex_color' in props: extra['export_vertex_color']='ACTIVE'   # baked AO from ao.py -> COLOR_0
bpy.ops.export_scene.gltf(filepath=out, **extra, export_format='GLB', use_selection=True, export_morph=True,
    export_morph_normal=False, export_apply=False, export_yup=True, export_image_format='NONE', export_cameras=False, export_lights=False)
print(out, round(os.path.getsize(out)/1024), 'KB')
