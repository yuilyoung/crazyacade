"""Bake PopPop's original water jets and impact crown. Run with Python, NumPy and Pillow."""
from pathlib import Path
import math

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'Server/public/assets/effects/tide-burst.webp'
SIZE, PAD, FRAMES = 96, 2, 12
PITCH = SIZE + 2 * PAD
WORK = SIZE * 2
AXIS = (np.arange(WORK) + .5) * (60 / WORK) - 30
X, Y = np.meshgrid(AXIS, AXIS)
DIRECTIONS = [(-1, 0), (1, 0), (0, -1), (0, 1)]
TAU = math.tau


def blend(color, target, weight):
    weight = np.clip(weight, 0, 1)[..., None]
    return color * (1 - weight) + np.array(target) * weight


def smooth_union(a, b, radius=3):
    return np.maximum(a, b) + np.maximum(radius - abs(a - b), 0) ** 2 / (4 * radius)


def ellipse(u, v, x, y, rx, ry):
    return (1 - np.hypot((u - x) / rx, (v - y) / ry)) * min(rx, ry)


def surface(field, lightness=1):
    """A domed illustrated water surface with a dark silhouette and a pale reflected lower rim."""
    ny, nx = np.gradient(field, 60 / WORK)
    lamp = (-nx * -.48 - ny * -.88) / np.maximum(.8, np.hypot(nx, ny))
    # Edge, cobalt underside, luminous turquoise body and white glass lip.
    color = blend(np.array([17, 74, 132]), (16, 138, 221), (field - .2) * .65)
    color = blend(color, (32, 214, 248), .57 + lamp * .28 + .15 * np.sin(field * .33))
    color = blend(color, (8, 102, 205), .69 * np.exp(-((field - 3) / 2.1) ** 2) * (1 - lamp))
    color = blend(color, (135, 252, 255), np.exp(-((field - 1.8) / 1.05) ** 2) * (.50 + .45 * lamp))
    color = blend(color, (124, 243, 255), .48 * np.clip(field / 10, 0, 1))
    color = blend(color, (15, 84, 151), np.clip((1.05 - field) * 1.35, 0, 1))
    alpha = np.clip(field * WORK / 60 + .5, 0, 1) * 252
    return color * lightness, alpha


def raster(color, alpha):
    return Image.fromarray(np.dstack((np.clip(color, 0, 255), alpha)).astype('uint8'))


def water(mask, frame):
    t = frame / (FRAMES - 1)
    # The footprint exists immediately; the envelope swells, rolls and drains within it.
    swell = math.sin(math.pi * t ** .77) ** .84
    width = 7.4 + 11.2 * swell - 1.1 * t
    angles = [direction for i, direction in enumerate(DIRECTIONS) if mask & (1 << i)]
    field = width - np.hypot(X, Y)
    caustic, glints = np.zeros_like(X), np.zeros_like(X)
    foam = np.zeros_like(X)
    for dx, dy in angles:
        u, v = X * dx + Y * dy, -X * dy + Y * dx
        # The slope at each edge stays zero; opposite halves share the same bank width.
        edge = np.cos(np.pi * u / 30)
        bulge = 1.85 * edge * math.sin(TAU * t - .4) + .85 * np.cos(TAU * u / 30)
        field = smooth_union(field, np.minimum(u + 2, width + bulge - abs(v)), 3.8)
        across = Y if dx else X
        along = X if dx else Y
        # Breaking foam rides one bank. Small disconnected beads mark airborne spray.
        roll = 8 + 14 * t
        bank = width + 1.4 * edge
        raised = ellipse(u, v, roll, -bank, 5 + 1.7 * swell, 2.3 + 1.9 * swell)
        field = smooth_union(field, raised, 1.75)
        foam = np.maximum(foam, np.exp(-((np.hypot((u-roll+.3)/5.4,(v+bank+.3)/2.7)-.95)/.36)**2)
                          * np.clip((-bank + 2 - v) / 2, 0, 1))
        d = ellipse(u, v, 15 + 6.4 * t, bank + 4.5 + t * 2, 2.1 + swell, 1.18 + swell * .4)
        field = np.maximum(field, d)
        # Tile-periodic, broken travelling highlights within the jet. Lighting stays top-left.
        phase = TAU * (along / 30 - t * 1.22)
        stream = across + .28 * width - (1.4 + .15 * width) * np.sin(phase) - .8 * np.sin(2 * phase -.4)
        active = np.clip((u + 2) / 6, 0, 1)
        crest_width = 2.1 + .15 * width + 1.25 * np.cos(phase - .7)
        caustic = np.maximum(caustic, np.exp(-abs(stream / crest_width) ** 3) * (.79 + .19 * np.cos(phase - .7)) * active)
        glints = np.maximum(glints, np.exp(-((stream + crest_width + 1.1) / 1.0) ** 2) * np.clip(np.cos(phase + .8) * 1.25, 0, 1) * active)
    if len(angles) == 1:
        # Water folds back in three staggered lobes at the last occupied cell.
        dx, dy = angles[0]
        u, v = -X * dx - Y * dy, X * dy - Y * dx
        reach = 4.8 + 12.4 * swell - 1.8 * t
        tip = ellipse(u, v, reach, 0, 8.9, width * .91)
        tip = smooth_union(tip, ellipse(u, v, reach - 2, -10.1, 6.5, 5.8 + 2 * swell), 2.2)
        wing = ellipse(u, v + .53 * (u - reach), reach - 1, -13.9, 7.2, 3.0 + 1.4 * swell)
        tip = smooth_union(tip, wing, 1.5)
        # Whitewater rolls over the forward face of the terminal wave.
        froth = np.hypot((u - reach + .6) / 7.6, (v + 4) / 6.6)
        foam = np.maximum(foam, np.exp(-((froth - 1) / .29) ** 2)
                          * np.clip((u - reach + 3 - .35 * v) / 3, 0, 1))
        tip = smooth_union(tip, ellipse(u, v, reach - 4.2, 9.6, 6.1, 4.7), 2.4)
        field = smooth_union(field, tip, 3.5)
        curl = np.hypot((u - reach + 1) / 6.8, (v + 1.5) / 6.2)
        glints = np.maximum(glints, np.exp(-((curl - 1) / .2) ** 2) * np.clip((-v + 1) / 4, 0, 1))
        # A detached bead and a spray sliver travel forward, never leaving the cell.
        for off, side, scale in [(5.5, -10, 1), (3, 12.2, .72)]:
            bead = ellipse(u, v, min(26.4, reach + off + 6.5 * t), side * (.8 + .36 * t), 2.6 * scale, 1.8 * scale)
            field = np.maximum(field, bead)
    if not angles:
        # A trapped, single-cell burst has its own lobed footprint.
        phase = np.arctan2(Y, X)
        field = 15 + 4 * swell + 2.3 * np.cos(5 * phase - .3) - np.hypot(X, Y)
    color, alpha = surface(field)
    color = blend(color, (235, 255, 255), caustic * np.clip(field - 1, 0, 1))
    color = blend(color, (249, 255, 255), np.maximum(glints, foam) * np.clip(field - .5, 0, 1))
    image = raster(color, alpha)
    if len(angles) == 1:
        end_crest(image, angles[0], t, swell)
    return image.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def end_crest(image, incoming, t, swell):
    """A curling whitecap rises above the end bank and peels into a trailing spray."""
    dx, dy = -incoming[0], -incoming[1]
    scale = .48 + .51 * swell
    advance = -.3 + 1.2 * swell - 2.2 * t
    pen = ImageDraw.Draw(image)
    def project(p):
        u, v = p[0] * scale + advance, p[1] * scale
        return ((30 + dx*u - dy*v)*WORK/60, (30 + dy*u + dx*v)*WORK/60)
    def stroke(start, curves, fill, edge, width):
        path = [start]
        for c1,c2,end in curves:
            path.extend(bezier(path[-1],c1,c2,end))
        coords = [project(p) for p in path]
        pen.polygon(coords,fill)
        if edge: pen.line(coords+[coords[0]],edge,width=max(1,round(width*scale*WORK/60)),joint='curve')
    stroke((-7,9),[((3,8),(12,5),(15,-2)),((17,-8),(14,-14),(10,-13)),((7,-13),(6,-10),(4,-11)),((2,-12),(3,-16),(6,-19)),((9,-23),(17,-24),(20,-20)),((23,-17),(23,-12),(25,-11)),((27,-9),(26,-6),(24,-6)),((21,-6),(21,-3),(21,0)),((20,8),(11,14),(4,14)),((1,14),(-2,12),(-7,9))], '#83edff','#105c9f',1.25)
    stroke((4,-12),[((6,-17),(10,-21),(15,-20)),((19,-20),(20,-17),(21,-15)),((19,-17),(17,-17),(16,-15)),((14,-14),(12,-17),(10,-16)),((7,-16),(6,-12),(4,-12))], '#f5ffff',None,0)
    stroke((-5,10),[((4,9),(13,7),(17,1)),((16,8),(10,11),(4,12)),((1,13),(-2,11),(-5,10))], '#35abd9',None,0)


def bezier(p, c1, c2, q, steps=16):
    points = []
    for j in range(1, steps + 1):
        t = j / steps
        points.append(tuple((1-t)**3*a + 3*(1-t)**2*t*b + 3*(1-t)*t*t*c + t**3*d for a,b,c,d in zip(p,c1,c2,q)))
    return points


def crown(frame):
    """A hand-shaped hollow splash lifts at ignition, throws pearls, and settles into a ring."""
    t = frame / (FRAMES - 1)
    image = Image.new('RGBA', (WORK, WORK))
    pen = ImageDraw.Draw(image)
    def xy(x, y):
        return ((30 + x) * WORK / 60, (30 + y) * WORK / 60)
    def oval(x, y, rx, ry, fill, edge=None, w=1):
        pen.ellipse([xy(x-rx, y-ry), xy(x+rx, y+ry)], fill=fill, outline=edge, width=round(w * WORK / 60))
    ring = min(1, t * 1.9)
    radius = 11.5 + 16 * ring
    thick = 1.1 + 1.3 * (1 - t)
    for left, right, color in [(8, 126, '#e4ffff'), (145, 234, '#b9f6ff'), (253, 340, '#f0ffff')]:
        pen.arc([xy(-radius, 5-radius*.43),xy(radius, 5+radius*.43)],left,right,fill=color,width=round(thick*WORK/60))
    rise = max(.03, math.sin(min(1, .06 + 1.08*t) * math.pi) ** .78)
    spread = .59 + .50 * ring
    def crown_point(p):
        return xy(p[0]*spread, 7 + p[1]*rise)
    def shape(start, segments, fill, edge=None, width=1):
        path = [start]
        for c1, c2, end in segments:
            path.extend(bezier(path[-1],c1,c2,end))
        path = [crown_point(p) for p in path]
        pen.polygon(path,fill)
        if edge: pen.line(path+[path[0]],edge,width=round(width*WORK/60),joint='curve')
    # Jagged radial spray behind the crown reads as a pop before the jets inflate.
    punch = math.sin(min(1, .08 + t * 1.4) * math.pi) ** .62
    if punch > .22:
        for dx, dy, length in [(-.65,-.76,12),(.62,-.79,9),(.91,.42,7),(-.88,.47,9)]:
            origin = 7 + 10 * t
            tip = min(28, origin + (4 + length) * punch)
            base = 1.65 + punch
            pts = [xy(dx*origin-dy*base,dy*origin+dx*base),xy(dx*tip,dy*tip),xy(dx*origin+dy*base,dy*origin-dx*base)]
            pen.polygon(pts, '#e6ffff')
    if t < .84:
        # Rear rim and negative space between the flared fingers make the crown read at phone size.
        shape((-20,-16), [((-15,-18),(-9,-4),(-6,-9)),((-3,-13),(-7,-30),(-2,-31)),((4,-31),(1,-14),(5,-13)),((9,-13),(10,-23),(14,-22)),((19,-18),(10,-7),(17,-6)),((20,-5),(20,1),(13,3)),((4,8),(-12,7),(-17,0)),((-18,-5),(-23,-13),(-20,-16))], '#339cdd', '#0e4c88', 1.55)
        shape((-24,-19), [((-21,-22),(-17,-17),(-16,-13)),((-12,-4),(-6,0),(-4,-3)),((-2,-4),(-5,-16),(-2,-16)),((2,-16),(2,-7),(6,-7)),((9,-7),(12,-13),(16,-15)),((19,-16),(21,-22),(24,-20)),((26,-16),(21,-11),(20,-6)),((19,0),(15,7),(6,8)),((-5,11),(-14,7),(-17,2)),((-20,-3),(-20,-13),(-24,-16)),((-25,-17),(-25,-19),(-24,-19))], '#abf5ff','#105895',1.75)
        shape((-23,-18), [((-18,-17),(-16,-8),(-12,-5)),((-6,0),(-3,-1),(-3,-6)),((-1,-5),(0,0),(-3,2)),((-11,4),(-17,-6),(-19,-11)),((-20,-14),(-22,-16),(-23,-18))], '#f2ffff')
        shape((1,5), [((8,7),(15,3),(17,-2)),((19,-5),(18,-8),(21,-12)),((20,-4),(19,3),(13,6)),((9,9),(3,9),(1,8)),((0,7),(0,6),(1,5))], '#218fd3')
        oval(-2.5*spread,7-28*rise,1.2,1.6,'#edffff')
    for i, (dx,dy,size) in enumerate([(-22,-19,2.2),(-12,-25,1.6),(7,-27,2.0),(23,-17,2.2),(25,-4,1.35),(-22,-4,1.55)]):
        x = dx*(.52+.56*t)
        y = dy*(.44+.68*math.sin(math.pi*t*.88))+8*t*t
        rad = size*max(.08,1-t**2)
        if rad > .35:
            oval(x,y,rad*.85,rad*1.22,'#bdf9ff','#217cb5',.65)
            oval(x-rad*.16,y-rad*.34,rad*.29,rad*.35,'white')
    if t > .70:
        image.putalpha(image.getchannel('A').point(lambda a: round(a * (1-t)/.30)))
    return image.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def main():
    atlas = Image.new('RGBA', (17 * PITCH, FRAMES * PITCH))
    for frame in range(FRAMES):
        for mask in range(17):
            image = crown(frame) if mask == 16 else water(mask, frame)
            # Extrude the outer two texels so scaled Canvas atlas blits never sample a neighbouring tile.
            bordered = Image.fromarray(np.pad(np.asarray(image), ((PAD,PAD),(PAD,PAD),(0,0)), mode='edge'))
            atlas.paste(bordered, (mask * PITCH, frame * PITCH))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(OUT, quality=85, method=6, exact=True)
    print(OUT, OUT.stat().st_size)

if __name__ == '__main__':
    main()
