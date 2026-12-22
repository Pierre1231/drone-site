"""Render the exact saved asset that was exported to the website."""

import os

import bpy


ROOT = "/Users/jingyi/Documents/Pierre/local/03_starlab/031_visualization/drone-viewer/drone-site"
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "assets", "crazyflie", "crazyflie-detailed.blend"))
scene = bpy.context.scene
scene.camera = bpy.data.objects["Preview_Camera"]
scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.cycles.samples = 64
scene.render.filepath = os.path.join(ROOT, "artifacts", "crazyflie-calibration", "final-three-quarter.png")
bpy.ops.render.render(write_still=True)
print("FINAL_ASSET_RENDER_COMPLETE")
