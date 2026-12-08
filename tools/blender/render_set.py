import bpy, os, time
O=bpy.data.objects; scene=bpy.context.scene
OUT=__import__('os').path.expanduser('~/Documents/james-chin-portfolio/tools/renders')
O['JawWidth_dummy'] if False else None
for n in ('Mandible','Skin'):
    kb=O[n].data.shape_keys.key_blocks
    kb['JawWidth'].slider_min=-1.0
CAMS={ # name: (camera loc, target loc, lens)
 'profile':((-1.05,-0.06,-0.02),(0,-0.03,-0.05),95),
 'closeup':((-0.42,-0.72,-0.05),(0,-0.09,-0.085),110),
 'threeq': ((-0.86,-0.62,0.0),(0,-0.02,-0.045),95),
 'threeq_r':((0.86,-0.62,0.0),(0,-0.02,-0.045),95),
}
PROJECTS={
 'advancement':   ('profile', {}, {'Advance':0.6}),
 'chin-cleft':    ('closeup', {}, {'Cleft':1.0}),
 'durian':        ('threeq',  {'Fracture':1.0,'Asym':0.8,'Retract':0.75}, {'Advance':0.12}),
 'revolving-door':('threeq_r',{'Asym':-0.9,'Fracture':0.55,'JawWidth':-0.8,'Retract':0.35}, {'JawWidth':0.15}),
}
def setstate(vals):
    for n in ('Mandible','Skin'):
        for k in O[n].data.shape_keys.key_blocks:
            if k.name!='Basis': k.value=0.0
        kb=O[n].data.shape_keys.key_blocks
        for k,v in vals.items():
            if k in kb: kb[k].value=v
def render(slug, which, res=(1600,2000), tag=''):
    cam,before,after=PROJECTS[slug]
    loc,tg,lens=CAMS[cam]
    O['Cam'].location=loc; O['Target'].location=tg; O['Cam'].data.lens=lens
    setstate(before if which=='before' else after)
    scene.render.resolution_x,scene.render.resolution_y=res
    scene.render.image_settings.file_format='PNG'
    scene.render.filepath=f'{OUT}/{slug}-{which}{tag}.png'
    t=time.time(); bpy.ops.render.render(write_still=True)
    print(slug,which,res,round(time.time()-t,1),'s')
