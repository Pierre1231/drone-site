import bpy,os,bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('assets/ljj.blend'))
sc=bpy.context.scene

def tree(o):
    return BVHTree.FromPolygons([o.matrix_world@v.co for v in o.data.vertices],[p.vertices[:] for p in o.data.polygons])
fixed=[(o.name,tree(o)) for o in sc.objects if o.get('part_name') in ['机架底座','机架顶板','盖板','起落架','6x3 prop','摄像头底座','铜柱M3_15','铜柱M3_20','铜柱M3_6','六角螺柱','电池仓','电池挡板','起落架杆','铝柱','铝柱 30']]

# Probe the saved meshes, including the actual bores and seating faces.
def check_mounts():
    frame=tree(bpy.data.objects['WRJ-机架顶板'])
    cover=tree(bpy.data.objects['WRJ-盖板'])
    board=tree(bpy.data.objects['WRJ-Raspberry_Pi_5'])
    def distance(surface,origin,direction,expected):
        hit=surface.ray_cast(Vector(origin)*.001,Vector(direction))[3]
        assert hit is not None and abs(hit*1000-expected)<.02,(origin,direction,expected,hit)

    def bore(surface,x,y,z,radius,start=0):
        for dx,dy in [(1,0),(-1,0),(0,1),(0,-1)]:
            distance(surface,(x+dx*start,y+dy*start,z),(dx,dy,0),radius-start)

    axes={(x,y) for x in (-32,32) for y in (-42.01,41.99)}
    for x,y in axes:
        bore(frame,x,y,110,1.7)
        bore(cover,x,y,147.5,1.7)
        distance(frame,(x+2,y,112),(0,0,-1),1)
        distance(cover,(x+2,y,145),(0,0,1),1)
        distance(cover,(x+2,y,150),(0,0,-1),1)
    for x in (-24.5,24.5):
        for y in (-19,39):
            bore(frame,x,y,110,1.4,1.3)
            bore(board,x,y,118,1.35)
            bore(board,x,y,126.8,1.35,1.29)
            distance(board,(x+2,y,110),(0,0,1),1)
    def check_group(centers):
        assert len(centers)==4 and all(any((c-Vector(p)).length<.02 for c in centers) for p in axes),centers
    tips=[]
    for o in sc.objects:
        if 'M3X6-C' not in o.name: continue
        points=[o.matrix_world@v.co*1000 for v in o.data.vertices]
        tip=[p.xy for p in points if abs(p.z-115)<.02]
        if tip: tips.append(Vector([(min(a)+max(a))/2 for a in zip(*tip)]))
    check_group(tips)
    for length,base in [(15,111),(20,126),(6,149)]:
        centers=[]
        for o in sc.objects:
            if o.get('part_name')!='铜柱M3_'+str(length): continue
            points=[o.matrix_world@v.co*1000 for v in o.data.vertices]
            center=Vector([(min(a)+max(a))/2 for a in zip(*(v.xy for v in points))])
            centers.append(center)
            body=[p.z for p in points if (p.xy-center).length>2]
            assert abs(min(body)-base)<.01 and abs(max(body)-base-length)<.01,o.name
            bore(tree(o),*center,base+1,1.52)
        check_group(centers)
    print('Passed cover, frame, four M3 screws, twelve standoffs and four Pi feet')
check_mounts()
bundles={}
contacts={}
for o in sc.objects:
    if 'loom' in o:
        t=tree(o)
        collisions=[k for k,b in fixed+list(bundles.items()) if b.overlap(t)]
        assert not collisions,(o.name,collisions)
        bundles[o.name]=t
        contacts[o.name]=set()
    elif o.get('part_name') not in ['电调','电池','分电板','px4飞控','Raspberry_Pi_5','01000A-040-001-UE','Intel_RealSense_Depth_Camera_D435']: o.hide_render=True
parts={'01000A-040-002-LE':'电机','电调':'电调','电池':'电池','px4飞控':'飞控',
       '分电板':'分电板','Raspberry_Pi_5':'计算平台','Intel_RealSense_Depth_Camera_D435':'双目相机'}
for o in sc.objects:
    key=o.get('part_name')
    if key in parts:
        surface=tree(o)
        if key=='Raspberry_Pi_5':
            clashes=[name for name,obstacle in fixed if obstacle.overlap(surface)]
            assert not clashes,(key,clashes)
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
        for lead,color,n,y in zip(leads,[white,yellow,black],[2,3,6],[23.97,26.51,29.05]):
            pin(lead,color,(15+(n-3.5)*1.24,-31.7,76.6),1)
            pin(lead,color,(25.77,y,138))
    elif name=='DepthUSB':
        pin(leads[0],black,(-48,-14.3,170),1)
        pin(leads[0],black,(1.1,-57,139.5))
    elif name=='CarrierPower':
        for lead,color,z in zip(leads,[red,black],[128.025,130.575]):
            pin(lead,color,(-39,31.3,z))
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
render('telem2',(13,-34,79),(-.13,-.36,.18),46)
render('stack',(0,18,87),(.25,.32,.14),255)
for o in sc.objects:
    if o.type=='MESH' and (o.get('part_name') in ['Raspberry_Pi_5','Intel_RealSense_Depth_Camera_D435'] or o.name in ['DepthUSB','Telemetry','CarrierPower']): o.hide_render=True
render('rear-ports',(0,29,84),(-.06,.29,.31),65)
render('power',(0,32,73),(.065,-.11,.45),189)
render('flight',(0,4,93),(.08,-.19,.4),106)
render('esc',(56,56,62),(-.14,.21,.37),59)
render('tail',(0,76,60),(-.22,.35,.1),167)
for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name not in ['Pack','WRJ-电池','WRJ-分电板']
render('pack',(0,40,51),(.32,.10,.22),224)
for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name!='WRJ-Raspberry_Pi_5'
render('pi5',(0,0,127),(-.17,-.12,.36),134)
render('pi5-bottom',(0,0,123),(-.16,.11,-.42),145)

for o in sc.objects:
    if o.type=='MESH': o.hide_render=o.name!='WRJ-px4飞控'
render('cuav-top',(0,1.5,77),(.001,0,.45),124)
render('cuav-case',(0,1.5,77),(.34,-.24,.33),124)
