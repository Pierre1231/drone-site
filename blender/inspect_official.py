"""Inspect the locally cached official Bitcraze Blender scene."""

import json
import os

import bpy
from mathutils import Vector


ROOT = "/Users/jingyi/Documents/Pierre/local/03_starlab/031_visualization/drone-viewer/drone-site"
SOURCE = "/private/tmp/crazyflie-simulation/meshes/blender_files/cf2_assembly.blend"
REPORT = os.path.join(ROOT, "artifacts", "crazyflie-calibration", "official-scene.json")

bpy.ops.wm.open_mainfile(filepath=SOURCE)
report = {
    "source": SOURCE,
    "objects": [],
    "materials": [],
    "world": bpy.context.scene.world.color[:] if bpy.context.scene.world else None,
}
for obj in bpy.context.scene.objects:
    item = {
        "name": obj.name,
        "type": obj.type,
        "location": list(obj.location),
        "rotation": list(obj.rotation_euler),
        "scale": list(obj.scale),
        "dimensions": list(obj.dimensions),
        "materials": [mat.name for mat in obj.data.materials] if obj.data and hasattr(obj.data, "materials") else [],
    }
    if obj.type == "MESH":
        corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        item["bounds_min"] = [min(v[axis] for v in corners) for axis in range(3)]
        item["bounds_max"] = [max(v[axis] for v in corners) for axis in range(3)]
        item["polygons"] = len(obj.data.polygons)
    report["objects"].append(item)
for mat in bpy.data.materials:
    entry = {"name": mat.name, "diffuse_color": list(mat.diffuse_color)}
    if mat.use_nodes:
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            entry["base_color"] = list(bsdf.inputs["Base Color"].default_value)
            entry["metallic"] = bsdf.inputs["Metallic"].default_value
            entry["roughness"] = bsdf.inputs["Roughness"].default_value
    report["materials"].append(entry)
with open(REPORT, "w", encoding="utf-8") as handle:
    json.dump(report, handle, ensure_ascii=False, indent=2)
print("OFFICIAL_SCENE_REPORT", REPORT)
