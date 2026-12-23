"""Bake cable station and ownership into a UV set for the LJJ viewer."""
import bmesh
from mathutils import Vector

def rig_loom(obj):
    mesh=obj.data
    # Procedural bevels and text may already carry texture coordinates.
    # These solid-colour parts must expose Cable as TEXCOORD_0.
    for layer in list(mesh.uv_layers):
        mesh.uv_layers.remove(layer)
    bm=bmesh.new()
    bm.from_mesh(mesh)
    ranges=list(mesh['strand_ranges'])
    sizes=[b-a-16 for a,b in zip(ranges[::2],ranges[1::2])]
    uv=bm.loops.layers.uv.new('Cable')
    kind=obj.name.rstrip('0123456789')
    index=0
    for start in bm.verts:
        if start.tag: continue
        start.tag=True
        stack=[start]
        part=[]
        while stack:
            v=stack.pop()
            part.append(v)
            for edge in v.link_edges:
                other=edge.other_vert(v)
                if not other.tag:
                    stack.append(other)
                    other.tag=True
        part.sort(key=lambda v:v.index)
        center=sum((v.co for v in part),Vector())*(1000/len(part))
        tube=len(part) in sizes
        board=False
        if tube:
            assert len(part)==sizes[index]
            board=kind=='Pack' and index in (1,3)
            index+=1
        elif kind=='Pack':
            board=center.y>98.45 or center.z>55
        # t=0 is the fixed end, t=1 is the detachable shell. End caps
        # are separate mesh islands and share the terminal ring weights.
        def tip(p):
            if kind=='Signal': return p.z>76
            if kind=='Regulated': return p.y<42
            if kind=='CarrierPower': return p.z<90
            if kind=='Telemetry': return p.z<100
            if kind=='DepthUSB': return p.z<150
            if kind=='Pack': return p.z<50
            return False
        for j,v in enumerate(part):
            t=float(tip(center))
            if tube:
                t=(j//8)/(len(part)//8-1)
                if kind in ('Telemetry','CarrierPower','Pack'): t=1-t
            for loop in v.link_loops:
                loop[uv].uv=(t,float(board))
    assert index==len(sizes)
    bm.to_mesh(mesh)
    bm.free()
