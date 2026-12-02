"""Publish the Blender strips with shared framing and optional two-tone contours."""
import argparse
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

PROJECT = Path(__file__).resolve().parents[2]
PUBLIC = PROJECT / "Server/public/assets/friends"
POSES = ("idle", "walk", "joy")
NAMES = ("보송달", "새싹팽", "별잠이")
CAPTIONS = ("이슬방울을 꼬옥", "민트 잎을 활짝", "별 꼬리를 살랑")
IDS = ("MIST OTTER", "SPROUT SNAIL", "STAR RAY")
RESAMPLE = Image.Resampling.LANCZOS


def tiles(folder, name):
    with Image.open(folder / (name + ".png")) as strip:
        strip = strip.convert("RGBA")
        n = strip.height
        if strip.width != 3 * n:
            raise ValueError(f"Invalid three-character strip: {name}")
        return [strip.crop((i*n, 0, (i+1)*n, n)) for i in range(3)]


def framing(all_tiles):
    boxes = []
    for tile in all_tiles:
        n = tile.width
        box = tile.getchannel("A").point(lambda v: 255 if v >= 40 else 0).getbbox()
        if box is None or min(box[0], box[1], n-box[2], n-box[3]) < 1:
            raise ValueError("Empty or clipped character in source strip")
        boxes.append(tuple(v/n for v in box))
    x, y = min(b[0] for b in boxes), min(b[1] for b in boxes)
    right, bottom = max(b[2] for b in boxes), max(b[3] for b in boxes)
    radius = max(right-x, bottom-y) / 2 * 1.20
    return ((x+right)/2-radius, (y+bottom)/2-radius, (x+right)/2+radius, (y+bottom)/2+radius)


def outline(im, width, color):
    # Only the exterior gets ink. Glass, highlights and fur stay transparent at their edges.
    alpha = im.getchannel("A")
    edge = ImageChops.subtract(alpha.filter(ImageFilter.MaxFilter(2*width+1)), alpha)
    border = Image.new("RGBA", im.size, color)
    border.putalpha(edge)
    return Image.alpha_composite(border, im)


def bake(tile, crop, n, high=False):
    box = tuple(round(v*tile.width) for v in crop)
    im = tile.crop(box).resize((n,n), RESAMPLE)
    if high:
        im = outline(im, 4 if n == 128 else 7, "#172839")
        return outline(im, 2 if n == 128 else 4, "#fff9dc")
    return outline(im, 2, "#50535d")


def publish(im, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    pending = path.with_suffix(".webp.tmp")
    im.save(pending, format="WEBP", quality=89, alpha_quality=100, method=4)
    pending.replace(path)


def contact(heroes, atlas):
    sheet = Image.new("RGB",(1080,616),"#e5edf0")
    draw = ImageDraw.Draw(sheet)
    def font(size, korean=False):
        file = ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" if korean
                else "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
        return ImageFont.truetype(file,size, index=1 if korean else 0)
    draw.text((35,20),"물가 친구 도감",font=font(36,True),fill="#1e3b48")
    draw.text((1042,43),"POP POP ARENA  /  FIELD FRIENDS",font=font(16),fill="#415e69",anchor="rm")
    for i, color in enumerate(("#c8e8e1","#fde2c4","#e3dcf5")):
        x = 34+i*343
        draw.rounded_rectangle((x,87,x+325,537),radius=24,fill=color)
        draw.text((x+18,105),IDS[i],font=font(15),fill="#455866")
        hero=heroes.crop((i*384,0,(i+1)*384,384)).resize((267,267), RESAMPLE)
        sheet.paste(hero,(x+29,151),hero)
        draw.text((x+18,418),NAMES[i],font=font(31,True),fill="#203c46")
        draw.text((x+18,471),CAPTIONS[i],font=font(19,True),fill="#485668")
        for k, side in enumerate((28,28)):
            at = x+232+k*38
            draw.rounded_rectangle((at,475,at+33,508),radius=6,fill=("#355260","#f1f8f8")[k])
            t=atlas.crop((0,(3*k+i)*128,128,(3*k+i+1)*128)).resize((side,side),RESAMPLE)
            sheet.paste(t,(at+3,478),t)
    draw.text((35,558),"Blender 3D  ·  28 px 경기장 표시 / 고대비",font=font(17,True),fill="#4e6670")
    publish(sheet,PROJECT/"docs/Design/evidence/waterway-friends.webp")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("strips",type=Path)
    args.add_argument("--contact", action="store_true", help="Also rebuild the art review sheet (Noto CJK)")
    source = args.parse_args()
    frames=[tiles(source.strips, f"pose-{i}") for i in range(9)]
    portraits=[tiles(source.strips, name) for name in ("portraits","walk","joy")]
    crops=[framing([f[i] for f in frames+portraits]) for i in range(3)]
    atlas=Image.new("RGBA",(9*128,6*128))
    heroes=Image.new("RGBA",(3*384,6*384))
    for i,crop in enumerate(crops):
        for high in (False,True):
            for j,frame in enumerate(frames):
                tile = bake(frame[i],crop,128,high)
                alpha = tile.resize((28,28),RESAMPLE).getchannel("A")
                box = alpha.point(lambda value: 255 if value >= 128 else 0).getbbox()
                if box is None or min(box[0],box[1],28-box[2],28-box[3]) < 1:
                    raise ValueError(f"{IDS[i]} frame {j} touches the 28px arena tile edge")
                atlas.paste(tile,(j*128,(i+3*high)*128))
            for j,pose in enumerate(portraits):
                heroes.paste(bake(pose[i],crop,384,high),(i*384,(j+3*high)*384))
    publish(atlas,PUBLIC/"poses.webp")
    publish(heroes,PUBLIC/"portraits.webp")
    if source.contact:
        contact(heroes,atlas)


if __name__ == "__main__":
    main()
