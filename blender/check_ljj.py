import bpy,os,bmesh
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
# Read the actual tube end rings from the saved mesh, in millimetres.
def check_strands(o):
    mesh=o.data
    ranges=list(mesh['strand_ranges'])
    # Bevels reorder vertices. Match tube components by ring count, excluding
    # the two separate eight-vertex fill caps Blender adds to each curve.
    sizes=[b-a-16 for a,b in zip(ranges[::2],ranges[1::2])]
    ends=[]
    bm=bmesh.new()
    bm.from_mesh(o.data)
    bm.transform(o.matrix_world)
    wires=[]
    for v in bm.verts:
        if v.tag: continue
        todo=[v]; v.tag=True; pts=[]
        while todo:
            vert=todo.pop()
            pts.append(vert)
            for e in vert.link_edges:
                u=e.other_vert(vert)
                if not u.tag: u.tag=True; todo.append(u)
        if len(pts) not in sizes: continue
        faces={f for p in pts for f in p.link_faces}
        pts.sort(key=lambda p:p.index)
        caps=[sum((p.co for p in row),Vector())*125 for row in (pts[:8],pts[-8:])]
        idx={p:i for i,p in enumerate(pts)}
        tree=BVHTree.FromPolygons([p.co for p in pts],[[idx[p] for p in f.verts] for f in faces])
        for j,other in enumerate(wires):
            assert not tree.overlap(other),(o.name,j,len(wires))
        wires.append(tree)
        ends.append((mesh.materials[next(iter(faces)).material_index].name,*caps))
    bm.free()
    return ends

black,white,yellow,red='Black silicone','Socket','Connector','Red silicone'
def pin(lead,color,xyz,end=2):
    assert lead[0]==color and (lead[end]-Vector(xyz)).length<.01,(lead,color,xyz)
counts=dict(Phase=3,Supply=2,Signal=2,Pack=8,Regulated=6,CarrierPower=2,Telemetry=3,DepthUSB=1)
for name in bundles:
    leads=check_strands(bpy.data.objects[name])
    assert len(leads)==counts[name.rstrip('0123456789')],name
    if name.startswith('Signal'):
        channel=(1,4,2,3)[int(name[-1])]
        for lead,(color,y) in zip(sorted(leads,key=lambda l:l[2].y),[(white,23.6),(black,28.68)]):
            pin(lead,color,((channel-7)*2.54,y,84.85))
    elif name=='Regulated':
        for i,color in enumerate([black,black,white,yellow,red,red]):
            pin(leads[i],color,(9.4+i*1.4,33.76,82.7))
    elif name=='Telemetry':
        for lead,color,n in zip(leads,[white,yellow,black],[2,3,6]):
            pin(lead,color,(-15+(n-3.5)*1.24,-31.7,76.6),1)
print('Passed strand clearance and X7 connector registration checks')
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
render('telem1',(-13,-34,79),(-.13,-.36,.18),46)
render('stack',(0,18,87),(.25,.32,.14),255)
for o in sc.objects:
    if o.type=='MESH' and (o.get('part_name') in ['TX2_NX','Nano_and_Xavier_Carrier','Intel_RealSense_Depth_Camera_D435'] or o.name in ['DepthUSB','Telemetry','CarrierPower']): o.hide_render=True
render('rear-ports',(0,29,84),(-.06,.29,.31),65)
render('power',(0,32,73),(.065,-.11,.45),189)
render('flight',(0,4,93),(.08,-.19,.4),106)
render('esc',(56,56,62),(-.14,.21,.37),59)
render('tail',(0,76,60),(-.22,.35,.1),167)
for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name not in ['Pack','WRJ-电池','WRJ-分电板']
render('pack',(0,40,51),(.32,.10,.22),224)
for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name not in ['WRJ-Nano_and_Xavier_Carrier','WRJ-TX2_NX']
render('carrier',(0,0,127),(.25,.24,.36),148)
render('module',(0,0,123),(-.16,.11,-.42),145)

for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name!='WRJ-px4飞控'
render('cuav-top',(0,1.5,77),(.001,0,.45),124)
render('cuav-case',(0,1.5,77),(.34,-.24,.33),124)
