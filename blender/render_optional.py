"""Render optional teaching fasteners without changing the saved scene."""

import os

import bpy
from mathutils import Vector


ROOT = "/Users/jingyi/Documents/Pierre/local/03_starlab/031_visualization/drone-viewer/drone-site"
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "assets", "crazyflie", "crazyflie-detailed.blend"))
for name in ("CF_VELCRO", "CF_TAPE"):
    group = bpy.data.objects[name]
    group.hide_render = False
    for obj in group.children_recursive:
        obj.hide_render = False
scene = bpy.context.scene
camera = bpy.data.objects["Preview_Camera"]
scene.camera = camera
camera.location = (.072, -.092, .105)
camera.rotation_euler = (Vector((0, 0, .017)) - camera.location).to_track_quat("-Z", "Y").to_euler()
camera.data.lens = 58
scene.render.resolution_x = 1500
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.cycles.samples = 56
scene.render.filepath = os.path.join(ROOT, "artifacts", "crazyflie-calibration", "round-04-optional.png")
bpy.ops.render.render(write_still=True)
print("OPTIONAL_FASTENERS_RENDER_COMPLETE")
