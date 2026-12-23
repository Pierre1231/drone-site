"""Sample JS cable poses against the Blender meshes, in CAD millimetres."""
import os,bpy,json,subprocess
from mathutils import Vector
from mathutils.bvhtree import BVHTree
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('assets/ljj.blend'))
data=json.loads(subprocess.check_output(['node','blender/ljj-frames.mjs']))
obs={'机架顶板':(3,85),'机架底座':(0,0),'分电板':(1,22),'px4飞控':(2,48),'Nano_and_Xavier_Carrier':(4,109),'盖板':(4,161),'电池':(5,108),'铝柱':(3,26),'电池仓':(0,-58),'电池挡板':(0,-58)}
parts={}
wires={}
for o in bpy.context.scene.objects:
    m=o.data
    if 'loom' not in o and o.get('part_name') not in obs:continue
    vs=[o.matrix_world@v.co*1000 for v in m.vertices]
    fs=[p.vertices[:] for p in m.polygons]
    if 'loom' not in o:
        parts[o.name]=(vs,fs,*obs[o['part_name']])
        continue
    kind=o.name if o.name.startswith('Signal') else o.name.rstrip('0123456789')
    uv=m.uv_layers['Cable'].data
    points=[None]*len(vs)
    for l in m.loops:
        u,v=uv[l.index].uv
        points[l.vertex_index]=(vs[l.vertex_index],*data['weights' if v<.5 else 'pack'][round(u*1000)],kind if v<.5 else 'PackBoard')
    wires[o.name]=(points,fs)
cache={}
for frame in data['frames']:
    stage,i,c,off=(frame[k] for k in ('stage','i','c','offset'))
    obstacles={}
    for name,(vs,fs,k,d) in parts.items():
        if k>stage:continue
        z=off[k]*d
        t=(name,z)
        if t not in cache:cache[t]=BVHTree.FromPolygons([v+Vector((0,0,z) if k!=5 else (0,z,0)) for v in vs],fs)
        obstacles[name]=cache[t]
    trans={name:[Vector(a[k]) for k in ['base','tip','bow']] for name,a in c.items()}
    for name,(pts,fs) in wires.items():
        if name in ['DepthUSB','CarrierPower','Telemetry'] and stage<4: continue
        if name.startswith('Phase'):continue
        def vertex(v,w,b,n):
            a,d,e=trans[n]
            return v+a+d*w+e*b
        vs=[vertex(*p) for p in pts]
        t=BVHTree.FromPolygons(vs,fs)
        for k,b in obstacles.items():
            hits=t.overlap(b)
            if not hits: continue
            # Fixed contacts and the first millimetres of pin engagement.
            if k=='WRJ-分电板' and (name in ['Pack','Regulated'] or name.startswith('Supply')):continue
            if i==1 and ((k=='WRJ-px4飞控' and name.startswith('Signal')) or
                         (k=='WRJ-Nano_and_Xavier_Carrier' and name=='DepthUSB')): continue
            if stage==5 and (name,k) in [('Telemetry','WRJ-px4飞控'),('DepthUSB','WRJ-Nano_and_Xavier_Carrier'),('CarrierPower','WRJ-分电板')]: continue
            if k=='WRJ-电池' and name=='Pack':continue
            if k=='WRJ-px4飞控' and (name.startswith('Signal') or name=='Regulated') and stage in [4,5]: continue
            if k=='WRJ-Nano_and_Xavier_Carrier' and name in ['CarrierPower','Telemetry']:continue
            location=tuple(round(x) for x in vs[fs[hits[0][0]][0]])
            raise AssertionError((stage,i,name,k,location))
        obstacles[name]=t
print('Passed',len(data['frames']),'sampled cable poses')
