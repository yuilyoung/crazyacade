"""Pack four Blender strips into separate, alpha-edged WebP atlases."""
import argparse
from pathlib import Path

from PIL import Image, ImageFilter

PUBLIC = Path(__file__).resolve().parents[2] / "Server/public/assets/characters"
CAST = ("momo", "nori", "bibi", "toto")
DIRECTIONS = ("down", "right", "up", "left")
TILE = 112
POSE_COUNT = 22


def ink_outline(frame, width):
    # Match the warm ink in the eyes. A thicker silhouette than the internal
    # seams keeps the face and costume together when a tile is downsampled.
    alpha = frame.getchannel("A").filter(ImageFilter.MaxFilter(2 * width + 1))
    under = Image.new("RGBA", frame.size, (64, 45, 62))
    under.putalpha(alpha)
    return Image.alpha_composite(under, frame)


def publish(image, directory, name, quality):
    output = directory / (name + ".webp")
    pending = output.with_suffix(".webp.tmp")
    image.save(pending, format="WEBP", quality=quality, method=6)
    pending.replace(output)


def pack_first_poses(directory):
    """Use the shipped idle frames, so taking over from the small sheet keeps the same ground point."""
    first = Image.new("RGBA", (TILE * len(CAST), TILE * (len(DIRECTIONS) + 1)))
    for column, character in enumerate(CAST):
        with Image.open(directory / (character + ".webp")) as source:
            first.paste(source.crop((0, 0, TILE, TILE * len(DIRECTIONS))), (column * TILE, 0))
    with Image.open(directory / "portraits.webp") as portraits:
        first.paste(portraits.resize((first.width, TILE), Image.Resampling.LANCZOS), (0, TILE * len(DIRECTIONS)))
    publish(first, directory, "first-poses", 88)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("strips", type=Path)
    parser.add_argument("--skin", choices=("classic", "sunset", "mint", "astronaut", "bee", "raincoat",
                                           "cat", "tabby", "tuxedo"), default="classic")
    args = parser.parse_args()
    directory = PUBLIC if args.skin == "classic" else PUBLIC / args.skin
    sheets = [Image.new("RGBA", (TILE * POSE_COUNT, TILE * 4)) for _ in CAST]
    for row, direction in enumerate(DIRECTIONS):
        for col in range(POSE_COUNT):
            with Image.open(args.strips / f"{direction}-{col:02}.png") as strip:
                for i, sheet in enumerate(sheets):
                    tile = strip.crop((i * 144, 0, (i + 1) * 144, 144)).convert("RGBA")
                    tile = ink_outline(tile, 2).resize((TILE, TILE), Image.Resampling.LANCZOS)
                    bounds = tile.getchannel("A").point(lambda a: 255 if a >= 128 else 0).getbbox()
                    if not bounds or min(bounds[0], bounds[1], TILE - bounds[2], TILE - bounds[3]) < 2:
                        raise ValueError(f"{CAST[i]} {direction} frame {col} touches the sprite edge")
                    sheet.paste(tile, (col * TILE, row * TILE))
    directory.mkdir(parents=True, exist_ok=True)
    for sheet, name in zip(sheets, CAST):
        publish(sheet, directory, name, 88)
    with Image.open(args.strips / "portraits.png") as portraits:
        publish(ink_outline(portraits.convert("RGBA"), 3), directory, "portraits", 94)
    pack_first_poses(directory)


if __name__ == "__main__":
    main()
