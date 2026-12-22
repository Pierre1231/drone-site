"""Run with Blender -b -P blender/build_ljj.py from the site root. Dimensions in mm."""
import bpy, bmesh, os, math
from mathutils import Vector, Matrix
from math import atan2, pi
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath('assets/drone.glb'))
sc=bpy.context.scene
sc.unit_settings.length_unit='MILLIMETERS'
objects=bpy.data.objects
def material(name,hexcolor,metal=0,rough=.45):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    s=m.node_tree.nodes.get('Principled BSDF').inputs
    m.diffuse_color=s['Base Color'].default_value=[(i/255)**2.2 for i in bytes.fromhex(hexcolor)]+[1]
    m.metallic=s['Metallic'].default_value=metal
    m.roughness=s['Roughness'].default_value=rough
    return m
pcb=material('Solder mask','143934',.13,.32)
green=material('Carrier mask','12634b',.09,.33)
onyx=material('Module laminate','192b2c',.08,.35)
ic=material('Epoxy','24272b',.04,.62)
rubber=material('Black silicone','191b20',0,.52)
red=material('Red silicone','cd3026')
tin=material('Tin','bcc1c3',.74,.27)
gold=material('ENIG','e0ae56',.69,.28)
ivory=material('Socket','ede9d9')
ink=material('Silk','dbe3db')
amber=material('Connector','f5ae23',0,.33)
cap=material('Ceramic','ad8860')
foil=material('Cell edge','777f89',.47,.34)
wrap=material('Shrink film','30343d',.08,.26)
blue=material('USB insert','26629a')
for name,colors in [('TX2',[onyx,ic,ic,gold,ic,ic,foil]),('Carrier',[])]:
    for i in range(58):
        old=bpy.data.materials.get(name+'-c'+str(i))
        if old is None: continue
        new=colors[i] if colors else (green if i==34 else gold if i in (3,20,39,47) else
            amber if i==48 else ivory if i in (0,30) else blue if i==55 else
            cap if i in (13,16,24,35) else ic if i in (4,6,7,11,12,17,18,21,22,23,27,29,31,33,38,44,49,51,53) else tin)
        old.user_remap(new)
bpy.data.materials['Carrier-接口金属壳'].user_remap(tin)

def start():
    global bm,mats
    bm=bmesh.new()
    mats=[]
def paint(faces,m):
    if m not in mats: mats.append(m)
    for f in faces: f.material_index=mats.index(m)
def shape(p,d,m,b=0,a=0,roundpart=False):
    t=Matrix.Translation(Vector(p))@Matrix.Rotation(a,4,'Z')
    if roundpart:
        v=bmesh.ops.create_cone(bm,cap_ends=True,segments=24,radius1=d[0],radius2=d[0],depth=d[2],matrix=t)['verts']
    else:
        v=bmesh.ops.create_cube(bm,size=1,matrix=t@Matrix.Diagonal((*d,1)))['verts']
    edges={e for x in v for e in x.link_edges}
    paint({f for x in v for f in x.link_faces},m)
    if b:
        res=bmesh.ops.bevel(bm,geom=list(edges),offset=b,segments=3,affect='EDGES')
        paint(res['faces'],m)
        v=res['verts']
    paint({f for x in v for f in x.link_faces},m)
def curve(data,p,m,rot=(0,0,0)):
    o=objects.new('Temporary',data)
    sc.collection.objects.link(o)
    o.location=p
    o.rotation_euler=rot
    ev=o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=ev.to_mesh()
    mesh.transform(ev.matrix_world)
    if m not in mats: mats.append(m)
    for face in mesh.polygons: face.material_index=mats.index(m)
    bm.from_mesh(mesh)
    ev.to_mesh_clear()
    bpy.data.curves.remove(data,do_unlink=True)
def label(s,p,size,m=ink,a=0,tilt=0):
    c=bpy.data.curves.new('Silk','FONT')
    c.body=s
    c.align_x='CENTER'
    c.align_y='CENTER'
    c.size=size
    c.resolution_u=3
    c.extrude=.012
    curve(c,p,m,(tilt,0,a))
def lead(points,r,m):
    c=bpy.data.curves.new('Loom','CURVE')
    c.dimensions='3D'
    c.resolution_u=6
    c.bevel_depth=r
    c.bevel_resolution=2
    c.use_fill_caps=True
    sp=c.splines.new('BEZIER')
    sp.bezier_points.add(len(points)-1)
    for x,p in zip(sp.bezier_points,points):
        x.co=p
        x.handle_left_type=x.handle_right_type='AUTO'
    curve(c,(0,0,0),m)
def finish(name,ends=None,append=False):
    if ends:
        o=objects.new(name,bpy.data.meshes.new(name))
        sc.collection.objects.link(o)
        o['loom']=ends
    else: o=objects['WRJ-'+name]
    bm.transform(o.matrix_world.inverted()@Matrix.Scale(.001,4))
    if append:
        for f in o.data.polygons: f.material_index+=len(mats)
        bm.from_mesh(o.data)
        mats.extend(o.data.materials)
    me=bpy.data.meshes.new(name)
    for m in mats: me.materials.append(m)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    o.data=me
    start()
start()
# Module contact comb and underside identification.
for i in range(120):
    if i not in (35,36,37): shape((-22.35,-30+i*.5,118.36),(2.18,.31,.15),gold)
label('TX2 NX',(-4,4,116.94),3,ink,pi/2,pi)
finish('TX2_NX',append=True)
# Wrapped pouch pack. End crimp, side laminate, graphic sleeve and balance plug.
shape((0,0,38),(33.95,105.98,21.98),wrap,2.6)
for y in (-46,46): shape((0,y,38),(34,8,22),rubber,1.85)
for x in (-1,1):
    shape((x*16.98,0,38),(.04,78,17),ic)
    shape((x*17,-32,38),(.04,10,17),amber)
    label('LiPo    /    FLIGHT PACK',(x*17.03,4,38),4,ink,x*pi/2,pi/2)
shape((0,0,49),(29,79,.06),ic)
shape((0,29,49.04),(29,16,.06),amber)
label('LJJ',(0,29,49.1),10,rubber)
label('LiPo',(0,6,49.1),11)
label('FLIGHT PACK',(0,-4,49.1),3.3)
for i in range(9): shape((-10+i*2.4,-29,49.07),(1.1,8,.06),amber,0,-.35)
finish('电池')
# Distribution board
board=objects['WRJ-分电板']
board.data.materials.clear()
board.data.materials.append(pcb)
for x in (-8,8):
    shape((x,93,66.6),(7,7,.2),gold)
    shape((x,93,67.1),(5,5,1.1),tin,.5)
    label('+' if x<0 else '-',(x,87.5,66.56),3)
for x in (-1,1):
    for y in (55,60,68,73):
        shape((x*15,y,66.65),(5,3.8,.3),gold)
        shape((x*15,y,67.2),(3.7,3,1.2),tin,.55)
    for i in range(9):
        y=55+i*3.2
        shape((x*8,y,66.8),(3,1.45,.6),tin)
        shape((x*8,y,67),(2,1.5,.7),cap if i%3 else ic)
for y in (60,72):
    shape((0,y,68.2),(8,8,3.4),ic,.5)
    label('4R7',(0,y,69.94),2)
label('POWER',(0,82,66.58),2.8)
shape((0,50,68.2),(13,5,3.4),ivory,.25)
finish('分电板',append=True)
# Flight controller shell, port bank, direction marker and fasteners.
shape((0,1,98.1),(36,56,.45),ic,.2)
label('PX4',(0,2,98.36),10)
label('FLIGHT CONTROL',(0,-6,98.36),2.5)
for s in (-1,1):
    shape((s*2.4,-17,98.36),(1.45,9,.08),ink,0,-s*.61)
    for y in (-23,25):
        shape((s*15,y,98.55),(1.55,0,.4),tin,.1,roundpart=True)
        shape((s*15,y,98.76),(.9,.31,.08),ic)
for i in range(4):
    x=-13.5+9*i
    shape((x,34,98.9),(8,5,2.3),ivory,.28)
    shape((x,34,100.06),(6.7,3,.1),rubber)
    for k in range(5): shape((x-2.4+k*1.2,34,100.15),(.42,2,.25),gold)
    label('OUT '+str(i+1),(x,28,98.38),1.42)
shape((0,38,92),(10,6,5),ivory,.5)
shape((-18,-30,94),(7,8,6),ivory,.45)
finish('px4飞控',append=True)
# Each ESC uses arm-local coordinates. x points to the motor.
for i,(sx,sy) in enumerate([(-1,1),(1,1),(-1,-1),(1,-1)]):
    a=atan2(sy,sx)
    def pt(x,y,z):
        return (sx*(55.5+x*.7071)-sy*y*.7071,sy*(55.5+x*.7071)+sx*y*.7071,z)
    def part(x,y,z,d,m,b=0): shape(pt(x,y,z),d,m,b,a)
    part(0,0,59.55,(27,13.5,1.1),rubber,.4)
    part(0,0,60.7,(27,13.5,1.25),onyx,.26)
    for x in (-1,3.4,7.8):
        for y in (-3,3):
            part(x,y,61.55,(3.6,5,.42),tin)
            part(x,y,62.22,(3.65,4,1.1),ic,.18)
            for k in range(4):
                part(x-1.2+k*.8,y,61.87,(.44,4.9,.25),tin)
    part(-6,0,62,(4.4,4.4,1.4),ic,.2)
    for side in (-1,1):
        for k in range(4):
            part(-8.7+k*1.5,side*4.5,61.56,(.9,2,.42),tin)
            part(-8.7+k*1.5,side*4.5,61.95,(.9,1.3,.62),cap)
    for y in (-4,0,4): part(11.8,y,61.64,(3.2,3.2,.66),gold,.25)
    for y in (-4,4): part(-11.8,y,61.64,(3.2,3.2,.66),gold,.25)
    part(-11.8,0,61.64,(3,2,.66),tin,.18)
    label('E'+str(i+1),pt(-6,0,62.75),1.9,ink,a)
    finish('电调'+(f'.{i:03}' if i else ''))
    for j in (-1,0,1):
        lead([pt(11.8,j*4,62),pt(15,j*4,63),pt(22,j*3,62),pt(33,j*2.45,61.4),pt(40,j*2.6,62),pt(50,j*2.8,61)],.91,rubber)
        part(12,j*4,62.14,(2.8,2.4,1.15),tin,.45)
    part(45,0,61.6,(5.8,8.7,3.6),rubber,.9)
    part(29,0,62.4,(3.7,9.4,.65),wrap,.29)
    finish('Phase'+str(i),['电机','电调'])
    for j,m in enumerate([red,rubber]):
        y=(68 if sy>0 else 55)+5*j
        d=(2*j-1)*sx
        path=[pt(-11.8,d*4,62),pt(-16,d*4,63.6)]
        if sy<0:
            path.extend([(sx*31,-46,65) if j==0 else (sx*46,-30,66),(sx*(29+5*j),-26,65),(sx*(28+3*j),4,63),(sx*(29+3*j),37,66)])
        path.extend([(sx*24,y,69),(sx*15,y,67.6)])
        lead(path,1.1,m)
        part(-11.8,d*4,62.25,(3,2.7,1.35),tin,.52)
    finish('Supply'+str(i),['分电板','电调'])
    x=sx*(13.5 if sy>0 else 4.5)
    for k,m in enumerate([rubber,ivory]):
        h=k*1.24
        lead([pt(-11.8,h-.62,62),pt(-14,h-.62,69),(sx*(32+h),sy*46,72),(sx*(27+h),sy*30,76),
            (sx*(25+h),sy*27,93),(sx*(18+h),30,102) if sy>0 else (sx*(15+h),14,103),
            (x+h,31,102) if sy>0 else (x+h,26,104),(x+h,34,99.85)],.5,m)
    finish('Signal'+str(i),['飞控','电调'])
# Battery leads loop beyond the back lip of the lower frame.
for side,m in [(-1,red),(1,rubber)]:
    lead([(side*5,52,41),(side*5,69,42),(side*5,89,42)],1.85,m)
    lead([(side*5,108,42),(side*5,127,44),(side*5,132,56),(side*6,126,68),(side*8,109,70),(side*8,93,68)],1.85,m)
    for y in (88,109): shape((side*5,y,42),(5.1,6,5.2),rubber,1)
for y in (94,103):
    shape((0,y,42),(16,8.86,8),amber,1.15)
    shape((0,y,46),(12,4,.35),amber,.16)
    for x in (-5,5): shape((x,y,46.2),(2,.65,.25),rubber)
shape((0,98.5,42),(15,.7,7),ic)
for i in range(4):
    lead([(10+i,52,38),(12+i,62,37),(11+i*2,75,37),(11+i*2,82,37)],.55,red if i==3 else rubber)
    shape((11+i*2,88,37),(1.3,2,1.6),tin)
shape((14,85,37),(10,6,4.4),ivory,.35)
shape((14,85,39.4),(7,4,.65),ivory,.18)
finish('Pack',['电池','分电板'])
for i in range(4):
    x=-2.4+i*1.6
    lead([(x,50,69),(x,45,73),(x,44,90),(x,40,92)],.64,[red,rubber,amber,ivory][i])
finish('Regulated',['飞控','分电板'])
# Side harness to the avionics deck.
shape((8,86,68),(7,4,3.4),ivory,.3)
for k,m in enumerate([red,rubber]):
    lead([(7+k*2,86,69),(7+k*2,79,80),(3+k*2,72,95),(1+k*2,67,110),(-5+k*2,59,130),(-6+k*2,47,135)],1,m)
shape((-5,47,135),(8,7,6.5),amber,.6)
finish('CarrierPower',['分电板','计算平台'])
for k,m in enumerate([ivory,rubber,amber]):
    lead([(-19,-31,94+k*1.45),(-25,-39,95+k*1.45),(-10+k*1.6,-63,99),(-7+k*1.6,-70,110),(-10+k*1.6,-62,124),(-19-k*1.6,-46,127)],.63,m)
shape((-21,-46,127),(8,5,4),ivory,.4)
finish('Telemetry',['飞控','计算平台'])
lead([(44,-23,168),(52,-23,168),(54,-28,153),(46,-31,139),(32,-31,134),(25,-31,133)],1.65,rubber)
shape((46,-23,168),(7,9,5),rubber,.8)
shape((30,-31,133),(10,10,6),rubber,.65)
finish('DepthUSB',['双目相机','计算平台'])
bm.free()
# Merge duplicate slots left by the CAD palette.
for key in ('WRJ-Nano_and_Xavier_Carrier','WRJ-TX2_NX'):
    mesh=objects[key].data
    from array import array
    ids=array('i',[0])*len(mesh.polygons)
    mesh.polygons.foreach_get('material_index',ids)
    unique=list(dict.fromkeys(mesh.materials))
    mapping=[unique.index(m) for m in mesh.materials]
    mesh.materials.clear()
    for m in unique: mesh.materials.append(m)
    mesh.polygons.foreach_set('material_index',array('i',(mapping[i] for i in ids)))
bpy.context.view_layer.update()
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('assets/ljj.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=os.path.abspath('assets/ljj.glb'),export_extras=True,
    export_animations=False,export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6)
