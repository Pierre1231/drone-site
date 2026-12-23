"""Run with Blender -b -P blender/build_ljj.py from the site root. Dimensions in mm."""
import bpy, bmesh, os, math
from mathutils import Vector, Matrix
from math import atan2, pi
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath('assets/drone.glb'))
sc=bpy.context.scene
sc.unit_settings.length_unit='MILLIMETERS'
objects=bpy.data.objects
# The source CAD instances carry placement transforms from the old drone
# assembly. Rebuilding these two parts in absolute assembly coordinates must
# start from a clean object transform or every new socket and cable endpoint
# inherits the stale offset.
for key in ('WRJ-TX2_NX','WRJ-Nano_and_Xavier_Carrier'):
    if key in objects:
        objects[key].location=(0,0,0)
        objects[key].rotation_euler=(0,0,0)
        objects[key].scale=(1,1,1)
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
carrier_black=material('A203 V2 black PCB','101417',.12,.32)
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
        new=colors[i] if colors else (carrier_black if i==34 else gold if i in (3,20,39,47) else
            amber if i==48 else ivory if i in (0,30) else blue if i==55 else
            cap if i in (13,16,24,35) else ic if i in (4,6,7,11,12,17,18,21,22,23,27,29,31,33,38,44,49,51,53) else tin)
        old.user_remap(new)
bpy.data.materials['Carrier-接口金属壳'].user_remap(tin)

def start():
    global bm,mats,strands
    strands=[]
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
    c.resolution_u=2 if len(points)>40 else 8
    c.bevel_depth=r
    c.bevel_resolution=2
    c.use_fill_caps=True
    sp=c.splines.new('BEZIER')
    sp.bezier_points.add(len(points)-1)
    for x,p in zip(sp.bezier_points,points):
        x.co=p
        x.handle_left_type=x.handle_right_type='AUTO'
    first=len(bm.verts)
    curve(c,(0,0,0),m)
    strands.extend((first,len(bm.verts)))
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
    if ends: me["strand_ranges"]=strands
    bm.free()
    o.data=me
    start()
# Rebuild the TX2 NX module from the official 69.6 × 45.6 mm SOM
# envelope. The source mesh was a smooth white placeholder. The real module
# is a dark PCB with a central NVIDIA package, LPDDR4 packages, power parts,
# and a gold SODIMM edge connector.
tx2=objects['WRJ-TX2_NX']
tx2.data.clear_geometry()
start()
# Reference photos show the TX2 NX as a black carrier PCB, a green NVIDIA
# processor package, dark LPDDR4 packages and a bright ENIG edge connector.
txpcb=material('TX2 NX PCB','111518',.08,.34)
txchip=material('TX2 NX Processor','3a7858',.18,.28)
txmem=material('TX2 NX Memory','24282b',.12,.34)
# NVIDIA TX2 NX is a 69.6 x 45.0 mm 260-pin SO-DIMM module.  Keep the
# carrier-facing PCB at the full envelope so the edge connector and mounting
# bores sit on the board instead of reading as detached parts.
shape((0,0,118.15),(69.6,45.0,1.35),txpcb,.75)
# Four mounting bores and plated rings.
for x in (-29.0,29.0):
    for y in (-18.8,18.8):
        shape((x,y,118.9),(2.2,2.2,.2),ic,.25,roundpart=True)
        shape((x,y,119.05),(1.35,1.35,.16),gold,.12,roundpart=True)
# Processor and two LPDDR4 packages.
shape((0,2.0,119.35),(10.3,9.2,1.45),txchip,.45)
label('NVIDIA',(0,2.0,120.12),1.45,ink,0,0)
for x in (-15.2,15.2):
    shape((x,4.0,119.25),(6.8,8.0,1.05),txmem,.38)
    for yy in (-2.4,0,2.4): shape((x,4.0+yy,119.84),(5.2,.36,.08),tin,.06)
# PMICs, inductors and decoupling groups.
for x,y,w,h in [(-20,-8,3.6,2.8),(-12,-9,3.0,2.4),(13,-9,3.0,2.4),(21,-6,3.6,2.8),(-19,12,3.0,2.4),(20,13,3.0,2.4)]:
    shape((x,y,119.1),(w,h,.75),ic,.16)
    shape((x,y,119.56),(w*.62,h*.62,.18),tin,.06)
for x in range(-26,27,5):
    for y in (-14,-10,14): shape((x,y,119.05),(1.25,.75,.16),gold,.05)
# 260-pin edge connector on the underside.
shape((0,-21.7,117.62),(30.0,1.5,.72),ic,.16)
for x in [(-29.0+i*1.12) for i in range(52)]:
    shape((x,-22.5,117.58),(.48,.34,.28),gold,.04)
label('TX2 NX',(0,17.2,119.0),2.1,ink,0,0)
label('4GB',(0,14.0,119.0),1.15,ink,0,0)
finish('TX2_NX')
# The source carrier's PCB datum is around z=126.7 mm. The rebuilt module
# must sit above its 260-pin socket instead of remaining below the carrier.
tx2.rotation_euler[2]=pi/2
tx2.location.z += .0098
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
# Folded foil visible between the end seals, seam and handling marks.
for sign in (-1,1):
    for z in (31.6,38,44.4):
        shape((sign*16.93,42,z),(.29,5,5.6),foil,.13)
    for y in (-46,46):
        for k in (-2,0,2):
            shape((sign*16.97,y+k,38),(.14,.41,16),wrap,.06)
    shape((sign*5,52.4,41),(6.4,3,6.5),rubber,1.1)
    label('+' if sign<0 else '-',(sign*5,46,49.05),3,ink)
label('RECHARGEABLE',(0,-11,49.08),2.4)
label('LITHIUM POLYMER',(0,-15,49.08),2.1)
shape((0,-20,49.08),(23,.24,.04),ink)
# Leave running clearance for the foil seams in the 34 mm tray.
bm.transform(Matrix.Diagonal((.986,1,1,1)))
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
# CUAV X7+ Pro. Derived from CUAV's dimension drawing; the old CAD key
# remains stable so the original placement and part catalogue still match.
alloy=material('Satin aluminium','c5c7cc',.52,.32)
chrome=material('Machined lip','dadde3',.92,.17)
shell=material('CUAV graphite','303136',.12,.44)
jade=material('Keyed headers','269e67',.06,.38)
pit=material('Recess','0e1014',0,.63)
def loft(cx,cy,rings):
    prev=None
    for z,w,h,r,m in rings:
        ring=[]
        for n,(sx,sy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
            for k in range(9):
                a=(n+k/8)*pi/2
                ring.append(bm.verts.new((cx+sx*(w/2-r)+r*math.cos(a),cy+sy*(h/2-r)+r*math.sin(a),z)))
        if prev is None: paint([bm.faces.new(ring[::-1])],m)
        else:
            for j in range(len(ring)):
                paint([bm.faces.new([prev[j-1],prev[j],ring[j],ring[j-1]])],m)
        prev=ring
    paint([bm.faces.new(prev)],m)
loft(0,1.5,[(59,44.7,76.2,2.6,ic),(59.4,45.5,77,3,shell),
    (60,45.5,77,3,shell),(60.16,45.32,76.82,3,pit),(60.3,45.5,77,3,shell),
    (68.5,45.5,77,3,shell),(69.05,44.5,76,2.5,shell)])
loft(0,-24.1,[(68,45.5,25.8,3,shell),(71,45.5,25.8,3,shell),(71.5,44.6,25,2.6,shell)])
loft(0,27.6,[(68,45.5,24.8,2,shell),(77.9,45.5,24.8,2,shell),(78.5,44.6,23.8,1.6,shell)])
loft(0,-1.6,[(68.8,37.2,37.2,4,foil),(74.7,37.2,37.2,4,alloy),
    (74.87,37,37,3.9,foil),(75,37.2,37.2,4,alloy),(95.5,37.2,37.2,4,alloy),
    (96.65,37,37,4,chrome),(97,36.1,36.1,3.8,chrome),(98,35.1,35.1,3.3,alloy)])
def graphic(coords,m,z=98.024):
    f=bm.faces.new([bm.verts.new((-v,u-1.6,z)) for u,v in coords])
    f.normal_update()
    if f.normal.z<0: f.normal_flip()
    paint([f],m)
graphic([(-17,-12),(-16,-13),(17,-14.4),(17,14.4),(-16,13),(-17,12)],tin,98.01)
graphic([(-14,0),(-10,-1.85),(-10,1.85)],ic)
graphic([(-7.8,3.6),(-5.4,3.6),(-3.9,1.7),(-5.1,.2)],ic)
graphic([(-7.8,-3.6),(-5.45,-3.6),(-3.7,-1.45),(-1.94,-3.6),(.3,-3.6),(-2.6,0),(.32,3.6),(-2,3.6)],ic)
graphic([(1,3.6),(7.2,3.6),(7.2,2.2),(3.2,-3.6),(.85,-3.6),(4.6,2),(0,2)],ic)
label('+',(0,8.2,98.05),5.7,ic,pi/2)
label('/// Pro',(5.7,-1.3,98.05),2.55,ic,pi/2)
# Socket walls and keys on the lower front shelf.
def header(x,y,n,name,rotate=False):
    a=pi/2 if rotate else 0
    w=n*1.24+2.25
    def block(u,v,z,d,m,b=0):
        shape((x+u*math.cos(a)-v*math.sin(a),y+u*math.sin(a)+v*math.cos(a),z),d,m,b,a)
    block(0,0,71.52,(w+1,5.28,.3),pit,.12)
    block(0,0,71.75,(w,4.36,.6),jade,.23)
    block(0,0,72.06,(w-1,3.45,.08),onyx)
    for s in [-1,1]:
        block(0,s*1.92,72.4,(w,.54,1.6),jade,.12)
        block(s*(w/2-.3),0,72.4,(.6,4,1.6),jade,.11)
    block(0,-1.49,72.64,(2.6,.66,.58),jade,.12)
    for j in range(n): block((j-(n-1)/2)*1.24,.54,72.29,(.42,1.35,.5),tin,.06)
    label(name,(x-3.35,y,71.58) if rotate else (x,y-3,71.58),1.12,ink,pi/2 if rotate else pi)
for x,name in [(-15,'TELEM1'),(0,'UART4'),(15,'TELEM2')]: header(x,-31.7,6,name)
for x,name in [(-18.4,'CAN2'),(-12.2,'CAN1'),(12.2,'I2C2'),(18.4,'I2C1')]:
    header(x,-24.25,4,name,True)
header(0,-24.25,10,'GPS & SAFETY')
# Rear 15 by 3 servo bank and separate recessed power connectors.
shape((0,28.4,78.46),(40.5,17.4,.19),pit,.09)
for j in range(15):
    x=(j-7)*2.54
    label('M'+str(j) if j else 'RC',(x,18.62,78.58),1.18,ink,pi/2)
    for y in [23.6,26.14,28.68]:
        shape((x,y,78.68),(2.44,2.44,.62),rubber,.13)
        shape((x,y,80.15),(.61,.61,2.89),gold,.09)
for x,n in [(-12.9,6),(0,4),(12.9,6)]:
    shape((x,33.76,78.7),(n*1.48+2,4.6,.6),ic,.18)
    shape((x,33.76,79.01),(n*1.48+1,3.6,.07),pit)
    for k in range(n): shape((x+(k-(n-1)*.5)*1.4,33.76,79.22),(.39,1.34,.48),tin)
for x,name in [(13,'Power A'),(0,'CAN1'),(-13,'Power C')]:
    label(name,(x,40.04,75.1),1.72,ink,pi,pi/2)
for s in (-1,1):
    label('CUAV',(s*22.78,32,75.2),3.14,ink,s*pi/2,pi/2)
    for y in (-26,22):
        shape((s*22.74,y,63.3),(.17,2.55,2.55),tin,.08)
        shape((s*22.85,y,63.3),(.1,1.46,.4),ic)
    for y,name in [(-4.2,'USB' if s>0 else 'ADC'),(8,'RSSI' if s>0 else 'SPI5')]:
        shape((s*22.74,y,63.2),(.23,8.5,3.55),tin,.1)
        shape((s*22.89,y,63.2),(.15,7.9,2.94),pit,.07)
        shape((s*22.98,y,63.2),(.07,5.4,.63),ic)
        label(name,(s*22.8,y,66.45),1.43,ink,s*pi/2,pi/2)
for x,name in [(-13,'I2C3'),(0,'DSU7'),(13,'I2C4')]:
    shape((x,-37,63.4),(8,.1,3.9),pit)
    shape((x,-37.07,63.4),(6.8,.08,2.6),green)
    label(name,(x,-37.08,66.8),1.3,ink,0,pi/2)
finish('px4飞控')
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
            label('Q'+str(1+round((x+1)/4.4)*2+int(y>0)),pt(x,y,62.81),1.02,foil,a)
            shape(pt(x-1.26,y-1.3,62.79),(.22,0,.08),foil,roundpart=True)
            for k in range(4):
                part(x-1.2+k*.8,y,61.87,(.44,4.9,.25),tin)
    part(-6,0,62,(4.4,4.4,1.4),ic,.2)
    for side in (-1,1):
        for k in range(6):
            part(-7.5+k*.6,side*2.48,61.8,(.28,.85,.36),tin)
            part(-6+side*2.46,-1.5+k*.6,61.8,(.85,.28,.36),tin)
        for k in range(4):
            part(-8.7+k*1.5,side*4.5,61.56,(.9,2,.42),tin)
            part(-8.7+k*1.5,side*4.5,61.95,(.9,1.3,.62),cap)
    for y in (-4,0,4): part(11.8,y,61.64,(3.2,3.2,.66),gold,.25)
    for y in (-4,4): part(-11.8,y,61.64,(3.2,3.2,.66),gold,.25)
    # Two separate solder islands on the control side of each ESC.
    for sign in (-1,1):
        part(-11.8,sign*.66,61.59,(2.72,1.12,.54),gold,.15)
        part(-11.8,sign*.66,61.95,(2.15,1.02,.58),tin,.23)
    for y in (-6.1,6.1):
        for x in (-2.1,2.4,6.9):
            part(x,y,61.41,(1.5,.39,.14),tin)
            part(x,y,61.52,(.89,.42,.22),cap)
    for x in (-9.6,9.95):
        for y in (-5.8,0,5.8):
            shape(pt(x,y,61.39),(.23,0,.1),gold,roundpart=True)
            shape(pt(x,y,61.45),(.12,0,.06),pit,roundpart=True)
    label('E'+str(i+1),pt(-6,0,62.75),1.9,ink,a)
    finish('电调'+(f'.{i:03}' if i else ''))
    for j in (-1,0,1):
        lead([pt(11.8,j*4,62),pt(15,j*4,63),pt(22,j*3,62),pt(33,j*2.45,61.4),pt(40,j*2.6,62),pt(50,j*2.8,61)],.91,rubber)
        part(12,j*4,62.14,(2.8,2.4,1.15),tin,.45)
    part(45,0,61.6,(5.8,8.7,3.6),rubber,.9)
    # Saddle over the three phase leads, with folded edges.
    part(29,0,62.98,(4.6,9.4,.47),wrap,.2)
    for side in (-1,1):
        part(29,side*4.54,61,(4.6,.45,4),wrap,.2)
        part(29,side*5.56,59.25,(4.6,2.4,.45),wrap,.18)
    for j in range(3): part(28+j,0,63.26,(.27,8.6,.14),rubber)
    finish('Phase'+str(i),['电机','电调'])
    for j,m in enumerate([red,rubber]):
        y=(68 if sy>0 else 55)+5*j
        d=(2*j-1)*sx*(-sy)
        path=[pt(-11.8,d*4,62),pt(-16,d*4,63.6)]
        if sy<0:
            path.extend([(sx*31,-46,65) if j==0 else (sx*46,-30,66),(sx*(27+7*j),-26,65),(sx*(27+5*j),-12,64+j),(sx*(28+3.6*j),4,63),(sx*(29+3*j),37,66)])
        path.extend([(sx*24,y,69),(sx*15,y,67.6)])
        lead(path,.96,m)
        part(-11.8,d*4,62.25,(3,2.7,1.35),tin,.52)
    finish('Supply'+str(i),['分电板','电调'])
    x=([1,4,2,3][i]-7)*2.54
    shape((x,26.14,82),(2.46,7.54,6.36),rubber,.28)
    for y in (23.6,26.14,28.68):
        shape((x,y,85.2),(1.58,1.62,.18),pit)
        if y!=26.14: shape((x,y,85.28),(1.33,1.33,.16),foil,.06)
    shape((x,22.39,82.5),(1.25,.32,2.7),ic,.14)
    # Transport a normal along a shared centreline so the two jackets do
    # not exchange sides at the elbow. Smoothly turn towards the plug pins.
    from mathutils import Quaternion
    from mathutils.geometry import interpolate_bezier
    pts=list(map(Vector,[pt(-11.8,0,62),pt(-14,0,69),(sx*32.62,sy*46,72),
        (sx*26,37,80) if sy>0 else (sx*26,-16,80),
        (sx*24,31,86) if sy>0 else (sx*24,14,86),
        (sx*20,29,90) if sy>0 else (sx*19,22,93),
        (x+sx*2,26.14,91 if sy>0 else 96),(x,26.14,84.8)]))
    dirs=[(pts[min(t+1,7)]-pts[max(t-1,0)]).normalized() for t in range(8)]
    path=[]
    for t in range(7):
        h=(pts[t+1]-pts[t]).length*.29
        path.extend(interpolate_bezier(pts[t],pts[t]+dirs[t]*h,pts[t+1]-dirs[t+1]*h,pts[t+1],10)[:-1])
    path.append(pts[-1])
    tangents=[(path[min(t+1,len(path)-1)]-path[max(t-1,0)]).normalized() for t in range(len(path))]
    normals=[Vector((-sy,sx,0)).normalized()]
    for u,v in zip(tangents,tangents[1:]):
        normals.append(u.rotation_difference(v)@normals[-1])
    target=Vector((0,1,0))
    if normals[-1].dot(target)<0: target.negate()
    turn=atan2(normals[-1].cross(target).dot(tangents[-1]),normals[-1].dot(target))
    offsets=[Quaternion(v,turn*t/(len(path)-1))@n*(.64+1.9*max(0,(t-len(path)+8)/7)) for t,(v,n) in enumerate(zip(tangents,normals))]
    # The transported normal may reverse between arms. Assign by the
    # *physical* pin, not by the sign of the local frame. Leave + empty.
    for sign in (-1,1):
        ground=sign*target.y>0
        wire=[p+sign*d for p,d in zip(path,offsets)]
        wire[-1]=Vector((x,28.68 if ground else 23.6,84.85))
        lead(wire,.47,rubber if ground else ivory)
    finish('Signal'+str(i),['飞控','电调'])
# Battery leads loop beyond the back lip of the lower frame.
for side,m in [(-1,red),(1,rubber)]:
    lead([(side*5,52,41),(side*5,69,42),(side*5,89,42)],1.85,m)
    lead([(side*5,108,42),(side*5,127,44),(side*5,132,56),(side*6,126,68),(side*8,109,70),(side*8,93,68)],1.85,m)
    for y in (88,109):
        shape((side*5,y,42),(5.1,6,5.2),rubber,1)
        for dy in (-2,-.6,.8,2):
            shape((side*5,y+dy,42),(5.5,.47,5.6),wrap,.2)
for y in (94,103):
    shape((0,y,42),(16,8.86,8),amber,1.15)
    shape((0,y,46),(12,4,.35),amber,.16)
    for x in (-5,5): label('+' if x<0 else '-',(x,y,46.21),2.7,rubber)
    for side in (-1,1):
        for j in range(4): shape((side*8,y-2.4+j*1.6,42),(.46,.65,5),amber,.2)
shape((0,98.5,42),(15,.7,7),ic)
# Balance pigtail is intentionally parked, with the terminals recessed.
for i in range(4):
    lead([(9.6+i*1.32,51.6,38),(11+i*1.5,62,37),(11+i*2,75,37),(11+i*2,83,37)],.47,red if i==3 else rubber)
    shape((11+i*2,88,37),(1.65,.23,2.45),ic)
    shape((11+i*2,88.15,37),(1.04,.19,1.04),tin)
shape((14,85,37),(10,6,4.4),ivory,.35)
shape((14,85,39.4),(7,4,.65),ivory,.18)
for x in (10,18): shape((x,85,39.7),(.64,5,1.55),ivory,.16)
for x in (11,13,15,17): shape((x,82,37),(1.6,1.1,2.35),ivory,.25)
for x in (-1,1):
    shape((x*7.8,98.5,42),(1.1,1.5,7.84),amber,.3)
    for y in (92,105): shape((x*5,y,46.03),(2.5,.24,.21),wrap)
shape((0,103,37.94),(11.2,4.1,.22),amber,.09)
label('XT60',(0,103,37.817),2.35,ic,pi,pi)
# Strain relief and a low-profile keeper for the unplugged balance tail.
shape((11.6,52.9,38),(6.2,2.94,2.56),rubber,.56)
shape((5,72,44.02),(4.6,3.2,.68),wrap,.27)
shape((5,72,39.99),(4.6,3.2,.68),wrap,.27)
for x in (2.97,7.03): shape((x,72,42),(.68,3.2,4.04),wrap,.25)
shape((12,72,38.12),(10.4,3.2,.67),wrap,.24)
shape((12,72,36.07),(10.4,3.2,.67),wrap,.24)
for x in (7.03,16.95): shape((x,72,37.11),(.67,3.2,2.11),wrap,.24)
shape((7.03,72,39.06),(.67,3.2,2.43),wrap,.26)
finish('Pack',['电池','分电板'])
# CUAV drawing in plan view: increasing X follows the six Power A
# positions from the two grounds through the sense pair to the two feeds.
shape((12.9,33.76,81),(10.54,4.7,4.4),ic,.38)
shape((12.9,36.1,81.8),(5.6,.88,1.9),rubber,.27)
shape((0,50,70.65),(11.6,4.3,2.5),ivory,.32)
for k,m in enumerate([rubber,rubber,ivory,amber,red,red]):
    u=k-2.5
    x=u*1.4
    shape((12.9+x,33.76,83.15),(1.14,1.5,.23),pit,.09)
    shape((x,50,71.9),(1.14,1.48,.23),ic,.09)
    lead([(x,50,71),(x,50,78),(3+x,47+u*.82,86+u*.65),
          (10+x,40+u*.82,90+u*.65),(12.9+x,33.76,88),(12.9+x,33.76,82.7)],.42,m)
finish('Regulated',['飞控','分电板'])
# Side harness to the avionics deck.
shape((8,86,68),(7,4,3.4),ivory,.3)
for k,m in enumerate([red,rubber]):
    lead([(6.7+k*2.6,86,69),(6.7+k*2.6,79,80),(2.7+k*2.6,72,95),(.7+k*2.6,67,110),(-5.3+k*2.6,55,130),(-6.3+k*2.6,40,135)],.94,m)
shape((-5,40,135),(8,7,6.5),amber,.6)
finish('CarrierPower',['分电板','计算平台'])
# Three populated positions of the six-way TELEM1 shell: TX, RX, GND.
shape((-15,-31.7,74.8),(8,3.6,5),ivory,.24)
shape((-15,-33.55,75.2),(4,.8,2.5),ivory,.19)
for j in range(6):
    x=-15+(j-2.5)*1.24
    shape((x,-31.7,77.29),(.98,1.25,.11),pit)
for k,(pin,m) in enumerate([(2,ivory),(3,amber),(6,rubber)]):
    x=-15+(pin-3.5)*1.24
    lead([(x,-31.7,76.6),(x,-34,85),(-18+k*1.9,-45,91),
          (-10+k*1.9,-58,99),(-7+k*1.9,-63,110),(-8+k*1.9,-55,124),(-12+k*1.9,-41,127)],.48,m)
shape((-12,-41.7,127),(8,5,4),ivory,.4)
finish('Telemetry',['飞控','计算平台'])
# D435 USB lead exits the rear/right side of the camera and enters the
# carrier's explicit USB host socket on the right edge. The previous path
# ended on the carrier corner and looked like a floating side connection.
lead([(44,-23,168),(49,-23,168),(48,-28,153),(40,-15,143),(30,-8,135),(24,-8,133)],1.35,rubber)
shape((46,-23,168),(7,9,5),rubber,.8)
# D435 side USB-C receptacle. The cable begins inside this keyed socket.
shape((45.7,-23,168),(2.4,5.8,3.8),ic,.42)
shape((47.0,-23,168),(1.0,3.8,2.1),blue,.18)
shape((47.55,-23,168),(.22,2.7,1.1),tin,.06)
label('USB-C',(46.3,-23,170.8),1.0,ink,pi/2,pi/2)
# USB-A host socket, blue insert and strain relief on the carrier edge.
shape((24.5,-8,133),(2.2,6.8,4.6),ic,.5)
shape((25.65,-8,133),(1.0,5.0,2.6),blue,.22)
shape((26.3,-8,133),(0.25,3.5,1.25),tin,.08)
label('USB-A',(24.2,-8,136.2),1.0,ink,pi/2,pi/2)
shape((22,-31,133),(7,7,5),rubber,.65)
finish('DepthUSB',['双目相机','计算平台'])
# Explicit A203 V2 carrier details. The imported carrier mesh is retained for
# the original CAD fit, while this pass adds the visible board datum, TX2
# SO-DIMM socket, retention latches and the real edge-I/O silhouettes.
carrier=objects['WRJ-Nano_and_Xavier_Carrier']
carrier.data.clear_geometry()
carrier.data.materials.clear()
start()
shape((0,0,126.45),(52.0,87.0,1.2),carrier_black,.75)
for x in (-22.0,22.0):
    for y in (-38.5,38.5):
        shape((x,y,127.05),(3.2,3.2,.18),ic,.35,roundpart=True)
        shape((x,y,127.18),(1.8,1.8,.12),gold,.18,roundpart=True)
# 260-pin SO-DIMM receptacle at the right edge. TX2 is rotated so its
# 69.6 mm long axis follows the carrier's 87 mm dimension.
shape((21.7,0,127.25),(34.5,3.8,2.45),ic,.28,pi/2)
shape((21.7,0,128.1),(30.8,1.25,.55),pit,.12,pi/2)
for y in [(-15.2+i*1.12) for i in range(28)]:
    shape((21.7,y,128.18),(.18,.42,.24),gold,.04)
for y in (-18.2,18.2):
    shape((21.7,y,128.7),(2.4,3.1,3.1),tin,.3,pi/2)
    shape((21.7,y,130.0),(1.3,2.2,.35),ic,.1,pi/2)
# A203 V2 top-side I/O silhouettes, kept low so they read as sockets rather
# than unrelated boxes. Positions follow the Seeed callout drawing.
def io_block(x,y,w,h,label_text,insert=None):
    shape((x,y,129.2),(w,h,5.2),ic,.45)
    if insert:
        shape((x,y-h*.52,129.2),(w*.72,.35,2.5),insert,.08)
    label(label_text,(x,y-h*.58,132.15),1.0,ink,pi/2,pi/2)
io_block(-23.8,42.0,10.5,7.0,'ETH')
io_block(-10.8,42.0,7.0,6.2,'USB',blue)
io_block(-2.0,42.0,7.0,6.2,'USB',blue)
io_block(10.0,42.0,8.5,6.2,'HDMI',tin)
shape((23.0,42.0,129.2),(6.4,6.2,5.2),amber,.5)
label('DC',(23.0,38.2,132.15),1.0,ink,pi/2,pi/2)
# Host USB-A socket used by the D435 cable. It matches the rigid socket on
# the DepthUSB harness at the carrier's right edge.
shape((24.5,-8,133),(2.2,6.8,4.6),ic,.5)
shape((25.65,-8,133),(1.0,5.0,2.6),blue,.22)
shape((26.3,-8,133),(0.25,3.5,1.25),tin,.08)
# M.2 Key-M storage and small CSI / multifunction headers on the opposite
# side. They make the carrier a complete computer assembly without inventing
# a direct cable into the TX2 package.
shape((0,-8.0,125.72),(22.0,31.0,.45),ic,.32)
shape((0,-8.0,125.98),(18.5,27.5,.16),onyx,.18)
label('M.2',(0,-8.0,126.12),2.4,ink,0,0)
for x in (-22.0,-14.0,14.0,22.0):
    shape((x,25.0,128.0),(5.0,2.4,2.4),ivory,.24)
    shape((x,24.7,129.2),(3.6,.35,.65),tin,.05)
# Carrier-side TELEM1 receptacle. It is coaxial with the white plug at
# (-21,-46,127), so the highlighted harness has a visible mating socket.
shape((-12,-41.5,127.25),(9.0,3.8,2.8),ic,.3)
shape((-12,-43.45,127.3),(6.8,.72,1.9),pit,.12)
for x in (-14.5,-13.25,-12,-10.75,-9.5):
    shape((x,-43.8,127.4),(.42,.22,.55),gold,.04)
finish('Nano_and_Xavier_Carrier',append=True)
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
exec(open('blender/loom_motion.py').read())
for obj in sc.objects:
    if 'loom' in obj: rig_loom(obj)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('assets/ljj.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=os.path.abspath('assets/ljj.glb'),export_extras=True,
    export_animations=False,export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6)
