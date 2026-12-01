"""Bake the OPEN .blend scene (including any hand edits) into transparent strips."""
import math
import sys
from pathlib import Path

import bpy

out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
cast = [bpy.data.objects[name + " / turntable"] for name in ("momo", "nori", "bibi", "toto")]
scene.frame_set(1)
scene.render.resolution_x, scene.render.resolution_y = 4 * 384, 384
scene.render.filepath = str(out / "portraits.png")
bpy.ops.render.render(write_still=True)
scene.render.resolution_x, scene.render.resolution_y = 4 * 144, 144
for direction, degrees in (("down", 8), ("right", 74), ("up", 174), ("left", -74)):
    for actor in cast:
        actor.rotation_euler.z = math.radians(degrees)
    for frame in range(scene.frame_end):
        scene.frame_set(frame + 1)
        scene.render.filepath = str(out / f"{direction}-{frame:02}.png")
        bpy.ops.render.render(write_still=True)
