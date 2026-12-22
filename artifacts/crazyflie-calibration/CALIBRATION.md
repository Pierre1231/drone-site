# Crazyflie 2.1 model calibration

## Early iterations

1. Bitcraze `crazyflie-simulation` Blender/STL files establish assembly coordinates and dimensions.
2. Bitcraze `bitcraze-mechanics` 47-17 propeller STL files provide the higher-detail propeller geometry.
3. The official store photographs are the intended appearance reference. Their known baseline is black FR4, silver motor cans, translucent off-white motor sockets, a silver LiPo pouch and black propellers.
4. Hook-and-loop and cloth tape are optional teaching parts. They are excluded from the standard assembled appearance.



## Round 01

- Evidence: `round-01-three-quarter.png`.
- Incorrect pale PCB/propeller appearance.
- PCB components floated above the official board surface.
- The entire header, including its nylon spacer, used a metallic material.
- Optional service objects appeared in the standard assembled view.

## Round 02

- Evidence: `round-02-three-quarter.png`, `round-02-top.png`, `round-02-board.png`.
- Converted hex colors from sRGB to linear RGB and reduced unwanted specular response.
- Rebuilt motor cans at 64 sides using the official 6.46 × 10.58 mm dimensions.
- Separated header pin and nylon spacer materials.
- Moved PCB components to the official 16.247 mm board surface.
- Replaced the invented gold traces with IC pins, solder pads and passive components.
- Corrected USB placement to the asymmetric +X board edge.
- The simulator's long white arm covers still hid the FR4 arms in the assembled view.

## Round 03

- Evidence: `round-03-three-quarter.png`.
- Separated the simulator-only arm covers from the motor sockets and feet.
- Exposed the black FR4 arms, pale solder pads and Bitcraze silkscreen.
- Raised the product camera to make the battery stack and wiring easier to inspect.
- Added expansion-header solder pads.

## Round 04

- Evidence: `round-04-three-quarter.png`, `round-04-top.png`, `round-04-board.png`, `round-04-optional.png`.
- Rebuilt 7 × 15 mm motor cans and hollow 7 mm sockets using Bitcraze's parametric mount dimensions.
- Retained the official landing-foot geometry and moved the arm clamp surfaces below and beside the FR4.
- Corrected all four wire paths to start at the motor bottom, pass the arm hooks and terminate at M1–M4.
- Added a separate battery lead group, foam placement and an identifiable optional hook-and-loop strap.
- Checked the standard assembly, overhead layout, bare PCB and optional teaching-fastener scene.

## Web optimization

- Removed unnecessary text extrusion and reduced internal wire-curve sampling.
- Reduced the GLB from 7,461,764 bytes and 256,294 triangles to 3,499,344 bytes and 79,667 triangles.
- Completed the two 10-pin spare headers and the second USB connector, then retained every assembly group in the final 3,777,572-byte, 83,619-triangle GLB with 173 named nodes.
- Excluded the preview camera, lights and ground from the GLB.
- `final-three-quarter.png` is rendered from the exact final saved `.blend`, after optimization and accessory completion.

## Current Crazyflie 2.1 model

The [kit photograph](references/official-kit.png) and the two board photographs supplied by the user determine the visual variant. The [Bitcraze guide](https://www.bitcraze.io/documentation/tutorials/getting-started-with-crazyflie-2-x/) shows wire twisting, the two catches and plug attachment. The default assembly excludes the optional tape and strap.

- [Round 11](round-11-three-quarter.png) showed disconnected leads, a weak metal reflection and exposed pin ends.
- [Round 12](round-12-three-quarter.png) replaced the simulation covers with the CF21 mounting CAD, moved the connectors below the board, added twisted wire pairs and reconstructed the rounded blades from the kit silhouette. The 47-17 CAD files remain reference material.
- [Round 13](round-13-top.png) corrected the orientation of the printed holder, board eyelets and folded battery leads. [Round 14](round-14-three-quarter.png) separated reflections on the cylindrical cans.
- [Round 15](round-15-three-quarter.png) uses studio reflectors and a separate web lighting setup. Inspect the [motor](round-15-motor.png), [holder](round-15-holder.png), [underside](round-15-under.png), [front](round-15-front.png) and [back](round-15-back.png).

The 45 mm blade loft, 46 mm motor centre radius, component envelopes and exact lead bends are visual reconstructions. Printed details use the supplied board images. The socket press fits and through-pin interfaces have overlapping geometry. This asset is for teaching and visual inspection, not fabrication.

From the project root, run these commands with Blender 5.2. Review the renders before the final export. The export writes the GLB and js/crazyflie-routes.js together.

```sh
blender --background --factory-startup --python blender/build_crazyflie_detailed.py
blender --background --factory-startup --python blender/render_details.py
blender --background --factory-startup --python-expr "EXPORT_REVIEWED_SCENE=True; exec(open('blender/build_crazyflie_detailed.py').read())"
```

## Rounds 16 and 17

Compare the top views with `references/official-kit.png` and the motor and holder close-ups with `references/official-motors.webp` and `references/official-holder.webp`. The names of the other local reference files can be misleading. In particular, `official-assembled.jpg` shows the underside of the bare board.

- Round 16 softened the reflections on the metal cans and darkened the exposed deck laminate. The top view showed a sharp outer corner on the wider propeller tips. The wire view shows the two-hook route described in the [Bitcraze assembly guide](https://www.bitcraze.io/documentation/tutorials/getting-started-with-crazyflie-2-x/).
- Round 17 rounds that corner, narrows the highlight on the motor and adds recessed contacts inside the header sockets. The twist count and cable slack are visual estimates.

Set CRAZYFLIE_DETAIL_ROUND to a unique name when running both Python scripts in one Blender invocation. Set CRAZYFLIE_VIEWS to three-quarter,motor,holder,top,wire,under for the full set of assembly views.
