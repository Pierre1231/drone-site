"""Run with Blender -b -P blender/build_ljj.py from the site root. Dimensions in mm."""
import bpy, bmesh, os, math
from mathutils import Vector, Matrix
from math import atan2, pi
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath('assets/drone.glb'))
sc=bpy.context.scene
sc.unit_settings.length_unit='MILLIMETERS'
objects=bpy.data.objects
# Preserve the source assembly's explosion metadata, but replace both CAD boards.
compute=objects['WRJ-TX2_NX']
compute.name='WRJ-Raspberry_Pi_5'
compute['part_name']='Raspberry_Pi_5'
compute.matrix_world=Matrix.Identity(4)
objects.remove(objects['WRJ-Nano_and_Xavier_Carrier'],do_unlink=True)

def material(name,hexcolor,metal=0,rough=.45):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    s=m.node_tree.nodes.get('Principled BSDF').inputs
    m.diffuse_color=s['Base Color'].default_value=[(i/255)**2.2 for i in bytes.fromhex(hexcolor)]+[1]
    m.metallic=s['Metallic'].default_value=metal
    m.roughness=s['Roughness'].default_value=rough
    return m
pcb=material('Solder mask','143934',.13,.32)
green=material('Header mask','12634b',.09,.33)
pi_mask=material('Raspberry Pi 5 PCB','148653',.12,.32)
onyx=material('Module laminate','192b2c',.08,.35)
pimem=material('Raspberry Pi 5 LPDDR4X','24282b',.12,.34)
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
# Keep the Pi in board coordinates until the final quarter turn. Its USB edge
# faces the nose (-Y), leaving the camera uprights outside the 56 mm width.
# Reference: datasheets.raspberrypi.com/rpi5/raspberry-pi-5-mechanical-drawing.pdf
start()
deck=127.6
def component(x,y,w,h,height,m,bevel=.1,base=deck,angle=0):
    shape((x,y,base+height/2),(w,h,height),m,bevel,angle)

def disc(x,y,z,radius,height,m):
    shape((x,y,z),(radius,0,height),m,roundpart=True)

def ring(x,y,z,outer,inner,height,m):
    loops=[]
    for r,h in [(outer,-1),(outer,1),(inner,1),(inner,-1)]:
        loops.append([bm.verts.new((x+r*math.cos(i*pi/16),y+r*math.sin(i*pi/16),z+h*height/2))
                      for i in range(32)])
    for a,b in zip(loops,loops[1:]+loops[:1]):
        paint([bm.faces.new((a[i-1],a[i],b[i],b[i-1])) for i in range(32)],m)

def subtract(obj):
    cutter=bpy.context.object
    cut=obj.modifiers.new('Mounting hole','BOOLEAN')
    cut.operation='DIFFERENCE'
    cut.object=cutter
    bpy.context.view_layer.objects.active=obj
    bpy.ops.object.modifier_apply(modifier=cut.name)
    objects.remove(cutter,do_unlink=True)

def drill(obj,x,y,z,radius):
    bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=radius*.001,depth=.005,
                                      location=(x*.001,y*.001,z*.001))
    subtract(obj)

# Board outline, actual holes, plated rims and insulated spacers.
component(0,0,85,56,1.6,pi_mask,0,126)
vertical=[e for e in bm.edges if abs(e.verts[0].co.z-e.verts[1].co.z)>1]
bmesh.ops.bevel(bm,geom=vertical,offset=3,segments=8,affect='EDGES')
holes=[(x,y) for x in (-39,19) for y in (-24.5,24.5)]
# Use the board alone for the cut, before the smaller components are added.
finish('Raspberry_Pi_5')
for x,y in holes:
    drill(compute,x,y,126.8,1.35)
    ring(x,y,deck+.025,2.9,1.35,.05,gold)
    ring(x,y,118.5,2.55,1.35,15,rubber)
    ring(x,y,deck+.35,2.15,1.35,.62,tin)
    disc(x,y,deck-2.34,1.24,6,tin)
    shape((x,y,deck+1.04),(2.1,0,.76),tin,.17,roundpart=True)
    shape((x,y,deck+1.42),(2.65,.42,.02),ic)

# Core packages and compact finned heatsink with a ducted fan.
component(-9,-5,17,17,1.4,ic)
component(-9,-5,16,16,.5,tin,.16,129)
component(-9,-5,22,21,1.5,foil,.3,129.5)
for n in range(15):
    component(-19.5+1.5*n,-5,.6,20,3.5,tin,.09,131)
ring(-9,-5,136.7,10.35,9.35,4.4,rubber)
disc(-9,-5,136.9,3.45,3.9,ic)
disc(-9,-5,138.92,2.85,.15,foil)
for i in range(11):
    a=i*2*pi/11
    component(-9+5.8*math.cos(a),-5+5.8*math.sin(a),6.4,1.45,2.4,ic,.42,135.5,a+.45)
for side in (-1,1):
    for end in (-1,1):
        disc(-9+side*9,-5+end*9,136.7,1.38,4.4,rubber)
        disc(-9+side*9,-5+end*9,138.94,.78,.13,tin)
component(16,7,12.4,12.4,1.45,ic,.26)
label('RP1',(16,7,129.09),2.2)
component(-9,11.4,14.6,10.2,1.15,pimem,.2)
label('LPDDR4X',(-9,11.4,128.79),1.5)
component(-30,14,10.5,13,1.45,tin,.35)
component(-31,-12,6.2,6.2,1.1,ic)
component(21,-5,5.8,5.8,.9,ic,.16,deck,pi/4)
component(-36,0,16,12,1.5,tin,.18,124.5)
component(-42,0,4.2,10.9,.85,ic,.08,124.84)
label('Raspberry Pi 5',(-10,19,127.65),2.7)
for x,y,n in [(-35,-6,7),(-36,-17,7),(-24,-13,6),(-23,6,4),(2,15,5),(6,6,5),(6,-5,5),(0,9,4)]:
    for i in range(n):
        px=x+i*1.8
        component(px,y,1.1,2,.4,tin,.07)
        component(px,y,1.13,1.28,.49,cap if i%3 else ic,.06)
for x in (6.2,12.5,-39.6):
    y=2 if x<0 else -19.5
    component(x,y,3.2,12 if x<0 else 15.5,3.4,ivory,.15)
    component(x-.65,y,1.22,11 if x<0 else 14.8,.6,ic,.08,131)
    for i in range(18):
        component(x+1.8,y+(i-8.5)*.5,.8,.24,.25,gold,.03)
component(24.2,23.6,3.1,6.5,4.5,ivory)
for x in (-22.6,-10):
    component(x,-24,5,3.5,3.8,ivory)
    component(x,-24,3.7,2,.08,ic,.02,131.4)
component(-42,-10,3,4.2,2.3,tin)
component(-43.3,-10,2.2,2.8,1.4,ic)

# The outer (even) row carries pins 6, 8 and 10.
component(-10,24.5,50.8,5.08,2.5,rubber,.22)
gpio_start=-10-19*1.27
for col in range(20):
    for row in (-1,1):
        x,y=gpio_start+col*2.54,24.5+row*1.27
        component(x,y,.64,.64,6.1,gold,.07,130.1)
        disc(x,y,125.96,.87,.13,tin)
        component(x,y,.57,.57,1.3,gold,.04,124.7)

# Paired Type-A sockets and an RJ45 jack. Recess the inserts behind the lip.
for y,insert in [(19,ic),(1.1,blue)]:
    component(35.95,y,14.9,13.5,15.8,tin,.32)
    for z in (131.8,139.5):
        shape((44.45,y,z),(2.1,13.5,6.9),tin,.16)
        shape((45.51,y,z),(.08,12.65,5.84),rubber)
        shape((45.61,y,z+.99),(.31,11.65,1.8),insert,.06)
        for k in (-3.5,-1,1,3.5):
            shape((45.78,y+k,z+.36),(.1,.82,.33),gold)
    for dy in (-3,3):
        component(39,y+dy,4.2,1.8,.1,foil,.04,143.4)
        component(39.6,y+dy,3.2,1.28,.18,tin,.04,143.5)
component(35,-17.8,21,16,13.5,tin,.36)
shape((45.51,-17.8,134.8),(.12,12.6,9.2),rubber)
shape((45.55,-17.8,130.2),(.13,6,2.2),ic)
for i in range(8):
    shape((45.62,-21.3+i,138.3),(.14,.5,1.4),gold)
for y,m in [(-24,green),(-11.6,amber)]:
    shape((45.6,y,130),(.3,2.2,1.65),m,.1)
for x,w,title in [(-31.3,9.2,'USB-C'),(-16.7,7.1,'HDMI 0'),(-3.3,7.1,'HDMI 1')]:
    component(x,-25.6,w,7.2,3.4,tin,.61)
    shape((x,-29.2,129.3),(w-.9,.16,2.58),rubber,.07)
    shape((x,-29.34,129.3),(w-2.65,.29,.67),ic,.08)
    label(title,(x,-20.4,127.66),1.24)
finish('Raspberry_Pi_5',append=True)
board_rotation=Matrix.Rotation(-pi/2,4,'Z')
compute.data.transform(board_rotation)

# The Pi feet and the cover use two independent patterns on the same deck.
frame=objects['WRJ-机架顶板']
frame_top=111
axes=[(x,y) for x in (-32,32) for y in (-42.01,41.99)]
cover_bottom=frame_top+15+20
cover_thickness=3
cover_z=cover_bottom+cover_thickness/2

# Close the four obsolete CAD bores at X = +/-27 before cutting the new
# pattern. Weld the split glTF normals first so each rim is a single loop.
plate=bmesh.new()
plate.from_mesh(frame.data)
bmesh.ops.remove_doubles(plate,verts=list(plate.verts),dist=.000002)
old_rims=set()
for v in plate.verts:
    x,y,z=frame.matrix_world@v.co*1000
    if math.hypot(abs(x)-27,abs(y)-42)<1.8:
        old_rims.add(v)
walls=[f for f in plate.faces if all(v in old_rims for v in f.verts)]
bmesh.ops.delete(plate,geom=walls,context='FACES')
rims=[e for e in plate.edges if e.is_boundary]
caps=bmesh.ops.holes_fill(plate,edges=rims)['faces']
assert len(caps)==8 and all(e.is_manifold for e in plate.edges)
bmesh.ops.triangulate(plate,faces=caps)
plate.normal_update()
plate.to_mesh(frame.data)
plate.free()
for x,y in axes:
    drill(frame,x,y,frame_top-1,1.7)
for u,v in holes:
    x,y,z=board_rotation@Vector((u,v,0))
    drill(frame,x,y,frame_top-1,1.4)
    # Captive screws stay with the deck as the insulated feet lift away.
    disc(x,y,frame_top+1,1.24,6,tin)
    shape((x,y,frame_top-2.6),(2.2,0,1.2),tin,.2,roundpart=True)
finish('机架顶板',append=True)

# Locate the four upward-facing M3 screws by their shafts in the source CAD.
def mount_axis(obj):
    center=sum((obj.matrix_world@Vector(p) for p in obj.bound_box),Vector())*125
    return min(axes,key=lambda p:math.hypot(center.x-p[0],center.y-p[1]))

for obj in sc.objects:
    if 'M3X6-C' not in obj.name: continue
    shaft=[obj.matrix_world@v.co*1000 for v in obj.data.vertices]
    tip=[p for p in shaft if abs(p.z-115)<.01]
    if not tip: continue
    x,y=mount_axis(obj)
    for i,target in enumerate((x,y)):
        coords=[p[i] for p in tip]
        obj.location[i]+=(target-(min(coords)+max(coords))/2)*.001

# One closed hex body per size. Represent the threads by mating cylinders
# so the shoulder, rather than the tip of the stud, sets the stack height.
def standoff(length,brass):
    mesh=bpy.data.meshes.new('M3x'+str(length))
    bore=min(length-1,6.2)
    profile=[(1.52,bore),(1.52,0),(2.08,0),(2.25,.17),
             (2.25,length-.17),(2.08,length),(1.5,length),
             (1.5,length+5.8),(1.3,length+6)]
    rings=[]
    for radius,z in profile:
        row=[]
        for i in range(36):
            a=i*pi/18
            r=radius/math.cos(a%(pi/3)-pi/6) if radius>2 else radius
            row.append(bm.verts.new((r*math.cos(a),r*math.sin(a),z)))
        rings.append(row)
    bm.faces.new(rings[0][::-1])
    for lower,upper in zip(rings,rings[1:]):
        for i in range(36):
            bm.faces.new((lower[i-1],lower[i],upper[i],upper[i-1]))
    bm.faces.new(rings[-1])
    bm.transform(Matrix.Scale(.001,4))
    bm.normal_update()
    bm.to_mesh(mesh)
    mesh.materials.append(brass)
    bm.clear()
    return mesh

for length,base in [(15,frame_top),(20,frame_top+15),(6,cover_bottom+cover_thickness)]:
    posts=[o for o in sc.objects if o.get('part_name')=='铜柱M3_'+str(length)]
    body=standoff(length,posts[0].data.materials[0])
    for obj in posts:
        x,y=mount_axis(obj)
        obj.data=body
        obj.matrix_world=Matrix.Translation(Vector((x,y,base))*.001)

shape((0,-.01,cover_z),(70,90,cover_thickness),onyx,.55)
finish('盖板')
cover=objects['WRJ-盖板']
bpy.ops.mesh.primitive_cube_add(size=.001,location=(0,-.00001,cover_z*.001),scale=(58,78,5))
subtract(cover)
for x,y in axes:
    drill(cover,x,y,cover_z,1.7)

# Rear recess between the two screw bosses on the D435. The receptacle
# belongs to the camera so it stays in place when the cable is hidden.
shape((-39.5,-18.9,170),(4,1.25,8.9),tin,.53)
shape((-39.5,-18.24,170),(3.1,.22,8.1),ic,.11)
shape((-39.5,-18.06,170),(.75,.42,6.6),blue,.14)
finish('Intel_RealSense_Depth_Camera_D435',append=True)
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
# The power branch includes a dedicated regulated USB-C supply at the PDB.
shape((8,86,69),(7,4,5.6),onyx,.35)
label('5V DC', (8,86,71.84),1.55)
for k,m in enumerate([red,rubber]):
    d=(k-.5)*2.55
    lead([(8+d,86,70),(8+d,79,80),(2+d,72,95),(-9,65,115+d),
          (-37,60,127+d),(-53,45,129.3+d),(-51,31.3,129.3+d),(-39,31.3,129.3+d)],.89,m)
shape((-34.7,31.3,129.3),(10.4,10,5.7),rubber,.95)
shape((-29.5,31.3,129.3),(2,7.8,2.4),tin,.38)
shape((-40,31.3,129.3),(3.4,5.8,4.9),ic,.6)
finish('CarrierPower',['分电板','计算平台'])

# PX4 companion link. TELEM2 TX, RX and GND mate with Pi RX, TX and GND.
shape((15,-31.7,74.8),(8,3.6,5),ivory,.24)
shape((15,-33.55,75.2),(4,.8,2.5),ivory,.19)
for j in range(6):
    shape((15+(j-2.5)*1.24,-31.7,77.29),(.98,1.25,.11),pit)
for k,(pin,col,m) in enumerate([(2,4,ivory),(3,3,amber),(6,2,rubber)]):
    x=15+(pin-3.5)*1.24
    y=-(gpio_start+col*2.54)
    d=(k-1)*1.65
    lead([(x,-31.7,76.6),(x,-34,85),(9+d,-47,93),(8+d,-58-d,108+d),
          (19+d,-55-d,116+d),(24+d,-42,119+d),(31+d,-30,123+d),(31.3+d,-19,130),(31.3+d,-6,133),
          (31.4+d,16,138),(29,y,141.5),(25.77,y,138)],.47,m)
    shape((25.77,y,134.55),(2.42,2.45,8.6),ic,.14)
    shape((26.98,y,135.9),(.1,1.16,2.18),gold,.04)
finish('Telemetry',['飞控','计算平台'])

# Low-profile right angle USB-C plug and a horizontal USB-A plug.
shape((-39.5,-17.8,170),(2.8,2.6,7.7),tin,.35)
shape((-42,-14.3,170),(11.6,5.7,9.1),rubber,.85)
shape((-48.4,-14.3,170),(4.3,4.5,5.4),ic,.75)
lead([(-48,-14.3,170),(-55,-14.3,170),(-61,-25,165),(-55,-50,154),
      (-38,-66,146),(-13,-72,140),(1.1,-65,139.5),(1.1,-57,139.5)],1.64,rubber)
shape((1.1,-46,139.5),(12,3.5,4.4),tin,.3)
shape((1.1,-51.9,139.5),(14.1,11.7,6.8),rubber,.96)
shape((1.1,-58,139.5),(6.5,4.8,5.6),ic,.7)
label('USB 3.0',(1.1,-52,142.96),1.77)
finish('DepthUSB',['双目相机','计算平台'])
bm.free()
bpy.context.view_layer.update()
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.context.preferences.filepaths.save_version=0
exec(open('blender/loom_motion.py').read())
for obj in sc.objects:
    if 'loom' in obj: rig_loom(obj)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('assets/ljj.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=os.path.abspath('assets/ljj.glb'),export_extras=True,
    export_animations=False,export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6)
