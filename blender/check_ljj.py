import bpy,os
from mathutils import Vector
from mathutils.bvhtree import BVHTree
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('assets/ljj.blend'))
sc=bpy.context.scene

def tree(o):
    return BVHTree.FromPolygons([o.matrix_world@v.co for v in o.data.vertices],[p.vertices[:] for p in o.data.polygons])
fixed=[(o.name,tree(o)) for o in sc.objects if o.get('part_name') in ['机架底座','机架顶板','盖板','起落架','6x3 prop','摄像头底座','铜柱M3_15','铜柱M3_20','六角螺柱','电池仓','电池挡板','起落架杆','铝柱','铝柱 30']]
bundles={}
contacts={}
for o in sc.objects:
    if 'loom' in o:
        t=tree(o)
        collisions=[k for k,b in fixed+list(bundles.items()) if b.overlap(t)]
        assert not collisions,(o.name,collisions)
        bundles[o.name]=t
        contacts[o.name]=set()
    elif o.get('part_name') not in ['电调','电池','分电板','px4飞控','TX2_NX','Nano_and_Xavier_Carrier','01000A-040-001-UE','Intel_RealSense_Depth_Camera_D435']: o.hide_render=True
parts={'01000A-040-002-LE':'电机','电调':'电调','电池':'电池','px4飞控':'飞控',
       '分电板':'分电板','Nano_and_Xavier_Carrier':'计算平台','Intel_RealSense_Depth_Camera_D435':'双目相机'}
for o in sc.objects:
    key=o.get('part_name')
    if key in parts:
        surface=tree(o)
        for name,t in bundles.items():
            if surface.overlap(t): contacts[name].add(parts[key])
assert len(bundles)==17
for name,ends in contacts.items():
    assert ends==set(bpy.data.objects[name]['loom']),(name,ends)
print('Passed endpoint and clearance checks for',len(bundles),'bundles')
def moving_surface(o,delta):
    return BVHTree.FromPolygons([o.matrix_world@v.co+delta for v in o.data.vertices],[p.vertices[:] for p in o.data.polygons])
def sample(moving,fixed,axis):
    obstacles={o.name:moving_surface(o,Vector()) for o in bpy.context.scene.objects if o.get('part_name') in fixed or o.name in fixed}
    for o in bpy.context.scene.objects:
        if o.get('part_name') not in moving: continue
        hits={}
        for d in range(0,11):
            t=moving_surface(o,Vector(axis)*d*.0001)
            for k,b in obstacles.items():
                if b.overlap(t): hits.setdefault(k,[]).append(d)
        assert not hits,(o.name,hits)
sample(['电池'],['电池仓','电池挡板','机架底座','起落架','铝柱 30'],(0,108,0))
sample(['6x3 prop'],['机架顶板','铝柱','摄像头底座','盖板'],(0,0,111))
sample(['机架顶板'],['px4飞控','Signal0','Signal1','Signal2','Signal3','Regulated','分电板'],(0,0,85))
sample(['px4飞控'],['电调','六角螺柱','分电板','Supply2','Supply3'],(0,0,48))
print('Passed 11 sampled poses per trajectory')
sc.render.engine='CYCLES'
sc.cycles.samples=8
sc.cycles.use_denoising=True
sc.render.resolution_x=800
sc.render.resolution_y=540
sc.render.resolution_percentage=100
sc.world=bpy.data.worlds.new('Studio')
sc.world.color=(.45,.49,.55)
bpy.ops.object.camera_add()
cam=sc.camera=bpy.context.object
cam.data.type='ORTHO'
cam.data.clip_start=.001
for xyz in [(0,.2,.4),(-.28,-.2,.25),(.3,.15,.09),(.1,.05,-.25)]:
    bpy.ops.object.light_add(type='AREA',location=xyz)
    l=bpy.context.object
    l.data.energy=1.5
    l.data.size=.22
    l.rotation_euler=(Vector((0,0,.08))-l.location).to_track_quat('-Z','Y').to_euler()
def render(name,at,delta,width):
    cam.data.ortho_scale=width*.001
    cam.location=Vector(at)*.001+Vector(delta)
    cam.rotation_euler=(-Vector(delta)).to_track_quat('-Z','Y').to_euler()
    sc.render.filepath=os.path.abspath('artifacts/ljj/'+name+'.png')
    bpy.ops.render.render(write_still=True)
render('stack',(0,18,87),(.25,.32,.14),255)
for o in sc.objects:
    if o.type=='MESH' and (o.get('part_name') in ['TX2_NX','Nano_and_Xavier_Carrier','Intel_RealSense_Depth_Camera_D435'] or o.name in ['DepthUSB','Telemetry','CarrierPower']): o.hide_render=True
render('power',(0,32,73),(.065,-.11,.45),189)
render('flight',(0,4,93),(.08,-.19,.4),106)
render('esc',(56,56,62),(-.14,.21,.37),59)
render('tail',(0,76,60),(-.22,.35,.1),167)
for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name not in ['Pack','WRJ-电池']
render('pack',(0,19,40),(.32,.07,.27),195)
for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name not in ['WRJ-Nano_and_Xavier_Carrier','WRJ-TX2_NX']
render('carrier',(0,0,127),(.25,.24,.36),148)
render('module',(0,0,123),(-.16,.11,-.42),145)

for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name!='WRJ-px4飞控'
render('cuav-top',(0,1.5,77),(.001,0,.45),124)
render('cuav-case',(0,1.5,77),(.34,-.24,.33),124)
