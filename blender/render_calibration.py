"""Render stable, non-destructive calibration views of the current .blend."""

import os

import bpy
from mathutils import Vector


ROOT = "/Users/jingyi/Documents/Pierre/local/03_starlab/031_visualization/drone-viewer/drone-site"
OUT = os.path.join(ROOT, "artifacts", "crazyflie-calibration")
ROUND = globals().get("CALIBRATION_ROUND", "round-04")

bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "assets", "crazyflie", "crazyflie-detailed.blend"))
scene = bpy.context.scene
camera = bpy.data.objects["Preview_Camera"]
scene.camera = camera
scene.cycles.samples = 56
scene.cycles.use_denoising = True


def aim(target):
    camera.rotation_euler = (Vector(target) - camera.location).to_track_quat("-Z", "Y").to_euler()


def render(name, width, height):
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)


# Direct overhead is useful for propeller handedness, arm geometry and wiring.
camera.data.type = "ORTHO"
camera.data.ortho_scale = .146
camera.location = (0, 0, .20)
camera.rotation_euler = (0, 0, 0)
render(f"{ROUND}-top.png", 1400, 1400)

# Remove the battery stack and propulsion parts for a bare control-board view.
for name in [
    "CF_MOTORS", "CF_MOUNTS", "CF_PROPS", "CF_BATTERY_HOLDER",
    "CF_BATTERY", "CF_FOAM", "CF_WIRES", "CF_MOTOR_DETAILS",
]:
    group = bpy.data.objects.get(name)
    if group:
        group.hide_render = True
        for obj in group.children_recursive:
            obj.hide_render = True
camera.data.type = "PERSP"
camera.data.lens = 62
camera.location = (.046, -.061, .106)
aim((0, 0, .015))
render(f"{ROUND}-board.png", 1500, 1200)

print("CALIBRATION_VIEWS_COMPLETE", ROUND)
