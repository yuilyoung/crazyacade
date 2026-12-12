"""Bake the original PopPop burst choreography. Requires Playwright, Chromium and Pillow."""
import base64
import io
import shutil
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'Server/public/assets/effects/orb-bursts.webp'


def bake():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium') or pw.chromium.executable_path)
        page = browser.new_page()
        page.add_script_tag(path=HERE / 'orb-bursts.js')
        rows = page.evaluate('bakeBursts()')
        browser.close()

    # Two pixels of extruded edge colour prevent bilinear bleed at fractional zoom.
    sheet = Image.new('RGBA', (24 * 68, len(rows) * 68))
    for y, encoded in enumerate(rows):
        row = Image.open(io.BytesIO(base64.b64decode(encoded))).convert('RGBA')
        for x in range(24):
            tile = row.crop((256*x, 0, 256*x+256, 256)).resize((64, 64), Image.Resampling.LANCZOS)
            padded = Image.new('RGBA', (68, 68))
            padded.paste(tile, (2, 2))
            for edge, pos in [(0, 0), (63, 66)]:
                padded.paste(tile.crop((edge, 0, edge+1, 64)).resize((2, 64)), (pos, 2))
            for edge, pos in [(2, 0), (65, 66)]:
                padded.paste(padded.crop((0, edge, 68, edge+1)).resize((68, 2)), (0, pos))
            sheet.paste(padded, (68*x, 68*y))
    # Limit alpha noise from downsampling. The smallest particles stay legible
    # while the sheet downloads once, before the first fuse is lit.
    sheet.putalpha(sheet.getchannel('A').point(lambda a: round(a / 17) * 17))
    sheet.save(OUT, quality=84, method=5)
    print(OUT, sheet.size, OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    bake()
