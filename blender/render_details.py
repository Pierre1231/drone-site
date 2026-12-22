"""Photographic checks of an existing .blend, without changing the saved scene."""

import math
import os

import bpy
from mathutils import Vector


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) if globals().get('__file__', '').endswith('render_details.py') else os.getcwd()
OUT = os.path.join(ROOT, 'artifacts', 'crazyflie-calibration')
ROUND = os.environ.get('CRAZYFLIE_DETAIL_ROUND', 'detail')
VIEWS = os.environ.get('CRAZYFLIE_VIEWS', 'motor,holder,under,top,front,back').split(',')

bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, 'assets', 'crazyflie', 'crazyflie-detailed.blend'))
scene = bpy.context.scene
camera = bpy.data.objects['Preview_Camera']
scene.camera = camera
scene.cycles.samples = int(os.environ.get('CRAZYFLIE_SAMPLES', 36))
scene.cycles.use_denoising = True
scene.render.resolution_percentage = int(os.environ.get('CRAZYFLIE_SCALE', 100))
camera.data.clip_start = .0005
camera.data.clip_end = 10


def render(name, size, location, target, width=None):
    if name not in VIEWS:
        return
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    camera.location = location
    if width:
        # +X is forward in both board photos. Look up at the underside with Y mirrored.
        camera.data.type = 'ORTHO'
        camera.data.ortho_scale = width
        camera.rotation_euler = (0, math.pi if location[2] < 0 else 0, -math.pi/2)
    else:
        camera.data.type = 'PERSP'
        camera.data.lens = 72
        camera.rotation_euler = (Vector(target)-camera.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = os.path.join(OUT, f'{ROUND}-{name}.png')
    bpy.ops.render.render(write_still=True)


if 'three-quarter' in VIEWS:
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1200
    scene.render.filepath = os.path.join(OUT, f'{ROUND}-three-quarter.png')
    bpy.ops.render.render(write_still=True)

render('motor', 1050, (-.028,-.083,.038), (.028,-.028,.016))
render('holder', 1100, (-.048,-.051,.097), (0,0,.021))
render('top', 1300, (0,0,.24), None, .118)
# The studio floor must not hide the lower half of the assembly.
bpy.data.objects['Preview_Ground'].hide_render = True
render('under', 1250, (-.043,-.082,-.092), (0,-.006,.012))
render('wire', 1050, (.004,-.071,-.023), (.023,-.023,.011))
for name in ['CF_MOTORS', 'CF_MOUNTS', 'CF_PROPS', 'CF_BATTERY_HOLDER', 'CF_PINS',
             'CF_BATTERY', 'CF_FOAM', 'CF_WIRES', 'CF_MOTOR_DETAILS', 'CF_BATTERY_WIRES']:
    for obj in bpy.data.objects[name].children_recursive:
        obj.hide_render = True
render('front', 1024, (0,0,.24), None, .076)
render('back', 1024, (0,0,-.24), None, .076)
print('DETAIL_CALIBRATION_COMPLETE', ROUND)
