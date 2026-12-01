"""Pack four Blender strips into separate, alpha-edged WebP atlases."""
import argparse
from pathlib import Path

from PIL import Image, ImageFilter

PUBLIC = Path(__file__).resolve().parents[2] / "Server/public/assets/characters"
CAST = ("momo", "nori", "bibi", "toto")
DIRECTIONS = ("down", "right", "up", "left")
TILE = 112
POSE_COUNT = 22


def ink_outline(frame):
    # Keep a dark outer contour at normal battlefield zoom on pale AND dark tiles.
    alpha = frame.getchannel("A").filter(ImageFilter.MaxFilter(5))
    under = Image.new("RGBA", frame.size, (32, 53, 63))
    under.putalpha(alpha)
    return Image.alpha_composite(under, frame)


def publish(image, name, quality):
    output = PUBLIC / (name + ".webp")
    pending = output.with_suffix(".webp.tmp")
    image.save(pending, format="WEBP", quality=quality, method=6)
    pending.replace(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("strips", type=Path)
    args = parser.parse_args()
    sheets = [Image.new("RGBA", (TILE * POSE_COUNT, TILE * 4)) for _ in CAST]
    for row, direction in enumerate(DIRECTIONS):
        for col in range(POSE_COUNT):
            with Image.open(args.strips / f"{direction}-{col:02}.png") as strip:
                for i, sheet in enumerate(sheets):
                    tile = strip.crop((i * 144, 0, (i + 1) * 144, 144)).convert("RGBA")
                    tile = ink_outline(tile).resize((TILE, TILE), Image.Resampling.LANCZOS)
                    bounds = tile.getchannel("A").point(lambda a: 255 if a >= 128 else 0).getbbox()
                    if not bounds or min(bounds[0], bounds[1], TILE - bounds[2], TILE - bounds[3]) < 2:
                        raise ValueError(f"{CAST[i]} {direction} frame {col} touches the sprite edge")
                    sheet.paste(tile, (col * TILE, row * TILE))
    PUBLIC.mkdir(parents=True, exist_ok=True)
    for sheet, name in zip(sheets, CAST):
        publish(sheet, name, 88)
    with Image.open(args.strips / "portraits.png") as portraits:
        publish(portraits, "portraits", 94)


if __name__ == "__main__":
    main()
