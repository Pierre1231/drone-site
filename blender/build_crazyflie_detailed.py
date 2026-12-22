"""Build a detailed Crazyflie 2.1 assembly and export it as GLB.

From the project root run Blender in background mode with this file as the
Python script. Inspect the saved Cycles views before calling export_files().
"""

import json
import math
import os
import struct
import bmesh
from mathutils import Vector
import bpy


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) if globals().get('__file__','').endswith('build_crazyflie_detailed.py') else os.getcwd()
ASSET = os.path.join(ROOT, "assets", "crazyflie")
OUT_GLB = os.path.join(ASSET, "crazyflie-detailed.glb")
OUT_BLEND = os.path.join(ASSET, "crazyflie-detailed.blend")


# ---------------------------------------------------------------------------
# Scene and collections

def clear_scene():
    # Remove every datablock, including objects left unlinked by an earlier
    # rebuild.  Keeping an orphan named CF_SHORT_PINS or CF_WIRES causes
    # Blender to suffix the next export node with ".001", which prevents the
    # web viewer from applying its assembly-stage visibility rules.
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        if collection.name != "Collection":
            bpy.data.collections.remove(collection)
    # Materials are module-level constants and are intentionally kept alive so
    # the rebuild can reuse their node setup safely.
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.cameras, bpy.data.lights):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0
    scene.unit_settings.length_unit = 'MILLIMETERS'
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.world.color = (0.015, 0.025, 0.032)
    scene["asset_name"] = "Crazyflie 2.1 detailed assembly"
    scene["asset_source"] = "Bitcraze mechanics and crazyflie-simulation"
    scene["asset_notes"] = "Official meshes plus educational wiring and fastening layers"


def make_collection(name, parent=None):
    coll = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(coll)
    return coll


def move_to_collection(obj, collection):
    for coll in list(obj.users_collection):
        coll.objects.unlink(obj)
    collection.objects.link(obj)


def make_group(name, collection, stage, description):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.empty_display_size = .004
    obj["part_id"] = name.lower().replace(" ", "-")
    obj["assembly_stage"] = stage
    obj["description"] = description
    collection.objects.link(obj)
    return obj


# ---------------------------------------------------------------------------
# Materials

def rgb(hex_value):
    srgb = [((hex_value >> shift) & 255) / 255 for shift in (16, 8, 0)]
    return tuple(value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4 for value in srgb)


def material(name, hex_value, metallic=0.0, roughness=.5, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    mat.diffuse_color = (*rgb(hex_value), 1.0)
    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb(hex_value), 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = .24
    if emission is not None:
        key = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
        bsdf.inputs[key].default_value = (*rgb(emission), 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def velcro_material():
    mat = material("Hook and loop textile", 0x171D21, roughness=.92)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 210
    noise.inputs["Detail"].default_value = 2.2
    noise.inputs["Roughness"].default_value = .8
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = .22
    bump.inputs["Distance"].default_value = .00025
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


MAT = {
    "pcb": material("PCB solder mask", 0x171819, metallic=0.0, roughness=.62),
    "pcb_edge": material("PCB edge", 0xB9A77E, metallic=.08, roughness=.62),
    "silk": material("PCB silkscreen", 0xE1E2DE, roughness=.68),
    "chip": material("IC package", 0x1B1C1E, roughness=.56),
    "chip_top": material("IC top marking", 0x25272A, roughness=.58),
    "metal": material("Machined metal", 0xAEB9BC, metallic=.82, roughness=.23),
    "gold": material("Gold plated contact", 0xD19A35, metallic=.82, roughness=.24),
    "motor": material("Motor can", 0xE4DCCD, metallic=.91, roughness=.216),
    "motor_dark": material("Motor end cap", 0x171A1C, metallic=.15, roughness=.34),
    "mount": material("Motor mount clear polymer", 0xE4E8ED, roughness=.235),
    "holder": material("Battery holder black PCB", 0x111619, roughness=.38),
    "battery": material("LiPo sleeve", 0xD4D6D7, metallic=.70, roughness=.32),
    "battery_label": material("Battery label", 0xF0EFEB, roughness=.78),
    "wire_red": material("Wire red", 0xE5271B, roughness=.36),
    "wire_white": material("Wire white", 0xE7E6E1, roughness=.42),
    "bearing": material("Nickel bearing", 0xAFA38A, metallic=.82, roughness=.32),
    "hub": material("Moulded nylon hub", 0x191E23, roughness=.33),
    "plug": material("Plug nylon", 0xF3F1E9, roughness=.42),
    "cell_wrap": material("Cell termination wrap", 0x36524F, metallic=.32, roughness=.32),
    "cell_tape": material("Polyimide tape", 0x83572D, metallic=.28, roughness=.38),
    "foil_edge": material("Foil creases", 0xEBE7DD, metallic=.78, roughness=.23),
    "ink": material("Battery ink", 0x253452, roughness=.78),
    "ceramic": material("Ceramic capacitors", 0x9F8F74, roughness=.57),
    "led_lens": material("Unlit LED diffuser", 0xF5EAD6, roughness=.3),
    "wire_black": material("Wire black", 0x121317, roughness=.38),
    "tape": material("Cloth electrical tape", 0x242526, roughness=.88),
    "foam": material("Battery foam", 0x303334, roughness=.98),
    "velcro": velcro_material(),
    "prop_cw": material("Propeller CW", 0x20262C, roughness=.315),
    "prop_ccw": material("Propeller CCW", 0x20262C, roughness=.315),
    "usb": material("USB shell", 0xBEC7C8, metallic=.7, roughness=.22),
    "connector": material("Motor connector polymer", 0xE3E2D8, roughness=.48),
    "header_plastic": material("Header black nylon", 0x111214, roughness=.58),
    "solder": material("Lead free solder", 0xC7CCCB, metallic=.78, roughness=.34),
}

for node in MAT["mount"].node_tree.nodes:
    if node.type == 'BSDF_PRINCIPLED':
        node.inputs["Transmission Weight"].default_value = .53
        node.inputs["Alpha"].default_value = .39
        node.inputs["IOR"].default_value = 1.46
if hasattr(MAT["mount"], "surface_render_method"):
    MAT["mount"].surface_render_method = 'DITHERED'
MAT["mount"].diffuse_color = (*rgb(0xE4E8ED), .39)
for prop_material in (MAT["prop_cw"], MAT["prop_ccw"]):
    prop_material.node_tree.nodes.get("Principled BSDF").inputs["Specular IOR Level"].default_value = .36


# ---------------------------------------------------------------------------
# Geometry helpers

def set_material(obj, mat):
    if obj.data and hasattr(obj.data, "materials"):
        obj.data.materials.clear()
        obj.data.materials.append(mat)


def parent(obj, group):
    obj.parent = group
    if group.users_collection:
        move_to_collection(obj, group.users_collection[0])
    return obj


def bevel(obj, width=.0003, segments=3):
    if not width or not obj or not obj.data or obj.type != 'MESH':
        return obj
    mod = obj.modifiers.new("Soft manufactured edge", 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    return obj


def box(name, size, location, mat, group, bevel_width=.00025, rotation=None):
    # Avoid two full scene updates per small plug, terminal or package.
    obj = box_batch(name, [(size, (0,0,0))], mat, group, 0)
    obj.location = location
    obj.rotation_euler = rotation or (0,0,0)
    bevel(obj, bevel_width, 3)
    return obj


def box_batch(name, boxes, mat, group, bevel_width=.000025):
    """Combine repeated manufactured details into one drawable mesh."""
    vertices = []
    faces = []
    face_pattern = [
        (0, 3, 2, 1), (4, 5, 6, 7),
        (0, 1, 5, 4), (1, 2, 6, 5),
        (2, 3, 7, 6), (3, 0, 4, 7),
    ]
    for size, location in boxes:
        sx, sy, sz = [value * .5 for value in size]
        x, y, z = location
        start = len(vertices)
        vertices.extend([
            (x - sx, y - sy, z - sz), (x + sx, y - sy, z - sz),
            (x + sx, y + sy, z - sz), (x - sx, y + sy, z - sz),
            (x - sx, y - sy, z + sz), (x + sx, y - sy, z + sz),
            (x + sx, y + sy, z + sz), (x - sx, y + sy, z + sz),
        ])
        faces.extend(tuple(start + index for index in face) for face in face_pattern)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    for coll in group.users_collection:
        coll.objects.link(obj)
        break
    set_material(obj, mat)
    if bevel_width:
        bevel(obj, bevel_width, 1)
    return parent(obj, group)


def cylinder(name, radius, depth, location, mat, group, vertices=32, rotation=None, bevel_width=.00015):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation or (0, 0, 0))
    obj = bpy.context.object
    obj.name = name
    set_material(obj, mat)
    bevel(obj, bevel_width, 2)
    return parent(obj, group)


def ring_cylinder(name, outer_radius, inner_radius, depth, location, mat, group, segments=64):
    """Manufactured hollow cylinder with explicit inner and outer walls."""
    vertices = []
    faces = []
    x, y, z = location
    for radius, height in [
        (outer_radius, z - depth * .5), (outer_radius, z + depth * .5),
        (inner_radius, z - depth * .5), (inner_radius, z + depth * .5),
    ]:
        for index in range(segments):
            angle = math.tau * index / segments
            vertices.append((x + radius * math.cos(angle), y + radius * math.sin(angle), height))
    for index in range(segments):
        nxt = (index + 1) % segments
        faces.append((index, nxt, segments + nxt, segments + index))
        faces.append((2 * segments + nxt, 2 * segments + index, 3 * segments + index, 3 * segments + nxt))
        faces.append((segments + index, segments + nxt, 3 * segments + nxt, 3 * segments + index))
        faces.append((nxt, index, 2 * segments + index, 2 * segments + nxt))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    for coll in group.users_collection:
        coll.objects.link(obj)
        break
    set_material(obj, mat)
    for index, poly in enumerate(mesh.polygons):
        poly.use_smooth = index % 4 < 2
    bevel(obj, .00007, 2)
    return parent(obj, group)


def curve(name, points, mat, group, radius=.00045, resolution=3):
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions = '3D'
    data.resolution_u = 12
    data.bevel_depth = radius
    data.bevel_resolution = resolution
    spline = data.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for bp, point in zip(spline.bezier_points, points):
        bp.co = point
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'
    obj = bpy.data.objects.new(name, data)
    # Curves belong to the group collection via the collection where the group lives.
    for coll in group.users_collection:
        coll.objects.link(obj)
        break
    set_material(obj, mat)
    return parent(obj, group)


def import_binary_stl(path, name, mat, collection, group=None, scale=1.0, smooth=False):
    with open(path, 'rb') as handle:
        data = handle.read()
    count = struct.unpack_from('<I', data, 80)[0]
    offset = 84
    vertices = []
    faces = []
    for _ in range(count):
        offset += 12
        start = len(vertices)
        for _ in range(3):
            x, y, z = struct.unpack_from('<fff', data, offset)
            vertices.append((x * scale, y * scale, z * scale))
            offset += 12
        faces.append((start, start + 1, start + 2))
        offset += 2
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    if smooth:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.0000001)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    if group:
        parent(obj, group)
    return obj


def mark_sharp_edges(obj, angle=math.radians(32)):
    """Keep molded rims crisp while retaining smooth curved blade surfaces."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for edge in bm.edges:
        if len(edge.link_faces) == 2:
            edge.smooth = edge.calc_face_angle() < angle
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def assign_header_materials(obj):
    """The official header STL contains twenty pins and two nylon spacers."""
    obj.data.materials.append(MAT["header_plastic"])
    for poly in obj.data.polygons:
        z_values = [obj.data.vertices[index].co.z for index in poly.vertices]
        if min(z_values) >= .012999 and max(z_values) <= .015001:
            poly.material_index = 1


def point_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def set_group_render_hidden(group, hidden):
    group.hide_render = hidden
    for obj in group.children_recursive:
        obj.hide_render = hidden


def add_text(name, body, location, scale, mat, group, rotation=(0, 0, 0)):
    data = bpy.data.curves.new(name, 'FONT')
    data.body = body
    data.align_x = 'CENTER'
    data.align_y = 'CENTER'
    data.size = scale
    data.resolution_u = 3
    data.extrude = 0
    data.bevel_depth = 0
    obj = bpy.data.objects.new(name, data)
    for coll in group.users_collection:
        coll.objects.link(obj)
        break
    obj.location = location
    obj.rotation_euler = rotation
    set_material(obj, mat)
    return parent(obj, group)


# ---------------------------------------------------------------------------
# Detail profiles use millimetres. The saved scene, GLB and viewer use metres.
MM = .001
MOTOR_RADIUS = 46.0
MOTOR_Z = 9.0  # CF21 mount datum is the internal can stop, 9 mm above the feet
PCB_TOP, PCB_BOTTOM = 15.63, 14.02
PROP_Z = 27.2
ARM_ANGLES = (-45, -135, 135, 45)  # +X is the antenna, -Y is starboard


def mm(v):
    return Vector(v) * MM


def block(name, dims, position, material, group, radius=.045, angle=0):
    return box(name, mm(dims), mm(position), material, group, radius * MM, (0, 0, angle))


def batch(name, items, material, group, radius=0):
    return box_batch(name, [(mm(size), mm(pos)) for size, pos in items], material, group, radius * MM)


def mesh_mm(name, coords, faces, mat, group, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([mm(point) for point in coords], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    group.users_collection[0].objects.link(obj)
    set_material(obj, mat)
    if smooth:
        for face in mesh.polygons:
            face.use_smooth = True
    return parent(obj, group)


def revolve(name, profile, mat, group, sides=48):
    """Closed (radius, height) section. A nonzero return radius forms a bore."""
    coords, faces = [], []
    for j, (radius, height) in enumerate(profile):
        offset = j * sides
        nxt = ((j + 1) % len(profile)) * sides
        for i in range(sides):
            angle = math.tau * i / sides
            coords.append((radius * math.cos(angle), radius * math.sin(angle), height))
            k = (i + 1) % sides
            faces.append((offset + i, offset + k, nxt + k, nxt + i))
    obj = mesh_mm(name, coords, faces, mat, group, True)
    mark_sharp_edges(obj, math.radians(55))
    return obj


def blade_pair(name, hand, mat, props):
    """45 mm brushed 2.1 blades, lofted through the silhouette in the kit photo.

    Span, projected half chord, sweep, pitch and section thickness. The tip
    closes along a rounded arc. Reversing pitch *and* sweep changes handedness.
    """
    stations = [
        (1.35, 1.38, 0, 28, .92), (1.85, 1.84, 0, 28, .84),
        (2.5, 2.03, .03, 27, .80), (3.6, 2.25, .08, 25, .73),
        (5, 2.56, .13, 22, .66), (7, 3.0, .18, 19, .60),
        (9, 3.42, .20, 16.8, .56), (11, 3.78, .20, 15.1, .52),
        (13, 4.02, .14, 13.8, .49), (15, 4.12, .06, 12.6, .46),
        (16.8, 4.08, -.08, 11.6, .43), (18.3, 4.03, -.20, 10.8, .41),
        (19.5, 3.90, -.34, 10.1, .39), (20.35, 3.68, -.54, 9.7, .37),
        (21.05, 3.32, -.81, 9.4, .36), (21.55, 2.90, -1.13, 9.2, .345),
        (21.97, 2.29, -1.46, 9, .33), (22.27, 1.60, -1.68, 8.9, .31),
        (22.44, .83, -1.79, 8.8, .27), (22.50, .18, -1.82, 8.7, .18),
    ]
    coords, faces = [], []
    sections = 32
    for side in (1, -1):
        for j, (span, chord, sweep, pitch, thickness) in enumerate(stations):
            base = len(coords)
            for i in range(sections):
                a = math.tau * i / sections
                u = math.cos(a)
                # Tangential coordinate +Y is the leading edge of a CCW blade.
                camber = chord * .095 * (1 - u * u) * (1 + .14 * u)
                skin = thickness * .5 * math.sin(a) * (1 + .30 * u)
                z = chord * u * math.tan(math.radians(pitch)) + camber + skin
                coords.append((side * span, side * hand * (sweep + chord * u), z))
                if j:
                    k = (i + 1) % sections
                    quad = (base-sections+i, base-sections+k, base+k, base+i)
                    faces.append(quad if hand > 0 else quad[::-1])
            if j in (0, len(stations) - 1):
                cap = tuple(range(base, base + sections))
                faces.append(cap if (j > 0) == (hand > 0) else cap[::-1])
    blade = mesh_mm(name, coords, faces, mat, props, True)
    blade['prop_rotation'] = 'CCW' if hand > 0 else 'CW'
    blade['reference'] = 'Crazyflie 2.1 stock 45 mm photographic reconstruction'
    return blade


def fit_bore(mount):
    """Round out the faceted interference fit against the installed motor."""
    bm = bmesh.new()
    bm.from_mesh(mount.data)
    # The low resolution CAD export has long chords across the bore. Split
    # just those edges instead of subdividing the tiny hooks and thin feet.
    def on_wall(v):
        return v.co.y > -.00001 and math.hypot(v.co.x, v.co.z) < .00375

    for _ in range(3):
        edges = [e for e in bm.edges if all(on_wall(v) for v in e.verts)
                 and math.hypot(*(e.verts[0].co - e.verts[1].co).xz) > .00092
                 and max(v.co.y for v in e.verts) > .0001]
        if not edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=1)
        for vert in bm.verts:
            co = vert.co
            r = math.hypot(co.x, co.z)
            if (co.y > .00001 or (co.y > -.00001 and r > .00328)) and .002 < r < .00355:
                co.x *= .00355 / r
                co.z *= .00355 / r
    bm.to_mesh(mount.data)
    bm.free()
    mount.data.update()


def propulsion(mounts, motors, details, props):
    # Local CAD axes: Y up, Z along the arm towards the board; its two cable
    # catches and landing legs are part of the mesh. No nested sleeve or feet.
    mount = import_binary_stl(os.path.join(ASSET, 'CF21_MotorMounts.stl'), 'CF21_mount_1',
                              MAT['mount'], mounts.users_collection[0], mounts, scale=MM, smooth=True)
    fit_bore(mount)
    mark_sharp_edges(mount, math.radians(38))
    can = revolve('official_motor_1', [
        (3.22, 9.15), (3.39, 9.16), (3.47, 9.23), (3.5, 9.32),
        (3.5, 9.56), (3.46, 9.61), (3.50, 9.68), (3.50, 24.24),
        (3.485,24.31), (3.475,24.36), (3.50,24.43), (3.50, 24.52),
        (3.48, 24.64), (3.38, 24.77), (3.21, 24.84), (1.63,24.84), (1.47,24.80), (1.08, 24.80),
        (1.08, 24.56), (3.22, 24.56),
    ], MAT['motor'], motors, 64)
    cap = revolve('motor_1_bottom_cap', [(3.23,9), (3.32,9.08), (3.32,9.39), (.04,9.39), (.04,9)], MAT['motor_dark'], details, 36)
    bearing = revolve('motor_1_bearing', [(1.15,24.68),(1.15,24.87),(.93,25),(.41,25),(.41,24.68)], MAT['bearing'], details, 36)
    shaft = cylinder('motor_1_shaft', .0004, .0035, (0, 0, 0), MAT['metal'], details, 24, bevel_width=.000025)
    for poly in shaft.data.polygons:
        poly.use_smooth = len(poly.vertices) == 4
    hub = revolve('M1_hub', [(1.78,-1.92),(1.96,-1.83),(2.02,-1.64),(2.03,1.14),
                             (2.15,1.45),(2.15,1.62),(2.02,1.75),(1.76,1.80),
                             (1.52,1.80),(1.46,1.765),(1.38,1.80),(.78,1.80),(.59,1.75),(.41,1.54),(.41,-1.83),(.55,-1.92)], MAT['hub'], props, 48)
    blades = {}
    for i, degrees in enumerate(ARM_ANGLES, 1):
        angle = math.radians(degrees)
        x, y = MOTOR_RADIUS * math.cos(angle), MOTOR_RADIUS * math.sin(angle)
        for template, z in [(mount, MOTOR_Z), (can,0), (cap,0), (bearing,0), (shaft,26.75), (hub,PROP_Z)]:
            obj = template
            if i != 1:
                obj = template.copy()
                obj.name = template.name.replace('1', str(i), 1) if template != mount else f'CF21_mount_{i}'
                template.users_collection[0].objects.link(obj)
            obj.location = mm((x, y, z))
            if template == mount:
                obj.rotation_euler = (math.pi / 2, 0, angle - math.pi / 2)
        hand = 1 if i in (1, 3) else -1
        direction = 'CCW' if hand == 1 else 'CW'
        name = f'M{i}_{direction}'
        if hand not in blades:
            obj = blades[hand] = blade_pair(name, hand, MAT[f'prop_{direction.lower()}'], props)
        else:
            obj = blades[hand].copy()
            obj.name = name
            props.users_collection[0].objects.link(obj)
        obj.location = mm((x, y, PROP_Z))
        # As in the product shot, park the blades across the arms for inspection.
        obj.rotation_euler.z = angle + math.pi / 2 + math.radians((8, -12, -5, 14)[i-1])


def sampled_route(points, samples):
    """Round the bends first, then resample by distance so the wire pitch is constant."""
    pts = [Vector(p) for p in points]
    poly = [pts[0]]
    for i, (p, q) in enumerate(zip(pts, pts[1:])):
        u = (q - pts[max(i-1, 0)]).normalized() * (q-p).length
        v = (pts[min(i+2, len(pts)-1)] - p).normalized() * (q-p).length
        for j in range(1, 17):
            t = j / 16
            poly.append(p + (q-p) * (3-2*t)*t*t + (u*(1-t) - v*t)*t*(1-t))
    distances = [0]
    for a, b in zip(poly, poly[1:]):
        distances.append(distances[-1] + (b-a).length)
    result = []
    i = 1
    for j in range(samples+1):
        d = distances[-1] * (j / samples)
        while distances[i] < d:
            i += 1
        result.append(poly[i-1].lerp(poly[i], (d-distances[i-1]) / (distances[i]-distances[i-1])))
    return result


def tube(name, path, radius, mat, group, sides=8):
    # A parallel-transport frame keeps the cross section stable through bends.
    coords, faces = [], []
    axis = (path[1]-path[0]).orthogonal().normalized()
    for j, center in enumerate(path):
        forward = (path[min(j+1,len(path)-1)] - path[max(j-1,0)]).normalized()
        binormal = forward.cross(axis).normalized()
        axis = binormal.cross(forward).normalized()
        for i in range(sides):
            a = math.tau * i / sides
            coords.append(center + radius * (axis * math.cos(a) + binormal * math.sin(a)))
            if j:
                k = j*sides+i
                n = j*sides+(i+1)%sides
                faces.append((k-sides, n-sides, n, k))
    obj = mesh_mm(name, coords, faces, mat, group, True)
    obj['length_mm'] = round(sum((b-a).length for a,b in zip(path,path[1:])), 2)
    return obj


# Positions along an arm, measured from the aircraft centre. The two catches
# are 8.5 and 16.7 mm inboard of the shaft, in the gap at CAD Y = 2.8..4.2.
MOTOR_ROUTE = [(44.2,9.18), (43.88,7.48), (42.12,6.95), (40.48,8.19),
               (39.9,10.55), (38.6,12.39), (37.5,12.48), (34.3,12.53),
               (29.3,12.48), (26.6,12.33), (24.5,12.45), (22.54,12.62), (21.95,12.62)]


def motor_wiring(wires, pcb):
    for idx, degrees in enumerate(ARM_ANGLES, 1):
        angle = math.radians(degrees)
        radial = Vector((math.cos(angle), math.sin(angle), 0))
        lateral = Vector((-radial.y, radial.x, 0))
        def loc(r, z, offset=0):
            return radial*r + lateral*offset + Vector((0,0,z))
        samples = 132
        route = sampled_route([loc(*p) for p in MOTOR_ROUTE], samples)
        for side, color in enumerate(('wire_white', 'wire_black')):
            path = []
            for j, point in enumerate(route):
                along = (route[min(samples, j+1)] - route[max(0, j-1)]).normalized()
                progress = min(1, max(0, (j-5)/(samples-13)))
                # Slightly uneven hand twist, with straight tails entering the crimp.
                turns = 8 * progress + .12 * math.sin(math.tau * progress)
                phase = math.tau * turns + side * math.pi
                spread = .247 + .378 * max(0, 1 - min(j, samples-j)/7)**2
                path.append(point + spread * (lateral*math.cos(phase) + along.cross(lateral)*math.sin(phase)))
            tube(f'M{idx}_wire_{side+1}', path, .239, MAT[color], wires, 10)
        # The fixed receptacle is soldered underneath the board. The plug is
        # grouped with its wire, so unplugging never removes the board socket.
        block(f'M{idx}_socket', (3.55,4.15,2.55), loc(19.50,12.75), MAT['connector'], pcb, .12, angle)
        block(f'M{idx}_socket_mouth', (.10,3.44,1.94), loc(21.27,12.66), MAT['motor_dark'], pcb, .025, angle)
        block(f'M{idx}_motor_connector', (1.77,3.15,1.69), loc(21.93,12.64), MAT['plug'], wires, .09, angle)
        block(f'M{idx}_latch', (.54,3.55,.38), loc(22.6,11.86), MAT['plug'], wires, .055, angle)
        for side in (-1,1):
            block(f'M{idx}_crimp_window_{side}', (.74,.48,.045), loc(22.03,11.79,side*.625), MAT['bearing'], wires, .018, angle)
            block(f'M{idx}_socket_contact_{side}', (.8,.46,.27), loc(17.45,13.88,side*.625), MAT['solder'], pcb, .02, angle)


def sockets(name, group, z, height):
    """Two rows of moulded 2 mm receptacles with recessed, chamfered mouths."""
    coords, faces, inserts = [], [], []
    for sign in (-1, 1):
        y = sign * 11
        for x in range(-9, 10, 2):
            # A continuous shell is shared by adjacent square wells.
            start = len(coords)
            for k, (w, h, level) in enumerate(((1.0,.96,z), (1.0,.96,z+height-.12),
                                              (.94,.87,z+height), (.47,.47,z+height),
                                              (.35,.35,z+height-.22), (.35,.35,z+.25))):
                coords.extend([(x+dx*w, y+dy*h, level) for dx,dy in [(-1,-1),(1,-1),(1,1),(-1,1)]])
                if k:
                    for i in range(4):
                        if k == 1 and ((i==1 and x<9) or (i==3 and x>-9)):
                            continue
                        a = start + (k-1)*4 + i
                        b = start + (k-1)*4 + (i+1)%4
                        faces.append((a,b,b+4,a+4))
            faces.append((start+3,start+2,start+1,start))
            # Recessed brass leaves on either side of the 0.5 mm pin.
            for direction in (-1, 1):
                inserts.append(((.075,.42,height-.60),(x+direction*.315,y,z+height*.5)))
            inserts.append(((.66,.64,.08),(x,y,z+.25)))
    mesh_mm(name, coords, faces, MAT['header_plastic'], group)
    batch(name+'_contact_springs', inserts, MAT['gold'], group)


def holder_and_pins(pins, holder, pcb):
    # Adjust the short end and the 0.066 mm offset of the simulation pins so
    # their centre lines go through both ten-way sockets, without long spikes.
    pin_mesh = import_binary_stl(os.path.join(ASSET, '2_pinheaders.stl'), 'official_long_pin_headers',
                                 MAT['metal'], pins.users_collection[0], pins, smooth=True)
    assign_header_materials(pin_mesh)
    for v in pin_mesh.data.vertices:
        x, y, z = v.co * 1000
        if abs(z-13) < .01 or abs(z-15) < .01:
            v.co.z -= .001
        else:
            v.co.x += .0000664
            v.co.z = .012 if z < 11 else .027
    mark_sharp_edges(pin_mesh)
    bevel(pin_mesh, .00004, 1)
    # Preserve the outline and open windows of the simulation deck. Replace
    # its two solid rails with the real female connectors and staggered feet.
    deck = import_binary_stl(os.path.join(ASSET, 'battery_holder.stl'), 'official_battery_holder',
                             MAT['holder'], holder.users_collection[0], holder, smooth=True)
    bm = bmesh.new()
    bm.from_mesh(deck.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > .026], context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(deck.data)
    bm.free()
    deck.data.materials.append(material("Cut laminate", 0x75664A, roughness=.65))
    for v in deck.data.vertices:
        v.co.z = .02470 if v.co.z < .025 else .02536
        if abs(abs(v.co.y)-.009) < .00001:
            v.co.y *= 8.45/9
        if abs(v.co.x) < .002:
            v.co.x *= .80
    for face in deck.data.polygons:
        face.use_smooth = False
        if abs(face.normal.z) < .5:
            face.material_index = 1
    bevel(deck, .000065, 3)
    sockets('holder_sockets', holder, 25.36, 2.15)
    sockets('board_sockets', pcb, PCB_TOP, 1.84)
    for label, group, z in [('holder',holder,25.36),('board',pcb,PCB_TOP)]:
        pads, solder, outlines = [], [], []
        for sign in (-1,1):
            for j, x in enumerate(range(-9,10,2)):
                side = sign if j%2 == (sign>0) else -sign
                y = 11*sign + 1.48*side
                pads.append(((.92,1.4,.045),(x,y,z+.028)))
                solder.append(((.62,1.28,.15),(x,y-.15*side,z+.101)))
                solder.append(((.59,.25,.34),(x,y-.47*side,z+.21)))
            for d in (-1,1):
                outlines.append(((.06,2.56,.02),(d*10,11*sign,z+.018)))
                outlines.append(((19.96,.06,.02),(0,11*sign+d*1.25,z+.018)))
        batch(label+'_gold_lands', pads, MAT['gold'], group)
        batch(label+'_tinned_feet', solder, MAT['solder'], group, .024)
        batch(label+'_print', outlines, MAT['silk'], group)
    for name, line, x, size in [('front','www.bitcraze.se',9.03,1.18),
                               ('center','CF battery holder',0,1.28),('rev','Rev.A',-9.02,1.16)]:
        add_text('battery_holder_label_'+name, line, mm((x,0,25.38)), size*MM, MAT['silk'], holder, (0,0,-math.pi/2))


def lipo(battery, foam):
    # The 30 x 20 x 7 envelope includes the crimp and the dark protection strip.
    block('foam_battery_pad', (19.2,18.6,.83), (0,0,17.25), MAT['foam'], foam, .27)
    block('LiPo_foil_pouch', (29.65,19.54,6.94), (0,0,21.17), MAT['battery'], battery, 1.05)
    block('cell_protection_wrap', (7.25,19.70,6.95), (-11.21,0,21.17), MAT['cell_wrap'], battery, .68)
    folds, ribs = [], []
    for sign in (-1,1):
        folds.append(((26.5,.21,4.6),(1.06,sign*9.81,21.1)))
        folds.append(((28.0,.19,.29),(.25,sign*9.85,23.39)))
        for i in range(15):
            t = (i-7)/7
            ribs.append(((.13,1.12,4.56-.3*math.cos(i)),(sign*14.86,t*1.21*7,21.22+.22*math.sin(i))))
    batch('LiPo_foil_seams', folds, MAT['foil_edge'], battery, .07)
    batch('LiPo_foil_crimp', ribs, MAT['battery'], battery, .057)
    block('LiPo_protection_tape', (1.06,18.56,5.51), (-14.52,0,21.25), MAT['cell_tape'], battery, .33)
    crimps = []
    for i in range(14):
        y = (i-6.5)*1.31
        crimps.append(((6.23,.106,.054),(-11.09,y,24.652)))
        crimps.append(((.067,.145,5.62),(-15.052,y,21.2)))
    batch('LiPo_sleeve_ridges', crimps, MAT['foil_edge'], battery, .016)
    block('battery_paper_label', (20.95,17.84,.048), (3.14,0,24.661), MAT['battery_label'], battery, .018)
    for i, line in enumerate(['HV 682030P', '0.925Wh', '3.7V 250mAh']):
        add_text('LiPo_ink_'+str(i), line, mm((5.77-1.48*i,0,24.697)), .00151, MAT['ink'], battery, (0,0,-math.pi/2))


# The cell and aircraft each have their own cable. The two parts of the plug
# meet under the rear edge so the extra lead stays out of the propeller disc.
CELL_LEAD = [(-14.6,-8.42,21.20),(-17.96,-8.65,21.18),(-19.96,-8.64,20.17),
             (-21.17,-8.51,17.21),(-21.51,-8.16,13.26),(-20.05,-7.82,10.19),
             (-18.30,-7.11,8.62),(-15.05,-6.45,8.18)]
BOARD_LEAD = [(-14.69,-5.51,16.38),(-16.61,-5.51,16.76),(-17.85,-5.51,16.38),
              (-18.2,-5.51,15.53),(-18.2,-5.51,14.35),(-18.17,-5.51,13.58),
              (-16.61,-5.32,12.03),(-12.9,-5.05,11.60),(-9.06,-4.97,11.31),
              (-6.82,-5.7,10.08),(-7.23,-6.31,8.54),(-9.52,-6.45,8.18)]


def power_harness(group, pcb):
    for sign, pole, mat in [(1,'positive',MAT['wire_red']), (-1,'negative',MAT['wire_black'])]:
        y = -5.51 + sign*1.22
        block('battery_pad_'+pole, (2.28,2.22,.18), (-14.7,y,15.68), MAT['solder'], pcb, .075)
        ring_cylinder('battery_relief_'+pole, .00122, .00091, .00155, mm((-18.20,y,14.81)), MAT['solder'], pcb, 24)
        block('relief_tab_'+pole, (1.53,2.11,1.53), (-16.50,y,14.81), MAT['pcb'], pcb, .22)
        # Two parallel insulated wires at each end of the keyed connection.
        cell = [Vector((x,y+sign*.78,z)) for x,y,z in CELL_LEAD]
        tube('battery_'+pole+'_lead', sampled_route(cell, 40), .53, mat, group, 12)
        board = [Vector((x,y+sign*(1.22 if i<6 else .91),z)) for i,(x,y,z) in enumerate(BOARD_LEAD)]
        tube('board_'+pole+'_lead', sampled_route(board, 60), .67, mat, group, 12)
    block('battery_connector', (3.47,4.52,3.01), (-13.61,-6.45,8.18), MAT['plug'], group, .22)
    block('battery_connector_socket', (2.92,4.83,3.24), (-10.58,-6.45,8.18), MAT['connector'], group, .16)
    block('battery_connector_latch', (3.31,1.38,.41), (-12.72,-6.45,6.59), MAT['plug'], group, .11)
    block('battery_connector_key', (.88,4.99,3.42), (-11.65,-6.45,8.18), MAT['plug'], group, .095)
    for sign in (-1, 1):
        block('battery_contact_window', (1.33,.78,.08), (-13.96,-6.45+sign,6.67), MAT['bearing'], group, .025)


def photo_finish(side):
    """Use the supplied face photos only on the planar solder mask for the
    tiny legends and passives. All connectors and major packages are 3D."""
    path = os.path.join(ROOT, 'artifacts', 'crazyflie-calibration', 'references', f'official-board-{side}.png')
    mat = material('Board '+side+' print', 0xffffff, roughness=.56)
    nodes = mat.node_tree.nodes
    tex = nodes.get('PCB photograph') or nodes.new('ShaderNodeTexImage')
    tex.name = 'PCB photograph'
    tex.image = bpy.data.images.load(path, check_existing=True)
    if not tex.image.packed_file:
        tex.image.pack()
    tex.location = (-440, 320)
    mat.node_tree.links.new(tex.outputs['Color'], nodes.get('Principled BSDF').inputs['Base Color'])
    return mat


def board_outline(body):
    # Trace the 2.1 outline around the two header rows. The stock simulation
    # mesh has straight shoulders, a thick USB stub and no edge cutouts.
    outer = [(13.57,4.1),(13.65,5.55),(13.93,7.47),(14.51,9.45),
             (15.3,11.49),(16.44,13.64),(17.77,15.50),(19.68,17.68),
             (26.00,24.01),(26.05,24.39),(26.40,24.76),(26.88,24.83),
             (28.65,26.70),(28.65,26.91),(26.91,28.65),(26.70,28.65),
             (24.83,26.88),(24.76,26.40),(24.39,26.05),(24.01,26.00),
             (17.68,19.68),(15.50,17.82),(13.64,16.57),(11.49,15.48),
             (9.45,14.66),(7.47,14.08),(5.55,13.75),(3.9,13.6),(2.68,13.56),
             (2.16,13.67),(1.83,14.0),(1.59,14.77)]
    nose = [(18.32,.63),(18.14,.81),(16.1,.83),(15.25,1.08),(14.61,1.52),
            (14.10,2.19),(13.79,2.95)]
    rear = [(-16.95,.1),(-16.95,7.17),(-16.68,7.33),(-15.88,7.51),(-15.28,7.91),
            (-14.98,8.53),(-14.88,9.22),(-15.12,10.5)]
    notch = [(1.31*math.cos(a*math.pi/12),15-1.31*math.sin(a*math.pi/12)) for a in range(1,12)]
    side = nose + outer + notch + [(-x,y) for x,y in reversed(outer[5:])] + list(reversed(rear))
    border = side + [(x,-y) for x,y in reversed(side)]
    n = len(border)
    vertices = [(x,y,z) for z in (PCB_BOTTOM, PCB_TOP) for x,y in border]
    faces = [tuple(range(n,2*n)), tuple(reversed(range(n)))]
    faces.extend((i, (i+1)%n, n+(i+1)%n, n+i) for i in range(n))
    obj = mesh_mm('Crazyflie_21_FR4', vertices, faces, MAT['pcb'], body)
    mesh = obj.data
    uv = mesh.uv_layers.new(name='PCB print')
    # The bottom image looks through the board from below, mirroring Y.
    for index, (face, cx, cy, sx, sy) in enumerate([('front',514,429,-12.43,12.42),('back',510,444,12.76,12.76)]):
        mesh.materials.append(photo_finish(face))
        polygon = mesh.polygons[index]
        polygon.material_index = index+1
        for loop in polygon.loop_indices:
            x,y,_ = vertices[mesh.loops[loop].vertex_index]
            uv.data[loop].uv = ((cx+sx*y)/1024, 1-(cy-sy*x)/1024)
    for i in (-1,1):
        ring_cylinder('board_mounting_eyelet', .00162,.00111,.00172, mm((0,15*i,14.83)), MAT['solder'], body, 24)
    return obj


def electronics(group):
    # Top packages follow the antenna-up view of the Rev.B1 board. The main
    # LQFP and the four motor receptacles are on the opposite face.
    top = PCB_TOP
    block('nRF51822_radio_MCU', (6.15,6.15,.86), (.76,-4,top+.43), MAT['chip'], group, .12)
    block('BMI088_IMU', (3.16,4.49,.83), (-.06,4.84,top+.42), MAT['chip'], group, .08)
    block('BMP388_pressure_sensor', (2.38,2.91,.86), (4.82,2.37,top+.43), MAT['bearing'], group, .16)
    cylinder('BMP388_port', .00018,.00005,mm((5.22,2.85,top+.87)),MAT['chip_top'],group,20,bevel_width=.00001)
    block('power_regulator', (3.21,3.19,.74), (-9.89,-5.91,top+.37), MAT['chip'], group, .085)
    block('integrated_motor_driver', (3.10,3.08,.78), (8.23,-1.96,top+.39), MAT['chip'], group, .08)
    block('STM32F405_main_MCU', (10,10,1.4), (-2.1,-1.03,PCB_BOTTOM-.70), MAT['chip'], group, .18)
    add_text('STM32F405_laser_mark', 'ST   ARM\nSTM32F405', mm((-2.1,-1.03,PCB_BOTTOM-1.41)), .00108, MAT['chip_top'], group, (math.pi,0,math.pi/2))
    add_text('radio_mark', 'N51822', mm((.76,-4,top+.87)), .00076, MAT['chip_top'], group, (0,0,math.pi/2))
    pins = []
    for cx,cy,z,width,count,pitch in [(-2.1,-1.03,13.78,10,16,.65),(.76,-4,15.75,6.15,12,.45),
                                     (8.23,-1.96,15.75,3.1,6,.44),(-9.89,-5.91,15.75,3.21,6,.44)]:
        length = 1.52 if z<14 else .53
        for j in range(count):
            p = (j-(count-1)*.5)*pitch
            for sign in (-1,1):
                d = (width/2+length*.35)*sign
                pins.extend([((length,.235,.24),(cx+d,cy+p,z)),((.235,length,.24),(cx+p,cy+d,z))])
    batch('IC_tinned_leads', pins, MAT['solder'], group, .019)
    for i, degrees in enumerate(ARM_ANGLES,1):
        angle = math.radians(degrees)
        x,y = 21.52*math.cos(angle), 21.52*math.sin(angle)
        block(f'LED_{i}_package', (1.31,3.66,.61), (x,y,top+.32), MAT['solder'], group, .06, angle)
        block(f'LED_{i}', (1.4,2.64,.78), (x,y,top+.43), MAT['led_lens'], group, .11, angle)
    # Raised SMT clusters on each face, with metallic end terminations.
    ceramic, pads = [], []
    for x,y,underside,rot in [(10.4,4,False,0),(10.5,5.65,False,0),(11,7.23,False,0),
                (3,1.54,False,1),(1.23,1.25,False,1),(-3.8,6.04,False,0),(-5.5,6.04,False,0),
                (-7,6.08,False,0),(-5.45,4.19,False,0),(-6.76,4.17,False,0),(-10.2,8.5,False,0),
                (-7.72,-2.11,False,1),(-9.64,-1.97,False,1),(-11.36,-1.75,False,1),(-13.25,-1.91,False,1),
                (-9.27,3.15,True,1),(-12.77,-4.75,True,0),(-12.95,-6.35,True,0),(11.76,6.11,True,1),
                (11.89,8.37,True,1),(9.45,3.75,True,0),(8.38,-6.92,True,1),(-2.25,-9.15,True,0)]:
        z = PCB_BOTTOM-.26 if underside else top+.26
        ceramic.append(((.77,1.39,.49) if rot else (1.39,.77,.49), (x,y,z)))
        for sign in (-1,1):
            pads.append(((.81,.32,.52) if rot else (.32,.81,.52), (x+(1-rot)*.62*sign,y+rot*.62*sign,z)))
    batch('PCB_ceramics', ceramic, MAT['ceramic'], group, .035)
    batch('PCB_terminations', pads, MAT['solder'], group, .018)
    block('USB_micro_B_shell', (5.14,7.39,2.02), (-15.84,2.49,16.66), MAT['usb'], group, .28)
    block('USB_opening', (.1,6.63,1.55), (-18.39,2.49,16.66), MAT['motor_dark'], group, .044)
    block('USB_tongue', (.18,4.42,.42), (-18.42,2.49,16.59), MAT['chip_top'], group, .042)
    for sign in (-1,1):
        block('USB_retention', (1.88,.74,.025), (-16.85,2.49+sign*2.27,17.68), MAT['chip'], group, .01)
    block('debug_socket', (3.99,8.12,1.96), (-14.65,2.85,13.04), MAT['connector'], group, .14)
    block('power_button', (2.92,3.58,1), (13.11,-7.66,16.13), MAT['metal'], group, .17, -.23)
    block('button_cap', (1.22,1.96,.67), (13.29,-7.71,16.78), MAT['chip'], group, .12, -.23)
    block('antenna', (3.46,1.46,.93), (16.07,0,16.10), MAT['led_lens'], group, .12)
    block('UFL_jack', (2.87,2.84,.75), (9.52,-2.21,13.65), MAT['connector'], group, .11)
    ring_cylinder('UFL_ring',.00096,.00072,.00049, mm((9.52,-2.21,13.11)), MAT['gold'],group,20)


# Model assembly

def build_model():
    clear_scene()
    root = make_collection("CRAZYFLIE_2_1_DETAILED", None)
    official = make_collection("CRAZYFLIE_HARDWARE", root)
    detail = make_collection("PCB_COMPONENT_DETAIL", root)
    wiring = make_collection("WIRE_ROUTING_AND_FASTENERS", root)
    optional = make_collection("OPTIONAL_TEACHING_PARTS", root)

    body = make_group("CF_BODY", official, 0, "Crazyflie 2.1 control board and frame")
    motors = make_group("CF_MOTORS", official, 1, "Four 7 mm coreless DC motors")
    mounts = make_group("CF_MOUNTS", official, 1, "Four 7 mm motor mounts")
    pins = make_group("CF_PINS", official, 3, "Long expansion headers")
    holder = make_group("CF_BATTERY_HOLDER", official, 3, "Battery holder deck")
    battery = make_group("CF_BATTERY", official, 4, "250 mAh 1S LiPo")
    props = make_group("CF_PROPS", official, 5, "CW and CCW propellers")
    foam = make_group("CF_FOAM", wiring, 4, "Foam battery pad")
    velcro = make_group("CF_VELCRO", optional, 4, "Optional hook and loop battery strap")
    tape = make_group("CF_TAPE", optional, 2, "Optional cloth tape wire retainers")
    wire_group = make_group("CF_WIRES", wiring, 2, "Four two-conductor motor wire paths")
    battery_wire_group = make_group("CF_BATTERY_WIRES", wiring, 4, "Battery lead and two-pin power plug")
    pcb_detail = make_group("CF_PCB_DETAILS", detail, 0, "Educational PCB components")
    motor_detail = make_group("CF_MOTOR_DETAILS", detail, 1, "Motor end caps, shaft bearings and axles")

    board_outline(body)
    electronics(pcb_detail)
    propulsion(mounts, motors, motor_detail, props)
    motor_wiring(wire_group, pcb_detail)
    holder_and_pins(pins, holder, pcb_detail)
    lipo(battery, foam)
    power_harness(battery_wire_group, pcb_detail)

    # Optional teaching fasteners. No floating tape over the printed arms.
    block('velcro_long_piece', (3.9,28.6,.38), (0,0,27.78), MAT['velcro'], velcro, .12)
    for sign in (-1,1):
        block('velcro_fold', (3.9,.38,3.36), (0,sign*14.15,26.09), MAT['velcro'], velcro, .12)
        block('velcro_stitched_edge', (.12,27.9,.052), (sign*1.67,0,27.98), MAT['chip_top'], velcro, .021)
    block('velcro_overlap_patch', (4.05,5,.38), (0,-6.7,28.1), MAT['velcro'], velcro, .11)
    for i in (1,3):
        angle = math.radians(ARM_ANGLES[i-1])
        def tape_pos(r,offset,z):
            return (r*math.cos(angle)-offset*math.sin(angle),r*math.sin(angle)+offset*math.cos(angle),z)
        block(f'wire_tape_wrap_{i}', (2.1,4.8,.16), tape_pos(26.7,0,11.77), MAT['tape'], tape, .07, angle)
        for sign in (-1,1):
            block('wire_tape_fold', (2.1,.16,2.6), tape_pos(26.7,sign*2.33,13.01), MAT['tape'], tape, .07, angle)

    # Optional service items stored in a separated collection for later toggles.
    service_collection = make_collection("OPTIONAL_SERVICE_ITEMS", None)
    usb_service = make_group("CF_USB_CABLE", service_collection, 99, "Micro USB service cable")
    short_pin_service = make_group("CF_SHORT_PINS", service_collection, 99, "Short expansion headers")
    # A compact USB plug and cable coil off to the front left, clearly separated from the installed assembly.
    box("service_usb_plug", (.006, .004, .003), (-.075, -.055, .006), MAT["usb"], usb_service, .0003)
    curve("service_usb_cable", [(-.075, -.055, .006), (-.092, -.066, .004), (-.110, -.050, .002)], MAT["wire_black"], usb_service, .0010, 3)
    box("service_usb_a_shell", (.012, .012, .0045), (-.112, -.050, .004), MAT["usb"], usb_service, .00035)
    box("service_usb_a_insert", (.010, .010, .0020), (-.113, -.050, .004), MAT["chip"], usb_service, .0002)
    for row, x in enumerate((-.078, -.073), 1):
        box(f"short_header_{row}_nylon", (.0020, .0200, .0020), (x, .008, .0020), MAT["header_plastic"], short_pin_service, .00012)
        for i in range(10):
            box(f"short_header_{row}_pin_{i+1}", (.0005, .0005, .0080), (x, -.00107 + i * .002, .0040), MAT["metal"], short_pin_service, .000035)

    # Add object metadata to help the viewer and future catalog generation.
    for obj in bpy.context.scene.objects:
        if obj.type in {'MESH', 'CURVE', 'FONT'} and "part_id" not in obj:
            obj["part_id"] = obj.name.lower().replace("_", "-")
            obj["source"] = "Bitcraze official mesh or educational detail layer"

    # Preview studio, excluded from the GLB export.
    studio = make_collection("PREVIEW_STUDIO", None)
    set_group_render_hidden(velcro, True)
    set_group_render_hidden(tape, True)
    set_group_render_hidden(usb_service, True)
    set_group_render_hidden(short_pin_service, True)
    bpy.ops.object.camera_add(location=(.088, -.197, .165))
    camera = bpy.context.object
    camera.name = "Preview_Camera"
    camera.data.lens = 69
    camera.data.clip_start = .0005
    camera.data.clip_end = 10
    camera.data.dof.use_dof = False
    camera.data.dof.focus_distance = (Vector((0, 0, .017)) - camera.location).length
    camera.data.dof.aperture_fstop = 5.6
    point_at(camera, (0, 0, .014))
    move_to_collection(camera, studio)
    bpy.context.scene.camera = camera
    bpy.ops.object.light_add(type='AREA', location=(.12, -.12, .22))
    key = bpy.context.object
    key.name = "Preview_Key"
    key.data.energy = 260
    key.data.shape = 'DISK'
    key.data.size = .125
    point_at(key, (0, 0, .012))
    move_to_collection(key, studio)
    bpy.ops.object.light_add(type='AREA', location=(-.15, .08, .10))
    fill = bpy.context.object
    fill.name = "Preview_Fill"
    fill.data.energy = 105
    fill.data.size = .095
    point_at(fill, (0, 0, .014))
    move_to_collection(fill, studio)
    bpy.ops.object.light_add(type='POINT', location=(0, 0, .08))
    rim = bpy.context.object
    rim.name = "Preview_Rim"
    rim.data.energy = 7
    move_to_collection(rim, studio)

    # Narrow studio flags give nickel a distinct dark/light vertical reflection
    # without painting a highlight into its colour or changing the shadow.
    for j, (angle, width) in enumerate([(18,.034), (104,.061), (192,.042), (267,.048),
                                       (43,.076), (154,.091), (230,.038), (302,.072)]):
        a = math.radians(angle)
        bpy.ops.mesh.primitive_plane_add(size=1, location=(.14*math.cos(a),.14*math.sin(a),.012))
        flag = bpy.context.object
        flag.name = f'Preview_Flag_{j}'
        flag.scale = (width,.48,1)
        flag.rotation_euler = (math.pi/2,0,a+math.pi/2)
        flag.visible_camera = flag.visible_shadow = flag.visible_diffuse = False
        flag.visible_transmission = False
        if j < 4:
            set_material(flag, material('Studio flag', 0x373B41, roughness=1))
        else:
            set_material(flag, material('Strip reflector', 0xFFFFFF, emission=0xFFFAF3, emission_strength=1.35))
        move_to_collection(flag, studio)
        flag.hide_set(True)
    # Ground plane for the .blend preview only.
    bpy.ops.mesh.primitive_plane_add(size=.5, location=(0, 0, -.00003))
    ground = bpy.context.object
    ground.name = "Preview_Ground"
    set_material(ground, material("Preview Ground", 0xF3F3F2, roughness=.86))
    ground.scale = (20, 20, 20)
    ground.visible_glossy = False
    ground.hide_set(True)
    move_to_collection(ground, studio)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = globals().get('CALIBRATION_SAMPLES', 64)
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = .12
    if bpy.app.version < (5, 0, 0):
        scene.world.use_nodes = True
    world_bg = scene.world.node_tree.nodes.get('Background')
    world_bg.inputs['Color'].default_value = (.72, .74, .76, 1)
    world_bg.inputs['Strength'].default_value = .32
    for obj in studio.objects:
        if obj.type == 'LIGHT':
            obj.data.energy *= .0025
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1200
    scene.render.resolution_percentage = globals().get('CALIBRATION_SCALE', 100)
    calibration_round = globals().get('CALIBRATION_ROUND', os.environ.get('CRAZYFLIE_DETAIL_ROUND', 'round-17'))
    scene.render.filepath = os.path.join(ROOT, 'artifacts', 'crazyflie-calibration', f'{calibration_round}-three-quarter.png')
    os.makedirs(os.path.dirname(scene.render.filepath), exist_ok=True)
    if not globals().get('SKIP_RENDER', False) and not os.environ.get('CRAZYFLIE_DETAIL_ROUND'):
        bpy.ops.render.render(write_still=True)

    # Select the assembly root for a useful Blender viewport state.
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    for area in bpy.context.screen.areas if bpy.context.screen else []:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.region_3d.view_distance = .155
            space.region_3d.view_location = (0, 0, .015)
            space.clip_start = .0005
            space.clip_end = 10
            space.overlay.show_extras = False
            space.overlay.show_floor = False
            space.shading.color_type = 'MATERIAL'
    for group in [velcro, tape, usb_service, short_pin_service]:
        for child in group.children_recursive:
            child.hide_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)


def teaching_routes():
    """Export the very same centre lines as the insulation in the GLB."""
    def meters(points):
        return [[round(value * MM, 8) for value in point] for point in points]

    guides = {}
    for i, degrees in enumerate(ARM_ANGLES, 1):
        angle = math.radians(degrees)
        guides[f'm{i}'] = meters((r * math.cos(angle), r * math.sin(angle), z)
                                for r, z in MOTOR_ROUTE + [(19.5, 12.75)])
    guides['battery'] = meters(CELL_LEAD + list(reversed(BOARD_LEAD)))
    guides['deck'] = meters([(-9, 11, 12), (-9, 11, 26.5)])
    return guides


def export_files():
    """Export only a reviewed scene. Save the rig and reference images in the .blend."""
    studio = bpy.data.collections['PREVIEW_STUDIO']
    bpy.context.scene.collection.children.unlink(studio)
    try:
        bpy.ops.export_scene.gltf(
            filepath=OUT_GLB,
            export_format='GLB',
            export_apply=True,
            use_selection=False,
            export_cameras=False,
            export_lights=False,
            export_extras=True,
            export_image_format='JPEG',
            export_jpeg_quality=93,
        )
    finally:
        bpy.context.scene.collection.children.link(studio)
    with open(os.path.join(ROOT, 'js', 'crazyflie-routes.js'), 'w', encoding='utf-8') as file:
        file.write('// Generated by blender/build_crazyflie_detailed.py with the GLB. Units are metres, Z up.\n')
        file.write('export const CF_ROUTES = {\n')
        for name, route in teaching_routes().items():
            file.write(f'    {name}: [\n')
            for point in route:
                file.write('        ' + json.dumps(point) + ',\n')
            file.write('    ],\n')
        file.write('};\n')
    print(f'CRAZYFLIE GLB EXPORTED: {OUT_GLB}')


# Open the existing .blend to export from the exact scene seen in the renders.
if globals().get('EXPORT_REVIEWED_SCENE', False):
    bpy.ops.wm.open_mainfile(filepath=OUT_BLEND)
    export_files()
else:
    build_model()
