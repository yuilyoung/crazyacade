"""Bake the open, editable Blender cast, optionally dressing and exporting it first."""
import argparse
import math
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from outfit_tools import dress_cast

parser = argparse.ArgumentParser()
parser.add_argument("out", type=Path)
parser.add_argument("--skin", choices=("classic", "sunset", "mint", "astronaut", "bee", "raincoat",
                                       "cat", "tabby", "tuxedo"), default="classic")
parser.add_argument("--model", type=Path, help="Also save the dressed editable .blend")
parser.add_argument("--portrait-only", action="store_true")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
cast = [bpy.data.objects[name + " / turntable"] for name in ("momo", "nori", "bibi", "toto")]
dress_cast(cast, args.skin)

portrait = scene.timeline_markers.get("Portrait")
scene.frame_set(portrait.frame if portrait else 1)
if args.model:
    target = args.model.resolve()
    if target.suffix.lower() != ".blend":
        raise ValueError("--model requires a .blend file")
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True, copy=True)
scene.render.resolution_x, scene.render.resolution_y = 4 * 384, 384
scene.render.filepath = str(out / "portraits.png")
bpy.ops.render.render(write_still=True)
if not args.portrait_only:
    scene.render.resolution_x, scene.render.resolution_y = 4 * 144, 144
    scene.frame_start = 1
    scene.frame_end = scene.timeline_markers["Blink"].frame
    for direction, degrees in (("down", 8), ("right", 57), ("up", 174), ("left", -57)):
        for actor in cast:
            actor.rotation_euler.z = math.radians(degrees)
        # A continuous animation pass reuses the scene and studio between
        # poses. Blender numbers from frame one; the runtime atlas is zero-based.
        scene.render.filepath = str(out / f"{direction}-frame-##")
        bpy.ops.render.render(animation=True)
        for frame in range(scene.frame_start, scene.frame_end + 1):
            (out / f"{direction}-frame-{frame:02}.png").replace(out / f"{direction}-{frame-1:02}.png")
