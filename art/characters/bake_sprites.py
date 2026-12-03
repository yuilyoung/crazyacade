"""Bake the OPEN .blend scene (including any hand edits) into transparent strips."""
import math
import sys
from pathlib import Path

import bpy

out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
cast = [bpy.data.objects[name + " / turntable"] for name in ("momo", "nori", "bibi", "toto")]
portrait = scene.timeline_markers.get("Portrait")
scene.frame_set(portrait.frame if portrait else 1)
scene.render.resolution_x, scene.render.resolution_y = 4 * 384, 384
scene.render.filepath = str(out / "portraits.png")
bpy.ops.render.render(write_still=True)
scene.render.resolution_x, scene.render.resolution_y = 4 * 144, 144
# A three-quarter profile leaves room between the near eye and the muzzle
# while preserving a directional nose, tail or shoulder bag on each side.
for direction, degrees in (("down", 8), ("right", 57), ("up", 174), ("left", -57)):
    for actor in cast:
        actor.rotation_euler.z = math.radians(degrees)
    # The browser's atlas ends at Blink. Portrait is a separate large image.
    for frame in range(scene.timeline_markers["Blink"].frame):
        scene.frame_set(frame + 1)
        scene.render.filepath = str(out / f"{direction}-{frame:02}.png")
        bpy.ops.render.render(write_still=True)
