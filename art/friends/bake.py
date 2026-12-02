"""Bake the open scene (including hand edits) into transparent sprite strips."""
import sys
from pathlib import Path
import bpy

out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y = 1320, 440
for name, frame in (("portraits", 1), ("walk", 6), ("joy", 9)):
    scene.frame_set(frame)
    scene.render.filepath = str(out / f"{name}.png")
    bpy.ops.render.render(write_still=True)
scene.render.resolution_x, scene.render.resolution_y = 480, 160
scene.cycles.samples = 24
for i in range(scene.frame_end):
    scene.frame_set(i + 1)
    scene.render.filepath = str(out / f"pose-{i}.png")
    bpy.ops.render.render(write_still=True)
